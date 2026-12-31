// Shared core: preferences, the alphaTab player, app state, the play/pause gate and small DOM
// helpers. Everything else builds on this; it depends on no other app module.
import * as alphaTab from '@coderline/alphatab';
import { prefersReducedMotion } from '../a11y';
import { type Original, type Recording } from '../playalong';
import { loadPrefs, type SavedLoop, savePrefs, type SheetTheme, type SongState, type TrackFingering } from '../storage';
import { installToneRouting, setOutputRoute, setTone, studioBankAvailable, type Tone } from '../tone';

export type Track = alphaTab.model.Track;

export type Score = alphaTab.model.Score;

export type Beat = alphaTab.model.Beat;

export type Note = alphaTab.model.Note;

export type MasterBar = alphaTab.model.MasterBar;

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const app = $('app');

export const viewport = $('viewport');

export const prefs = loadPrefs();

export const persistPrefs = () => savePrefs(prefs);

// Phones start a little smaller so a whole bar fits across (prefs are per device).
if (window.innerWidth < 700 && prefs.zoom === 100) prefs.zoom = 80;

// Safari's navigator.audioSession is deliberately left on its default ('auto'): setting 'playback'
// (so an iPhone's silent switch doesn't mute playback) and switching to 'play-and-record' for the
// microphone made play/pause noticeably late in Safari on macOS.

// Tone: must be installed before alphaTab creates its AudioContext.
installToneRouting();
setOutputRoute(prefs.audioOutput);

export const hasStudioBank = await studioBankAvailable();

export const activeTone = (): Tone => (prefs.tone === 'studio' && hasStudioBank ? 'studio' : 'basic');

setTone(activeTone());

/** The interface is light: chosen, or following the device. */
export const isLight = () => prefs.appTheme === 'light' || (prefs.appTheme === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);

/** Sheet colours. `dark` and `light` sit straight on the page (see --bg in style.css); the rest are papers. */
export const THEMES = {
  dark: { bg: '#10181d', main: '#dce4e8', secondary: '#dce4e880', staff: '#50626d', barSep: '#dce4e8', barNum: '#aebcc4', info: '#dce4e8' },
  light: { bg: '#f3f6f7', main: '#1e2a31', secondary: '#1e2a3180', staff: '#93a2ab', barSep: '#1e2a31', barNum: '#4c5c66', info: '#1e2a31' },
  paper: { bg: '#fdfcf8', main: '#1b1b1b', secondary: '#1b1b1b66', staff: '#a5a5a5', barSep: '#2a2a2a', barNum: '#5a5a5a', info: '#1b1b1b' },
  sepia: { bg: '#f4ead5', main: '#33261a', secondary: '#33261a70', staff: '#a08e72', barSep: '#4a3a28', barNum: '#6b553d', info: '#33261a' },
  night: { bg: '#1b1e23', main: '#e4e7eb', secondary: '#e4e7eb70', staff: '#5d6570', barSep: '#8a929c', barNum: '#a5aeb8', info: '#e4e7eb' },
} as const;

export function applyTheme(settings: alphaTab.Settings, sheet: SheetTheme) {
  const name = sheet === 'match' ? (isLight() ? 'light' : 'dark') : sheet;
  const t = THEMES[name];
  const r = settings.display.resources;
  const c = (v: string) => alphaTab.model.Color.fromJson(v)!;
  r.mainGlyphColor = c(t.main);
  r.secondaryGlyphColor = c(t.secondary);
  r.staffLineColor = c(t.staff);
  r.barSeparatorColor = c(t.barSep);
  r.barNumberColor = c(t.barNum);
  r.scoreInfoColor = c(t.info);
  // For what sheetColors.ts marks: alphaTab leaves these out of its theme once a bar has colours of its own.
  for (const [k, v] of [['--paper', t.bg], ['--staff', t.staff], ['--bar-num', t.barNum], ['--ink', t.main]]) document.documentElement.style.setProperty(k, v);
  app.dataset.sheet = name;
}

/** What the header and the Song panel already show, so the sheet starts with the music. Prints have it. */
export const SCORE_INFO = (['ScoreTitle', 'ScoreSubTitle', 'ScoreArtist', 'ScoreAlbum', 'ScoreWords', 'ScoreMusic', 'ScoreWordsAndMusic'] as const).map(
  (k) => alphaTab.NotationElement[k],
);

