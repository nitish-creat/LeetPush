/** @typedef {import('../lib/types.js').SubmissionPayload} SubmissionPayload */

import { watchForAcceptedSubmission } from './domWatcher.js';
import {
  fetchQuestionMeta,
  fetchSubmissionDetails,
  fetchLatestAcceptedSubmission,
  extractSubmissionIdFromUrl,
  extractTitleSlugFromUrl
} from './leetcodeApi.js';
import { MESSAGE_TYPES } from '../lib/constants.js';
import { initPageBadge, showBadgeFromKnownSubmission, notifyIfExtensionContextInvalidated } from './pageBadge.js';

/**
 * @fileoverview Content script injected on leetcode.com/problems/* pages
 * (see manifest.json `content_scripts`). This is the bridge between "a user
 * just got Accepted in the browser tab" and "the background worker has a
 * structured SubmissionPayload to upload."
 *
 * Flow:
 *  1. domWatcher detects an Accepted result appeared -> gives us the URL.
 *  2. We extract the submission id from that URL.
 *  3. We query LeetCode's GraphQL API for full submission + question details.
 *  4. We assemble a SubmissionPayload and send it to the background worker.
 */

let isProcessing = false;

watchForAcceptedSubmission(async (submissionUrl) => {
  // Guard against the rare case of two rapid accepted-result mutations
  // firing for what is effectively the same event.
  if (isProcessing) return;
  isProcessing = true;

  try {
    await handleAcceptedResult(submissionUrl);
  } catch (error) {
    console.error('[LeetPush] Failed to process accepted submission:', error);
    notifyIfExtensionContextInvalidated(error);
  } finally {
    isProcessing = false;
  }
});

// Render the persistent push-status badge for whichever problem is
// currently open. LeetCode is a client-rendered SPA, so navigating from
// one problem to another (via the sidebar "next problem" arrow, etc.)
// does NOT reload the content script — it only changes the URL and
// re-renders the page in place. We re-run badge initialization on every
// URL change so the badge always reflects the problem actually on screen.
initPageBadge();
watchForUrlChanges(() => initPageBadge());

/**
 * LeetCode's React router changes the URL via the History API
 * (pushState/replaceState) rather than a full navigation, so the standard
 * `popstate` event alone won't catch every transition. Patching
 * history.pushState/replaceState is the standard, reliable way content
 * scripts detect SPA navigation across virtually all React/Vue/etc apps.
 * @param {() => void} onUrlChange
 */
function watchForUrlChanges(onUrlChange) {
  let lastUrl = window.location.href;

  const checkForChange = () => {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      onUrlChange();
    }
  };

  const originalPushState = history.pushState.bind(history);
  const originalReplaceState = history.replaceState.bind(history);

  history.pushState = (...args) => {
    originalPushState(...args);
    checkForChange();
  };
  history.replaceState = (...args) => {
    originalReplaceState(...args);
    checkForChange();
  };

  window.addEventListener('popstate', checkForChange);
}

/**
 * Resolves an Accepted result URL into a full SubmissionPayload and forwards
 * it to the background service worker.
 * @param {string} submissionUrl
 * @returns {Promise<void>}
 */
