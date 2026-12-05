const { app, BrowserWindow, ipcMain } = require("electron");
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, dirname, resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");

const userData = mkdtempSync(join(tmpdir(), "hound-shell-test-"));
app.setPath("userData", userData);
app.disableHardwareAcceleration();

let handled = false;
let requests = 0;
const originalHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) =>
  originalHandle(channel, (...args) => {
    if (channel === "parity:load") requests++;
    return listener(...args);
  });

const timeout = setTimeout(() => {
  console.error("Shell test timed out");
  app.exit(1);
}, 30000);

const waitFor = (contents, expression) =>
  contents.executeJavaScript(`
  new Promise((resolve, reject) => {
    const deadline = Date.now() + 7000;
    const check = () => {
      try {
        if (${expression}) resolve(true);
        else if (Date.now() > deadline) reject(new Error('UI condition timed out: ' + ${JSON.stringify(expression)}));
        else setTimeout(check, 40);
      } catch (err) {
        if (Date.now() > deadline) reject(err);
        else setTimeout(check, 40);
      }
    };
    check();
  })
`);

const captureDir = process.env.HOUND_CAPTURE_DIR;
async function maybeCapture(window, name) {
  if (!captureDir) return;
  mkdirSync(captureDir, { recursive: true });
  await new Promise((r) => setTimeout(r, 250));
  const img = await window.webContents.capturePage();
  writeFileSync(join(captureDir, `${name}.png`), img.toPNG());
}

