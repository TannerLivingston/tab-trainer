// Display settings: stave profile, layout, zoom (and pinch), themes, tone, panels, drawer.
import * as alphaTab from '@coderline/alphatab';
import { prefersReducedMotion } from '../a11y';
import { toast } from '../toast';
import type { DrawerPanel, Prefs } from '../storage';
import { type Tone } from '../tone';
import { $, activeTone, api, app, applyTheme, hasStudioBank, isLight, isPlaying, persistPrefs, prefs, segmented, segmentedMark, setPlaying, SP, viewport } from './ctx';
import { setWait, waitOn } from './mic';
import { renderLibrary } from './library';
import { fretboard, overview } from './parts';
import { loadSoundBank } from './song';

export function setPanel(cls: 'show-fretboard' | 'show-overview' | 'show-chords', btn: string, on: boolean) {
  app.classList.toggle(cls, on);
  $(btn).classList.toggle('on', on);
  // The neck's height depends on what else is open.
  fretboard.resize();
}

export function toggleFretboard() {
  prefs.fretboard = !app.classList.contains('show-fretboard');
  setPanel('show-fretboard', 'fretBtn', prefs.fretboard);
  persistPrefs();
}

export function toggleOverview() {
  prefs.overview = !app.classList.contains('show-overview');
  setPanel('show-overview', 'overviewBtn', prefs.overview);
  persistPrefs();
}

function setView(v: string) {
  prefs.view = v as typeof prefs.view;
  persistPrefs();
  segmentedMark('viewMode', v);
  segmentedMark('viewModeM', v);
  api.settings.display.staveProfile = v === 'tab' ? SP.Tab : v === 'score' ? SP.Score : SP.Default;
  api.updateSettings();
  api.render();
}

function setLayout(v: string) {
  prefs.layout = v as typeof prefs.layout;
  persistPrefs();
  segmentedMark('layoutMode', v);
  segmentedMark('layoutModeM', v);
  const horizontal = v === 'horizontal';
  api.settings.display.layoutMode = horizontal ? alphaTab.LayoutMode.Horizontal : alphaTab.LayoutMode.Page;
  app.classList.toggle('layout-horizontal', horizontal);
  applyFollow();
  api.render();
}

function applyAppTheme() {
  const root = document.documentElement;
  if (prefs.appTheme === 'auto') delete root.dataset.appTheme;
  else root.dataset.appTheme = prefs.appTheme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isLight() ? '#f3f6f7' : '#10181d');
  requestAnimationFrame(() => overview.draw());
  // A sheet that matches the page is drawn again in the new colours.
  if (prefs.sheet !== 'match' || app.dataset.sheet === (isLight() ? 'light' : 'dark')) return;
  applyTheme(api.settings, prefs.sheet);
  api.updateSettings();
  api.render();
}

/** Off: every string in the text colour (see data-strings in style.css). */
function applyStringColors() {
  document.documentElement.dataset.strings = prefs.stringColors ? 'on' : 'off';
  requestAnimationFrame(() => overview.draw());
}

export function applyToneChoice() {
  const t = activeTone();
  // Swapping sound banks mid-note cuts the audio; stop cleanly first.
  if (isPlaying()) setPlaying(false);
  segmentedMark('toneMode', t);
  loadSoundBank(t).then((ok) => ok && toast(t === 'studio' ? 'Studio tone: full sound bank with room reverb' : 'Basic MIDI: dry General MIDI sound', { key: 'tone' }));
}

function applyFollow() {
  const horizontal = prefs.layout === 'horizontal';
  api.settings.player.scrollMode = !prefs.follow
    ? alphaTab.ScrollMode.Off
    : horizontal && !prefersReducedMotion()
      ? alphaTab.ScrollMode.Smooth
      : alphaTab.ScrollMode.Continuous;
  api.updateSettings();
}

export function setZoom(z: number) {
  prefs.zoom = Math.max(50, Math.min(200, z));
  persistPrefs();
  showZoom();
  api.settings.display.scale = prefs.zoom / 100;
  api.updateSettings();
  api.render();
}

const showZoom = () => document.querySelectorAll('.zoom-label').forEach((el) => (el.textContent = `${prefs.zoom}%`));

/** Up to this width the panel lies over the sheet instead of beside it. */
const DRAWER_QUERY = window.matchMedia('(max-width: 1240px)');

