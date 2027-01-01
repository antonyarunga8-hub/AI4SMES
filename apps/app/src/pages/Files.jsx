import React, { useId, useState } from 'react';
import { ApiError, recordsOf } from '../api.js';
import { Pages, Problem, Section, personName, timeText, useSearch, userId } from '../records.jsx';
import { navigate, useAddress } from '../router.js';
import { Confirm, Field, Link, Loading, Notice, Title, useAction, useLoaded } from '../ui.jsx';

const LONGEST_SIDE = 1600;
const isImage = ({ type }) => type !== 'application/pdf';
export const sizeText = (bytes) => (bytes < 1e6 ? `${Math.ceil(bytes / 1000)} KB` : `${Number((bytes / 1e6).toFixed(1))} MB`);
const facts = (file) => [isImage(file) ? 'Image' : 'PDF', isImage(file) && `${file.width} × ${file.height}`, sizeText(file.size)].filter(Boolean).join(', ');
const plain = (words) => words.replace(/[[\]\s]+/g, ' ').trim();
/** How a text shows a file. */
export const codeFor = (file) => (isImage(file) ? `![${plain(file.description ?? '')}](${file.id})` : `[${plain(file.description ?? '') || plain(file.name) || 'PDF'}](${file.id})`);

/** Draws a picture again, small enough for a web page. What the camera added, such as the place, is not drawn. */
export async function prepare(file, longest = LONGEST_SIDE) {
  if (file.type === 'application/pdf') return file;
  let picture;
  try {
    picture = await createImageBitmap(file);
  } catch {
    throw new ApiError(0, 'NOT_A_FILE');
  }
  const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const pen = canvas.getContext('2d');
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
  let solid = true;
  for (let n = 3; n < data.length && solid; n += 4) solid = data[n] === 255;
  const as = (type) => new Promise((resolve) => { canvas.toBlob(resolve, type, 0.85); });
  // Only a PNG can be transparent. Otherwise the smaller one wins: PNG for drawings, JPEG for photos.
  const made = [await as('image/png'), solid && await as('image/jpeg')].filter(Boolean).sort((a, b) => a.size - b.size);
  if (!made.length) throw new ApiError(0, 'NOT_A_FILE');
  return made[0];
}

/** Adds one file. It is no form of its own, so it can stand inside one. */
function Upload({ business, onAdded, onlyImages }) {
  const id = useId();
  const [round, setRound] = useState(0);
  const [file, setFile] = useState(null);
  const [description, setDescription] = useState('');
  const { busy, error, run } = useAction();
  const send = () => run(async () => {
    if (onlyImages && file.type === 'application/pdf') throw new ApiError(0, 'NOT_AN_IMAGE');
    const data = await prepare(file);
    if (data.size > 5e6) throw new ApiError(0, 'TOO_LARGE');
    const added = await recordsOf(business).addFile(data, { name: file.name.slice(-200), description: description.trim() });
    setFile(null);
    setDescription('');
    setRound(round + 1);
    onAdded(added);
  });
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{onlyImages ? 'New image' : 'New image or PDF'}</label>
        <input key={round} id={id} type="file" accept={onlyImages ? 'image/*' : 'image/*,application/pdf'} className="input text-sm" aria-describedby={`${id}-hint`} onChange={(event) => setFile(event.target.files[0] ?? null)} />
        <p id={`${id}-hint`} className="muted mt-1.5 text-sm">Images are made smaller and lose hidden details, such as where a photo was taken.{!onlyImages && ' A PDF of up to 5 MB stays as it is, including its author’s name.'}</p>
      </div>
      {file && (
        <>
          <Field label="Description of the file" value={description} maxLength={500} autoComplete="off" onChange={(event) => setDescription(event.target.value)} hint={onlyImages ? 'What it shows, for people who cannot see it.' : 'For an image: what it shows, for people who cannot see it. For a PDF: the words of its link.'} />
          <Problem error={error} />
          <button type="button" className="button button-main" disabled={busy} onClick={send}>{busy ? 'One moment…' : 'Add file'}</button>
        </>
      )}
    </div>
  );
}

