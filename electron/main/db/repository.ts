import Database from "better-sqlite3";
import crypto from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { migrate } from "./migrate.ts";
import { validStore, type Store, type Application as WorkspaceApplication, type Round as WorkspaceRound } from "../../../src/data.ts";
import { getResumeDisplayFileName } from "../../../src/shared/resumes.ts";
import {
  deleteManagedResumeFile,
  isManagedResumeRelativePath,
} from "../resumes.ts";
import {
  type Company,
  type Application,
  type Round,
  type Board,
  type CreateCompanyInput,
  type UpdateCompanyInput,
  type CreateApplicationInput,
  type UpdateApplicationInput,
  type CreateRoundInput,
  type UpdateRoundInput,
  type CreateBoardInput,
  type UpdateBoardInput,
  type ApplicationStatus,
  type WorkMode,
  type DesktopSettings,
  type ParityApplicationDTO,
  type ParityBoardDTO,
  type ParityCompanyDTO,
  type ParityRoundDTO,
  type ParityWorkspaceDTO,
  ApplicationStatuses,
  WorkModes,
  RoundStatuses,
} from "../../../src/shared/api.ts";

function localIsoDay(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function toLocalDisplayDate(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed.slice(0, 10);
  return localIsoDay(parsed);
}

function addUtcMonths(date: Date, months: number): Date {
  const due = new Date(date);
  const originalDay = due.getUTCDate();
  due.setUTCMonth(due.getUTCMonth() + months + 1, 0);
  due.setUTCDate(Math.min(originalDay, due.getUTCDate()));
  return due;
}

export function deletionDeadline(deletedAt: string): Date {
  return addUtcMonths(new Date(deletedAt), 1);
}

export function isDeletionExpired(deletedAt?: string | null, now = Date.now()): boolean {
  if (!deletedAt) return false;
  const deadline = deletionDeadline(deletedAt).getTime();
  return Number.isFinite(deadline) && deadline <= now;
}

function mapRoundStatusToParity(status?: string | null): ParityRoundDTO["status"] {
  const lower = (status || "").toLowerCase();
  if (lower === "done" || lower === "completed") return "Completed";
  if (lower === "skipped" || lower === "cancelled") return "Skipped";
  return "Upcoming";
}

function mapParityRoundStatusToDb(status?: string | null): Round["status"] {
  const lower = (status || "").toLowerCase();
  if (lower === "completed" || lower === "done") return "done";
  if (lower === "skipped" || lower === "cancelled") return "skipped";
  return "upcoming";
}

/**
 * Calculates the derived next_action for an application according to requirements:
 * 1. Manual override (`next_action_override`) if set and non-empty.
 * 2. Nearest upcoming round's next_action or "<round title> on <date>".
 * 3. "Follow up" if applied > 7 days ago with no activity (and not terminal: Rejected, Offer, Withdrawn, Ghosted).
 * 4. Empty string ("") otherwise.
 */
export function deriveNextAction(
  app: {
    applied_date?: string | null;
    next_action_override?: string | null;
    status?: string;
    follow_up_done?: number | boolean;
  },
  rounds: {
    status: string;
    scheduled_date?: string | null;
    title?: string | null;
    type: string;
    next_action?: string | null;
  }[] = [],
  now: Date = new Date(),
): string {
  // 1. Manual override if set
  if (app.next_action_override && app.next_action_override.trim().length > 0) {
    return app.next_action_override.trim();
  }

  // 2. Nearest upcoming round's next_action or "<round title> on <date>"
  const upcomingRounds = rounds
    .filter((r) => r.status && r.status.toLowerCase() === "upcoming")
    .sort((a, b) => {
      const dateA = a.scheduled_date || "9999-99-99";
      const dateB = b.scheduled_date || "9999-99-99";
      return dateA.localeCompare(dateB);
    });

  if (upcomingRounds.length > 0) {
    const nearest = upcomingRounds[0];
    if (nearest.next_action && nearest.next_action.trim().length > 0) {
      return nearest.next_action.trim();
    }
    const displayTitle = (nearest.title && nearest.title.trim().length > 0) ? nearest.title.trim() : nearest.type;
    if (nearest.scheduled_date && nearest.scheduled_date.trim().length > 0) {
      return `${displayTitle} on ${nearest.scheduled_date.trim()}`;
    }
    return displayTitle;
  }

  // 3. "Follow up" if applied > 7 days ago with no activity
  // If application is terminal, do not suggest "Follow up"
  const terminalStatuses = ["Offer", "Rejected", "Ghosted", "Withdrawn", "Saved"];
  if (app.applied_date && !app.follow_up_done && (!app.status || !terminalStatuses.includes(app.status))) {
    const appliedTime = new Date(app.applied_date).getTime();
    if (!isNaN(appliedTime)) {
      const diffDays = (now.getTime() - appliedTime) / (1000 * 60 * 60 * 24);
      if (diffDays > 7) {
        return "Follow up";
      }
    }
  }

  return "";
}

/**
 * Derives unique technical topics asked across all rounds of an application.
 */
export function deriveTechnicalTopics(
  rounds: { topics_asked?: string | null; topics?: string | null }[] = [],
): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const r of rounds) {
    const raw = r.topics_asked || r.topics;
    if (!raw || typeof raw !== "string") continue;
    const parts = raw.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
    for (const item of parts) {
      const lower = item.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        unique.push(item);
      }
    }
  }
  return unique;
}

const DEFAULT_SETTINGS: DesktopSettings = {
  name: "",
  country: "India",
  followUpDays: 7,
  notifications: true,
  launchOnLogin: true,
  schedulerEnabled: true,
  theme: "light",
  sidebarCollapsed: false,
};

/** Sole owner of SQLite. Writes broadcast notifications. */
export class Repository {
  readonly #database: Database.Database;
  readonly #notify: () => void;
  readonly #userData: string;
  readonly schemaVersion: number;

