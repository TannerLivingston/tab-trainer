// The Exercises page: pick an exercise type and its settings, and the app writes it as a song and
// opens it like any file. Each type's fields come from its definition (src/practice), so a new
// exercise type shows up here without changes.
import { EXERCISE_TYPES, type ExerciseType, exerciseType, type Field, makeExercise, parseExerciseId, type Settings } from '../practice';
import { exerciseOf, exerciseScore } from '../practice/score';
import { targetNotesExercise } from '../practice/targetNotes';
import { CHORD_SETS } from '../practice/types';
import { voicingOptions } from '../practice/voicings';
import { keyName } from '../scales';
import { toast } from '../toast';
import { audition, chordCard, restoreFocus, strum } from './chordCards';
import { $, api, closePopups, escapeHtml, ICONS, persistPrefs, prefs, segmented, segmentedMark } from './ctx';
import { renderChanges, stopChanges } from './changes';
import { loadScore } from './library';
import { startGameWhenReady } from './mic';
import { renderRoutineEntries } from './routine';

let current: { type: ExerciseType; settings: Settings } = { type: EXERCISE_TYPES[0], settings: { ...EXERCISE_TYPES[0].defaults } };

/** The list beside the settings: a picture and a line about each exercise. */
const ABOUT: Record<string, { icon: string; text: string }> = {
  progression: { icon: ICONS.grid, text: 'Strum any progression over a band' },
  changes: { icon: ICONS.clock, text: 'Switch between two chords' },
  scales: { icon: ICONS.bars, text: 'One scale, one position, up to speed' },
  licks: { icon: ICONS.note, text: 'Short phrases in any key and box' },
  callResponse: { icon: ICONS.mic, text: 'Hear a phrase, play it back' },
  targets: { icon: ICONS.target, text: 'Land on a chord tone at each change' },
};

/** Another exercise was picked, with its usual settings. */
function setType(id: string) {
  const type = exerciseType(id)!;
  if (type === current.type) return;
  current = { type, settings: { ...type.defaults } };
  render();
}

function renderTypes() {
  const host = $('pxTypes');
  if (!host.childElementCount)
    for (const t of EXERCISE_TYPES) {
      const li = document.createElement('li');
      li.innerHTML = `<button type="button" class="lib-item menu-item" data-type="${t.id}"><span class="tile">${ABOUT[t.id]?.icon ?? ICONS.note}</span><span class="mi-text"><span class="mi-name">${escapeHtml(t.label)}</span><span class="mi-sub">${escapeHtml(ABOUT[t.id]?.text ?? '')}</span></span></button>`;
      li.querySelector('button')!.onclick = () => setType(t.id);
      host.append(li);
    }
  for (const b of host.querySelectorAll<HTMLElement>('button')) {
    const on = b.dataset.type === current.type.id;
    b.classList.toggle('current', on);
    b.setAttribute('aria-pressed', String(on));
  }
}

/** Settings you were editing when the dialog closed, kept while the same song stays open. */
let draft: { score: unknown; value: typeof current } | null = null;

/** Where the dialog starts: your draft, the exercise that's open, the last one written, or the defaults. */
function startingPoint() {
  if (draft && draft.score === api.score) return draft.value;
  const open = exerciseOf(api.score);
  const type = open && exerciseType(open.typeId);
  if (open && type) return { type, settings: { ...open.settings } };
  return (prefs.practice && parseExerciseId(prefs.practice)) || current;
}

export function setPractice(open: boolean) {
  closePopups();
  if (open) {
    current = startingPoint();
    render();
    renderRoutineEntries();
  } else {
    stopChanges();
    draft = { score: api.score, value: current };
  }
  $('practiceModal').hidden = !open;
}

/** Open the dialog on these settings (the daily routine's one-minute changes). */
export function openPracticeWith(type: ExerciseType, settings: Settings) {
  closePopups();
  stopChanges();
  current = { type, settings: { ...type.normalize(settings) } };
  render();
  renderRoutineEntries();
  $('practiceModal').hidden = false;
}

