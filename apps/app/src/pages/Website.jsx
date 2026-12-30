import React, { useState } from 'react';
import { recordsOf } from '../api.js';
import { Columns, Problem } from '../records.jsx';
import { languages } from '../regions.js';
import { Confirm, Field, Form, Link, Loading, Notice, Title, useLoaded } from '../ui.jsx';

/** Letters from a to z, for a first suggestion. */
const suggest = (name) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '');

export function Website({ business }) {
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(async () => {
    const [{ site, published }, pages] = await Promise.all([records.site(), records.list('content', { kind: 'page' })]);
    return { site, published, pages: pages.items };
  }, business.id);
  const [saved, setSaved] = useState(false);
  const site = data?.site;
  const save = async (values) => { setSaved(false); await records.saveSite({ online: false, ...values, updatedAt: site?.updatedAt }); reload(); };
  const keep = () => ({ address: site.address, name: site.name, description: site.description, language: site.language, homeId: site.homeId });
  return (
    <>
      <p className="mb-4 text-sm"><Link to="/content">Back to content</Link></p>
      <Title intro="A public website with the texts you publish. Anyone with its address can read it.">Website</Title>
      <Problem error={error} />
      {!data && !error && <Loading />}
      {data && (
        <div className="space-y-6">
          {site && (
            <section className="card space-y-4" aria-label="Status">
              {site.online
                ? <Notice>Your website is open: <a className="link break-all" href={`/site/${site.address}`} target="_blank" rel="noopener">{window.location.origin}/site/{site.address}</a></Notice>
                : <Notice>Your website is closed. Nobody can read it.</Notice>}
              <p className="text-sm">{data.published === 0 ? 'Nothing is published yet.' : `${data.published} ${data.published === 1 ? 'text is' : 'texts are'} published${site.online ? '' : ', and will be readable again when you open it'}.`}</p>
              {site.online
                ? <Confirm key="close" label="Close the website" question="Close the website? All its pages stop working at once. You can open it again." yes="Yes, close it" onYes={() => save({ ...keep(), online: false })} />
                : <Confirm key="open" label="Open the website" question={`Open the website? Everyone with its address can read ${data.published ? 'what is published' : 'its name and description'}.`} yes="Yes, open it" onYes={() => save({ ...keep(), online: true })} />}
            </section>
          )}
          <section className="card" aria-label="Settings">
            <Form key={site?.updatedAt} button={site ? 'Save' : 'Set up the website'} onSend={async (values) => { await save({ ...values, online: site?.online ?? false }); setSaved(true); }}>
              <Columns>
                <Field label="Name" name="name" maxLength={100} defaultValue={site?.name ?? business.name} autoComplete="off" required />
                <Field label="Address" name="address" minLength={3} maxLength={50} defaultValue={site?.address ?? suggest(business.name)} autoComplete="off" autoCapitalize="none" spellCheck={false} required hint={site ? 'If you change it, links to the old address stop working.' : `It comes after ${window.location.origin}/site/`} />
                <Field label="Description" name="description" multiline maxLength={500} defaultValue={site?.description ?? ''} hint="One or two sentences. Visitors and search engines see them." />
                <Field label="Language" name="language" options={languages} choose="Choose a language" defaultValue={site?.language ?? ''} required hint="The language of your texts. Words such as “Articles” around them are English for now." />
                <Field label="First page" name="homeId" options={data.pages.map(({ id, title }) => ({ value: id, label: title }))} choose="Name, description and new articles" defaultValue={site?.homeId ?? ''} hint="Visitors see it first, once it is published." />
              </Columns>
            </Form>
            {saved && <div className="mt-4"><Notice>Saved.</Notice></div>}
          </section>
        </div>
      )}
    </>
  );
}
