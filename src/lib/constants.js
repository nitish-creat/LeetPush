/**
 * @fileoverview Centralized constants shared across background, content,
 * popup, and options contexts. Keeping these in one module prevents the
 * classic Chrome-extension bug where a storage key or message type string
 * is typo'd differently in two files and silently never matches.
 */

/** @enum {string} chrome.storage.local keys used by LeetPush. */
export const STORAGE_KEYS = Object.freeze({
  GITHUB_TOKEN: 'ls_github_token',
  GITHUB_USERNAME: 'ls_github_username',
  REPO_NAME: 'ls_repo_name',
  REPO_BRANCH: 'ls_repo_branch',
  AUTO_UPLOAD: 'ls_auto_upload',
  FOLDER_TEMPLATE: 'ls_folder_template',
  UPLOADED_PROBLEMS: 'ls_uploaded_problems', // map of problemId -> UploadRecord
  UPLOAD_HISTORY: 'ls_upload_history', // array of UploadHistoryEntry, newest first
  LAST_UPLOAD_STATUS: 'ls_last_upload_status',
  RETRY_QUEUE: 'ls_retry_queue', // array of pending SubmissionPayload awaiting retry
  STATS: 'ls_stats' // cached aggregate counts
});

/** @enum {string} Message `type` values passed through chrome.runtime messaging. */
export const MESSAGE_TYPES = Object.freeze({
  SUBMISSION_ACCEPTED: 'LS_SUBMISSION_ACCEPTED',
  UPLOAD_REQUEST: 'LS_UPLOAD_REQUEST',
  UPLOAD_RESULT: 'LS_UPLOAD_RESULT',
  GET_STATE: 'LS_GET_STATE',
  STATE_UPDATED: 'LS_STATE_UPDATED',
  TEST_CONNECTION: 'LS_TEST_CONNECTION',
  RETRY_UPLOAD: 'LS_RETRY_UPLOAD',
  RETRY_ALL: 'LS_RETRY_ALL',
  CLEAR_HISTORY: 'LS_CLEAR_HISTORY',
  CHECK_PROBLEM_STATUS: 'LS_CHECK_PROBLEM_STATUS',
  PUSH_NOW: 'LS_PUSH_NOW',
  SAVE_SETTINGS: 'LS_SAVE_SETTINGS',
  TOGGLE_AUTO_UPLOAD: 'LS_TOGGLE_AUTO_UPLOAD',
  IMPORT_FROM_GITHUB: 'LS_IMPORT_FROM_GITHUB'
});

/** @enum {string} Difficulty levels exactly as LeetCode renders them. */
export const DIFFICULTY = Object.freeze({
  EASY: 'Easy',
  MEDIUM: 'Medium',
  HARD: 'Hard'
});

/** Ordered list of difficulties for stable iteration in UI. */
export const DIFFICULTY_ORDER = [DIFFICULTY.EASY, DIFFICULTY.MEDIUM, DIFFICULTY.HARD];

/** @enum {string} Status values for a single upload attempt. */
export const UPLOAD_STATUS = Object.freeze({
  SUCCESS: 'success',
  FAILED: 'failed',
  PENDING: 'pending',
  DUPLICATE_SKIPPED: 'duplicate_skipped',
  RETRYING: 'retrying'
});

/**
 * @enum {string} Status of a single problem relative to GitHub sync, used
 * by the on-page badge (src/content/pageBadge.js) to decide what to render.
 */
export const PROBLEM_STATUS = Object.freeze({
  PUSHED: 'pushed', // already uploaded at least once — green dot, no button
  SOLVED_NOT_PUSHED: 'solved_not_pushed', // an Accepted submission exists but was never uploaded — show "Push to GitHub" button
  NOT_SOLVED: 'not_solved' // no Accepted submission found — badge stays hidden
});

/**
 * Maps LeetCode's internal language slugs/display names to file extensions.
 * LeetCode's submission UI exposes the language as a human label (e.g. "C++",
 * "Python3"); this table normalizes both label and slug variants we've
 * observed in the DOM/API responses.
 * @type {Object<string, string>}
 */
export const LANGUAGE_EXTENSION_MAP = Object.freeze({
  'C++': 'cpp',
  cpp: 'cpp',
  Java: 'java',
  java: 'java',
  Python: 'py',
  python: 'py',
  Python3: 'py',
  python3: 'py',
  'C': 'c',
  c: 'c',
  'C#': 'cs',
  csharp: 'cs',
  JavaScript: 'js',
  javascript: 'js',
  TypeScript: 'ts',
  typescript: 'ts',
  PHP: 'php',
  php: 'php',
  Swift: 'swift',
  swift: 'swift',
  Kotlin: 'kt',
  kotlin: 'kt',
  Dart: 'dart',
  dart: 'dart',
  Go: 'go',
  golang: 'go',
  Ruby: 'rb',
  ruby: 'rb',
  Scala: 'scala',
  scala: 'scala',
  Rust: 'rs',
  rust: 'rs',
  Racket: 'rkt',
  racket: 'rkt',
  Erlang: 'erl',
  erlang: 'erl',
  Elixir: 'ex',
  elixir: 'ex',
  'MySQL': 'sql',
  mysql: 'sql',
  'MS SQL Server': 'sql',
  mssql: 'sql',
  Oracle: 'sql',
  oraclesql: 'sql',
  'PostgreSQL': 'sql',
  postgresql: 'sql',
  Bash: 'sh',
  bash: 'sh'
});

/** Default settings written on first install. */
export const DEFAULT_SETTINGS = Object.freeze({
  [STORAGE_KEYS.REPO_BRANCH]: 'main',
  [STORAGE_KEYS.AUTO_UPLOAD]: false,
  [STORAGE_KEYS.FOLDER_TEMPLATE]: '{difficulty}/{id}-{title}'
});

/** GitHub REST API base URL. Centralized so a future GitHub Enterprise option is a one-line change. */
export const GITHUB_API_BASE = 'https://api.github.com';

/** Maximum automatic retry attempts before an upload is marked permanently failed. */
export const MAX_RETRY_ATTEMPTS = 3;

/** Base delay (ms) for exponential backoff between retries. */
export const RETRY_BASE_DELAY_MS = 2000;
