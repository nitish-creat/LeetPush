# LeetPush

A Manifest V3 Chrome extension that detects accepted LeetCode submissions
and pushes them to a GitHub repository — with a clean folder structure and
an auto-generated README per problem.

Pushing is **manual by default**: solving a problem doesn't upload
anything on its own. A small badge on the problem page lets you push it
with one click whenever you're ready (auto-upload can be turned on in
Settings if you'd rather it happen automatically).

```
LeetCode-Solutions/
├── Easy/
│   └── 0001-Two-Sum/
│       ├── solution.cpp
│       └── README.md
├── Medium/
│   └── 0739-Daily-Temperatures/
│       ├── solution.cpp
│       └── README.md
└── Hard/
    └── 0127-Word-Ladder/
        ├── solution.cpp
        └── README.md
```

## Features

- **On-page push status badge** — a small persistent indicator at the
  bottom-right of every problem page: a green "Synced to GitHub" dot if
  already pushed, or a "Push to GitHub" button if solved but not yet
  uploaded. Click the button to push on demand; the badge updates
  immediately, no page reload needed.
- **Manual by default** — getting Accepted never pushes anything on its
  own unless you turn on auto-upload in Settings. You decide what goes to
  GitHub and when.
- **GitHub sync** — uploads `solution.<ext>` and `README.md` per problem
  via the GitHub Contents API.
- **Customizable folder structure** — choose from presets or write your own
  template, e.g. `{difficulty}/{id}-{title}`, `{topic}/{title}`.
- **Duplicate detection** — re-submitting an unchanged solution is a no-op;
  no redundant commits.
- **Retry on failure** — failed uploads are queued and retried automatically
  with exponential backoff, and can also be retried manually from the popup.
- **Dashboard** — connected repo, total/Easy/Medium/Hard counts, last sync
  status, and recent activity, all in a dark glassmorphism UI.
- **Settings page** — GitHub connection, repo/branch config, auto-upload
  toggle (off by default), and a live-previewed folder template builder.

## Installation

### 1. Clone and build

```bash
git clone <this-repo-url> leetsync-pro
cd leetsync-pro
npm install
npm run build
```

This compiles the Tailwind CSS used by the popup/options UI and assembles a
clean, loadable extension into `./dist`.

### 2. Load into Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `dist/` folder produced by the build.

The LeetPush icon should now appear in your toolbar.

### 3. Connect GitHub

1. Click the LeetPush icon → the gear icon (Settings), or right-click
   the icon → **Options**.
2. Generate a GitHub **Personal Access Token**:
   - Go to <https://github.com/settings/tokens>.
   - Fine-grained tokens: grant **Contents: Read and write** on the
     repository you intend to use (or all repos).
   - Classic tokens: grant the **repo** scope.
3. Paste the token into the **GitHub connection** field and click **Connect**.
4. Enter the repository name (e.g. `LeetCode-Solutions`) and branch
   (default `main`). If the repository doesn't exist yet, it's created
   automatically on your first upload.
5. Pick or customize a folder structure template.
6. Click **Save settings**.

### 4. Solve problems on LeetCode, push when you're ready

Submit any problem on `leetcode.com`. Once it's Accepted, nothing is
uploaded automatically — a small badge appears at the bottom-right of the
page with a **Push to GitHub** button. Click it whenever you want that
solution committed.

Already-pushed problems show a permanent green "Synced to GitHub" dot
instead, so you can tell at a glance what's been uploaded — even when you
revisit an old problem later.

If you'd rather have every Accepted submission pushed automatically
without clicking anything, turn on **Auto-upload** in Settings (it's off
by default).

## Development

**After every `npm run build` + extension reload, refresh any already-open
LeetCode tabs.** Chrome does not re-inject content scripts into tabs that
were open before an extension reload — the old tab keeps running a now-dead
script instance. If you see nothing happening (no badge, no toast) right
after updating, this is almost always why. LeetPush detects this specific
situation (`Extension context invalidated`) and shows an on-page notice
telling you to refresh, instead of failing silently.

```bash
npm run dev        # one-shot Tailwind build with watch mode for CSS
npm run build       # full production build into ./dist
```

After changing any `.js`/`.html` file, re-run `npm run build` (or just
reload the unpacked extension in `chrome://extensions` if you haven't
touched the CSS — Chrome picks up plain JS/HTML changes from `src/`
directly only if you point "Load unpacked" at `src/`, but `dist/` is the
canonical, supported target since it excludes Tailwind source files).

**Note on `src/content/*.js`:** these files are written as normal ES
modules for readability, but Chrome content scripts cannot use
`"type": "module"` the way the background service worker can. `npm run
build` automatically bundles them into a single import-free
`dist/content/content.js` via `scripts/bundle-content.js`. If you edit
anything under `src/content/`, you must re-run `npm run build` (or at
minimum `node scripts/bundle-content.js`) for the change to take effect —
just reloading the unpacked extension without rebuilding will keep serving
the old bundle.

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for how the pieces fit together,
[`SECURITY.md`](./SECURITY.md) for token-handling and permission details,
and [`GITHUB_API.md`](./GITHUB_API.md) for the GitHub integration specifics.

## Project structure

```
leetsync-pro/
├── manifest.json              # MV3 manifest
├── package.json               # Build tooling (Tailwind/PostCSS only — no runtime deps)
├── tailwind.config.js
├── postcss.config.js
├── scripts/                    # Build scripts (CSS compile + dist assembly)
├── src/
│   ├── background/
│   │   └── background.js      # MV3 service worker — message router, retry alarm
│   ├── content/
│   │   ├── content.js         # Injected on leetcode.com/problems/* (bundled at build time — see note below)
│   │   ├── domWatcher.js       # MutationObserver-based "Accepted" detection
│   │   ├── leetcodeApi.js      # LeetCode GraphQL client
│   │   └── pageBadge.js        # Persistent push-status badge + manual push button
│   ├── lib/                    # Shared, framework-agnostic core
│   │   ├── constants.js
│   │   ├── types.js             # JSDoc typedefs
│   │   ├── storage.js           # chrome.storage.local wrapper
│   │   ├── github.js            # GitHub REST API client
│   │   ├── uploadService.js     # Orchestration: the one upload code path
│   │   ├── folderTemplate.js    # Customizable folder structure engine
│   │   ├── templates.js         # README.md generation
│   │   ├── codeHash.js          # SHA-256 duplicate detection
│   │   └── retryQueue.js        # Persisted retry-on-failure queue
│   ├── popup/                   # Dashboard (popup.html/js/_compiled.css)
│   ├── options/                 # Settings page
│   └── icons/
└── dist/                        # npm run build output — load this in Chrome
```

## License

MIT — use, modify, and ship this however you like.
