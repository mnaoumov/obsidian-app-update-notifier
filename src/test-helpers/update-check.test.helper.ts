/**
 * @file
 *
 * What the integration suites share to wait for a real check: one wait whose failure says why no check
 * succeeded, in the plugin's own words, and the time limits that let that message be reached.
 *
 * The waiting happens in Node, because one closure inside Obsidian is capped at ~30s by the transport.
 */

/* v8 ignore start -- Drives a live Obsidian, so only the integration suites can run it. */

import { pollInObsidian } from 'obsidian-integration-testing';

/**
 * What the status bar item says about the last check.
 */
export interface CheckProbe {
  /**
   * The item's text, or an empty string when there is no item.
   */
  readonly text: string;

  /**
   * The item's tooltip, which carries the reason while no check has succeeded.
   */
  readonly tooltip: string;
}

/**
 * How long one wait on the feeds may take. Long enough for a cold emulator, whose network comes up
 * after about 80 seconds, and for one more automatic try after a refusal.
 */
export const FEED_TIMEOUT_IN_MILLISECONDS = 90_000;

/**
 * The delay between two looks at the page.
 */
export const POLL_INTERVAL_IN_MILLISECONDS = 1000;

/**
 * The limit for a whole test that waits on the feeds twice: for the first check, then for the panel.
 *
 * ⚠️ It must stay longer than both waits together. The projects' own limit is shorter than ONE of them,
 * and a test it ends says only `Test timed out`, which hides which feed failed and how.
 */
export const FEED_TEST_TIMEOUT_IN_MILLISECONDS = 210_000;

const CLOSE_TIMEOUT_IN_MILLISECONDS = 10_000;
const DETAILS_MODAL_SELECTOR = '.app-update-notifier-details-modal';
const STATUS_BAR_SELECTOR = '.app-update-notifier-status-bar-item';

/**
 * Closes the details panel, and waits until it is gone.
 *
 * A panel left open is the first one the next test finds, so that test would read an old answer.
 *
 * @returns A {@link Promise} that resolves once no details panel is open.
 */
export async function closeUpdateDetails(): Promise<void> {
  await pollInObsidian({
    input: { detailsModalSelector: DETAILS_MODAL_SELECTOR },
    poll({ detailsModalSelector }): number {
      return document.querySelectorAll(detailsModalSelector).length;
    },
    start({ detailsModalSelector }): void {
      for (const modalEl of document.querySelectorAll(detailsModalSelector)) {
        // Obsidian 1.13 renamed the class of the close button from the first to the second.
        modalEl.querySelector<HTMLElement>('.modal-close-button, .modal-header-button')?.click();
      }
    },
    timeoutInMilliseconds: CLOSE_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the details panel never closed',
    until: (openModalCount: number): boolean => openModalCount === 0
  });
}

/**
 * Waits until a check has reached a real answer.
 *
 * @returns A {@link Promise} resolving to what the status bar item says.
 * @throws An error carrying the item's tooltip, which names the feed that failed and its HTTP status.
 */
export async function waitForUpdateCheck(): Promise<CheckProbe> {
  let lastProbe: CheckProbe | null = null;

  try {
    return await pollInObsidian({
      input: { statusBarSelector: STATUS_BAR_SELECTOR },
      intervalInMilliseconds: POLL_INTERVAL_IN_MILLISECONDS,
      poll({ statusBarSelector }): CheckProbe {
        const statusBarItemEl = document.querySelector(statusBarSelector);
        return {
          text: statusBarItemEl?.textContent ?? '',
          tooltip: statusBarItemEl?.getAttribute('aria-label') ?? ''
        };
      },
      timeoutInMilliseconds: FEED_TIMEOUT_IN_MILLISECONDS,
      until(probe: CheckProbe): boolean {
        lastProbe = probe;
        return probe.text !== '' && !probe.text.includes('not checked');
      }
    });
  } catch (error) {
    throw new Error(`No update check reached a real answer. The status bar item last read: ${JSON.stringify(lastProbe)}`, { cause: error });
  }
}

/* v8 ignore stop */
