import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { readCsv } from '../csv.js';
import { Columns, Problem } from '../records.jsx';
import { countries, countryName } from '../regions.js';
import { labels } from '../texts.js';
import { Field, Link, Notice, Title, useAction } from '../ui.jsx';

const MOST_ROWS = 1000;
const LARGEST_FILE = 5_000_000;
const LARGEST_LIST = 1_000_000;
const SHOWN = 50;

/** For each field, the column names that usually mean it. The first one found is suggested. */
const KINDS = {
  companies: {
    one: 'company', many: 'companies', screen: '/company',
    fields: {
      name: ['name', 'companyname', 'company', 'business', 'businessname', 'organization', 'organisation', 'organizationname', 'customer', 'customername', 'client', 'account', 'accountname'],
      email: ['email', 'emailaddress', 'mail', 'email1value'],
      phone: ['phone', 'phonenumber', 'telephone', 'tel', 'mobile', 'mobilephone', 'phone1value'],
      website: ['website', 'web', 'url', 'homepage'],
      city: ['city', 'town', 'location'],
      countryCode: ['country', 'countrycode']
    }
  },
  contacts: {
    one: 'contact', many: 'contacts', screen: '/contact',
    fields: {
      name: ['name', 'fullname', 'contact', 'contactname', 'displayname', 'firstname', 'givenname'],
      lastName: ['lastname', 'surname', 'familyname'],
      email: ['email', 'emailaddress', 'mail', 'email1value'],
      phone: ['phone', 'phonenumber', 'mobile', 'mobilephone', 'telephone', 'tel', 'phone1value'],
      company: ['company', 'companyname', 'organization', 'organisation', 'organizationname', 'business'],
      jobTitle: ['jobtitle', 'title', 'position', 'role'],
      source: ['source', 'leadsource']
    }
  }
};
const fieldLabels = { ...labels, name: 'Name', company: 'Company', lastName: 'Last name' };
const count = (n, { one, many }) => `${n} ${n === 1 ? one : many}`;
const lines = (n) => `${n} ${n === 1 ? 'line' : 'lines'}`;

const codes = new Map(countries.flatMap(({ value, label }) => [[value.toLowerCase(), value], [label.toLowerCase(), value]]));
const codeOf = (country) => codes.get(country.toLowerCase()) ?? country;

