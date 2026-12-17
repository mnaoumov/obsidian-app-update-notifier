/**
 * @file
 *
 * Records the README's hero film: the status bar item saying an update is out, a click on it opening the
 * details panel with every watched stream, its changelog link and the route to take the update, and the
 * panel closing again.
 *
 * It writes PNG frames and a manifest into `demo-films/update-details/` through `startFilm()`, and
 * `npm run capture:films` then encodes them into `images/films/` with `encode-demo-films`. The frames are
 * ignored by git; the GIF, the MP4 and the poster are committed.
 *
 * **The content is pinned, not observed**, exactly as for the store screenshots: the
 * `capture-films:desktop` project in `scripts/vitest-config.ts` boots `public-latest` on the `1.13.4`
 * installer, so the app is current and the installer is behind on any day, and the test asserts that
 * frame rather than filming whatever this week's feeds happen to say.
 *
 * **The film ends on the frame it began with**, so the GIF does not jump when it repeats: the panel is
 * closed, the notices are cleared and the pointer is parked where the first frame had it, because the
 * status bar item's tooltip or hover highlight alone would fail `encode-demo-films --loop=fail`.
 *
 * **The click is a trusted `clickElement`** on the plugin's own status bar item, so the film shows the
 * plugin's own click handling rather than a command call.
 *
 * Excluded from `npm run test:integration` by its file name, and routed by file to the
 * `capture-films:desktop` project in `scripts/vitest-config.ts`.
 */

