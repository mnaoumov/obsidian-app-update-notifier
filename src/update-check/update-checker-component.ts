import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { App } from 'obsidian';

import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { CallbackLayoutReadyComponent } from '@mnaoumov/obsidian-lib/components/layout-ready-component';
import { convertAsyncToSync } from '@mnaoumov/typescript-lib/async';
import { getDebugger } from '@mnaoumov/typescript-lib/debug';
import { Platform } from 'obsidian';

import type { PluginSettingsComponent } from '../settings/plugin-settings-component.ts';
import type { ObsidianMetadata } from '../sources/obsidian-metadata-api.ts';
import type { GitHubRelease } from '../sources/obsidian-releases-api.ts';
import type {
  ElectronStatus,
  PlatformSnapshot,
  ReleaseFeeds,
  ReleaseStreamStatus
} from './release-streams.ts';

import { appendUpdateActions } from '../display/update-actions.ts';
import { FeedRequestError } from '../sources/feed-request.ts';
import {
  fetchObsidianMetadata,
  getMirroredReleases
} from '../sources/obsidian-metadata-api.ts';
import {
  ChangelogPlatform,
  fetchChangelogEntries,
  fetchDesktopReleases,
  fetchGitHubReleases,
  findNewestPublicVersion
} from '../sources/obsidian-releases-api.ts';
import {
  checkIsInsiderBuild,
  getAppVersion,
  getElectronVersion,
  getInstallerVersion
} from '../sources/platform-ex.ts';
import {
  ReleaseStreamId,
  resolveAppStreamStatus,
  resolveBetaStreamStatus,
  resolveElectronStatus,
  resolveInstallerStreamStatus
} from './release-streams.ts';
import { checkIsReleaseHeld } from './release-wait.ts';

/**
 * Why the most recent check failed.
 */
export interface UpdateCheckFailure {
  /**
   * When the check failed, as a millisecond timestamp.
   */
  readonly failedAtInMilliseconds: number;

  /**
   * The reason, as a full sentence. For a feed, it names the feed, its host and the HTTP status.
   */
  readonly message: string;
}

/**
 * What the most recent SUCCESSFUL check found.
 */
export interface UpdateCheckResult {
  /**
   * When the check completed, as a millisecond timestamp.
   */
  readonly checkedAtInMilliseconds: number;

  /**
   * What the check established about Electron. Reported whether or not the installer stream is being
   * watched — someone who switched that setting off still deserves to be told their Electron is below
   * the floor.
   */
  readonly electron: ElectronStatus;

  /**
   * Whether a newer desktop installer than the running one is published. Resolved whether or not the
   * installer stream is being watched, because the app stream's routes offer a new installer only when
   * there is one.
   */
  readonly isInstallerUpdateAvailable: boolean;

  /**
   * The platform state the check was resolved against.
   */
  readonly platform: PlatformSnapshot;

  /**
   * One status per stream being watched, in display order.
   */
  readonly statuses: readonly ReleaseStreamStatus[];
}

interface GitHubReleasesFailure {
  readonly error: unknown;
  readonly releases: null;
}

type GitHubReleasesOutcome = GitHubReleasesFailure | GitHubReleasesSuccess;

interface GitHubReleasesSuccess {
  readonly releases: readonly GitHubRelease[];
}

interface UpdateCheckerComponentConstructorParams {
  readonly app: App;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

const MILLISECONDS_PER_MINUTE = 60_000;

/**
 * The heartbeat. Deliberately far shorter than any check interval: the interval is a SETTING, and
 * ticking once a minute and comparing elapsed time means changing it takes effect immediately, with no
 * timer to tear down and re-register on every save.
 */
const TICK_INTERVAL_IN_MILLISECONDS = MILLISECONDS_PER_MINUTE;

/**
 * The longest a scheduled check stays away from a host that refused it. `GitHub`'s own limit resets
 * within an hour, and the cap also keeps a wrong local clock from turning a reset time into days.
 */
const MAX_REFUSAL_WAIT_IN_MILLISECONDS = 3_600_000;

/**
 * How much longer each refusal in a row makes the next wait.
 */
const REFUSAL_BACKOFF_FACTOR = 2;

export class UpdateCheckerComponent extends ComponentEx {
  /**
   * Why the most recent check failed, or `null` when it succeeded or none has run yet.
   *
   * @returns The failure.
   */
  public get lastFailure(): null | UpdateCheckFailure {
    return this._lastFailure;
  }

