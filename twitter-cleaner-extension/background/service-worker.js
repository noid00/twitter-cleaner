import { saveResult, getResult, saveState, getState, clearState } from '../lib/storage.js';

const DELAYS = {
  MIN_PER_ACCOUNT: 3000,
  MAX_PER_ACCOUNT: 8000,
  BATCH_PAUSE: 45000,
  BATCH_SIZE: 10,
  BACKOFF_INITIAL: 60000,
  BACKOFF_MAX: 300000,
  MAX_CONSECUTIVE_FAILURES: 5
};

let state = {
  isRunning: false,
  isPaused: false,
  accounts: [],
  currentIndex: 0,
  consecutiveFailures: 0,
  currentBackoff: DELAYS.BACKOFF_INITIAL,
  scraperTabId: null,
  statusCounts: {}
};

async function persistState() {
  await saveState({
    isRunning: state.isRunning,
    isPaused: state.isPaused,
    accounts: state.accounts,
    currentIndex: state.currentIndex,
    consecutiveFailures: state.consecutiveFailures,
    currentBackoff: state.currentBackoff,
    statusCounts: state.statusCounts
  });
}

async function loadState() {
  const saved = await getState();
  if (saved) {
    state = { ...state, ...saved };
  }
}

function getRandomDelay() {
  return Math.floor(Math.random() * (DELAYS.MAX_PER_ACCOUNT - DELAYS.MIN_PER_ACCOUNT)) + DELAYS.MIN_PER_ACCOUNT;
}

async function createScraperTab() {
  const tab = await chrome.tabs.create({
    url: 'https://x.com',
    active: false
  });
  state.scraperTabId = tab.id;
  return tab;
}

async function closeScraperTab() {
  if (state.scraperTabId) {
    try {
      await chrome.tabs.remove(state.scraperTabId);
    } catch {}
    state.scraperTabId = null;
  }
}

async function navigateToProfile(account) {
  if (!state.scraperTabId) return false;

  // Use direct profile URL if username available, otherwise fall back to intent URL
  const url = account.user_link || `https://x.com/intent/user?user_id=${account.account_id}`;

  try {
    await chrome.tabs.update(state.scraperTabId, { url });

    await new Promise(resolve => {
      const listener = (tabId, changeInfo) => {
        if (tabId === state.scraperTabId && changeInfo.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(listener);
          resolve();
        }
      };
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }, 30000);
    });

    await new Promise(r => setTimeout(r, 2000));

    const tab = await chrome.tabs.get(state.scraperTabId);
    const currentUrl = tab.url;

    if (currentUrl.includes('/intent/user')) {
      await new Promise(r => setTimeout(r, 3000));
    }

    // Wait for tweets to load (up to 5 seconds, checking every 500ms)
    for (let i = 0; i < 10; i++) {
      try {
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: state.scraperTabId },
          func: () => document.querySelectorAll('[data-testid="tweet"]').length
        });
        if (result.result > 0) break;
      } catch {}
      await new Promise(r => setTimeout(r, 500));
    }

    return true;
  } catch (err) {
    console.error('Navigation failed:', err);
    return false;
  }
}

async function scrapeCurrentPage() {
  if (!state.scraperTabId) return null;

  try {
    await chrome.scripting.executeScript({
      target: { tabId: state.scraperTabId },
      files: ['content/scraper.js']
    });

    const response = await chrome.tabs.sendMessage(state.scraperTabId, { type: 'SCRAPE_PROFILE' });
    return response;
  } catch (err) {
    console.error('Scrape failed:', err);
    return null;
  }
}

async function processAccount(account) {
  const accountId = account.account_id;

  const existing = await getResult(accountId);
  if (existing && existing.status !== 'failed' && existing.status !== 'rate_limited') {
    return existing;
  }

  const navigated = await navigateToProfile(account);
  if (!navigated) {
    return {
      account_id: accountId,
      status: 'failed',
      scraped_at: new Date().toISOString()
    };
  }

  const result = await scrapeCurrentPage();
  if (!result) {
    return {
      account_id: accountId,
      status: 'failed',
      scraped_at: new Date().toISOString()
    };
  }

  return {
    account_id: accountId,
    ...result
  };
}

