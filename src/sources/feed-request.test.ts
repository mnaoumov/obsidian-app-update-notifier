import type { RequestUrlResponse } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { requestUrl } from 'obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import {
  FeedRequestError,
  requestFeedJson
} from './feed-request.ts';

vi.mock('obsidian', async (importOriginal) => ({
  ...(await importOriginal<typeof import('obsidian')>()),
  requestUrl: vi.fn()
}));

const mockedRequestUrl = vi.mocked(requestUrl);
const NOW = Date.parse('2026-12-29T08:35:00Z');
const RESET_IN_SECONDS = Date.parse('2026-12-29T09:10:00Z') / 1000;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('requestFeedJson', () => {
  it('should resolve to the parsed JSON', async () => {
    mockResponse({ json: { latestVersion: '1.16.2' }, status: 200 });

    expect(await requestFeedJson('Some feed', 'https://example.com/feed.json')).toEqual({ latestVersion: '1.16.2' });
  });

  it('should name the feed, the host, the status and the reset time when a request limit is used up', async () => {
    mockResponse({
      headers: {
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(RESET_IN_SECONDS)
      },
      status: 403
    });

    const error = await requestAndFail();

    expect(error.status).toBe(403);
    expect(error.retryAtInMilliseconds).toBe(RESET_IN_SECONDS * 1000);
    expect(error.message).toBe(
      `Some feed (example.com) refused the request with HTTP 403. Its request limit resets at ${new Date(RESET_IN_SECONDS * 1000).toLocaleTimeString()}.`
    );
  });

  it('should follow the standard retry-after header first', async () => {
    mockResponse({
      headers: {
        'retry-after': '90',
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(RESET_IN_SECONDS)
      },
      status: 429
    });

    const error = await requestAndFail();

    expect(error.retryAtInMilliseconds).toBe(NOW + 90_000);
  });

  it.each([
    ['there are no such headers', {}],
    // GitHub sends the reset time on every response, a 404 included.
    ['the limit is not used up', { 'x-ratelimit-remaining': '59', 'x-ratelimit-reset': String(RESET_IN_SECONDS) }],
    ['the reset time is missing', { 'x-ratelimit-remaining': '0' }],
    ['the header is not a number of seconds', { 'retry-after': 'Tue, 29 Dec 2026 09:10:00 GMT' }]
  ])('should claim no reset time when %s', async (_description: string, headers: Record<string, string>) => {
    mockResponse({ headers, status: 500 });

    const error = await requestAndFail();

    expect(error.retryAtInMilliseconds).toBeNull();
    expect(error.message).toBe('Some feed (example.com) refused the request with HTTP 500.');
  });

  it.each([
    ['an Error', new Error('net::ERR_INTERNET_DISCONNECTED')],
    ['a bare string', 'net::ERR_INTERNET_DISCONNECTED']
  ])('should say the host could not be reached, with no status, when the request rejects with %s', async (_description: string, cause: unknown) => {
    mockedRequestUrl.mockRejectedValue(cause);

    const error = await requestAndFail();

    expect(error.status).toBeNull();
    expect(error.cause).toBe(cause);
    expect(error.message).toBe('Some feed (example.com) could not be reached: net::ERR_INTERNET_DISCONNECTED.');
  });

  it('should say so when the answer is a page rather than JSON', async () => {
    mockedRequestUrl.mockResolvedValue(castTo<RequestUrlResponse>({
      get json(): unknown {
        throw new SyntaxError('Unexpected token <');
      },
      status: 200
    }));

    const error = await requestAndFail();

    expect(error.status).toBeNull();
    expect(error.message).toBe('Some feed (example.com) did not answer with JSON.');
  });
});

function mockResponse(response: Partial<RequestUrlResponse>): void {
  mockedRequestUrl.mockResolvedValue(castTo<RequestUrlResponse>(response));
}

async function requestAndFail(): Promise<FeedRequestError> {
  const error: unknown = await requestFeedJson('Some feed', 'https://example.com/feed.json').catch((error_: unknown) => error_);
  if (!(error instanceof FeedRequestError)) {
    throw new TypeError('The request did not fail with a FeedRequestError.');
  }

  return error;
}
