export const stages = [
  "Saved",
  "Applied",
  "Screening",
  "OA",
  "Interview",
  "Offer",
  "Rejected",
  "Ghosted",
  "Withdrawn",
] as const;
export type Stage = (typeof stages)[number];
export type Round = {
  id: string;
  title: string;
  date: string;
  status: "Upcoming" | "Completed" | "Skipped";
  time?: string;
  nextAction?: string;
  technicalTopics?: string;
  outcome?: string;
  prep: string;
  notes: string;
};
export type Application = {
  id: string;
  company: string;
  role: string;
  stage: Stage;
  location: string;
  source: string;
  url: string;
  applied: string;
  updated: string;
  deletedAt?: string | null;
  employment: string;
  workMode?: string;
  compensation?: string;
  outcome?: string;
  nextAction: string;
  followUpDone: boolean;
  resumeId: string | null;
  resumeName: string;
  notes: string;
  offer: string;
  rejection: string;
  rounds: Round[];
};
export type Board = {
  id: string;
  name: string;
  url: string;
  frequency: number;
  checked: string;
};
export type Company = {
  name: string;
  domain: string;
  overview: string;
  notes: string;
};
export type Store = {
  version: 1;
  applications: Application[];
  companies: Company[];
  boards: Board[];
  settings: {
    name: string;
    followUpDays: number;
    country: string;
    notifications?: boolean;
    launchOnLogin?: boolean;
    schedulerEnabled?: boolean;
    resumesPath?: string;
    theme?: "light" | "dark";
    sidebarCollapsed?: boolean;
    onboardingComplete?: boolean;
    roleFamilies?: string[];
    firstActionHintDismissed?: boolean;
  };
  demo: boolean;
};
export const archivedStages: readonly Stage[] = [
  "Rejected",
  "Ghosted",
  "Withdrawn",
];
export const terminal: readonly Stage[] = ["Offer", ...archivedStages];
export const active = (a: Application) =>
  !a.deletedAt && !terminal.includes(a.stage) && a.stage !== "Saved";
