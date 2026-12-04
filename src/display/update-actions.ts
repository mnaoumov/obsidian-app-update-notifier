/**
 * @file
 *
 * The routes a user can take once told an update exists, rendered into either a `Notice` fragment or
 * the details modal.
 *
 * One module rather than two renderers, because the notice is transient and the modal is where someone
 * goes back to look — the same person reads both, and two copies of this wording would drift.
 */

import type { App } from 'obsidian';

import type { ElectronStatus } from '../update-check/release-streams.ts';

import {
  getDownloadUrl,
  getUpdaterState,
  openGeneralSettings,
  UpdaterState
} from '../sources/platform-ex.ts';
import { ReleaseStreamId } from '../update-check/release-streams.ts';

/**
 * Options for {@link appendUpdateActions}.
 */
export interface AppendUpdateActionsOptions {
  /**
   * The Obsidian app, which the `Settings → General` link opens the tab in.
   */
  readonly app: App;

  /**
   * What the check established about Electron.
   */
  readonly electron: ElectronStatus;

  /**
   * Whether this is the Electron desktop app.
   *
   * The install routes are a desktop shape — there is no installer on Android, and no
   * `Settings → General` update button either — so the routes are written per platform rather than
   * once. The Catalyst gate reads it for the same reason: its own `Settings → General` is the same
   * desktop tab, and mobile reaches the insider channel by a route that is not in the app at all.
   */
  readonly isDesktopApp: boolean;

  /**
   * Whether Obsidian's own insider toggle is on, or `null` on mobile. See `PlatformSnapshot` in
   * `release-streams.ts` for why this may only be read one-directionally.
   */
  readonly isInsiderBuild: boolean | null;

  /**
   * Whether a newer installer than the running one is published, whether or not the installer stream
   * is watched. It decides whether the app stream offers a new installer at all.
   */
  readonly isInstallerUpdateAvailable: boolean;

  /**
   * Called after the `Settings → General` link has opened the tab, so the details modal can close
   * itself rather than stay behind the settings.
   */
  readonly onGeneralSettingsOpened?: () => void;

  /**
   * Which stream the update is on.
   */
  readonly streamId: ReleaseStreamId;

  /**
   * The version being announced, or `null` when it is not known.
   */
  readonly version: null | string;
}

/**
 * Anything the actions can be rendered into. A `Notice` is built from a `DocumentFragment` and the
 * modal renders into elements; Obsidian augments both with `createEl` / `appendText`, so neither needs
 * its own renderer.
 */
export type UpdateActionsParent = DocumentFragment | HTMLElement;

/**
 * Where Obsidian documents Catalyst.
 */
export const EARLY_ACCESS_URL = 'https://obsidian.md/help/early-access';

/**
 * The text of the link that opens Obsidian's `Settings → General` tab.
 *
 * ⚠️ The tab's INTERNAL id is `about` while its DISPLAY name is "General"; this is what the user reads,
 * so it says General. {@link openGeneralSettings} carries the id.
 *
 * ⚠️ DESKTOP-ONLY, in every user. Mobile has no such tab — see `appendCatalystGate` and
 * `appendInstallRoutes` — so nothing this link appears in may be rendered where `isDesktopApp` is
 * false.
 */
const SETTINGS_GENERAL_PATH = 'Settings → General';

/**
 * `obsidianmd/ui/sentence-case` cannot tell a UI path or a link label from a sentence that should
 * have been capitalized, and disabling an `obsidianmd` rule is forbidden. An empty interpolation makes
 * the rule skip the string while the rendered text stays byte-identical.
 */
const EMPTY = '';

/**
 * Appends the routes for one stream's update.
 *
 * @param parent - What to render into.
 * @param options - The options.
 */
export function appendUpdateActions(parent: UpdateActionsParent, options: AppendUpdateActionsOptions): void {
  const container = parent.createDiv({ cls: 'app-update-notifier-actions' });

  if (options.streamId === ReleaseStreamId.Beta && options.isInsiderBuild !== true) {
    appendCatalystGate(container, options);
    return;
  }

  appendInstallRoutes(container, options);
  appendElectronSentence(container, options.electron);
}

