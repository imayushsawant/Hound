import { createRequire } from "node:module";
import type { Repository } from "./db/repository";

const req = createRequire(import.meta.url);

export interface SchedulerCallbacks {
  onFocusApp: (route?: string) => void;
  iconPath?: string;
  notify?: (title: string, body: string, onClick?: () => void) => void;
  openExternal?: (url: string) => void;
}

function localDayString(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addLocalDays(dateStr: string, count: number): string {
  const d = new Date(`${dateStr.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() + count);
  return localDayString(d);
}

export class Scheduler {
  #repository: Repository;
  #callbacks: SchedulerCallbacks;
  #timer?: NodeJS.Timeout;

  constructor(repository: Repository, callbacks: SchedulerCallbacks) {
    this.#repository = repository;
    this.#callbacks = callbacks;
  }

  start() {
    this.check();
    this.#timer = setInterval(() => this.check(), 15 * 60 * 1000);
  }

  stop() {
    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  getSentKeys(todayLocalDate: string): Set<string> {
    const key = `notifications_sent_${todayLocalDate}`;
    try {
      const row = this.#repository.db
        .prepare("SELECT value FROM preferences WHERE key = ?")
        .get(key) as { value: string } | undefined;
      if (!row) return new Set();
      return new Set(JSON.parse(row.value));
    } catch {
      return new Set();
    }
  }

  markKeySent(todayLocalDate: string, sentKey: string) {
    try {
      const sent = this.getSentKeys(todayLocalDate);
      sent.add(sentKey);
      const key = `notifications_sent_${todayLocalDate}`;
      this.#repository.db
        .prepare(
          "INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run(key, JSON.stringify([...sent]));
    } catch (e) {
      console.error("Could not record sent notification key:", e);
    }
  }

  #sendNotification(title: string, body: string, onClick?: () => void) {
    if (this.#callbacks.notify) {
      this.#callbacks.notify(title, body, onClick);
      return;
    }

    try {
      const electron = req("electron");
      if (typeof electron === "object" && electron?.Notification?.isSupported?.()) {
        const notif = new electron.Notification({
          title,
          body,
          icon: this.#callbacks.iconPath,
        });
        if (onClick) {
          notif.on("click", onClick);
        }
        notif.show();
      }
    } catch (e) {
      console.error("Failed to show native notification:", e);
    }
  }

  #openExternal(url: string) {
    if (this.#callbacks.openExternal) {
      this.#callbacks.openExternal(url);
      return;
    }

    try {
      const electron = req("electron");
      if (typeof electron === "object" && electron?.shell?.openExternal) {
        void electron.shell.openExternal(url);
      }
    } catch (e) {
      console.error("Failed to open external url:", e);
    }
  }

  check(): { boardsCount: number; followupsCount: number; roundsCount: number } {
    void this.#repository.performDailyBackup();
    void this.#repository.purgeExpiredApplications();
    let boardsCount = 0;
    let followupsCount = 0;
    let roundsCount = 0;

    try {
      const settings = this.#repository.getDesktopSettings();
      const schedulerEnabled = settings?.schedulerEnabled ?? true;
      if (!schedulerEnabled) {
        return { boardsCount, followupsCount, roundsCount };
      }

      const followUpDays = Number(settings?.followUpDays) || 7;
      const now = new Date();
      const todayLocalDate = localDayString(now);
      const sentKeys = this.getSentKeys(todayLocalDate);

      // 1. Boards due (due if never checked or last checked + frequency <= today)
      const boards = this.#repository.listBoards();
      for (const b of boards) {
        const itemKey = `board:${b.id}:${todayLocalDate}`;
        if (sentKeys.has(itemKey)) continue;

        const checkEveryDays = b.check_every_days || 7;
        const checkedDay = b.last_checked_at
          ? /^\d{4}-\d{2}-\d{2}$/.test(b.last_checked_at)
            ? b.last_checked_at
            : localDayString(new Date(b.last_checked_at))
          : "";
        const isDue = !checkedDay || addLocalDays(checkedDay, checkEveryDays) <= todayLocalDate;

        if (isDue) {
          sentKeys.add(itemKey);
          this.markKeySent(todayLocalDate, itemKey);
          boardsCount++;

          this.#sendNotification(
            `Job board check-in: ${b.name}`,
            `Time to check ${b.name} for new job opportunities.`,
            () => {
              if (b.url) {
                const fullUrl = b.url.startsWith("http") ? b.url : `https://${b.url}`;
                this.#openExternal(fullUrl);
                this.#repository.updateBoard(b.id, { last_checked_at: new Date().toISOString() });
              } else {
                this.#callbacks.onFocusApp("job-boards");
              }
            },
          );
        }
      }

      // 2. Active non-trashed applications needing follow-up per §4 rules
      const activeStatuses = new Set(["Applied", "Screening", "OA", "Interview"]);
      const apps = this.#repository.listApplications();
      for (const app of apps) {
        if (!activeStatuses.has(app.status)) continue;
        if (!app.applied_date) continue;
        if (app.follow_up_done) continue;
        if (app.next_action_override && app.next_action_override.trim()) {
          if (app.next_action_override.trim() !== "Follow up") continue;
        } else {
          const rounds = this.#repository.listRounds(app.id);
          const hasUpcoming = rounds.some((r) => (r.status || "").toLowerCase() === "upcoming");
          if (hasUpcoming) continue;
          const appliedDay = app.applied_date.slice(0, 10);
          if (addLocalDays(appliedDay, followUpDays) > todayLocalDate) continue;
        }

        const itemKey = `followup:${app.id}:${todayLocalDate}`;
        if (sentKeys.has(itemKey)) continue;

        sentKeys.add(itemKey);
        this.markKeySent(todayLocalDate, itemKey);
        followupsCount++;

        const companyName = app.company_name || "Company";
        const appliedTime = new Date(`${app.applied_date.slice(0, 10)}T00:00:00`).getTime();
        const daysSinceApplied = Number.isNaN(appliedTime)
          ? followUpDays
          : Math.max(1, Math.floor((now.getTime() - appliedTime) / 86400000));

        this.#sendNotification(
          `Follow up: ${companyName}`,
          `It's been ${daysSinceApplied} days since you applied for ${app.role} at ${companyName}. Time to check in.`,
          () => {
            this.#callbacks.onFocusApp(`applications/${app.id}`);
          },
        );
      }

      // 3. Upcoming rounds due today or overdue (excluding soft-deleted applications)
      const upcomingRounds = this.#repository.db
        .prepare(`
          SELECT r.*, a.role, a.company_id, c.name AS company_name
          FROM rounds r
          JOIN applications a ON r.application_id = a.id
          JOIN companies c ON a.company_id = c.id
          WHERE LOWER(r.status) = 'upcoming'
            AND a.deleted_at IS NULL
            AND r.scheduled_date IS NOT NULL
            AND r.scheduled_date != ''
        `)
        .all() as any[];

      for (const round of upcomingRounds) {
        const dateStr = round.scheduled_date.slice(0, 10);
        if (dateStr <= todayLocalDate) {
          const itemKey = `round:${round.id}:${todayLocalDate}`;
          if (sentKeys.has(itemKey)) continue;

          sentKeys.add(itemKey);
          this.markKeySent(todayLocalDate, itemKey);
          roundsCount++;

          const isToday = dateStr === todayLocalDate;
          const roundName = (round.title && String(round.title).trim()) || round.type;
          const companyName = round.company_name || "Company";

          this.#sendNotification(
            isToday ? `Interview today: ${companyName}` : `Overdue round: ${companyName}`,
            isToday
              ? `${roundName} for ${round.role} is scheduled today.`
              : `${roundName} for ${round.role} was scheduled for ${dateStr}.`,
            () => {
              this.#callbacks.onFocusApp(`applications/${round.application_id}`);
            },
          );
        }
      }
    } catch (err) {
      console.error("Scheduler check error:", err);
    }

    return { boardsCount, followupsCount, roundsCount };
  }
}