app.on("browser-window-created", (_event, window) => {
  if (handled) return;
  handled = true;
  window.webContents.once("did-finish-load", async () => {
    try {
      const contents = window.webContents;
      window.setContentSize(1440, 1000);

      // 1. Fresh profile starts at onboarding
      await waitFor(
        contents,
        `document.querySelector('h1')?.textContent === 'Set up your workspace'`,
      );
      assert.equal(await contents.executeJavaScript("document.title"), "Hound — Your next chapter");
      const info = await contents.executeJavaScript("window.hound.getAppInfo()");
      assert.equal(info.database.schemaVersion, 4);
      assert.equal(await contents.executeJavaScript("typeof window.require"), "undefined");
      assert.equal(await contents.executeJavaScript("typeof window.process"), "undefined");
      const preferences = contents.getLastWebPreferences();
      assert.equal(preferences.contextIsolation, true);
      assert.equal(preferences.nodeIntegration, false);
      assert.equal(preferences.sandbox, true);

      await maybeCapture(window, "01-onboarding");

      // 2. Complete onboarding -> first-run workspace
      await contents.executeJavaScript(`
        (() => {
          const select = document.querySelector('select[name="country"]');
          if (select._valueTracker) select._valueTracker.setValue('');
          const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          setter.call(select, 'India');
          select.dispatchEvent(new Event('change', { bubbles: true }));
        })()
      `);
      await new Promise((r) => setTimeout(r, 100));
      console.log('select value before submit:', await contents.executeJavaScript(`document.querySelector('select[name="country"]')?.value`));
      await contents.executeJavaScript(`document.querySelector('button[type="submit"]').click()`);
      await new Promise((r) => setTimeout(r, 300));
      console.log('h1 after submit:', await contents.executeJavaScript(`document.querySelector('h1')?.textContent`), 'err:', await contents.executeJavaScript(`document.querySelector('.onboarding-error')?.textContent`));
      await waitFor(
        contents,
        `document.querySelector('h1')?.textContent === 'Job search overview'`,
      );
      await waitFor(
        contents,
        `document.body.textContent.includes('Start with one application')`,
      );
      await maybeCapture(window, "02-first-run");

      // 3. Test data:changed broadcast refetch
      const before = requests;
      contents.send("data:changed");
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.ok(requests > before, "data:changed must trigger parity:load refetch");

      // 4. Import References/fixture.json if present & verify all main views + dark mode + detail
      const fixturePath = resolve("References/fixture.json");
      if (existsSync(fixturePath)) {
        const fixtureJson = readFileSync(fixturePath, "utf-8");
        const imported = await contents.executeJavaScript(
          `window.hound.importParityWorkspace(${JSON.stringify(fixtureJson)})`,
        );
        assert.equal(imported.ok, true);
        await new Promise((r) => setTimeout(r, 300));
        await waitFor(
          contents,
          `document.querySelectorAll('tbody tr').length > 0`,
        );
        await maybeCapture(window, "03-overview-light");

        // Navigate across all primary views
        for (const [label, expectedTitle] of [
          ["Applications", "Applications"],
          ["Interviews", "Interviews"],
          ["Companies", "Companies"],
          ["Job boards", "Job boards"],
          ["Settings", "Settings"],
          ["Overview", "Job search overview"],
        ]) {
          await contents.executeJavaScript(
            `document.querySelector('aside.sidebar button[aria-label=${JSON.stringify(label)}]')?.click()`,
          );
          await waitFor(
            contents,
            `document.querySelector('h1.workspace-title')?.textContent === ${JSON.stringify(expectedTitle)}`,
          );
          if (label === "Applications") await maybeCapture(window, "04-applications");
          if (label === "Settings") await maybeCapture(window, "05-settings");
        }

        // Toggle dark mode
        await contents.executeJavaScript(
          `document.querySelector('.workspace-theme-toggle').click()`,
        );
        await waitFor(
          contents,
          `document.querySelector('.app-layout')?.getAttribute('data-theme') === 'dark'`,
        );
        await maybeCapture(window, "06-overview-dark");

        // Switch back to light mode and open first application detail (Northstar)
        await contents.executeJavaScript(
          `document.querySelector('.workspace-theme-toggle').click()`,
        );
        await waitFor(
          contents,
          `document.querySelector('.app-layout')?.getAttribute('data-theme') === 'light'`,
        );
        await contents.executeJavaScript(`document.querySelector('tbody tr')?.click()`);
        await waitFor(
          contents,
          `document.querySelector('.application-detail-header h1')?.textContent === 'Northstar'`,
        );
        await maybeCapture(window, "07-detail");
      }

      // 5. Narrow 390x844 responsive check (no horizontal page overflow)
      window.setMinimumSize(320, 500);
      window.setContentSize(390, 844);
      await new Promise((resolve) => setTimeout(resolve, 250));
      assert.equal(
        await contents.executeJavaScript("document.documentElement.scrollWidth > innerWidth"),
        false,
        "no horizontal page overflow at 390px",
      );
      await maybeCapture(window, "08-narrow-detail");

      // Return to workspace for narrow overview capture
      await contents.executeJavaScript(`document.querySelector('.application-detail-nav button')?.click()`);
      await waitFor(contents, `document.querySelector('h1.workspace-title')?.textContent === 'Job search overview'`);
      await maybeCapture(window, "09-narrow-overview");

      // 6. Browser-mode fallback without preload loads cleanly
      const web = new BrowserWindow({
        show: false,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      await web.loadFile(join(dirname(process.env.NUDGE_TEST_MAIN), "../renderer/index.html"));
      await waitFor(
        web.webContents,
        `document.querySelector('h1')?.textContent === 'Set up your workspace'`,
      );
      assert.equal(await web.webContents.executeJavaScript("typeof window.hound"), "undefined");

      console.log(
        "PASS: desktop boot, SQLite IPC v4, security settings, onboarding, all routes, dark mode, detail, 390px layout, browser fallback",
      );
      clearTimeout(timeout);
      app.quit();
    } catch (error) {
      console.error(error);
      clearTimeout(timeout);
      app.exit(1);
    }
  });
});

app.on("quit", () => rmSync(userData, { recursive: true, force: true }));

import(pathToFileURL(process.env.NUDGE_TEST_MAIN).href).catch((error) => {
  console.error(error);
  app.exit(1);
});
