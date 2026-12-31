import { checkEntry } from './backupCheck';
import type { BarNote } from './notes';
import type { Fingering } from './retab';
import type { ScaleSetting } from './scaleControls';

// Persistence: app preferences and per-song practice state (localStorage), plus recently opened
// files (IndexedDB, since the bytes are needed to reopen them).

export interface Prefs {
  zoom: number;
  view: 'default' | 'tab' | 'score';
  layout: 'page' | 'horizontal';
  /** The sheet: on the page's own background, or one of three papers. */
  sheet: SheetTheme;
  fretboard: boolean;
  fbLabels: 'notes' | 'frets' | 'intervals';
  lefty: boolean;
  /** Each string in its own colour, or everything in the text colour. */
  stringColors: boolean;
  overview: boolean;
  volume: number;
  metronome: boolean;
  countIn: boolean;
  /** The panel open beside the sheet, if any. */
  drawer: DrawerPanel | 'none';
  tone: 'studio' | 'basic';
  chords: boolean;
  follow: boolean;
  appTheme: 'auto' | 'dark' | 'light';
  seenTips: boolean;
  dailyGoal: number;
  pedals: { left: PedalBinding; right: PedalBinding };
  /** Wait mode listens to the microphone or a MIDI instrument. */
  waitInput: 'mic' | 'midi';
  /** Wait mode wants the whole chord, or any one of its notes. */
  waitChords: 'full' | 'any';
  /** Audio straight to the speakers, or the backup route through an audio element. */
  audioOutput: 'direct' | 'element';
  /** The last practice exercise written (its id), so the Practice dialog opens where you left it. */
  practice: string;
  /** Wait mode waits for each note of the tab, or plays the target-note game (chord tones, or 3rds only). */
  waitFor: 'notes' | 'tones' | 'thirds';
  /** Chord tones lit on the fretboard as the music plays: for practice exercises, and for songs from files. */
  chordTones: { practice: boolean; songs: boolean };
  /** Limits that help: grey out part of the neck. */
  neckLimit: NeckLimitPref;
  /** The scale on the fretboard when no song is open (roadmap #5). */
  freeScale: ScaleSetting;
  /** One-minute changes: the chord pairs played most recently (exercise ids), newest first. */
  changesRecent: string[];
  /** The daily routine's steps (roadmap #15): read with normalizeRoutine; null = the defaults. */
  routine: unknown;
  /** The Practice dialog's "chords in this key": triads, 7ths or 9ths. */
  keyChords: 'triads' | 'sevenths' | 'ninths';
}

export type SheetTheme = 'match' | 'paper' | 'sepia' | 'night';
export type DrawerPanel = 'tracks' | 'practice' | 'song';

export interface NeckLimitPref {
  mode: 'none' | 'string' | 'strings23' | 'three' | 'five';
  /** For 'string': which one (0 = highest). */
  string: number;
  /** For 'three': pitch classes you picked (empty = the key's 1, 3 and 5). */
  notes: number[];
}

export type PedalAction = 'none' | 'playpause' | 'restart' | 'prev' | 'next' | 'loop' | 'nextchunk' | 'slower' | 'faster';
export interface PedalBinding {
  key: string;
  action: PedalAction;
}

export interface TrackFingering {
  fingering: Fingering;
  bars: { start: number; end: number } | null;
}

export interface SavedLoop {
  start: number;
  end: number;
  name: string;
}

export interface SongState {
  speed: number;
  pitch: number;
  visible: number[];
  mixer: Record<number, { mute: boolean; solo: boolean; vol: number }>;
  loop: { start: number; end: number } | null;
  bar: number;
  loops: SavedLoop[];
  notes: BarNote[];
  /** track index → tuning the tab was rewritten for */
  retab: Record<number, number[]>;
  /** Section marks you added (bar → name). */
  sections: { bar: number; name: string }[];
  /** Scale shown on the fretboard. */
  scale?: ScaleSetting;
  /** track index → re-fingering, for the whole track or some bars */
  fingering?: Record<number, TrackFingering>;
}

const PREFS_KEY = 'woodshed.prefs';
const DEFAULT_PREFS: Prefs = {
  zoom: 100,
  view: 'default',
  layout: 'page',
  sheet: 'match',
  fretboard: false,
  fbLabels: 'notes',
  lefty: false,
  stringColors: true,
  overview: true,
  volume: 80,
  metronome: false,
  countIn: false,
  drawer: 'none',
  tone: 'studio',
  chords: false,
  follow: true,
  appTheme: 'auto',
  seenTips: false,
  dailyGoal: 20,
  // Most Bluetooth page-turner pedals send PageUp / PageDown.
  pedals: { left: { key: 'PageUp', action: 'restart' }, right: { key: 'PageDown', action: 'playpause' } },
  waitInput: 'mic',
  waitChords: 'full',
  audioOutput: 'direct',
  practice: '',
  waitFor: 'notes',
  chordTones: { practice: true, songs: false },
  neckLimit: { mode: 'none', string: 0, notes: [] },
  freeScale: { root: null, type: 'minorPent', pos: -1 },
  changesRecent: [],
  routine: null,
  keyChords: 'triads',
};

function read<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : null;
  } catch {
    return null;
  }
}
/** Set after a restore: the page is about to reload, so nothing may overwrite the restored data. */
let frozen = false;
export const storageFrozen = () => frozen;

function write(key: string, value: unknown) {
  if (frozen) return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode, quota): preferences just won't stick */
  }
}

