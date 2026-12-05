import { useEffect, useId, useRef, useState } from "react";
import {
  Download,
  FolderOpen,
  Monitor,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
} from "./hound-icons";
import { HoundMark } from "./hound-mark";
import { CountrySelect } from "./application-fields";
import { openSafeExternal, downloadBlob } from "./WorkspaceShared";
import {
  applicationDeletionDeadline,
  applicationDeletionExpired,
  day,
  emptyStore,
  exportWebV1Payload,
  validStore,
  type Application,
  type Store,
} from "../lib/domain";
import { removeFixtures } from "../lib/fixtures";
import type { ResumesPathInfo, UpdateInfo } from "../desktop";

export function SettingsView({
  store,
  setStore,
  updateSettings,
  refreshWorkspace,
  hasDesktop,
  notify,
  workspaceTime,
  dataHeadingRef,
}: {
  store: Store;
  setStore: React.Dispatch<React.SetStateAction<Store>>;
  updateSettings: (patch: Partial<Store["settings"]>) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  hasDesktop: boolean;
  notify: (s: string) => void;
  workspaceTime: number;
  dataHeadingRef: React.Ref<HTMLHeadingElement>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const recycleBinHeading = useId();
  const [appVersion, setAppVersion] = useState("1.1.0");
  const [resumesInfo, setResumesInfo] = useState<ResumesPathInfo>({
    currentPath: "Default app data folder",
    defaultPath: "",
    isCustom: false,
  });
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);

  useEffect(() => {
    window.hound?.getAppInfo?.().then((info) => {
      if (info?.version) setAppVersion(info.version);
    }).catch(() => {});

    window.houndDesktop?.getResumesPath?.().then(setResumesInfo).catch(() => {});

    if (window.houndDesktop?.onUpdateAvailable) {
      return window.houndDesktop.onUpdateAvailable((info) => {
        setUpdateInfo(info);
      });
    }
  }, []);

  const recycleBin = store.applications
    .flatMap((application) =>
      application.deletedAt &&
      !applicationDeletionExpired(application, workspaceTime)
        ? [
            {
              application,
              deadline: applicationDeletionDeadline(application.deletedAt),
            },
          ]
        : [],
    )
    .sort((a, b) => a.deadline.getTime() - b.deadline.getTime());

  async function restoreApplication(application: Application) {
    if (applicationDeletionExpired(application)) {
      notify("The recovery period has ended for that application");
      return;
    }
    if (hasDesktop && window.hound?.restoreApplication) {
      const res = await window.hound.restoreApplication(
        application.id,
        application.deletedAt ?? undefined,
      );
      if (!res.ok) {
        await refreshWorkspace();
        notify("The recovery period has ended for that application");
        return;
      }
      await refreshWorkspace();
      notify("Application restored");
      return;
    }
    setStore((s) => ({
      ...s,
      applications: s.applications.map((a) =>
        a.id === application.id && a.deletedAt === application.deletedAt
          ? { ...a, deletedAt: null, updated: day() }
          : a,
      ),
    }));
    notify("Application restored");
  }

  async function handleChangeResumesFolder() {
    if (!window.houndDesktop?.selectResumesFolder || !window.houndDesktop?.setResumesPath) {
      notify("Resumes directory selection is available in the desktop app.");
      return;
    }
    const chosen = await window.houndDesktop.selectResumesFolder();
    if (!chosen) return;
    const copy = confirm(
      "Copy existing resumes from your current folder into the newly selected folder?",
    );
    const updated = await window.houndDesktop.setResumesPath(chosen, copy);
    setResumesInfo(updated);
    await refreshWorkspace();
    notify("Resumes directory updated");
  }

  async function handleResetResumesFolder() {
    if (!window.houndDesktop?.setResumesPath) return;
    const copy = confirm(
      "Reset resumes directory to the default folder and copy existing resumes back?",
    );
    const updated = await window.houndDesktop.setResumesPath(null, copy);
    setResumesInfo(updated);
    await refreshWorkspace();
    notify("Resumes directory reset to default");
  }

  async function handleCheckUpdates() {
    if (!window.houndDesktop?.checkUpdate) {
      notify("Update checks are available in the desktop app.");
      return;
    }
    setCheckingUpdate(true);
    try {
      const info = await window.houndDesktop.checkUpdate();
      setUpdateInfo(info);
      if (info.error) notify("Could not check for updates right now.");
      else if (!info.updateAvailable) notify("You are running the latest version.");
    } finally {
      setCheckingUpdate(false);
    }
  }

  const followUpOptions = Array.from(
    new Set([3, 5, 7, 10, 14, store.settings.followUpDays || 7]),
  ).sort((a, b) => a - b);

  return (
    <div className="settings-layout">
      <section className="content-card settings-card">
        <h2>Personal preferences</h2>
        <p className="muted">A few details to make Hound work for you.</p>
        <label>
          Your name
          <input
            key={`name-${store.settings.name}`}
            defaultValue={store.settings.name}
            placeholder="Your name"
            maxLength={60}
            onBlur={(e) => {
              const trimmed = e.target.value.trim();
              e.target.value = trimmed;
              if (trimmed !== store.settings.name) {
                void updateSettings({ name: trimmed });
              }
            }}
          />
        </label>
        <label>
          Preferred country
          <CountrySelect
            value={store.settings.country}
            onChange={(country) => void updateSettings({ country })}
          />
        </label>
        <div className="settings-row">
          <div>
            <h3>Follow-up interval</h3>
            <p>Remind you after applying, unless a round is scheduled.</p>
          </div>
          <select
            aria-label="Follow-up interval"
            value={store.settings.followUpDays}
            onChange={(e) =>
              void updateSettings({ followUpDays: Number(e.target.value) })
            }
          >
            {followUpOptions.map((n) => (
              <option key={n} value={n}>
                {n} days
              </option>
            ))}
          </select>
        </div>
      </section>

      <section
        className="content-card settings-card"
        aria-labelledby={recycleBinHeading}
      >
        <h2 id={recycleBinHeading}>Recycle bin</h2>
        <p className="muted">
          Deleted applications can be restored for one month.
        </p>
        {recycleBin.length ? (
          recycleBin.map(({ application, deadline }) => (
            <div className="settings-row" key={application.id}>
              <div>
                <h3>{application.role}</h3>
                <p>
                  {application.company} · Expires{" "}
                  <time dateTime={deadline.toISOString()}>
                    {deadline.toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </time>
                </p>
              </div>
              <button
                type="button"
                className="button"
                aria-label={`Restore ${application.role} at ${application.company}`}
                onClick={() => void restoreApplication(application)}
              >
                Restore
              </button>
            </div>
          ))
        ) : (
          <p className="muted">The recycle bin is empty.</p>
        )}
      </section>

      <section className="content-card settings-card">
        <h2 ref={dataHeadingRef} tabIndex={-1}>
          Your data
        </h2>
        <p className="muted">
          Your workspace is stored on this device. Files stay on this device.
        </p>
        <div className="settings-row">
          <div>
            <h3>Export workspace</h3>
            <p>
              Current applications, companies, rounds, and preferences. Resume
              files are separate.
            </p>
          </div>
          <button
            className="button"
            onClick={() =>
              downloadBlob(
                new Blob(
                  [JSON.stringify(exportWebV1Payload(store), null, 2)],
                  { type: "application/json" },
                ),
                `hound-${day()}.json`,
              )
            }
          >
            <Download size={15} />
            Export
          </button>
        </div>
        <div className="settings-row">
          <div>
            <h3>Restore workspace</h3>
            <p>Replace your workspace with a Hound web or desktop backup.</p>
          </div>
          <button className="button" onClick={() => input.current?.click()}>
            <Upload size={15} />
            Import
          </button>
          <input
            type="file"
            ref={input}
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                if (file.size > 5 * 1024 * 1024) throw new Error();
                const rawText = await file.text();
                const parsed = JSON.parse(rawText);
                const isWeb =
                  parsed &&
                  typeof parsed === "object" &&
                  parsed.version === 1 &&
                  Array.isArray(parsed.applications);
                if (hasDesktop && window.hound?.importParityWorkspace) {
                  // Pre-validate JSON before asking for destructive confirmation
                  if (isWeb && !validStore(parsed)) {
                    // Allow older web v1 records missing optional keys; repository performs exact validation
                    if (!Array.isArray(parsed.companies) || !Array.isArray(parsed.boards) || !parsed.settings) {
                      throw new Error();
                    }
                  }
                  if (
                    !confirm(
                      "Replace this workspace? Export your current data first if you want to keep it.",
                    )
                  ) {
                    e.target.value = "";
                    return;
                  }
                  const res = await window.hound.importParityWorkspace(rawText);
                  if (!res.ok) {
                    notify(res.error || "That file is not a valid Hound web backup.");
                    e.target.value = "";
                    return;
                  }
                  await refreshWorkspace();
                  notify(
                    res.format === "web"
                      ? "Backup imported. Upload resume files again."
                      : "Workspace restored.",
                  );
                } else {
                  if (!validStore(parsed)) throw new Error();
                  if (
                    confirm(
                      "Replace this workspace? Export your current data first if you want to keep it.",
                    )
                  ) {
                    const backup = removeFixtures(parsed);
                    setStore({
                      ...backup,
                      applications: backup.applications.filter((a) => !a.deletedAt),
                      settings: {
                        ...store.settings,
                        ...backup.settings,
                        onboardingComplete: true,
                      },
                    });
                    notify("Backup imported. Upload resume files again.");
                  }
                }
              } catch {
                notify("That file is not a valid Hound web backup.");
              }
              e.target.value = "";
            }}
          />
        </div>
        <div className="settings-row">
          <div>
            <h3>Clear workspace</h3>
            <p>
              Remove all applications, companies, interview rounds, and job
              boards from this device.
            </p>
          </div>
          <button
            className="button danger"
            onClick={async () => {
              if (
                confirm(
                  "Permanently clear your workspace and recycle bin? Export first to keep a copy of current applications.",
                )
              ) {
                if (hasDesktop && window.hound?.clearParityWorkspace) {
                  await window.hound.clearParityWorkspace();
                  await refreshWorkspace();
                } else {
                  setStore({ ...emptyStore(), settings: store.settings });
                }
                notify("Workspace cleared");
              }
            }}
          >
            <Trash2 size={15} />
            Clear
          </button>
        </div>
      </section>

      <section className="content-card settings-card">
        <h2>Desktop</h2>
        <p className="muted">
          Native desktop integration, local storage paths, and updates.
        </p>
        <div className="settings-row">
          <div>
            <h3>Launch on login</h3>
            <p>Start Hound automatically in the background when you sign in.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={store.settings.launchOnLogin ?? true}
            aria-label="Launch on login"
            className={`toggle ${(store.settings.launchOnLogin ?? true) ? "on" : ""}`}
            onClick={async () => {
              const nextVal = !(store.settings.launchOnLogin ?? true);
              await window.houndDesktop?.setLogin?.(nextVal);
              await updateSettings({ launchOnLogin: nextVal });
              notify(nextVal ? "Launch on login enabled" : "Launch on login disabled");
            }}
          >
            <span />
          </button>
        </div>
        <div className="settings-row">
          <div>
            <h3>Background scheduler</h3>
            <p>
              Check for due boards, follow-ups, and interviews on launch and every
              15 minutes.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={store.settings.schedulerEnabled ?? true}
            aria-label="Background scheduler"
            className={`toggle ${(store.settings.schedulerEnabled ?? true) ? "on" : ""}`}
            onClick={() => {
              const nextVal = !(store.settings.schedulerEnabled ?? true);
              void updateSettings({ schedulerEnabled: nextVal });
              notify(
                nextVal
                  ? "Background scheduler enabled"
                  : "Background scheduler paused",
              );
            }}
          >
            <span />
          </button>
        </div>
        <div className="settings-row">
          <div>
            <h3>Global quick-add</h3>
            <p>Open Quick Add from anywhere while Hound runs in your tray.</p>
          </div>
          <span className="key-combo">
            <kbd>Ctrl</kbd>
            <kbd>Shift</kbd>
            <kbd>J</kbd>
          </span>
        </div>
        <div className="settings-row">
          <div>
            <h3>Data directory</h3>
            <p>Open your SQLite database and automatic 7-day backup folder.</p>
          </div>
          <button
            type="button"
            className="button"
            onClick={() => {
              if (window.houndDesktop?.openDataFolder) {
                void window.houndDesktop.openDataFolder();
              } else {
                notify("Data folder access is available in the desktop app.");
              }
            }}
          >
            <FolderOpen size={15} />
            Open folder
          </button>
        </div>
        <div className="settings-row" style={{ alignItems: "flex-start" }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <h3>Resumes directory</h3>
              <span className="desktop-badge">
                {resumesInfo.isCustom ? "Custom location" : "Default"}
              </span>
            </div>
            <p>
              Choose where Hound stores your company and application resume
              folders.
            </p>
            <div className="desktop-path-pill" title={resumesInfo.currentPath}>
              <FolderOpen size={13} />
              <span>{resumesInfo.currentPath}</span>
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <button
              type="button"
              className="button"
              onClick={() => {
                if (window.houndDesktop?.openResumesFolder) {
                  void window.houndDesktop.openResumesFolder();
                } else {
                  notify("Resumes folder access is available in the desktop app.");
                }
              }}
            >
              <FolderOpen size={15} />
              Open folder
            </button>
            <button
              type="button"
              className="button"
              onClick={() => void handleChangeResumesFolder()}
            >
              <Pencil size={14} />
              Change folder…
            </button>
            {resumesInfo.isCustom && (
              <button
                type="button"
                className="button"
                onClick={() => void handleResetResumesFolder()}
              >
                Reset to default
              </button>
            )}
          </div>
        </div>
        <div className="settings-row">
          <div>
            <h3>Application updates</h3>
            <p>
              {checkingUpdate
                ? "Checking GitHub for updates…"
                : updateInfo?.updateAvailable
                  ? `New version available: v${updateInfo.latestVersion}`
                  : `Installed version: v${appVersion}`}
            </p>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            {updateInfo?.updateAvailable && (
              <button
                type="button"
                className="button primary"
                onClick={() => openSafeExternal(updateInfo.releaseUrl)}
              >
                <Download size={15} />
                Download v{updateInfo.latestVersion}
              </button>
            )}
            <button
              type="button"
              className="button"
              disabled={checkingUpdate}
              onClick={() => void handleCheckUpdates()}
            >
              <RefreshCw size={15} />
              {checkingUpdate ? "Checking…" : "Check now"}
            </button>
          </div>
        </div>
      </section>

      <div className="settings-about">
        <HoundMark />
        <div style={{ flex: 1 }}>
          <strong>Hound</strong>
          <span>
            v{appVersion} · Sidebar indicator adapted from{" "}
            <a
              href="https://rareui.com"
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openSafeExternal("https://rareui.com");
              }}
            >
              Rare UI
            </a>
          </span>
        </div>
        <span className="desktop-badge">
          <Monitor size={13} />
          {hasDesktop ? "Desktop app" : "Browser mode"}
        </span>
      </div>
    </div>
  );
}
