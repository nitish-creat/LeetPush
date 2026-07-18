/** @typedef {import('./types.js').SubmissionPayload} SubmissionPayload */

import { GITHUB_API_BASE } from './constants.js';

/**
 * @fileoverview Thin GitHub REST API client built around the Contents API
 * (PUT /repos/{owner}/{repo}/contents/{path}), which handles create-or-update
 * of a single file in one call (GitHub diffs against the file's current sha).
 *
 * AUTH ARCHITECTURE NOTE (see ARCHITECTURE.md "OAuth Migration Path"):
 * Every function here accepts an explicit `token` parameter rather than
 * reading it from storage internally. This is deliberate: it means this
 * entire module is agnostic to *how* the token was obtained. Today the
 * token comes from a user-pasted Personal Access Token (see options page).
 * Tomorrow, swapping in `chrome.identity`-based OAuth only requires changing
 * the *caller* (background/auth.js) to fetch a token from the OAuth flow
 * instead of chrome.storage — this file does not need to change at all.
 */

/**
 * @typedef {Object} GithubError
 * @property {number} status - HTTP status code.
 * @property {string} message - Human-readable error message.
 */

/** Custom error carrying the HTTP status so callers can branch (e.g. 401 vs 404 vs 409). */
export class GithubApiError extends Error {
  /**
   * @param {string} message
   * @param {number} status
   */
  constructor(message, status) {
    super(message);
    this.name = 'GithubApiError';
    this.status = status;
  }
}

/**
 * Builds the standard auth + Accept headers for every GitHub REST call.
 * @param {string} token
 * @returns {Object<string,string>}
 */
function buildHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json'
  };
}

/**
 * Verifies a token is valid and returns the authenticated username.
 * Used by the options page "Test Connection" button and on save.
 * @param {string} token
 * @returns {Promise<{username: string, scopes: string[]}>}
 */
export async function verifyToken(token) {
  const res = await fetch(`${GITHUB_API_BASE}/user`, { headers: buildHeaders(token) });
  if (!res.ok) {
    throw new GithubApiError(
      res.status === 401 ? 'Invalid or expired GitHub token.' : `GitHub API error (${res.status})`,
      res.status
    );
  }
  const data = await res.json();
  const scopesHeader = res.headers.get('x-oauth-scopes') ?? '';
  const scopes = scopesHeader
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return { username: data.login, scopes };
}

/**
 * Checks whether a repository exists and is accessible with the given token.
 * @param {string} token
 * @param {string} owner
 * @param {string} repo
 * @returns {Promise<{exists: boolean, defaultBranch?: string, private?: boolean}>}
 */
export async function checkRepoExists(token, owner, repo) {
  const res = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}`, { headers: buildHeaders(token) });
  if (res.status === 404) return { exists: false };
  if (!res.ok) {
    throw new GithubApiError(`Could not verify repository (${res.status})`, res.status);
  }
  const data = await res.json();
  return { exists: true, defaultBranch: data.default_branch, private: data.private };
}

/**
 * Creates a new repository under the authenticated user's account.
 * @param {string} token
 * @param {string} repoName
 * @param {boolean} [isPrivate=false]
 * @returns {Promise<{defaultBranch: string}>}
 */
export async function createRepo(token, repoName, isPrivate = false) {
  const res = await fetch(`${GITHUB_API_BASE}/user/repos`, {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({
      name: repoName,
      private: isPrivate,
      description: 'My LeetCode solutions, synced automatically by LeetPush.',
      auto_init: true
    })
  });
  if (!res.ok) {
    const body = await safeJson(res);
    throw new GithubApiError(body?.message ?? `Failed to create repository (${res.status})`, res.status);
  }
  const data = await res.json();
  return { defaultBranch: data.default_branch };
}

/**
 * Fetches the current sha of a file at `path`, if it exists. Required by the
 * Contents API to update (rather than blindly overwrite/conflict on) an
 * existing file.
 * @param {string} token
 * @param {string} owner
 * @param {string} repo
 * @param {string} path
 * @param {string} branch
 * @returns {Promise<string|null>} The blob sha, or null if the file does not exist yet.
 */
export async function getFileSha(token, owner, repo, path, branch) {
  const url = `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${encodeURIPath(path)}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, { headers: buildHeaders(token) });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new GithubApiError(`Failed to check existing file (${res.status})`, res.status);
  }
  const data = await res.json();
  return data.sha ?? null;
}

/**
 * Creates or updates a single file via the Contents API. If the file already
 * exists at `path`, its current sha is fetched first and passed along so the
 * update is treated as an edit (preventing a 409 sha-conflict error).
 * @param {string} token
 * @param {string} owner
 * @param {string} repo
 * @param {string} path - Repo-relative path, e.g. "Medium/0739-Daily-Temperatures/solution.cpp".
 * @param {string} content - Raw UTF-8 file content (will be base64-encoded for the API).
 * @param {string} message - Commit message.
 * @param {string} branch
 * @returns {Promise<{commitSha: string, commitUrl: string, htmlUrl: string}>}
 */
export async function putFile(token, owner, repo, path, content, message, branch) {
  const existingSha = await getFileSha(token, owner, repo, path, branch);

  const res = await fetch(`${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${encodeURIPath(path)}`, {
    method: 'PUT',
    headers: buildHeaders(token),
    body: JSON.stringify({
      message,
      content: utf8ToBase64(content),
      branch,
      ...(existingSha ? { sha: existingSha } : {})
    })
  });

  if (!res.ok) {
    const body = await safeJson(res);
    throw new GithubApiError(body?.message ?? `Failed to upload ${path} (${res.status})`, res.status);
  }

  const data = await res.json();
  return {
    commitSha: data.commit?.sha ?? '',
    commitUrl: data.commit?.html_url ?? '',
    htmlUrl: data.content?.html_url ?? ''
  };
}

