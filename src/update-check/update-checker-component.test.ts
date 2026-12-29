import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { App as AppOriginal } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { Platform } from 'obsidian';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../settings/plugin-settings-component.ts';

import { PluginSettings } from '../settings/plugin-settings.ts';
import { FeedRequestError } from '../sources/feed-request.ts';
import { fetchObsidianMetadata } from '../sources/obsidian-metadata-api.ts';
import {
  fetchChangelogEntries,
  fetchDesktopReleases,
  fetchGitHubReleases
} from '../sources/obsidian-releases-api.ts';
import {
  checkIsInsiderBuild,
  getAppVersion,
  getElectronVersion,
  getInstallerVersion
} from '../sources/platform-ex.ts';
import { ReleaseStreamId } from './release-streams.ts';
import { UpdateCheckerComponent } from './update-checker-component.ts';

interface MutablePlatform {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Tests reassign this platform property to simulate runtime environments.
  isAndroidApp: boolean;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Tests reassign this platform property to simulate runtime environments.
  isDesktopApp: boolean;
}

vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<typeof import('obsidian')>()),
  Platform: {
    isAndroidApp: false,
    isDesktopApp: true
  }
}));

vi.mock('../sources/obsidian-metadata-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sources/obsidian-metadata-api.ts')>()),
  fetchObsidianMetadata: vi.fn()
}));

vi.mock('../sources/obsidian-releases-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sources/obsidian-releases-api.ts')>()),
  fetchChangelogEntries: vi.fn(),
  fetchDesktopReleases: vi.fn(),
  fetchGitHubReleases: vi.fn()
}));

vi.mock('../sources/platform-ex.ts', () => ({
  checkIsInsiderBuild: vi.fn(),
  getAppVersion: vi.fn(),
  getDownloadUrl: vi.fn(() => 'https://obsidian.md/download?os=win&arch=x64'),
  getElectronVersion: vi.fn(),
  getInstallerVersion: vi.fn(),
  getUpdaterState: vi.fn(() => 'idle'),
  openGeneralSettings: vi.fn(),
  UpdaterState: {
    Downloaded: 'downloaded',
    Idle: 'idle',
    ManualRequired: 'manualRequired'
  }
}));

const DESKTOP_CHANGELOG_URL = 'https://obsidian.md/changelog/2026-08-12-desktop-v1.13.7/';
const MILLISECONDS_PER_DAY = 86_400_000;

const platform = castTo<MutablePlatform>(Platform);
const showNotice = vi.fn();
const checkShouldWatchBetaStream = vi.fn();
const checkWasNotified = vi.fn();
const recordNotified = vi.fn();

