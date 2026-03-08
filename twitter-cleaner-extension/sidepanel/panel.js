import { parseFollowingJs } from '../lib/parser.js';
import { exportToJSON, exportToCSV, downloadFile } from '../lib/export.js';
import { getAllResults, clearResults, clearState, getResultsCount } from '../lib/storage.js';

const elements = {
  fileInput: document.getElementById('file-input'),
  fileStatus: document.getElementById('file-status'),
  uploadSection: document.getElementById('upload-section'),
  controlsSection: document.getElementById('controls-section'),
  progressSection: document.getElementById('progress-section'),
  btnStart: document.getElementById('btn-start'),
  btnPause: document.getElementById('btn-pause'),
  btnStop: document.getElementById('btn-stop'),
  progressFill: document.getElementById('progress-fill'),
  progressText: document.getElementById('progress-text'),
  statusBreakdown: document.getElementById('status-breakdown'),
  currentAccount: document.getElementById('current-account'),
  statusFilter: document.getElementById('status-filter'),
  resultsList: document.getElementById('results-list'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  btnClear: document.getElementById('btn-clear')
};

let accounts = [];
let isPaused = false;

async function init() {
  const count = await getResultsCount();
  if (count > 0) {
    await refreshResults();
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'PROGRESS_UPDATE') {
      updateProgress(message.data);
    } else if (message.type === 'SCRAPE_COMPLETE') {
      onScrapeComplete();
    } else if (message.type === 'RESULT_ADDED') {
      refreshResults();
    }
  });

  const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  if (state && state.isRunning) {
    accounts = state.accounts || [];
    showControls();
    updateProgress({
      current: state.currentIndex,
      total: accounts.length,
      isPaused: state.isPaused
    });
    if (state.isPaused) {
      isPaused = true;
      elements.btnPause.textContent = 'Resume';
    }
    elements.btnStart.disabled = true;
    elements.btnPause.disabled = false;
    elements.btnStop.disabled = false;
  }
}

elements.fileInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const content = await file.text();
    accounts = parseFollowingJs(content);
    elements.fileStatus.textContent = `Loaded ${accounts.length} accounts`;
    elements.fileStatus.className = 'status-text success';
    showControls();
  } catch (err) {
    elements.fileStatus.textContent = `Error: ${err.message}`;
    elements.fileStatus.className = 'status-text error';
  }
});

elements.btnStart.addEventListener('click', async () => {
  if (accounts.length === 0) {
    elements.fileStatus.textContent = 'Please load a following.js file first';
    elements.fileStatus.className = 'status-text error';
    return;
  }

  elements.btnStart.disabled = true;
  elements.btnPause.disabled = false;
  elements.btnStop.disabled = false;
  elements.progressSection.classList.remove('hidden');

  await chrome.runtime.sendMessage({
    type: 'START_SCRAPING',
    accounts
  });
});

elements.btnPause.addEventListener('click', async () => {
  isPaused = !isPaused;
  elements.btnPause.textContent = isPaused ? 'Resume' : 'Pause';

  await chrome.runtime.sendMessage({
    type: isPaused ? 'PAUSE_SCRAPING' : 'RESUME_SCRAPING'
  });
});

elements.btnStop.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'STOP_SCRAPING' });
  onScrapeComplete();
});

elements.statusFilter.addEventListener('change', () => {
  refreshResults();
});

elements.btnExportJson.addEventListener('click', async () => {
  const results = await getAllResults();
  const json = exportToJSON(results);
  downloadFile(json, 'results.json', 'application/json');
});

elements.btnExportCsv.addEventListener('click', async () => {
  const results = await getAllResults();
  const csv = exportToCSV(results);
  downloadFile(csv, 'inactive_accounts.csv', 'text/csv');
});

elements.btnClear.addEventListener('click', async () => {
  if (!confirm('Are you sure you want to clear all data?')) return;
  await clearResults();
  await clearState();
  await chrome.runtime.sendMessage({ type: 'STOP_SCRAPING' });
  elements.resultsList.innerHTML = '<div class="empty-state">No results yet</div>';
  elements.progressSection.classList.add('hidden');
  elements.controlsSection.classList.add('hidden');
  accounts = [];
  elements.fileInput.value = '';
  elements.fileStatus.textContent = '';
});

function showControls() {
  elements.controlsSection.classList.remove('hidden');
}

function updateProgress(data) {
  const { current, total, statusCounts, currentAccount } = data;

  const percent = total > 0 ? (current / total) * 100 : 0;
  elements.progressFill.style.width = `${percent}%`;
  elements.progressText.textContent = `${current} / ${total}`;

  if (statusCounts) {
    const breakdown = Object.entries(statusCounts)
      .map(([status, count]) => `<span class="stat">${status}: ${count}</span>`)
      .join('');
    elements.statusBreakdown.innerHTML = breakdown;
  }

  if (currentAccount) {
    elements.currentAccount.textContent = `Checking: @${currentAccount}`;
  }

  elements.progressSection.classList.remove('hidden');
}

function onScrapeComplete() {
  elements.btnStart.disabled = false;
  elements.btnPause.disabled = true;
  elements.btnStop.disabled = true;
  elements.btnPause.textContent = 'Pause';
  isPaused = false;
  elements.currentAccount.textContent = 'Complete';
  refreshResults();
}

async function refreshResults() {
  const results = await getAllResults();
  const filter = elements.statusFilter.value;

  let filtered = results;
  if (filter !== 'all') {
    filtered = results.filter(r => r.status === filter);
  }

  filtered.sort((a, b) => {
    const dateA = a.last_activity_date || '0000-00-00';
    const dateB = b.last_activity_date || '0000-00-00';
    return dateA.localeCompare(dateB);
  });

  if (filtered.length === 0) {
    elements.resultsList.innerHTML = '<div class="empty-state">No results matching filter</div>';
    return;
  }

  const html = filtered.slice(0, 100).map(r => {
    const username = r.username ? `@${r.username}` : r.account_id;
    const link = r.profile_url || `https://x.com/intent/user?user_id=${r.account_id}`;
    const lastActive = r.last_activity_raw || r.last_activity_date || '-';

    return `
      <div class="result-item">
        <a href="${escapeHtml(link)}" target="_blank">${escapeHtml(username)}</a>
        <span class="status-badge ${r.status}">${r.status}</span>
        <div class="meta">Last active: ${escapeHtml(lastActive)}</div>
      </div>
    `;
  }).join('');

  elements.resultsList.innerHTML = html;

  if (filtered.length > 100) {
    elements.resultsList.innerHTML += `<div class="empty-state">Showing 100 of ${filtered.length} results</div>`;
  }
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

init();
