/** @typedef {import('./types.js').Settings} Settings */
/** @typedef {import('./types.js').UploadRecord} UploadRecord */
/** @typedef {import('./types.js').UploadHistoryEntry} UploadHistoryEntry */
/** @typedef {import('./types.js').Stats} Stats */

import { STORAGE_KEYS, DEFAULT_SETTINGS } from './constants.js';

/**
 * @fileoverview Single point of access to chrome.storage.local.
 *
 * Every read/write in the extension should go through this module rather
 * than calling chrome.storage directly. That gives us:
 *  - one place to change storage.local -> storage.sync later if desired,
 *  - typed helpers instead of bag-of-strings access everywhere,
 *  - easy mocking in tests.
 */

/**
 * Promise-wrapped chrome.storage.local.get.
 * @param {string|string[]|Object<string,*>} keys
 * @returns {Promise<Object<string,*>>}
 */
function getRaw(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(keys, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(result);
    });
  });
}

/**
 * Promise-wrapped chrome.storage.local.set.
 * @param {Object<string,*>} items
 * @returns {Promise<void>}
 */
function setRaw(items) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(items, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

/**
 * Reads the full Settings object, falling back to defaults for any unset keys.
 * @returns {Promise<Settings>}
 */
export async function getSettings() {
  const raw = await getRaw([
    STORAGE_KEYS.GITHUB_USERNAME,
    STORAGE_KEYS.REPO_NAME,
    STORAGE_KEYS.REPO_BRANCH,
    STORAGE_KEYS.AUTO_UPLOAD,
    STORAGE_KEYS.FOLDER_TEMPLATE
  ]);

  return {
    githubUsername: raw[STORAGE_KEYS.GITHUB_USERNAME] ?? '',
    repoName: raw[STORAGE_KEYS.REPO_NAME] ?? '',
    repoBranch: raw[STORAGE_KEYS.REPO_BRANCH] ?? DEFAULT_SETTINGS[STORAGE_KEYS.REPO_BRANCH],
    autoUpload: raw[STORAGE_KEYS.AUTO_UPLOAD] ?? DEFAULT_SETTINGS[STORAGE_KEYS.AUTO_UPLOAD],
    folderTemplate:
      raw[STORAGE_KEYS.FOLDER_TEMPLATE] ?? DEFAULT_SETTINGS[STORAGE_KEYS.FOLDER_TEMPLATE]
  };
}

/**
 * Persists a partial or full Settings object.
 * @param {Partial<Settings>} settings
 * @returns {Promise<void>}
 */
export async function saveSettings(settings) {
  /** @type {Object<string,*>} */
  const items = {};
  if (settings.githubUsername !== undefined) items[STORAGE_KEYS.GITHUB_USERNAME] = settings.githubUsername;
  if (settings.repoName !== undefined) items[STORAGE_KEYS.REPO_NAME] = settings.repoName;
  if (settings.repoBranch !== undefined) items[STORAGE_KEYS.REPO_BRANCH] = settings.repoBranch;
  if (settings.autoUpload !== undefined) items[STORAGE_KEYS.AUTO_UPLOAD] = settings.autoUpload;
  if (settings.folderTemplate !== undefined) items[STORAGE_KEYS.FOLDER_TEMPLATE] = settings.folderTemplate;
  await setRaw(items);
}

/**
 * Retrieves the stored GitHub Personal Access Token.
 * Stored separately from Settings so it's never accidentally included
 * when exporting/displaying settings in the UI.
 * @returns {Promise<string|null>}
 */
export async function getGithubToken() {
  const raw = await getRaw([STORAGE_KEYS.GITHUB_TOKEN]);
  return raw[STORAGE_KEYS.GITHUB_TOKEN] ?? null;
}

/**
 * Stores the GitHub Personal Access Token.
 * @param {string} token
 * @returns {Promise<void>}
 */
export async function setGithubToken(token) {
  await setRaw({ [STORAGE_KEYS.GITHUB_TOKEN]: token });
}

/** Removes the stored token (used by "Disconnect" action). @returns {Promise<void>} */
export async function clearGithubToken() {
  await setRaw({ [STORAGE_KEYS.GITHUB_TOKEN]: null });
}

/**
 * Reads the full map of uploaded problems, keyed by problem id.
 * @returns {Promise<Object<string, UploadRecord>>}
 */
export async function getUploadedProblems() {
  const raw = await getRaw([STORAGE_KEYS.UPLOADED_PROBLEMS]);
  return raw[STORAGE_KEYS.UPLOADED_PROBLEMS] ?? {};
}

/**
 * Upserts a single UploadRecord into the uploaded-problems map.
 * @param {UploadRecord} record
 * @returns {Promise<void>}
 */
export async function upsertUploadedProblem(record) {
  const all = await getUploadedProblems();
  all[record.id] = record;
  await setRaw({ [STORAGE_KEYS.UPLOADED_PROBLEMS]: all });
}

/**
 * Looks up a single UploadRecord by problem id.
 * @param {string} problemId
 * @returns {Promise<UploadRecord|null>}
 */
export async function getUploadedProblem(problemId) {
  const all = await getUploadedProblems();
  return all[problemId] ?? null;
}

/**
 * Prepends an entry to the upload history (newest-first), capped at 200 entries
 * to keep chrome.storage.local well under its quota.
 * @param {UploadHistoryEntry} entry
 * @returns {Promise<void>}
 */
export async function addHistoryEntry(entry) {
  const raw = await getRaw([STORAGE_KEYS.UPLOAD_HISTORY]);
  /** @type {UploadHistoryEntry[]} */
  const history = raw[STORAGE_KEYS.UPLOAD_HISTORY] ?? [];
  history.unshift(entry);
  const trimmed = history.slice(0, 200);
  await setRaw({ [STORAGE_KEYS.UPLOAD_HISTORY]: trimmed });
}

/**
 * Returns the full upload history, newest-first.
 * @returns {Promise<UploadHistoryEntry[]>}
 */
export async function getHistory() {
  const raw = await getRaw([STORAGE_KEYS.UPLOAD_HISTORY]);
  return raw[STORAGE_KEYS.UPLOAD_HISTORY] ?? [];
}

/** Clears all upload history. @returns {Promise<void>} */
export async function clearHistory() {
  await setRaw({ [STORAGE_KEYS.UPLOAD_HISTORY]: [] });
}

/**
 * Sets the last overall upload status shown on the dashboard.
 * @param {{status: string, message: string, timestamp: string}} status
 * @returns {Promise<void>}
 */
export async function setLastUploadStatus(status) {
  await setRaw({ [STORAGE_KEYS.LAST_UPLOAD_STATUS]: status });
}

/**
 * @returns {Promise<{status: string, message: string, timestamp: string}|null>}
 */
export async function getLastUploadStatus() {
  const raw = await getRaw([STORAGE_KEYS.LAST_UPLOAD_STATUS]);
  return raw[STORAGE_KEYS.LAST_UPLOAD_STATUS] ?? null;
}

/**
 * Computes and persists aggregate stats from the uploaded-problems map.
 * Called after every successful upload so the popup can read a cheap
 * pre-computed Stats object instead of recounting on every open.
 * @returns {Promise<Stats>}
 */
export async function recomputeStats() {
  const all = await getUploadedProblems();
  const stats = { total: 0, easy: 0, medium: 0, hard: 0 };
  for (const record of Object.values(all)) {
    stats.total += 1;
    if (record.difficulty === 'Easy') stats.easy += 1;
    else if (record.difficulty === 'Medium') stats.medium += 1;
    else if (record.difficulty === 'Hard') stats.hard += 1;
  }
  await setRaw({ [STORAGE_KEYS.STATS]: stats });
  return stats;
}

/** @returns {Promise<Stats>} */
export async function getStats() {
  const raw = await getRaw([STORAGE_KEYS.STATS]);
  return raw[STORAGE_KEYS.STATS] ?? { total: 0, easy: 0, medium: 0, hard: 0 };
}

/**
 * Reads the pending retry queue (submissions that failed and are awaiting retry).
 * @returns {Promise<Array<import('./types.js').SubmissionPayload & {attempts: number}>>}
 */
export async function getRetryQueue() {
  const raw = await getRaw([STORAGE_KEYS.RETRY_QUEUE]);
  return raw[STORAGE_KEYS.RETRY_QUEUE] ?? [];
}

/**
 * Overwrites the retry queue.
 * @param {Array<import('./types.js').SubmissionPayload & {attempts: number}>} queue
 * @returns {Promise<void>}
 */
export async function setRetryQueue(queue) {
  await setRaw({ [STORAGE_KEYS.RETRY_QUEUE]: queue });
}

/**
 * Subscribes to any change in chrome.storage.local. Returns an unsubscribe function.
 * Used by the popup/options UI to live-update without polling.
 * @param {(changes: Object<string, chrome.storage.StorageChange>) => void} callback
 * @returns {() => void}
 */
export function onStorageChanged(callback) {
  /** @type {(changes: Object<string, chrome.storage.StorageChange>, areaName: string) => void} */
  const listener = (changes, areaName) => {
    if (areaName === 'local') callback(changes);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
