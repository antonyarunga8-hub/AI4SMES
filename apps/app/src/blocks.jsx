import React from 'react';

const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s()]+|[0-9a-f-]{36})\)/;
const IMAGE = /^!\[([^\]\n]*)\]\(([0-9a-f-]{36})\)\s*$/;

/** Text with links, written as [words](https://address), or as [words](id) for a file. Anything else stays exactly as typed. */
function words(text, addressOf) {
  return text.split(new RegExp(LINK, 'g')).reduce((parts, part, n, all) => {
    // Each link gives three parts: the text before it, its words and its address.
    if (n % 3 === 0) parts.push(part);
    if (n % 3 === 1) parts.push(<a key={n} className="link" href={all[n + 1].startsWith('http') ? all[n + 1] : addressOf(all[n + 1])} target="_blank" rel="noopener noreferrer">{part}</a>);
    return parts;
  }, []);
}

/** Splits a text into headings, lists, images and paragraphs. An empty line or anything else ends a paragraph. */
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
    else if (IMAGE.test(line)) { open = null; add('image', line); open = null; }
    else add('paragraph', line);
  }
  return blocks;
}

/** Shows a text as its reader will see it. It never contains HTML, so nothing in it can run. `addressOf` finds a file by its id. */
export const Blocks = ({ text, addressOf }) => (
  <div className="space-y-4">
    {blocksOf(text).map(({ kind, lines }, n) => {
      if (kind === 'heading') return <h3 key={n} dir="auto" className="text-lg font-bold">{words(lines[0], addressOf)}</h3>;
      if (kind === 'image') {
        const [, description, id] = lines[0].match(IMAGE);
        return <img key={n} src={addressOf(id)} alt={description} className="h-auto max-w-full rounded-xl" />;
      }
      if (kind === 'list') return <ul key={n} dir="auto" className="list-disc space-y-1 ps-6">{lines.map((line, i) => <li key={i}>{words(line, addressOf)}</li>)}</ul>;
      return <p key={n} dir="auto" className="whitespace-pre-line">{words(lines.join('\n'), addressOf)}</p>;
    })}
  </div>
);
