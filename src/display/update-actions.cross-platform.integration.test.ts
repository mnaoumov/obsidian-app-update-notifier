import {
  evalInObsidian,
  pollInObsidian
} from 'obsidian-integration-testing';
import {
  describe,
  expect,
  it
} from 'vitest';

/*
 * The routes a notice offers, driven end to end against a real Obsidian and the real public feeds: a
 * check runs, the details panel opens, and every row that reports an update carries the two ways to take
 * it — replace the installer, or let Obsidian replace the app bundle alone.
 *
 * Cross-platform because the routes DIFFER by platform and each half has to be driven where it renders.
 * Desktop offers a new installer, Obsidian's own app updater in `Settings → General`, or both, by stream.
 * Mobile offers one `Update Obsidian` link, because neither desktop route is true on a phone: there is no
 * installer on Android, and `Settings → General` with its update button is the desktop About tab. Both were
 * rendered on mobile until 2026-09-20, and this suite asserted them there. The Catalyst gate named the
 * same desktop tab and was fixed the same day; its mobile wording is covered by the unit tests, because
 * the beta stream is only watched on a phone when `betaStreamMode` is set to `always`.
 *
 * WHAT IS AND IS NOT ASSERTED, and why. Whether this machine's Obsidian actually has an update waiting
 * depends on how the harness provisioned it, so — as in the sibling suites — no particular version is
 * asserted. What IS asserted is the INVARIANT, in both directions from one run: a row that says an
 * update is available carries the routes, and a row that says it is up to date carries none. That holds
 * whichever side of the fence this machine falls on, and it is what would break if the routes were
 * rendered unconditionally or dropped entirely.
 *
 * The Electron span is deliberately NOT asserted. Its target version comes from the metadata feed's
 * `runtimeVersions`, which is absent for every current Obsidian, so there is nothing real to
 * observe yet — asserting its absence would only pin the data gap in place. Its branches are covered by
 * the fixture-driven unit tests in `update-details-modal.test.ts` and `electron-span.test.ts`.
 *
 * The feed waiting is done from Node rather than inside a closure, for the reason
 * `update-check.cross-platform.integration.test.ts` records at length: one closure is capped
 * at ~30s by the transport, which is less than a real check costs on an emulator.
 */

const PLUGIN_ID = 'app-update-notifier';
const MODAL_SELECTOR = '.app-update-notifier-details-modal';
const STATUS_BAR_SELECTOR = '.app-update-notifier-status-bar-item';

const FEED_TIMEOUT_IN_MILLISECONDS = 90_000;
const POLL_INTERVAL_IN_MILLISECONDS = 1000;

interface PanelProbe {
  readonly isModalOpen: boolean;
  readonly observations: null | UpdateActionsObservations;
}

interface StreamObservation {
  readonly actionLinkTexts: string[];
  readonly actionsText: string;
  readonly hasActions: boolean;
  readonly heading: string;
  readonly isUpdateAvailable: boolean;
}

interface UpdateActionsObservations {
  readonly downloadUrls: string[];
  readonly isDesktopApp: boolean;
  readonly streams: StreamObservation[];
}

