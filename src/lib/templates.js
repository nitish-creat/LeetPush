/** @typedef {import('./types.js').SubmissionPayload} SubmissionPayload */

import { LANGUAGE_EXTENSION_MAP } from './constants.js';

/**
 * @fileoverview Generates the two files committed per problem:
 * solution.<ext> and README.md. Pure functions, no I/O — easy to unit test
 * and easy to reuse if a "regenerate all READMEs" bulk action is added
 * later.
 *
 * NOTE: a metadata.json generator previously lived here as well. It was
 * removed by design — repos now contain only the solution file and a
 * README per problem.
 */

/**
 * Resolves the file extension for a given LeetCode language label.
 * Falls back to ".txt" for unrecognized languages rather than throwing,
 * so an unmapped language never blocks an upload.
 * @param {string} language
 * @returns {string}
 */
export function getFileExtension(language) {
  return LANGUAGE_EXTENSION_MAP[language] ?? LANGUAGE_EXTENSION_MAP[language?.toLowerCase?.()] ?? 'txt';
}

/**
 * Builds the README.md content for a submission.
 *
 * Complexity values are intentionally left as editable placeholders
 * ("O(?)") rather than guessed — the requirements explicitly state users
 * should be able to "edit complexity values later," and silently guessing
 * wrong complexity would be worse than an honest placeholder.
 * @param {SubmissionPayload} submission
 * @returns {string}
 */
export function buildReadme(submission) {
  const lines = [
    `# ${submission.title}`,
    '',
    `**Difficulty:** ${submission.difficulty}`,
    `**Language:** ${submission.language}`,
    `**Problem Link:** [${submission.url}](${submission.url})`,
    `**Submitted:** ${formatHumanDate(submission.submissionDate)}`,
    ''
  ];

  if (submission.runtime || submission.memory) {
    lines.push('## Submission Stats', '');
    if (submission.runtime) lines.push(`- Runtime: ${submission.runtime}`);
    if (submission.memory) lines.push(`- Memory: ${submission.memory}`);
    lines.push('');
  }

  if (submission.topics && submission.topics.length > 0) {
    lines.push('## Topics', '', submission.topics.map((t) => `\`${t}\``).join(' '), '');
  }

  lines.push(
    '## Complexity',
    '',
    '- **Time Complexity:** O(?) — _edit this after reviewing your solution_',
    '- **Space Complexity:** O(?) — _edit this after reviewing your solution_',
    '',
    '---',
    '',
    `*Synced automatically by [LeetPush](https://github.com/${submission.url ? '' : ''}).*`.replace(
      '(https://github.com/).',
      '— a Chrome extension for automatic LeetCode → GitHub sync.'
    ),
    ''
  );

  return lines.join('\n');
}

/**
 * Formats an ISO date string into a short human-readable form, e.g. "22 Jun 2026".
 * Falls back to the raw string if parsing fails, so a malformed date never
 * crashes README generation.
 * @param {string} isoDate
 * @returns {string}
 */
function formatHumanDate(isoDate) {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
}
