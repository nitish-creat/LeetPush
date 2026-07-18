/** @typedef {import('../lib/types.js').Settings} Settings */
/** @typedef {import('../lib/types.js').SubmissionPayload} SubmissionPayload */

import { MESSAGE_TYPES } from '../lib/constants.js';
import { getSettings, getGithubToken, setGithubToken, clearGithubToken } from '../lib/storage.js';
import { verifyToken, checkRepoExists } from '../lib/github.js';
import { buildFolderPath, validateFolderTemplate, SUPPORTED_TOKENS } from '../lib/folderTemplate.js';

/**
 * @fileoverview Options/Settings page controller.
 *
 * Notably, this page reads/writes the GitHub token and Settings directly
 * via src/lib/storage.js and src/lib/github.js rather than only going
 * through the background worker — that's fine for a same-extension page
 * (it shares the same storage.local), and keeps the "Test Connection" flow
 * snappy with one fewer message-passing round trip. Settings *changes* that
 * other parts of the extension need to react to immediately (auto-upload
 * toggle) are still broadcast through the background worker so the popup
 * stays in sync.
 */

const FOLDER_TEMPLATE_PRESETS = [
  { label: 'Difficulty / Problem name', value: '{difficulty}/{id}-{title}', example: 'Medium/0739-Daily-Temperatures' },
  { label: 'Difficulty / Slug only', value: '{difficulty}/{problem}', example: 'Medium/0739-Daily-Temperatures' },
  { label: 'Topic / Title', value: '{topic}/{title}', example: 'Array/Daily-Temperatures' }
];

/** @type {Object<string, SubmissionPayload>} Sample submission used to render the live folder-path preview. */
const PREVIEW_SAMPLE = {
  id: '739',
  title: 'Daily Temperatures',
  difficulty: 'Medium',
  language: 'C++',
  topics: ['Array', 'Stack', 'Monotonic Stack']
};

const els = {
  tokenInput: document.getElementById('github-token'),
  toggleTokenVisibility: document.getElementById('toggle-token-visibility'),
  testConnectionBtn: document.getElementById('test-connection-btn'),
  disconnectBtn: document.getElementById('disconnect-btn'),
  connectionResult: document.getElementById('connection-result'),
  repoNameInput: document.getElementById('repo-name'),
  repoBranchInput: document.getElementById('repo-branch'),
  autoUploadToggle: document.getElementById('auto-upload-toggle'),
  templatePresets: document.getElementById('template-presets'),
  customTemplateInput: document.getElementById('custom-template'),
  templatePreview: document.getElementById('template-preview'),
  templateError: document.getElementById('template-error'),
  tokenList: document.getElementById('token-list'),
  saveSettingsBtn: document.getElementById('save-settings-btn'),
  saveResult: document.getElementById('save-result'),
  clearHistoryBtn: document.getElementById('clear-history-btn'),
  importBtn: document.getElementById('import-btn'),
  importResult: document.getElementById('import-result')
};

let isTokenVisible = false;
let isConnected = false;

init();

async function init() {
  renderTokenChips();
  renderPresets();
  await loadInitialState();
  wireEvents();
}

/** Renders the available placeholder token reference chips. */
function renderTokenChips() {
  els.tokenList.innerHTML = SUPPORTED_TOKENS.map((t) => `<span class="token-chip">{${t}}</span>`).join('');
}

/** Renders the folder-template preset cards. */
function renderPresets() {
  els.templatePresets.innerHTML = FOLDER_TEMPLATE_PRESETS.map(
    (preset, index) => `
      <label class="preset-option" data-index="${index}">
        <input type="radio" name="template-preset" value="${preset.value}" class="accent-accent-500" />
        <div class="min-w-0">
          <p class="text-xs font-medium text-slate-200">${preset.label}</p>
          <p class="text-[11px] text-slate-500 font-mono truncate">${preset.example}</p>
        </div>
      </label>
    `
  ).join('');
}