let app: AppOriginal;
let settings: PluginSettings;
let layoutReadyCallbacks: (() => void)[];

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();

  platform.isAndroidApp = false;
  platform.isDesktopApp = true;
  settings = new PluginSettings();
  layoutReadyCallbacks = [];

  const appMock = App.createConfigured__();
  appMock.workspace.onLayoutReady = vi.fn((callback: () => void) => {
    layoutReadyCallbacks.push(callback);
  });
  app = appMock.asOriginalType__();

  vi.mocked(getAppVersion).mockReturnValue('1.13.6');
  vi.mocked(getInstallerVersion).mockReturnValue('1.13.4');
  vi.mocked(getElectronVersion).mockReturnValue('34.5.8');
  vi.mocked(checkIsInsiderBuild).mockReturnValue(false);

  // The real feed records nothing for any current version, so an empty index is the
  // production default rather than a degenerate fixture. Individual tests populate it.
  vi.mocked(fetchObsidianMetadata).mockResolvedValue({});

  vi.mocked(fetchChangelogEntries).mockResolvedValue([
    { title: 'Obsidian 1.13.7 Desktop (Public)', url: DESKTOP_CHANGELOG_URL }
  ]);
  vi.mocked(fetchDesktopReleases).mockResolvedValue({
    beta: { latestVersion: '1.13.7', minimumVersion: '1.1.9' },
    latestVersion: '1.13.7',
    minimumVersion: '1.1.9'
  });
  vi.mocked(fetchGitHubReleases).mockResolvedValue([{
    assets: [{ name: 'Obsidian-1.13.7.exe' }],
    body: DESKTOP_CHANGELOG_URL,
    /* eslint-disable-next-line camelcase -- GitHub publishes the tag as `tag_name`; renaming it in the fixture would stop it matching the payload. */
    tag_name: 'v1.13.7'
  }]);

  checkShouldWatchBetaStream.mockReturnValue(false);
  checkWasNotified.mockReturnValue(false);
  recordNotified.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('check', () => {
  it('should record what every watched stream found', async () => {
    const component = createComponent();

    await component.check();

    expect(component.lastResult?.statuses.map((status) => status.id)).toEqual([ReleaseStreamId.App, ReleaseStreamId.Installer]);
  });

  it('should notify listeners so the status bar redraws', async () => {
    const component = createComponent();
    const listener = vi.fn();
    component.addResultListener(listener);

    await component.check();

    expect(listener).toHaveBeenCalledOnce();
  });

  it('should keep the last successful result when a later check fails', async () => {
    const component = createComponent();
    await component.check();
    const lastResult = component.lastResult;

    vi.mocked(fetchDesktopReleases).mockRejectedValue(new Error('offline'));
    await component.check();

    // Going offline must never turn "cannot tell" into "up to date".
    expect(component.lastResult).toBe(lastResult);
  });

  it('should stay silent about a failed scheduled check', async () => {
    vi.mocked(fetchDesktopReleases).mockRejectedValue(new Error('offline'));

    await createComponent().check();

    expect(showNotice).not.toHaveBeenCalled();
  });

  it('should report a failed check that the user asked for', async () => {
    vi.mocked(fetchDesktopReleases).mockRejectedValue(new Error('offline'));

    await createComponent().check(true);

    expect(showNotice).toHaveBeenCalledOnce();
    expect(showNotice).toHaveBeenCalledWith('Could not check for Obsidian updates. offline');
  });

  it('should keep the reason of a failure, tell listeners, and forget it once a check succeeds', async () => {
    const component = createComponent();
    const listener = vi.fn();
    component.addResultListener(listener);
    vi.mocked(fetchDesktopReleases).mockRejectedValueOnce(new Error('offline'));

    await component.check();

    expect(component.lastFailure).toEqual({ failedAtInMilliseconds: Date.now(), message: 'offline' });
    expect(listener).toHaveBeenCalledOnce();

    await component.check();

    expect(component.lastFailure).toBeNull();
  });

  it('should keep the reason even when what was thrown is not an error', async () => {
    vi.mocked(fetchDesktopReleases).mockRejectedValue('offline');
    const component = createComponent();

    await component.check();

    expect(component.lastFailure?.message).toBe('offline');
  });

  it('should succeed anyway when only the enrichment feed fails', async () => {
    /*
     * The asymmetry that defines the fourth feed. Obsidian's own three are the answer, so their failure
     * fails the check (asserted above). The metadata mirror only ever supplies a PREFERRED answer over
     * one the others already give, so its being down must degrade the notice and never the check —
     * otherwise a third-party repo going offline would silently stop this plugin reporting updates.
     */
    vi.mocked(fetchObsidianMetadata).mockRejectedValue(new Error('offline'));

    const component = createComponent();
    await component.check();

    expect(component.lastResult?.statuses.map((status) => status.id)).toEqual([ReleaseStreamId.App, ReleaseStreamId.Installer]);
    expect(component.lastResult?.statuses[0]?.changelogUrl).toBe(DESKTOP_CHANGELOG_URL);
    expect(showNotice).not.toHaveBeenCalledWith('Could not check for Obsidian updates. offline');
  });
});

describe('when the GitHub releases cannot be read', () => {
  const REFUSAL = createRefusal(null);

  beforeEach(() => {
    vi.mocked(fetchGitHubReleases).mockRejectedValue(REFUSAL);
    vi.mocked(fetchChangelogEntries).mockResolvedValue([
      { title: 'Obsidian 1.13.7 Mobile (Public)', url: 'https://obsidian.md/changelog/2026-08-12-mobile-v1.13.7/' },
      { title: 'Obsidian 1.13.7 Desktop (Public)', url: DESKTOP_CHANGELOG_URL }
    ]);
  });

  it('should still answer every stream from the mirror when the mirror is current', async () => {
    mockMirror('1.13.7');
    const component = createComponent();

    await component.check();

    expect(component.lastFailure).toBeNull();
    expect(component.lastResult?.statuses.map((status) => [status.id, status.latestVersion])).toEqual([
      [ReleaseStreamId.App, '1.13.7'],
      [ReleaseStreamId.Installer, '1.13.7']
    ]);
  });

  it('should fail with the GitHub reason, not guess, when the mirror is behind', async () => {
    mockMirror('1.13.6');
    const component = createComponent();

    await component.check();

    expect(component.lastResult).toBeNull();
    expect(component.lastFailure?.message).toBe(REFUSAL.message);
  });
});

