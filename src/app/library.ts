// Songs: the library menu (recent files, demos, your samples folder), opening files, drag and drop.
import * as alphaTab from '@coderline/alphatab';
import localSamples from '../localSamples';
import { PracticeLog } from '../practiceLog';
import { addRecent, listRecent, loadMeta } from '../storage';
import { toast } from '../toast';
import { $, api, app, closePopups, escapeHtml, ICONS, type Score, setLoading, state } from './ctx';
import { setPractice } from './exercise';
import { openScales } from './fretboardPanel';

type LibraryEntry = { name: string; url: string };

const entries = (files: Record<string, string>): LibraryEntry[] =>
  Object.entries(files)
    .map(([path, url]) => ({ name: decodeURIComponent(path.split('/').pop()!), url }))
    .sort((a, b) => a.name.localeCompare(b.name));

// Demos are public-domain melodies and original exercises (see demos/src), so they ship.
const demos = entries(
  import.meta.glob('/demos/*.gp', { query: '?url', import: 'default', eager: true }) as Record<string, string>,
);

// Your own files in /samples may be copyrighted: listed in local development only (empty in a build).
const samples = entries(localSamples);

export const library = [...demos, ...samples];

const sampleLabel = 'Your samples folder';

function libraryItem(name: string, onOpen: () => void, when = '') {
  const b = document.createElement('button');
  b.className = 'menu-item lib-item';
  const ext = name.split('.').pop()!;
  // Once a song has been opened we know its real title, artist and size.
  const meta = loadMeta()[name];
  const title = meta?.title || name.replace(/\.[^.]+$/, '');
  const practised = meta ? Math.round(PracticeLog.totalFor(meta.key) / 60000) : 0;
  const details = [meta?.artist, meta ? `${meta.tracks} track${meta.tracks === 1 ? '' : 's'} · ${meta.bars} bars` : '', practised ? `${practised} min practised` : '']
    .filter(Boolean)
    .join(' · ');
  b.innerHTML = `<span class="ext">${escapeHtml(ext)}</span><span class="mi-text"><span class="mi-name"></span>${details ? `<span class="mi-sub"></span>` : ''}</span>${when ? `<span class="mi-meta">${when}</span>` : ''}`;
  b.querySelector('.mi-name')!.textContent = title;
  if (details) b.querySelector('.mi-sub')!.textContent = details;
  b.title = name;
  b.dataset.search = `${name} ${title} ${meta?.artist ?? ''}`.toLowerCase();
  b.onclick = () => {
    closePopups();
    onOpen();
  };
  return b;
}

function addSearch(host: HTMLElement) {
  const box = document.createElement('input');
  box.type = 'search';
  box.className = 'lib-search';
  box.placeholder = 'Search songs…';
  box.setAttribute('aria-label', 'Search songs');
  box.oninput = () => {
    const q = box.value.trim().toLowerCase();
    for (const item of host.querySelectorAll<HTMLElement>('.lib-item')) item.hidden = !!q && !item.dataset.search!.includes(q);
  };
  box.onkeydown = (e) => {
    if (e.key === 'Enter') host.querySelector<HTMLElement>('.lib-item:not([hidden])')?.click();
  };
  host.prepend(box);
  requestAnimationFrame(() => box.focus());
}

/** The Exercises entry: opens the dialog that writes exercises and backing tracks as songs. */
function practiceItem() {
  const b = document.createElement('button');
  b.className = 'menu-item lib-item practice-item';
  b.innerHTML = `<span class="ext">${ICONS.note}</span><span class="mi-text"><span class="mi-name">Exercises…</span><span class="mi-sub">Backing tracks, scales, licks, a daily routine</span></span>`;
  b.dataset.search = 'practice exercises chords progression backing track scale workout licks call and response target notes chord tones one-minute changes improv routine';
  b.onclick = () => {
    closePopups();
    setPractice(true);
  };
  return b;
}

export async function renderLibrary() {
  const host = $('libraryMenu');
  const recent = await listRecent();
  host.replaceChildren();
  host.insertAdjacentHTML('beforeend', '<div class="menu-label">Practice</div>');
  host.append(practiceItem(), scalesItem());
  if (recent.length) {
    host.insertAdjacentHTML('beforeend', '<div class="menu-label">Recent</div>');
    for (const r of recent) host.append(libraryItem(r.name, () => loadBytes(r.bytes, r.name), relTime(r.openedAt)));
  }
  host.insertAdjacentHTML('beforeend', '<div class="menu-label">Demo songs</div>');
  for (const e of demos) host.append(libraryItem(e.name, () => loadUrl(e.url, e.name)));
  if (import.meta.env.DEV) {
    host.insertAdjacentHTML('beforeend', `<div class="menu-label">${sampleLabel}</div>`);
    if (!samples.length) host.insertAdjacentHTML('beforeend', '<div class="menu-empty">No files in /samples yet.</div>');
    for (const e of samples) host.append(libraryItem(e.name, () => loadUrl(e.url, e.name)));
  }
  if (recent.length + library.length > 6) addSearch(host);
}

