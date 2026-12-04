/**
 * @file
 *
 * The single place this plugin reads Obsidian's own version and update state from.
 *
 * `Platform.version` (the APP version) and `Platform.build` (the INSTALLER version) are both populated by
 * Obsidian at startup — `app.js:226329-226330` assigns them from `ipcRenderer.sendSync('version')` and
 * `electron.remote.app.getVersion()` — and are read here through `obsidian-typings`' `PlatformEx`. Both are
 * initialized to `''` (`app.js:40090-40091`), so an empty string means "not populated".
 */

import type { App } from 'obsidian';

import { getPlatformEx } from '@obsidian-typings/obsidian-public-latest/implementations';
import { Platform } from 'obsidian';

/**
 * What Obsidian's own desktop updater has done since the app started. See {@link getUpdaterState}.
 */
export enum UpdaterState {
  /**
   * A new app bundle is downloaded and is installed by a relaunch.
   */
  Downloaded = 'downloaded',

  /**
   * Nothing is waiting: the app is current, or the updater has not found anything yet.
   */
  Idle = 'idle',

  /**
   * The updater found an update this installer is too old to take, so only a new installer brings it.
   */
  ManualRequired = 'manualRequired'
}

const DOWNLOAD_URL = 'https://obsidian.md/download';

const GENERAL_SETTINGS_TAB_ID = 'about';

/**
 * Obsidian maps Node's `process.platform` onto its own three-value `os` query parameter; anything it
 * does not name explicitly is treated as Linux (`app.js:61879`).
 */
const OS_BY_NODE_PLATFORM: Readonly<Record<string, string>> = {
  darwin: 'mac',
  win32: 'win'
};

/**
 * Reads whether Obsidian's own automatic updates are switched off.
 *
 * This is the reason the plugin exists: the same setting that stops Obsidian installing an update also
 * stops it CHECKING for one, so with it off nothing else reports that a release happened.
 *
 * @returns `true` when automatic updates are disabled, `false` when they are enabled, and `null` on
 * mobile, where the setting does not exist.
 */
export function checkIsAutoUpdateDisabled(): boolean | null {
  const ipcRenderer = getIpcRenderer();
  // Obsidian deletes the stored flag rather than storing `false`, so "enabled" reads back as `undefined`.
  return ipcRenderer ? ipcRenderer.sendSync('disable-update') === true : null;
}

/**
 * Reads whether the insider (Catalyst) build channel is switched on.
 *
 * ⚠️ The `null` argument is NOT optional and NOT a placeholder. `insider-build` is a read/write channel:
 * called with a boolean it WRITES the setting (`app.js:202189`), and only `null` reads it
 * (`app.js:202186`). Passing anything else here would silently switch a user's release channel.
 *
 * @returns `true` when the insider build channel is on, `false` when it is off, and `null` on mobile.
 */
export function checkIsInsiderBuild(): boolean | null {
  const ipcRenderer = getIpcRenderer();
  return ipcRenderer ? ipcRenderer.sendSync('insider-build', null) : null;
}

/**
 * Reads the running app version — the `obsidian.asar` bundle, which is what auto-update replaces.
 *
 * @returns The app version, or `null` when Obsidian has not populated it.
 */
export function getAppVersion(): null | string {
  return getPlatformEx().version || null;
}

/**
 * Builds the download link for the current platform, the same way Obsidian's own "installer version too
 * low" recommendation does (`app.js:61875-61886`) — so the link this plugin offers is the link Obsidian
 * would have offered.
 *
 * @returns The download URL.
 */
export function getDownloadUrl(): string {
  if (!Platform.isDesktopApp) {
    return `${DOWNLOAD_URL}?os=${Platform.isAndroidApp ? 'android' : 'ios'}`;
  }

  const os = OS_BY_NODE_PLATFORM[process.platform] ?? 'linux';
  return `${DOWNLOAD_URL}?os=${os}&arch=${process.arch}`;
}

/**
 * Reads the Electron version bundled with the current installer.
 *
 * Desktop only — there is no `process` on mobile.
 *
 * @returns The Electron version, or `null` on mobile.
 */
export function getElectronVersion(): null | string {
  // Bracketed because `process.versions` is an index signature, and `electron` is only present in it
  // when Obsidian is the Electron desktop app.
  return Platform.isDesktopApp ? process.versions['electron'] ?? null : null;
}

/**
 * Reads the installer version — the Obsidian executable on disk, as opposed to the app bundle it loads.
 *
 * This is the version that carries Electron, so it is the one that gates the features with a minimum
 * Electron requirement, and it does NOT move when the app auto-updates.
 *
 * @returns The installer version, or `null` on mobile, where the distinction does not exist.
 */
export function getInstallerVersion(): null | string {
  return Platform.isDesktopApp ? getPlatformEx().build || null : null;
}

/**
 * Reads what Obsidian's own updater has done since the app started.
 *
 * The main process keeps one string (obsidian.asar `main.js:5616-5621`) and answers it on the `update`
 * channel (`main.js:6935`): `update-downloaded` once a new app bundle is on disk and waits for a
 * relaunch, `update-manual-required` once the updater found an update this installer is too old to
 * take, and `''` otherwise. `Settings → General` reads the same channel to choose between its
 * `Relaunch` and `Check for updates` buttons (`app.js:162360-162404`), so the wording built from it
 * names the button the reader will actually see.
 *
 * @returns The updater state, or `null` on mobile, where there is no such updater.
 */
export function getUpdaterState(): null | UpdaterState {
  const ipcRenderer = getIpcRenderer();
  if (!ipcRenderer) {
    return null;
  }

  switch (ipcRenderer.sendSync('update')) {
    case 'update-downloaded': {
      return UpdaterState.Downloaded;
    }
    case 'update-manual-required': {
      return UpdaterState.ManualRequired;
    }
    default: {
      return UpdaterState.Idle;
    }
  }
}

/**
 * Opens Obsidian's `Settings → General` tab, the one that holds its own update button.
 *
 * ⚠️ The tab's INTERNAL id is `about` (`app.js:162084`) while its DISPLAY name is "General". The plugin
 * only opens the tab; the button on it stays the reader's to press.
 *
 * @param app - The Obsidian app.
 */
export function openGeneralSettings(app: App): void {
  app.setting.open();
  app.setting.openTabById(GENERAL_SETTINGS_TAB_ID);
}

function getIpcRenderer(): null | typeof window.electron.ipcRenderer {
  // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- Obsidian's preload exposes the `electron` bridge on the main window only.
  return Platform.isDesktopApp ? window.electron.ipcRenderer : null;
}
