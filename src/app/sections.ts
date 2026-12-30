// Sections: the file's rehearsal marks plus your own, as chips you can jump to or loop.
import { toast } from '../toast';
import { $, api, app, escapeHtml, type Score, type SectionInfo, state } from './ctx';
import { clearLoop, setLoopBars } from './loops';
import { overview } from './parts';
import { persistSong } from './song';
import { seekToBar } from './transport';

export function buildSections(score: Score) {
  const bars = score.masterBars;
  const list: SectionInfo[] = [];
  bars.forEach((mb, i) => {
    if (!mb.section) return;
    list.push({ name: mb.section.text || mb.section.marker || `Section ${list.length + 1}`, letter: mb.section.marker, startBar: i, endBar: bars.length - 1 });
  });
  // Your own section marks (X), merged in bar order; a mark on the same bar as the file's wins.
  for (const u of state.userSections) {
    const at = list.findIndex((x) => x.startBar === u.bar);
    const entry = { name: u.name, letter: '', startBar: u.bar, endBar: bars.length - 1, user: true };
    if (at >= 0) list[at] = entry;
    else list.push(entry);
  }
  list.sort((a, b) => a.startBar - b.startBar);
  for (let i = 0; i < list.length - 1; i++) list[i].endBar = list[i + 1].startBar - 1;
  state.sections = list;
  app.classList.toggle('has-sections', list.length > 0);
  const host = $('sections');
  host.replaceChildren();
  list.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = `section-chip${s.user ? ' user' : ''}`;
    b.title = `Bars ${s.startBar + 1}–${s.endBar + 1}. Click to jump; with Loop on, loops this section.${s.user ? ' Right-click to rename or remove.' : ''}`;
    b.innerHTML = `${s.letter && s.letter !== s.name ? `<b>${escapeHtml(s.letter)}</b>` : ''}${escapeHtml(s.name)}`;
    b.onclick = () => onSectionClick(i);
    if (s.user)
      b.oncontextmenu = (e) => {
        e.preventDefault();
        editSection(s.startBar);
      };
    host.append(b);
  });
  overview.setSections(list);
  refreshSectionChips();
}

/**
 * Lay the section buttons out above their bars on the bar map, as wide as the room to the next one.
 * When some would be too small to read or press, they go back to a row of their own and this returns
 * null (the map then draws what fits). The spans returned are where bar numbers shouldn't go.
 */
export function placeSections(barWidth: number): [number, number][] | null {
  const host = $('sections');
  const chips = [...host.children] as HTMLElement[];
  const total = api.score?.masterBars.length ?? 0;
  const room = state.sections.map((s, i) => ((state.sections[i + 1]?.startBar ?? total) - s.startBar) * barWidth - 4);
  host.classList.add('on-map');
  for (const c of chips) c.style.cssText = '';
  const widths = chips.map((c) => c.scrollWidth + 1);
  // A pickup bar's name can go: the start is one tap on its bar, or on "Back to start".
  const small = room.map((r, i) => r < Math.max(24, i ? Math.min(widths[i], 40) : widths[i]));
  const fits = !small.slice(1).includes(true);
  host.classList.toggle('on-map', fits);
  if (!fits) return null;
  if (small[0] && chips[0]) chips[0].style.display = 'none';
  return chips.flatMap((c, i): [number, number][] => {
    if (i === 0 && small[0]) return [];
    const x = state.sections[i].startBar * barWidth;
    const w = Math.max(24, Math.min(widths[i], room[i]));
    c.style.left = `${x}px`;
    c.style.width = `${w}px`;
    return [[x, x + w]];
  });
}

/** Inline editor for naming (or removing) your own section mark at `bar`. */
export function editSection(bar: number) {
  const score = api.score;
  if (!score) return;
  const existing = state.userSections.find((u) => u.bar === bar);
  const pop = $('sectionPop');
  const input = pop.querySelector('input')!;
  pop.querySelector('.sp-title')!.textContent = `${existing ? 'Section' : 'New section'} at bar ${bar + 1}`;
  input.value = existing?.name ?? suggestSectionName(bar);
  pop.querySelector<HTMLElement>('.sp-remove')!.hidden = !existing;
  pop.hidden = false;
  input.focus();
  input.select();
  const close = () => (pop.hidden = true);
  const save = () => {
    const name = input.value.trim();
    state.userSections = state.userSections.filter((u) => u.bar !== bar);
    if (name) state.userSections.push({ bar, name });
    close();
    buildSections(score);
    persistSong();
    if (name) toast(`Section "${name}" from bar ${bar + 1}`);
  };
  pop.querySelector<HTMLElement>('.sp-save')!.onclick = save;
  pop.querySelector<HTMLElement>('.sp-remove')!.onclick = () => {
    input.value = '';
    save();
  };
  pop.querySelector<HTMLElement>('.sp-cancel')!.onclick = close;
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') save();
    if (e.key === 'Escape') close();
  };
}

function suggestSectionName(bar = state.currentBar) {
  const names = [...(bar <= 0 ? ['Intro'] : []), 'Verse', 'Chorus', 'Verse 2', 'Chorus 2', 'Bridge', 'Solo', 'Verse 3', 'Chorus 3', 'Outro'];
  const used = new Set(state.sections.map((x) => x.name));
  return names.find((n) => !used.has(n)) ?? `Section ${state.sections.length + 1}`;
}

function onSectionClick(i: number) {
  const s = state.sections[i];
  if (state.looping) {
    if (state.loopedSection === i) {
      clearLoop();
    } else {
      state.loopedSection = i;
      setLoopBars(s.startBar, s.endBar);
    }
    refreshSectionChips();
  }
  seekToBar(s.startBar);
}

export function refreshSectionChips() {
  const chips = $('sections').children;
  const cur = sectionAt(state.currentBar);
  for (let i = 0; i < chips.length; i++) {
    chips[i].classList.toggle('looped', i === state.loopedSection);
    chips[i].classList.toggle('current', i === cur);
    chips[i].setAttribute('aria-pressed', String(i === state.loopedSection));
  }
}

export function sectionAt(bar: number) {
  let idx = -1;
  state.sections.forEach((s, i) => {
    if (bar >= s.startBar) idx = i;
  });
  return idx;
}

export function init() {
  $('addSection').onclick = () => api.score && editSection(Math.max(0, state.currentBar));
}