function control(field: Field<Settings>): HTMLElement {
  const id = `px-${field.id}`;
  if (field.kind === 'button') return actionControl(field, id);
  let input: HTMLInputElement | HTMLSelectElement;
  if (field.kind === 'select') {
    const sel = document.createElement('select');
    sel.className = 'select';
    fillOptions(sel, field);
    input = sel;
  } else {
    const box = document.createElement('input');
    box.className = 'px-input';
    box.type = field.kind;
    box.autocomplete = 'off';
    box.spellcheck = false;
    if (field.placeholder) box.placeholder = field.placeholder;
    if (field.min !== undefined) box.min = String(field.min);
    if (field.max !== undefined) box.max = String(field.max);
    input = box;
  }
  input.id = id;
  input.dataset.field = field.id;
  const update = () => {
    current.settings = field.set(current.settings, input.value);
    refresh(input);
  };
  // Text updates as you type; selects and numbers when they change.
  input.addEventListener(field.kind === 'text' ? 'input' : 'change', update);
  const wrap = document.createElement('div');
  wrap.className = 'px-field';
  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = field.label;
  wrap.append(label, input);
  return wrap;
}

/** A button that changes the settings when pressed ("New phrases"), lined up with the fields beside it. */
function actionControl(field: Field<Settings>, id: string): HTMLElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn px-action';
  btn.id = id;
  btn.textContent = field.label;
  if (field.title) btn.title = field.title;
  btn.onclick = () => {
    current.settings = field.set(current.settings, '');
    refresh();
    if (field.pressed) toast(field.pressed, { key: 'px-action' });
  };
  const wrap = document.createElement('div');
  wrap.className = 'px-field px-field-action';
  wrap.append(btn);
  return wrap;
}

const optionsOf = (field: Field<Settings>) => (typeof field.options === 'function' ? field.options(current.settings) : (field.options ?? []));

/** Put a select's choices in (again, when they depend on other settings and those changed). */
function fillOptions(sel: HTMLSelectElement, field: Field<Settings>) {
  const options = optionsOf(field);
  const id = JSON.stringify(options);
  if (sel.dataset.options === id) return;
  sel.dataset.options = id;
  sel.replaceChildren();
  const groups = new Map<string, HTMLElement>();
  for (const o of options) {
    let parent: HTMLElement = sel;
    if (o.group) {
      if (!groups.has(o.group)) {
        const g = document.createElement('optgroup');
        g.label = o.group;
        sel.append(g);
        groups.set(o.group, g);
      }
      parent = groups.get(o.group)!;
    }
    parent.append(new Option(o.label, o.value));
  }
}

function render() {
  const { type } = current;
  const host = $('pxFields');
  host.replaceChildren();
  renderTypes();
  $('pxForm').dataset.type = type.id;
  // Without room for the list beside the settings, the first of them is which exercise.
  if (EXERCISE_TYPES.length > 1) {
    const typeField: Field<Settings> = {
      id: 'type',
      label: 'Exercise',
      kind: 'select',
      options: EXERCISE_TYPES.map((t) => ({ value: t.id, label: t.label })),
      get: () => current.type.id,
      set: (s) => s,
    };
    const el = control(typeField);
    el.querySelector('select')!.onchange = (e) => setType((e.target as HTMLSelectElement).value);
    el.classList.add('px-wide', 'px-type');
    host.append(el);
  }
  for (const f of type.fields) host.append(control(f));
  refresh();
}

/** Show the settings in every control (except the one being typed in), the key's chords and any problem. */
function refresh(editing?: Element) {
  const { type, settings } = current;
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  for (const input of $('pxFields').querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-field]')) {
    const f = fields.get(input.dataset.field!);
    if (f && input instanceof HTMLSelectElement && typeof f.options === 'function') fillOptions(input, f);
    if (f && input !== editing) input.value = f.get(settings);
    if (input.dataset.field === 'type' && input !== editing) input.value = type.id;
  }
  const problem = type.problem(type.normalize(settings));
  $('pxProblem').textContent = problem;
  const create = $<HTMLButtonElement>('pxCreate');
  create.disabled = !!problem;
  // One-minute changes runs in the dialog; its song version is the second choice.
  const timed = type.id === 'changes';
  create.textContent = timed ? 'Open as a song' : 'Create';
  create.classList.toggle('primary', !timed);
  create.title = timed ? 'The two chords strummed back and forth as a song: loop it, slow it down, or check each change with wait mode' : '';
  renderKeyChords();
  renderChanges(type, settings, problem, (s) => {
    current.settings = { ...s };
    refresh();
  });
}

