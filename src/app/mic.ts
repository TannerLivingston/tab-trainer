// Microphone and MIDI input: wait mode (and its target-note game) and the tuner.
import { MidiInput } from '../midiInput';
import { type PitchReading } from '../pitch';
import { pluck } from '../pluck';
import { toast } from '../toast';
import { stringColor } from '../strings';
import { noteName, tuningInfo } from '../tuning';
import { makeTargets, type TargetMode, type TargetResult, type TargetTally } from '../targetGame';
import { exerciseOf } from '../practice/score';
import { targetNotesExercise } from '../practice/targetNotes';
import { type WaitStatus } from '../waitMode';
import { $, api, app, type Beat, closePopups, escapeHtml, ICONS, prefs, state } from './ctx';
import { changesOn } from './changes';
import { drillOn, setDrill } from './drill';
import { callExercise, echoRounds, resetEcho } from './echo';
import { chordSpans, spellPc } from './fretboardAids';
import { fretNotes } from './fretboardPanel';
import { echoGame, fretboard, listener, midiIn, practiceLog, targetGame, waitMode } from './parts';
import { setSource } from './recording';
import { soloOn } from './solo';

export let waitMuted: { track: number; wasMuted: boolean } | null = null;

async function ensureMic() {
  if (listener.running) return true;
  try {
    await listener.start();
    return listener.running; // false if it was stopped before it opened
  } catch (err) {
    toast(micErrorMessage(err), { ms: 7000 });
    return false;
  }
}

/** Say why the microphone failed, so the fix is obvious (site permission, OS permission, no mic, http). */
function micErrorMessage(err: unknown) {
  const name = (err as DOMException)?.name ?? '';
  const msg = String((err as Error)?.message ?? '');
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return `The microphone only works over https or on localhost — this page is on ${location.host}.`;
  if (name === 'NotAllowedError' && /system/i.test(msg))
    return 'Your computer is blocking this browser from the microphone. Allow it in System Settings → Privacy & Security → Microphone, then reload.';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Microphone access was blocked for this site. Allow it in the address bar\'s site settings (Safari: Safari → Settings for This Website), then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone found. Plug one in (or pick an input in your system sound settings) and try again.';
  if (name === 'NotReadableError' || name === 'AbortError')
    return 'The microphone is busy or blocked by the system. Close other apps using it and try again.';
  return `Microphone unavailable${name ? ` (${name}${msg ? `: ${msg}` : ''})` : ''}.`;
}

/** Wait mode is on: waiting for each note, or playing the target-note game. */
export const waitOn = () => waitMode.active || targetGame.active || echoGame.active;

/** Wait mode is on, or about to be: its input is still starting. */
export const waitWanted = () => waitOn() || inputStarting('wait');

export const toggleWait = () => setWait(!waitWanted());

/** What listens to the player, besides the tuner. */
type InputUser = 'wait' | 'drill' | 'changes' | 'solo';

/** Features whose input is still starting (the permission prompt can be up for a while). */
const starting = new Map<InputUser, symbol>();

export const inputStarting = (user: InputUser) => starting.has(user);

/**
 * `user` is done with the microphone and MIDI, or no longer wants the input it asked for. Whatever
 * nothing else is using, or waiting for, stops.
 */
export function releaseInput(user?: InputUser) {
  if (user) starting.delete(user);
  if (starting.size || waitOn() || drillOn() || changesOn() || soloOn()) return;
  midiIn.stop();
  if ($('tunerModal').hidden) listener.stop();
}

function muteForWait(on: boolean) {
  const score = api.score;
  if (!score) return;
  if (on) {
    const t = score.tracks[state.fbTrack];
    waitMuted = { track: t.index, wasMuted: t.playbackInfo.isMute };
    api.changeTrackMute([t], true);
  } else if (waitMuted) {
    const t = score.tracks[waitMuted.track];
    if (t && !waitMuted.wasMuted) api.changeTrackMute([t], false);
    waitMuted = null;
  }
}

export function moveWaitMute() {
  muteForWait(false);
  muteForWait(true);
  waitMode.build();
}

/**
 * Start whichever input wait mode listens to, for `user`. Returns a description, null if it can't
 * listen (it has said why), or undefined if `user` was turned off, or asked again, in the meantime.
 */
export async function startInput(user: InputUser): Promise<string | null | undefined> {
  const claim = Symbol(user);
  starting.set(user, claim);
  const how = await openInput();
  if (starting.get(user) !== claim) return undefined;
  starting.delete(user);
  return how;
}

