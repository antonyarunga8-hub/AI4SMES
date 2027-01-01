// Reads a CSV file in the browser. Nothing is sent from here.

/** The text of a file. Older versions of Excel do not save UTF-8. */
function decode(bytes) {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Splits text into lines of cells, or returns null if a quoted cell never ends. */
function split(text, separator) {
  const lines = [];
  let cells = [];
  let cell = '';
  let quoted = false;
  const endLine = () => { lines.push([...cells, cell]); cells = []; cell = ''; };
  for (let n = 0; n < text.length; n += 1) {
    const sign = text[n];
    if (quoted) {
      if (sign !== '"') cell += sign;
      else if (text[n + 1] === '"') { cell += '"'; n += 1; } else quoted = false;
    } else if (sign === '"' && !cell.trim()) { cell = ''; quoted = true; } else if (sign === separator) { cells.push(cell); cell = ''; } else if (sign === '\n' || sign === '\r') {
      if (sign === '\r' && text[n + 1] === '\n') n += 1;
      endLine();
    } else cell += sign;
  }
  if (quoted) return null;
  if (cell || cells.length) endLine();
  return lines;
}

// A spreadsheet gets ' before some texts so that it does not run them. It is not part of the text.
const clean = (cell) => cell.replace(/\s+/g, ' ').trim().replace(/^'(?=[=+\-@])/, '');

/**
 * The column names and rows of a file: { columns, rows: [{ line, cells }] }, or { problem }.
 * `line` counts as a spreadsheet does, with the column names in line 1.
 */
export function readCsv(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return { problem: 'This is a spreadsheet, not a CSV file. Open it in your spreadsheet app and save it as CSV first.' };
  let text = decode(bytes);
  if (text.includes('\0')) return { problem: 'This is not a CSV file. Nothing was read or saved.' };
  const named = /^sep=(.)\r?\n/i.exec(text);
  if (named) text = text.slice(named[0].length);
  const first = text.split(/[\r\n]/, 1)[0].replace(/"[^"]*"/g, '');
  const separator = named?.[1] ?? [',', ';', '\t'].reduce((best, sign) => (first.split(sign).length > first.split(best).length ? sign : best));
  const lines = split(text, separator);
  if (!lines) return { problem: 'A quotation mark in this file is never closed, so it cannot be read safely. Save it again from your spreadsheet app.' };
  const [header = [], ...rest] = lines.map((cells) => cells.map(clean));
  const rows = rest.map((cells, n) => ({ line: n + 2, cells })).filter(({ cells }) => cells.some(Boolean));
  if (!header.some(Boolean) || !rows.length) return { problem: 'There is nothing to import. The first line must hold the column names, and the lines below it the records.' };
  const shifted = rows.find(({ cells }) => cells.slice(header.length).some(Boolean));
  if (shifted) return { problem: `Line ${shifted.line} has more cells than there are column names, so its values may be in the wrong place. Correct the file first.` };
  return { columns: header.map((name, n) => name || `Column ${n + 1}`), rows };
}