  /**
   * The most recent successful check, or `null` before the first one has succeeded.
   *
   * A failed check leaves this alone. Going offline must not make the plugin forget what it already
   * knew, and it must never turn "cannot tell" into "up to date".
   *
   * @returns The last successful result.
   */
  public get lastResult(): null | UpdateCheckResult {
    return this._lastResult;
  }

  /**
   * The release wait currently set, in days, read live so a changed setting applies at once.
   *
   * @returns The wait in days; `0` when it is off.
   */
  public get releaseWaitInDays(): number {
    return this.pluginSettingsComponent.settings.releaseWaitInDays;
  }

  private readonly _debugger = getDebugger('app-update-notifier:update-checker');
  private _lastFailure: null | UpdateCheckFailure = null;
  private _lastResult: null | UpdateCheckResult = null;
  private readonly app: App;
  private consecutiveRefusalCount = 0;
  private readonly listeners: (() => void)[] = [];
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;

  /**
   * The earliest time a SCHEDULED check may run again after a host refused one. A check the reader asks
   * for never waits.
   */
  private refusalWaitEndInMilliseconds = 0;

  public constructor(params: UpdateCheckerComponentConstructorParams) {
    super();
    this.app = params.app;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
  }

  /**
   * Registers a listener called whenever {@link UpdateCheckerComponent.lastResult} or
   * {@link UpdateCheckerComponent.lastFailure} changes.
   *
   * @param listener - The listener.
   */
  public addResultListener(listener: () => void): void {
    this.listeners.push(listener);
  }

  /**
   * Runs one check.
   *
   * Never throws: a check that fails is a check that found nothing, and the plugin's whole job is to be
   * quietly informative. A MANUAL check does report its failure, because someone who just asked
   * deserves an answer either way.
   *
   * @param shouldReportFailure - Whether to show a notice when the check fails.
   * @returns A {@link Promise} that resolves once the check has finished.
   */
  public async check(shouldReportFailure = false): Promise<void> {
    try {
      const feeds = await this.fetchFeeds();
      const platform = readPlatformSnapshot();
      const statuses = this.resolveStatuses(feeds, platform);
      const electron = resolveElectronStatus(feeds, platform);
      const isInstallerUpdateAvailable = resolveInstallerStreamStatus(feeds, platform).isUpdateAvailable;

      this._lastResult = {
        checkedAtInMilliseconds: Date.now(),
        electron,
        isInstallerUpdateAvailable,
        platform,
        statuses
      };
      this._lastFailure = null;
      this.consecutiveRefusalCount = 0;
      this.refusalWaitEndInMilliseconds = 0;

      await this.notifyNewVersions(this._lastResult);
      this.fireResultChanged();
    } catch (error) {
      this._debugger('Update check failed', error);
      const message = error instanceof Error ? error.message : String(error);
      this._lastFailure = {
        failedAtInMilliseconds: Date.now(),
        message
      };
      this.scheduleRetry(error);
      this.fireResultChanged();
      if (shouldReportFailure) {
        this.pluginNoticeComponent.showNotice(`Could not check for Obsidian updates. ${message}`);
      }
    }
  }

  public override onload(): void {
    super.onload();

    this.addChild(
      new CallbackLayoutReadyComponent(this.app, async () => {
        await this.check();
      })
    );

    this.registerInterval(window.setInterval(
      convertAsyncToSync(async () => {
        await this.tick();
      }),
      TICK_INTERVAL_IN_MILLISECONDS
    ));
  }