function relTime(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

/** The fretboard on its own: scales and their shapes, and the find-the-note drill (roadmap #5, #7). */
function scalesItem() {
  const b = document.createElement('button');
  b.className = 'menu-item lib-item scales-item';
  b.dataset.search = 'fretboard scales pentatonic caged shapes find the note';
  b.innerHTML = `<span class="ext">${ICONS.guitar}</span><span class="mi-text"><span class="mi-name">Fretboard and scales</span><span class="mi-sub">Pentatonic boxes, CAGED shapes, find the note</span></span>`;
  b.onclick = () => {
    closePopups();
    openScales();
  };
  return b;
}

async function renderEmptyList() {
  const host = $('emptySamples');
  const recent = await listRecent();
  host.replaceChildren();
  if (recent.length) {
    host.insertAdjacentHTML('beforeend', '<div class="menu-label">Pick up where you left off</div>');
    for (const r of recent.slice(0, 4)) host.append(libraryItem(r.name, () => loadBytes(r.bytes, r.name), relTime(r.openedAt)));
  }
  host.insertAdjacentHTML('beforeend', '<div class="menu-label">Practice without a tab</div>');
  host.append(practiceItem(), scalesItem());
  for (const [label, list] of [['Demo songs', demos], [sampleLabel, samples]] as const) {
    if (!list.length) continue;
    host.insertAdjacentHTML('beforeend', `<div class="menu-label">${label}</div>`);
    for (const e of list) host.append(libraryItem(e.name, () => loadUrl(e.url, e.name)));
  }
}

export async function loadUrl(url: string, name: string) {
  setLoading(`Loading ${name}…`);
  const buf = await fetch(url).then((r) => r.arrayBuffer());
  loadBytes(new Uint8Array(buf), name);
}

// alphaTab engraves in a worker; if a new song is loaded mid-engraving, the old render's results
// arrive afterwards and reference beats that no longer exist (it throws). So a load waits until
// the current engraving has finished (or a safety timeout), and only the latest request runs.
export const engraving = { busy: false, since: 0, queued: null as (() => void) | null, timer: 0 };

function whenEngravingIdle(run: () => void) {
  clearTimeout(engraving.timer);
  if (!engraving.busy || performance.now() - engraving.since > 6000) {
    engraving.queued = null;
    run();
    return;
  }
  engraving.queued = run;
  engraving.timer = window.setTimeout(() => whenEngravingIdle(run), 250);
}

export function loadBytes(bytes: Uint8Array, name: string, remember = false) {
  setLoading(`Reading ${name}…`);
  whenEngravingIdle(() => open(bytes, name, remember));
}

/** Open a score the app wrote itself (a practice exercise), the same way as a file. */
export function loadScore(score: Score, name: string) {
  setLoading(`Writing ${name}…`);
  whenEngravingIdle(() => open(score, name, false));
}

function open(data: Uint8Array | Score, name: string, remember: boolean) {
  state.fileName = name;
  setLoading(`Reading ${name}…`);
  api.stop();
  // The old song's loop names its beats: drawn on the new song it would point at nothing. alphaTab
  // 1.8.4 keeps the highlighted beats after clearPlaybackRangeHighlight() and draws them again after
  // the next render (a `realBounds` crash), so forget them too.
  api.clearPlaybackRangeHighlight();
  api.playbackRange = null;
  Object.assign(api, { _selectionStart: undefined, _selectionEnd: undefined });
  api.settings.notation.elements.set(alphaTab.NotationElement.GuitarTuning, true);
  api.updateSettings();
  try {
    if (!api.load(data)) throw new Error('Unsupported file');
    if (remember && data instanceof Uint8Array) addRecent(name, data);
  } catch (err) {
    setLoading(null);
    toast(`Could not open ${name}: ${(err as Error).message}`, { ms: 4000 });
  }
}

const openPicker = () => $<HTMLInputElement>('fileInput').click();

let dragDepth = 0;

export function init() {
  renderEmptyList();

  $('openBtn').onclick = openPicker;

  $('emptyOpen').onclick = openPicker;

  $<HTMLInputElement>('fileInput').onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) loadBytes(new Uint8Array(await file.arrayBuffer()), file.name, true);
    (e.target as HTMLInputElement).value = '';
  };

  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    app.classList.add('dragging');
  });

  window.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) app.classList.remove('dragging');
  });

  window.addEventListener('dragover', (e) => e.preventDefault());

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    app.classList.remove('dragging');
    const file = e.dataTransfer?.files?.[0];
    if (file) loadBytes(new Uint8Array(await file.arrayBuffer()), file.name, true);
  });
}