/** Bigger, bolder tab than alphaTab's own, in the app's typefaces. */
function applyFonts(settings: alphaTab.Settings) {
  const { Font, FontStyle, FontWeight } = alphaTab.model;
  const font = (family: string, size: number, bold: boolean) =>
    Font.withFamilyList([family, 'Arial', 'sans-serif'], size, FontStyle.Plain, bold ? FontWeight.Bold : FontWeight.Regular);
  const r = settings.display.resources;
  for (const [element, f] of [...r.elementFonts]) r.elementFonts.set(element, font('Red Hat Text', f.size, false));
  r.elementFonts.set(alphaTab.NotationElement.EffectMarker, font('Red Hat Display', 15, true));
  r.barNumberFont = font('Red Hat Text', 12, true);
  r.tablatureFont = font('Red Hat Display', 18, true);
  r.graceFont = font('Red Hat Display', 14, true);
  r.engravingSettings.tabLineSpacing = 18;
}

export const SP = alphaTab.StaveProfile;

const settings = new alphaTab.Settings();

settings.fillFromJson({
  core: { fontDirectory: `${import.meta.env.BASE_URL}font/`, logLevel: 'warning' },
  display: {
    layoutMode: prefs.layout === 'horizontal' ? alphaTab.LayoutMode.Horizontal : alphaTab.LayoutMode.Page,
    staveProfile: prefs.view === 'tab' ? SP.Tab : prefs.view === 'score' ? SP.Score : SP.Default,
    scale: prefs.zoom / 100,
    padding: [36, 40, 36, 40],
  },
  notation: { rhythmMode: alphaTab.TabRhythmMode.Automatic },
  player: {
    playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
    scrollElement: viewport,
    scrollMode: !prefs.follow
      ? alphaTab.ScrollMode.Off
      : prefs.layout === 'horizontal' && !prefersReducedMotion()
        ? alphaTab.ScrollMode.Smooth
        : alphaTab.ScrollMode.Continuous,
    scrollOffsetY: -60,
    scrollOffsetX: -120,
    enableCursor: true,
    enableAnimatedBeatCursor: !prefersReducedMotion(),
    enableElementHighlighting: true,
    enableUserInteraction: true,
  },
});

for (const e of SCORE_INFO) settings.notation.elements.set(e, false);

applyFonts(settings);

applyTheme(settings, prefs.sheet);

export const api = new alphaTab.AlphaTabApi($('alphaTab'), settings);

(window as unknown as { api: alphaTab.AlphaTabApi }).api = api;

export interface SectionInfo {
  name: string;
  letter: string;
  startBar: number;
  endBar: number;
  /** Marked by you rather than stored in the file. */
  user?: boolean;
}

export const state = {
  fileName: '',
  songKey: '',
  visibleTracks: [] as number[],
  focusTrack: 0,
  fbTrack: 0,
  sections: [] as SectionInfo[],
  loopedSection: -1,
  looping: false,
  loop: null as { start: number; end: number } | null,
  savedLoops: [] as SavedLoop[],
  trainer: false,
  countIn: prefs.countIn,
  metronome: prefs.metronome,
  speed: 100,
  pitch: 0,
  scrubbing: false,
  scrubPct: -1,
  lastTick: 0,
  endTick: 1,
  endTime: 0,
  currentBar: -1,
  useBackingTrack: false,
  trackVolumes: new Map<number, number>(),
  retab: {} as Record<number, number[]>,
  fingering: {} as Record<number, TrackFingering>,
  userSections: [] as { bar: number; name: string }[],
  loopPasses: 0,
  recording: null as Recording | null,
  original: null as Original | null,
  /** Saved loop/position waiting for the first render + MIDI of a freshly opened song. */
  pendingRestore: null as Partial<SongState> | null,
  rendered: false,
  midiReady: false,
};

export const isPlaying = () => api.playerState === alphaTab.synth.PlayerState.Playing;

// Transport gate. alphaTab starts its audio output asynchronously; a pause or stop that lands
// before the output has really started leaves it broken (and play→pause→play can start two
// outputs). Every play/pause/stop in the app goes through here: after a play, further requests
// wait until playback is actually moving (or a short safety timeout), and the latest request wins.
type TransportAction = 'play' | 'pause' | 'stop';

export const transport = { want: null as TransportAction | null, timer: 0, starting: false, startedAt: 0 };

function requestTransport(action: TransportAction) {
  transport.want = action;
  clearTimeout(transport.timer);
  pumpTransport();
}

function pumpTransport() {
  if (transport.starting && performance.now() - transport.startedAt < 900) {
    transport.timer = window.setTimeout(pumpTransport, 40);
    return;
  }
  transport.starting = false;
  const want = transport.want;
  transport.want = null;
  if (!want) return;
  if (want === 'stop') return api.stop();
  if ((want === 'play') === isPlaying()) return;
  if (want === 'play') {
    transport.starting = true;
    transport.startedAt = performance.now();
    api.play();
  } else api.pause();
}