async function openInput(): Promise<string | null> {
  if (prefs.waitInput === 'midi') {
    if (!MidiInput.supported) {
      toast("This browser can't use MIDI instruments (Chrome, Edge and Firefox can). Listening with the microphone instead.", { ms: 6000 });
    } else {
      try {
        const devices = await midiIn.start();
        return devices.length ? `listening to ${devices.join(', ')}` : 'no MIDI instrument connected yet: plug one in and it will be picked up';
      } catch {
        toast('MIDI access was blocked for this site. Allow it in the site settings, or switch wait mode to the microphone in Display.', { ms: 7000 });
        return null;
      }
    }
  }
  return (await ensureMic()) ? 'listening with the microphone' : null;
}

/**
 * Which target-note game wait mode plays, or null to wait for each note of the tab. A backing
 * track's lead part has no notes, so there the game is the only thing wait mode can do.
 */
function gameMode(): TargetMode | null {
  // A Target notes exercise aims where its settings say.
  const aim = exerciseAim();
  if (aim) return aim;
  if (prefs.waitFor !== 'notes') return prefs.waitFor;
  // Call and response in free mode: the call is not yours to play, so aim at chord tones instead.
  if (callExercise()) return 'tones';
  const track = api.score?.tracks[state.fbTrack];
  const hasNotes = !!track?.staves[0]?.bars.some((b) => b.voices.some((v) => v.beats.some((x) => !x.isRest && x.notes.length)));
  return hasNotes ? null : 'tones';
}

/** The open song is a Target notes exercise: what it aims at, else null. */
function exerciseAim(): TargetMode | null {
  const ex = exerciseOf(api.score);
  return ex?.typeId === targetNotesExercise.id ? targetNotesExercise.normalize(ex.settings).aim : null;
}

/** An exercise to start the target-note game on once its music is ready (Target notes opens with the game on). */
let startGameOn: string | null = null;
export function startGameWhenReady(exerciseId: string | null) {
  startGameOn = exerciseId;
}

let game: TargetMode = 'tones';
let lastResult: TargetResult | null = null;

export async function setWait(on: boolean) {
  if (!api.score) return;
  const mode = on ? gameMode() : null;
  const echo = on ? echoRounds() : [];
  if (on && !echo.length && mode && !chordSpans().length) {
    toast('No chords to aim for here: the target-note game needs chord names in the song, or strummed chords in the tab.', { ms: 5000 });
    return;
  }
  if (on && drillOn()) await setDrill(false);
  const how = on ? await startInput('wait') : null;
  if (on && !how) return;
  if (on && echo.length) {
    resetEcho();
    echoGame.start(echo, api.tickPosition);
    toast(`Call and response: listen to each phrase, then play it back in the gap after it. Right notes in the right order count; timing is up to you (${how}; headphones help the mic hear only you).`, { ms: 6000 });
  } else if (on && mode) {
    game = mode;
    lastResult = null;
    targetGame.start(makeTargets(chordSpans(), mode), api.tickPosition);
    toast(
      `Target notes: land on ${mode === 'thirds' ? "each chord's 3rd" : 'a chord tone'} on beat 1 of every chord. The music keeps going (${how}; headphones help the mic hear only you).`,
      { ms: 6000 },
    );
  } else if (on) {
    if (state.useBackingTrack) setSource(false, true);
    muteForWait(true);
    waitMode.start();
    toast(`Wait mode: ${api.score.tracks[state.fbTrack].name} is muted. You play it; playback waits for each note (${how}).`, { ms: 5000 });
  } else {
    targetGame.stop();
    echoGame.stop();
    waitMode.stop();
    muteForWait(false);
    releaseInput('wait');
  }
  app.classList.toggle('wait-on', on);
  $('waitBtn').classList.toggle('on', on);
}

/** The song's chords moved (new MIDI, another track, a re-fingering): aim at the new ones. */
export function refreshTargets() {
  if (targetGame.active) targetGame.setTargets(makeTargets(chordSpans(), game));
}

export function onTargetResult(r: TargetResult, tally: TargetTally) {
  lastResult = r;
  practiceLog.recordTarget(game, r.hit, tally.streak);
  renderTargetStatus();
  const pill = $('waitPill');
  pill.classList.remove('hit', 'miss');
  void pill.offsetWidth; // restart the flash
  pill.classList.add(r.hit ? 'hit' : 'miss');
}

