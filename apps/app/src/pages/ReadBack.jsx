import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { countryName } from '../regions.js';
import { downloadKinds, errorText } from '../texts.js';
import { Confirm, Field, Link, Notice, useAction } from '../ui.jsx';
import { sizeText } from './Files.jsx';

/** What the server found in the file. It tried everything and took it back again, so this is exactly what will be saved. */
function Found({ found }) {
  const { name, countryCode, currency, counts, size, missing, people, others, switchedOff, address } = found;
  const kinds = Object.entries(counts).filter(([kind]) => downloadKinds[kind]);
  const off = [
    switchedOff.automations > 0 && 'automatic tasks', switchedOff.recurring > 0 && 'recurring invoices', switchedOff.planned > 0 && 'the planned times of texts', switchedOff.website && 'the website'
  ].filter(Boolean);
  return (
    <>
      <p className="break-words text-sm">This is a download of <strong>{name}</strong>. This business will take over its country and currency: {countryName(countryCode)}, {currency}.</p>
      {kinds.length ? (
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
          {kinds.map(([kind, n]) => <div key={kind} className="contents"><dt>{downloadKinds[kind]}</dt><dd className="text-right tabular-nums">{n}</dd></div>)}
        </dl>
      ) : <p className="text-sm">It has no records.</p>}
      <ul className="muted list-disc space-y-1 pl-5 text-sm">
        {size > 0 && <li>Images and documents take up {sizeText(size)}.</li>}
        {missing > 0 && <li>{missing === 1 ? 'One file was' : `${missing} files were`} deleted while the download was made, and cannot come back.</li>}
        {off.length > 0 && <li>Nothing starts by itself. Switched off until you switch it on again: {off.join(', ')}.</li>}
        {address.is && address.is !== address.was && <li>Another website has the address {address.was}, so this one gets {address.is}. You can change it.</li>}
        {people > 0 && <li>{people === 1 ? 'One person in it is' : `${people} people in it are`} already a member here. What they did stays with their name.</li>}
        <li>The old activity log stays in the file. It is not added to the log here.</li>
      </ul>
      {others.length > 0 && <Notice>Not a member here yet: {others.join(', ')}. What they did and their open tasks would show “A former member”. To keep their names, <Link to="/members">invite them</Link> with the same email address, and read the file after they joined.</Notice>}
    </>
  );
}

/** Reads a download of a business back into this one, as long as it is still empty. */
export default function ReadBack({ business, onChange }) {
  const [file, setFile] = useState(null);
  const [found, setFound] = useState(null);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  const records = recordsOf(business);
  const open = (event) => {
    const picked = event.target.files[0];
    setFile(null);
    setFound(null);
    if (!picked) return;
    run(async () => {
      // Asked first, because a large file should not travel in vain.
      const { largest } = await records.mayReadBack();
      if (picked.size > largest) throw { code: 'DOWNLOAD_TOO_LARGE' };
      setFound(await records.tryReadBack(picked));
      setFile(picked);
    });
  };
  const save = async () => {
    await records.readBack(file);
    setDone(true);
    await onChange();
  };
  return (
    <section className="card mt-6 max-w-xl space-y-4" aria-label="Read a download back in">
      <h2 className="text-lg font-bold">Read a download back in</h2>
      {done ? <Notice>Everything from the file is here now. <Link to="/">Go to the overview</Link></Notice> : (
        <>
          <p className="text-sm">For a new business that is still empty, for example on a new server. Choose the zip file from “Download everything” as it was saved. You see what is in it before anything is saved.</p>
          <Field label="Zip file" type="file" accept=".zip,application/zip" onChange={open} disabled={busy} />
          {busy && <p role="status" className="muted text-sm">Sending and checking the file. A large one can take several minutes, so leave this page open.</p>}
          {error && <Notice kind="error">{errorText(error)}</Notice>}
          {found && file && (
            <>
              <Found found={found} />
              <Confirm key={file.name + file.lastModified} label="Read it in" question={`Save all of this in ${business.name}? It cannot be taken back in one step, and only works once.`} yes="Yes, read it in" onYes={save} />
            </>
          )}
        </>
      )}
    </section>
  );
}
