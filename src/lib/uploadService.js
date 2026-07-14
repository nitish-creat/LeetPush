/** @typedef {import('./types.js').SubmissionPayload} SubmissionPayload */
/** @typedef {import('./types.js').UploadResult} UploadResult */

import { buildFolderPath } from './folderTemplate.js';
import { buildReadme, getFileExtension } from './templates.js';
import { checkDuplicate } from './codeHash.js';
import { uploadProblemFiles, checkRepoExists, createRepo } from './github.js';
import {
  getGithubToken,
  getSettings,
  getUploadedProblem,
  upsertUploadedProblem,
  addHistoryEntry,
  recomputeStats,
  setLastUploadStatus
} from './storage.js';
import { UPLOAD_STATUS } from './constants.js';

/**
 * @fileoverview The single orchestration function the rest of the extension
 * calls to upload a submission. Everything else (background message
 * handlers, retry queue processor, manual "upload now" button) funnels
 * through `uploadSubmission` so there is exactly one code path that performs
 * an upload — no logic duplicated between "auto upload" and "manual retry".
 */

/**
 * Custom error used to signal a configuration problem (missing token/repo)
 * distinctly from a GitHub API failure, so callers can show a more useful
 * message ("Connect GitHub in Settings" vs "GitHub returned an error").
 */
export class UploadConfigError extends Error {}

/**
 * Uploads a single submission to the configured GitHub repository.
 * Performs, in order: config validation -> duplicate check -> repo
 * existence check (creating the repo if missing) -> two-file upload
 * (solution + README) -> bookkeeping (history, stats, uploaded-problems map).
 *
 * @param {SubmissionPayload} submission
 * @returns {Promise<UploadResult>}
 */
export async function uploadSubmission(submission) {
  const timestamp = new Date().toISOString();

  try {
    const token = await getGithubToken();
    const settings = await getSettings();

    if (!token) {
      throw new UploadConfigError('No GitHub token configured. Connect GitHub in Settings.');
    }
    if (!settings.githubUsername || !settings.repoName) {
      throw new UploadConfigError('Repository not configured. Set it up in Settings.');
    }

    // --- Duplicate detection ---
    const existingRecord = await getUploadedProblem(submission.id);
    const { isDuplicate, hash } = await checkDuplicate(submission.code, existingRecord?.codeHash);

    if (isDuplicate) {
      await addHistoryEntry({
        id: submission.id,
        title: submission.title,
        difficulty: submission.difficulty,
        language: submission.language,
        status: UPLOAD_STATUS.DUPLICATE_SKIPPED,
        timestamp
      });
      return { success: true, problemId: submission.id, skippedDuplicate: true };
    }

    // --- Ensure repo exists (create on first upload if needed) ---
    const repoCheck = await checkRepoExists(token, settings.githubUsername, settings.repoName);
    if (!repoCheck.exists) {
      await createRepo(token, settings.repoName, false);
    }

    // --- Build folder path + file contents ---
    const folderPath = buildFolderPath(settings.folderTemplate, submission);
    const extension = getFileExtension(submission.language);
    const solutionFilename = `solution.${extension}`;
    const commitMessagePrefix = `${submission.id}. ${submission.title}`;

    const { commitUrl } = await uploadProblemFiles(
      token,
      settings.githubUsername,
      settings.repoName,
      settings.repoBranch,
      folderPath,
      {
        solutionFilename,
        solutionContent: submission.code,
        readmeContent: buildReadme(submission)
      },
      commitMessagePrefix
    );

    // --- Bookkeeping ---
    await upsertUploadedProblem({
      id: submission.id,
      title: submission.title,
      difficulty: submission.difficulty,
      language: submission.language,
      codeHash: hash,
      path: folderPath,
      uploadedAt: timestamp,
      uploadCount: (existingRecord?.uploadCount ?? 0) + 1
    });

    await addHistoryEntry({
      id: submission.id,
      title: submission.title,
      difficulty: submission.difficulty,
      language: submission.language,
      status: UPLOAD_STATUS.SUCCESS,
      timestamp,
      commitUrl
    });

    await recomputeStats();
    await setLastUploadStatus({
      status: UPLOAD_STATUS.SUCCESS,
      message: `${submission.title} uploaded successfully.`,
      timestamp
    });

    return { success: true, problemId: submission.id, commitUrl };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown upload error';

    await addHistoryEntry({
      id: submission.id,
      title: submission.title,
      difficulty: submission.difficulty,
      language: submission.language,
      status: UPLOAD_STATUS.FAILED,
      timestamp,
      error: message
    });

    await setLastUploadStatus({
      status: UPLOAD_STATUS.FAILED,
      message: `Failed to upload ${submission.title}: ${message}`,
      timestamp
    });

    return { success: false, problemId: submission.id, error: message };
  }
}