/** The wait pill during the target-note game: what to land on next, what you played, the tally. */
export function renderTargetStatus() {
  const pill = $('waitPill');
  if (!targetGame.active) return;
  // Past the last chord of a loop, the next one to land on is back at its start.
  const range = api.isLooping ? api.playbackRange : null;
  const t = targetGame.current ?? (range ? targetGame.targetFrom(range.startTick) : null);
  const tl = targetGame.tally;
  pill.classList.add('show');
  pill.classList.remove('waiting');
  pill.dataset.hits = String(tl.hits);
  pill.dataset.misses = String(tl.misses);
  const name = t ? escapeHtml(t.chord.name) : '';
  const aim = !t ? 'Done: no more chords' : t.role === 'third' ? `Land on the 3rd of <b>${name}</b> (${spellPc(t.chord.third!)})` : `Land on a chord tone of <b>${name}</b>`;
  const r = lastResult;
  const last = r
    ? `<span class="wp-last ${r.hit ? 'hit' : 'miss'}">${r.hit ? '✓' : '✗'} ${r.heard === null ? 'nothing heard' : `${spellPc(r.heard)}${r.heardRole ? ` (${r.heardRole})` : ''}`} on ${escapeHtml(r.target.chord.name)}</span>`
    : '';
  pill.innerHTML = `<span class="wp-aim">${aim}</span>${HEARD}${last}<span class="wp-stats"><b>${tl.hits}</b> hit, <b>${tl.misses}</b> missed${tl.streak > 1 ? `, streak <b>${tl.streak}</b>` : ''}</span>`;
}

/** The part of the wait bar that shows what the microphone hears (see showHeard). */
export const HEARD = `<span class="wp-heard" title="What the microphone hears">${ICONS.mic}<span class="wp-level"></span><span>hearing <i>–</i></span></span>`;

function describeTarget(beat: Beat) {
  const staff = beat.voice.bar.staff;
  const notes = beat.notes.filter((n) => n.fret >= 0 && !n.isDead && !n.isTieDestination);
  const names = notes.map((n) => noteName(n.realValue + state.pitch));
  const where = notes.length === 1 ? `, string ${staff.tuning.length - notes[0].string + 1}, ${notes[0].fret ? `fret ${notes[0].fret}` : 'open'}` : '';
  return `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join('')}${where}`;
}

export function renderWaitStatus(s: WaitStatus) {
  const pill = $('waitPill');
  if (!waitMode.active) {
    pill.classList.remove('show', 'waiting');
    return;
  }
  pill.classList.add('show');
  pill.classList.toggle('waiting', !!s.waiting);
  const stats = `${HEARD}<span class="wp-stats"><b>${s.inTime}</b> in time, <b>${s.waited}</b> waited</span>`;
  if (s.waiting) {
    pill.innerHTML = `<span class="wp-aim">Your turn: <b>${escapeHtml(describeTarget(s.waiting.beat))}</b></span>${stats}`;
    if (app.classList.contains('show-fretboard')) fretboard.show(fretNotes(s.waiting.beat));
  } else if (s.next) {
    pill.innerHTML = `<span class="wp-aim">Next: <b>${escapeHtml(describeTarget(s.next.beat))}</b></span>${stats}`;
  } else {
    pill.innerHTML = `<span class="wp-aim">Listening</span>${stats}`;
  }
}

// Live "hearing" readout, so it's obvious whether the mic picks up your guitar and which note.
let hearingAt = 0;

export const isTargetNote = (midi: number) =>
  echoGame.active
    ? !!echoGame.current?.notes.some((n) => (((midi - state.pitch - n.pc) % 12) + 12) % 12 === 0)
    : targetGame.active
    ? !!targetGame.current?.pcs.includes((((midi - state.pitch) % 12) + 12) % 12)
    : !!waitMode.current?.pitches.some((p) => (midi - state.pitch - p) % 12 === 0);

export function showHeard(text: string, level: number, match: boolean) {
  const el = document.querySelector<HTMLElement>('#waitPill .wp-heard');
  if (!el) return;
  el.style.setProperty('--level', level.toFixed(2));
  el.querySelector('i')!.textContent = text;
  el.classList.toggle('match', match);
}

export function renderWaitHearing(r: PitchReading) {
  const now = performance.now();
  if (now - hearingAt < 80 || midiIn.running) return;
  hearingAt = now;
  const level = Math.min(1, Math.sqrt(r.rms / 0.08));
  // A chord shows how many of its notes are sounding; a single note shows what's heard.
  const chord = waitMode.chordProgress;
  if (chord) return showHeard(`${chord.heard}/${chord.of} notes`, level, chord.heard === chord.of);
  const clear = r.clarity > 0.85 && !Number.isNaN(r.midi);
  showHeard(clear ? noteName(Math.round(r.midi)) : '–', level, clear && isTargetNote(Math.round(r.midi)));
}

