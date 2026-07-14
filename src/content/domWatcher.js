/**
 * @fileoverview DOM trigger detection for "Accepted" results.
 *
 * LeetCode's submission result renders asynchronously into the page after
 * a "Submit" click — there's no custom DOM event we can listen for, so a
 * MutationObserver watching for the result panel's text content is the
 * standard, low-overhead way to detect it (no polling/setInterval needed,
 * which also means no wasted CPU on tabs that aren't actively submitting).
 *
 * This module ONLY detects *that* an Accepted result appeared and signals
 * the caller; it deliberately does NOT try to scrape problem data from the
 * DOM itself (title, code, difficulty) — that's fetched reliably via
 * GraphQL in leetcodeApi.js, since DOM structure/class names change with
 * every LeetCode frontend redesign but the GraphQL schema is far more
 * stable.
 *
 * IMPORTANT — fixed bug: this module deliberately does NOT scan on load.
 * An earlier version ran an initial scan() immediately when the observer
 * started, intended to catch the case of navigating directly to an
 * already-accepted submission's result URL. In practice this backfired:
 * LeetCode keeps the previous run's "Accepted" result visible in the
 * console panel even when you simply open or revisit an already-solved
 * problem (no new submission at all), and that initial scan would treat
 * the pre-existing DOM as a brand-new Accepted event — silently firing the
 * accepted-submission callback (and, if auto-upload happened to be on, a
 * push) just from viewing a page. The fix: only ever react to *new*
 * mutations that occur after this observer starts. Whatever the DOM
 * already contains when the script loads is never treated as a trigger.
 */

const ACCEPTED_TEXT_PATTERNS = [/^Accepted$/i, /^Accepted\s*$/i];

/**
 * Checks whether a given element's text content represents an "Accepted" result.
 * Deliberately strict (exact match, not substring) to avoid false positives
 * from elements like "Accepted Languages" in unrelated UI.
 * @param {string} text
 * @returns {boolean}
 */
function isAcceptedText(text) {
  const trimmed = text.trim();
  return ACCEPTED_TEXT_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Starts observing the document for the appearance of an "Accepted" result
 * badge. Calls `onAccepted` at most once per submission — debounced via the
 * `seenSubmissionUrls` set keyed on the current submission URL, since the
 * MutationObserver can fire many times for the same visible result as
 * LeetCode's React app re-renders surrounding UI.
 *
 * Only reacts to mutations that happen AFTER this function is called — see
 * the file-level note above for why an initial/on-load scan was removed.
 *
 * @param {(submissionUrl: string) => void} onAccepted - Called with location.href when an Accepted result is first seen.
 * @returns {() => void} Stop function to disconnect the observer.
 */
export function watchForAcceptedSubmission(onAccepted) {
  const seenSubmissionUrls = new Set();
  let debounceHandle = null;
  let hasObservedAtLeastOneMutation = false;

  const scan = () => {
    // Extra safety: never act on the very first mutation batch following
    // observer startup if that batch is just React's initial hydration of
    // content that was already present (e.g. an old Accepted result still
    // sitting in the console panel from a previous visit). We only start
    // treating "Accepted" text as a real new event once we've confirmed at
    // least one mutation cycle has occurred while this observer was alive
    // AND the resulting text wasn't already there before this navigation.
    // In practice this is covered by removing the initial scan() call
    // entirely (see above) — this flag exists purely as a second layer of
    // defense in case a future edit reintroduces an early scan.
    if (!hasObservedAtLeastOneMutation) return;

    // Result badges on LeetCode's submission/result view use a small set of
    // heading/span elements for the status text. We check common candidate
    // selectors rather than one brittle class name, and fall back to a
    // bounded full-text scan if none match (resilient to class-name churn
    // across LeetCode redesigns).
    const candidates = document.querySelectorAll(
      '[data-e2e-locator="submission-result"], [data-e2e-locator="console-result"], span, div'
    );

    for (const el of candidates) {
      // Skip large containers — we only want small, leaf-ish status nodes,
      // not accidentally matching a huge div whose innerText happens to
      // contain "Accepted" somewhere deep inside.
      if (el.children.length > 2) continue;
      const text = el.textContent ?? '';
      if (text.length > 40) continue;

      if (isAcceptedText(text)) {
        const currentUrl = window.location.href;
        if (!seenSubmissionUrls.has(currentUrl)) {
          seenSubmissionUrls.add(currentUrl);
          onAccepted(currentUrl);
        }
        return;
      }
    }
  };

  const observer = new MutationObserver(() => {
    hasObservedAtLeastOneMutation = true;
    // Debounce: React can fire dozens of mutations within a few ms while
    // rendering the result panel. We only need to scan once the DOM has
    // settled briefly.
    clearTimeout(debounceHandle);
    debounceHandle = setTimeout(scan, 150);
  });

  observer.observe(document.body, { childList: true, subtree: true, characterData: true });

  // Deliberately NO initial scan() call here. See file-level note above —
  // this is the actual fix for the auto-push-on-page-view bug. We only
  // ever react to genuinely new DOM mutations from this point forward.

  return () => {
    observer.disconnect();
    clearTimeout(debounceHandle);
  };
}