/** The column for each field, guessed from the names. A full name needs no last name. */
function guess(columns, fields) {
  const plain = columns.map((name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
  const chosen = Object.fromEntries(Object.entries(fields).map(([field, names]) => {
    const found = names.map((name) => plain.indexOf(name)).find((n) => n >= 0);
    return [field, found === undefined ? '' : String(found)];
  }));
  if (chosen.lastName && !['firstname', 'givenname'].includes(plain[chosen.name])) chosen.lastName = '';
  return chosen;
}

/** One line of the file as the record it would become. */
function recordOf(cells, chosen) {
  const given = Object.fromEntries(Object.entries(chosen).map(([field, column]) => [field, column === '' ? '' : cells[column] ?? '']));
  const { lastName, ...record } = given;
  if (lastName) record.name = `${record.name} ${lastName}`.trim();
  if (record.countryCode) record.countryCode = codeOf(record.countryCode);
  return record;
}

const describe = (record) => Object.entries(record).filter(([field, value]) => value && field !== 'name').map(([field, value]) => (field === 'countryCode' ? countryName(value) : value)).join(' · ');

function Lines({ title, about, items, children, open = true }) {
  if (!items.length) return null;
  return (
    <details open={open} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <summary className="cursor-pointer font-bold">{title} ({items.length})</summary>
      {about && <p className="muted mt-1 text-sm">{about}</p>}
      <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
        {items.slice(0, SHOWN).map((item) => <li key={item.line} className="break-words py-2 text-sm">{children(item)}</li>)}
      </ul>
      {items.length > SHOWN && <p className="muted mt-2 text-sm">And {items.length - SHOWN} more.</p>}
    </details>
  );
}

/** Adds companies or contacts from a CSV file: choose the file, match the columns, check, then save. */
export function ImportList({ kind, business }) {
  const what = KINDS[kind];
  const back = `/customers?show=${kind}`;
  const [file, setFile] = useState(null);
  const [chosen, setChosen] = useState({});
  const [checked, setChecked] = useState(null);
  const [partly, setPartly] = useState(false);
  const [result, setResult] = useState(null);
  const { busy, error, run } = useAction();
  const records = recordsOf(business);

  const open = (event) => {
    const picked = event.target.files[0];
    if (!picked) return;
    setFile(null);
    setChecked(null);
    setResult(null);
    run(async () => {
      if (picked.size > LARGEST_FILE) throw { code: 'LIST_TOO_LARGE' };
      const content = readCsv(await picked.arrayBuffer());
      setFile(content);
      if (!content.problem) setChosen(guess(content.columns, what.fields));
    });
  };
  const check = () => run(async () => {
    const rows = file.rows.map(({ line, cells }) => ({ line, record: recordOf(cells, chosen) }));
    const sent = rows.map(({ record }) => record);
    if (JSON.stringify({ rows: sent }).length * 3 > LARGEST_LIST && new Blob([JSON.stringify({ rows: sent })]).size > LARGEST_LIST) throw { code: 'LIST_TOO_LARGE' };
    const { items } = await records.checkList(kind, sent);
    setPartly(false);
    setChecked(rows.map((row, n) => ({ ...row, ...items[n] })));
  });
  const fresh = checked?.filter(({ problems, same }) => !problems.length && !same) ?? [];
  const same = checked?.filter((row) => row.same && !row.problems.includes('name')) ?? [];
  const wrong = checked?.filter((row) => row.problems.length && !row.same) ?? [];
  const usable = wrong.filter(({ problems }) => !problems.includes('name'));
  const adding = partly ? [...fresh, ...usable].sort((a, b) => a.line - b.line) : fresh;
  const save = () => run(async () => {
    const rows = adding.map(({ record, problems }) => ({ ...record, ...Object.fromEntries(problems.map((field) => [field, ''])) }));
    setResult(await records.importList(kind, rows));
  });
  const unused = file?.columns?.filter((_, n) => !Object.values(chosen).includes(String(n))) ?? [];

  return (
    <>
      <p className="mb-4 text-sm"><Link to={back}>Back to {what.many}</Link></p>
      <Title intro="You see what would be added before anything is saved.">{`Import ${what.many} from a CSV file`}</Title>
      <section className="card max-w-3xl space-y-5">
        <p className="text-sm">Every spreadsheet app and most customer lists can save a CSV file. The first line must hold the names of the columns. At most {MOST_ROWS} {what.many} fit in one file.{kind === 'contacts' && ' Companies that are not here yet are added with their name.'}</p>
        <Field label="CSV file" type="file" accept=".csv,.txt,.tsv,text/csv" onChange={open} disabled={busy} />
        {file?.problem && <Notice kind="error">{file.problem}</Notice>}
        {file?.rows?.length > MOST_ROWS && <Notice kind="error">This file has {lines(file.rows.length)} with {what.many}. At most {MOST_ROWS} fit at a time. Split it into smaller files, each with the line of column names.</Notice>}
        {file?.rows && file.rows.length <= MOST_ROWS && !result && (
          <section aria-label="Columns" className="space-y-4">
            <div>
              <h2 className="font-bold">Which column is which?</h2>
              <p className="muted text-sm">The file has {lines(file.rows.length)} with {what.many}. The first value of each column is shown.</p>
            </div>
            <Columns>
              {Object.keys(what.fields).map((field) => (
                <Field key={field} label={fieldLabels[field]} choose="Not in the file" value={chosen[field]} disabled={busy}
                  options={file.columns.map((name, n) => ({ value: String(n), label: `${name}: ${(file.rows.find(({ cells }) => cells[n])?.cells[n] ?? 'empty').slice(0, 40)}` }))}
                  hint={{ lastName: 'Added after the name.', countryCode: 'A name in English, or two letters such as KE.' }[field]}
                  onChange={(event) => { setChosen({ ...chosen, [field]: event.target.value }); setChecked(null); }} />
              ))}
            </Columns>
            {unused.length > 0 && <p className="break-words text-sm">Left out: {unused.join(', ')}.</p>}
            {!checked && <button type="button" className="button button-main" disabled={busy || !chosen.name} onClick={check}>{busy ? 'One moment…' : 'Check the list'}</button>}
            {!chosen.name && <p className="text-sm">Choose the column with the name first.</p>}
          </section>
        )}
        {checked && !result && (
          <section aria-label="Result of the check" className="space-y-4">
            <div role="status">
              <h2 className="font-bold">Nothing is saved yet</h2>
              <p className="text-sm">{count(fresh.length, what)} can be added. {same.length > 0 && `${lines(same.length)} ${same.length === 1 ? 'is' : 'are'} already here or twice in the file. `}{wrong.length > 0 && `${lines(wrong.length)} ${wrong.length === 1 ? 'has' : 'have'} something that cannot be used.`}</p>
            </div>
            <Lines title="Something cannot be used" items={wrong} about="Correct the file and choose it again, or decide below.">
              {({ line, record, problems }) => <><span className="font-semibold">Line {line}{record.name && `: ${record.name}`}</span>{problems.map((field) => <span key={field} className="block">{record[field] ? `${fieldLabels[field]}: “${record[field]}”` : `${fieldLabels[field]} is missing. It cannot be added.`}</span>)}</>}
            </Lines>
            <Lines title="Already here, and skipped" items={same} about="The saved records stay as they are.">
              {({ line, record, same: { id, name, row } }) => <><span className="font-semibold">Line {line}: {record.name}</span><span className="block">{id ? <>Same as <Link to={`${what.screen}?id=${id}`}>{name}</Link></> : `Same as line ${checked[row].line}`}</span></>}
            </Lines>
            <Lines title="New" items={fresh} open={fresh.length <= 10}>
              {({ record }) => <><span className="font-semibold">{record.name}</span><span className="muted block">{describe(record)}</span></>}
            </Lines>
            {usable.length > 0 && <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={partly} onChange={(event) => setPartly(event.target.checked)} />Also add {usable.length === 1 ? 'the line' : `the ${usable.length} lines`} with something that cannot be used, and leave those values out</label>}
            {adding.length > 0 && <button type="button" className="button button-main" disabled={busy} onClick={save}>{busy ? 'One moment…' : `Add ${count(adding.length, what)} to ${business.name}`}</button>}
          </section>
        )}
        {error && <><Problem error={error} />{checked && <p className="text-sm">You can safely try again. What was already added is skipped.</p>}</>}
        {result && (
          <Notice>
            {result.added === 1 ? `1 ${what.one} was` : `${result.added} ${what.many} were`} added.
            {result.companies > 0 && ` ${result.companies === 1 ? '1 new company was' : `${result.companies} new companies were`} added for them.`}
            {result.skipped > 0 && ` ${result.skipped} ${result.skipped === 1 ? 'was' : 'were'} already here or twice in the list, and skipped.`} <Link to={back}>See your {what.many}</Link>
          </Notice>
        )}
      </section>
    </>
  );
}
