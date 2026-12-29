/**
 * @file
 *
 * The one way a check reads a feed. It exists so that a failure says WHICH feed failed and HOW: a bare
 * `requestUrl` rejects with `Request failed, status 403`, which names neither, and a check reads four
 * feeds at once.
 *
 * `requestUrl` rather than `fetch`, because a plugin's `fetch` is subject to CORS and none of these
 * hosts send the headers that would allow it.
 */

import type { RequestUrlResponse } from 'obsidian';

import { requestUrl } from 'obsidian';

/**
 * Constructor parameters for {@link FeedRequestError}.
 */
export interface FeedRequestErrorConstructorParams {
  /**
   * What went wrong underneath, when something was thrown.
   */
  readonly cause?: unknown;

  /**
   * The whole sentence shown to the reader.
   */
  readonly message: string;

  /**
   * When the host says its request limit resets, as a millisecond timestamp, or `null` when it does not.
   */
  readonly retryAtInMilliseconds: null | number;

  /**
   * The HTTP status of a refusal, or `null` when the host was never reached or answered something unreadable.
   */
  readonly status: null | number;
}

/**
 * A feed that could not be read. The message is a full sentence, because it is shown to the reader as is.
 */
export class FeedRequestError extends Error {
  /**
   * When the host says its request limit resets, as a millisecond timestamp, or `null` when it does not.
   */
  public readonly retryAtInMilliseconds: null | number;

  /**
   * The HTTP status of a refusal, or `null` when the host was never reached or answered something
   * unreadable. A refusal is worth backing off from; being offline is not, because asking again then
   * costs nobody anything.
   */
  public readonly status: null | number;

  public constructor(params: FeedRequestErrorConstructorParams) {
    super(params.message, { cause: params.cause });
    this.name = 'FeedRequestError';
    this.retryAtInMilliseconds = params.retryAtInMilliseconds;
    this.status = params.status;
  }
}

const FIRST_ERROR_STATUS = 400;
const MILLISECONDS_PER_SECOND = 1000;

/**
 * Reads a JSON feed.
 *
 * @param feedName - What the feed is called in a failure message, e.g. `GitHub releases`.
 * @param url - The feed's URL.
 * @returns A {@link Promise} resolving to the parsed JSON.
 * @throws A {@link FeedRequestError} when the host refuses, cannot be reached, or answers something that is not JSON.
 */
export async function requestFeedJson(feedName: string, url: string): Promise<unknown> {
  const source = `${feedName} (${new URL(url).host})`;

  let response: RequestUrlResponse;
  try {
    // `throw: false`, because the error Obsidian throws for a refusal drops the response headers, and
    // the headers are what say when the limit resets.
    response = await requestUrl({
      throw: false,
      url
    });
  } catch (error) {
    throw new FeedRequestError({
      cause: error,
      message: `${source} could not be reached: ${error instanceof Error ? error.message : String(error)}.`,
      retryAtInMilliseconds: null,
      status: null
    });
  }

  if (response.status >= FIRST_ERROR_STATUS) {
    const retryAtInMilliseconds = readRetryTime(response.headers);
    const limitText = retryAtInMilliseconds === null ? '' : ` Its request limit resets at ${new Date(retryAtInMilliseconds).toLocaleTimeString()}.`;
    throw new FeedRequestError({
      message: `${source} refused the request with HTTP ${String(response.status)}.${limitText}`,
      retryAtInMilliseconds,
      status: response.status
    });
  }

  try {
    // `json` is a getter that parses on read, so a sign-in page served by a hotel network throws here.
    return response.json as unknown;
  } catch (error) {
    throw new FeedRequestError({
      cause: error,
      message: `${source} did not answer with JSON.`,
      retryAtInMilliseconds: null,
      status: null
    });
  }
}

/**
 * Reads when a host that refused a request will take the next one.
 *
 * GitHub sends `x-ratelimit-reset` on every response, so it means something only once
 * `x-ratelimit-remaining` is `0`. `retry-after` is the standard header, and wins.
 *
 * @param headers - The response headers, in whatever letter case the platform keeps them.
 * @returns The time as a millisecond timestamp, or `null` when the headers do not say.
 */
function readRetryTime(headers: Readonly<Record<string, string>>): null | number {
  const lowerCasedHeaders = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));

  const retryAfterInSeconds = Number(lowerCasedHeaders.get('retry-after') ?? NaN);
  if (Number.isFinite(retryAfterInSeconds)) {
    return Date.now() + retryAfterInSeconds * MILLISECONDS_PER_SECOND;
  }

  const resetInSeconds = Number(lowerCasedHeaders.get('x-ratelimit-reset') ?? NaN);
  return lowerCasedHeaders.get('x-ratelimit-remaining') === '0' && Number.isFinite(resetInSeconds) ? resetInSeconds * MILLISECONDS_PER_SECOND : null;
}