describe('notifications', () => {
  it('should announce each newly discovered version once and record it', async () => {
    const component = createComponent();

    await component.check();

    expect(showNotice).toHaveBeenCalledTimes(2);
    expect(recordNotified).toHaveBeenCalledWith(ReleaseStreamId.App, '1.13.7');
    expect(recordNotified).toHaveBeenCalledWith(ReleaseStreamId.Installer, '1.13.7');
  });

  it('should never announce a version twice', async () => {
    checkWasNotified.mockReturnValue(true);
    const component = createComponent();

    await component.check();

    expect(showNotice).not.toHaveBeenCalled();
    expect(recordNotified).not.toHaveBeenCalled();
  });

  describe('with a release wait set', () => {
    const PUBLISHED_AT = '2026-11-12T15:43:18Z';

    beforeEach(() => {
      settings.releaseWaitInDays = 3;
      vi.mocked(fetchGitHubReleases).mockResolvedValue([{
        assets: [{ name: 'Obsidian-1.13.7.exe' }],
        body: DESKTOP_CHANGELOG_URL,
        /* eslint-disable camelcase -- GitHub names the fields `published_at` and `tag_name`. */
        published_at: PUBLISHED_AT,
        tag_name: 'v1.13.7'
        /* eslint-enable camelcase -- GitHub names the fields `published_at` and `tag_name`. */
      }]);
    });

    it('should hold a release back, unrecorded, while it is inside the wait', async () => {
      vi.setSystemTime(Date.parse(PUBLISHED_AT) + MILLISECONDS_PER_DAY);
      const component = createComponent();

      await component.check();

      expect(showNotice).not.toHaveBeenCalled();
      expect(recordNotified).not.toHaveBeenCalled();
      // The check still knows about it: the details panel lists a held release.
      expect(component.lastResult?.statuses.every((status) => status.isUpdateAvailable)).toBe(true);
    });

    it('should announce it at the first check after the wait ends', async () => {
      vi.setSystemTime(Date.parse(PUBLISHED_AT) + 3 * MILLISECONDS_PER_DAY);

      await createComponent().check();

      expect(showNotice).toHaveBeenCalledTimes(2);
      expect(recordNotified).toHaveBeenCalledWith(ReleaseStreamId.App, '1.13.7');
    });

    it('should expose the wait it reads, so the details panel shows the same one', () => {
      expect(createComponent().releaseWaitInDays).toBe(3);
    });
  });

  it('should say nothing when nothing is out of date', async () => {
    vi.mocked(getAppVersion).mockReturnValue('1.13.7');
    vi.mocked(getInstallerVersion).mockReturnValue('1.13.7');

    await createComponent().check();

    expect(showNotice).not.toHaveBeenCalled();
  });
});

describe('which streams are watched', () => {
  it('should add the beta stream when the settings say to watch it', async () => {
    checkShouldWatchBetaStream.mockReturnValue(true);
    const component = createComponent();

    await component.check();

    expect(component.lastResult?.statuses.map((status) => status.id)).toContain(ReleaseStreamId.Beta);
  });

  it('should drop the installer stream when it is switched off', async () => {
    settings.shouldWatchInstallerStream = false;
    const component = createComponent();

    await component.check();

    expect(component.lastResult?.statuses.map((status) => status.id)).not.toContain(ReleaseStreamId.Installer);
  });

  it('should still record whether the installer is behind when its stream is switched off, because the app stream\'s routes depend on it', async () => {
    settings.shouldWatchInstallerStream = false;
    const component = createComponent();

    await component.check();

    expect(component.lastResult?.isInstallerUpdateAvailable).toBe(true);
  });

  it('should record an up-to-date installer as such', async () => {
    vi.mocked(getInstallerVersion).mockReturnValue('1.13.7');
    const component = createComponent();

    await component.check();

    expect(component.lastResult?.isInstallerUpdateAvailable).toBe(false);
  });

  it('should drop the installer stream on mobile whatever the setting says', async () => {
    platform.isDesktopApp = false;
    platform.isAndroidApp = true;
    const component = createComponent();

    await component.check();

    expect(component.lastResult?.statuses.map((status) => status.id)).toEqual([ReleaseStreamId.App]);
  });

  it('should watch nothing on iOS, where Obsidian publishes no feed at all', async () => {
    platform.isDesktopApp = false;
    platform.isAndroidApp = false;
    const component = createComponent();

    await component.check();

    expect(component.lastResult?.statuses).toEqual([]);
    expect(showNotice).not.toHaveBeenCalled();
  });
});