async function handleAcceptedResult(submissionUrl) {
  const submissionId = extractSubmissionIdFromUrl(submissionUrl) ?? extractSubmissionIdFromUrl(window.location.href);

  // Some LeetCode layouts show the Accepted badge in-place (the URL never
  // changes to /submissions/<id>/). In that case we fall back to the most
  // recent submission for this problem via the question's submission list,
  // identified by titleSlug from the current problem URL.
  const titleSlug = extractTitleSlugFromUrl(window.location.href);
  if (!titleSlug) {
    throw new Error('Could not determine problem slug from URL.');
  }

  const details = submissionId
    ? await fetchSubmissionDetails(submissionId)
    : await fetchLatestAcceptedDetailsForSlug(titleSlug);

  if (!details || !/accepted/i.test(details.statusDisplay ?? 'Accepted')) {
    // Defensive check: domWatcher already filtered for "Accepted" text, but
    // GraphQL is the source of truth — if it disagrees, don't upload.
    return;
  }

  const questionMeta = await fetchQuestionMeta(details.titleSlug ?? titleSlug);

  /** @type {SubmissionPayload} */
  const payload = {
    id: String(questionMeta.questionId),
    title: questionMeta.title,
    titleSlug: details.titleSlug ?? titleSlug,
    difficulty: questionMeta.difficulty,
    language: details.lang,
    code: details.code,
    url: `https://leetcode.com/problems/${details.titleSlug ?? titleSlug}/`,
    submissionDate: new Date().toISOString(),
    topics: questionMeta.topicTags.map((t) => t.name),
    runtime: details.runtime,
    memory: details.memory
  };

  chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SUBMISSION_ACCEPTED, payload }, (response) => {
    if (chrome.runtime.lastError) {
      console.error('[LeetPush] Could not reach background worker:', chrome.runtime.lastError.message);
      return;
    }
    // Only show the toast when an upload was actually attempted (i.e.
    // auto-upload is on). With auto-upload off — the default — getting
    // Accepted should be a quiet, no-op event from the extension's
    // perspective; the badge flipping to "Push to GitHub" is the only
    // feedback, and a toast on every single Accept would just be noise for
    // someone who deliberately chose manual-only pushing.
    if (response?.success && response.autoUploaded) {
      notifyPageOfUploadAttempt(response);
    }
    // Whether auto-upload just succeeded, failed, or is off, render the
    // badge directly from the payload we already fully resolved above —
    // see showBadgeFromKnownSubmission's docs for why this avoids the
    // "button doesn't appear until I reload the page" bug that a
    // questionSubmissionList-based lookup would hit right after a fresh
    // Accept (that list lags behind the actual submission by a beat).
    showBadgeFromKnownSubmission(payload);
  });
}

/**
 * Fallback path for layouts where no /submissions/<id>/ URL is available.
 * Looks up the most recent Accepted submission for this problem slug via
 * the shared leetcodeApi.js helper, then fetches its full details.
 * @param {string} titleSlug
 * @returns {Promise<Object|null>}
 */
async function fetchLatestAcceptedDetailsForSlug(titleSlug) {
  const latestAccepted = await fetchLatestAcceptedSubmission(titleSlug);
  if (!latestAccepted) return null;
  return fetchSubmissionDetails(latestAccepted.id);
}

/**
 * Lightweight, non-blocking visual acknowledgement injected into the page
 * so the user gets immediate feedback without needing to open the popup.
 * Purely cosmetic — failure to render this never affects the actual upload.
 *
 * Only called when an upload was actually attempted (auto-upload is on,
 * or a manual push via the page badge just ran) — never on a plain
 * "Accepted" event with auto-upload off, since that's a silent no-op by
 * design now.
 * @param {{autoUploaded?: boolean, result?: import('../lib/types.js').UploadResult}} response
 */
function notifyPageOfUploadAttempt(response) {
  try {
    const banner = document.createElement('div');
    banner.setAttribute('data-leetpush-banner', 'true');
    const isSuccess = response.result?.success;
    const message = response.result?.skippedDuplicate
      ? 'LeetPush: identical solution already synced.'
      : response.result?.success
        ? 'LeetPush: solution synced to GitHub ✅'
        : 'LeetPush: upload failed — will retry automatically.';

    banner.textContent = message;
    Object.assign(banner.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      zIndex: '999999',
      padding: '10px 16px',
      borderRadius: '10px',
      fontFamily: 'Inter, -apple-system, sans-serif',
      fontSize: '13px',
      color: '#fff',
      background: isSuccess ? 'rgba(34,197,94,0.95)' : 'rgba(239,68,68,0.95)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
      transition: 'opacity 0.4s ease',
      opacity: '0'
    });

    document.body.appendChild(banner);
    requestAnimationFrame(() => {
      banner.style.opacity = '1';
    });
    setTimeout(() => {
      banner.style.opacity = '0';
      setTimeout(() => banner.remove(), 500);
    }, 4000);
  } catch {
    // Cosmetic only — never let a banner rendering issue surface to the console as an error.
  }
}
