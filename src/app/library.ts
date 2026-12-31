// Songs: the Songs panel and the start screen's list (recent files, demos, your samples folder), opening files, drag and drop.
import * as alphaTab from '@coderline/alphatab';
import localSamples from '../localSamples';
import { PracticeLog } from '../practiceLog';
import { addRecent, listRecent, loadMeta } from '../storage';
import { toast } from '../toast';
import { $, api, app, closePopups, ICONS, type Score, setLoading, state } from './ctx';
import { setPractice } from './exercise';
import { openScales } from './fretboardPanel';
import { leaveSongs } from './view';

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

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** One line of the Songs list: a picture, a name, details under it and perhaps something at the right. */
function item(icon: string, name: string, details: string, right = '') {
  const b = document.createElement('button');
  b.className = 'menu-item lib-item';
  b.innerHTML = `<span class="tile">${icon}</span><span class="mi-text"><span class="mi-name"></span>${details ? '<span class="mi-sub"></span>' : ''}</span>${right ? `<span class="mi-meta">${right}</span>` : ''}`;
  b.querySelector('.mi-name')!.textContent = name;
  if (details) b.querySelector('.mi-sub')!.textContent = details;
  return b;
}

/** Put the lists away once something in them was picked. */
function picked() {
  closePopups();
  leaveSongs();
}

/** Who the demo songs are by, before they've been opened once. */
const DEMO_BY: Record<string, string> = { 'Greensleeves.gp': 'Traditional', 'Ode to Joy.gp': 'Ludwig van Beethoven', 'Drop D Groove.gp': 'Tab Trainer' };

function libraryItem(name: string, onOpen: () => void, when = '') {
  // Once a song has been opened we know its real title, artist and size.
  const meta = loadMeta()[name];
  const title = meta?.title || name.replace(/\.[^.]+$/, '');
  const practised = meta ? Math.round(PracticeLog.totalFor(meta.key) / 60000) : 0;
  const details = [meta ? meta.artist : DEMO_BY[name], meta ? `${plural(meta.tracks, 'track')}, ${plural(meta.bars, 'bar')}` : ''].filter(Boolean).join(', ');
  const time = practised >= 60 ? `${Math.floor(practised / 60)} h ${practised % 60} min` : `${practised} min`;
  const b = item(ICONS.note, title, details, practised ? time : when);
  if (practised) b.querySelector<HTMLElement>('.mi-meta')!.title = `Practised for ${time}`;
  b.title = name;
  b.dataset.search = `${name} ${title} ${meta?.artist ?? ''}`.toLowerCase();
  if (api.score && name === state.fileName) {
    b.classList.add('current');
    b.setAttribute('aria-current', 'true');
  }
  b.onclick = () => {
    picked();
    onOpen();
  };
  return b;
}

/** A heading and what's under it, hidden together when a search finds nothing there. */
function group(title: string, items: HTMLElement[], className = '') {
  const g = document.createElement('section');
  g.className = `lib-group${className ? ` ${className}` : ''}`;
  const h = document.createElement('h3');
  h.textContent = title;
  g.append(h, ...items);
  return g;
}

function searchBox(host: HTMLElement) {
  const wrap = document.createElement('div');
  wrap.className = 'lib-search';
  wrap.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>';
  const box = document.createElement('input');
  box.type = 'search';
  box.placeholder = 'Search songs';
  box.setAttribute('aria-label', 'Search songs');
  box.oninput = () => {
    const q = box.value.trim().toLowerCase();
    for (const g of host.querySelectorAll<HTMLElement>('.lib-group')) {
      const items = [...g.querySelectorAll<HTMLElement>('.lib-item')];
      for (const i of items) i.hidden = !!q && !i.dataset.search!.includes(q);
      g.hidden = !!q && items.every((i) => i.hidden);
    }
  };
  box.onkeydown = (e) => {
    if (e.key === 'Enter') host.querySelector<HTMLElement>('.lib-item:not([hidden])')?.click();
    if (e.key === 'Escape' && !box.value) {
      leaveSongs();
      $('libraryBtn').focus({ preventScroll: true });
    }
  };
  wrap.append(box);
  // Ready to type, but not on a phone or tablet, where it would bring up the keyboard over the list.
  if (window.matchMedia('(hover: hover)').matches) requestAnimationFrame(() => box.focus({ preventScroll: true }));
  return wrap;
}

/** The Exercises entry: opens the page that writes exercises and backing tracks as songs. */
function practiceItem() {
  const b = item(ICONS.target, 'Exercises', 'Backing tracks, scales, licks, a daily routine');
  b.classList.add('practice-item');
  b.dataset.search = 'practice exercises chords progression backing track scale workout licks call and response target notes chord tones one-minute changes improv routine';
  b.onclick = () => {
    picked();
    setPractice(true);
  };
  return b;
}

/** The fretboard on its own: scales and their shapes, and the find-the-note drill (roadmap #5, #7). */
function scalesItem() {
  const b = item(ICONS.frets, 'Fretboard and scales', 'Pentatonic boxes, CAGED shapes, find the note');
  b.classList.add('scales-item');
  b.dataset.search = 'fretboard scales pentatonic caged shapes find the note';
  b.onclick = () => {
    picked();
    openScales();
  };
  return b;
}

const WITHOUT_TAB = 'Practise without a tab';
const shipped = (list: LibraryEntry[]) => list.map((e) => libraryItem(e.name, () => loadUrl(e.url, e.name)));
const recentItems = (list: Awaited<ReturnType<typeof listRecent>>) => list.map((r) => libraryItem(r.name, () => loadBytes(r.bytes, r.name), relTime(r.openedAt)));

/** Fill the Songs panel: your own files first once there are some. */
export async function renderLibrary() {
  const host = $('libraryMenu');
  const recent = await listRecent();
  const yours = group('Your files', recentItems(recent));
  if (!recent.length) yours.insertAdjacentHTML('beforeend', '<p class="hint">Songs you open show up here, with the time you’ve practised each one.</p>');
  const open = document.createElement('button');
  open.className = 'btn lib-open';
  open.innerHTML = `${ICONS.open}Open file`;
  open.onclick = openPicker;
  yours.append(open);
  const rest = [group('Demo songs', shipped(demos)), group(WITHOUT_TAB, [practiceItem(), scalesItem()])];
  if (samples.length) rest.push(group(sampleLabel, shipped(samples)));
  host.replaceChildren(searchBox(host), ...(recent.length ? [yours, ...rest] : [...rest, yours]));
}

function relTime(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  const d = Math.round(m / 1440);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/** The start screen's songs. */
async function renderEmptyList() {
  const recent = await listRecent();
  $('emptySamples').replaceChildren(
    group('Songs', [...recentItems(recent.slice(0, 4)), ...shipped(demos)]),
    group(WITHOUT_TAB, [practiceItem(), scalesItem()]),
    ...(samples.length ? [group(sampleLabel, shipped(samples))] : []),
  );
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
    if (file) {
      picked();
      loadBytes(new Uint8Array(await file.arrayBuffer()), file.name, true);
    }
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