function renderKeyChords() {
  const { type, settings } = current;
  const section = $('pxKey');
  const set = CHORD_SETS.find((x) => x.id === prefs.keyChords)?.id ?? 'triads';
  const result = type.keyChords?.(type.normalize(settings), set);
  section.hidden = !result;
  if (!result) return;
  $('pxKeyTitle').textContent = `Chords in ${keyName(result.key)}`;
  segmentedMark('pxKeySet', set);
  const strip = $('pxChords');
  strip.replaceChildren();
  result.chords.forEach((c, i) => {
    const pick = type.pickVoicing;
    strip.append(
      chordCard({
        ...c,
        title: `Hear ${c.name} (${c.numeral})${c.note ? `: ${c.note}` : ''}`,
        onPlay: () => strum(c.pitches),
        // Stepping to another voicing keeps it in the settings: the exercise is written with it.
        browse:
          c.chord && c.style && pick
            ? {
                id: `key${i}`,
                options: voicingOptions(c.chord, c.style),
                step: (v) => {
                  current.settings = pick(type.normalize(current.settings), c.chord!, v.frets);
                  refresh();
                  audition(v);
                },
              }
            : undefined,
      }),
    );
  });
  restoreFocus(strip);
}

/**
 * Write an exercise and open it. Returns false (with a message) if the settings can't make one.
 * Target notes opens with its game on, unless `start` is false (a link: no mic without asking).
 */
export function openExercise(type: ExerciseType, settings: Settings, start = true): boolean {
  try {
    const ex = makeExercise(type, settings);
    const score = exerciseScore(ex);
    prefs.practice = ex.id;
    persistPrefs();
    const game = ex.type.id === targetNotesExercise.id;
    startGameWhenReady(game && start ? ex.id : null);
    loadScore(score, ex.song.title);
    if (ex.type.id === 'callResponse' && ex.settings.check === 'echo')
      toast('Call and response: press W (or Wait) and the mic checks each echo. Play, listen to the call, answer in the gap.', { ms: 6000 });
    if (game && !start) toast('Target notes: press W (or Wait) to start the game, then Space. Land on the target on beat 1 of every chord.', { ms: 6000 });
    return true;
  } catch (e) {
    toast(`Couldn't write that exercise: ${(e as Error).message}`, { ms: 5000 });
    return false;
  }
}

/** Open an exercise from its id (a ?practice= link). */
export function openExerciseId(id: string) {
  const parsed = parseExerciseId(id);
  if (parsed) openExercise(parsed.type, parsed.settings, false);
}

export function init() {
  segmented('pxKeySet', prefs.keyChords, (v) => {
    prefs.keyChords = CHORD_SETS.find((x) => x.id === v)?.id ?? 'triads';
    persistPrefs();
    renderKeyChords();
  });
  $('railExercises').onclick = () => setPractice(true);

  $('practiceClose').onclick = () => setPractice(false);
  $('practiceModal').onclick = (e) => {
    if (e.target === $('practiceModal')) setPractice(false);
  };
  const create = () => {
    if ($<HTMLButtonElement>('pxCreate').disabled || !openExercise(current.type, current.settings)) return;
    setPractice(false);
    draft = null;
  };
  $('pxCreate').onclick = create;
  // Enter in a text or number field creates it too (a <form> would, but forms can be blocked in embeds).
  $('pxForm').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      (e.target as HTMLInputElement).dispatchEvent(new Event('change'));
      create();
    }
  });
}
