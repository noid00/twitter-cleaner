const STATUS = {
  ACTIVE: 'active',
  NEVER_POSTED: 'never_posted',
  ONLY_REPOSTS: 'only_reposts',
  PRIVATE: 'private',
  SUSPENDED: 'suspended',
  DEACTIVATED: 'deactivated',
  RATE_LIMITED: 'rate_limited',
  FAILED: 'failed'
};

function detectPageState() {
  const content = document.body.innerText.toLowerCase();

  if (content.includes('account suspended') || content.includes('this account has been suspended')) {
    return STATUS.SUSPENDED;
  }

  if (content.includes("this account doesn't exist") || content.includes("account doesn't exist")) {
    return STATUS.DEACTIVATED;
  }

  if (content.includes("page doesn't exist") || content.includes("hmm...this page doesn't exist")) {
    return STATUS.DEACTIVATED;
  }

  if (content.includes('these tweets are protected') || content.includes("this account's tweets are protected")) {
    return STATUS.PRIVATE;
  }

  // Detect rate limit - page has no profile info and no tweets (just X logo)
  const hasProfile = document.querySelector('[data-testid="UserName"]') !== null;
  const hasTweets = document.querySelector('[data-testid="tweet"]') !== null;
  const hasEmptyIndicator = content.includes("hasn't posted") || content.includes("no posts yet");

  if (!hasProfile && !hasTweets && !hasEmptyIndicator) {
    // Likely rate limited or failed to load - minimal content on page
    if (content.length < 500) {
      return STATUS.RATE_LIMITED;
    }
  }

  return null;
}

function extractProfileInfo() {
  const info = { username: '', display_name: '', bio: '' };

  const userNameEl = document.querySelector('[data-testid="UserName"]');
  if (userNameEl) {
    const fullText = userNameEl.innerText;
    const usernameMatch = fullText.match(/@(\w+)/);
    if (usernameMatch) {
      info.username = usernameMatch[1];
    }
  }

  if (!info.username) {
    const url = window.location.href;
    if (!url.includes('/intent/user')) {
      const match = url.match(/(?:twitter\.com|x\.com)\/([^/?]+)/);
      if (match && !['intent', 'i', 'search', 'home'].includes(match[1])) {
        info.username = match[1];
      }
    }
  }

  const displayNameEl = document.querySelector('[data-testid="UserName"] span span');
  if (displayNameEl) {
    info.display_name = displayNameEl.innerText.trim();
  }

  const bioEl = document.querySelector('[data-testid="UserDescription"]');
  if (bioEl) {
    info.bio = bioEl.innerText.trim();
  }

  return info;
}

function findLatestTweetDate() {
  const tweets = document.querySelectorAll('[data-testid="tweet"]');

  if (tweets.length === 0) {
    const content = document.body.innerText.toLowerCase();
    const emptyIndicators = [
      "hasn't posted",
      "no posts yet",
      "hasn't tweeted",
      "no tweets yet"
    ];
    for (const indicator of emptyIndicators) {
      if (content.includes(indicator)) {
        return { raw: '', parsed: '', neverPosted: true, onlyReposts: false };
      }
    }
    return { raw: '', parsed: '', neverPosted: false, onlyReposts: false };
  }

  let sawRepost = false;

  for (const tweet of tweets) {
    // Skip pinned tweets
    const pinnedIcon = tweet.querySelector('svg[data-testid="icon-pinned"]');
    if (pinnedIcon) continue;

    const socialCtx = tweet.querySelector('[data-testid="socialContext"]');
    const socialCtxText = socialCtx ? socialCtx.innerText.toLowerCase() : '';

    if (socialCtxText.includes('pinned')) {
      continue;
    }

    // Skip reposts/retweets - they show the original tweet's date, not when reposted
    if (socialCtxText.includes('repost') || socialCtxText.includes('retweeted')) {
      sawRepost = true;
      continue;
    }

    const tweetText = tweet.innerText.toLowerCase();
    const firstLine = tweetText.split('\n')[0] || '';
    if (firstLine.includes('pinned')) continue;

    // Use only the FIRST time element to avoid picking up quoted tweet dates
    const timeEl = tweet.querySelector('time');
    if (timeEl) {
      const datetime = timeEl.getAttribute('datetime');
      const rawText = timeEl.innerText.trim();

      if (datetime) {
        const date = new Date(datetime);
        if (!isNaN(date.getTime())) {
          const parsed = date.toISOString().split('T')[0];
          return { raw: rawText, parsed, neverPosted: false, onlyReposts: false };
        }
      }

      if (rawText) {
        const parsed = parseTwitterDate(rawText);
        return { raw: rawText, parsed, neverPosted: false, onlyReposts: false };
      }
    }
  }

  // If we only saw reposts but no original content, mark as active but unknown date
  if (sawRepost) {
    return { raw: '', parsed: '', neverPosted: false, onlyReposts: true };
  }

  return { raw: '', parsed: '', neverPosted: false, onlyReposts: false };
}

function parseTwitterDate(rawDate) {
  if (!rawDate) return '';

  const rawLower = rawDate.toLowerCase().trim();
  const now = new Date();

  if (rawLower.match(/^\d+s$/) || rawLower.match(/^\d+m$/) || rawLower.match(/^\d+h$/)) {
    return formatDate(now);
  }

  const monthMap = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };

  const dateMatch = rawLower.match(/([a-z]{3})\s+(\d{1,2}),?\s*(\d{4})?/);
  if (dateMatch) {
    const [, monthStr, dayStr, yearStr] = dateMatch;
    const month = monthMap[monthStr.slice(0, 3)];
    if (month !== undefined) {
      const day = parseInt(dayStr, 10);
      let year;
      if (yearStr) {
        year = parseInt(yearStr, 10);
      } else {
        year = now.getFullYear();
        if (month > now.getMonth() || (month === now.getMonth() && day > now.getDate())) {
          year -= 1;
        }
      }
      return formatDate(new Date(year, month, day));
    }
  }

  return '';
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function scrapeProfile() {
  const result = {
    profile_url: window.location.href,
    status: '',
    username: '',
    display_name: '',
    bio: '',
    last_activity_raw: '',
    last_activity_date: '',
    scraped_at: new Date().toISOString()
  };

  const specialState = detectPageState();
  if (specialState) {
    result.status = specialState;
    const info = extractProfileInfo();
    result.username = info.username;
    result.display_name = info.display_name;
    result.bio = info.bio;
    return result;
  }

  const info = extractProfileInfo();
  result.username = info.username;
  result.display_name = info.display_name;
  result.bio = info.bio;

  const tweetDate = findLatestTweetDate();
  result.last_activity_raw = tweetDate.raw;
  result.last_activity_date = tweetDate.parsed;

  if (tweetDate.neverPosted) {
    result.status = STATUS.NEVER_POSTED;
  } else if (tweetDate.onlyReposts) {
    result.status = STATUS.ONLY_REPOSTS;
  } else if (tweetDate.raw) {
    result.status = STATUS.ACTIVE;
  } else {
    result.status = STATUS.NEVER_POSTED;
  }

  return result;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'SCRAPE_PROFILE') {
    const result = scrapeProfile();
    sendResponse(result);
  }
  return true;
});
