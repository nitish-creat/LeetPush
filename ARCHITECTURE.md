# Architecture

## High-level data flow

```
┌─────────────────┐     1. Accepted detected      ┌──────────────────────┐
│  content.js      │ ─────────────────────────────▶│ background.js        │
│  (leetcode.com)   │     (chrome.runtime message)  │ (service worker)      │
└─────────────────┘                                └──────────────────────┘
        │                                                    │
        │ 2. fetch via                                       │ 3. uploadSubmission()
        │    leetcodeApi.js                                  │    src/lib/uploadService.js
        ▼                                                    ▼
┌─────────────────┐                                ┌──────────────────────┐
│ LeetCode GraphQL  │                                │ src/lib/github.js     │
│ (leetcode.com)     │                                │  → api.github.com     │
└─────────────────┘                                └──────────────────────┘
                                                              │
                                                              ▼
                                                    ┌──────────────────────┐
                                                    │ chrome.storage.local   │
                                                    │ (src/lib/storage.js)  │
                                                    └──────────────────────┘
                                                              ▲
                                                              │ read/render
                                                    ┌──────────────────────┐
                                                    │ popup.js / options.js │
                                                    └──────────────────────┘
```

## Why a content script + service worker (not just one or the other)

Content scripts run **inside** the LeetCode page's DOM context, which is
required to use `MutationObserver` on the page and to make same-origin
`fetch` calls that automatically carry the user's LeetCode session cookies
(`credentials: 'include'`). They cannot, however, reliably persist state or
run timers across page navigations — LeetCode is a SPA, so navigating
between problems doesn't reload the content script, but submitting and
re-visiting later might.

The background service worker is the opposite: no DOM access, but it's the
only context that can register `chrome.alarms` (for the retry queue) and
acts as the single source of truth coordinating state that both the content
script and the popup/options pages need to read or write.

## The single upload code path

Every upload — automatic, manual via the page badge, or retried — funnels
through exactly one function: `uploadSubmission()` in
`src/lib/uploadService.js`. This is the most important architectural
invariant in the codebase: it guarantees duplicate detection, repo
auto-creation, and history/stats bookkeeping cannot drift out of sync
between "the normal flow" and "the retry flow", because there is only one
flow.

**Pushing is manual by default** (`autoUpload` defaults to `false`).
Getting an Accepted result on LeetCode never calls `uploadSubmission()` on
its own unless the user has explicitly enabled auto-upload in Settings.
The actual trigger for a push is one of:
1. The user clicks **Push to GitHub** on the on-page badge
   (`src/content/pageBadge.js`) → sends `PUSH_NOW` → `handleManualUpload()`.
2. Auto-upload is on and a new Accepted result is detected → sends
   `SUBMISSION_ACCEPTED` → `handleSubmissionAccepted()`, which checks the
   `autoUpload` setting before calling `uploadSubmission()` at all.
3. The retry queue's alarm tick, or a manual "Retry" click, re-attempts a
   previously failed upload.

```
content.js ──┐
             ├──▶ background.js (message handler) ──▶ uploadSubmission()
popup.js ────┤                                              │
pageBadge.js ┘                                              ├─▶ folderTemplate.js  (where?)
retry alarm ─────────────────────────────────────────────────┤
                                                              ├─▶ templates.js       (README)
                                                              ├─▶ codeHash.js        (duplicate?)
                                                              └─▶ github.js          (upload)
```

## OAuth migration path

The project currently uses a user-pasted GitHub Personal Access Token
(PAT). The architecture was deliberately built so OAuth can be added
**without modifying `src/lib/github.js` at all**:

- Every function in `github.js` takes `token` as an explicit parameter.
  It has no knowledge of *where* the token came from.
- Today, `src/options/options.js` reads the token via
  `getGithubToken()` (a thin `chrome.storage.local` read) and passes it to
  `verifyToken()`/`checkRepoExists()`.