async function processNextAccount() {
  if (!state.isRunning || state.isPaused) return;

  if (state.currentIndex >= state.accounts.length) {
    await stopScraping();
    broadcastToPanel({ type: 'SCRAPE_COMPLETE' });
    return;
  }

  if (state.consecutiveFailures >= DELAYS.MAX_CONSECUTIVE_FAILURES) {
    state.isPaused = true;
    await persistState();
    broadcastToPanel({
      type: 'PROGRESS_UPDATE',
      data: {
        current: state.currentIndex,
        total: state.accounts.length,
        statusCounts: state.statusCounts,
        error: 'Too many consecutive failures. Paused for intervention.'
      }
    });
    return;
  }

  const account = state.accounts[state.currentIndex];

  broadcastToPanel({
    type: 'PROGRESS_UPDATE',
    data: {
      current: state.currentIndex,
      total: state.accounts.length,
      statusCounts: state.statusCounts,
      currentAccount: account.account_id
    }
  });

  const result = await processAccount(account);
  await saveResult(result);

  state.statusCounts[result.status] = (state.statusCounts[result.status] || 0) + 1;

  if (result.status === 'failed' || result.status === 'rate_limited') {
    state.consecutiveFailures++;
    state.currentBackoff = Math.min(state.currentBackoff * 2, DELAYS.BACKOFF_MAX);
  } else {
    state.consecutiveFailures = 0;
    state.currentBackoff = DELAYS.BACKOFF_INITIAL;
  }

  state.currentIndex++;
  await persistState();

  broadcastToPanel({ type: 'RESULT_ADDED', data: result });
  broadcastToPanel({
    type: 'PROGRESS_UPDATE',
    data: {
      current: state.currentIndex,
      total: state.accounts.length,
      statusCounts: state.statusCounts
    }
  });

  let delay = getRandomDelay();

  if (state.currentIndex % DELAYS.BATCH_SIZE === 0) {
    delay += DELAYS.BATCH_PAUSE;
  }

  if (state.consecutiveFailures > 0) {
    delay = state.currentBackoff;
  }

  chrome.alarms.create('processNext', { delayInMinutes: delay / 60000 });
}

async function startScraping(accounts) {
  state.isRunning = true;
  state.isPaused = false;
  state.accounts = accounts;
  state.currentIndex = 0;
  state.consecutiveFailures = 0;
  state.currentBackoff = DELAYS.BACKOFF_INITIAL;
  state.statusCounts = {};

  await persistState();
  await createScraperTab();
  processNextAccount();
}

async function pauseScraping() {
  state.isPaused = true;
  chrome.alarms.clear('processNext');
  await persistState();
}

async function resumeScraping() {
  state.isPaused = false;
  await persistState();
  processNextAccount();
}

async function stopScraping() {
  state.isRunning = false;
  state.isPaused = false;
  chrome.alarms.clear('processNext');
  await closeScraperTab();
  await clearState();
}

function broadcastToPanel(message) {
  chrome.runtime.sendMessage(message).catch(() => {});
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case 'START_SCRAPING':
        await startScraping(message.accounts);
        sendResponse({ success: true });
        break;

      case 'PAUSE_SCRAPING':
        await pauseScraping();
        sendResponse({ success: true });
        break;

      case 'RESUME_SCRAPING':
        await resumeScraping();
        sendResponse({ success: true });
        break;

      case 'STOP_SCRAPING':
        await stopScraping();
        sendResponse({ success: true });
        break;

      case 'GET_STATE':
        sendResponse({
          isRunning: state.isRunning,
          isPaused: state.isPaused,
          accounts: state.accounts,
          currentIndex: state.currentIndex,
          statusCounts: state.statusCounts
        });
        break;

      default:
        sendResponse({ error: 'Unknown message type' });
    }
  })();
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'processNext') {
    processNextAccount();
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  const windowId = tab.windowId;
  await chrome.sidePanel.open({ windowId });
});

loadState().then(() => {
  if (state.isRunning && !state.isPaused) {
    createScraperTab().then(() => processNextAccount());
  }
});
