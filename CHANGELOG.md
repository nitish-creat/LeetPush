# Changelog

## Unreleased

### Added
- Detection for Chrome's "Extension context invalidated" error (happens
  when the extension is reloaded while a LeetCode tab from before the
  reload is still open). Shows a clear on-page notice telling the user to
  refresh the tab, instead of failing silently with no visible feedback.

### Fixed
- **The "Push to GitHub" button sometimes didn't appear right after
  solving a new problem** (required a page reload to show up). Root
  cause: the badge's "is this solved?" check queried LeetCode's
  `questionSubmissionList` GraphQL endpoint, which has an observed
  indexing delay — it doesn't immediately reflect a submission that just
  completed. The badge now renders directly from the submission data the
  content script already resolved while detecting the Accept, with zero
  extra network round trips, so it appears immediately and reliably.
- The "Extension context invalidated" error (see note below) is now also
  detected on the manual push button's own error path, not just the
  auto-detection path — both now show the on-page reload notice.
- **Critical:** removed a false-trigger bug where simply opening or
  revisiting an already-solved problem page could silently push a solution
  (when auto-upload was on), because the DOM watcher ran an initial scan
  on load that mistook a pre-existing "Accepted" result for a brand-new
  event. The watcher now only reacts to genuinely new DOM mutations after
  it starts observing. See `ARCHITECTURE.md` for details.

### Changed
- **Pushing is now manual by default.** `autoUpload` defaults to `false`.
  Getting an Accepted result no longer uploads anything on its own — the
  on-page badge's "Push to GitHub" button is the primary way to push.
  Auto-upload can still be enabled in Settings for the old automatic
  behavior.
- **Removed `metadata.json`.** Each problem's folder now contains only
  `solution.<ext>` and `README.md` — two commits per push instead of
  three. `buildMetadataJson()` and the corresponding GitHub upload step
  were removed.
- The on-page toast no longer appears for a plain "Accepted" result when
  auto-upload is off (the default) — it now only shows up for an actual
  upload attempt (auto-upload on, or after a manual push).

## v1.1 (previously "Unreleased")

### Added
- Persistent on-page push-status badge (bottom-right of every problem
  page): green "Synced to GitHub" dot for already-pushed problems, or a
  "Push to GitHub" button for solved-but-not-pushed problems. Hidden
  entirely for unsolved problems. Updates live across LeetCode's SPA
  navigation (no full page reload required) and immediately after a push
  completes.
- New message types `CHECK_PROBLEM_STATUS` and `PUSH_NOW` for the badge to
  query push status and trigger a manual upload.

### Changed
- Renamed extension from "LeetSync Pro" to "LeetPush" across the manifest,
  popup, options page, and all on-page/console messaging.

## v1.0.0 — Initial release

### Added
- Automatic detection of accepted LeetCode submissions via content script + GraphQL.
- GitHub upload pipeline: `solution.<ext>`, `README.md`, `metadata.json` per problem.
- Customizable folder structure templates (`{difficulty}/{id}-{title}`, `{topic}/{title}`, etc).
- Duplicate detection via SHA-256 code hashing.
- Persisted retry queue with exponential backoff for failed uploads.
- Popup dashboard: connected repo, total/Easy/Medium/Hard counts, sync status, recent activity.
- Settings page: GitHub PAT connection, repo/branch config, auto-upload toggle, live folder-template preview.
- Manifest V3 architecture with modular ES module structure.
- Tailwind CSS (compiled via PostCSS, no CDN) dark glassmorphism UI.

### Architecture notes
- GitHub API client designed for token-agnostic auth — see `ARCHITECTURE.md` for the OAuth migration path.
- All upload paths (auto / manual / retry) funnel through one function: `uploadSubmission()`.
