/** @typedef {import('../lib/types.js').SubmissionPayload} SubmissionPayload */

import { MESSAGE_TYPES, PROBLEM_STATUS } from '../lib/constants.js';
import { extractTitleSlugFromUrl, fetchQuestionMeta, fetchLatestAcceptedSubmission, fetchSubmissionDetails } from './leetcodeApi.js';

/**
 * @fileoverview Persistent, fixed-position badge rendered on every LeetCode
 * problem page, independent of the temporary post-submit toast in
 * content.js. This badge reflects the problem's *current* push status at
 * all times (on page load, not just right after a submission):
 *
 *  - PUSHED            -> small green dot + "Synced" label, no button.
 *  - SOLVED_NOT_PUSHED -> a "Push to GitHub" button the user can click to
 *                         upload the most recent Accepted solution on demand.
 *  - NOT_SOLVED        -> badge is not rendered at all.
 *
 * The badge element has a fixed DOM id so re-initialization (e.g. after an
 * SPA navigation to a different problem) replaces it cleanly instead of
 * stacking duplicates.
 */

const BADGE_ELEMENT_ID = 'leetpush-status-badge';

/**
 * Detects Chrome's "Extension context invalidated" error, which happens
 * whenever the extension is reloaded/updated while this tab's content
 * script is still the OLD instance from before the reload — Chrome does
 * not automatically re-inject content scripts into already-open tabs on
 * an extension reload. The old script keeps running but can no longer
 * reach chrome.runtime at all, so every chrome.runtime.sendMessage call
 * throws this specific error.
 *
 * This is not a bug to fix in this script — the dead script genuinely
 * cannot recover (chrome.runtime is gone for good in this tab instance).
 * The only real fix is refreshing the page so Chrome injects the current
 * content script. We surface that clearly here instead of leaving the
 * user with silent failures they'd otherwise only find by digging into
 * chrome://extensions' error log.
 * @param {unknown} error
 */
export function notifyIfExtensionContextInvalidated(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (!/extension context invalidated/i.test(message)) return;

  try {
    const existing = document.querySelector('[data-leetpush-reload-notice]');
    if (existing) return; // don't stack duplicates if this fires more than once

    const banner = document.createElement('div');
    banner.setAttribute('data-leetpush-reload-notice', 'true');
    banner.textContent = 'LeetPush was updated — refresh this page to reconnect.';
    Object.assign(banner.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      zIndex: '999999',
      padding: '10px 16px',
      borderRadius: '10px',
      fontFamily: 'Inter, -apple-system, sans-serif',
      fontSize: '13px',
      fontWeight: '500',
      color: '#fff',
      background: 'rgba(245,158,11,0.95)',
      boxShadow: '0 8px 24px rgba(0,0,0,0.35)'
    });
    document.body.appendChild(banner);
  } catch {
    // Cosmetic only — never let this notice itself throw.
  }
}

/**
 * Removes any existing badge element from the page. Safe to call even if
 * no badge is currently rendered.
 */
function removeExistingBadge() {
  const existing = document.getElementById(BADGE_ELEMENT_ID);
  if (existing) existing.remove();
}

/**
 * Promise wrapper around chrome.runtime.sendMessage.
 * @param {{type: string, payload?: *}} message
 * @returns {Promise<*>}
 */
function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

/**
 * Determines a problem's current push status by combining two checks:
 *  1. Is it already recorded as uploaded? (asks the background worker,
 *     which is the source of truth for chrome.storage.local).
 *  2. If not uploaded, does it have at least one Accepted submission at
 *     all? (asks LeetCode's own GraphQL API directly).
 * @param {string} problemId
 * @param {string} titleSlug
 * @returns {Promise<{status: string, latestAcceptedSubmissionId?: string}>}
 */
async function resolveProblemStatus(problemId, titleSlug) {
  const response = await sendMessage({
    type: MESSAGE_TYPES.CHECK_PROBLEM_STATUS,
    payload: { problemId }
  });

  if (response?.isPushed) {
    return { status: PROBLEM_STATUS.PUSHED };
  }

  const latestAccepted = await fetchLatestAcceptedSubmission(titleSlug);
  if (!latestAccepted) {
    return { status: PROBLEM_STATUS.NOT_SOLVED };
  }

  return { status: PROBLEM_STATUS.SOLVED_NOT_PUSHED, latestAcceptedSubmissionId: latestAccepted.id };
}

/**
 * Builds the badge DOM element for a given status.
 * @param {string} status
 * @param {() => void} onPushClick
 * @returns {HTMLElement}
 */