/** Loads existing settings + token presence and reflects them into the form. */
async function loadInitialState() {
  const [settings, token] = await Promise.all([getSettings(), getGithubToken()]);

  els.repoNameInput.value = settings.repoName;
  els.repoBranchInput.value = settings.repoBranch;
  setToggle(els.autoUploadToggle, settings.autoUpload);
  els.customTemplateInput.value = settings.folderTemplate;
  selectMatchingPreset(settings.folderTemplate);
  updateTemplatePreview();

  if (token) {
    els.tokenInput.value = token;
    isConnected = true;
    setConnectedUi(settings.githubUsername);
  }
}

/** Wires every interactive control's event listener. */
function wireEvents() {
  els.toggleTokenVisibility.addEventListener('click', () => {
    isTokenVisible = !isTokenVisible;
    els.tokenInput.type = isTokenVisible ? 'text' : 'password';
    els.toggleTokenVisibility.textContent = isTokenVisible ? 'Hide' : 'Show';
  });

  els.testConnectionBtn.addEventListener('click', handleTestConnection);
  els.disconnectBtn.addEventListener('click', handleDisconnect);

  els.autoUploadToggle.addEventListener('click', () => {
    const next = els.autoUploadToggle.getAttribute('aria-checked') !== 'true';
    setToggle(els.autoUploadToggle, next);
  });

  els.templatePresets.addEventListener('change', (e) => {
    const target = e.target;
    if (target instanceof HTMLInputElement && target.name === 'template-preset') {
      els.customTemplateInput.value = target.value;
      updateTemplatePreview();
      highlightSelectedPreset(target.value);
    }
  });

  els.customTemplateInput.addEventListener('input', () => {
    updateTemplatePreview();
    highlightSelectedPreset(els.customTemplateInput.value);
  });

  els.saveSettingsBtn.addEventListener('click', handleSave);
  els.clearHistoryBtn.addEventListener('click', handleClearHistory);
  els.importBtn.addEventListener('click', handleImport);
}

