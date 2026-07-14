/** @typedef {import('../lib/types.js').UploadHistoryEntry} UploadHistoryEntry */

import { MESSAGE_TYPES, UPLOAD_STATUS, DIFFICULTY } from '../lib/constants.js';

/**
 * @fileoverview Popup dashboard controller. Pure UI glue: requests state
 * from the background worker via chrome.runtime messaging, renders it into
 * the DOM, and forwards user actions (toggle auto-upload, retry) back to
 * the background worker. Contains no business logic itself — that all
 * lives in src/lib, kept reusable for a future standalone analytics
 * dashboard page (see ARCHITECTURE.md "Future Features").
 */

const els = {
  openOptions: document.getElementById('open-options'),
  repoStatusDot: document.getElementById('repo-status-dot'),
  repoNameText: document.getElementById('repo-name-text'),
  repoLink: document.getElementById('repo-link'),
  syncCore: document.getElementById('sync-core'),
  syncIcon: document.getElementById('sync-icon'),
  syncStatusText: document.getElementById('sync-status-text'),
  statTotal: document.getElementById('stat-total'),
  statEasy: document.getElementById('stat-easy'),
  statMedium: document.getElementById('stat-medium'),
  statHard: document.getElementById('stat-hard'),
  autoUploadToggle: document.getElementById('auto-upload-toggle'),
  retryAllBtn: document.getElementById('retry-all-btn'),
  historyList: document.getElementById('history-list')
};

els.openOptions.addEventListener('click', () => chrome.runtime.openOptionsPage());

els.autoUploadToggle.addEventListener('click', async () => {
  const isCurrentlyOn = els.autoUploadToggle.getAttribute('aria-checked') === 'true';
  const nextState = !isCurrentlyOn;
  renderToggle(nextState); // optimistic UI update
  await sendMessage({ type: MESSAGE_TYPES.TOGGLE_AUTO_UPLOAD, payload: { enabled: nextState } });
});

els.retryAllBtn.addEventListener('click', async () => {
  els.retryAllBtn.textContent = 'Retrying…';
  els.retryAllBtn.disabled = true;
  const state = await sendMessage({ type: MESSAGE_TYPES.RETRY_ALL });
  render(state);
});

// Live-update if a submission gets uploaded while the popup happens to be open.
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === MESSAGE_TYPES.STATE_UPDATED) {
    loadAndRender();
  }
});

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

/** Fetches full state from the background worker and renders it. */
async function loadAndRender() {
  try {
    const state = await sendMessage({ type: MESSAGE_TYPES.GET_STATE });
    render(state);
  } catch (error) {
    console.error('[LeetPush] Failed to load popup state:', error);
    setSyncCore('error', 'Could not reach the background service. Try reopening the popup.');
  }
}

/**
 * Renders the full state snapshot into the DOM.
 * @param {{settings: import('../lib/types.js').Settings, stats: import('../lib/types.js').Stats, history: UploadHistoryEntry[], lastUploadStatus: Object|null, retryQueue: Array}} state
 */
function render(state) {
  renderConnection(state.settings);
  renderStats(state.stats);
  renderToggle(state.settings.autoUpload);
  renderSyncStatus(state.lastUploadStatus);
  renderHistory(state.history);
  renderRetryButton(state.retryQueue);
}

/** @param {import('../lib/types.js').Settings} settings */
function renderConnection(settings) {
  const isConnected = Boolean(settings.githubUsername && settings.repoName);
  els.repoStatusDot.className = `h-2 w-2 rounded-full shrink-0 ${isConnected ? 'bg-success' : 'bg-slate-600'}`;
  els.repoNameText.textContent = isConnected ? `${settings.githubUsername}/${settings.repoName}` : 'Not connected';

  if (isConnected) {
    els.repoLink.href = `https://github.com/${settings.githubUsername}/${settings.repoName}`;
    els.repoLink.classList.remove('hidden');
  } else {
    els.repoLink.classList.add('hidden');
  }
}

/** @param {import('../lib/types.js').Stats} stats */
function renderStats(stats) {
  els.statTotal.textContent = String(stats.total);
  els.statEasy.textContent = String(stats.easy);
  els.statMedium.textContent = String(stats.medium);
  els.statHard.textContent = String(stats.hard);
}