function buildBadgeElement(status, onPushClick) {
  const badge = document.createElement('div');
  badge.id = BADGE_ELEMENT_ID;

  Object.assign(badge.style, {
    position: 'fixed',
    bottom: '20px',
    right: '20px',
    zIndex: '999998', // one below the toast banner (999999) so a fresh toast briefly overlaps, then the badge remains
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: status === PROBLEM_STATUS.PUSHED ? '8px 12px' : '6px 8px 6px 12px',
    borderRadius: '999px',
    fontFamily: 'Inter, -apple-system, sans-serif',
    fontSize: '12px',
    fontWeight: '500',
    color: '#e2e8f0',
    background: 'rgba(16, 22, 42, 0.92)',
    border: '1px solid rgba(255,255,255,0.08)',
    boxShadow: '0 6px 20px rgba(0,0,0,0.3)',
    backdropFilter: 'blur(6px)'
  });

  if (status === PROBLEM_STATUS.PUSHED) {
    const dot = document.createElement('span');
    Object.assign(dot.style, {
      width: '8px',
      height: '8px',
      borderRadius: '50%',
      background: '#22c55e',
      boxShadow: '0 0 6px rgba(34,197,94,0.7)',
      flexShrink: '0'
    });
    const label = document.createElement('span');
    label.textContent = 'Synced to GitHub';
    badge.append(dot, label);
    return badge;
  }

  // SOLVED_NOT_PUSHED — show label + clickable push button.
  const label = document.createElement('span');
  label.textContent = 'Not pushed yet';
  label.style.color = '#94a3b8';

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Push to GitHub';
  Object.assign(button.style, {
    cursor: 'pointer',
    border: 'none',
    borderRadius: '999px',
    padding: '6px 12px',
    fontSize: '12px',
    fontWeight: '600',
    color: '#fff',
    background: '#5b7cfa',
    transition: 'background 0.15s ease'
  });
  button.addEventListener('mouseenter', () => {
    button.style.background = '#3f5fe0';
  });
  button.addEventListener('mouseleave', () => {
    button.style.background = '#5b7cfa';
  });
  button.addEventListener('click', onPushClick);

  badge.append(label, button);
  return badge;
}

/**
 * Updates an already-rendered button's label/disabled state while a push
 * is in flight, and on completion — without rebuilding the whole badge,
 * so the user gets immediate feedback on their click.
 * @param {HTMLButtonElement} button
 * @param {'pushing'|'success'|'error'} state
 */
function setButtonState(button, state) {
  if (state === 'pushing') {
    button.disabled = true;
    button.textContent = 'Pushing…';
    button.style.opacity = '0.7';
    button.style.cursor = 'default';
  } else if (state === 'success') {
    button.textContent = 'Pushed ✓';
    button.style.background = '#22c55e';
  } else {
    button.disabled = false;
    button.textContent = 'Retry push';
    button.style.opacity = '1';
    button.style.cursor = 'pointer';
    button.style.background = '#ef4444';
  }
}

/**
 * Renders the persistent badge for the problem currently open in the tab.
 * No-op (and removes any stale badge) if the URL isn't a recognizable
 * problem page, or if the problem turns out to be unsolved.
 * @returns {Promise<void>}
 */
export async function initPageBadge() {
  removeExistingBadge();

  const titleSlug = extractTitleSlugFromUrl(window.location.href);
  if (!titleSlug) return;

  try {
    const questionMeta = await fetchQuestionMeta(titleSlug);
    const problemId = String(questionMeta.questionId);
    const { status, latestAcceptedSubmissionId } = await resolveProblemStatus(problemId, titleSlug);

    if (status === PROBLEM_STATUS.NOT_SOLVED) return; // badge stays hidden

    renderBadge(status, { problemId, titleSlug, questionMeta, latestAcceptedSubmissionId });
  } catch (error) {
    // Badge rendering is a non-critical UX nicety — a transient GraphQL
    // hiccup here must never break the page or the actual upload pipeline.
    console.error('[LeetPush] Could not determine push status for badge:', error);
    notifyIfExtensionContextInvalidated(error);
  }
}

/**
 * Re-resolves and re-renders the badge for a specific problem. Called by
 * content.js right after an upload attempt completes, so the badge updates
 * immediately (e.g. flips from "Push to GitHub" to the green "Synced" dot)
 * without requiring a page reload.
 * @param {string} problemId
 * @param {string} titleSlug
 * @returns {Promise<void>}
 */
export async function refreshPageBadge(problemId, titleSlug) {
  // Only refresh if the badge is for the problem currently on screen —
  // guards against a stale background response arriving after the user
  // has already navigated to a different problem.
  const currentSlug = extractTitleSlugFromUrl(window.location.href);
  if (currentSlug !== titleSlug) return;
  await initPageBadge();
}