/** Handles "Import from GitHub" — scans repo and rebuilds local state. */
async function handleImport() {
  els.importBtn.disabled = true;
  els.importBtn.textContent = 'Scanning repo…';
  els.importResult.textContent = '';
  els.importResult.className = 'text-xs text-slate-400';

  const response = await sendMessage({ type: MESSAGE_TYPES.IMPORT_FROM_GITHUB });

  els.importBtn.disabled = false;
  els.importBtn.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    Import from GitHub
  `;

  if (response?.success) {
    els.importResult.textContent = `Done — ${response.imported} problem${response.imported !== 1 ? 's' : ''} imported.`;
    els.importResult.className = 'text-xs text-success';
  } else {
    els.importResult.textContent = response?.error ?? 'Import failed.';
    els.importResult.className = 'text-xs text-danger';
  }
}

/** Handles the "Connect" button: verifies the token, checks/creates repo visibility, persists on success. */
async function handleTestConnection() {
  const token = els.tokenInput.value.trim();
  if (!token) {
    showConnectionResult('Enter a token first.', false);
    return;
  }

  els.testConnectionBtn.disabled = true;
  els.testConnectionBtn.textContent = 'Connecting…';
  showConnectionResult('', true);

  try {
    const { username } = await verifyToken(token);
    await setGithubToken(token);

    const repoName = els.repoNameInput.value.trim();
    if (repoName) {
      const repoCheck = await checkRepoExists(token, username, repoName);
      showConnectionResult(
        repoCheck.exists
          ? `Connected as ${username}. Repository found.`
          : `Connected as ${username}. "${repoName}" will be created on first upload.`,
        true
      );
    } else {
      showConnectionResult(`Connected as ${username}.`, true);
    }

    await persistGithubUsername(username);
    isConnected = true;
    setConnectedUi(username);
  } catch (error) {
    showConnectionResult(error instanceof Error ? error.message : 'Connection failed.', false);
  } finally {
    els.testConnectionBtn.disabled = false;
    els.testConnectionBtn.textContent = 'Connect';
  }
}

/** Persists the resolved GitHub username via the standard settings save path. */
async function persistGithubUsername(username) {
  const current = await getSettings();
  await sendMessage({ type: MESSAGE_TYPES.SAVE_SETTINGS, payload: { ...current, githubUsername: username } });
}

/** Handles "Disconnect": clears the stored token and resets the connection UI. */
async function handleDisconnect() {
  await clearGithubToken();
  els.tokenInput.value = '';
  isConnected = false;
  els.testConnectionBtn.textContent = 'Connect';
  els.disconnectBtn.classList.add('hidden');
  showConnectionResult('Disconnected.', true);
}

/** Updates the connection UI to reflect a successful connection. */
function setConnectedUi(username) {
  els.testConnectionBtn.textContent = 'Reconnect';
  els.disconnectBtn.classList.remove('hidden');
}

/**
 * @param {string} message
 * @param {boolean} isSuccess
 */
function showConnectionResult(message, isSuccess) {
  els.connectionResult.textContent = message;
  els.connectionResult.className = `text-xs ${isSuccess ? 'text-success' : 'text-danger'}`;
}

/** Toggles a switch element's visual + aria state. */
function setToggle(toggleEl, enabled) {
  toggleEl.setAttribute('aria-checked', String(enabled));
  const knob = toggleEl.querySelector('span');
  toggleEl.classList.toggle('bg-accent-600', enabled);
  toggleEl.classList.toggle('bg-surface-700', !enabled);
  knob.style.transform = enabled ? 'translateX(18px)' : 'translateX(0)';
  knob.classList.toggle('bg-white', enabled);
  knob.classList.toggle('bg-slate-400', !enabled);
}

/** Re-renders the live folder-path preview + validation error for the current template input. */
function updateTemplatePreview() {
  const template = els.customTemplateInput.value.trim() || '{difficulty}/{id}-{title}';
  const { valid, unknownTokens } = validateFolderTemplate(template);

  if (!valid) {
    els.templateError.textContent = `Unknown placeholder${unknownTokens.length > 1 ? 's' : ''}: ${unknownTokens.map((t) => `{${t}}`).join(', ')}`;
    els.templateError.classList.remove('hidden');
    els.templatePreview.textContent = '';
    return;
  }

  els.templateError.classList.add('hidden');
  const previewPath = buildFolderPath(template, PREVIEW_SAMPLE);
  els.templatePreview.textContent = `→ ${previewPath}/`;
}

/** Highlights whichever preset card (if any) matches the current template string. */
function highlightSelectedPreset(template) {
  const radios = els.templatePresets.querySelectorAll('input[type="radio"]');
  radios.forEach((radio) => {
    const label = radio.closest('.preset-option');
    const matches = radio.value === template;
    radio.checked = matches;
    label.classList.toggle('selected', matches);
  });
}

/** Selects the preset radio matching the saved template, if any preset matches exactly. */
function selectMatchingPreset(template) {
  highlightSelectedPreset(template);
}

/** Handles "Save settings": validates the template, then persists everything via the background worker. */
async function handleSave() {
  const template = els.customTemplateInput.value.trim() || '{difficulty}/{id}-{title}';
  const { valid } = validateFolderTemplate(template);

  if (!valid) {
    els.saveResult.textContent = 'Fix the folder template before saving.';
    els.saveResult.className = 'text-xs text-danger';
    return;
  }

  const current = await getSettings();
  const payload = {
    githubUsername: current.githubUsername,
    repoName: els.repoNameInput.value.trim(),
    repoBranch: els.repoBranchInput.value.trim() || 'main',
    autoUpload: els.autoUploadToggle.getAttribute('aria-checked') === 'true',
    folderTemplate: template
  };

  await sendMessage({ type: MESSAGE_TYPES.SAVE_SETTINGS, payload });

  els.saveResult.textContent = 'Settings saved.';
  els.saveResult.className = 'text-xs text-success';
  setTimeout(() => {
    els.saveResult.textContent = '';
  }, 2500);
}

/** Handles "Clear upload history" in the danger zone. */
async function handleClearHistory() {
  const confirmed = window.confirm('Clear local upload history and sync records? This does not affect your GitHub repository.');
  if (!confirmed) return;
  await sendMessage({ type: MESSAGE_TYPES.CLEAR_HISTORY });
  els.clearHistoryBtn.textContent = 'Cleared ✓';
  setTimeout(() => {
    els.clearHistoryBtn.textContent = 'Clear upload history';
  }, 2000);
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
