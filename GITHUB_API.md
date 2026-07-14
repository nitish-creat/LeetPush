# GitHub API Integration Guide

## Endpoints used

All calls are made from `src/lib/github.js` directly to
`https://api.github.com` (no proxy server involved).

| Endpoint | Method | Used for |
|---|---|---|
| `/user` | GET | `verifyToken()` — validates the PAT and resolves the authenticated username. |
| `/repos/{owner}/{repo}` | GET | `checkRepoExists()` — checks if the target repo exists and reads its default branch. |
| `/user/repos` | POST | `createRepo()` — auto-creates the repo on first upload if it doesn't exist. |
| `/repos/{owner}/{repo}/contents/{path}` | GET | `getFileSha()` — fetches the current blob `sha` of a file before updating it (required by the PUT endpoint below to avoid a 409 conflict). |
| `/repos/{owner}/{repo}/contents/{path}` | PUT | `putFile()` — creates or updates a single file (base64-encoded content), the core of every upload. |

## Authentication

Every request sends:

```
Authorization: Bearer <token>
Accept: application/vnd.github+json
X-GitHub-Api-Version: 2022-11-28
```

The `Bearer` scheme works for both classic and fine-grained Personal
Access Tokens (GitHub's REST API accepts `Bearer` for PATs as well as
OAuth/GitHub App tokens — using `Bearer` everywhere, rather than `token`
for PATs, means switching to OAuth later requires no header changes).

## Required token scope

- **Fine-grained tokens:** `Contents: Read and write` on the target
  repository (and `Administration: Read and write` only if you want the
  extension to be able to auto-create the repo for you — otherwise,
  create the repository manually once and grant Contents access to it).
- **Classic tokens:** the `repo` scope.

## Rate limits

Authenticated REST requests are limited to 5,000/hour per token
(GitHub's standard limit as of this writing). Each problem upload makes at
most 1 call per file (one `getFileSha` + one `PUT` per file, ×2 files =
up to 4 in the worst case where both files already exist; fewer on a fresh
repo). This is far below any rate limit concern for normal LeetCode
practice volume. `github.js` surfaces the raw GitHub error message on
failure, which will include rate-limit details (HTTP 403 with an
`X-RateLimit-Remaining: 0` header) if you ever do hit it — the retry queue
will back off and retry automatically.

## Why the Contents API instead of the Git Data API

The Contents API (`GET`/`PUT` on `/contents/{path}`) handles create-or-
update of a single file per call, including the diff-against-current-sha
logic, automatically. The lower-level Git Data API (blobs → trees →
commits → refs) supports true atomic multi-file commits but requires
roughly 4x the API calls and code complexity for a benefit (avoiding three
small sequential commits per problem) that doesn't materially matter for
this use case. See `ARCHITECTURE.md` for the full tradeoff discussion.

## Adding GitHub OAuth later

1. Register a GitHub OAuth App (or GitHub App) at
   <https://github.com/settings/developers>.
2. Add `"identity"` to `manifest.json`'s `permissions`.
3. Create `src/lib/oauth.js` that calls
   `chrome.identity.launchWebAuthFlow()` against GitHub's
   `/login/oauth/authorize` endpoint, exchanges the returned code for an
   access token (this exchange typically needs a small server-side relay
   to keep your OAuth App's client secret out of the extension bundle —
   GitHub does not support PKCE-only public-client flows for this grant
   type at the time of writing), and stores the resulting token via the
   existing `setGithubToken()` function in `src/lib/storage.js`.
4. Add a "Sign in with GitHub" button in `options.html` next to the
   existing PAT field.
5. **No changes needed** to `src/lib/github.js`, `uploadService.js`, or
   `background.js` — they all consume the token via `getGithubToken()`
   and don't know or care how it was obtained.

## Error handling

`GithubApiError` (defined in `github.js`) carries the HTTP status code so
callers can branch on specific failures:

- `401` → invalid/expired token → surfaced to the user as "reconnect your
  GitHub account."
- `404` on repo check → treated as "doesn't exist yet," triggering
  auto-creation rather than failing the upload.
- `409` on file PUT → would indicate a stale `sha`; `putFile()` avoids this
  by always fetching the current `sha` immediately before writing.
- Anything else → surfaced verbatim (GitHub's `message` field) in the
  upload history and retried automatically via the retry queue.
