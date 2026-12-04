import type { App } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { ElectronStatus } from '../update-check/release-streams.ts';
import type { AppendUpdateActionsOptions } from './update-actions.ts';

import {
  getUpdaterState,
  openGeneralSettings,
  UpdaterState
} from '../sources/platform-ex.ts';
import {
  MIN_RECOMMENDED_ELECTRON_VERSION,
  ReleaseStreamId
} from '../update-check/release-streams.ts';
import {
  appendUpdateActions,
  EARLY_ACCESS_URL
} from './update-actions.ts';

const DOWNLOAD_URL = 'https://obsidian.md/download?os=win&arch=x64';
const INSTALLER_LINK_TEXT = 'Update with new installer (recommended)';

vi.mock('../sources/platform-ex.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sources/platform-ex.ts')>()),
  getDownloadUrl: vi.fn(() => DOWNLOAD_URL),
  getUpdaterState: vi.fn(),
  openGeneralSettings: vi.fn()
}));

const mockedGetUpdaterState = vi.mocked(getUpdaterState);
const mockedOpenGeneralSettings = vi.mocked(openGeneralSettings);

const app = castTo<App>({});

const ELECTRON: ElectronStatus = {
  currentVersion: '34.5.8',
  isOutdated: false,
  minRecommendedVersion: MIN_RECOMMENDED_ELECTRON_VERSION,
  targetVersion: null
};

let containerEl: HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  mockedGetUpdaterState.mockReturnValue(UpdaterState.Idle);
  containerEl = createDiv();
});

describe('the installer stream', () => {
  it('should offer the new installer and nothing else, because the app updater does not replace an installer', () => {
    render({ streamId: ReleaseStreamId.Installer });

    expect(linkTexts()).toStrictEqual([INSTALLER_LINK_TEXT]);
    expect(containerEl.querySelector('a')?.getAttribute('href')).toBe(DOWNLOAD_URL);
    expect(containerEl.textContent).not.toContain('Check for updates');
  });
});

describe('the app stream', () => {
  it('should offer both routes when a newer installer is published', () => {
    render({ isInstallerUpdateAvailable: true, streamId: ReleaseStreamId.App });

    expect(linkTexts()).toStrictEqual([INSTALLER_LINK_TEXT, 'Settings → General']);
    expect(containerEl.textContent).toContain('Update app only, without installer: press Check for updates in Settings → General.');
  });

  it('should offer only the in-app route when the installer is up to date, because the download page would reinstall the same installer', () => {
    render({ isInstallerUpdateAvailable: false, streamId: ReleaseStreamId.App });

    expect(linkTexts()).toStrictEqual(['Settings → General']);
    expect(containerEl.textContent).toContain('Update in the app: press Check for updates in Settings → General.');
    expect(containerEl.textContent).not.toContain('installer');
  });

  it('should offer only the installer when the updater says this installer is too old to take the update', () => {
    mockedGetUpdaterState.mockReturnValue(UpdaterState.ManualRequired);
    render({ isInstallerUpdateAvailable: false, streamId: ReleaseStreamId.App });

    expect(linkTexts()).toStrictEqual([INSTALLER_LINK_TEXT]);
    expect(containerEl.textContent).toContain('Obsidian cannot update the app without a new installer.');
  });

  it('should name the Relaunch button and the version once the update is downloaded', () => {
    mockedGetUpdaterState.mockReturnValue(UpdaterState.Downloaded);
    render({ streamId: ReleaseStreamId.App, version: '1.15.2' });

    expect(containerEl.textContent).toContain('1.15.2 is downloaded. To install it, press Relaunch in Settings → General.');
    expect(containerEl.textContent).not.toContain('Check for updates');
  });

  it('should not name the version when the updater follows the insider channel, whose download may be another version', () => {
    mockedGetUpdaterState.mockReturnValue(UpdaterState.Downloaded);
    render({ isInsiderBuild: true, streamId: ReleaseStreamId.App, version: '1.15.2' });

    expect(containerEl.textContent).toContain('An update is downloaded. To install it, press Relaunch in Settings → General.');
    expect(containerEl.textContent).not.toContain('1.15.2');
  });
});

