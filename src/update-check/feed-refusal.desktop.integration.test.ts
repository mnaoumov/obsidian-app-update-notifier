import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { noop } from '@mnaoumov/typescript-lib/function';
import { once } from 'node:events';
import { createServer } from 'node:http';
import {
  evalInObsidian,
  pollInObsidian
} from 'obsidian-integration-testing';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import {
  closeUpdateDetails,
  FEED_TEST_TIMEOUT_IN_MILLISECONDS,
  FEED_TIMEOUT_IN_MILLISECONDS,
  POLL_INTERVAL_IN_MILLISECONDS,
  waitForUpdateCheck
} from '../test-helpers/update-check.test.helper.ts';

/*
 * A host over its request limit, end to end. `api.github.com` answers 60 requests an hour per address
 * without a login, so a shared office, VPN or CI address meets this for real. Here a local server gives
 * GitHub's answer, a 403 with the limit headers, to the requests for the hosts under test. The other
 * feeds are the real ones.
 *
 * The requests are redirected where Obsidian hands them to its main process, `ipcRenderer.send`. The
 * `requestUrl` export itself cannot be replaced: it is a non-configurable getter, and setting it fails
 * without an error. That hand-over exists on desktop only, and so does this suite.
 */

const PLUGIN_ID = 'app-update-notifier';
const MODAL_SELECTOR = '.app-update-notifier-details-modal';
const GITHUB_API_URL = 'https://api.github.com/';
const MIRROR_URL = 'https://raw.githubusercontent.com/mnaoumov/';
const GITHUB_REFUSAL = 'GitHub releases (api.github.com) refused the request with HTTP 403. Its request limit resets at ';
const LIMIT_RESET_DELAY_IN_SECONDS = 1800;
const MILLISECONDS_PER_SECOND = 1000;

interface IpcRendererLike {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The suite replaces this method.
  send: (channel: string, ...$arguments: unknown[]) => void;
}

interface PanelProbe {
  readonly appLatestVersion: string;
  readonly failureText: string;
  readonly isModalOpen: boolean;
}

let server: Server;
let refusedRequestCount: number;

beforeAll(async () => {
  server = createServer((_request, response) => {
    refusedRequestCount++;
    response.writeHead(403, {
      'x-ratelimit-remaining': '0',
      'x-ratelimit-reset': String(Math.floor(Date.now() / MILLISECONDS_PER_SECOND) + LIMIT_RESET_DELAY_IN_SECONDS)
    });
    response.end('{"message":"API rate limit exceeded"}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
});

afterAll(() => {
  server.close(noop);
});

afterEach(async () => {
  await evalInObsidian({
    callback(): void {
      // The replacement is an own property over the prototype's method, so deleting it restores that.
      Reflect.deleteProperty((Reflect.get(window, 'electron') as Record<'ipcRenderer', object>).ipcRenderer, 'send');
    },
    input: {}
  });
  await closeUpdateDetails();
});

describe('A check whose request GitHub refuses', () => {
  it('still reaches a real answer, or names the refusal when the mirror is behind', async () => {
    const panel = await runCheckWithRefusedUrlPrefixes([GITHUB_API_URL]);

    expect(refusedRequestCount).toBe(1);

    // The mirror can be a day behind a fresh release, and then the check must fail rather than guess.
    if (panel.failureText === '') {
      expect(panel.appLatestVersion).toMatch(/^\d+\.\d+\.\d+$/);
    } else {
      expect(panel.failureText).toContain(GITHUB_REFUSAL);
    }
  }, FEED_TEST_TIMEOUT_IN_MILLISECONDS);

  it('says which feed refused and how when nothing can stand in for it', async () => {
    const panel = await runCheckWithRefusedUrlPrefixes([GITHUB_API_URL, MIRROR_URL]);

    expect(refusedRequestCount).toBe(2);
    expect(panel.failureText).toContain(GITHUB_REFUSAL);

    // The last answer is kept, not replaced.
    expect(panel.appLatestVersion).toMatch(/^\d+\.\d+\.\d+$/);
  }, FEED_TEST_TIMEOUT_IN_MILLISECONDS);
});

async function runCheckWithRefusedUrlPrefixes(refusedUrlPrefixes: string[]): Promise<PanelProbe> {
  await waitForUpdateCheck();
  refusedRequestCount = 0;

  return await pollInObsidian({
    input: {
      modalSelector: MODAL_SELECTOR,
      pluginId: PLUGIN_ID,
      refusalUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`,
      refusedUrlPrefixes
    },
    intervalInMilliseconds: POLL_INTERVAL_IN_MILLISECONDS,
    poll({ modalSelector }): PanelProbe {
      const modalEl = document.querySelector(modalSelector);
      const appStreamEl = [...(modalEl?.querySelectorAll('.app-update-notifier-stream') ?? [])].find((el) => el.querySelector('h3')?.textContent === 'App');
      return {
        appLatestVersion: /Latest:\s*(?<version>[\d.]+)/.exec(appStreamEl?.textContent ?? '')?.groups?.['version'] ?? '',
        failureText: modalEl?.querySelector('.app-update-notifier-failure')?.textContent ?? '',
        isModalOpen: modalEl !== null
      };
    },
    start({
      app,
      pluginId,
      refusalUrl,
      refusedUrlPrefixes: urlPrefixes
    }): void {
      const { ipcRenderer } = Reflect.get(window, 'electron') as Record<'ipcRenderer', IpcRendererLike>;
      const originalSend = ipcRenderer.send.bind(ipcRenderer);
      ipcRenderer.send = (channel: string, ...$arguments: unknown[]): void => {
        const [replyChannel, request] = $arguments as [unknown, Record<'url', string>];
        if (channel === 'request-url' && urlPrefixes.some((urlPrefix) => request.url.startsWith(urlPrefix))) {
          originalSend(channel, replyChannel, {
            ...request,
            url: refusalUrl
          });
          return;
        }

        originalSend(channel, ...$arguments);
      };
      app.commands.executeCommandById(`${pluginId}:check-for-updates`);
    },
    timeoutInMilliseconds: FEED_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the details panel never opened',
    until: (probe: PanelProbe): boolean => probe.isModalOpen
  });
}