import { startFilm } from '@mnaoumov/obsidian-dev-toolkit/demo-films/film-recorder';
import { join } from 'node:path';
import process from 'node:process';
import {
  applyObsidianTheme,
  captureObsidianScreenshot,
  evalInObsidian,
  pollInObsidian,
  readPngDimensions
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

interface PanelProbe {
  readonly actionLinkTexts: string[];
  readonly headings: string[];
}

/**
 * The README film shape: 1200x720 CSS pixels, shown at width 600.
 */
const WIDTH_IN_PIXELS = 1200;
const HEIGHT_IN_PIXELS = 720;

const FILMS_DIRECTORY = join(process.cwd(), 'demo-films');
const FILM_NAME = 'update-details';

const NOTE_PATH = 'Welcome.md';
const NOTE_CONTENT = '# Welcome\n\nAutomatic updates are off on this machine, and the plugin still knows what is out.\n';

const STATUS_BAR_SELECTOR = '.app-update-notifier-status-bar-item';
const MODAL_SELECTOR = '.app-update-notifier-details-modal';
const STREAM_SELECTOR = '.app-update-notifier-stream';
const NEW_INSTALLER_LINK_TEXT = 'Update with new installer (recommended)';

/**
 * A render settle: a poll can say the state behind a frame has arrived, never that its pixels have.
 */
const SETTLE_DELAY_IN_MILLISECONDS = 1200;

/*
 * The feed waiting is done from Node rather than inside a closure: one closure is capped at ~30s by the
 * transport, and a check on a cold instance can outlast that.
 */
const WAIT_TIMEOUT_IN_MILLISECONDS = 60_000;

/**
 * Where the pointer rests between frames: the empty page below the note's text, which nothing highlights.
 */
const PARKED_POINTER_X = 600;
const PARKED_POINTER_Y = 450;

/**
 * The height of the caption bar `encode-demo-films` draws over the bottom of a desktop frame, in CSS pixels.
 */
const CAPTION_BAR_HEIGHT_IN_PIXELS = 48;

beforeAll(async () => {
  const vault = getTemporaryVault();

  vault.populate({ [NOTE_PATH]: NOTE_CONTENT });
  await vault.syncToDevice();

  await applyObsidianTheme({ theme: 'dark', vaultPath: vaultPath() });

  await pollInObsidian({
    input: { captionBarHeightInPixels: CAPTION_BAR_HEIGHT_IN_PIXELS, notePath: NOTE_PATH },
    poll({ app, notePath }): boolean {
      return app.vault.getFileByPath(notePath) !== null;
    },
    async start({ app, captionBarHeightInPixels, lib: { useVaultConfig } }): Promise<void> {
      /*
       * The encoder draws each caption in a bar over the bottom of the frame, which is exactly where the
       * status bar item, the film's subject, sits. The status bar is raised by the bar's height so the caption
       * covers the empty page below it instead of the status bar itself.
       */
      const styleEl = document.head.createEl('style');
      styleEl.textContent = `.status-bar { bottom: ${String(captionBarHeightInPixels)}px !important; }`;
      await useVaultConfig({ values: { showInlineTitle: false } });
      app.updateInlineTitleDisplay();
      app.workspace.leftSplit.collapse();
      app.workspace.rightSplit.collapse();
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the staged vault never became readable',
    until: (isPresent: boolean): boolean => isPresent,
    vaultPath: vaultPath()
  });
});

describe('desktop demo film', () => {
  it('update-details - the status bar says what is behind, and a click opens every stream', async () => {
    expect(await resetToNote()).toMatch(/^Obsidian: \d+ updates?$/);

    const film = await startFilm({ filmsFolder: FILMS_DIRECTORY, name: FILM_NAME, theme: 'dark' });

    await film.shot(await shoot(), { caption: 'The status bar says what is behind', hold: 2 });

    const panel = await clickStatusBarItem();
    expect(panel.headings).toContain('App');
    expect(panel.headings).toContain('Installer');
    expect(panel.actionLinkTexts).toContain(NEW_INSTALLER_LINK_TEXT);
    await film.shot(await shoot(), { caption: 'A click lists every stream, with its changelog and the way to update', hold: 3 });

    expect(await resetToNote()).toMatch(/^Obsidian: \d+ updates?$/);
    await film.shot(await shoot(), { caption: 'The status bar says what is behind', hold: 0.5 });

    const manifest = await film.finish();
    expect(manifest.frames).toHaveLength(3);
  });
});

/**
 * Clicks the plugin's status bar item with a trusted click, parks the pointer, and waits for the details
 * panel to render its streams.
 *
 * @returns What the panel rendered.
 */
async function clickStatusBarItem(): Promise<PanelProbe> {
  await evalInObsidian({
    async callback({ lib: { clickElement, moveMouse }, pointerX, pointerY, statusBarSelector }): Promise<void> {
      const statusBarItemEl = document.querySelector<HTMLElement>(statusBarSelector);
      if (!statusBarItemEl) {
        throw new Error('The status bar item is not drawn.');
      }

      await clickElement({ element: statusBarItemEl });
      // The status bar item's tooltip would otherwise stand over the panel.
      await moveMouse({ x: pointerX, y: pointerY });
    },
    input: { pointerX: PARKED_POINTER_X, pointerY: PARKED_POINTER_Y, statusBarSelector: STATUS_BAR_SELECTOR },
    vaultPath: vaultPath()
  });

  const panel = await pollInObsidian({
    input: { modalSelector: MODAL_SELECTOR, streamSelector: STREAM_SELECTOR },
    poll({ modalSelector, streamSelector }): PanelProbe {
      const streamEls = [...(document.querySelector(modalSelector)?.querySelectorAll(streamSelector) ?? [])];
      return {
        actionLinkTexts: streamEls.flatMap((streamEl) => [...streamEl.querySelectorAll('a')].map((el) => el.textContent)),
        headings: streamEls.map((streamEl) => streamEl.querySelector('h3')?.textContent ?? '')
      };
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the click never opened the details panel',
    until: (probe: PanelProbe): boolean => probe.headings.length > 0,
    vaultPath: vaultPath()
  });
  await settle();
  return panel;
}

/**
 * Clears the floating notices before a frame is taken: the plugin announces the pinned installer on the
 * first check, and that notice would cover the subject of every frame.
 */
async function dismissNotices(): Promise<void> {
  await evalInObsidian({
    callback(): void {
      for (const noticeEl of document.querySelectorAll('.notice')) {
        noticeEl.detach();
      }
    },
    vaultPath: vaultPath()
  });
}

/**
 * Closes any open modal, opens the note in a fresh tab, closes every other tab, parks the pointer, and
 * waits until a check has reached a real answer, so the first and the last frame show the same state.
 *
 * @returns The status bar text.
 */
async function resetToNote(): Promise<string> {
  await evalInObsidian({
    async callback({ app, lib: { moveMouse }, modalSelector, notePath, pointerX, pointerY }): Promise<void> {
      for (const modalBgEl of document.querySelectorAll<HTMLElement>(`${modalSelector} .modal-bg`)) {
        // A click on the dimmed background is how a reader closes the panel.
        modalBgEl.click();
      }

      await moveMouse({ x: pointerX, y: pointerY });

      const note = app.vault.getFileByPath(notePath);
      if (!note) {
        throw new Error('The staged note is missing.');
      }

      const previousLeaves = app.workspace.getLeavesOfType('markdown');
      const leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(note, { active: true, state: { mode: 'preview' } });
      for (const previousLeaf of previousLeaves) {
        if (previousLeaf !== leaf) {
          previousLeaf.detach();
        }
      }
      app.workspace.setActiveLeaf(leaf, { focus: true });
    },
    input: {
      modalSelector: MODAL_SELECTOR,
      notePath: NOTE_PATH,
      pointerX: PARKED_POINTER_X,
      pointerY: PARKED_POINTER_Y
    },
    vaultPath: vaultPath()
  });

  const statusBarText = await pollInObsidian({
    input: { modalSelector: MODAL_SELECTOR, statusBarSelector: STATUS_BAR_SELECTOR },
    poll({ modalSelector, statusBarSelector }): string {
      return document.querySelector(modalSelector) ? '' : document.querySelector(statusBarSelector)?.textContent ?? '';
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'a check never reached a real answer with the panel closed',
    until: (text: string): boolean => text !== '' && !text.includes('not checked'),
    vaultPath: vaultPath()
  });
  await settle();
  return statusBarText;
}

async function settle(): Promise<void> {
  await evalInObsidian({
    async callback({ settleDelayInMilliseconds }): Promise<void> {
      await sleep(settleDelayInMilliseconds);
    },
    input: { settleDelayInMilliseconds: SETTLE_DELAY_IN_MILLISECONDS },
    vaultPath: vaultPath()
  });
}

async function shoot(): Promise<Uint8Array> {
  await dismissNotices();

  const bytes = await captureObsidianScreenshot({
    heightInPixels: HEIGHT_IN_PIXELS,
    vaultPath: vaultPath(),
    widthInPixels: WIDTH_IN_PIXELS
  });

  expect(readPngDimensions(bytes)).toStrictEqual({
    heightInPixels: HEIGHT_IN_PIXELS,
    widthInPixels: WIDTH_IN_PIXELS
  });

  return bytes;
}

function vaultPath(): string {
  return getTemporaryVault().path;
}