  private async fetchFeeds(): Promise<ReleaseFeeds> {
    const [changelogEntries, desktopReleases, gitHubReleasesOutcome, metadata] = await Promise.all([
      fetchChangelogEntries(),
      fetchDesktopReleases(),
      fetchGitHubReleasesOutcome(),
      fetchOptionalMetadata()
    ]);

    const feeds = {
      changelogEntries,
      desktopReleases,
      metadata
    };

    if (gitHubReleasesOutcome.releases !== null) {
      return {
        ...feeds,
        gitHubReleases: gitHubReleasesOutcome.releases
      };
    }

    this._debugger('Could not read the GitHub releases, so the metadata mirror is tried', gitHubReleasesOutcome.error);
    const mirroredReleases = getMirroredReleases(metadata, [
      desktopReleases.latestVersion,
      findNewestPublicVersion(changelogEntries, ChangelogPlatform.Desktop),
      findNewestPublicVersion(changelogEntries, ChangelogPlatform.Mobile)
    ]);
    if (mirroredReleases === null) {
      throw gitHubReleasesOutcome.error;
    }

    return {
      ...feeds,
      gitHubReleases: mirroredReleases
    };
  }

  private fireResultChanged(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private async notifyNewVersions(result: UpdateCheckResult): Promise<void> {
    const nowInMilliseconds = Date.now();

    for (const status of result.statuses) {
      // A release held by the release wait is not recorded as notified, so the first check after its
      // wait ends announces it.
      if (
        !status.isUpdateAvailable
        || status.latestVersion === null
        || this.pluginSettingsComponent.checkWasNotified(status.id, status.latestVersion)
        || checkIsReleaseHeld(status, this.releaseWaitInDays, nowInMilliseconds)
      ) {
        continue;
      }

      this.pluginNoticeComponent.showNotice(createUpdateNoticeFragment(this.app, status, status.latestVersion, result));
      await this.pluginSettingsComponent.recordNotified(status.id, status.latestVersion);
    }
  }

  private resolveStatuses(feeds: ReleaseFeeds, platform: PlatformSnapshot): ReleaseStreamStatus[] {
    // Obsidian publishes no release feed of any kind for iOS, so there is nothing truthful to say
    // there — better than reporting the Android version to an iPhone.
    if (!platform.isDesktopApp && !platform.isAndroidApp) {
      return [];
    }

    const statuses = [resolveAppStreamStatus(feeds, platform)];

    if (this.pluginSettingsComponent.checkShouldWatchBetaStream()) {
      statuses.push(resolveBetaStreamStatus(feeds, platform));
    }

    if (platform.isDesktopApp && this.pluginSettingsComponent.settings.shouldWatchInstallerStream) {
      statuses.push(resolveInstallerStreamStatus(feeds, platform));
    }

    return statuses;
  }

  /**
   * Decides when the next scheduled check may run after a failure.
   *
   * Only a refusal waits: 1 minute, then 2, 4 and so on, and at least until the limit resets when the
   * host says when that is. Asking a host that is over its limit every minute only keeps the shared
   * address over it. A check that never reached the host keeps the one-minute heartbeat, so an answer
   * comes soon after the reader is back online.
   *
   * @param error - Why the check failed.
   */
  private scheduleRetry(error: unknown): void {
    if (!(error instanceof FeedRequestError) || error.status === null) {
      this.consecutiveRefusalCount = 0;
      this.refusalWaitEndInMilliseconds = 0;
      return;
    }

    const nowInMilliseconds = Date.now();
    const backoffInMilliseconds = MILLISECONDS_PER_MINUTE * REFUSAL_BACKOFF_FACTOR ** this.consecutiveRefusalCount;
    const limitInMilliseconds = (error.retryAtInMilliseconds ?? nowInMilliseconds) - nowInMilliseconds;
    this.consecutiveRefusalCount++;
    this.refusalWaitEndInMilliseconds = nowInMilliseconds + Math.min(Math.max(backoffInMilliseconds, limitInMilliseconds), MAX_REFUSAL_WAIT_IN_MILLISECONDS);
  }

  private async tick(): Promise<void> {
    const intervalInMinutes = this.pluginSettingsComponent.settings.checkIntervalInMinutes;
    if (intervalInMinutes === 0) {
      return;
    }

    const lastResult = this._lastResult;
    if (lastResult && Date.now() - lastResult.checkedAtInMilliseconds < intervalInMinutes * MILLISECONDS_PER_MINUTE) {
      return;
    }

    if (Date.now() < this.refusalWaitEndInMilliseconds) {
      return;
    }

    await this.check();
  }
}

/**
 * Builds a notice that can be acted on without leaving Obsidian: what happened, where to read about it,
 * and the routes to take it.
 *
 * The links inside need no dismissal guard. A `Notice`'s dismiss is a bubble-phase
 * handler a child click reaches, so an interactive child needs `stopPropagation()` — but that is for
 * BUTTONS, which must leave the notice standing. These are links: following one navigates away, and the
 * notice closing behind it is the correct outcome. The in-app route is a link that opens
 * `Settings → General`, not a button that presses Obsidian's own (see `update-actions.ts`), so nothing
 * here has to stay open.
 *
 * @param app - The Obsidian app, which the `Settings → General` link opens the tab in.
 * @param status - The stream status being announced.
 * @param version - The version being announced.
 * @param result - The check being announced. Passed whole: the routes are platform-shaped and depend
 * on whether the installer is behind as well as the Catalyst gate does, so every read comes from the
 * same snapshot the statuses were resolved from.
 * @returns The notice fragment.
 */
function createUpdateNoticeFragment(
  app: App,
  status: ReleaseStreamStatus,
  version: string,
  result: UpdateCheckResult
): DocumentFragment {
  return createFragment((f) => {
    f.appendText(createUpdateNoticeText(status, version));
    f.createEl('br');
    f.createEl('a', {
      href: status.changelogUrl,
      text: 'Read the changelog'
    });
    appendUpdateActions(f, {
      app,
      electron: result.electron,
      isDesktopApp: result.platform.isDesktopApp,
      isInsiderBuild: result.platform.isInsiderBuild,
      isInstallerUpdateAvailable: result.isInstallerUpdateAvailable,
      streamId: status.id,
      version
    });
  });
}

/**
 * One sentence per stream rather than one sentence with the stream name bolted onto it: an installer
 * update and an app update ask different things of the reader, and "(Installer)" appended to "Obsidian
 * 1.13.7 is available" reads as though the app were out of date when it may not be.
 *
 * @param status - The stream status.
 * @param version - The version being announced. Passed in rather than read off the status, because the
 * caller has already established it is known — a status with an unknown version is never announced.
 * @returns The notice text.
 */
function createUpdateNoticeText(status: ReleaseStreamStatus, version: string): string {
  switch (status.id) {
    case ReleaseStreamId.Beta: {
      return `Obsidian ${version} is available on the insider (Catalyst) channel.`;
    }
    case ReleaseStreamId.Installer: {
      return `A newer Obsidian installer is available: ${version}. Installing it also updates the bundled Electron.`;
    }
    default: {
      return `Obsidian ${version} is available.`;
    }
  }
}

/**
 * Fetches the `GitHub` releases, keeping a failure as a value.
 *
 * The one Obsidian feed whose failure does not end the check at once: it is the only one under a
 * request limit, and the metadata mirror can stand in for it (see `getMirroredReleases`).
 *
 * @returns A {@link Promise} resolving to the releases, or to the reason they could not be read.
 */
async function fetchGitHubReleasesOutcome(): Promise<GitHubReleasesOutcome> {
  try {
    return { releases: await fetchGitHubReleases() };
  } catch (error) {
    return {
      error,
      releases: null
    };
  }
}

/**
 * Fetches the enrichment feed, treating any failure as "it had nothing to add".
 *
 * ⚠️ Asymmetric on purpose, and the asymmetry is the whole design. The other three feeds are Obsidian's
 * own: a check that cannot read them genuinely does not know the answer, so the check reports failure,
 * unless this feed can stand in for the `GitHub` one. This one is a third-party mirror that otherwise
 * only supplies a preferred answer over one the public feeds already give, so its being down must
 * degrade the notice, never the check. Wrapping it here rather than at the call site keeps `Promise.all`
 * above — a `catch` that belongs to one feed should not turn the others into `allSettled` and lose
 * their failure.
 *
 * @returns A {@link Promise} resolving to the metadata, or to `null` when it could not be read.
 */
async function fetchOptionalMetadata(): Promise<null | ObsidianMetadata> {
  try {
    return await fetchObsidianMetadata();
  } catch {
    return null;
  }
}

function readPlatformSnapshot(): PlatformSnapshot {
  return {
    appVersion: getAppVersion(),
    electronVersion: getElectronVersion(),
    installerVersion: getInstallerVersion(),
    isAndroidApp: Platform.isAndroidApp,
    isDesktopApp: Platform.isDesktopApp,
    isInsiderBuild: checkIsInsiderBuild()
  };
}