/** Every file of a business, with a way to add one. `children` draws what can be done with each. */
function Library({ business, onAdded, onlyImages, children }) {
  const { typed, setTyped, words } = useSearch();
  const [page, setPage] = useState(1);
  const records = recordsOf(business);
  const { data, error, reload } = useLoaded(() => records.list('files', { search: words, page, images: onlyImages ? 1 : 0 }), `${business.id}|${words}|${page}`);
  return (
    <div className="space-y-6">
      {business.can.includes('records.write') && <Upload business={business} onlyImages={onlyImages} onAdded={(file) => { setTyped(''); setPage(1); reload(); onAdded?.(file); }} />}
      <Field label="Search files" type="search" value={typed} onChange={(event) => { setTyped(event.target.value); setPage(1); }} />
      <Problem error={error} />
      {!data && !error && <Loading />}
      {data && <p role="status" className="muted text-sm">{data.total ? `${data.total} ${data.total === 1 ? 'file' : 'files'}` : words ? 'Nothing found' : 'No files yet'}. {sizeText(data.used)} of {sizeText(data.storage)} used.</p>}
      {data?.total > 0 && (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {data.items.map((file) => (
            <li key={file.id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              {isImage(file)
                ? <img src={records.fileAddress(file.id)} alt={file.description ?? ''} loading="lazy" className="h-28 w-full rounded-lg bg-slate-100 object-contain dark:bg-slate-800" />
                : <span aria-hidden="true" className="muted flex h-28 items-center justify-center rounded-lg bg-slate-100 font-bold dark:bg-slate-800">PDF</span>}
              <div className="min-w-0 flex-1">
                {children(file)}
                <p className="muted text-sm">{facts(file)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pages {...data} onPage={setPage} />}
    </div>
  );
}

/** Chooses or adds a file while writing. */
export function FilePicker({ business, onlyImages, onChoose }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="button button-plain" onClick={() => setOpen(true)}>{onlyImages ? 'Add an image' : 'Add an image or PDF'}</button>;
  const choose = (file) => { onChoose(file); setOpen(false); };
  return (
    // Enter would send the form around this.
    <div role="group" aria-label="Images and files" className="space-y-4 rounded-xl border border-slate-300 p-4 dark:border-slate-700" onKeyDown={(event) => { if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault(); }}>
      <button type="button" className="button button-plain" onClick={() => setOpen(false)}>Close</button>
      <Library business={business} onlyImages={onlyImages} onAdded={choose}>
        {(file) => <button type="button" className="link min-h-11 w-full break-all text-left text-sm" onClick={() => choose(file)}><span className="sr-only">{onlyImages ? 'Add to the post: ' : 'Add to the text: '}</span>{file.name}</button>}
      </Library>
    </div>
  );
}

/** The images of a post while someone changes it, in the order people will see them. */
export function PostImages({ business, images, onChange }) {
  const swap = (n) => onChange(images.map((image, index) => (index === n - 1 ? images[n] : index === n ? images[n - 1] : image)));
  return (
    <fieldset className="space-y-4">
      <legend className="mb-3 font-bold">Images</legend>
      {images.length > 0 && (
        <ol className="space-y-3">
          {images.map((image, n) => (
            <li key={image.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <img src={recordsOf(business).fileAddress(image.id)} alt={image.description ?? ''} className="h-20 w-20 rounded-lg bg-slate-100 object-contain dark:bg-slate-800" />
              <span className="min-w-0 flex-1 basis-32 break-all text-sm" dir="auto">{image.name}</span>
              <span className="flex flex-wrap gap-2">
                {n > 0 && <button type="button" className="button button-plain" onClick={() => swap(n)}>Move up<span className="sr-only"> {image.name}</span></button>}
                <button type="button" className="button button-plain" onClick={() => onChange(images.filter((other) => other !== image))}>Take out<span className="sr-only"> {image.name}</span></button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {images.length < 10 ? <FilePicker business={business} onlyImages onChoose={(file) => onChange((now) => (now.length >= 10 || now.some(({ id }) => id === file.id) ? now : [...now, file]))} /> : <p className="muted text-sm">A post can have 10 images.</p>}
    </fieldset>
  );
}

export function Files({ business }) {
  return (
    <>
      <p className="mb-4 text-sm"><Link to="/content">Back to content</Link></p>
      <Title intro="Images and PDFs for your texts and posts. Visitors can open one only while a published text shows it.">Images and files</Title>
      <section className="card" aria-label="Files"><Library business={business}>{(file) => <Link to={`/file?id=${file.id}`} className="link inline-block min-h-11 break-all text-sm" dir="auto">{file.name}</Link>}</Library></section>
    </>
  );
}

export function OneFile({ business, user }) {
  const id = useAddress().value('id') ?? '';
  const records = recordsOf(business);
  const { data: file, error } = useLoaded(() => records.one('files', id), id);
  const back = <p className="mb-4 text-sm"><Link to="/files">Back to images and files</Link></p>;
  if (error) return <>{back}<Title>Not available</Title><Problem error={error} /></>;
  if (file?.id !== id) return <Loading />;
  const mayDelete = business.can.includes('content.manage') || (business.can.includes('records.write') && file.createdById === userId(business, user));
  const used = file.usedIn.length + file.posts.length > 0;
  return (
    <>
      {back}
      <Title intro={`${facts(file)}. Added by ${personName(business, file.createdById)}, ${timeText(file.createdAt)}`}>{file.name}</Title>
      <section className="card space-y-4" aria-label="File">
        {isImage(file) && <img src={records.fileAddress(id)} alt={file.description ?? ''} width={file.width} height={file.height} className="h-auto max-w-full rounded-xl" />}
        <p className={file.description ? '' : 'muted'} dir="auto">{file.description ?? 'No description.'}</p>
        <a className="button button-plain" href={records.fileAddress(id)} download={file.name}>Download</a>
      </section>
      <Section title="Used in">
        {used ? <ul className="space-y-2">{file.usedIn.map((text) => <li key={text.id}><Link to={`/content-item?id=${text.id}`}>{text.title}</Link></li>)}{file.posts.map((post) => <li key={post.id}><Link to={`/post?id=${post.id}`}>{post.name}</Link><span className="muted text-sm"> · post</span></li>)}</ul> : <p className="muted">No text or post shows this file.</p>}
      </Section>
      {mayDelete && (
        <div className="mt-6">
          {used
            ? <Notice>To delete this file, first take it out of these texts and posts, and off the website. A post that went out keeps its images.</Notice>
            : <Confirm label="Delete" question={`Delete ${file.name} for good? It cannot be brought back, and earlier versions of texts lose it too.`} yes="Yes, delete it" onYes={async () => { await records.removeFile(id); navigate('/files'); }} />}
        </div>
      )}
    </>
  );
}