- To add OAuth: implement a new `src/lib/oauth.js` using
  [`chrome.identity.launchWebAuthFlow`](https://developer.chrome.com/docs/extensions/reference/api/identity),
  store the resulting access token using the *same* `setGithubToken()`
  storage function, and add a "Sign in with GitHub" button next to the
  existing PAT field in `options.html`. `uploadService.js` and
  `background.js` need zero changes — they only ever call
  `getGithubToken()` and don't care how the token was obtained.

## Future-proofing hooks already in place

| Future feature | Where it plugs in |
|---|---|
| Topic-based folders | `folderTemplate.js`'s `TOKEN_RESOLVERS.topic` already resolves from `submission.topics[0]`; the content script already fetches topic tags via GraphQL (`leetcodeApi.js`). Today it's used opportunistically; richer topic-folder logic (e.g. multiple topic folders) is a resolver change, not a new system. |
| README statistics | `templates.js`'s `buildReadme()` is a pure function — a "regenerate all READMEs with updated stats" bulk action could call it over every record in `getUploadedProblems()` without touching upload logic. |
| Multiple repositories | `Settings` currently models one `repoName`/`repoBranch` pair. Extending to multiple repos means changing `Settings`'s shape (`src/lib/types.js`) to a list and updating `uploadService.js`'s repo-resolution step — `github.js` already takes `owner`/`repo` as parameters per-call, so it requires no change. |
| Analytics dashboard | All aggregate data already lives in `chrome.storage.local` via `storage.js` (`getStats`, `getHistory`, `getUploadedProblems`). A new dashboard surface is purely a new UI reading these same functions. |
| Streak tracking | `UploadHistoryEntry.timestamp` already gives per-day granularity; a streak calculator is a new pure function over `getHistory()`'s output. |
| Daily upload summary | Same data dependency as streak tracking; could be scheduled via a new `chrome.alarms` entry in `background.js` alongside the existing retry alarm. |

## Why two sequential commits per problem (not one atomic commit)

GitHub's simple Contents API (`PUT /repos/{owner}/{repo}/contents/{path}`)
handles one file per call and is the simplest *correct* way to create-or-
update a file (it diffs against the current blob `sha` automatically). True
atomic multi-file commits require the lower-level Git Data API (create
blobs → create a tree → create a commit → update the ref) — meaningfully
more code and more failure surface for a feature whose only benefit here is
avoiding two small, clearly-labeled, sequential commits per problem
(solution, then README). The tradeoff was made deliberately in favor of
simplicity and debuggability.

## Fixed bug: badge not appearing immediately after a fresh Accept

`src/content/pageBadge.js`'s `initPageBadge()` determines whether a problem
is solved by querying LeetCode's `questionSubmissionList` GraphQL endpoint.
That endpoint has an observed indexing delay: a submission can finish and
render its "Accepted" result in the browser before LeetCode's backend has
indexed it into that list. Calling `initPageBadge()` immediately after
detecting a fresh Accept could therefore query the list too early, get an
empty result, conclude the problem was unsolved, and render no badge at
all — requiring a page reload (by which point the list had caught up) to
see the "Push to GitHub" button.

The fix: `src/content/content.js`'s `handleAcceptedResult()` already has
the complete `SubmissionPayload` in hand by the time it detects an Accept
(it fetched it via `fetchSubmissionDetails` to build the upload payload in
the first place). There's no reason to re-derive "is this solved" from a
separate, lagging list endpoint when the content script already knows the
answer. `showBadgeFromKnownSubmission()` renders the badge directly from
that payload — still checking `CHECK_PROBLEM_STATUS` first (a fast, local
`chrome.storage.local` read with no lag) to correctly show the green
"Synced" dot if auto-upload already pushed it moments earlier, but never
touching `questionSubmissionList` for this flow. The original
`initPageBadge()` path (used on normal page loads/revisits, where there's
no fresh-submission timing pressure) is unchanged and still uses the list
lookup, since the indexing has long since caught up by the time someone
revisits a page.

## Fixed bug: false "Accepted" trigger on page load/revisit

An earlier version of `src/content/domWatcher.js` ran an initial DOM scan
immediately when the `MutationObserver` started, intended to catch the
case of navigating directly to an already-accepted submission's result
URL. In practice, LeetCode keeps the previous run's "Accepted" result
visible in the console panel even when a user simply opens or revisits an
already-solved problem with no new submission at all — so that initial
scan treated pre-existing DOM content as a brand-new Accepted event,
silently firing the upload pipeline (when auto-upload was on) just from
viewing a page.

The fix removed the initial scan entirely: `watchForAcceptedSubmission()`
now only reacts to mutations that occur *after* the observer starts, never
to whatever the DOM already contains on load. Combined with auto-upload
defaulting to `false`, this means viewing or revisiting any problem page —
solved or not — is now guaranteed to never push anything without an
explicit user action (a button click, or an actual new "Submit" while
auto-upload is on).

## MV3-specific constraints this design respects

- **Service workers are killed after ~30s idle.** No state may live only in
  worker memory between events — everything persists to
  `chrome.storage.local` (see `storage.js`).
- **No remote code execution.** The CSP in `manifest.json` blocks inline
  scripts/eval, which is why Tailwind is compiled to static CSS at build
  time rather than loaded from a CDN.
- **`chrome.alarms`, not `setInterval`,** drives the retry queue, since
  timers don't survive worker teardown but alarms do.
- **`return true` in the `onMessage` listener** in `background.js` keeps the
  message channel open for the async `sendResponse` call — a common MV3
  bug when forgotten.
- **Content scripts cannot use `"type": "module"`.** Unlike the background
  service worker, there is no manifest option to load a `content_scripts`
  entry as an ES module. A top-level `import`/`export` in a content script
  throws `Uncaught SyntaxError: Cannot use import statement outside a
  module` the instant Chrome injects it — silently killing the script
  before any of its logic runs. `src/content/*.js` are written as normal,
  readable ES modules for development, but `npm run build` runs
  `scripts/bundle-content.js`, which concatenates them (in dependency
  order) into a single import-free `dist/content/content.js`. The bundler
  verifies its own output with Node's `vm.Script` in classic-script mode
  (not `node --check`, which can falsely accept module syntax depending on
  Node version/heuristics) — so a regression here fails the build loudly
  instead of shipping a silently broken content script.
