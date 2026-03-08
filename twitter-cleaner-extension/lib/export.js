export function exportToJSON(results) {
  const data = {};
  for (const result of results) {
    data[result.account_id] = result;
  }
  return JSON.stringify(data, null, 2);
}

export function exportToCSV(results) {
  const headers = [
    'account_id',
    'username',
    'display_name',
    'bio',
    'profile_url',
    'status',
    'last_activity_raw',
    'last_activity_date',
    'scraped_at'
  ];

  const sorted = [...results].sort((a, b) => {
    const dateA = a.last_activity_date || '0000-00-00';
    const dateB = b.last_activity_date || '0000-00-00';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return (a.username || '').localeCompare(b.username || '');
  });

  const rows = [headers.join(',')];

  for (const result of sorted) {
    const row = headers.map(header => {
      const value = result[header] || '';
      if (typeof value === 'string' && (value.includes(',') || value.includes('"') || value.includes('\n'))) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    });
    rows.push(row.join(','));
  }

  return rows.join('\n');
}

export function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
