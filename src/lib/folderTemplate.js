/** @typedef {import('./types.js').SubmissionPayload} SubmissionPayload */

/**
 * @fileoverview Folder structure templating engine.
 *
 * Settings allow a folder template string such as:
 *   "{difficulty}/{id}-{title}"
 *   "{difficulty}/{problem}"
 *   "{topic}/{title}"
 *
 * This module turns a template + a SubmissionPayload into a concrete,
 * filesystem/GitHub-path-safe folder path. New placeholder tokens can be
 * added in TOKEN_RESOLVERS without touching any caller — this is the
 * "Future-Proof Design" hook for topic-based folders.
 */

/**
 * Sanitizes a single path segment for safe use in a GitHub repo path:
 * strips characters illegal or awkward in file paths, collapses whitespace
 * to single hyphens, and trims leading/trailing separators.
 * @param {string} segment
 * @returns {string}
 */
export function sanitizeSegment(segment) {
  return segment
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .replace(/[\\/:*?"<>|]/g, '') // strip characters illegal on Windows/GitHub
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Resolves each supported template token to a value derived from a submission.
 * Add new entries here to support new placeholders (e.g. {topic}) without
 * changing buildFolderPath's signature.
 * @type {Object<string, (s: SubmissionPayload) => string>}
 */
const TOKEN_RESOLVERS = {
  difficulty: (s) => s.difficulty,
  id: (s) => String(s.id).padStart(4, '0'),
  title: (s) => sanitizeSegment(s.title),
  problem: (s) => `${String(s.id).padStart(4, '0')}-${sanitizeSegment(s.title)}`,
  // Future-proofing: if/when topic tags are wired in from the LeetCode GraphQL
  // API, this resolver will have real data to use. Until then it degrades
  // gracefully to "General" rather than producing an invalid empty folder.
  topic: (s) => sanitizeSegment(s.topics?.[0] ?? 'General'),
  language: (s) => sanitizeSegment(s.language)
};

/**
 * Validates that a folder template only references known tokens.
 * @param {string} template
 * @returns {{valid: boolean, unknownTokens: string[]}}
 */
export function validateFolderTemplate(template) {
  const tokens = [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const unknownTokens = tokens.filter((t) => !(t in TOKEN_RESOLVERS));
  return { valid: unknownTokens.length === 0, unknownTokens };
}

/**
 * Expands a folder template string into a concrete repo-relative folder path
 * for the given submission. Falls back to the safe default template if the
 * provided template references unknown tokens, so a malformed setting can
 * never produce a broken upload path.
 * @param {string} template - e.g. "{difficulty}/{id}-{title}"
 * @param {SubmissionPayload} submission
 * @returns {string} Repo-relative folder path, no leading/trailing slash.
 */
export function buildFolderPath(template, submission) {
  const { valid } = validateFolderTemplate(template);
  const effectiveTemplate = valid ? template : '{difficulty}/{id}-{title}';

  const expanded = effectiveTemplate.replace(/\{(\w+)\}/g, (_match, token) => {
    const resolver = TOKEN_RESOLVERS[token];
    return resolver ? sanitizeSegment(resolver(submission)) : '';
  });

  // Collapse any accidental double slashes and strip stray leading/trailing ones.
  return expanded
    .split('/')
    .map((seg) => seg.trim())
    .filter(Boolean)
    .join('/');
}

/** List of supported placeholder tokens, exposed for the Settings UI help text. */
export const SUPPORTED_TOKENS = Object.keys(TOKEN_RESOLVERS);
