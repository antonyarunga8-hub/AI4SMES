import React from 'react';

const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s()]+)\)/;

/** Text with links, written as [words](https://address). Anything else stays exactly as typed. */
function words(text) {
  return text.split(new RegExp(LINK, 'g')).reduce((parts, part, n, all) => {
    // Each link gives three parts: the text before it, its words and its address.
    if (n % 3 === 0) parts.push(part);
    if (n % 3 === 1) parts.push(<a key={n} className="link" href={all[n + 1]} target="_blank" rel="noopener noreferrer">{part}</a>);
    return parts;
  }, []);
}

/** Splits a text into headings, lists and paragraphs. An empty line, a heading or a list ends a paragraph. */
export function blocksOf(text) {
  const blocks = [];
  let open = null;
  const add = (kind, line) => {
    if (open?.kind !== kind) blocks.push(open = { kind, lines: [] });
    open.lines.push(line);
  };
  for (const line of text.split('\n')) {
    if (!line.trim()) open = null;
    else if (/^## /.test(line)) { open = null; add('heading', line.slice(3)); open = null; } else if (/^- /.test(line)) add('list', line.slice(2));
    else add('paragraph', line);
  }
  return blocks;
}

/** Shows a text as its reader will see it. It never contains HTML, so nothing in it can run. */
export const Blocks = ({ text }) => (
  <div className="space-y-4">
    {blocksOf(text).map(({ kind, lines }, n) => {
      if (kind === 'heading') return <h3 key={n} dir="auto" className="text-lg font-bold">{words(lines[0])}</h3>;
      if (kind === 'list') return <ul key={n} dir="auto" className="list-disc space-y-1 ps-6">{lines.map((line, i) => <li key={i}>{words(line)}</li>)}</ul>;
      return <p key={n} dir="auto" className="whitespace-pre-line">{words(lines.join('\n'))}</p>;
    })}
  </div>
);
