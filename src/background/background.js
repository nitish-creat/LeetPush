/** @typedef {import('../lib/types.js').SubmissionPayload} SubmissionPayload */

import { MESSAGE_TYPES, UPLOAD_STATUS, DEFAULT_SETTINGS, STORAGE_KEYS } from '../lib/constants.js';
import { uploadSubmission } from '../lib/uploadService.js';
import {
  getSettings,
  saveSettings,
  getStats,
  getHistory,
  getLastUploadStatus,
  clearHistory,
  getRetryQueue,
  setRetryQueue,
  getUploadedProblem,
  upsertUploadedProblem,
  recomputeStats,
  getGithubToken
} from '../lib/storage.js';
import {
  enqueueRetry,
  dequeueRetry,
  hasExceededRetryLimit,
  isReadyForRetry
} from '../lib/retryQueue.js';
import { scanRepoForProblems } from '../lib/github.js';

/**
 * @fileoverview Manifest V3 background service worker.
 *
 * Responsibilities:
 *  1. Receive SUBMISSION_ACCEPTED messages from the content script and
 *     trigger an upload (if auto-upload is enabled).
 *  2. Respond to GET_STATE requests from the popup/options UI.
 *  3. Process the persisted retry queue on a recurring chrome.alarms tick
 *     (NOT setTimeout/setInterval — those die with the service worker;
 *     alarms are the MV3-correct way to schedule recurring background work).
 *  4. Seed default settings on first install.
 *
 * IMPORTANT MV3 NOTE: this service worker is event-driven and can be
 * unloaded by Chrome at any time between events. It must never rely on
 * in-memory state surviving between messages — all state lives in
 * chrome.storage.local via src/lib/storage.js.
 */

const RETRY_ALARM_NAME = 'ls_retry_alarm';

// ---------------------------------------------------------------------------
// Install / update lifecycle
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    await saveSettings(DEFAULT_SETTINGS_AS_SETTINGS());
  }
  // Recurring alarm: check the retry queue every 2 minutes. This is the
  // mechanism that makes "Retry upload on failure" actually self-heal
  // without requiring the user to open the popup.
  chrome.alarms.create(RETRY_ALARM_NAME, { periodInMinutes: 2 });
});

/**
 * Converts the flat DEFAULT_SETTINGS storage-key map into the Settings
 * shape saveSettings() expects.
 * @returns {import('../lib/types.js').Settings}
 */
function DEFAULT_SETTINGS_AS_SETTINGS() {
  return {
    githubUsername: '',
    repoName: '',
    repoBranch: DEFAULT_SETTINGS[STORAGE_KEYS.REPO_BRANCH],
    autoUpload: DEFAULT_SETTINGS[STORAGE_KEYS.AUTO_UPLOAD],
    folderTemplate: DEFAULT_SETTINGS[STORAGE_KEYS.FOLDER_TEMPLATE]
  };
}

// ---------------------------------------------------------------------------
// Retry queue processing (chrome.alarms — survives service worker restarts)
// ---------------------------------------------------------------------------

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RETRY_ALARM_NAME) {
    processRetryQueue().catch((err) => console.error('[LeetPush] Retry queue processing failed:', err));
  }
});

/**
 * Attempts to re-upload every submission currently in the retry queue.
 * Items that succeed are removed; items that fail again increment their
 * attempt count; items that exceed MAX_RETRY_ATTEMPTS are left in the queue
 * but stop being auto-retried (hasExceededRetryLimit gates this), so the
 * dashboard can still offer a manual "Retry" action for them. Items that
 * haven't yet cleared their exponential backoff window (isReadyForRetry)
 * are also skipped this tick — they'll be picked up on a later alarm once
 * enough time has passed, rather than being hammered every 2 minutes.
 * @returns {Promise<void>}
 */
async function processRetryQueue() {
  const queue = await getRetryQueue();
  if (queue.length === 0) return;

  for (const item of queue) {
    if (hasExceededRetryLimit(item)) continue; // requires manual retry now
    if (!isReadyForRetry(item)) continue; // still within its backoff window

    const result = await uploadSubmission(item);
    if (result.success) {
      await dequeueRetry(item.id);
    } else {
      await enqueueRetry(item); // increments attempt count + lastAttemptAt internally
    }
  }
}

// ---------------------------------------------------------------------------
// Message router — single entrypoint for content script + popup + options
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then(sendResponse)
    .catch((error) => {
      console.error('[LeetPush] Message handler error:', error);
      sendResponse({ success: false, error: error?.message ?? 'Unknown background error' });
    });
  return true; // keep the message channel open for the async response
});

/**
 * Routes an incoming runtime message to the appropriate handler.
 * @param {{type: string, payload?: *}} message
 * @returns {Promise<*>}
 */
async function handleMessage(message) {
  switch (message.type) {
    case MESSAGE_TYPES.SUBMISSION_ACCEPTED:
      return handleSubmissionAccepted(message.payload);

    case MESSAGE_TYPES.UPLOAD_REQUEST:
      return handleManualUpload(message.payload);

    case MESSAGE_TYPES.GET_STATE:
      return getFullState();

    case MESSAGE_TYPES.RETRY_UPLOAD:
      return handleRetrySingle(message.payload.problemId);

    case MESSAGE_TYPES.RETRY_ALL:
      await processRetryQueue();
      return getFullState();

    case MESSAGE_TYPES.CLEAR_HISTORY:
      await clearHistory();
      return { success: true };

    case MESSAGE_TYPES.SAVE_SETTINGS:
      await saveSettings(message.payload);
      return { success: true };

    case MESSAGE_TYPES.TOGGLE_AUTO_UPLOAD:
      await saveSettings({ autoUpload: message.payload.enabled });
      return { success: true };

    case MESSAGE_TYPES.CHECK_PROBLEM_STATUS:
      return handleCheckProblemStatus(message.payload.problemId);

    case MESSAGE_TYPES.PUSH_NOW:
      return handleManualUpload(message.payload);

    case MESSAGE_TYPES.IMPORT_FROM_GITHUB:
      return handleImportFromGithub();

    default:
      throw new Error(`Unknown message type: ${message.type}`);
  }
}

