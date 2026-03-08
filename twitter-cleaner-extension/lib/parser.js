export function parseFollowingJs(content) {
  const jsonMatch = content.match(/=\s*(\[[\s\S]*\])\s*$/);
  if (!jsonMatch) {
    throw new Error('Could not parse following.js: invalid format');
  }

  const data = JSON.parse(jsonMatch[1]);

  return data.map(item => ({
    account_id: item.following.accountId,
    user_link: item.following.userLink
  }));
}

export function parseTwitterDate(rawDate, referenceDate = new Date()) {
  if (!rawDate) return '';

  const rawLower = rawDate.toLowerCase().trim();

  if (rawLower.match(/^\d+s$/)) {
    return formatDate(referenceDate);
  }

  if (rawLower.match(/^\d+m$/)) {
    return formatDate(referenceDate);
  }

  if (rawLower.match(/^\d+h$/)) {
    return formatDate(referenceDate);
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
        year = referenceDate.getFullYear();
        if (month > referenceDate.getMonth()) {
          year -= 1;
        } else if (month === referenceDate.getMonth() && day > referenceDate.getDate()) {
          year -= 1;
        }
      }
      const date = new Date(year, month, day);
      if (!isNaN(date.getTime())) {
        return formatDate(date);
      }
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