/** Songs opens in the same place as the other panels, but isn't somewhere to stay: it's never remembered. */
type Panel = Prefs['drawer'] | 'songs';

let drawer: Panel = 'none';
let lastPanel: DrawerPanel = prefs.drawer === 'none' ? 'tracks' : prefs.drawer;

/** Open a panel beside the sheet (or close it). Remembered, except where it covers the sheet. */
export function setDrawer(panel: Panel, remember = true) {
  drawer = panel;
  app.classList.toggle('sidebar-open', panel !== 'none');
  app.classList.toggle('songs-open', panel === 'songs');
  if (panel !== 'none') {
    if (panel !== 'songs') lastPanel = panel;
    for (const el of $('sidebar').querySelectorAll<HTMLElement>('[data-panel]')) el.classList.toggle('current', el.dataset.panel === panel);
    $('drawerTitle').textContent = panel === 'songs' ? 'Songs' : 'Tracks and practice';
    $('sidebar').scrollTop = 0;
  }
  for (const b of document.querySelectorAll<HTMLElement>('.rail-btn[data-panel]')) {
    b.classList.toggle('active', b.dataset.panel === panel);
    b.setAttribute('aria-expanded', String(b.dataset.panel === panel));
  }
  $('drawerBtn').setAttribute('aria-expanded', String(panel !== 'none' && panel !== 'songs'));
  if (panel === 'songs') return void renderLibrary();
  if (!remember || DRAWER_QUERY.matches || prefs.drawer === panel) return;
  prefs.drawer = panel;
  persistPrefs();
}

/** Songs is done with (something was picked, or Escape): back to the panel that was there before. */
export function leaveSongs() {
  if (drawer === 'songs') setDrawer(DRAWER_QUERY.matches ? 'none' : prefs.drawer);
}

export const toggleDrawer = () => setDrawer(drawer === 'none' ? lastPanel : 'none');

/** The panel is open on top of the sheet (tablets and phones). */
export const drawerCovers = () => drawer !== 'none' && DRAWER_QUERY.matches;

