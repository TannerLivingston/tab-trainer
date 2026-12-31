import type { SoloSummary } from './solo';
import { storageFrozen } from './storage';
// Practice log: minutes played per day (per song), and every completed loop pass with its speed,
// so the Progress view can show time spent and how fast each passage has become.

const GLOBAL_KEY = 'woodshed.log';
const passKey = (song: string) => `woodshed.passages.${song}`;

interface GlobalLog {
  /** date → song key → milliseconds played */
  days: Record<string, Record<string, number>>;
  titles: Record<string, string>;
}
/** "start-end" (0-based bars) → date → best speed and pass count */
type PassageLog = Record<string, Record<string, { best: number; passes: number }>>;
/** date → game (any chord tone, or 3rds only) → chord changes hit and missed, and the best streak */
export type TargetLog = Record<string, Partial<Record<'tones' | 'thirds', { hits: number; misses: number; best: number }>>>;
const targetKey = (song: string) => `woodshed.targets.${song}`;
/** date → find-the-note questions asked and answered, notes found and wrong notes (all songs, or none). */
export type DrillLog = Record<string, { asked: number; solved: number; found: number; wrong: number }>;
const DRILL_KEY = 'woodshed.drills';
/** date → call-and-response rounds played and echoed note for note, notes echoed of those asked for, and wrong notes (all exercises). */
export type EchoLog = Record<string, { rounds: number; echoed: number; notes: number; of: number; wrong: number }>;
const ECHO_KEY = 'woodshed.echoes';
/** chord pair ("C ↔ G") → date → one-minute rounds played, the most changes in one, and changes in all of them. */
export type ChangesLog = Record<string, Record<string, { rounds: number; best: number; total: number }>>;
const CHANGES_KEY = 'woodshed.changes';
/** date → solo takes reviewed, notes played, notes in the scale, strong-beat notes and how many were chord tones (all songs). */
export type SoloLog = Record<string, { takes: number; notes: number; inScale: number; strong: number; strongTones: number }>;
const SOLO_KEY = 'woodshed.solos';
/** The last few solo reviews for one song or exercise, newest first. */
const soloKey = (song: string) => `woodshed.solos.${song}`;
/** Solo reviews kept per song or exercise. */
export const SOLO_KEEP = 5;
/** The practice time of one-minute changes is logged under this key, like a song's. */
export const CHANGES_SONG = 'practice:changes';

/** How the lines of a chart are told apart: colour belongs to the strings here, so by their dashes (and a name at each end). */
const DASHES = ['', '8 5', '2 5', '12 4 2 4', '16 5'];