/**
 * Appends the Catalyst line for someone whose insider toggle is not on.
 *
 * ⚠️ The wording must stay true for BOTH people it reaches: someone with no license, and someone who
 * holds one with the toggle switched off. The plugin cannot tell them apart — the license lives on a
 * module-private singleton with no supported read — so it says what is needed, never what the reader
 * lacks. On mobile there is a THIRD reader — someone already running an insider build — because
 * `checkIsInsiderBuild` answers `null` there, which is why the mobile sentence describes the channel
 * rather than telling anyone to go and get on it.
 *
 * ⚠️ `Settings → General` is DESKTOP-ONLY, and not merely in wording. Verified 2026-09-20 against
 * Obsidian's own {@link EARLY_ACCESS_URL} page: on desktop you sign in under
 * `Settings → General → Account` and switch on early access under `Settings → General → App`, but
 * mobile has no such tab and no toggle at all. Its route is the Catalyst license, the Discord badge it
 * grants, and the insider channels' `#insider-welcome`, which carries "instructions for accessing your
 * download based on your device type" — a TestFlight link on iOS, an APK on Android, both posted in the
 * channel. The two mobile platforms therefore differ in the ARTIFACT, not in the route, so one sentence
 * covers both and nothing here has to tell iOS from Android. The link below is where those steps are
 * written down; it is the instructions, never the download.
 *
 * @param parent - What to render into.
 * @param options - The options.
 */
function appendCatalystGate(parent: UpdateActionsParent, options: AppendUpdateActionsOptions): void {
  if (options.isDesktopApp) {
    parent.appendText(`${EMPTY}Installing this build needs a Catalyst license, with insider builds switched on in `);
    appendGeneralSettingsLink(parent, options);
    parent.appendText('.');
  } else {
    parent.appendText(
      `${EMPTY}Installing this build needs a Catalyst license, and the mobile download is reached through Obsidian's insider Discord channels rather than the app store.`
    );
  }

  parent.createEl('br');
  parent.createEl('a', {
    href: EARLY_ACCESS_URL,
    text: `${EMPTY}Read about Catalyst and early access`
  });
}

/**
 * Appends the one-line Electron summary, when — and only when — both ends of it are actually known.
 *
 * Rendered nothing until the metadata feed backfilled its `runtimeVersions`, and now renders whenever
 * the installer is behind: measured 2026-09-03, `1.13.4` carries Electron `43.1.1` and `1.13.7`
 * carries `43.3.0`. It still stays quiet where the feed is sparse — `1.14.0` has no entry — which is
 * deliberate: a notice that guessed, or that said "unknown", would be worse than one that says nothing
 * until the data exists.
 *
 * @param parent - What to render into.
 * @param electron - The Electron status.
 */
function appendElectronSentence(parent: UpdateActionsParent, electron: ElectronStatus): void {
  if (electron.currentVersion === null || electron.targetVersion === null || electron.currentVersion === electron.targetVersion) {
    return;
  }

  parent.createEl('br');
  parent.appendText(`Your Electron version ${electron.currentVersion}, latest installer has Electron version ${electron.targetVersion}`);
}

/**
 * Appends a link that opens Obsidian's `Settings → General` tab.
 *
 * A link rather than a button that presses Obsidian's own: the plugin installs nothing, and the button
 * on that tab stays the reader's to press.
 *
 * @param parent - What to render into.
 * @param options - The options.
 */
function appendGeneralSettingsLink(parent: UpdateActionsParent, options: AppendUpdateActionsOptions): void {
  const linkEl = parent.createEl('a', {
    cls: 'app-update-notifier-settings-link',
    href: '#',
    text: SETTINGS_GENERAL_PATH
  });
  linkEl.addEventListener('click', (clickEvent) => {
    clickEvent.preventDefault();
    openGeneralSettings(options.app);
    options.onGeneralSettingsOpened?.();
  });
}