export function init() {
  $('fretBtn').onclick = toggleFretboard;

  $('fbClose').onclick = toggleFretboard;

  $('overviewBtn').onclick = toggleOverview;

  // The phone layout has no room in the top bar, so the Display menu carries copies of these.
  for (const id of ['viewMode', 'viewModeM']) segmented(id, prefs.view, setView);

  for (const id of ['layoutMode', 'layoutModeM']) segmented(id, prefs.layout, setLayout);

  app.classList.toggle('layout-horizontal', prefs.layout === 'horizontal');

  segmented('appTheme', prefs.appTheme, (v) => {
    prefs.appTheme = v as typeof prefs.appTheme;
    persistPrefs();
    applyAppTheme();
  });

  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyAppTheme);

  applyAppTheme();

  segmented('themeSwatches', prefs.sheet, (v) => {
    prefs.sheet = v as typeof prefs.sheet;
    persistPrefs();
    applyTheme(api.settings, prefs.sheet);
    api.updateSettings();
    api.render();
  });

  segmented('toneMode', activeTone(), (v) => {
    if (v === 'studio' && !hasStudioBank) {
      toast('Studio sounds aren\'t installed. Run "npm run fetch-sounds" and reload.', { ms: 4000 });
      segmentedMark('toneMode', 'basic');
      return;
    }
    prefs.tone = v as Tone;
    persistPrefs();
    applyToneChoice();
  });

  if (!hasStudioBank) $('toneMode').querySelector('[data-value="studio"]')!.setAttribute('title', 'Run "npm run fetch-sounds" to install');

  segmented('waitInput', prefs.waitInput, (v) => {
    prefs.waitInput = v as typeof prefs.waitInput;
    persistPrefs();
    // Switch over straight away if wait mode is on.
    if (waitOn()) setWait(false).then(() => setWait(true));
  });

  segmented('waitFor', prefs.waitFor, (v) => {
    prefs.waitFor = v as typeof prefs.waitFor;
    persistPrefs();
    if (waitOn()) setWait(false).then(() => setWait(true));
    else
      toast(v === 'notes' ? 'Wait mode waits for each note of the tab' : `Wait mode (W) plays the target-note game: land on ${v === 'thirds' ? "each chord's 3rd" : 'a chord tone'} on every chord change`, {
        key: 'waitfor',
        ms: 4000,
      });
  });

  segmented('waitChords', prefs.waitChords, (v) => {
    prefs.waitChords = v as typeof prefs.waitChords;
    persistPrefs();
    toast(v === 'full' ? 'Wait mode waits for the whole chord' : 'Wait mode: any note of a chord counts', { key: 'waitchords' });
  });

  segmented('fbLabels', prefs.fbLabels, (v) => {
    prefs.fbLabels = v as typeof prefs.fbLabels;
    persistPrefs();
    fretboard.setOptions({ labels: prefs.fbLabels });
  });

  $<HTMLInputElement>('followToggle').checked = prefs.follow;

  $<HTMLInputElement>('followToggle').onchange = (e) => {
    prefs.follow = (e.target as HTMLInputElement).checked;
    persistPrefs();
    applyFollow();
    toast(prefs.follow ? 'Sheet follows playback' : 'Sheet stays put: scroll freely while it plays');
  };

  $<HTMLInputElement>('stringColorsToggle').checked = prefs.stringColors;

  $<HTMLInputElement>('stringColorsToggle').onchange = (e) => {
    prefs.stringColors = (e.target as HTMLInputElement).checked;
    persistPrefs();
    applyStringColors();
  };

  applyStringColors();

  $<HTMLInputElement>('leftyToggle').checked = prefs.lefty;

  $<HTMLInputElement>('leftyToggle').onchange = (e) => {
    prefs.lefty = (e.target as HTMLInputElement).checked;
    persistPrefs();
    fretboard.setOptions({ lefty: prefs.lefty });
  };

  showZoom();

  for (const id of ['zoomIn', 'zoomInM']) $(id).onclick = () => setZoom(prefs.zoom + 10);

  for (const id of ['zoomOut', 'zoomOutM']) $(id).onclick = () => setZoom(prefs.zoom - 10);

  // Pinch to zoom the sheet on touch screens: scale the page live, re-engrave when the fingers lift.
  {
    const pts = new Map<number, { x: number; y: number }>();
    let startDist = 0;
    let startZoom = 100;
    let pinching = false;
    const dist = () => {
      const [a, b] = [...pts.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const paper = $('paper');
    viewport.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        pinching = true;
        startDist = dist();
        startZoom = prefs.zoom;
      }
    });
    viewport.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinching || pts.size !== 2) return;
      paper.style.transformOrigin = 'top center';
      paper.style.transform = `scale(${Math.max(0.5, Math.min(2, dist() / startDist))})`;
    });
    const end = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      const factor = pts.size === 2 && pinching ? dist() / startDist : 1;
      pts.delete(e.pointerId);
      if (!pinching) return;
      pinching = false;
      paper.style.transform = '';
      const z = Math.round((startZoom * factor) / 5) * 5;
      if (z !== prefs.zoom) setZoom(z);
    };
    viewport.addEventListener('pointerup', end);
    viewport.addEventListener('pointercancel', end);
  }

  const panelButtons = document.querySelectorAll<HTMLElement>('.rail-btn[data-panel]');

  for (const b of panelButtons)
    b.onclick = () => {
      if (b.dataset.panel === 'songs' && drawer === 'songs') return leaveSongs();
      setDrawer(drawer === b.dataset.panel ? 'none' : (b.dataset.panel as DrawerPanel));
    };

  $('drawerBtn').onclick = toggleDrawer;

  $('drawerClose').onclick = () => {
    const was = drawer;
    if (was === 'songs') leaveSongs();
    else setDrawer('none');
    // Back to the button that opens it, for the keyboard. Phones have one for the other three panels.
    const openers = was === 'songs' ? [$('libraryBtn')] : [$('drawerBtn'), ...panelButtons];
    openers.find((b) => b.offsetParent && (b.id === 'drawerBtn' || b.dataset.panel === was))?.focus({ preventScroll: true });
  };

  setDrawer(DRAWER_QUERY.matches ? 'none' : prefs.drawer);

  // Where the panel covers the sheet, tapping the sheet closes it.
  document.querySelector('.stage')!.addEventListener('pointerdown', () => drawerCovers() && setDrawer('none'));

  setPanel('show-fretboard', 'fretBtn', prefs.fretboard);

  setPanel('show-overview', 'overviewBtn', prefs.overview);

  setPanel('show-chords', 'chordsBtn', prefs.chords);
}