const read = <T,>(key: string, fallback: T): T => {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? 'null') };
  } catch {
    return fallback;
  }
};
const write = (key: string, v: unknown) => {
  if (storageFrozen()) return;
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
};
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const fmtMin = (ms: number) => {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class PracticeLog {
  private song = '';
  private playingSince = 0;

  setSong(key: string, title: string) {
    this.flush(true);
    this.song = key;
    const g = read<GlobalLog>(GLOBAL_KEY, { days: {}, titles: {} });
    g.titles[key] = title;
    write(GLOBAL_KEY, g);
  }

  setPlaying(playing: boolean) {
    if (playing && !this.playingSince) this.playingSince = performance.now();
    if (!playing) this.flush(true);
  }

  /** Commit time played so far (called on pause, and periodically while playing). */
  flush(stop = false) {
    if (!this.playingSince || !this.song) return;
    const now = performance.now();
    const ms = now - this.playingSince;
    this.playingSince = stop ? 0 : now;
    const g = read<GlobalLog>(GLOBAL_KEY, { days: {}, titles: {} });
    const d = (g.days[dayKey()] ??= {});
    d[this.song] = (d[this.song] ?? 0) + ms;
    write(GLOBAL_KEY, g);
  }

  /** Milliseconds practised today across all songs, including the session in progress. */
  todayMs() {
    const g = read<GlobalLog>(GLOBAL_KEY, { days: {}, titles: {} });
    const live = this.playingSince ? performance.now() - this.playingSince : 0;
    return Object.values(g.days[dayKey()] ?? {}).reduce((a, b) => a + b, 0) + live;
  }

  /**
   * Practice time that no playback logged (the daily routine tops up its steps' time with it),
   * added to today under `key` like a song's.
   */
  addTime(key: string, title: string, ms: number) {
    if (!(ms > 0)) return;
    const g = read<GlobalLog>(GLOBAL_KEY, { days: {}, titles: {} });
    const d = (g.days[dayKey()] ??= {});
    d[key] = (d[key] ?? 0) + ms;
    g.titles[key] = title;
    write(GLOBAL_KEY, g);
  }

  /** The fastest full pass of any passage of a song on a day (in %), or null if none. */
  static passBest(songKey: string, date = dayKey()): number | null {
    const bests = Object.values(read<PassageLog>(passKey(songKey), {})).flatMap((byDay) => (byDay[date] ? [byDay[date].best] : []));
    return bests.length ? Math.max(...bests) : null;
  }

  /** Total milliseconds practised on a song (all days). */
  static totalFor(songKey: string) {
    const g = read<GlobalLog>(GLOBAL_KEY, { days: {}, titles: {} });
    return Object.values(g.days).reduce((sum, d) => sum + (d[songKey] ?? 0), 0);
  }

  /** The fastest full pass of one passage (in %, any day), or null if it hasn't been played through. */
  static loopBest(songKey: string, start: number, end: number): number | null {
    const days = Object.values(read<PassageLog>(passKey(songKey), {})[`${start}-${end}`] ?? {});
    return days.length ? Math.max(...days.map((d) => d.best)) : null;
  }

  recordPass(start: number, end: number, speed: number) {
    if (!this.song) return;
    const log = read<PassageLog>(passKey(this.song), {});
    const day = ((log[`${start}-${end}`] ??= {})[dayKey()] ??= { best: 0, passes: 0 });
    day.best = Math.max(day.best, speed);
    day.passes++;
    write(passKey(this.song), log);
  }

  /** One chord change of the target-note game, scored. */
  recordTarget(game: 'tones' | 'thirds', hit: boolean, streak: number) {
    if (!this.song) return;
    const log = read<TargetLog>(targetKey(this.song), {});
    const day = ((log[dayKey()] ??= {})[game] ??= { hits: 0, misses: 0, best: 0 });
    if (hit) day.hits++;
    else day.misses++;
    day.best = Math.max(day.best, streak);
    write(targetKey(this.song), log);
  }

  /** One find-the-note question, answered or skipped. Not tied to a song: it's about the neck. */
  recordDrill(solved: boolean, found: number, wrong: number) {
    const log = read<DrillLog>(DRILL_KEY, {});
    const day = (log[dayKey()] ??= { asked: 0, solved: 0, found: 0, wrong: 0 });
    day.asked++;
    if (solved) day.solved++;
    day.found += found;
    day.wrong += wrong;
    write(DRILL_KEY, log);
  }

  /** One call-and-response round, scored. Not tied to a song: the phrases change with the settings. */
  recordEcho(ok: boolean, notes: number, of: number, wrong: number) {
    const log = read<EchoLog>(ECHO_KEY, {});
    const day = (log[dayKey()] ??= { rounds: 0, echoed: 0, notes: 0, of: 0, wrong: 0 });
    day.rounds++;
    if (ok) day.echoed++;
    day.notes += notes;
    day.of += of;
    day.wrong += wrong;
    write(ECHO_KEY, log);
  }

  /**
   * A solo take, reviewed (roadmap #14): kept with the song's last few reviews, and added to the
   * day's totals across all songs.
   */
  recordSolo(review: SoloSummary) {
    const log = read<SoloLog>(SOLO_KEY, {});
    const day = (log[dayKey(new Date(review.at))] ??= { takes: 0, notes: 0, inScale: 0, strong: 0, strongTones: 0 });
    day.takes++;
    day.notes += review.notes;
    day.inScale += review.inScale;
    day.strong += review.strong;
    day.strongTones += review.strongTones;
    write(SOLO_KEY, log);
    if (!this.song) return;
    write(soloKey(this.song), [review, ...PracticeLog.soloReviews(this.song)].slice(0, SOLO_KEEP));
  }

  /** Solo reviews by day, across all songs. */
  static solos(): SoloLog {
    return read<SoloLog>(SOLO_KEY, {});
  }

  /** A song's (or exercise's) last few solo reviews, newest first. */
  static soloReviews(songKey: string): SoloSummary[] {
    try {
      const v = JSON.parse(localStorage.getItem(soloKey(songKey)) ?? '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }

  /** Call and response results by day. */
  static echoes(): EchoLog {
    return read<EchoLog>(ECHO_KEY, {});
  }

  /**
   * One round of one-minute changes: `count` clean switches in a minute between a pair of chords.
   * The minute counts towards the day's practice time too.
   */
  recordChanges(pair: string, count: number) {
    const log = read<ChangesLog>(CHANGES_KEY, {});
    const day = ((log[pair] ??= {})[dayKey()] ??= { rounds: 0, best: 0, total: 0 });
    day.rounds++;
    day.best = Math.max(day.best, count);
    day.total += count;
    write(CHANGES_KEY, log);
    const g = read<GlobalLog>(GLOBAL_KEY, { days: {}, titles: {} });
    const d = (g.days[dayKey()] ??= {});
    d[CHANGES_SONG] = (d[CHANGES_SONG] ?? 0) + 60_000;
    g.titles[CHANGES_SONG] = 'One-minute changes';
    write(GLOBAL_KEY, g);
  }

  /** One-minute changes, by chord pair and day. */
  static changes(): ChangesLog {
    return read<ChangesLog>(CHANGES_KEY, {});
  }

  /** The most changes in a minute for a pair, or null if it's never been played. */
  static changesBest(pair: string): number | null {
    const days = Object.values(PracticeLog.changes()[pair] ?? {});
    return days.length ? Math.max(...days.map((d) => d.best)) : null;
  }

  /** Find-the-note results by day. */
  static drills(): DrillLog {
    return read<DrillLog>(DRILL_KEY, {});
  }

  /** The target-note game's results for a song, by day. */
  static targets(songKey: string): TargetLog {
    return read<TargetLog>(targetKey(songKey), {});
  }

  /** Fill `host` (which must be on screen: the charts fit its width) with the progress view for the current song. */
  render(host: HTMLElement, nameFor: (start: number, end: number) => string, goal: number) {
    this.flush();
    const g = read<GlobalLog>(GLOBAL_KEY, { days: {}, titles: {} });
    const passages = read<PassageLog>(passKey(this.song), {});
    const today = new Date();
    const total = (date: string) => Object.values(g.days[date] ?? {}).reduce((a, b) => a + b, 0);
    const mine = (date: string) => g.days[date]?.[this.song] ?? 0;

    let week = 0;
    for (let i = 0; i < 7; i++) week += total(dayKey(addDays(today, -i)));
    let streak = 0;
    // A streak survives until the end of today even if you haven't played yet today.
    for (let i = total(dayKey(today)) ? 0 : 1; total(dayKey(addDays(today, -i))) > 0; i++) streak++;
    const songTotal = Object.keys(g.days).reduce((a, d) => a + mine(d), 0);

    const tiles = [
      ['Today', fmtMin(total(dayKey(today)))],
      ['Last 7 days', fmtMin(week)],
      ['Streak', `${streak} day${streak === 1 ? '' : 's'}`],
      ['This song, all time', fmtMin(songTotal)],
    ];
    const days = Array.from({ length: 14 }, (_, i) => dayKey(addDays(today, i - 13)));
    host.innerHTML = `
      <div class="pg-tiles">${tiles.map(([k, v]) => `<div class="pg-tile"><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      <div class="pg-cards">
      <section class="pg-card"><h3>Minutes a day, ${dateRange(days)}</h3><div class="pg-legend"><i class="k-mine"></i>This song<i class="k-other"></i>Other songs</div><div class="pg-plot" id="pgTime"></div></section>
      <section class="pg-card"><h3 id="pgSpeedTitle">Best full pass, by day</h3><div class="pg-plot" id="pgSpeed"></div></section>
      <section class="pg-card"><h3>Passages</h3><table class="pg-table" id="pgTable"></table></section>
      ${targetTable(PracticeLog.targets(this.song))}
      ${drillTable(PracticeLog.drills())}
      ${echoTable(PracticeLog.echoes())}
      ${soloTable(PracticeLog.solos())}
      ${changesSection(PracticeLog.changes())}
      </div>`;

    // --- Chart 1: minutes per day, this song stacked under other songs.
    const rows = days.map((d) => ({ d, mine: mine(d) / 60000, other: (total(d) - mine(d)) / 60000 }));
    timeChart(host.querySelector('#pgTime')!, rows, goal);

    // --- Chart 2: best speed per passage per day (top 5 passages by passes).
    const ranked = Object.entries(passages)
      .map(([range, byDay]) => {
        const [s, e] = range.split('-').map(Number);
        return { range, s, e, byDay, passes: Object.values(byDay).reduce((a, b) => a + b.passes, 0) };
      })
      .sort((a, b) => b.passes - a.passes);
    const shown = ranked.slice(0, DASHES.length);
    const speedDays = [...new Set(shown.flatMap((p) => Object.keys(p.byDay)))].sort().slice(-14);
    const series = shown.map((p) => ({ name: nameFor(p.s, p.e), values: speedDays.map((d) => p.byDay[d]?.best ?? null) }));
    if (speedDays.length) host.querySelector('#pgSpeedTitle')!.textContent = `Best full pass, ${dateRange(speedDays)}`;
    speedChart(host.querySelector('#pgSpeed')!, speedDays, series);
    const changesPlot = host.querySelector<HTMLElement>('#pgChanges');
    if (changesPlot) changesChart(changesPlot, PracticeLog.changes());

    // --- Table view of the same data (every passage, not just the charted five).
    const table = host.querySelector('#pgTable')!;
    if (!ranked.length) {
      table.outerHTML = '<p class="empty-note">Loop a passage and play it through: every full pass is logged with its speed.</p>';
    } else {
      table.innerHTML =
        '<thead><tr><th>Passage</th><th>Bars</th><th>Passes</th><th>Best</th><th>Last</th></tr></thead><tbody>' +
        ranked
          .map((p) => {
            const ds = Object.keys(p.byDay).sort();
            const best = Math.max(...Object.values(p.byDay).map((v) => v.best));
            return `<tr><td>${esc(nameFor(p.s, p.e))}</td><td>${p.s + 1}–${p.e + 1}</td><td>${p.passes}</td><td>${best}%</td><td>${shortDate(ds[ds.length - 1])}</td></tr>`;
          })
          .join('') +
        '</tbody>';
    }
  }
}

/** Find the note, last two weeks, newest first (nothing until it's been played). */
function drillTable(log: DrillLog) {
  const days = Object.keys(log).sort().reverse().slice(0, 14);
  if (!days.length) return '';
  const rows = days.map((d) => {
    const r = log[d];
    const pct = Math.round((r.found / Math.max(1, r.found + r.wrong)) * 100);
    return `<tr><td>${shortDate(d)}</td><td>${r.solved} of ${r.asked}</td><td>${r.found}</td><td>${r.wrong}</td><td>${pct}%</td></tr>`;
  });
  return `<section class="pg-card"><h3>Find the note</h3><table class="pg-table" id="pgDrills"><thead><tr><th>Day</th><th>Answered</th><th>Notes found</th><th>Wrong notes</th><th>Accuracy</th></tr></thead><tbody>${rows.join('')}</tbody></table></section>`;
}

/** Call and response, last two weeks, newest first (nothing until it's been played). */
function echoTable(log: EchoLog) {
  const days = Object.keys(log).sort().reverse().slice(0, 14);
  if (!days.length) return '';
  const rows = days.map((d) => {
    const r = log[d];
    const pct = Math.round((r.notes / Math.max(1, r.of + r.wrong)) * 100);
    return `<tr><td>${shortDate(d)}</td><td>${r.echoed} of ${r.rounds}</td><td>${r.notes} of ${r.of}</td><td>${r.wrong}</td><td>${pct}%</td></tr>`;
  });
  return `<section class="pg-card"><h3>Call and response</h3><table class="pg-table" id="pgEchoes"><thead><tr><th>Day</th><th>Echoed</th><th>Notes in order</th><th>Wrong notes</th><th>Accuracy</th></tr></thead><tbody>${rows.join('')}</tbody></table></section>`;
}

/** Solo reviews, last two weeks, newest first (nothing until a take has been reviewed). */
function soloTable(log: SoloLog) {
  const days = Object.keys(log).sort().reverse().slice(0, 14);
  if (!days.length) return '';
  const share = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
  const rows = days.map((d) => {
    const r = log[d];
    return `<tr><td>${shortDate(d)}</td><td>${r.takes}</td><td>${r.notes}</td><td>${share(r.inScale, r.notes)}</td><td>${share(r.strongTones, r.strong)}</td></tr>`;
  });
  return `<section class="pg-card"><h3>Solo reviews</h3><table class="pg-table" id="pgSolos"><thead><tr><th>Day</th><th>Takes</th><th>Notes</th><th>In the scale</th><th>Strong beats on chord tones</th></tr></thead><tbody>${rows.join('')}</tbody></table></section>`;
}

/** Pairs most played first. */
const rankPairs = (log: ChangesLog) =>
  Object.entries(log)
    .map(([pair, byDay]) => ({ pair, byDay, rounds: Object.values(byDay).reduce((a, d) => a + d.rounds, 0) }))
    .sort((a, b) => b.rounds - a.rounds);

/** One-minute changes: a chart of the best minute each day for the most played pairs, and a table of every pair. */
function changesSection(log: ChangesLog) {
  const pairs = rankPairs(log);
  if (!pairs.length) return '';
  const rows = pairs.map(({ pair, byDay, rounds }) => {
    const days = Object.keys(byDay).sort();
    const last = byDay[days[days.length - 1]];
    const best = Math.max(...Object.values(byDay).map((d) => d.best));
    return `<tr><td>${esc(pair)}</td><td>${best}</td><td>${last.best}</td><td>${rounds}</td><td>${shortDate(days[days.length - 1])}</td></tr>`;
  });
  return `<section class="pg-card"><h3>One-minute changes: best minute each day</h3><div class="pg-plot" id="pgChanges"></div></section>
    <section class="pg-card"><h3>Chord changes per minute</h3><table class="pg-table" id="pgChangesTable"><thead><tr><th>Chords</th><th>Personal best</th><th>Last day's best</th><th>Rounds</th><th>Last played</th></tr></thead><tbody>${rows.join('')}</tbody></table></section>`;
}

function changesChart(host: HTMLElement, log: ChangesLog) {
  const shown = rankPairs(log).slice(0, DASHES.length);
  const days = [...new Set(shown.flatMap((p) => Object.keys(p.byDay)))].sort().slice(-14);
  const series = shown.map((p) => ({ name: p.pair, values: days.map((d) => p.byDay[d]?.best ?? null) }));
  speedChart(host, days, series, { unit: '', tip: ' a minute', ref: null, fromZero: true, minTop: 20, step: 20 });
}

/** The target-note game's last two weeks for this song, newest first (nothing until it's been played). */
function targetTable(log: TargetLog) {
  const rows = Object.keys(log)
    .sort()
    .reverse()
    .slice(0, 14)
    .flatMap((d) =>
      (['tones', 'thirds'] as const)
        .filter((g) => log[d][g])
        .map((g) => {
          const r = log[d][g]!;
          const pct = Math.round((r.hits / Math.max(1, r.hits + r.misses)) * 100);
          return `<tr><td>${shortDate(d)}</td><td>${g === 'thirds' ? '3rds only' : 'Chord tones'}</td><td>${r.hits} of ${r.hits + r.misses}</td><td>${pct}%</td><td>${r.best}</td></tr>`;
        }),
    );
  if (!rows.length) return '';
  return `<section class="pg-card"><h3>Target notes: chord changes landed</h3><table class="pg-table" id="pgTargets"><thead><tr><th>Day</th><th>Aim</th><th>Landed</th><th>Accuracy</th><th>Best streak</th></tr></thead><tbody>${rows.join('')}</tbody></table></section>`;
}

// ---------------------------------------------------------------------------
// Charts (plain SVG + a hover tooltip)
// ---------------------------------------------------------------------------

const NS = 'http://www.w3.org/2000/svg';
function svgEl(tag: string, attrs: Record<string, string | number>) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}
const toDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
};
const shortDate = (d: string) => toDate(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
/** The days a chart covers: its axis then only needs the day of the month. */
const dateRange = (days: string[]) => (days.length > 1 ? `${shortDate(days[0])} to ${shortDate(days[days.length - 1])}` : shortDate(days[0]));

/** A plot as wide as its place on the page, so its text is the same size on every screen. */
function frame(host: HTMLElement, [yMin, yMax]: [number, number], step: number, yFmt: (v: number) => string, right = 8) {
  const W = Math.max(260, Math.round(host.clientWidth) || 560);
  const H = 210;
  const pad = { l: 42, r: right, t: 14, b: 26 };
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'pg-svg' }) as SVGSVGElement;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - (v - yMin) / (yMax - yMin));
  for (let v = yMin; v <= yMax + 0.001; v += step) {
    svg.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: v > yMin ? 'pg-grid' : 'pg-axis' }));
    svg.append(svgText(pad.l - 8, y(v) + 4, yFmt(v), 'end'));
  }
  host.replaceChildren(svg);
  const tip = document.createElement('div');
  tip.className = 'pg-tip';
  host.append(tip);
  return { svg, tip, W, pad, y, base: y(yMin) };
}

