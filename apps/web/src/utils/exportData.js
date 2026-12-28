const PREFIX = 'ai4smes_';

/**
 * Everything this app has stored in the browser. Each value is the stored string,
 * unmodified, so nothing (including damaged data and its backups) is lost or converted.
 * Amounts carry no currency: an importer must ask the user, never assume one.
 */
export function buildDataExport() {
  const data = {};
  for (const key of Object.keys(localStorage).sort()) {
    if (key.startsWith(PREFIX)) data[key] = localStorage.getItem(key);
  }
  return {
    format: 'ai4smes-browser-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    origin: window.location.origin,
    data
  };
}

export function downloadDataExport() {
  const contents = buildDataExport();
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(contents, null, 2)], { type: 'application/json' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `ai4smes_backup_${contents.exportedAt.split('T')[0]}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