export const setPlaying = (play: boolean) => requestTransport(play ? 'play' : 'pause');

export const stopPlayback = () => requestTransport('stop');

export const togglePlay = () => setPlaying(!(transport.want === 'play' || (transport.want !== 'pause' && isPlaying())));

export let userSeekAt = 0;

export const markUserSeek = () => (userSeekAt = performance.now());

export const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const fmtSemis = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function setLoading(text: string | null) {
  $('loading').classList.toggle('show', text !== null);
  if (text) $('loadingText').textContent = text;
}

export const ICONS = {
  guitar:
    '<svg viewBox="0 0 24 24"><path d="M15.42 8.57C14.72 9.09 12.01 6.99 9.88 9.12C8.85 10.15 8.91 11.07 8.3 11.67C7.69 12.28 5.57 11.13 4.11 12.59C2.34 14.35 3.07 17.51 4.78 19.21C6.48 20.92 9.64 21.65 11.4 19.88C12.86 18.42 11.71 16.3 12.32 15.69A2.84 2.84 0 0 0 13.1 13.19" /><path d="M14.14 9.85L18.7 5.29" /><path d="M18.34 4.92L20.04 3.22L20.77 3.95L19.07 5.65Z" /></svg>',
  bass: '<svg viewBox="0 0 24 24"><path d="M20 2l2 2-7 7M14 10a3 3 0 0 0-4 0l-.5.5a2 2 0 0 1-1.6.6 4 4 0 0 0-3.4 6.4 4 4 0 0 0 6.4-3.4 2 2 0 0 1 .6-1.6L12 12" /><path d="M7 15l2 2" /></svg>',
  drums:
    '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="9" rx="8" ry="3" /><path d="M4 9v6c0 1.7 3.6 3 8 3s8-1.3 8-3V9M15 3l-3 6M9 3l3 6" /></svg>',
  keys: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M8 5v8M12 5v8M16 5v8M8 13v6M12 13v6M16 13v6" /></svg>',
  strings:
    '<svg viewBox="0 0 24 24"><path d="M12 3c3 0 4 3 4 6s-2 4-2 6 3 2 3 4-2 2-5 2-5-1-5-2 3-2 3-4-2-3-2-6 1-6 4-6zM12 6v13" /></svg>',
  wind: '<svg viewBox="0 0 24 24"><path d="M4 14l12-8 4 4-8 12zM7 12l5 5M14 5l5 5" /></svg>',
  voice:
    '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>',
  synth: '<svg viewBox="0 0 24 24"><path d="M2 12h3l2-6 4 12 3-9 2 3h6" /></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>',
  target: '<svg viewBox="0 0 24 24"><path d="M20.5 12A8.5 8.5 0 1 1 12 3.5" /><path d="M16 12a4 4 0 1 1-4-4" /><path d="M12 12l8-8M17 4v3h3" /></svg>',
  frets: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="10" rx="1.5" /><path d="M3 12h18M8 7v10M12.5 7v10M17 7v10" /></svg>',
  grid: '<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="16" rx="1.5" /><path d="M9.7 4v16M14.3 4v16M5 9.3h14M5 14.7h14" /></svg>',
  bars: '<svg viewBox="0 0 24 24"><path d="M4 20V13M10 20V9M16 20V5M21 20H3" /></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3 2" /></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M12 15V4M7 9l5-5 5 5M5 20h14" /></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z" class="fill" /></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M9 5v14M15 5v14" /></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M4 8h15l-3-3M20 16H5l3 3" /></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>',
  loop: '<svg viewBox="0 0 24 24"><path d="M17 2l3 3-3 3M3 11V9a4 4 0 0 1 4-4h13M7 22l-3-3 3-3M21 13v2a4 4 0 0 1-4 4H4" /></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>',
};

export const POPUPS: [string, string][] = [
  ['displayBtn', 'displayMenu'],
  ['moreBtn', 'moreMenu'],
  ['speedPresetsBtn', 'speedPresets'],
];

export function closePopups(except?: string) {
  for (const [, menu] of [...POPUPS, ['trainerBtn', 'trainerPop']]) if (menu !== except) $(menu).classList.remove('open');
}

export function segmentedMark(id: string, v: string) {
  $(id).querySelectorAll<HTMLElement>('button').forEach((x) => x.classList.toggle('active', x.dataset.value === v));
}

export function segmented(id: string, value: string, onChange: (v: string) => void) {
  segmentedMark(id, value);
  $(id).addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    segmentedMark(id, b.dataset.value!);
    onChange(b.dataset.value!);
  });
}
