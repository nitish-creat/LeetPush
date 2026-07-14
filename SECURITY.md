# Security Considerations

## GitHub token storage

The Personal Access Token is stored in `chrome.storage.local`, scoped to
this extension only. Other extensions and webpages cannot read it — Chrome
enforces storage isolation per extension ID. It is **not** synced via
`chrome.storage.sync`, specifically so the token never leaves the local
machine through Chrome's account-sync mechanism.

This is meaningfully different from `localStorage`, which would be
readable by any script with DOM access to the extension's pages — we
exclusively use `chrome.storage.local` via `src/lib/storage.js`, never
`localStorage`/`sessionStorage`.

**What this does *not* protect against:** anyone with access to the
underlying Chrome profile (filesystem access to the user-data directory,
or the `chrome://extensions` developer tools applied to this extension)
can read the stored token. This is a structural limitation of any
extension-based PAT approach, including ones from popular tools like the
GitHub CLI's credential storage. If this matters for your threat model, use
a **fine-grained PAT scoped only to the specific repository and only to
`Contents: Read and write`**, and rotate it periodically.

## Recommended token scope

- **Fine-grained PAT (recommended):** restrict to one repository,
  permission `Contents: Read and write` only. This means even if the token
  were somehow exfiltrated, it cannot touch any other repository or
  account-level setting.
- **Classic PAT:** requires the broader `repo` scope, since classic tokens
  don't support per-repository restriction. Use fine-grained tokens where
  possible.

## Host permissions

`manifest.json` requests exactly two host permissions:

```json
"host_permissions": [
  "https://leetcode.com/*",
  "https://api.github.com/*"
]
```

Deliberately **not** `<all_urls>`. The extension cannot read or modify
content on any site other than these two domains. The content script's
`matches` is further scoped to `https://leetcode.com/problems/*` only — it
does not run on LeetCode's other pages (profile, discuss, store, etc.).

## Content Security Policy

`manifest.json` sets:

```json
"content_security_policy": {
  "extension_pages": "script-src 'self'; object-src 'self'"
}
```

This blocks inline `<script>` tags, `eval()`, and any remotely-loaded
script in the popup/options pages — which is also why Tailwind is compiled
to static CSS at build time rather than pulled from a CDN (CDN `<script>`
tags would violate this CSP and Chrome would refuse to execute them).

## Code submitted to GitHub

Your solution code is sent directly from the extension to
`api.github.com` over HTTPS — it does not pass through any third-party
server. The same is true of the GitHub token: it is used only in
`Authorization` headers on requests to `api.github.com`
(`src/lib/github.js`) and the one-time validation call to
`https://api.github.com/user`.

## What LeetSync Pro never does

- Never sends your code, token, or problem data to any server other than
  `api.github.com` and `leetcode.com` (the latter only to read your own
  submission/question data via GraphQL).
- Never injects or executes remote scripts.
- Never reads or modifies pages outside `leetcode.com/problems/*`.
- Never uses `localStorage`/`sessionStorage` for sensitive data.

## Reporting a vulnerability

If you find a security issue in this extension, please open a private
security advisory on the repository rather than a public issue.