describe('the beta stream with the insider switch on', () => {
  it.each([true, false])('should never offer an installer, which a Catalyst build does not have (installer behind: %s)', (isInstallerUpdateAvailable) => {
    render({ isInsiderBuild: true, isInstallerUpdateAvailable, streamId: ReleaseStreamId.Beta, version: '1.16.0' });

    expect(linkTexts()).toStrictEqual(['Settings → General']);
    expect(containerEl.textContent).not.toContain('installer');
    expect(containerEl.textContent).toContain('Update in the app: press Check for updates in Settings → General.');
  });

  it('should say relaunch to install the version once it is downloaded', () => {
    mockedGetUpdaterState.mockReturnValue(UpdaterState.Downloaded);
    render({ isInsiderBuild: true, streamId: ReleaseStreamId.Beta, version: '1.16.0' });

    expect(containerEl.textContent).toContain('1.16.0 is downloaded. To install it, press Relaunch in Settings → General.');
  });

  it('should not offer an installer even when the updater asks for one, because there is none for this build', () => {
    mockedGetUpdaterState.mockReturnValue(UpdaterState.ManualRequired);
    render({ isInsiderBuild: true, streamId: ReleaseStreamId.Beta, version: '1.16.0' });

    expect(linkTexts()).toStrictEqual(['Settings → General']);
  });
});

describe('the Settings → General link', () => {
  it('should open the tab and tell the caller, without following an href', () => {
    const onGeneralSettingsOpened = vi.fn();
    render({ onGeneralSettingsOpened, streamId: ReleaseStreamId.App });

    const linkEl = settingsLink();
    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    linkEl.dispatchEvent(clickEvent);

    expect(clickEvent.defaultPrevented).toBe(true);
    expect(mockedOpenGeneralSettings).toHaveBeenCalledWith(app);
    expect(onGeneralSettingsOpened).toHaveBeenCalledOnce();
  });

  it('should work with no callback, as in a notice', () => {
    render({ streamId: ReleaseStreamId.App });

    settingsLink().click();

    expect(mockedOpenGeneralSettings).toHaveBeenCalledWith(app);
  });

  it('should name the tab by its DISPLAY name, not its internal id', () => {
    render({ streamId: ReleaseStreamId.App });

    expect(settingsLink().textContent).toBe('Settings → General');
    expect(containerEl.textContent).not.toContain('about');
  });

  it('should render into a DocumentFragment as readily as an element, because a Notice is built from one', () => {
    const fragment = createFragment();
    appendUpdateActions(fragment, options({ isInstallerUpdateAvailable: true, streamId: ReleaseStreamId.App }));

    expect(fragment.querySelector('a')?.textContent).toBe(INSTALLER_LINK_TEXT);
  });
});

describe('the install routes on mobile', () => {
  it('should offer ONE route, because neither desktop sentence is true on a phone', () => {
    renderMobile(ReleaseStreamId.App);

    const links = [...containerEl.querySelectorAll('a')];
    expect(links.map((link) => link.textContent)).toStrictEqual(['Update Obsidian']);
    expect(links[0]?.getAttribute('href')).toBe(DOWNLOAD_URL);
    expect(containerEl.textContent).not.toContain('installer');
    expect(containerEl.textContent).not.toContain('Settings → General');
    expect(mockedGetUpdaterState).not.toHaveBeenCalled();
  });
});