function svgText(x: number, y: number, text: string, anchor: string, cls = 'pg-tick') {
  const t = svgEl('text', { x, y, 'text-anchor': anchor, class: cls });
  t.textContent = text;
  return t;
}

function showTip(host: HTMLElement, tip: HTMLElement, x: number, html: string) {
  tip.innerHTML = html;
  tip.style.display = 'block';
  tip.style.left = `${Math.min(Math.max(x, 80), host.clientWidth - 80)}px`;
}

/** Round steps for an axis from 0 to at least `top`, about four of them. */
function niceStep(top: number) {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 240];
  return steps.find((s) => s * 4 >= top) ?? 480;
}

function timeChart(host: HTMLElement, rows: { d: string; mine: number; other: number }[], goal: number) {
  const top = Math.max(goal, ...rows.map((r) => r.mine + r.other));
  const step = niceStep(top);
  const { svg, tip, W, pad, y, base } = frame(host, [0, Math.ceil(top / step) * step], step, String);
  const slot = (W - pad.l - pad.r) / rows.length;
  const bw = Math.min(26, slot - 5);
  // Every other day is named, or every third on a phone.
  const every = slot < 24 ? 3 : 2;
  rows.forEach((r, i) => {
    const x = pad.l + slot * i + (slot - bw) / 2;
    // This song sits on the baseline; other songs stack above with a 2px gap.
    if (r.mine > 0) svg.append(svgEl('rect', { x, y: y(r.mine), width: bw, height: Math.max(1, base - y(r.mine)), rx: 3, class: 'pg-mine' }));
    if (r.other > 0) {
      const from = y(r.mine) - (r.mine > 0 ? 2 : 0);
      svg.append(svgEl('rect', { x, y: y(r.mine + r.other), width: bw, height: Math.max(1, from - y(r.mine + r.other)), rx: 3, class: 'pg-other' }));
    }
    if ((rows.length - 1 - i) % every === 0) svg.append(svgText(x + bw / 2, base + 18, String(toDate(r.d).getDate()), 'middle'));
    const hit = svgEl('rect', { x: pad.l + slot * i, y: pad.t, width: slot, height: base - pad.t, class: 'pg-hit' });
    hit.addEventListener('pointerenter', () =>
      showTip(host, tip, x + bw / 2, `<b>${shortDate(r.d)}</b><br>This song ${Math.round(r.mine)} min<br>Other songs ${Math.round(r.other)} min`),
    );
    svg.append(hit);
  });
  svg.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y(goal), y2: y(goal), class: 'pg-ref' }));
  svg.append(svgText(W - pad.r, y(goal) - 5, 'daily goal', 'end', 'pg-tick pg-over'));
  host.addEventListener('pointerleave', () => (tip.style.display = 'none'));
}