/**
 * Uploads both files for a single problem (solution + README) as two
 * sequential commits. GitHub's Contents API does not support true atomic
 * multi-file commits without the lower-level Git Trees API, and two small
 * sequential commits is simpler, more debuggable, and sufficiently fast for
 * this use case than building a custom tree/commit/ref pipeline.
 *
 * NOTE: a metadata.json file was previously generated and committed here
 * as well. It was removed by design — the repo now contains only the
 * solution file and a README per problem, nothing else.
 * @param {string} token
 * @param {string} owner
 * @param {string} repo
 * @param {string} branch
 * @param {string} folderPath - e.g. "Medium/0739-Daily-Temperatures"
 * @param {{solutionFilename: string, solutionContent: string, readmeContent: string}} files
 * @param {string} commitMessagePrefix - e.g. "739. Daily Temperatures"
 * @returns {Promise<{commitUrl: string}>} URL of the README commit, used as the representative link.
 */
export async function uploadProblemFiles(token, owner, repo, branch, folderPath, files, commitMessagePrefix) {
  await putFile(
    token,
    owner,
    repo,
    `${folderPath}/${files.solutionFilename}`,
    files.solutionContent,
    `${commitMessagePrefix}: add solution`,
    branch
  );
  const readmeResult = await putFile(
    token,
    owner,
    repo,
    `${folderPath}/README.md`,
    files.readmeContent,
    `${commitMessagePrefix}: add README`,
    branch
  );

  return { commitUrl: readmeResult.commitUrl };
}

/**
 * Encodes a UTF-8 string to base64, correctly handling multi-byte characters
 * (e.g. problem titles with accented characters), unlike a naive btoa(str) call.
 * @param {string} str
 * @returns {string}
 */
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Percent-encodes a repo path while preserving forward slashes as path separators.
 * @param {string} path
 * @returns {string}
 */
function encodeURIPath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

/**
 * Safely parses a Response body as JSON, returning null on failure
 * (e.g. GitHub occasionally returns an empty body on some errors).
 * @param {Response} res
 * @returns {Promise<Object|null>}
 */
async function safeJson(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Lists contents of a folder in the repo via GitHub Contents API.
 * Returns array of {name, type, path} or empty array if folder doesn't exist.
 * @param {string} token
 * @param {string} owner
 * @param {string} repo
 * @param {string} folderPath - e.g. "Easy" or "Medium/0001-Two-Sum"
 * @param {string} branch
 * @returns {Promise<Array<{name: string, type: string, path: string}>>}
 */
async function listFolder(token, owner, repo, folderPath, branch) {
  const url = `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/${encodeURIPath(folderPath)}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, { headers: buildHeaders(token) });
  if (res.status === 404) return [];
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

/**
 * Scans the GitHub repo and returns all problems already pushed,
 * grouped by difficulty. Used by the "Import from GitHub" feature to
 * rebuild chrome.storage.local state after the extension is reinstalled.
 *
 * Folder structure expected:
 *   {difficulty}/{id}-{title}/solution.*
 *
 * @param {string} token
 * @param {string} owner
 * @param {string} repo
 * @param {string} branch
 * @param {(message: string) => void} [onProgress] - optional progress callback
 * @returns {Promise<Array<{id: string, title: string, difficulty: string, path: string, language: string}>>}
 */
export async function scanRepoForProblems(token, owner, repo, branch, onProgress) {
  const difficulties = ['Easy', 'Medium', 'Hard'];
  const found = [];

  for (const difficulty of difficulties) {
    onProgress?.(`Scanning ${difficulty} problems...`);
    const folders = await listFolder(token, owner, repo, difficulty, branch);
    const problemFolders = folders.filter((f) => f.type === 'dir');

    for (const folder of problemFolders) {
      // folder.name is like "0739-Daily-Temperatures"
      const nameMatch = folder.name.match(/^(\d+)-(.+)$/);
      const id = nameMatch ? nameMatch[1].replace(/^0+/, '') : folder.name;
      const titleSlug = nameMatch ? nameMatch[2] : folder.name;
      const title = titleSlug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

      // Check what solution file exists to determine language
      const contents = await listFolder(token, owner, repo, folder.path, branch);
      const solutionFile = contents.find((f) => f.name.startsWith('solution.'));
      const extension = solutionFile ? solutionFile.name.split('.').pop() : 'cpp';
      const language = extensionToLanguage(extension);

      found.push({
        id: String(Number(id) || id),
        title,
        difficulty,
        path: folder.path,
        language
      });
    }
  }

  onProgress?.(`Found ${found.length} problems.`);
  return found;
}

/**
 * Maps file extension back to a display language name.
 * @param {string} ext
 * @returns {string}
 */
function extensionToLanguage(ext) {
  const map = {
    cpp: 'C++', java: 'Java', py: 'Python', js: 'JavaScript',
    ts: 'TypeScript', cs: 'C#', go: 'Go', rb: 'Ruby', rs: 'Rust',
    kt: 'Kotlin', swift: 'Swift', c: 'C', sql: 'MySQL', sh: 'Bash'
  };
  return map[ext] ?? ext.toUpperCase();
}