/**
 * Renders the badge directly from a SubmissionPayload that content.js has
 * already fully resolved (title, difficulty, code, the works) — used right
 * after a fresh "Accepted" detection.
 *
 * WHY THIS EXISTS (fixed bug): the normal initPageBadge() -> 
 * resolveProblemStatus() path determines "is this solved?" by querying
 * LeetCode's questionSubmissionList GraphQL endpoint. That list has a
 * real, observed indexing delay after a submission completes — the result
 * renders in the browser before LeetCode's backend has finished indexing
 * it into that list. Calling initPageBadge() immediately after a fresh
 * Accept would frequently query that list too early, get back an empty
 * result, conclude the problem is NOT_SOLVED, and render no badge at all
 * — exactly the "button doesn't appear until I reload the page" bug.
 *
 * The fix: content.js already has every field of the SubmissionPayload by
 * the time it detects an Accept (it fetched it via fetchSubmissionDetails
 * to build the upload payload in the first place). There is no reason to
 * re-derive "is this solved" from a separate, lagging list endpoint when
 * we already know it's solved — we just solved it. This function renders
 * the SOLVED_NOT_PUSHED badge straight from that payload, with zero extra
 * network round trips, so the button appears instantly and reliably.
 *
 * Still checks CHECK_PROBLEM_STATUS first (cheap, no lag — it's a local
 * chrome.storage.local read) in case the submission was already pushed via
 * auto-upload moments earlier, so we don't show a stale "not pushed" button
 * right after an auto-upload just succeeded.
 * @param {import('../lib/types.js').SubmissionPayload} payload
 * @returns {Promise<void>}
 */
export async function showBadgeFromKnownSubmission(payload) {
  const currentSlug = extractTitleSlugFromUrl(window.location.href);
  if (currentSlug !== payload.titleSlug) return; // user navigated away already

  try {
    const statusResponse = await sendMessage({
      type: MESSAGE_TYPES.CHECK_PROBLEM_STATUS,
      payload: { problemId: payload.id }
    });

    if (statusResponse?.isPushed) {
      renderBadge(PROBLEM_STATUS.PUSHED, { problemId: payload.id, titleSlug: payload.titleSlug });
      return;
    }

    // Build the same lightweight questionMeta shape renderBadge()'s click
    // handler expects, directly from fields we already have on payload —
    // no GraphQL call needed.
    const questionMeta = {
      title: payload.title,
      difficulty: payload.difficulty,
      topicTags: (payload.topics ?? []).map((name) => ({ name }))
    };

    renderBadge(PROBLEM_STATUS.SOLVED_NOT_PUSHED, {
      problemId: payload.id,
      titleSlug: payload.titleSlug,
      questionMeta,
      // No latestAcceptedSubmissionId needed here — see the updated click
      // handler below, which uses the full payload directly when provided.
      knownPayload: payload
    });
  } catch (error) {
    console.error('[LeetPush] Could not show badge from known submission:', error);
    notifyIfExtensionContextInvalidated(error);
  }
}

/**
 * Builds and inserts the badge element into the page, wiring up the push
 * button's click handler if applicable.
 * @param {string} status
 * @param {{problemId: string, titleSlug: string, questionMeta?: Object, latestAcceptedSubmissionId?: string, knownPayload?: import('../lib/types.js').SubmissionPayload}} context
 */
function renderBadge(status, context) {
  removeExistingBadge();

  const badge = buildBadgeElement(status, async () => {
    const button = badge.querySelector('button');
    if (!button) return;

    setButtonState(button, 'pushing');

    try {
      /** @type {SubmissionPayload} */
      let payload;

      if (context.knownPayload) {
        // Fast path: content.js already resolved the full submission
        // (this is the "just got Accepted" flow) — use it directly instead
        // of re-fetching, which would just be redundant network calls.
        payload = context.knownPayload;
      } else {
        // Normal path: badge was rendered from initPageBadge()'s
        // questionSubmissionList lookup, which only gave us a submission
        // id — fetch its full details now, at click time.
        const submissionDetails = await fetchSubmissionDetails(context.latestAcceptedSubmissionId);
        payload = {
          id: context.problemId,
          title: context.questionMeta.title,
          titleSlug: context.titleSlug,
          difficulty: context.questionMeta.difficulty,
          language: submissionDetails.lang,
          code: submissionDetails.code,
          url: `https://leetcode.com/problems/${context.titleSlug}/`,
          submissionDate: new Date().toISOString(),
          topics: context.questionMeta.topicTags.map((t) => t.name),
          runtime: submissionDetails.runtime,
          memory: submissionDetails.memory
        };
      }

      const result = await sendMessage({ type: MESSAGE_TYPES.PUSH_NOW, payload });

      if (result?.success) {
        setButtonState(button, 'success');
        setTimeout(() => initPageBadge(), 1200); // settle into the permanent green-dot state
      } else {
        setButtonState(button, 'error');
      }
    } catch (error) {
      console.error('[LeetPush] Manual push failed:', error);
      notifyIfExtensionContextInvalidated(error);
      setButtonState(button, 'error');
    }
  });

  document.body.appendChild(badge);
}
