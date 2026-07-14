/** @typedef {import('./types.js').SubmissionPayload} SubmissionPayload */

import { getRetryQueue, setRetryQueue } from './storage.js';
import { MAX_RETRY_ATTEMPTS, RETRY_BASE_DELAY_MS } from './constants.js';

/**
 * @fileoverview "Smart feature: Retry upload on failure."
 *
 * Failed uploads are pushed onto a persisted queue (survives browser
 * restarts, since it lives in chrome.storage.local) rather than retried
 * purely in-memory with setTimeout — an in-memory-only retry is lost the
 * moment the service worker is unloaded, which MV3 does aggressively after
 * ~30s of inactivity.
 */

/**
 * Adds a failed submission to the retry queue, or increments its attempt
 * count if it's already queued (keeps the queue free of duplicate entries
 * for the same problem).
 * @param {SubmissionPayload} submission
 * @returns {Promise<void>}
 */
export async function enqueueRetry(submission) {
  const queue = await getRetryQueue();
  const existingIndex = queue.findIndex((item) => item.id === submission.id);
  const now = new Date().toISOString();

  if (existingIndex >= 0) {
    queue[existingIndex] = {
      ...submission,
      attempts: queue[existingIndex].attempts + 1,
      lastAttemptAt: now
    };
  } else {
    queue.push({ ...submission, attempts: 1, lastAttemptAt: now });
  }

  await setRetryQueue(queue);
}

/**
 * Removes a submission from the retry queue (called after a successful
 * retry, or after exceeding MAX_RETRY_ATTEMPTS).
 * @param {string} problemId
 * @returns {Promise<void>}
 */
export async function dequeueRetry(problemId) {
  const queue = await getRetryQueue();
  await setRetryQueue(queue.filter((item) => item.id !== problemId));
}

/**
 * Returns true if a submission has exhausted its automatic retry budget
 * and should now require a manual "Retry" click from the dashboard.
 * @param {{attempts: number}} queuedItem
 * @returns {boolean}
 */
export function hasExceededRetryLimit(queuedItem) {
  return queuedItem.attempts >= MAX_RETRY_ATTEMPTS;
}

/**
 * Computes the exponential backoff delay (ms) before the next retry attempt.
 * attempt=1 -> 2s, attempt=2 -> 4s, attempt=3 -> 8s, capped at 30s.
 * @param {number} attempt
 * @returns {number}
 */
export function getBackoffDelay(attempt) {
  return Math.min(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1), 30000);
}

/**
 * Determines whether enough time has elapsed since a queued item's last
 * attempt for it to be retried again, based on its exponential backoff
 * window. Used by the alarm-driven processRetryQueue() so a burst of
 * failures doesn't hammer the GitHub API every single 2-minute alarm tick
 * — an item that failed 10 seconds ago with a 30s backoff window simply
 * gets skipped on the next tick and picked up on a later one.
 * @param {{attempts: number, lastAttemptAt?: string}} queuedItem
 * @returns {boolean}
 */
export function isReadyForRetry(queuedItem) {
  if (!queuedItem.lastAttemptAt) return true;
  const elapsedMs = Date.now() - new Date(queuedItem.lastAttemptAt).getTime();
  return elapsedMs >= getBackoffDelay(queuedItem.attempts);
}