// Tuner
let tunerStrings: number[] = [];
/** Colour classes of the strings above, low to high. */
let tunerColors: string[] = [];

export function setTuner(open: boolean) {
  closePopups();
  $('tunerModal').hidden = !open;
  if (!open) return releaseInput();
  const track = api.score?.tracks[state.fbTrack];
  const staff = track?.staves[0];
  const tun = track ? tuningInfo(track) : null;
  tunerStrings = staff && tun ? [...staff.tuning].reverse().map((m) => m + staff.capo) : [40, 45, 50, 55, 59, 64];
  $('tunerTuning').textContent = tun ? `${tun.name}${tun.capo ? `, capo ${tun.capo}` : ''}` : 'Standard';
  const tuning = staff && tun ? staff.tuning : [];
  tunerColors = tunerStrings.map((_, i) => `st-${stringColor(tunerStrings.length - 1 - i, tuning)}`);
  const host = $('tunerStrings');
  host.replaceChildren();
  tunerStrings.forEach((m, i) => {
    const b = document.createElement('button');
    b.className = `tuner-string ${tunerColors[i]}`;
    b.innerHTML = `<b>${noteName(m)}</b><span>${tunerStrings.length - i}</span>`;
    b.title = `Play reference ${noteName(m)}`;
    b.onclick = () => pluck(m);
    host.append(b);
  });
  if (!$('tunerTicks').childElementCount) {
    // A tick every 5 cents, longer every 25, with "in tune" the longest.
    for (let c = -50; c <= 50; c += 5) {
      const a = (c / 50) * (Math.PI / 2.6);
      const inner = c === 0 ? 108 : c % 25 === 0 ? 113 : 121;
      const [x1, y1, x2, y2] = [150 + Math.sin(a) * 134, 150 - Math.cos(a) * 134, 150 + Math.sin(a) * inner, 150 - Math.cos(a) * inner];
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      Object.entries({ x1, y1, x2, y2, class: c === 0 ? 'td-tick td-zero' : Math.abs(c) <= 5 ? 'td-tick td-near' : 'td-tick' }).forEach(([k, v]) => l.setAttribute(k, String(v)));
      $('tunerTicks').append(l);
    }
  }
  ensureMic().then((ok) => !ok && !$('tunerModal').hidden && setTuner(false));
}

let smoothCents = 0;

export function renderTuner(r: PitchReading) {
  const note = $('tunerNote');
  if (!r.freq || r.clarity < 0.8) {
    $('tunerCents').textContent = r.rms < 0.006 ? 'Play a string' : 'Listening…';
    return;
  }
  const nearest = Math.round(r.midi);
  const cents = (r.midi - nearest) * 100;
  smoothCents = smoothCents * 0.6 + cents * 0.4;
  note.textContent = noteName(nearest);
  const inTune = Math.abs(smoothCents) < 5;
  $('tunerCents').textContent = inTune ? `In tune, ${r.freq.toFixed(1)} Hz` : `${Math.abs(smoothCents).toFixed(0)} cents ${smoothCents > 0 ? 'sharp' : 'flat'}, ${r.freq.toFixed(1)} Hz`;
  $('tunerModal').classList.toggle('in-tune', inTune);
  const angle = (Math.max(-50, Math.min(50, smoothCents)) / 50) * (180 / 2.6);
  $('tunerNeedle').setAttribute('transform', `rotate(${angle} 150 150)`);
  let closest = 0;
  tunerStrings.forEach((m, i) => Math.abs(r.midi - m) < Math.abs(r.midi - tunerStrings[closest]) && (closest = i));
  // The needle takes the colour of the string you're on.
  $('tunerDial').setAttribute('class', `tuner-svg ${tunerColors[closest]}`);
  $('tunerStrings').querySelectorAll('.tuner-string').forEach((b, i) => b.classList.toggle('near', i === closest && Math.abs(r.midi - tunerStrings[closest]) < 1.5));
}

export function init() {
  $('waitBtn').onclick = toggleWait;

  api.midiLoad.on(() => {
    const ex = exerciseOf(api.score);
    if (!startGameOn || ex?.id !== startGameOn) return;
    startGameOn = null;
    if (!waitOn()) setWait(true);
  });

  $('tunerMenuBtn').onclick = () => setTuner(true);

  $('tunerClose').onclick = () => setTuner(false);

  $('tunerModal').onclick = (e) => {
    if (e.target === $('tunerModal')) setTuner(false);
  };
}