export function loadPrefs(): Prefs {
  const saved: Partial<Prefs> & { theme?: SheetTheme } = read<Prefs & { theme: SheetTheme }>(PREFS_KEY) ?? {};
  // The sheet used to be paper unless you picked another; a picked one is kept.
  if (!saved.sheet && (saved.theme === 'sepia' || saved.theme === 'night')) saved.sheet = saved.theme;
  return { ...DEFAULT_PREFS, ...saved };
}
export function savePrefs(p: Prefs) {
  write(PREFS_KEY, p);
}

export const songKey = (parts: (string | number)[]) => `woodshed.song.${parts.join('|')}`;
export function loadSong(key: string): Partial<SongState> | null {
  return read<SongState>(key);
}
let songTimer = 0;
export function saveSong(key: string, s: SongState) {
  clearTimeout(songTimer);
  songTimer = window.setTimeout(() => write(key, s), 300);
}

// ---------------------------------------------------------------------------
// Recent files
// ---------------------------------------------------------------------------

export interface RecentFile {
  name: string;
  bytes: Uint8Array;
  openedAt: number;
}

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('woodshed', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('recent', { keyPath: 'name' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function addRecent(name: string, bytes: Uint8Array) {
  try {
    const d = await db();
    const all = await listRecent();
    const tx = d.transaction('recent', 'readwrite');
    const store = tx.objectStore('recent');
    store.put({ name, bytes, openedAt: Date.now() });
    for (const old of all.filter((r) => r.name !== name).slice(7)) store.delete(old.name);
  } catch {
    /* IndexedDB unavailable */
  }
}

export async function listRecent(): Promise<RecentFile[]> {
  try {
    const d = await db();
    return await new Promise((resolve, reject) => {
      const req = d.transaction('recent').objectStore('recent').getAll();
      req.onsuccess = () => resolve((req.result as RecentFile[]).sort((a, b) => b.openedAt - a.openedAt));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Song metadata, remembered per file name so the library can show real titles
// ---------------------------------------------------------------------------

export interface SongMeta {
  title: string;
  artist: string;
  tracks: number;
  bars: number;
  /** Key used by the practice log and per-song state. */
  key: string;
}
const META_KEY = 'woodshed.meta';
export function loadMeta(): Record<string, SongMeta> {
  return (read<Record<string, SongMeta>>(META_KEY) ?? {}) as Record<string, SongMeta>;
}
export function saveMeta(file: string, meta: SongMeta) {
  write(META_KEY, { ...loadMeta(), [file]: meta });
}

// ---------------------------------------------------------------------------
// Backup / restore of everything kept in localStorage (prefs, per-song state, practice log)
// ---------------------------------------------------------------------------

export interface Backup {
  app: 'woodshed';
  version: 1;
  exportedAt: string;
  data: Record<string, string>;
}

export function makeBackup(): Backup {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith('woodshed.')) data[k] = localStorage.getItem(k)!;
  }
  return { app: 'woodshed', version: 1, exportedAt: new Date().toISOString(), data };
}

export interface BackupContents {
  entries: [string, string][];
  /** When it was made, or null if the file doesn't say. */
  exportedAt: Date | null;
  songs: number;
  /** Some of it wasn't what the app saves, and has been left out. */
  damaged: boolean;
}

/**
 * Read and check a backup file: only what the app could have saved itself comes back, so nothing in
 * the file can run as code. Throws, with a message to show, if it isn't a backup.
 */
export function readBackup(text: string): BackupContents {
  const bad = () => new Error("This isn't a Tab Trainer backup file.");
  let b: Partial<Backup> | null;
  try {
    b = JSON.parse(text) as Partial<Backup> | null;
  } catch {
    throw bad();
  }
  if (!b || b.app !== 'woodshed' || typeof b.data !== 'object' || !b.data) throw bad();
  const stored = Object.entries(b.data).filter(([k, v]) => k.startsWith('woodshed.') && typeof v === 'string') as [string, string][];
  if (!stored.length) throw new Error('This backup is empty.');
  const entries: [string, string][] = [];
  let damaged = false;
  try {
    for (const [k, v] of stored) {
      const checked = checkEntry(k, JSON.parse(v)); // every stored value is JSON
      damaged ||= checked.damaged;
      if (checked.value !== undefined) entries.push([k, JSON.stringify(checked.value)]);
    }
  } catch {
    entries.length = 0;
  }
  if (!entries.length) throw new Error('This backup file is damaged.');
  const at = new Date(b.exportedAt ?? '');
  return { entries, exportedAt: Number.isNaN(at.getTime()) ? null : at, songs: entries.filter(([k]) => k.startsWith('woodshed.song.')).length, damaged };
}

/**
 * Write a backup's entries over what's here, all of them or none: if they don't fit, everything is
 * put back and saving carries on. Once they're in, nothing more is saved until the page reloads.
 */
export function restoreBackup(entries: [string, string][]) {
  const before = entries.map(([k]) => [k, localStorage.getItem(k)] as const);
  try {
    for (const [k, v] of entries) localStorage.setItem(k, v);
  } catch {
    // Make room first, so putting the old values back can't run out of space as well.
    for (const [k] of entries) localStorage.removeItem(k);
    for (const [k, v] of before) if (v !== null) localStorage.setItem(k, v);
    throw new Error("There isn't enough storage space in this browser for this backup. Nothing was changed.");
  }
  // Pending debounced saves from this page would overwrite what was restored; stop them.
  clearTimeout(songTimer);
  frozen = true;
}