describe('the Catalyst gate', () => {
  it.each([
    ['the insider toggle is off', false],
    ['the insider toggle cannot be read', null]
  ])('should ask for a license when %s', (_description, isInsiderBuild) => {
    render({ isInsiderBuild, streamId: ReleaseStreamId.Beta });

    expect(containerEl.textContent).toContain('needs a Catalyst license');
    expect(containerEl.querySelector(`a[href="${CSS.escape(EARLY_ACCESS_URL)}"]`)).not.toBeNull();
  });

  it('should never claim the reader has no license, which the plugin cannot know', () => {
    render({ isInsiderBuild: false, streamId: ReleaseStreamId.Beta });

    const text = containerEl.textContent;
    expect(text).not.toContain('you do not have');
    expect(text).not.toContain('You do not have');
    expect(text).toContain('with insider builds switched on in Settings → General.');
  });

  it('should make Settings → General a link that opens the tab', () => {
    render({ isInsiderBuild: false, streamId: ReleaseStreamId.Beta });

    settingsLink().click();

    expect(mockedOpenGeneralSettings).toHaveBeenCalledWith(app);
  });

  it('should not gate the other streams, which need no license at all', () => {
    render({ isInsiderBuild: false, streamId: ReleaseStreamId.App });
    expect(containerEl.textContent).not.toContain('needs a Catalyst license');
  });
});

describe('the Catalyst gate on mobile', () => {
  it('should name the channel a phone can actually reach, not the desktop About tab', () => {
    renderMobile(ReleaseStreamId.Beta);

    expect(containerEl.textContent).toContain('needs a Catalyst license');
    expect(containerEl.textContent).toContain('insider Discord channels rather than the app store');
    expect(containerEl.textContent).not.toContain('Settings → General');
  });

  it('should still link the page the steps are written on, which is the instructions and not the download', () => {
    renderMobile(ReleaseStreamId.Beta);

    const links = [...containerEl.querySelectorAll('a')];
    expect(links.map((link) => link.textContent)).toStrictEqual(['Read about Catalyst and early access']);
    expect(links[0]?.getAttribute('href')).toBe(EARLY_ACCESS_URL);
  });
});

describe('the Electron sentence', () => {
  it('should name both versions when both are known', () => {
    render({
      electron: {
        ...ELECTRON,
        targetVersion: '39.8.3'
      },
      streamId: ReleaseStreamId.Installer
    });

    expect(containerEl.textContent).toContain('Your Electron version 34.5.8, latest installer has Electron version 39.8.3');
  });

  it.each([
    ['the newest installer\'s Electron is not recorded', { targetVersion: null }],
    ['this is mobile, where there is no Electron', { currentVersion: null, targetVersion: '39.8.3' }],
    ['the newest installer would not move it', { targetVersion: '34.5.8' }]
  ])('should stay silent when %s', (_description, overrides) => {
    render({
      electron: {
        ...ELECTRON,
        ...overrides
      },
      streamId: ReleaseStreamId.Installer
    });

    expect(containerEl.textContent).not.toContain('latest installer has Electron version');
  });
});

function linkTexts(): (null | string)[] {
  return [...containerEl.querySelectorAll('a')].map((link) => link.textContent);
}

function options(overrides: Partial<AppendUpdateActionsOptions> & Pick<AppendUpdateActionsOptions, 'streamId'>): AppendUpdateActionsOptions {
  return {
    app,
    electron: ELECTRON,
    isDesktopApp: true,
    isInsiderBuild: false,
    isInstallerUpdateAvailable: false,
    version: '1.15.1',
    ...overrides
  };
}

function render(overrides: Partial<AppendUpdateActionsOptions> & Pick<AppendUpdateActionsOptions, 'streamId'>): void {
  appendUpdateActions(containerEl, options(overrides));
}

/**
 * Renders as mobile does: no desktop app, and therefore no readable insider toggle.
 *
 * @param streamId - Which stream's routes to render.
 */
function renderMobile(streamId: ReleaseStreamId): void {
  render({
    electron: {
      ...ELECTRON,
      currentVersion: null
    },
    isDesktopApp: false,
    isInsiderBuild: null,
    streamId
  });
}

function settingsLink(): HTMLAnchorElement {
  const linkEl = containerEl.querySelector<HTMLAnchorElement>('a.app-update-notifier-settings-link');
  if (!linkEl) {
    throw new Error('The Settings → General link was not rendered.');
  }
  return linkEl;
}