describe('scheduling', () => {
  it('should check once the layout is ready', async () => {
    const component = createComponent();
    component.load();

    for (const callback of layoutReadyCallbacks) {
      callback();
    }
    await vi.runOnlyPendingTimersAsync();

    expect(component.lastResult).not.toBeNull();
    component.unload();
  });

  it('should not check again before the interval has elapsed', async () => {
    const component = createComponent();
    await component.check();
    vi.mocked(fetchDesktopReleases).mockClear();

    await vi.advanceTimersByTimeAsync(0);
    component.load();
    await vi.advanceTimersByTimeAsync(5 * 60_000);

    expect(fetchDesktopReleases).not.toHaveBeenCalled();
    component.unload();
  });

  it('should check again once the interval has elapsed', async () => {
    const component = createComponent();
    await component.check();
    vi.mocked(fetchDesktopReleases).mockClear();
    component.load();

    await vi.advanceTimersByTimeAsync(61 * 60_000);

    expect(fetchDesktopReleases).toHaveBeenCalled();
    component.unload();
  });

  describe('after a host refused a check', () => {
    it('should wait 1, 2, 4 minutes and so on instead of asking every minute', async () => {
      vi.mocked(fetchDesktopReleases).mockRejectedValue(createRefusal(null));

      expect(await collectMinutesOfChecks(16)).toEqual([1, 2, 4, 8, 16]);
    });

    it('should wait until the limit resets when the host says when that is', async () => {
      vi.mocked(fetchDesktopReleases).mockRejectedValue(createRefusal(Date.now() + 30 * 60_000));

      expect(await collectMinutesOfChecks(32)).toEqual([1, 30, 32]);
    });

    it('should never wait longer than an hour, whatever the host or a wrong clock says', async () => {
      vi.mocked(fetchDesktopReleases).mockRejectedValue(createRefusal(Date.now() + 24 * 60 * 60_000));

      expect(await collectMinutesOfChecks(62)).toEqual([1, 61]);
    });

    it('should not hold back a check the reader asks for', async () => {
      const component = createComponent();
      vi.mocked(fetchDesktopReleases).mockRejectedValueOnce(createRefusal(Date.now() + 30 * 60_000));
      await component.check();

      await component.check(true);

      expect(component.lastResult).not.toBeNull();
    });
  });

  it('should ask again every minute while offline, so an answer comes soon after the network does', async () => {
    vi.mocked(fetchDesktopReleases).mockRejectedValue(
      new FeedRequestError({ message: 'offline', retryAtInMilliseconds: null, status: null })
    );

    expect(await collectMinutesOfChecks(4)).toEqual([1, 2, 3, 4]);
  });

  it('should never check on a schedule when the interval is zero', async () => {
    settings.checkIntervalInMinutes = 0;
    const component = createComponent();
    component.load();

    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);

    expect(fetchDesktopReleases).not.toHaveBeenCalled();
    component.unload();
  });
});

/**
 * Runs the schedule and records the minutes at which a check ran.
 *
 * @param durationInMinutes - How long to run it.
 * @returns A {@link Promise} resolving to the minutes.
 */
async function collectMinutesOfChecks(durationInMinutes: number): Promise<number[]> {
  const startInMilliseconds = Date.now();
  const minutes: number[] = [];
  vi.mocked(fetchChangelogEntries).mockImplementation(() => {
    minutes.push((Date.now() - startInMilliseconds) / 60_000);
    return Promise.resolve([]);
  });

  const component = createComponent();
  component.load();
  await vi.advanceTimersByTimeAsync(durationInMinutes * 60_000);
  component.unload();
  return minutes;
}

function createComponent(): UpdateCheckerComponent {
  return new UpdateCheckerComponent({
    app,
    pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNotice }),
    pluginSettingsComponent: castTo<PluginSettingsComponent>(strictProxy({
      checkShouldWatchBetaStream,
      checkWasNotified,
      recordNotified,
      get settings() {
        return settings;
      }
    }))
  });
}

function createRefusal(retryAtInMilliseconds: null | number): FeedRequestError {
  return new FeedRequestError({
    message: 'GitHub releases (api.github.com) refused the request with HTTP 403.',
    retryAtInMilliseconds,
    status: 403
  });
}

function mockMirror(version: string): void {
  vi.mocked(fetchObsidianMetadata).mockResolvedValue({
    [version]: {
      channel: 'public',
      downloads: { exe: `https://github.com/obsidianmd/obsidian-releases/releases/download/v${version}/Obsidian-${version}.exe` }
    }
  });
}
