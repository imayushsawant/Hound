import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  Repository,
  deletionDeadline,
  isDeletionExpired,
} from "../electron/main/db/repository.ts";
import { saveResumeFile } from "../electron/main/resumes.ts";
import { Scheduler } from "../electron/main/scheduler.ts";

function createTestRepo() {
  const root = mkdtempSync(join(tmpdir(), "hound-parity-test-"));
  const userData = join(root, "userData");
  const migrationsDir = resolve("electron/main/db/migrations");
  const repo = new Repository(userData, migrationsDir, () => {});
  return {
    repo,
    userData,
    close: () => {
      repo.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

test("fresh profile requires onboarding while existing data skips onboarding", () => {
  const f1 = createTestRepo();
  try {
    assert.equal(f1.repo.getDesktopSettings().onboardingComplete, false);
    f1.repo.updateDesktopSettings({ country: "United States", onboardingComplete: true });
    assert.equal(f1.repo.getDesktopSettings().onboardingComplete, true);
    assert.equal(f1.repo.getDesktopSettings().country, "United States");
  } finally {
    f1.close();
  }

  const f2 = createTestRepo();
  try {
    f2.repo.createApplication({ company_name: "Northstar", role: "Product Designer" });
    assert.equal(f2.repo.getDesktopSettings().onboardingComplete, true);
  } finally {
    f2.close();
  }
});

test("recycle bin soft-delete, month-end calendar deadline, restore, and safe file purge", () => {
  const f = createTestRepo();
  try {
    const { repo, userData } = f;
    const savedFile1 = saveResumeFile(userData, {
      companyName: "Northstar",
      role: "Product Designer",
      date: "2026-11-17",
      fileName: "portfolio.pdf",
      fileBuffer: Buffer.from("%PDF-1.4 sample"),
    });
    const savedFile2 = saveResumeFile(userData, {
      companyName: "Harbor",
      role: "Design Engineer",
      date: "2026-11-26",
      fileName: "harbor.pdf",
      fileBuffer: Buffer.from("%PDF-1.4 sample 2"),
    });

    const app1 = repo.createParityApplication({
      company: "Northstar",
      role: "Product Designer",
      stage: "Interview",
      applied: "2026-11-17",
    });
    repo.updateParityApplication(app1.id, { resumeId: savedFile1.relativePath });

    // Shared reference from second app to same file must prevent file purge
    const appShared = repo.createParityApplication({
      company: "Northstar",
      role: "Design Systems Lead",
      stage: "Applied",
      applied: "2026-12-03",
    });
    repo.updateParityApplication(appShared.id, { resumeId: savedFile1.relativePath });

    const app2 = repo.createParityApplication({
      company: "Harbor",
      role: "Design Engineer",
      stage: "Applied",
      applied: "2026-11-26",
    });
    repo.updateParityApplication(app2.id, { resumeId: savedFile2.relativePath });

    // Soft-delete app1 and app2
    assert.equal(repo.softDeleteApplication(app1.id), true);
    assert.equal(repo.softDeleteApplication(app2.id), true);

    // Live queries exclude soft-deleted apps
    assert.equal(repo.listApplications().length, 1);
    assert.equal(repo.getApplication(Number(app1.id)), null);

    // Month-end clamping: Jan 31 -> Feb 28 (non-leap year)
    const jan31Deadline = deletionDeadline("2026-01-31T10:15:00.000Z");
    assert.equal(jan31Deadline.toISOString(), "2026-02-28T10:15:00.000Z");
    assert.equal(isDeletionExpired("2026-01-31T10:15:00.000Z", Date.parse("2026-02-28T10:15:00.000Z")), true);
    assert.equal(isDeletionExpired("2026-01-31T10:15:00.000Z", Date.parse("2026-02-28T10:14:59.000Z")), false);

    // Restore app1 succeeds before expiry
    const restored = repo.restoreApplication(app1.id);
    assert.equal(restored.ok, true);
    assert.equal(repo.listApplications().length, 2);

    // Force app2 deletion timestamp to >1 month ago and re-soft-delete app1 at expired time
    repo.db.prepare("UPDATE applications SET deleted_at = '2026-01-10T00:00:00.000Z' WHERE external_key = ?").run(app2.id);
    repo.db.prepare("UPDATE applications SET deleted_at = '2026-01-10T00:00:00.000Z' WHERE external_key = ?").run(app1.id);

    // Attempt stale restore at expired time fails cleanly
    const staleRestore = repo.restoreApplication(app2.id, "2026-01-10T00:00:00.000Z", Date.parse("2026-03-01T00:00:00.000Z"));
    assert.equal(staleRestore.ok, false);
    assert.equal(staleRestore.expired, true);

    // Purge expired rows: deletes savedFile2 (unreferenced), keeps savedFile1 (still referenced by appShared!)
    const purgedCount = repo.purgeExpiredApplications(Date.parse("2026-03-01T00:00:00.000Z"));
    assert.equal(purgedCount, 2);
    assert.equal(existsSync(savedFile2.fullPath), false);
    assert.equal(existsSync(savedFile1.fullPath), true);
  } finally {
    f.close();
  }
});

test("parity round creation auto-advances Saved/Applied/Screening/OA to Interview and reorder preserves IDs", () => {
  const f = createTestRepo();
  try {
    const { repo } = f;
    const app = repo.createParityApplication({
      company: "Aperture",
      role: "Product Designer",
      stage: "Screening",
      applied: "2026-12-01",
    });

    const updatedApp = repo.createParityRound(app.id, {
      title: "Portfolio review",
      date: "2026-12-05",
      time: "14:00",
    });
    assert.equal(updatedApp.stage, "Interview");
    assert.equal(updatedApp.rounds.length, 1);

    const updatedApp2 = repo.createParityRound(app.id, {
      title: "Design critique",
      date: "2026-12-08",
      time: "11:00",
    });
    assert.equal(updatedApp2.rounds.length, 2);
    const [r1, r2] = updatedApp2.rounds;

    const reordered = repo.reorderParityRounds(app.id, [r2.id, r1.id]);
    assert.deepEqual(reordered.map((r) => r.id), [r2.id, r1.id]);
    assert.deepEqual(reordered.map((r) => r.title), ["Design critique", "Portfolio review"]);
  } finally {
    f.close();
  }
});

test("importParityWorkspace handles Hound Web fixture, drops deleted rows, clears web resume IDs, and rejects invalid JSON", () => {
  const f = createTestRepo();
  try {
    const { repo } = f;
    repo.updateDesktopSettings({ launchOnLogin: false, schedulerEnabled: false });

    const fixturePath = resolve("References/fixture.json");
    if (existsSync(fixturePath)) {
      const fixtureJson = readFileSync(fixturePath, "utf-8");
      const res = repo.importParityWorkspace(fixtureJson);
      assert.equal(res.ok, true);
      assert.equal(res.format, "web");

      const loaded = repo.loadParityWorkspace();
      // Fixture has 13 applications including 1 soft-deleted Mosaic application; web import drops deleted rows
      assert.equal(loaded.applications.every((a) => !a.deletedAt), true);
      assert.equal(loaded.applications.every((a) => a.resumeId === null && a.resumeName === ""), true);
      // Native desktop settings preserved
      assert.equal(loaded.settings.launchOnLogin, false);
      assert.equal(loaded.settings.schedulerEnabled, false);
      assert.equal(loaded.settings.name, "Alex");
    }

    // Invalid JSON does not wipe existing records
    const beforeCount = repo.loadParityWorkspace().applications.length;
    const badRes = repo.importParityWorkspace("{not valid json");
    assert.equal(badRes.ok, false);
    assert.equal(repo.loadParityWorkspace().applications.length, beforeCount);
  } finally {
    f.close();
  }
});

test("scheduler excludes soft-deleted applications and rounds", () => {
  const f = createTestRepo();
  try {
    const { repo } = f;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const app = repo.createParityApplication({
      company: "GhostCo",
      role: "Engineer",
      stage: "Interview",
      applied: today,
    });
    repo.createParityRound(app.id, { title: "Today round", date: today, time: "15:00" });
    repo.softDeleteApplication(app.id);

    const sent: string[] = [];
    const scheduler = new Scheduler(repo, {
      onFocusApp: () => {},
      notify: (title) => sent.push(title),
    });
    const result = scheduler.check();
    assert.equal(result.roundsCount, 0);
    assert.equal(result.followupsCount, 0);
    assert.equal(sent.length, 0);
  } finally {
    f.close();
  }
});