describe('The routes offered for a real update', () => {
  it('offers both install routes on every row reporting an update, and none on a row that is up to date', async () => {
    await pollInObsidian({
      input: { statusBarSelector: STATUS_BAR_SELECTOR },
      intervalInMilliseconds: POLL_INTERVAL_IN_MILLISECONDS,
      poll({ statusBarSelector }): string {
        return document.querySelector(statusBarSelector)?.textContent ?? '';
      },
      timeoutInMilliseconds: FEED_TIMEOUT_IN_MILLISECONDS,
      timeoutMessage: 'a check never reached a real answer',
      until: (statusBarText: string): boolean => statusBarText !== '' && !statusBarText.includes('not checked')
    });

    const panel = await pollInObsidian({
      input: {
        modalSelector: MODAL_SELECTOR,
        pluginId: PLUGIN_ID
      },
      intervalInMilliseconds: POLL_INTERVAL_IN_MILLISECONDS,
      poll({
        modalSelector,
        obsidianModule
      }): PanelProbe {
        const modalEl = document.querySelector(modalSelector);
        if (!modalEl) {
          return {
            isModalOpen: false,
            observations: null
          };
        }

        const streamEls = [...modalEl.querySelectorAll(':scope .app-update-notifier-stream')];

        const streams = streamEls.map((streamEl): StreamObservation => {
          const actionsEl = streamEl.querySelector(':scope .app-update-notifier-actions');
          return {
            actionLinkTexts: [...(actionsEl?.querySelectorAll(':scope a') ?? [])].map((linkEl) => linkEl.textContent),
            actionsText: actionsEl?.textContent ?? '',
            hasActions: actionsEl !== null,
            heading: streamEl.querySelector(':scope h3')?.textContent ?? '',
            isUpdateAvailable: streamEl.textContent.includes('An update is available.')
          };
        });

        const downloadUrls = [...modalEl.querySelectorAll(':scope a')]
          .map((linkEl) => linkEl.getAttribute('href') ?? '')
          .filter((href) => href.startsWith('https://obsidian.md/download'));

        return {
          isModalOpen: true,
          observations: {
            downloadUrls,
            isDesktopApp: obsidianModule.Platform.isDesktopApp,
            streams
          }
        };
      },
      start({
        app,
        pluginId
      }): void {
        app.commands.executeCommandById(`${pluginId}:check-for-updates`);
      },
      timeoutInMilliseconds: FEED_TIMEOUT_IN_MILLISECONDS,
      timeoutMessage: 'the details panel never opened',
      until: (probe: PanelProbe): boolean => probe.isModalOpen
    });

    await evalInObsidian({
      callback(): void {
        for (const closeEl of document.querySelectorAll('.modal-close-button')) {
          (closeEl as HTMLElement).click();
        }
      },
      input: {}
    });

    const observations = panel.observations;
    expect(observations).not.toBeNull();

    // A real check reached a real answer and the panel listed at least the app stream.
    expect(observations?.streams.length).toBeGreaterThan(0);

    for (const stream of observations?.streams ?? []) {
      // The invariant, in both directions: routes exactly where there is something to act on.
      expect(stream.hasActions).toBe(stream.isUpdateAvailable);

      if (!stream.isUpdateAvailable) {
        continue;
      }

      /*
       * NO row on mobile may name the desktop About tab. Asserted before the Insider-build branch
       * below so it covers the Catalyst gate too, which carried its own `Settings → General` until
       * 2026-09-20 — the same defect on the same platform as the install routes, one function along.
       * It renders there only when `betaStreamMode` is `always`, which the harness does not set, so
       * this is a guard against a future default rather than a test of today's mobile panel.
       */
      if (!observations?.isDesktopApp) {
        expect(stream.actionsText).not.toContain('Settings → General');
      }

      /*
       * The insider toggle is off in the harness — it owns a throwaway Obsidian with no Catalyst
       * license — so the Beta row must reach the license gate and NEVER the install route. Obsidian
       * forces the toggle off when there is no license (`app.js:202195-202197`), which is the one
       * direction of that read this plugin is allowed to trust.
       */
      if (stream.heading === 'Insider build') {
        expect(stream.actionsText).toContain('needs a Catalyst license');
        expect(stream.actionLinkTexts).toEqual(['Read about Catalyst and early access']);
        continue;
      }

      if (!observations?.isDesktopApp) {
        /*
         * ONE route on mobile, and neither desktop sentence. Asserting the absences is the point: the
         * defect this replaced was not a missing link but two present ones, offering a reader an
         * installer Android does not have and a settings path it does not have either.
         */
        expect(stream.actionLinkTexts).toStrictEqual(['Update Obsidian']);
        expect(stream.actionsText).not.toContain('installer');
        expect(stream.actionsText).not.toContain('Settings → General');
        continue;
      }

      // The installer stream is taken by a new installer only; Obsidian's app updater does not
      // replace an installer, so naming it there would send the reader nowhere.
      if (stream.heading === 'Installer') {
        expect(stream.actionLinkTexts).toStrictEqual(['Update with new installer (recommended)']);
        continue;
      }

      /*
       * The app stream always names Obsidian's own updater, by the button `Settings → General` shows
       * in the updater's current state, behind a link that opens the tab — unless the updater has said
       * this installer is too old to take the update. The new installer is offered beside it only when
       * one newer than the running installer is published, which this live test cannot fix in place.
       */
      if (stream.actionsText.includes('without a new installer')) {
        expect(stream.actionLinkTexts).toStrictEqual(['Update with new installer (recommended)']);
        continue;
      }

      expect(stream.actionLinkTexts).toContain('Settings → General');
      expect(stream.actionsText).toMatch(/press (?:Check for updates|Relaunch) in Settings → General\./u);
    }

    /*
     * Every download link the panel offers is the platform-aware one Obsidian's own "installer version
     * too low" recommendation builds (`app.js:61875-61886`) — never the bare download page, which would
     * make the reader pick their own OS.
     */
    for (const downloadUrl of observations?.downloadUrls ?? []) {
      expect(downloadUrl).toMatch(observations?.isDesktopApp ? /[?&]os=(?:win|mac|linux)&arch=/ : /[?&]os=(?:android|ios)/);
    }
  });
});