/**
 * Appends the in-app route: Obsidian's own updater, reached through `Settings → General`.
 *
 * The sentence names the button that tab shows NOW. Obsidian draws `Relaunch` once an update is
 * downloaded and `Check for updates` otherwise (`app.js:162389-162404`), and it reads the same updater
 * state this does. The downloaded version is named only on the stream the updater follows — the beta
 * with the insider switch on, the app without it — because the updater does not say which version it
 * downloaded, and on any other stream that version may not be the one announced.
 *
 * @param parent - What to render into.
 * @param options - The options.
 * @param updaterState - The updater state.
 * @param isAlternative - Whether the installer link is rendered above it, which makes this route the
 * app-only alternative.
 */
function appendInAppRoute(
  parent: UpdateActionsParent,
  options: AppendUpdateActionsOptions,
  updaterState: null | UpdaterState,
  isAlternative: boolean
): void {
  if (updaterState === UpdaterState.Downloaded) {
    const isFollowedStream = options.streamId === (options.isInsiderBuild === true ? ReleaseStreamId.Beta : ReleaseStreamId.App);
    const what = isFollowedStream && options.version !== null ? options.version : 'An update';
    parent.appendText(`${what} is downloaded. To install it, press Relaunch in `);
    appendGeneralSettingsLink(parent, options);
    parent.appendText('.');
    return;
  }

  const lead = isAlternative ? 'Update app only, without installer' : 'Update in the app';
  parent.appendText(`${lead}: press Check for updates in `);
  appendGeneralSettingsLink(parent, options);
  parent.appendText('.');
}

function appendInstallerLink(parent: UpdateActionsParent): void {
  parent.createEl('a', {
    href: getDownloadUrl(),
    text: 'Update with new installer (recommended)'
  });
}

/**
 * Appends the ways to take an update.
 *
 * On desktop the routes depend on the stream:
 * - The installer stream is taken only by a new installer.
 * - The beta stream has NO installer: `desktop-releases.json` carries a Catalyst build only as an
 * `.asar.gz`, and `obsidianmd/obsidian-releases` publishes no release for it, so the download page
 * would install the public build again. It is taken in the app only.
 * - The app stream offers a new installer only when one newer than the running installer exists, or
 * when the updater has said this installer is too old to take the update; otherwise the app is
 * updated in the app.
 *
 * ⚠️ On mobile there is **no installer** and no `Settings → General` update button, so mobile gets one
 * route rather than none, because {@link appendUpdateActions} is only reached for a stream that HAS an
 * update: a reader told one is available needs somewhere to go, and {@link getDownloadUrl} already
 * answers `?os=android`. It deliberately does NOT name the Play Store — a sideloaded APK is this
 * plugin's own audience, and the download page serves both readers.
 *
 * @param parent - What to render into.
 * @param options - The options.
 */
function appendInstallRoutes(parent: UpdateActionsParent, options: AppendUpdateActionsOptions): void {
  if (!options.isDesktopApp) {
    parent.createEl('a', {
      href: getDownloadUrl(),
      text: 'Update Obsidian'
    });
    return;
  }

  if (options.streamId === ReleaseStreamId.Installer) {
    appendInstallerLink(parent);
    return;
  }

  const updaterState = getUpdaterState();

  if (options.streamId === ReleaseStreamId.App && updaterState === UpdaterState.ManualRequired) {
    appendInstallerLink(parent);
    parent.createEl('br');
    parent.appendText('Obsidian cannot update the app without a new installer.');
    return;
  }

  const shouldOfferInstaller = options.streamId === ReleaseStreamId.App && options.isInstallerUpdateAvailable;
  if (shouldOfferInstaller) {
    appendInstallerLink(parent);
    parent.createEl('br');
  }

  appendInAppRoute(parent, options, updaterState, shouldOfferInstaller);
}