/** @param {boolean} enabled */
function renderToggle(enabled) {
  els.autoUploadToggle.setAttribute('aria-checked', String(enabled));
  const knob = els.autoUploadToggle.querySelector('span');
  if (enabled) {
    els.autoUploadToggle.classList.add('bg-accent-600');
    els.autoUploadToggle.classList.remove('bg-surface-700');
    knob.style.transform = 'translateX(18px)';
    knob.classList.remove('bg-slate-400');
    knob.classList.add('bg-white');
  } else {
    els.autoUploadToggle.classList.remove('bg-accent-600');
    els.autoUploadToggle.classList.add('bg-surface-700');
    knob.style.transform = 'translateX(0)';
    knob.classList.add('bg-slate-400');
    knob.classList.remove('bg-white');
  }
}

/** @param {{status: string, message: string, timestamp: string}|null} lastUploadStatus */
function renderSyncStatus(lastUploadStatus) {
  if (!lastUploadStatus) {
    setSyncCore('idle', 'Waiting for your first accepted submission');
    return;
  }

  if (lastUploadStatus.status === UPLOAD_STATUS.SUCCESS) {
    setSyncCore('success', lastUploadStatus.message);
  } else {
    setSyncCore('error', lastUploadStatus.message);
  }
}

/**
 * Updates the sync-core signature element's icon, glow color, and caption
 * to reflect current state.
 * @param {'idle'|'success'|'error'|'syncing'} state
 * @param {string} message
 */
function setSyncCore(state, message) {
  const glow = els.syncCore.querySelector('.animate-pulse-slow');
  const colorMap = {
    idle: { glow: 'bg-accent-500/20', icon: 'text-accent-400' },
    syncing: { glow: 'bg-accent-500/30', icon: 'text-accent-400' },
    success: { glow: 'bg-success/25', icon: 'text-success' },
    error: { glow: 'bg-danger/25', icon: 'text-danger' }
  };
  const palette = colorMap[state] ?? colorMap.idle;

  glow.className = `absolute inset-0 rounded-full animate-pulse-slow ${palette.glow}`;
  els.syncIcon.setAttribute('class', `relative z-10 ${palette.icon}`);

  // Swap the icon glyph for success/error so the core communicates state
  // even to someone who can't distinguish the glow color.
  if (state === 'success') {
    els.syncIcon.innerHTML = '<polyline points="20 6 9 17 4 12"/>';
  } else if (state === 'error') {
    els.syncIcon.innerHTML = '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>';
  } else {
    els.syncIcon.innerHTML = '<path d="M21 12a9 9 0 1 1-3-6.7"/><polyline points="21 3 21 9 15 9"/>';
  }

  els.syncStatusText.textContent = message;
}

/** @param {Array} retryQueue */
function renderRetryButton(retryQueue) {
  if (retryQueue && retryQueue.length > 0) {
    els.retryAllBtn.classList.remove('hidden');
    els.retryAllBtn.textContent = `Retry failed (${retryQueue.length})`;
    els.retryAllBtn.disabled = false;
  } else {
    els.retryAllBtn.classList.add('hidden');
  }
}

/** @param {UploadHistoryEntry[]} history */
function renderHistory(history) {
  if (!history || history.length === 0) {
    els.historyList.innerHTML = '<li class="text-center text-[12px] text-slate-600 py-6">No submissions synced yet</li>';
    return;
  }

  els.historyList.innerHTML = history
    .slice(0, 15)
    .map((entry) => buildHistoryItemHtml(entry))
    .join('');
}

/**
 * @param {UploadHistoryEntry} entry
 * @returns {string}
 */
function buildHistoryItemHtml(entry) {
  const difficultyColorClass =
    entry.difficulty === DIFFICULTY.EASY
      ? 'bg-difficulty-easy/15 text-difficulty-easy'
      : entry.difficulty === DIFFICULTY.MEDIUM
        ? 'bg-difficulty-medium/15 text-difficulty-medium'
        : 'bg-difficulty-hard/15 text-difficulty-hard';

  const statusIcon =
    entry.status === UPLOAD_STATUS.SUCCESS
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="text-success shrink-0"><polyline points="20 6 9 17 4 12"/></svg>'
      : entry.status === UPLOAD_STATUS.DUPLICATE_SKIPPED
        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="text-slate-500 shrink-0"><circle cx="12" cy="12" r="10"/></svg>'
        : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="text-danger shrink-0"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

  return `
    <li class="history-item">
      <div class="flex items-center gap-2 min-w-0">
        ${statusIcon}
        <span class="text-xs text-slate-300 truncate">${escapeHtml(entry.title)}</span>
      </div>
      <span class="difficulty-pill ${difficultyColorClass}">${escapeHtml(entry.difficulty)}</span>
    </li>
  `;
}

/**
 * Minimal HTML-escaping for text interpolated into innerHTML (problem
 * titles are normally safe, but this guards against any LeetCode title
 * containing characters like "&" or "<" rendering incorrectly).
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

loadAndRender();