/** How a line chart reads its values: loop speeds in % with full tempo marked, or changes a minute. */
interface LineScale {
  unit: string;
  /** After a value in the tooltip. */
  tip: string;
  ref: { value: number; label: string } | null;
  /** Start the axis at 0; else just under the lowest value. */
  fromZero: boolean;
  minTop: number;
  step: number;
}
const SPEED: LineScale = { unit: '%', tip: '%', ref: { value: 100, label: 'full tempo' }, fromZero: false, minTop: 100, step: 25 };

function speedChart(host: HTMLElement, days: string[], series: { name: string; values: (number | null)[] }[], scale = SPEED) {
  if (!days.length) {
    host.innerHTML = '<p class="empty-note pg-empty">No looped passages yet. Drag across some bars, loop them, and each full pass is logged here with its speed.</p>';
    return;
  }
  const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const max = Math.ceil(Math.max(scale.minTop, ...values) / scale.step) * scale.step;
  const min = scale.fromZero ? 0 : Math.max(0, Math.min(max - scale.step * 2, Math.floor(Math.min(...values) / scale.step) * scale.step));
  const short = (name: string) => (name.length > 16 ? `${name.slice(0, 15)}…` : name);
  // Room at the right for each line's name.
  const room = Math.min(130, Math.max(...series.map((s) => short(s.name).length)) * 7 + 18);
  const { svg, tip, W, pad, y, base } = frame(host, [min, max], scale.step, (v) => `${v}${scale.unit}`, room);
  const x = (i: number) => (days.length === 1 ? (pad.l + W - pad.r) / 2 : pad.l + 12 + ((W - pad.l - pad.r - 20) * i) / (days.length - 1));
  // Reference: the song's written tempo.
  if (scale.ref) {
    svg.append(svgEl('line', { x1: pad.l, x2: W - pad.r, y1: y(scale.ref.value), y2: y(scale.ref.value), class: 'pg-ref' }));
    svg.append(svgText(pad.l + 4, y(scale.ref.value) - 5, scale.ref.label, 'start', 'pg-tick pg-over'));
  }
  const every = Math.ceil((days.length * 26) / (W - pad.l - pad.r));
  days.forEach((d, i) => {
    if ((days.length - 1 - i) % every === 0) svg.append(svgText(x(i), base + 18, String(toDate(d).getDate()), 'middle'));
  });
  const labels: { x: number; y: number; name: string }[] = [];
  series.forEach((s, k) => {
    const pts = s.values.map((v, i) => (v === null ? null : [x(i), y(v)])).filter((p): p is number[] => !!p);
    if (!pts.length) return;
    if (pts.length > 1) svg.append(svgEl('polyline', { points: pts.map((p) => p.join(',')).join(' '), class: `pg-line${k ? '' : ' pg-first'}`, 'stroke-dasharray': DASHES[k] }));
    pts.forEach(([px, py], i) => svg.append(svgEl('circle', { cx: px, cy: py, r: i === pts.length - 1 ? 4.5 : 2.5, class: `pg-dot${k ? '' : ' pg-first'}` })));
    const [lx, ly] = pts[pts.length - 1];
    labels.push({ x: lx, y: ly, name: short(s.name) });
  });
  // Each line is named where it ends; names nudge apart so lines that end close together stay readable.
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 15) labels[i].y = labels[i - 1].y + 15;
  const over = labels.length ? Math.max(0, labels[labels.length - 1].y - base + 2) : 0;
  for (const l of labels) svg.append(svgText(l.x + 10, l.y - over + 4, l.name, 'start', 'pg-label'));
  const cross = svgEl('line', { y1: pad.t, y2: base, class: 'pg-cross' });
  svg.append(cross);
  days.forEach((d, i) => {
    const w = days.length === 1 ? W - pad.l - pad.r : (W - pad.l - pad.r - 20) / (days.length - 1);
    const hit = svgEl('rect', { x: x(i) - w / 2, y: pad.t, width: w, height: base - pad.t, class: 'pg-hit' });
    hit.addEventListener('pointerenter', () => {
      cross.setAttribute('x1', String(x(i)));
      cross.setAttribute('x2', String(x(i)));
      cross.style.display = 'block';
      const lines = series
        .map((s, k) => (s.values[i] === null ? '' : `<span><svg viewBox="0 0 22 8"><line x1="1" x2="21" y1="4" y2="4" class="pg-line${k ? '' : ' pg-first'}" stroke-dasharray="${DASHES[k]}"/></svg>${esc(s.name)}</span><b>${s.values[i]}${scale.tip}</b>`))
        .join('');
      showTip(host, tip, x(i), `<b>${shortDate(d)}</b><div class="pg-tip-grid">${lines || (scale === SPEED ? '<span>No passes</span>' : '<span>No rounds</span>')}</div>`);
    });
    svg.append(hit);
  });
  host.addEventListener('pointerleave', () => {
    tip.style.display = 'none';
    cross.style.display = 'none';
  });
}