/**
 * Answers the content script's page-badge query: has this problem already
 * been uploaded at least once? Reads directly from the same
 * uploaded-problems map that powers the popup's stats, so the badge and
 * dashboard can never disagree about a problem's push status.
 * @param {string} problemId
 * @returns {Promise<{isPushed: boolean, uploadedAt?: string}>}
 */
async function handleCheckProblemStatus(problemId) {
  const record = await getUploadedProblem(problemId);
  return { isPushed: Boolean(record), uploadedAt: record?.uploadedAt };
}

/**
 * Handles a freshly-detected accepted submission from the content script.
 * Respects the autoUpload setting: if disabled, the submission is simply
 * acknowledged (the user can upload it manually from the dashboard later —
 * a future enhancement could surface a "pending manual upload" list).
 * @param {SubmissionPayload} submission
 * @returns {Promise<{success: boolean, autoUploaded: boolean, result?: import('../lib/types.js').UploadResult}>}
 */
async function handleSubmissionAccepted(submission) {
  const settings = await getSettings();
  if (!settings.autoUpload) {
    return { success: true, autoUploaded: false };
  }

  const result = await uploadSubmission(submission);

  if (!result.success) {
    await enqueueRetry(submission);
  }

  broadcastStateUpdate();
  return { success: true, autoUploaded: true, result };
}

/**
 * Handles an explicit "upload now" request triggered from the UI (used both
 * for problems uploaded with autoUpload off and for manual single retries).
 * @param {SubmissionPayload} submission
 * @returns {Promise<import('../lib/types.js').UploadResult>}
 */
async function handleManualUpload(submission) {
  const result = await uploadSubmission(submission);
  if (!result.success) {
    await enqueueRetry(submission);
  }
  broadcastStateUpdate();
  return result;
}

/**
 * Retries exactly one queued submission by problem id, regardless of its
 * current attempt count (manual retries always run, bypassing the
 * MAX_RETRY_ATTEMPTS gate that governs automatic alarm-driven retries).
 * @param {string} problemId
 * @returns {Promise<import('../lib/types.js').UploadResult>}
 */
async function handleRetrySingle(problemId) {
  const queue = await getRetryQueue();
  const item = queue.find((q) => q.id === problemId);
  if (!item) {
    return { success: false, problemId, error: 'Submission not found in retry queue.' };
  }

  const result = await uploadSubmission(item);
  if (result.success) {
    await dequeueRetry(problemId);
  } else {
    await enqueueRetry(item);
  }
  broadcastStateUpdate();
  return result;
}

/**
 * Assembles the full state snapshot the popup/options pages render from.
 * @returns {Promise<Object>}
 */
async function getFullState() {
  const [settings, stats, history, lastUploadStatus, retryQueue] = await Promise.all([
    getSettings(),
    getStats(),
    getHistory(),
    getLastUploadStatus(),
    getRetryQueue()
  ]);
  return { settings, stats, history, lastUploadStatus, retryQueue };
}

/**
 * Notifies any open popup/options pages that state has changed, so they can
 * re-render without polling. Wrapped in a try/catch because sendMessage
 * throws if there is no listener currently open — that's an expected,
 * harmless case (e.g. popup is closed), not an error worth logging.
 */
function broadcastStateUpdate() {
  chrome.runtime.sendMessage({ type: MESSAGE_TYPES.STATE_UPDATED }).catch(() => {
    /* no listener open — expected and harmless */
  });
}

/**
 * Scans the GitHub repo for already-pushed problems and rebuilds
 * chrome.storage.local state (uploaded problems map + stats).
 * Called when user clicks "Import from GitHub" in settings.
 * @returns {Promise<{success: boolean, imported: number, error?: string}>}
 */
async function handleImportFromGithub() {
  try {
    const token = await getGithubToken();
    const settings = await getSettings();

    if (!token) {
      return { success: false, imported: 0, error: 'No GitHub token. Connect GitHub first.' };
    }
    if (!settings.githubUsername || !settings.repoName) {
      return { success: false, imported: 0, error: 'No repository configured. Save settings first.' };
    }

    const problems = await scanRepoForProblems(
      token,
      settings.githubUsername,
      settings.repoName,
      settings.repoBranch
    );

    const timestamp = new Date().toISOString();

    for (const problem of problems) {
      // Only import problems not already tracked — don't overwrite
      // existing records which may have richer data (codeHash, uploadCount).
      const existing = await getUploadedProblem(problem.id);
      if (!existing) {
        await upsertUploadedProblem({
          id: problem.id,
          title: problem.title,
          difficulty: problem.difficulty,
          language: problem.language,
          codeHash: '',  // unknown — we only have path info from the scan
          path: problem.path,
          uploadedAt: timestamp,
          uploadCount: 1
        });
      }
    }

    await recomputeStats();
    broadcastStateUpdate();

    return { success: true, imported: problems.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Import failed';
    return { success: false, imported: 0, error: message };
  }
}

// Re-exported for potential reuse/testing; not used by Chrome's manifest loader directly.
export { handleMessage, processRetryQueue, UPLOAD_STATUS };
