/**
 * @fileoverview Shared JSDoc type definitions. The project intentionally
 * avoids a TypeScript compile step (keeps the MV3 build trivial — no
 * transpilation needed for the extension runtime itself), but we still want
 * editor-level type checking and IntelliSense. Every module that touches
 * these shapes should `@typedef`-import from here.
 *
 * Usage in another file:
 *   /** @typedef {import('./types.js').SubmissionPayload} SubmissionPayload *\/
 */

/**
 * Raw data extracted from a LeetCode accepted-submission page by the content script.
 * @typedef {Object} SubmissionPayload
 * @property {string} id - LeetCode problem number, e.g. "739".
 * @property {string} title - Problem title, e.g. "Daily Temperatures".
 * @property {string} titleSlug - URL slug, e.g. "daily-temperatures".
 * @property {'Easy'|'Medium'|'Hard'} difficulty
 * @property {string} language - Human-readable language label, e.g. "C++".
 * @property {string} code - The full submitted source code.
 * @property {string} url - Canonical problem URL.
 * @property {string} submissionDate - ISO-8601 timestamp of the submission.
 * @property {string[]} [topics] - Optional topic tags (e.g. ["Array", "Hash Table"]) for future topic-based folders.
 * @property {string} [runtime] - Optional runtime string reported by LeetCode (e.g. "4 ms").
 * @property {string} [memory] - Optional memory string reported by LeetCode (e.g. "42.1 MB").
 */

/**
 * Result of attempting to upload a single submission to GitHub.
 * @typedef {Object} UploadResult
 * @property {boolean} success
 * @property {string} problemId
 * @property {string} [error] - Present when success is false.
 * @property {string} [commitUrl] - GitHub commit URL when success is true.
 * @property {boolean} [skippedDuplicate] - True if skipped because an identical solution already exists.
 */

/**
 * Persisted record of a problem that has been uploaded at least once.
 * Keyed by problemId in STORAGE_KEYS.UPLOADED_PROBLEMS.
 * @typedef {Object} UploadRecord
 * @property {string} id
 * @property {string} title
 * @property {'Easy'|'Medium'|'Hard'} difficulty
 * @property {string} language
 * @property {string} codeHash - SHA-256 hex hash of the uploaded code, used for duplicate detection.
 * @property {string} path - Folder path used in the repo for this problem.
 * @property {string} uploadedAt - ISO timestamp of most recent successful upload.
 * @property {number} uploadCount - Number of times this problem has been (re-)uploaded.
 */

/**
 * One entry in the upload history log shown in the dashboard.
 * @typedef {Object} UploadHistoryEntry
 * @property {string} id - Problem id.
 * @property {string} title
 * @property {'Easy'|'Medium'|'Hard'} difficulty
 * @property {string} language
 * @property {'success'|'failed'|'pending'|'duplicate_skipped'|'retrying'} status
 * @property {string} timestamp - ISO timestamp of this history event.
 * @property {string} [error] - Error message if status is 'failed'.
 * @property {string} [commitUrl]
 */

/**
 * User-configurable extension settings, persisted in chrome.storage.local.
 * @typedef {Object} Settings
 * @property {string} githubUsername
 * @property {string} repoName
 * @property {string} repoBranch
 * @property {boolean} autoUpload
 * @property {string} folderTemplate - e.g. "{difficulty}/{id}-{title}"
 */

/**
 * Aggregate stats shown on the popup dashboard.
 * @typedef {Object} Stats
 * @property {number} total
 * @property {number} easy
 * @property {number} medium
 * @property {number} hard
 */

export {};
