import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  globalShortcut,
  Menu,
  nativeImage,
  Notification,
  shell,
  Tray,
} from "electron";
import { mkdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { channels, type AppInfo } from "../../src/shared/api";
import { Repository } from "./db/repository";
import { registerDataIpcHandlers } from "./ipc";
import {
  copyResumesDirectory,
  getDefaultResumesRootDir,
  getResumesPathInfo,
  getResumesRootDir,
  readResumeFile,
  resolveSafeResumePath,
  saveResumeFile,
  type SaveResumeInput,
} from "./resumes";
import { Scheduler } from "./scheduler";
import { checkForUpdate } from "./updater";

const here = dirname(fileURLToPath(import.meta.url));
const rendererFile = join(here, "../renderer/index.html");
const devURL = process.env.ELECTRON_RENDERER_URL;
let repository: Repository | undefined;
let scheduler: Scheduler | undefined;
let maintenanceTimer: NodeJS.Timeout | undefined;
let mainWindow: BrowserWindow | undefined;
let quickAddWindow: BrowserWindow | undefined;
let tray: Tray | undefined;
let quitting = false;
let currentCustomResumesPath: string | null = null;

function trusted(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  const expectedURL = devURL ? new URL(devURL).href : pathToFileURL(rendererFile).href;
  if (
    !BrowserWindow.fromWebContents(event.sender) ||
    event.senderFrame !== event.sender.mainFrame ||
    event.senderFrame.url.split("#")[0] !== expectedURL.split("#")[0]
  ) {
    throw new Error("Untrusted IPC sender");
  }
}

function showWindow(quickAdd = false) {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  if (mainWindow!.isMinimized()) mainWindow!.restore();
  mainWindow!.show();
  mainWindow!.focus();
  if (quickAdd) mainWindow!.webContents.send("desktop:quick-add");
}

function openQuickAddWindow() {
  if (quickAddWindow && !quickAddWindow.isDestroyed()) {
    quickAddWindow.show();
    quickAddWindow.focus();
    return;
  }

  const win = new BrowserWindow({
    width: 480,
    height: 360,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    show: false,
    skipTaskbar: true,
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: join(here, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  quickAddWindow = win;

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  win.on("closed", () => {
    quickAddWindow = undefined;
  });

  const targetUrl = devURL
    ? `${devURL}#quick-add`
    : `${pathToFileURL(rendererFile).href}#quick-add`;
  void win.loadURL(targetUrl);

  win.once("ready-to-show", () => {
    win.show();
    win.focus();
  });
}

function focusApp(route?: string) {
  showWindow();
  if (route && mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.webContents.isLoading()) {
      mainWindow.webContents.once("did-finish-load", () => {
        mainWindow?.webContents.send("navigate:route", route);
      });
    } else {
      mainWindow.webContents.send("navigate:route", route);
    }
  }
}

function createWindow() {
  const initialTheme = (() => {
    try {
      return repository?.getDesktopSettings().theme === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  })();
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 650,
    title: "Hound",
    backgroundColor: initialTheme === "dark" ? "#101010" : "#ffffff",
    icon: join(here, "../renderer/hound.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(here, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  mainWindow = window;
  window.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on("closed", () => {
    mainWindow = undefined;
  });
  window.once("ready-to-show", () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  if (devURL) void window.loadURL(devURL);
  else void window.loadFile(rendererFile);
}

app.setName("Hound");
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow());
  app
    .whenReady()
    .then(() => {
    repository = new Repository(app.getPath("userData"), join(here, "migrations"), () => {
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send(channels.dataChanged);
      }
    });
    try {
      repository.purgeExpiredApplications();
      const initialSettings = repository.getDesktopSettings();
      const loginEnabled = initialSettings.launchOnLogin ?? true;
      app.setLoginItemSettings({ openAtLogin: loginEnabled });
      if (initialSettings.resumesPath) {
        currentCustomResumesPath = initialSettings.resumesPath;
      }
    } catch {}
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false),
    );
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const development = devURL
        ? ` ${new URL(devURL).origin} ${new URL(devURL).origin.replace(/^http/, "ws")}`
        : "";
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [
            `default-src 'self'; script-src 'self'${devURL ? " 'unsafe-inline'" : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http:; connect-src 'self'${development}; object-src 'self' blob:; base-uri 'none'; frame-src 'self' blob:`,
          ],
        },
      });
    });
    ipcMain.handle(channels.appInfo, (event): AppInfo => {
      trusted(event);
      return {
        name: app.getName(),
        version: app.getVersion(),
        database: { ready: true, schemaVersion: repository!.schemaVersion },
      };
    });
    registerDataIpcHandlers(ipcMain, repository!, trusted, (updatedSettings) => {
      if (updatedSettings.resumesPath !== undefined) {
        currentCustomResumesPath = updatedSettings.resumesPath || null;
      }
      if (typeof updatedSettings.launchOnLogin === "boolean") {
        app.setLoginItemSettings({ openAtLogin: updatedSettings.launchOnLogin });
      }
    });
    ipcMain.handle("workspace:load", (event) => {
      trusted(event);
      return repository!.loadWorkspace();
    });
    ipcMain.handle("workspace:save", (event, data: any) => {
      trusted(event);
      if (data?.settings?.resumesPath !== undefined) {
        currentCustomResumesPath = data.settings.resumesPath || null;
      }
      return repository!.saveWorkspace(data);
    });
    ipcMain.handle("desktop:login", (event, enabled: boolean) => {
      trusted(event);
      if (typeof enabled !== "boolean") throw new Error("Invalid preference");
      app.setLoginItemSettings({ openAtLogin: enabled });
      return app.getLoginItemSettings().openAtLogin;
    });
    ipcMain.on("desktop:notify", (event, title: unknown, body: unknown) => {
      trusted(event);
      if (
        typeof title !== "string" ||
        typeof body !== "string" ||
        title.length > 200 ||
        body.length > 1000
      )
        return;
      if (Notification.isSupported())
        new Notification({ title, body, icon: join(here, "../renderer/hound.png") }).show();
    });
    ipcMain.on("quick-add:close", (event) => {
      trusted(event);
      if (quickAddWindow && !quickAddWindow.isDestroyed()) {
        quickAddWindow.close();
      }
    });
    ipcMain.on("quick-add:open-details", (event, applicationId: unknown) => {
      trusted(event);
      if (quickAddWindow && !quickAddWindow.isDestroyed()) {
        quickAddWindow.close();
      }
      if (applicationId !== undefined && applicationId !== null) {
        focusApp(`/applications/${String(applicationId)}`);
      } else {
        focusApp();
      }
    });
    ipcMain.handle("desktop:open-data-folder", (event) => {
      trusted(event);
      void shell.openPath(app.getPath("userData"));
      return true;
    });
    ipcMain.handle("desktop:select-resume-file", async (event) => {
      trusted(event);
      const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
      const result = await dialog.showOpenDialog(win!, {
        title: "Select Resume",
        buttonLabel: "Select Resume",
        properties: ["openFile"],
        filters: [
          { name: "Resumes & Documents", extensions: ["pdf", "doc", "docx"] },
          { name: "All Files", extensions: ["*"] },
        ],
      });
      if (result.canceled || !result.filePaths.length) {
        return null;
      }
      const filePath = result.filePaths[0];
      return {
        filePath,
        fileName: basename(filePath),
      };
    });
    ipcMain.handle("desktop:save-resume-file", (event, input: SaveResumeInput) => {
      trusted(event);
      return saveResumeFile(app.getPath("userData"), input, currentCustomResumesPath);
    });
    ipcMain.handle("desktop:read-resume-file", (event, relativePath: string) => {
      trusted(event);
      return readResumeFile(app.getPath("userData"), relativePath, currentCustomResumesPath);
    });
    ipcMain.handle("desktop:remove-resume-file", (event) => {
      trusted(event);
      // Physical cleanup happens safely when unreferenced via repository mutations/purge.
      return true;
    });
    ipcMain.handle("desktop:open-resumes-folder", (event) => {
      trusted(event);
      const root = getResumesRootDir(app.getPath("userData"), currentCustomResumesPath);
      void shell.openPath(root);
      return root;
    });
    ipcMain.handle("desktop:open-path", (event, targetPath: string) => {
      trusted(event);
      const safe = resolveSafeResumePath(app.getPath("userData"), targetPath, currentCustomResumesPath);
      if (safe) {
        void shell.openPath(safe);
        return true;
      }
      return false;
    });
    ipcMain.handle("desktop:show-item-in-folder", (event, targetPath: string) => {
      trusted(event);
      const safe = resolveSafeResumePath(app.getPath("userData"), targetPath, currentCustomResumesPath);
      if (safe) {
        shell.showItemInFolder(safe);
        return true;
      }
      return false;
    });
    ipcMain.handle("desktop:get-resumes-path", (event) => {
      trusted(event);
      return getResumesPathInfo(app.getPath("userData"), currentCustomResumesPath);
    });
    ipcMain.handle("desktop:select-resumes-folder", async (event) => {
      trusted(event);
      const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
      const result = await dialog.showOpenDialog(win!, {
        title: "Choose Resumes Folder",
        buttonLabel: "Select Folder",
        properties: ["openDirectory", "createDirectory"],
      });
      if (result.canceled || !result.filePaths.length) {
        return null;
      }
      return result.filePaths[0];
    });
    ipcMain.handle(
      "desktop:set-resumes-path",
      async (event, newPath: string | null, copyExisting: boolean = false) => {
        trusted(event);
        const defaultPath = getDefaultResumesRootDir(app.getPath("userData"));
        const prevPath = getResumesRootDir(app.getPath("userData"), currentCustomResumesPath);
        const normalizedNew =
          newPath && resolve(newPath) !== resolve(defaultPath) ? resolve(newPath) : null;

        if (normalizedNew) {
          mkdirSync(normalizedNew, { recursive: true });
          if (copyExisting) {
            copyResumesDirectory(prevPath, normalizedNew);
          }
        } else if (copyExisting && currentCustomResumesPath) {
          copyResumesDirectory(prevPath, defaultPath);
        }

        currentCustomResumesPath = normalizedNew;

        try {
          repository!.updateDesktopSettings({ resumesPath: normalizedNew || undefined });
        } catch (err) {
          console.error("Failed to persist custom resumesPath into settings", err);
        }

        return getResumesPathInfo(app.getPath("userData"), currentCustomResumesPath);
      },
    );
    ipcMain.handle("desktop:check-update", async (event) => {
      trusted(event);
      return checkForUpdate(app.getVersion());
    });
    ipcMain.handle("desktop:open-external", async (event, url: unknown) => {
      trusted(event);
      if (typeof url === "string" && /^https?:\/\//i.test(url)) {
        void shell.openExternal(url);
        return true;
      }
      return false;
    });
    void repository.performDailyBackup();
    createWindow();
    scheduler = new Scheduler(repository!, {
      onFocusApp: (route) => focusApp(route),
      iconPath: join(here, "../renderer/hound.png"),
    });
    scheduler.start();
    maintenanceTimer = setInterval(() => {
      try {
        repository?.purgeExpiredApplications();
      } catch {}
    }, 60 * 60 * 1000);

    setTimeout(async () => {
      try {
        const updateInfo = await checkForUpdate(app.getVersion());
        if (updateInfo.updateAvailable && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("desktop:update-available", updateInfo);
        }
      } catch (err) {
        console.warn("Background update check failed", err);
      }
    }, 4000);
    const icon = nativeImage
      .createFromPath(join(here, "../renderer/hound.png"))
      .resize({ width: 20, height: 20 });
    tray = new Tray(icon);
    tray.setToolTip("Hound — Your next chapter");
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Open", click: () => showWindow() },
        {
          label: "Quick Add",
          accelerator: "CommandOrControl+Shift+J",
          click: () => openQuickAddWindow(),
        },
        { type: "separator" },
        {
          label: "Quit",
          click: () => {
            quitting = true;
            app.quit();
          },
        },
      ]),
    );
    tray.on("click", () => showWindow());
    tray.on("double-click", () => showWindow());
    globalShortcut.register("CommandOrControl+Shift+J", () => openQuickAddWindow());
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  })
  .catch((error: unknown) => {
    console.error("Hound could not initialize its local database", error);
    dialog.showErrorBox(
      "Hound couldn't start",
      "The local database could not be opened or migrated. Your existing database has not been reset. Please check the application logs.",
    );
    app.quit();
  });
}
app.on("before-quit", () => {
  quitting = true;
});
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  tray?.destroy();
  if (maintenanceTimer) clearInterval(maintenanceTimer);
  scheduler?.stop();
  repository?.close();
});
app.on("window-all-closed", () => {
  if (!tray && process.platform !== "darwin") app.quit();
});