  constructor(userData: string, migrations: string, notify: () => void) {
    this.#userData = userData;
    mkdirSync(userData, { recursive: true });
    this.#database = new Database(join(userData, "nudge.db"));
    this.#notify = notify;
    try {
      this.#database.pragma("journal_mode = WAL");
      this.#database.pragma("foreign_keys = ON");
      this.#database.pragma("busy_timeout = 5000");
      this.schemaVersion = this.write(() => migrate(this.#database, migrations));
    } catch (error) {
      this.#database.close();
      throw error;
    }
  }

  // Direct database handle accessor for tests or migrations
  get db(): Database.Database {
    return this.#database;
  }

  // Only publish after the transaction commits; failed writes never invalidate pages.
  private write<T>(operation: () => T): T {
    const result = this.#database.transaction(operation).immediate();
    this.#notify();
    return result;
  }

  private getPreferenceRow(key: string): string | null {
    try {
      const row = this.#database
        .prepare("SELECT value FROM preferences WHERE key = ?")
        .get(key) as { value: string } | undefined;
      return row ? row.value : null;
    } catch {
      return null;
    }
  }

  private setPreferenceRow(key: string, value: string): void {
    this.#database
      .prepare(
        "INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }

  private resolveApplicationId(idOrKey: string | number): number | null {
    if (typeof idOrKey === "number") {
      const row = this.#database
        .prepare("SELECT id FROM applications WHERE id = ?")
        .get(idOrKey) as { id: number } | undefined;
      return row?.id ?? null;
    }
    const str = String(idOrKey).trim();
    const byKey = this.#database
      .prepare("SELECT id FROM applications WHERE external_key = ?")
      .get(str) as { id: number } | undefined;
    if (byKey) return byKey.id;
    if (/^\d+$/.test(str)) {
      const byId = this.#database
        .prepare("SELECT id FROM applications WHERE id = ?")
        .get(Number(str)) as { id: number } | undefined;
      return byId?.id ?? null;
    }
    return null;
  }

  private resolveRoundId(applicationId: number, roundIdOrKey: string | number): number | null {
    if (typeof roundIdOrKey === "number") {
      const row = this.#database
        .prepare("SELECT id FROM rounds WHERE id = ? AND application_id = ?")
        .get(roundIdOrKey, applicationId) as { id: number } | undefined;
      return row?.id ?? null;
    }
    const str = String(roundIdOrKey).trim();
    const byKey = this.#database
      .prepare("SELECT id FROM rounds WHERE external_key = ? AND application_id = ?")
      .get(str, applicationId) as { id: number } | undefined;
    if (byKey) return byKey.id;
    if (/^\d+$/.test(str)) {
      const byId = this.#database
        .prepare("SELECT id FROM rounds WHERE id = ? AND application_id = ?")
        .get(Number(str), applicationId) as { id: number } | undefined;
      return byId?.id ?? null;
    }
    return null;
  }

  private resolveBoardId(boardIdOrKey: string | number): number | null {
    if (typeof boardIdOrKey === "number") {
      const row = this.#database
        .prepare("SELECT id FROM boards WHERE id = ?")
        .get(boardIdOrKey) as { id: number } | undefined;
      return row?.id ?? null;
    }
    const str = String(boardIdOrKey).trim();
    const byKey = this.#database
      .prepare("SELECT id FROM boards WHERE external_key = ?")
      .get(str) as { id: number } | undefined;
    if (byKey) return byKey.id;
    if (/^\d+$/.test(str)) {
      const byId = this.#database
        .prepare("SELECT id FROM boards WHERE id = ?")
        .get(Number(str)) as { id: number } | undefined;
      return byId?.id ?? null;
    }
    return null;
  }

  private queuePendingFileDeletes(paths: string[]): void {
    const valid = paths.filter((p) => Boolean(p && p.trim()));
    if (!valid.length) return;
    const raw = this.getPreferenceRow("pending_file_deletes");
    let existing: string[] = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) existing = parsed.filter((x) => typeof x === "string");
      } catch {
        existing = [];
      }
    }
    const merged = Array.from(new Set([...existing, ...valid]));
    this.setPreferenceRow("pending_file_deletes", JSON.stringify(merged));
  }

  private cleanupUnreferencedManagedFiles(candidates: string[]): void {
    const rawPending = this.getPreferenceRow("pending_file_deletes");
    let pending: string[] = [];
    if (rawPending) {
      try {
        const parsed = JSON.parse(rawPending);
        if (Array.isArray(parsed)) pending = parsed.filter((x) => typeof x === "string");
      } catch {
        pending = [];
      }
    }
    const allCandidates = Array.from(new Set([...pending, ...candidates.filter(Boolean)]));
    if (!allCandidates.length) return;

    const activeRefs = new Set<string>();
    const appRefs = this.#database
      .prepare("SELECT resume_used FROM applications WHERE resume_used IS NOT NULL AND resume_used != ''")
      .all() as { resume_used: string }[];
    for (const r of appRefs) activeRefs.add(r.resume_used);
    const roundRefs = this.#database
      .prepare("SELECT resume_used FROM rounds WHERE resume_used IS NOT NULL AND resume_used != ''")
      .all() as { resume_used: string }[];
    for (const r of roundRefs) activeRefs.add(r.resume_used);

    const customPath = this.getDesktopSettings().resumesPath || null;
    const stillPending: string[] = [];
    for (const relPath of allCandidates) {
      if (activeRefs.has(relPath)) continue;
      if (!isManagedResumeRelativePath(this.#userData, relPath, customPath)) continue;
      const deleted = deleteManagedResumeFile(this.#userData, relPath, customPath);
      if (!deleted && isManagedResumeRelativePath(this.#userData, relPath, customPath)) {
        stillPending.push(relPath);
      }
    }
    this.write(() => {
      this.setPreferenceRow("pending_file_deletes", JSON.stringify(stillPending));
    });
  }

  // ==========================================
  // COMPANIES CRUD & FIND-OR-CREATE
  // ==========================================

  findOrCreateCompany(name: string): Company {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Company name cannot be empty");

    return this.write(() => {
      const existing = this.#database
        .prepare("SELECT * FROM companies WHERE name = ? COLLATE NOCASE")
        .get(trimmed) as Company | undefined;

      if (existing) return existing;

      const stmt = this.#database.prepare(
        "INSERT INTO companies (name) VALUES (?) RETURNING *",
      );
      return stmt.get(trimmed) as Company;
    });
  }

  listCompanies(): Company[] {
    return this.#database
      .prepare("SELECT * FROM companies ORDER BY name COLLATE NOCASE ASC")
      .all() as Company[];
  }

  getCompany(id: number): Company | null {
    const company = this.#database
      .prepare("SELECT * FROM companies WHERE id = ?")
      .get(id) as Company | undefined;
    return company ?? null;
  }

  createCompany(input: CreateCompanyInput): Company {
    const trimmed = input.name.trim();
    if (!trimmed) throw new Error("Company name cannot be empty");

    return this.write(() => {
      const stmt = this.#database.prepare(`
        INSERT INTO companies (name, overview, notes, domain)
        VALUES (?, ?, ?, ?)
        RETURNING *
      `);
      return stmt.get(trimmed, input.overview ?? null, input.notes ?? null, input.domain ?? "") as Company;
    });
  }

  updateCompany(id: number, input: UpdateCompanyInput): Company {
    return this.write(() => {
      const current = this.getCompany(id);
      if (!current) throw new Error(`Company with id ${id} not found`);

      const name = input.name !== undefined ? input.name.trim() : current.name;
      if (!name) throw new Error("Company name cannot be empty");
      const overview = input.overview !== undefined ? input.overview : current.overview;
      const notes = input.notes !== undefined ? input.notes : current.notes;
      const domain = input.domain !== undefined ? input.domain : (current.domain ?? "");

      const stmt = this.#database.prepare(`
        UPDATE companies
        SET name = ?, overview = ?, notes = ?, domain = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
        RETURNING *
      `);
      const updated = stmt.get(name, overview, notes, domain, id) as Company;
      if (input.touchApplications) {
        this.#database
          .prepare(
            "UPDATE applications SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE company_id = ? AND deleted_at IS NULL",
          )
          .run(id);
      }
      return updated;
    });
  }

  deleteCompany(id: number): boolean {
    return this.write(() => {
      const stmt = this.#database.prepare("DELETE FROM companies WHERE id = ?");
      const res = stmt.run(id);
      return res.changes > 0;
    });
  }

  // ==========================================
  // APPLICATIONS CRUD
  // ==========================================

  createApplication(input: CreateApplicationInput): Application {
    let companyId = input.company_id;
    if (!companyId) {
      if (!input.company_name || !input.company_name.trim()) {
        throw new Error("Either company_id or company_name is required");
      }
      const company = this.findOrCreateCompany(input.company_name);
      companyId = company.id;
    } else {
      const comp = this.getCompany(companyId);
      if (!comp) throw new Error(`Company with id ${companyId} does not exist`);
    }

    const role = input.role?.trim();
    if (!role) throw new Error("Role cannot be empty");

    const status: ApplicationStatus = input.status || "Applied";
    if (!ApplicationStatuses.includes(status)) {
      throw new Error(`Invalid status: ${status}`);
    }

    if (input.work_mode && !WorkModes.includes(input.work_mode)) {
      throw new Error(`Invalid work_mode: ${input.work_mode}`);
    }

    const today = localIsoDay();
    const appliedDate = input.applied_date !== undefined ? input.applied_date : today;
    const employment = input.employment ?? (input.work_mode === "internship" ? "Internship" : "Full-time");
    const legacyWorkMode =
      input.work_mode !== undefined
        ? input.work_mode
        : employment === "Internship"
          ? "internship"
          : employment === "Full-time"
            ? "full-time"
            : null;

    return this.write(() => {
      const stmt = this.#database.prepare(`
        INSERT INTO applications (
          company_id, role, status, location, work_mode, employment, work_mode_v2,
          compensation, notes, outcome, source, posting_url, applied_date,
          resume_used, next_action_override, offer_package, joining_date, rejection_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING *
      `);

      const raw = stmt.get(
        companyId,
        role,
        status,
        input.location ?? null,
        legacyWorkMode,
        employment,
        input.work_mode_v2 ?? null,
        input.compensation ?? null,
        input.notes ?? null,
        input.outcome ?? null,
        input.source ?? null,
        input.posting_url ?? null,
        appliedDate ?? null,
        input.resume_used ?? null,
        input.next_action_override ?? null,
        input.offer_package ?? null,
        input.joining_date ?? null,
        input.rejection_reason ?? null,
      ) as Application;

      return this.enrichApplication(raw);
    });
  }

  private enrichApplication(app: Application): Application {
    const rounds = this.listRounds(app.id);
    const company = this.getCompany(app.company_id);
    const nextAction = deriveNextAction(app, rounds);
    const topics = deriveTechnicalTopics(rounds);
    return {
      ...app,
      company_name: company?.name,
      next_action: nextAction,
      technical_topics: topics.join(", "),
    };
  }

  listApplications(filter?: { companyId?: number; status?: string; includeDeleted?: boolean }): Application[] {
    let query = "SELECT a.*, c.name as company_name FROM applications a JOIN companies c ON a.company_id = c.id";
    const conditions: string[] = [];
    const params: any[] = [];

    if (!filter?.includeDeleted) {
      conditions.push("a.deleted_at IS NULL");
    }
    if (filter?.companyId) {
      conditions.push("a.company_id = ?");
      params.push(filter.companyId);
    }
    if (filter?.status) {
      conditions.push("a.status = ?");
      params.push(filter.status);
    }

    if (conditions.length > 0) {
      query += " WHERE " + conditions.join(" AND ");
    }
    query += " ORDER BY a.created_at DESC, a.id DESC";

    const rows = this.#database.prepare(query).all(...params) as (Application & { company_name: string })[];
    const allRounds = this.listAllRounds();

    const roundsByApp = new Map<number, Round[]>();
    for (const r of allRounds) {
      const list = roundsByApp.get(r.application_id) || [];
      list.push(r);
      roundsByApp.set(r.application_id, list);
    }

    return rows.map((app) => {
      const appRounds = roundsByApp.get(app.id) || [];
      return {
        ...app,
        next_action: deriveNextAction(app, appRounds),
        technical_topics: deriveTechnicalTopics(appRounds).join(", "),
      };
    });
  }

  getApplication(id: number): Application | null {
    const raw = this.#database
      .prepare("SELECT * FROM applications WHERE id = ? AND deleted_at IS NULL")
      .get(id) as Application | undefined;

    if (!raw) return null;
    return this.enrichApplication(raw);
  }

  updateApplication(id: number, input: UpdateApplicationInput): Application {
    return this.write(() => {
      const current = this.#database
        .prepare("SELECT * FROM applications WHERE id = ?")
        .get(id) as Application | undefined;
      if (!current) throw new Error(`Application with id ${id} not found`);

      if (input.company_id !== undefined) {
        const comp = this.getCompany(input.company_id);
        if (!comp) throw new Error(`Company with id ${input.company_id} does not exist`);
      }

      if (input.status !== undefined && !ApplicationStatuses.includes(input.status)) {
        throw new Error(`Invalid status: ${input.status}`);
      }

      if (input.work_mode !== undefined && input.work_mode !== null && !WorkModes.includes(input.work_mode)) {
        throw new Error(`Invalid work_mode: ${input.work_mode}`);
      }

      const companyId = input.company_id !== undefined ? input.company_id : current.company_id;
      const role = input.role !== undefined ? input.role.trim() : current.role;
      if (!role) throw new Error("Role cannot be empty");

      const status = input.status !== undefined ? input.status : current.status;
      const location = input.location !== undefined ? input.location : current.location;
      const employment = input.employment !== undefined ? input.employment : current.employment;
      let workMode = input.work_mode !== undefined ? input.work_mode : current.work_mode;
      if (input.employment !== undefined && input.work_mode === undefined) {
        workMode =
          employment === "Internship"
            ? "internship"
            : employment === "Full-time"
              ? "full-time"
              : null;
      }
      const workModeV2 = input.work_mode_v2 !== undefined ? input.work_mode_v2 : current.work_mode_v2;
      const compensation = input.compensation !== undefined ? input.compensation : current.compensation;
      const notes = input.notes !== undefined ? input.notes : current.notes;
      const outcome = input.outcome !== undefined ? input.outcome : current.outcome;
      const deletedAt = input.deleted_at !== undefined ? input.deleted_at : current.deleted_at;
      const source = input.source !== undefined ? input.source : current.source;
      const postingUrl = input.posting_url !== undefined ? input.posting_url : current.posting_url;
      const appliedDate = input.applied_date !== undefined ? input.applied_date : current.applied_date;
      const resumeUsed = input.resume_used !== undefined ? input.resume_used : current.resume_used;
      const nextActionOverride =
        input.next_action_override !== undefined ? input.next_action_override : current.next_action_override;
      const offerPackage = input.offer_package !== undefined ? input.offer_package : current.offer_package;
      const joiningDate = input.joining_date !== undefined ? input.joining_date : current.joining_date;
      const rejectionReason = input.rejection_reason !== undefined ? input.rejection_reason : current.rejection_reason;
      const followUpDone =
        input.follow_up_done !== undefined ? (input.follow_up_done ? 1 : 0) : (current.follow_up_done ?? 0);

      const stmt = this.#database.prepare(`
        UPDATE applications SET
          company_id = ?, role = ?, status = ?, location = ?, work_mode = ?,
          employment = ?, work_mode_v2 = ?, compensation = ?, notes = ?, outcome = ?, deleted_at = ?,
          source = ?, posting_url = ?, applied_date = ?, resume_used = ?,
          next_action_override = ?, offer_package = ?, joining_date = ?, rejection_reason = ?,
          follow_up_done = ?
        WHERE id = ?
      `);

      stmt.run(
        companyId,
        role,
        status,
        location,
        workMode,
        employment ?? null,
        workModeV2 ?? null,
        compensation ?? null,
        notes ?? null,
        outcome ?? null,
        deletedAt ?? null,
        source,
        postingUrl,
        appliedDate,
        resumeUsed,
        nextActionOverride,
        offerPackage,
        joiningDate,
        rejectionReason,
        followUpDone,
        id,
      );

      if (input.touch_updated) {
        this.#database
          .prepare("UPDATE applications SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?")
          .run(id);
      }

      const raw = this.#database
        .prepare("SELECT * FROM applications WHERE id = ?")
        .get(id) as Application;

      return this.enrichApplication(raw);
    });
  }

  deleteApplication(id: number): boolean {
    return this.write(() => {
      const stmt = this.#database.prepare("DELETE FROM applications WHERE id = ?");
      const res = stmt.run(id);
      return res.changes > 0;
    });
  }

  // ==========================================
  // ROUNDS CRUD
  // ==========================================

  private listAllRounds(): Round[] {
    return this.#database
      .prepare(`
        SELECT
          id, application_id, position, type,
          title, scheduled_date, scheduled_time, status, next_action,
          resume_used, prep_notes_md, interview_notes_md, topics_asked, outcome,
          created_at, updated_at
        FROM rounds
        ORDER BY application_id, position ASC, id ASC
      `)
      .all() as Round[];
  }

  listRounds(applicationId: number): Round[] {
    return this.#database
      .prepare(`
        SELECT
          id, application_id, position, type,
          title, scheduled_date, scheduled_time, status, next_action,
          resume_used, prep_notes_md, interview_notes_md, topics_asked, outcome,
          created_at, updated_at
        FROM rounds
        WHERE application_id = ?
        ORDER BY position ASC, id ASC
      `)
      .all(applicationId) as Round[];
  }

  getRound(id: number): Round | null {
    const round = this.#database
      .prepare(`
        SELECT
          id, application_id, position, type,
          title, scheduled_date, scheduled_time, status, next_action,
          resume_used, prep_notes_md, interview_notes_md, topics_asked, outcome,
          created_at, updated_at
        FROM rounds
        WHERE id = ?
      `)
      .get(id) as Round | undefined;
    return round ?? null;
  }

  createRound(input: CreateRoundInput): Round {
    const app = this.#database
      .prepare("SELECT id, status FROM applications WHERE id = ?")
      .get(input.application_id) as { id: number; status: ApplicationStatus } | undefined;
    if (!app) throw new Error(`Application with id ${input.application_id} not found`);

    if (input.status && !RoundStatuses.includes(input.status)) {
      throw new Error(`Invalid round status: ${input.status}`);
    }

    return this.write(() => {
      let position = input.position;
      if (position === undefined) {
        const maxPos = this.#database
          .prepare("SELECT COALESCE(MAX(position), -1) as max_p FROM rounds WHERE application_id = ?")
          .get(input.application_id) as { max_p: number };
        position = maxPos.max_p + 1;
      }

      // Status auto-advance from the data layer
      const oaTypes = ["Aptitude OA", "DSA OA"];
      const interviewTypes = ["Technical", "LLD", "HLD", "Managerial", "HR", "Custom"];
      let newStatus: ApplicationStatus | null = null;
      if (oaTypes.includes(input.type)) {
        if (app.status === "Saved" || app.status === "Applied") {
          newStatus = "OA";
        }
      } else if (interviewTypes.includes(input.type)) {
        if (
          app.status === "Saved" ||
          app.status === "Applied" ||
          app.status === "Screening" ||
          app.status === "OA"
        ) {
          newStatus = "Interview";
        }
      }
      if (newStatus && newStatus !== app.status) {
        this.#database
          .prepare("UPDATE applications SET status = ? WHERE id = ?")
          .run(newStatus, input.application_id);
      }

      const stmt = this.#database.prepare(`
        INSERT INTO rounds (
          application_id, position, type, title, scheduled_date, scheduled_time, status,
          next_action, resume_used, prep_notes_md, interview_notes_md, topics_asked, outcome
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING
          id, application_id, position, type,
          title, scheduled_date, scheduled_time, status, next_action, resume_used,
          prep_notes_md, interview_notes_md, topics_asked, outcome,
          created_at, updated_at
      `);

      return stmt.get(
        input.application_id,
        position,
        input.type,
        input.title ?? null,
        input.scheduled_date ?? null,
        input.scheduled_time ?? null,
        input.status ?? "upcoming",
        input.next_action ?? null,
        input.resume_used ?? null,
        input.prep_notes_md ?? null,
        input.interview_notes_md ?? null,
        input.topics_asked ?? null,
        input.outcome ?? null,
      ) as Round;
    });
  }

  updateRound(id: number, input: UpdateRoundInput): Round {
    return this.write(() => {
      const current = this.getRound(id);
      if (!current) throw new Error(`Round with id ${id} not found`);

      if (input.status && !RoundStatuses.includes(input.status)) {
        throw new Error(`Invalid round status: ${input.status}`);
      }

      const position = input.position !== undefined ? input.position : current.position;
      const type = input.type !== undefined ? input.type : current.type;
      const title = input.title !== undefined ? input.title : current.title;
      const scheduledDate = input.scheduled_date !== undefined ? input.scheduled_date : current.scheduled_date;
      const scheduledTime = input.scheduled_time !== undefined ? input.scheduled_time : (current.scheduled_time ?? null);
      const status = input.status !== undefined ? input.status : current.status;
      const nextAction = input.next_action !== undefined ? input.next_action : current.next_action;
      const resumeUsed = input.resume_used !== undefined ? input.resume_used : current.resume_used;
      const prepNotes = input.prep_notes_md !== undefined ? input.prep_notes_md : current.prep_notes_md;
      const interviewNotes = input.interview_notes_md !== undefined ? input.interview_notes_md : current.interview_notes_md;
      const topicsAsked = input.topics_asked !== undefined ? input.topics_asked : current.topics_asked;
      const outcome = input.outcome !== undefined ? input.outcome : (current.outcome ?? null);

      const stmt = this.#database.prepare(`
        UPDATE rounds SET
          position = ?, type = ?, title = ?, scheduled_date = ?, scheduled_time = ?, status = ?,
          next_action = ?, resume_used = ?, prep_notes_md = ?, interview_notes_md = ?, topics_asked = ?, outcome = ?
        WHERE id = ?
        RETURNING
          id, application_id, position, type,
          title, scheduled_date, scheduled_time, status, next_action, resume_used,
          prep_notes_md, interview_notes_md, topics_asked, outcome,
          created_at, updated_at
      `);

      return stmt.get(
        position,
        type,
        title,
        scheduledDate,
        scheduledTime,
        status,
        nextAction,
        resumeUsed,
        prepNotes,
        interviewNotes,
        topicsAsked,
        outcome,
        id,
      ) as Round;
    });
  }

  deleteRound(id: number): boolean {
    return this.write(() => {
      const stmt = this.#database.prepare("DELETE FROM rounds WHERE id = ?");
      const res = stmt.run(id);
      return res.changes > 0;
    });
  }

  // ==========================================
  // BOARDS CRUD
  // ==========================================

  listBoards(): Board[] {
    return this.#database.prepare(`
      SELECT
        id, name, url,
        check_every_days,
        last_checked_at
      FROM boards
      ORDER BY id ASC
    `).all() as Board[];
  }

  getBoard(id: number): Board | null {
    const board = this.#database.prepare(`
      SELECT
        id, name, url,
        check_every_days,
        last_checked_at
      FROM boards
      WHERE id = ?
    `).get(id) as Board | undefined;
    return board ?? null;
  }

  createBoard(input: CreateBoardInput): Board {
    const trimmed = input.name?.trim();
    if (!trimmed) throw new Error("Board name cannot be empty");
    const frequency = input.check_every_days || 7;

    return this.write(() => {
      const stmt = this.#database.prepare(`
        INSERT INTO boards (name, url, check_every_days, last_checked_at)
        VALUES (?, ?, ?, ?)
        RETURNING
          id, name, url,
          check_every_days,
          last_checked_at
      `);
      return stmt.get(
        trimmed,
        input.url ?? null,
        frequency,
        input.last_checked_at ?? null,
      ) as Board;
    });
  }

  updateBoard(id: number, input: UpdateBoardInput): Board {
    return this.write(() => {
      const current = this.getBoard(id);
      if (!current) throw new Error(`Board with id ${id} not found`);

      const name = input.name !== undefined ? input.name.trim() : current.name;
      if (!name) throw new Error("Board name cannot be empty");
      const url = input.url !== undefined ? input.url : current.url;
      const frequency = input.check_every_days !== undefined ? input.check_every_days : current.check_every_days;
      const lastCheckedAt = input.last_checked_at !== undefined ? input.last_checked_at : current.last_checked_at;

      const stmt = this.#database.prepare(`
        UPDATE boards SET
          name = ?, url = ?, check_every_days = ?, last_checked_at = ?
        WHERE id = ?
        RETURNING
          id, name, url,
          check_every_days,
          last_checked_at
      `);
      return stmt.get(name, url, frequency, lastCheckedAt, id) as Board;
    });
  }

  deleteBoard(id: number): boolean {
    return this.write(() => {
      const stmt = this.#database.prepare("DELETE FROM boards WHERE id = ?");
      const res = stmt.run(id);
      return res.changes > 0;
    });
  }

  // ==========================================
  // PARITY SETTINGS & WORKSPACE OPERATIONS
  // ==========================================

  getDesktopSettings(): DesktopSettings {
    const raw = this.getPreferenceRow("settings");
    let parsed: Record<string, any> = {};
    if (raw) {
      try {
        parsed = JSON.parse(raw) || {};
      } catch {
        parsed = {};
      }
    }
    let onboardingComplete = parsed.onboardingComplete;
    if (typeof onboardingComplete !== "boolean") {
      // Upgraded profiles that already have data or persisted settings skip first-run setup.
      const hasExistingData = Boolean(
        raw ||
          this.#database.prepare("SELECT 1 FROM applications LIMIT 1").get() ||
          this.#database.prepare("SELECT 1 FROM companies LIMIT 1").get() ||
          this.#database.prepare("SELECT 1 FROM boards LIMIT 1").get(),
      );
      onboardingComplete = hasExistingData;
    }
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      onboardingComplete,
      firstActionHintDismissed:
        typeof parsed.firstActionHintDismissed === "boolean"
          ? parsed.firstActionHintDismissed
          : onboardingComplete,
    };
  }

  updateDesktopSettings(patch: Partial<DesktopSettings>): DesktopSettings {
    return this.write(() => {
      const current = this.getDesktopSettings();
      const next: DesktopSettings = { ...current, ...patch };
      this.setPreferenceRow("settings", JSON.stringify(next));
      return next;
    });
  }

  private mapApplicationToParityDTO(
    a: Record<string, any>,
    companyName: string,
    appRounds: Record<string, any>[],
  ): ParityApplicationDTO {
    const key = (row: Record<string, any>) => row.external_key || String(row.id);
    const employment =
      a.employment ||
      (a.work_mode === "internship" ? "Internship" : "Full-time");

    return {
      id: key(a),
      company: companyName,
      role: a.role,
      stage: a.status as ApplicationStatus,
      location: a.location || "",
      source: a.source || "",
      url: a.posting_url || "",
      applied: a.applied_date ? String(a.applied_date).slice(0, 10) : "",
      updated: toLocalDisplayDate(a.updated_at || a.created_at || a.applied_date),
      deletedAt: a.deleted_at || null,
      employment,
      workMode: a.work_mode_v2 || "",
      compensation: a.compensation || "",
      outcome: a.outcome || "",
      nextAction: a.next_action_override || "",
      followUpDone: Boolean(a.follow_up_done),
      resumeId: a.resume_used || null,
      resumeName: getResumeDisplayFileName(a.resume_used),
      notes: a.notes || "",
      offer: a.offer_package || "",
      joining: a.joining_date || "",
      rejection: a.rejection_reason || "",
      rounds: appRounds
        .sort((r1, r2) => (r1.position ?? 0) - (r2.position ?? 0) || r1.id - r2.id)
        .map((r) => {
          const rawDate = r.scheduled_date ? String(r.scheduled_date) : "";
          const timeFromIso = rawDate.length > 10 && rawDate[10] === "T" ? rawDate.slice(11, 16) : "";
          return {
            id: key(r),
            title: (r.title && String(r.title).trim()) || r.type || "Round",
            date: rawDate.slice(0, 10),
            time: r.scheduled_time || timeFromIso || "",
            status: mapRoundStatusToParity(r.status),
            nextAction: r.next_action || "",
            technicalTopics: r.topics_asked || "",
            outcome: r.outcome || "",
            prep: r.prep_notes_md || "",
            notes: r.interview_notes_md || "",
            type: r.type,
            resume: r.resume_used || "",
          };
        }),
    };
  }

  loadParityWorkspace(): ParityWorkspaceDTO {
    const companies = this.#database.prepare("SELECT * FROM companies ORDER BY id").all() as Record<string, any>[];
    const applications = this.#database
      .prepare("SELECT * FROM applications ORDER BY created_at DESC, id DESC")
      .all() as Record<string, any>[];
    const rounds = this.#database
      .prepare("SELECT * FROM rounds ORDER BY application_id, position ASC, id ASC")
      .all() as Record<string, any>[];
    const boards = this.#database.prepare("SELECT * FROM boards ORDER BY id").all() as Record<string, any>[];

    const key = (row: Record<string, any>) => row.external_key || String(row.id);
    const companyById = new Map<number, string>();
    for (const c of companies) companyById.set(c.id, c.name);

    const roundsByApp = new Map<number, Record<string, any>[]>();
    for (const r of rounds) {
      const arr = roundsByApp.get(r.application_id) || [];
      arr.push(r);
      roundsByApp.set(r.application_id, arr);
    }

    const now = Date.now();
    const mappedApps: ParityApplicationDTO[] = [];
    for (const a of applications) {
      if (a.deleted_at && isDeletionExpired(a.deleted_at, now)) continue;
      mappedApps.push(
        this.mapApplicationToParityDTO(
          a,
          companyById.get(a.company_id) || "",
          roundsByApp.get(a.id) || [],
        ),
      );
    }

    return {
      version: 1,
      demo: false,
      companies: companies.map((c) => ({
        name: c.name,
        domain: c.domain || "",
        overview: c.overview || "",
        notes: c.notes || "",
      })),
      applications: mappedApps,
      boards: boards.map((b) => ({
        id: key(b),
        name: b.name,
        url: b.url || "",
        frequency: b.check_every_days,
        checked: b.last_checked_at ? toLocalDisplayDate(b.last_checked_at) : "",
      })),
      settings: this.getDesktopSettings(),
    };
  }

  createParityApplication(input: {
    company: string;
    role: string;
    stage: ApplicationStatus;
    applied?: string;
    location?: string;
    employment?: string;
    source?: string;
    url?: string;
  }): ParityApplicationDTO {
    const companyName = input.company.trim();
    const role = input.role.trim();
    if (!companyName || !role) {
      throw new Error("Company and role are required");
    }
    const stage = ApplicationStatuses.includes(input.stage) ? input.stage : "Applied";
    const employment = input.employment?.trim() || "Full-time";
    const legacyWorkMode: WorkMode | null =
      employment === "Internship"
        ? "internship"
        : employment === "Full-time"
          ? "full-time"
          : null;
    const extKey = crypto.randomUUID();

    return this.write(() => {
      const existing = this.#database
        .prepare("SELECT * FROM companies WHERE name = ? COLLATE NOCASE")
        .get(companyName) as Record<string, any> | undefined;
      const companyRow =
        existing ??
        (this.#database
          .prepare("INSERT INTO companies (name) VALUES (?) RETURNING *")
          .get(companyName) as Record<string, any>);

      const inserted = this.#database
        .prepare(`
          INSERT INTO applications (
            external_key, company_id, role, status, location, work_mode, employment,
            source, posting_url, applied_date
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          RETURNING *
        `)
        .get(
          extKey,
          companyRow.id,
          role,
          stage,
          input.location || "",
          legacyWorkMode,
          employment,
          input.source || "",
          input.url || "",
          input.applied ?? "",
        ) as Record<string, any>;

      return this.mapApplicationToParityDTO(inserted, companyRow.name, []);
    });
  }

  updateParityApplication(idOrKey: string, patch: Partial<ParityApplicationDTO>): ParityApplicationDTO {
    let oldResumeToCheck: string | null = null;

    const updatedDto = this.write(() => {
      const appId = this.resolveApplicationId(idOrKey);
      if (appId === null) throw new Error(`Application ${idOrKey} not found`);
      const current = this.#database
        .prepare("SELECT * FROM applications WHERE id = ?")
        .get(appId) as Record<string, any>;

      if (patch.resumeId !== undefined && current.resume_used && patch.resumeId !== current.resume_used) {
        oldResumeToCheck = current.resume_used;
      }

      const role = patch.role !== undefined ? patch.role.trim() : current.role;
      if (!role) throw new Error("Role cannot be empty");
      const status = patch.stage !== undefined ? patch.stage : current.status;
      if (!ApplicationStatuses.includes(status)) {
        throw new Error(`Invalid status: ${status}`);
      }
      const employment = patch.employment !== undefined ? patch.employment : (current.employment || (current.work_mode === "internship" ? "Internship" : "Full-time"));
      const legacyWorkMode =
        employment === "Internship"
          ? "internship"
          : employment === "Full-time"
            ? "full-time"
            : null;

      this.#database
        .prepare(`
          UPDATE applications SET
            role = ?, status = ?, location = ?, work_mode = ?, employment = ?,
            work_mode_v2 = ?, compensation = ?, notes = ?, outcome = ?, deleted_at = ?,
            source = ?, posting_url = ?, applied_date = ?, resume_used = ?,
            next_action_override = ?, offer_package = ?, rejection_reason = ?, follow_up_done = ?
          WHERE id = ?
        `)
        .run(
          role,
          status,
          patch.location !== undefined ? patch.location : current.location,
          legacyWorkMode,
          employment,
          patch.workMode !== undefined ? patch.workMode : current.work_mode_v2,
          patch.compensation !== undefined ? patch.compensation : current.compensation,
          patch.notes !== undefined ? patch.notes : current.notes,
          patch.outcome !== undefined ? patch.outcome : current.outcome,
          patch.deletedAt !== undefined ? patch.deletedAt : current.deleted_at,
          patch.source !== undefined ? patch.source : current.source,
          patch.url !== undefined ? patch.url : current.posting_url,
          patch.applied !== undefined ? patch.applied : current.applied_date,
          patch.resumeId !== undefined ? patch.resumeId : current.resume_used,
          patch.nextAction !== undefined ? patch.nextAction : current.next_action_override,
          patch.offer !== undefined ? patch.offer : current.offer_package,
          patch.rejection !== undefined ? patch.rejection : current.rejection_reason,
          patch.followUpDone !== undefined ? (patch.followUpDone ? 1 : 0) : (current.follow_up_done ?? 0),
          appId,
        );

      const refreshed = this.#database
        .prepare("SELECT * FROM applications WHERE id = ?")
        .get(appId) as Record<string, any>;
      const company = this.getCompany(refreshed.company_id);
      const rounds = this.#database
        .prepare("SELECT * FROM rounds WHERE application_id = ? ORDER BY position ASC, id ASC")
        .all(appId) as Record<string, any>[];
      return this.mapApplicationToParityDTO(refreshed, company?.name || "", rounds);
    });

    if (oldResumeToCheck) {
      this.cleanupUnreferencedManagedFiles([oldResumeToCheck]);
    }
    return updatedDto;
  }

  softDeleteApplication(idOrKey: string): boolean {
    return this.write(() => {
      const appId = this.resolveApplicationId(idOrKey);
      if (appId === null) return false;
      const res = this.#database
        .prepare("UPDATE applications SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL")
        .run(new Date().toISOString(), appId);
      return res.changes > 0;
    });
  }

  restoreApplication(
    idOrKey: string,
    expectedDeletedAt?: string,
    now = Date.now(),
  ): { ok: boolean; expired?: boolean } {
    return this.write(() => {
      const appId = this.resolveApplicationId(idOrKey);
      if (appId === null) return { ok: false, expired: true };
      const row = this.#database
        .prepare("SELECT id, deleted_at FROM applications WHERE id = ?")
        .get(appId) as { id: number; deleted_at: string | null } | undefined;
      if (!row || !row.deleted_at) return { ok: false };
      if (expectedDeletedAt && row.deleted_at !== expectedDeletedAt) {
        return { ok: false };
      }
      if (isDeletionExpired(row.deleted_at, now)) {
        return { ok: false, expired: true };
      }
      this.#database
        .prepare(
          "UPDATE applications SET deleted_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
        )
        .run(appId);
      return { ok: true };
    });
  }

  purgeExpiredApplications(now = Date.now()): number {
    const rows = this.#database
      .prepare("SELECT id, deleted_at, resume_used FROM applications WHERE deleted_at IS NOT NULL")
      .all() as { id: number; deleted_at: string; resume_used: string | null }[];

    const expired = rows.filter((r) => isDeletionExpired(r.deleted_at, now));
    if (!expired.length) {
      this.cleanupUnreferencedManagedFiles([]);
      return 0;
    }

    const candidateFiles: string[] = [];
    this.write(() => {
      for (const app of expired) {
        if (app.resume_used) candidateFiles.push(app.resume_used);
        const roundFiles = this.#database
          .prepare("SELECT resume_used FROM rounds WHERE application_id = ? AND resume_used IS NOT NULL AND resume_used != ''")
          .all(app.id) as { resume_used: string }[];
        for (const rf of roundFiles) candidateFiles.push(rf.resume_used);
        this.#database.prepare("DELETE FROM applications WHERE id = ?").run(app.id);
      }
      this.queuePendingFileDeletes(candidateFiles);
    });

    this.cleanupUnreferencedManagedFiles(candidateFiles);
    return expired.length;
  }

  updateParityCompany(name: string, patch: Partial<ParityCompanyDTO>): ParityCompanyDTO {
    return this.write(() => {
      const current = this.#database
        .prepare("SELECT * FROM companies WHERE name = ? COLLATE NOCASE")
        .get(name.trim()) as Record<string, any> | undefined;
      if (!current) throw new Error(`Company ${name} not found`);

      const domain = patch.domain !== undefined ? patch.domain : (current.domain || "");
      const overview = patch.overview !== undefined ? patch.overview : (current.overview || "");
      const notes = patch.notes !== undefined ? patch.notes : (current.notes || "");

      this.#database
        .prepare(
          "UPDATE companies SET domain = ?, overview = ?, notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
        )
        .run(domain, overview, notes, current.id);

      this.#database
        .prepare(
          "UPDATE applications SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE company_id = ? AND deleted_at IS NULL",
        )
        .run(current.id);

      return {
        name: current.name,
        domain,
        overview,
        notes,
      };
    });
  }

  createParityRound(
    applicationIdOrKey: string,
    input: { title: string; date: string; time?: string },
  ): ParityApplicationDTO {
    const title = input.title.trim();
    const date = input.date.trim();
    if (!title || !date) throw new Error("Round title and date are required");

    return this.write(() => {
      const appId = this.resolveApplicationId(applicationIdOrKey);
      if (appId === null) throw new Error(`Application ${applicationIdOrKey} not found`);
      const app = this.#database
        .prepare("SELECT * FROM applications WHERE id = ?")
        .get(appId) as Record<string, any>;

      const maxPos = this.#database
        .prepare("SELECT COALESCE(MAX(position), -1) as max_p FROM rounds WHERE application_id = ?")
        .get(appId) as { max_p: number };

      if (["Saved", "Applied", "Screening", "OA"].includes(app.status)) {
        this.#database
          .prepare("UPDATE applications SET status = 'Interview' WHERE id = ?")
          .run(appId);
      }

      const extKey = crypto.randomUUID();
      this.#database
        .prepare(`
          INSERT INTO rounds (
            external_key, application_id, position, type, title, scheduled_date, scheduled_time, status
          ) VALUES (?, ?, ?, 'Custom', ?, ?, ?, 'upcoming')
        `)
        .run(extKey, appId, maxPos.max_p + 1, title, date, input.time || null);

      const refreshed = this.#database
        .prepare("SELECT * FROM applications WHERE id = ?")
        .get(appId) as Record<string, any>;
      const company = this.getCompany(refreshed.company_id);
      const rounds = this.#database
        .prepare("SELECT * FROM rounds WHERE application_id = ? ORDER BY position ASC, id ASC")
        .all(appId) as Record<string, any>[];
      return this.mapApplicationToParityDTO(refreshed, company?.name || "", rounds);
    });
  }

  updateParityRound(
    applicationIdOrKey: string,
    roundIdOrKey: string,
    patch: Partial<ParityRoundDTO>,
  ): ParityRoundDTO {
    return this.write(() => {
      const appId = this.resolveApplicationId(applicationIdOrKey);
      if (appId === null) throw new Error(`Application ${applicationIdOrKey} not found`);
      const roundId = this.resolveRoundId(appId, roundIdOrKey);
      if (roundId === null) throw new Error(`Round ${roundIdOrKey} not found`);

      const current = this.#database
        .prepare("SELECT * FROM rounds WHERE id = ?")
        .get(roundId) as Record<string, any>;

      const title = patch.title !== undefined ? (patch.title.trim() || current.title || current.type) : current.title;
      const date = patch.date !== undefined ? (patch.date.trim() || current.scheduled_date) : current.scheduled_date;
      const time = patch.time !== undefined ? patch.time : (current.scheduled_time ?? "");
      const status = patch.status !== undefined ? mapParityRoundStatusToDb(patch.status) : current.status;
      const nextAction = patch.nextAction !== undefined ? patch.nextAction : current.next_action;
      const technicalTopics = patch.technicalTopics !== undefined ? patch.technicalTopics : current.topics_asked;
      const outcome = patch.outcome !== undefined ? patch.outcome : current.outcome;
      const prep = patch.prep !== undefined ? patch.prep : current.prep_notes_md;
      const notes = patch.notes !== undefined ? patch.notes : current.interview_notes_md;

      const updated = this.#database
        .prepare(`
          UPDATE rounds SET
            title = ?, scheduled_date = ?, scheduled_time = ?, status = ?,
            next_action = ?, topics_asked = ?, outcome = ?, prep_notes_md = ?, interview_notes_md = ?,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?
          RETURNING *
        `)
        .get(title, date, time || null, status, nextAction ?? null, technicalTopics ?? null, outcome ?? null, prep ?? null, notes ?? null, roundId) as Record<string, any>;

      return {
        id: updated.external_key || String(updated.id),
        title: (updated.title && String(updated.title).trim()) || updated.type || "Round",
        date: (updated.scheduled_date || "").slice(0, 10),
        time: updated.scheduled_time || "",
        status: mapRoundStatusToParity(updated.status),
        nextAction: updated.next_action || "",
        technicalTopics: updated.topics_asked || "",
        outcome: updated.outcome || "",
        prep: updated.prep_notes_md || "",
        notes: updated.interview_notes_md || "",
      };
    });
  }

  reorderParityRounds(applicationIdOrKey: string, orderedRoundIds: string[]): ParityRoundDTO[] {
    return this.write(() => {
      const appId = this.resolveApplicationId(applicationIdOrKey);
      if (appId === null) throw new Error(`Application ${applicationIdOrKey} not found`);

      const currentRounds = this.#database
        .prepare("SELECT * FROM rounds WHERE application_id = ? ORDER BY position ASC, id ASC")
        .all(appId) as Record<string, any>[];

      // Avoid UNIQUE(application_id, position) collision by staging positive offset positions
      currentRounds.forEach((r, idx) => {
        this.#database
          .prepare("UPDATE rounds SET position = ? WHERE id = ?")
          .run(1000000 + idx, r.id);
      });

      const resolvedIds: number[] = [];
      for (const idOrKey of orderedRoundIds) {
        const rid = this.resolveRoundId(appId, idOrKey);
        if (rid !== null && !resolvedIds.includes(rid)) resolvedIds.push(rid);
      }
      for (const r of currentRounds) {
        if (!resolvedIds.includes(r.id)) resolvedIds.push(r.id);
      }

      resolvedIds.forEach((rid, idx) => {
        this.#database
          .prepare("UPDATE rounds SET position = ? WHERE id = ?")
          .run(idx, rid);
      });

      const updatedRows = this.#database
        .prepare("SELECT * FROM rounds WHERE application_id = ? ORDER BY position ASC, id ASC")
        .all(appId) as Record<string, any>[];

      return updatedRows.map((r) => ({
        id: r.external_key || String(r.id),
        title: (r.title && String(r.title).trim()) || r.type || "Round",
        date: (r.scheduled_date || "").slice(0, 10),
        time: r.scheduled_time || "",
        status: mapRoundStatusToParity(r.status),
        nextAction: r.next_action || "",
        technicalTopics: r.topics_asked || "",
        outcome: r.outcome || "",
        prep: r.prep_notes_md || "",
        notes: r.interview_notes_md || "",
      }));
    });
  }

  deleteParityRound(applicationIdOrKey: string, roundIdOrKey: string): boolean {
    return this.write(() => {
      const appId = this.resolveApplicationId(applicationIdOrKey);
      if (appId === null) return false;
      const roundId = this.resolveRoundId(appId, roundIdOrKey);
      if (roundId === null) return false;
      const res = this.#database.prepare("DELETE FROM rounds WHERE id = ?").run(roundId);
      return res.changes > 0;
    });
  }

  createParityBoard(input: { name: string; url: string; frequency: number }): ParityBoardDTO {
    const name = input.name.trim();
    if (!name) throw new Error("Board name cannot be empty");
    const extKey = crypto.randomUUID();
    return this.write(() => {
      const row = this.#database
        .prepare(
          "INSERT INTO boards (external_key, name, url, check_every_days, last_checked_at) VALUES (?, ?, ?, ?, NULL) RETURNING *",
        )
        .get(extKey, name, input.url.trim(), Math.max(1, Number(input.frequency) || 1)) as Record<string, any>;
      return {
        id: row.external_key || String(row.id),
        name: row.name,
        url: row.url || "",
        frequency: row.check_every_days,
        checked: row.last_checked_at ? toLocalDisplayDate(row.last_checked_at) : "",
      };
    });
  }

  updateParityBoard(idOrKey: string, patch: Partial<ParityBoardDTO>): ParityBoardDTO {
    return this.write(() => {
      const boardId = this.resolveBoardId(idOrKey);
      if (boardId === null) throw new Error(`Board ${idOrKey} not found`);
      const current = this.#database
        .prepare("SELECT * FROM boards WHERE id = ?")
        .get(boardId) as Record<string, any>;

      const name = patch.name !== undefined ? patch.name.trim() : current.name;
      const url = patch.url !== undefined ? patch.url : current.url;
      const frequency = patch.frequency !== undefined ? patch.frequency : current.check_every_days;
      const lastChecked =
        patch.checked !== undefined ? (patch.checked || null) : current.last_checked_at;

      const row = this.#database
        .prepare(
          "UPDATE boards SET name = ?, url = ?, check_every_days = ?, last_checked_at = ? WHERE id = ? RETURNING *",
        )
        .get(name, url, frequency, lastChecked, boardId) as Record<string, any>;

      return {
        id: row.external_key || String(row.id),
        name: row.name,
        url: row.url || "",
        frequency: row.check_every_days,
        checked: row.last_checked_at ? toLocalDisplayDate(row.last_checked_at) : "",
      };
    });
  }

  deleteParityBoard(idOrKey: string): boolean {
    return this.write(() => {
      const boardId = this.resolveBoardId(idOrKey);
      if (boardId === null) return false;
      const res = this.#database.prepare("DELETE FROM boards WHERE id = ?").run(boardId);
      return res.changes > 0;
    });
  }

  importParityWorkspace(rawJson: string): { ok: boolean; format: "web" | "desktop"; error?: string } {
    if (Buffer.byteLength(rawJson, "utf8") > 5 * 1024 * 1024) {
      return { ok: false, format: "web", error: "That file is not a valid Hound web backup." };
    }
    let parsed: any;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return { ok: false, format: "web", error: "That file is not a valid Hound web backup." };
    }
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, format: "web", error: "That file is not a valid Hound web backup." };
    }

    const isWebV1 = parsed.version === 1 && Array.isArray(parsed.applications) && Array.isArray(parsed.companies) && Array.isArray(parsed.boards);
    const isDesktopBackup = !isWebV1 && validStore(parsed);

    if (!isWebV1 && !isDesktopBackup) {
      return { ok: false, format: "web", error: "That file is not a valid Hound web backup." };
    }

    const existingManagedRefs: string[] = [];
    const oldApps = this.#database
      .prepare("SELECT resume_used FROM applications WHERE resume_used IS NOT NULL AND resume_used != ''")
      .all() as { resume_used: string }[];
    for (const row of oldApps) existingManagedRefs.push(row.resume_used);
    const oldRounds = this.#database
      .prepare("SELECT resume_used FROM rounds WHERE resume_used IS NOT NULL AND resume_used != ''")
      .all() as { resume_used: string }[];
    for (const row of oldRounds) existingManagedRefs.push(row.resume_used);

    const nativeSettings = this.getDesktopSettings();
    const customPath = nativeSettings.resumesPath || null;

    if (isWebV1) {
      // Validate Web Store v1 schema (allowing absent optional fields from older web v1 records)
      const text = (v: unknown): v is string => typeof v === "string" && v.length <= 200000;
      const optionalText = (v: unknown) => v === undefined || text(v);
      const validDate = (v: unknown) =>
        text(v) && (v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))));
      const uniqueIds = (rows: { id: string }[]) => new Set(rows.map((r) => r.id)).size === rows.length;

      try {
        const companyNames = new Set(
          (parsed.companies as any[]).map((c) => (typeof c?.name === "string" ? c.name.trim().toLowerCase() : "")),
        );
        const validWeb =
          typeof parsed.demo === "boolean" &&
          uniqueIds(parsed.applications) &&
          (parsed.applications as any[]).every(
            (a) =>
              a &&
              text(a.id) &&
              !!a.id &&
              text(a.company) &&
              !!a.company.trim() &&
              text(a.role) &&
              !!a.role.trim() &&
              ApplicationStatuses.includes(a.stage) &&
              [a.location, a.source, a.url, a.employment, a.nextAction, a.resumeName, a.notes, a.offer, a.rejection].every(text) &&
              [a.workMode, a.compensation, a.outcome].every(optionalText) &&
              validDate(a.applied) &&
              validDate(a.updated) &&
              (a.resumeId === null || text(a.resumeId)) &&
              typeof a.followUpDone === "boolean" &&
              Array.isArray(a.rounds) &&
              uniqueIds(a.rounds) &&
              a.rounds.every(
                (r: any) =>
                  r &&
                  text(r.id) &&
                  !!r.id &&
                  text(r.title) &&
                  !!r.title.trim() &&
                  validDate(r.date) &&
                  (r.time === undefined || r.time === "" || (typeof r.time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.time))) &&
                  [r.nextAction, r.technicalTopics, r.outcome].every(optionalText) &&
                  ["Upcoming", "Completed", "Skipped"].includes(r.status) &&
                  text(r.prep) &&
                  text(r.notes),
              ) &&
              companyNames.has(a.company.trim().toLowerCase()),
          ) &&
          (parsed.companies as any[]).every(
            (c) => c && text(c.name) && !!c.name.trim() && [c.domain, c.overview, c.notes].every(text),
          ) &&
          companyNames.size === parsed.companies.length &&
          uniqueIds(parsed.boards) &&
          (parsed.boards as any[]).every(
            (b) =>
              b &&
              text(b.id) &&
              !!b.id &&
              text(b.name) &&
              !!b.name.trim() &&
              text(b.url) &&
              Number.isInteger(b.frequency) &&
              b.frequency > 0 &&
              validDate(b.checked),
          ) &&
          !!parsed.settings &&
          text(parsed.settings.name) &&
          text(parsed.settings.country) &&
          Number.isInteger(parsed.settings.followUpDays) &&
          parsed.settings.followUpDays > 0;

        if (!validWeb) {
          return { ok: false, format: "web", error: "That file is not a valid Hound web backup." };
        }
      } catch {
        return { ok: false, format: "web", error: "That file is not a valid Hound web backup." };
      }

      // Strip demo fixtures and drop soft-deleted rows from web restores
      const sampleNames = new Set(["Linear", "Vercel", "Notion", "Figma", "Stripe", "Raycast", "Framer", "Spotify"]);
      let apps = (parsed.applications as any[]).filter((a) => !a.deletedAt);
      let companies = parsed.companies as any[];
      let boards = parsed.boards as any[];
      if (parsed.demo) {
        apps = apps.filter((a) => !/^demo-\d+$/.test(a.id));
        companies = companies.filter(
          (c) => !sampleNames.has(c.name) || apps.some((a) => a.company === c.name),
        );
        boards = boards.filter((b) => !["board-1", "board-2"].includes(b.id));
      }

      this.write(() => {
        this.#database.exec("DELETE FROM rounds; DELETE FROM applications; DELETE FROM companies; DELETE FROM boards;");
        const companyIds = new Map<string, number>();
        const addCompany = this.#database.prepare(
          "INSERT INTO companies (external_key, name, overview, notes, domain) VALUES (?, ?, ?, ?, ?)",
        );
        for (const c of companies) {
          const canonical = c.name.trim();
          const id = Number(
            addCompany.run(crypto.randomUUID(), canonical, c.overview || "", c.notes || "", c.domain || "").lastInsertRowid,
          );
          companyIds.set(canonical.toLowerCase(), id);
        }

        const addApp = this.#database.prepare(`
          INSERT INTO applications (
            external_key, company_id, role, status, location, work_mode, employment,
            work_mode_v2, compensation, notes, outcome, source, posting_url, applied_date,
            resume_used, next_action_override, offer_package, rejection_reason,
            updated_at, follow_up_done, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
        `);
        const addRound = this.#database.prepare(`
          INSERT INTO rounds (
            external_key, application_id, position, type, title, scheduled_date, scheduled_time,
            status, next_action, prep_notes_md, interview_notes_md, topics_asked, outcome
          ) VALUES (?, ?, ?, 'Custom', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        // Insert oldest-first so ORDER BY created_at DESC, id DESC reproduces imported order!
        for (let idx = apps.length - 1; idx >= 0; idx--) {
          const a = apps[idx];
          const compId = companyIds.get(a.company.trim().toLowerCase())!;
          const emp = a.employment || "Full-time";
          const legacyMode = emp === "Internship" ? "internship" : emp === "Full-time" ? "full-time" : null;
          const updatedAt = a.updated || localIsoDay();
          const createdStamp = new Date(Date.now() - idx * 10).toISOString();
          const res = addApp.run(
            crypto.randomUUID(),
            compId,
            a.role.trim(),
            a.stage,
            a.location || "",
            legacyMode,
            emp,
            a.workMode || "",
            a.compensation || "",
            a.notes || "",
            a.outcome || "",
            a.source || "",
            a.url || "",
            a.applied || "",
            a.nextAction && a.nextAction.trim() ? a.nextAction.trim() : null,
            a.offer || "",
            a.rejection || "",
            updatedAt,
            a.followUpDone ? 1 : 0,
            createdStamp,
          );

          (a.rounds as any[]).forEach((r, position) => {
            addRound.run(
              crypto.randomUUID(),
              res.lastInsertRowid,
              position,
              r.title.trim(),
              r.date || "",
              r.time || null,
              mapParityRoundStatusToDb(r.status),
              r.nextAction || null,
              r.prep || "",
              r.notes || "",
              r.technicalTopics || null,
              r.outcome || null,
            );
          });
        }

        const addBoard = this.#database.prepare(
          "INSERT INTO boards (external_key, name, url, check_every_days, last_checked_at) VALUES (?, ?, ?, ?, ?)",
        );
        for (const b of boards) {
          addBoard.run(crypto.randomUUID(), b.name.trim(), b.url || "", b.frequency, b.checked || null);
        }

        const mergedSettings: DesktopSettings = {
          ...nativeSettings,
          name: parsed.settings.name.trim().slice(0, 60),
          country: parsed.settings.country,
          followUpDays: parsed.settings.followUpDays,
          onboardingComplete: true,
        };
        this.setPreferenceRow("settings", JSON.stringify(mergedSettings));
        this.queuePendingFileDeletes(existingManagedRefs);
      });

      this.cleanupUnreferencedManagedFiles(existingManagedRefs);
      return { ok: true, format: "web" };
    }

    // Desktop legacy Store format
    const desktopData = parsed as Store;
    this.write(() => {
      this.#database.exec("DELETE FROM rounds; DELETE FROM applications; DELETE FROM companies; DELETE FROM boards;");
      const companyIds = new Map<string, number>();
      const addCompany = this.#database.prepare(
        "INSERT INTO companies (external_key, name, overview, notes, domain, color) VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const c of desktopData.companies) {
        const existing = this.#database
          .prepare("SELECT id FROM companies WHERE name = ? COLLATE NOCASE")
          .get(c.name.trim()) as { id: number } | undefined;
        const id =
          existing?.id ??
          Number(
            addCompany.run(crypto.randomUUID(), c.name.trim(), c.description, c.notes, c.domain, c.color).lastInsertRowid,
          );
        companyIds.set(c.id, id);
      }

      const addApp = this.#database.prepare(`
        INSERT INTO applications (
          external_key, company_id, role, status, location, work_mode, employment,
          source, posting_url, applied_date, resume_used, next_action_override,
          offer_package, joining_date, rejection_reason, updated_at, follow_up_done, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const addRound = this.#database.prepare(`
        INSERT INTO rounds (
          external_key, application_id, position, type, title, scheduled_date, status,
          next_action, resume_used, prep_notes_md, interview_notes_md, topics_asked
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const orderedApps = desktopData.applications.slice().reverse();
      orderedApps.forEach((a, idx) => {
        const safeResume =
          a.resume && isManagedResumeRelativePath(this.#userData, a.resume, customPath) ? a.resume : null;
        const createdStamp = new Date(Date.now() - (orderedApps.length - idx) * 10).toISOString();
        const res = addApp.run(
          crypto.randomUUID(),
          companyIds.get(a.companyId),
          a.role.trim(),
          a.stage,
          a.location,
          a.mode.toLowerCase(),
          a.mode,
          a.source,
          a.url,
          a.applied,
          safeResume,
          a.nextActionOverride && a.nextActionOverride.trim() ? a.nextActionOverride.trim() : null,
          a.offer,
          a.joining,
          a.rejection,
          a.updated,
          a.followUpDone ? 1 : 0,
          createdStamp,
        );
        a.rounds.forEach((r, position) => {
          const safeRoundResume =
            r.resume && isManagedResumeRelativePath(this.#userData, r.resume, customPath) ? r.resume : null;
          addRound.run(
            crypto.randomUUID(),
            res.lastInsertRowid,
            position,
            r.type,
            r.title || null,
            r.date,
            mapParityRoundStatusToDb(r.status),
            r.nextAction,
            safeRoundResume,
            r.prep,
            r.notes,
            r.topics || null,
          );
        });
      });

      const addBoard = this.#database.prepare(
        "INSERT INTO boards (external_key, name, url, check_every_days, last_checked_at, color) VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const b of desktopData.boards) {
        addBoard.run(crypto.randomUUID(), b.name.trim(), b.url, b.frequency, b.checked, b.color);
      }

      const mergedSettings: DesktopSettings = {
        ...nativeSettings,
        name: desktopData.settings.name || nativeSettings.name,
        country: desktopData.settings.country || nativeSettings.country,
        followUpDays: desktopData.settings.followUpDays ?? nativeSettings.followUpDays,
        onboardingComplete: true,
      };
      this.setPreferenceRow("settings", JSON.stringify(mergedSettings));
      this.queuePendingFileDeletes(existingManagedRefs);
    });

    this.cleanupUnreferencedManagedFiles(existingManagedRefs);
    return { ok: true, format: "desktop" };
  }

  clearParityWorkspace(): boolean {
    const candidateFiles: string[] = [];
    const oldApps = this.#database
      .prepare("SELECT resume_used FROM applications WHERE resume_used IS NOT NULL AND resume_used != ''")
      .all() as { resume_used: string }[];
    for (const row of oldApps) candidateFiles.push(row.resume_used);
    const oldRounds = this.#database
      .prepare("SELECT resume_used FROM rounds WHERE resume_used IS NOT NULL AND resume_used != ''")
      .all() as { resume_used: string }[];
    for (const row of oldRounds) candidateFiles.push(row.resume_used);

    this.write(() => {
      this.#database.exec("DELETE FROM rounds; DELETE FROM applications; DELETE FROM companies; DELETE FROM boards;");
      this.queuePendingFileDeletes(candidateFiles);
    });

    this.cleanupUnreferencedManagedFiles(candidateFiles);
    return true;
  }

  // ==========================================
  // WORKSPACE LOAD / SAVE (for existing compatibility)
  // ==========================================

  loadWorkspace(): Store {
    const companies = this.#database.prepare("SELECT * FROM companies ORDER BY id").all() as Record<
      string,
      any
    >[];
    const applications = this.#database
      .prepare("SELECT * FROM applications WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC")
      .all() as Record<string, any>[];
    const rounds = this.#database
      .prepare("SELECT * FROM rounds ORDER BY application_id, position")
      .all() as Record<string, any>[];
    const boards = this.#database.prepare("SELECT * FROM boards ORDER BY id").all() as Record<
      string,
      any
    >[];
    const preferences = this.#database
      .prepare("SELECT value FROM preferences WHERE key = 'settings'")
      .get() as { value: string } | undefined;
    const key = (row: Record<string, any>) => row.external_key || String(row.id);
    return {
      companies: companies.map((c) => ({
        id: key(c),
        name: c.name,
        domain: c.domain,
        color: c.color,
        description: c.overview || "",
        notes: c.notes || "",
      })),
      applications: applications.map((a) => {
        const appRounds = rounds.filter((r) => r.application_id === a.id);
        const derived = deriveNextAction(a, appRounds as any);
        return {
          id: key(a),
          companyId: key(companies.find((c) => c.id === a.company_id)!),
          role: a.role,
          location: a.location || "",
          mode: a.work_mode === "internship" ? "Internship" : "Full-time",
          source: a.source || "",
          url: a.posting_url || "",
          applied: a.applied_date || "",
          updated: a.updated_at || a.created_at || a.applied_date || "",
          stage: a.status as WorkspaceApplication["stage"],
          nextAction: derived,
          nextActionOverride: a.next_action_override || "",
          resume: a.resume_used || "",
          offer: a.offer_package || "",
          joining: a.joining_date || "",
          rejection: a.rejection_reason || "",
          topics: deriveTechnicalTopics(appRounds as any).join(", "),
          followUpDone: Boolean(a.follow_up_done),
          rounds: appRounds
            .sort((r1, r2) => (r1.position ?? 0) - (r2.position ?? 0))
            .map((r) => ({
              id: key(r),
              position: r.position ?? 0,
              type: r.type,
              title: r.title || "",
              date: r.scheduled_date || "",
              status: (r.status as WorkspaceRound["status"]) || "upcoming",
              nextAction: r.next_action || "",
              resume: r.resume_used || "",
              prep: r.prep_notes_md || "",
              notes: r.interview_notes_md || "",
              topics: r.topics_asked || "",
            })),
        };
      }),
      boards: boards.map((b) => ({
        id: key(b),
        name: b.name,
        url: b.url || "",
        frequency: b.check_every_days,
        checked: b.last_checked_at || new Date(0).toISOString(),
        color: b.color,
      })),
      settings: preferences
        ? {
            name: "Alex",
            notifications: true,
            launchOnLogin: true,
            followUpDays: 7,
            schedulerEnabled: true,
            country: "India",
            ...JSON.parse(preferences.value),
          }
        : {
            name: "Alex",
            notifications: true,
            launchOnLogin: true,
            followUpDays: 7,
            schedulerEnabled: true,
            country: "India",
          },
    };
  }

  saveWorkspace(data: unknown): Store {
    if (!validStore(data)) throw new Error("Invalid workspace");
    this.write(() => {
      this.#database.exec(
        "DELETE FROM rounds; DELETE FROM applications; DELETE FROM companies; DELETE FROM boards;",
      );
      const companyIds = new Map<string, number>();
      const addCompany = this.#database.prepare(
        "INSERT INTO companies (external_key, name, overview, notes, domain, color) VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const company of data.companies) {
        const existing = this.#database
          .prepare("SELECT id FROM companies WHERE name = ? COLLATE NOCASE")
          .get(company.name.trim()) as { id: number } | undefined;
        const id =
          existing?.id ??
          Number(
            addCompany.run(
              company.id,
              company.name.trim(),
              company.description,
              company.notes,
              company.domain,
              company.color,
            ).lastInsertRowid,
          );
        companyIds.set(company.id, id);
      }
      const addApplication = this.#database.prepare(`INSERT INTO applications
        (external_key, company_id, role, status, location, work_mode, employment, source, posting_url, applied_date, resume_used, next_action_override,
        offer_package, joining_date, rejection_reason, technical_topics, updated_at, follow_up_done, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const addRound = this.#database.prepare(`INSERT INTO rounds
        (external_key, application_id, position, type, title, scheduled_date, status, next_action, resume_used, prep_notes_md, interview_notes_md, topics_asked)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const a of data.applications.slice().reverse()) {
        const result = addApplication.run(
          a.id,
          companyIds.get(a.companyId),
          a.role.trim(),
          a.stage,
          a.location,
          a.mode.toLowerCase(),
          a.mode,
          a.source,
          a.url,
          a.applied,
          a.resume,
          a.nextActionOverride && a.nextActionOverride.trim().length > 0 ? a.nextActionOverride.trim() : null,
          a.offer,
          a.joining,
          a.rejection,
          null,
          a.updated,
          a.followUpDone ? 1 : 0,
          a.applied || new Date().toISOString(),
        );
        a.rounds.forEach((r, position) =>
          addRound.run(
            r.id,
            result.lastInsertRowid,
            position,
            r.type,
            r.title || null,
            r.date,
            r.status,
            r.nextAction,
            r.resume,
            r.prep,
            r.notes,
            r.topics || null,
          ),
        );
      }
      const addBoard = this.#database.prepare(
        "INSERT INTO boards (external_key, name, url, check_every_days, last_checked_at, color) VALUES (?, ?, ?, ?, ?, ?)",
      );
      data.boards.forEach((b) =>
        addBoard.run(b.id, b.name.trim(), b.url, b.frequency, b.checked, b.color),
      );
      this.#database
        .prepare(
          "INSERT INTO preferences (key, value) VALUES ('settings', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .run(JSON.stringify(data.settings));
    });
    return this.loadWorkspace();
  }

  get userData(): string {
    return this.#userData;
  }

  performDailyBackup(): string | null {
    const today = localIsoDay();
    const backupsDir = join(this.#userData, "backups");
    mkdirSync(backupsDir, { recursive: true });

    const backupFile = join(backupsDir, `hound-backup-${today}.db`);
    if (!existsSync(backupFile)) {
      try {
        this.#database.prepare("VACUUM INTO ?").run(backupFile);
      } catch {
        try {
          copyFileSync(join(this.#userData, "nudge.db"), backupFile);
        } catch (e) {
          console.error("Backup failed:", e);
        }
      }
    }

    try {
      const files = readdirSync(backupsDir)
        .filter((f) => f.endsWith(".db"))
        .sort();
      while (files.length > 7) {
        const oldest = files.shift();
        if (oldest) {
          try {
            unlinkSync(join(backupsDir, oldest));
          } catch {}
        }
      }
    } catch (e) {
      console.error("Could not prune old backups:", e);
    }

    return backupFile;
  }

  close() {
    this.#database.close();
  }
}