export function day(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function addDays(date: string, count: number) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + count);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addUtcMonths(date: Date, months: number) {
  const due = new Date(date);
  const originalDay = due.getUTCDate();
  due.setUTCMonth(due.getUTCMonth() + months + 1, 0);
  due.setUTCDate(Math.min(originalDay, due.getUTCDate()));
  return due;
}
export function applicationDeletionDeadline(deletedAt: string) {
  return addUtcMonths(new Date(deletedAt), 1);
}
export function applicationDeletionExpired(a: Application, now = Date.now()) {
  return Boolean(
    a.deletedAt && applicationDeletionDeadline(a.deletedAt).getTime() <= now,
  );
}
export function ghostingReviewDue(a: Application, today = day()) {
  const lastActivity = a.updated || a.applied;
  if (!active(a) || !lastActivity) return false;

  const due = addUtcMonths(new Date(`${lastActivity}T12:00:00Z`), 2);
  return due.getTime() <= Date.parse(`${today}T12:00:00Z`);
}
export function nextAction(a: Application, followUpDays = 7, today = day()) {
  if (a.deletedAt) return "";
  if (a.nextAction.trim()) return a.nextAction.trim();
  if (terminal.includes(a.stage))
    return a.stage === "Offer" ? "Review offer" : "";
  const upcoming = a.rounds.filter((r) => r.status === "Upcoming");
  const round =
    upcoming
      .filter((r) => r.date)
      .sort((x, y) =>
        `${x.date}T${x.time ?? ""}`.localeCompare(`${y.date}T${y.time ?? ""}`),
      )[0] ?? upcoming[0];
  if (round)
    return (
      round.nextAction?.trim() ||
      [round.title, round.date && formatDate(round.date), round.time]
        .filter(Boolean)
        .join(" · ")
    );
  if (
    a.applied &&
    active(a) &&
    !a.followUpDone &&
    addDays(a.applied, followUpDays) <= today
  )
    return "Follow up";
  return "";
}
export function formatDate(value: string) {
  return value
    ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })
    : "—";
}
export function safeUrl(value: string) {
  try {
    const url = new URL(
      /^https?:\/\//i.test(value) ? value : `https://${value}`,
    );
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
export function emptyStore(): Store {
  return {
    version: 1,
    demo: false,
    applications: [],
    companies: [],
    boards: [],
    settings: { name: "", followUpDays: 7, country: "India" },
  };
}
export function exportWebV1Payload(store: Store): Store {
  return {
    version: 1,
    demo: false,
    applications: store.applications.filter((a) => !a.deletedAt),
    companies: store.companies,
    boards: store.boards,
    settings: {
      name: store.settings.name || "",
      followUpDays: store.settings.followUpDays || 7,
      country: store.settings.country || "India",
    },
  };
}
export function validStore(value: unknown): value is Store {
  if (!value || typeof value !== "object") return false;
  const s = value as Store;
  const text = (v: unknown): v is string =>
    typeof v === "string" && v.length <= 200000;
  const optionalText = (v: unknown) => v === undefined || text(v);
  const date = (v: unknown) =>
    text(v) &&
    (v === "" ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))));
  const timestamp = (v: unknown) => {
    if (!text(v) || !/^\d{4}-/.test(v)) return false;
    const parsed = new Date(v);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString() === v;
  };
  const unique = (rows: { id: string }[]) =>
    new Set(rows.map((r) => r.id)).size === rows.length;
  try {
    return (
      s.version === 1 &&
      typeof s.demo === "boolean" &&
      Array.isArray(s.applications) &&
      unique(s.applications) &&
      s.applications.every(
        (a) =>
          !!a &&
          text(a.id) &&
          !!a.id &&
          text(a.company) &&
          !!a.company.trim() &&
          text(a.role) &&
          !!a.role.trim() &&
          stages.includes(a.stage) &&
          [
            a.location,
            a.source,
            a.url,
            a.employment,
            a.nextAction,
            a.resumeName,
            a.notes,
            a.offer,
            a.rejection,
          ].every(text) &&
          [a.workMode, a.compensation, a.outcome].every(optionalText) &&
          date(a.applied) &&
          date(a.updated) &&
          (a.deletedAt == null || timestamp(a.deletedAt)) &&
          (a.resumeId === null || text(a.resumeId)) &&
          typeof a.followUpDone === "boolean" &&
          Array.isArray(a.rounds) &&
          unique(a.rounds) &&
          a.rounds.every(
            (r) =>
              !!r &&
              text(r.id) &&
              !!r.id &&
              text(r.title) &&
              !!r.title.trim() &&
              date(r.date) &&
              (r.time === undefined ||
                r.time === "" ||
                (typeof r.time === "string" &&
                  /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.time))) &&
              [r.nextAction, r.technicalTopics, r.outcome].every(
                optionalText,
              ) &&
              ["Upcoming", "Completed", "Skipped"].includes(r.status) &&
              text(r.prep) &&
              text(r.notes),
          ),
      ) &&
      Array.isArray(s.companies) &&
      s.companies.every(
        (c) =>
          !!c &&
          text(c.name) &&
          !!c.name.trim() &&
          [c.domain, c.overview, c.notes].every(text),
      ) &&
      new Set(s.companies.map((c) => c.name.trim().toLowerCase())).size ===
        s.companies.length &&
      s.applications.every((a) =>
        s.companies.some((c) => c.name === a.company),
      ) &&
      Array.isArray(s.boards) &&
      unique(s.boards) &&
      s.boards.every(
        (b) =>
          !!b &&
          text(b.id) &&
          text(b.name) &&
          !!b.name.trim() &&
          text(b.url) &&
          Number.isInteger(b.frequency) &&
          b.frequency > 0 &&
          date(b.checked),
      ) &&
      !!s.settings &&
      text(s.settings.name) &&
      text(s.settings.country) &&
      Number.isInteger(s.settings.followUpDays) &&
      s.settings.followUpDays > 0
    );
  } catch {
    return false;
  }
}
