// Audio watchdog: Safari can leave Web Audio stalled after the Mac sleeps or the output device
// changes. Once playback starts, check the synth's audio clock is moving; if it isn't, wake it,
// then rebuild the audio engine, then try the backup output route, and failing all that say how to
// get sound back (and offer the sound check).
import * as alphaTab from '@coderline/alphatab';
import { resetPluck } from '../pluck';
import { outputRoute, setOutputRoute } from '../tone';
import { toast } from '../toast';
import { activeTone, api, isPlaying, persistPrefs, prefs, setPlaying } from './ctx';
import { waitMuted } from './mic';
import { loadSoundBank } from './song';
import { setSoundCheck } from './soundCheck';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let audioCheckTimer = 0;
/** Once playback starts, check shortly afterwards that the audio is really flowing. */
export function watchAudio(playing: boolean) {
  clearTimeout(audioCheckTimer);
  if (playing) audioCheckTimer = window.setTimeout(checkAudio, 600);
}

/** Engine rebuilds since the audio last flowed. */
let rebuilds = 0;

/** alphaTab's Web Audio context (not in its typed API; absent when playing a recording). */
export function synthContext(): AudioContext | null {
  return (api.player?.output as { context?: AudioContext | null } | undefined)?.context ?? null;
}

async function audioFlowing(ctx: AudioContext) {
  if (ctx.state !== 'running') return false;
  const t0 = ctx.currentTime;
  await sleep(400);
  return ctx.currentTime > t0;
}

async function checkAudio() {
  const ctx = synthContext();
  if (!ctx || !isPlaying()) return;
  if (await audioFlowing(ctx)) return void (rebuilds = 0);
  // Safari's "interrupted" state needs a resume(), which can also hang; don't wait on it forever.
  await Promise.race([ctx.resume().catch(() => {}), sleep(800)]);
  if (!isPlaying() || synthContext() !== ctx) return;
  if (await audioFlowing(ctx)) return void (rebuilds = 0);
  if (rebuilds === 0) return rebuildAudio('The audio had stalled, so it was restarted. Press play to carry on.');
  if (rebuilds === 1 && outputRoute() === 'direct') {
    useBackupRoute(true);
    return rebuildAudio('The audio stalled again, so playback now uses the backup audio route. Press play to carry on.');
  }
  setPlaying(false);
  const safari = /^((?!chrome|chromium|android).)*safari/i.test(navigator.userAgent);
  toast(
    safari
      ? "Safari's audio has stopped working. Quit Safari completely (⌘Q) and reopen it to get the sound back."
      : "The browser's audio has stopped working. Close the browser completely and reopen it to get the sound back.",
    { key: 'audio', ms: 15000, action: { label: 'Sound check', run: () => setSoundCheck(true) } },
  );
}

/** Send playback straight to the speakers, or through the backup route (an audio element). */
export function useBackupRoute(on: boolean) {
  prefs.audioOutput = on ? 'element' : 'direct';
  persistPrefs();
  setOutputRoute(prefs.audioOutput);
}

/** Start a fresh audio engine by hand (from the sound check). */
export function restartAudio() {
  return rebuildAudio('Started a fresh audio engine. Press play to carry on.');
}

/** Replace alphaTab's player, and with it the AudioContext. Volume, speed and looping carry over. */
async function rebuildAudio(message: string) {
  rebuilds++;
  const tick = api.tickPosition;
  const range = api.playbackRange;
  // Pause first so the app sees playback stop; a stalled player may never confirm it.
  await new Promise<void>((done) => {
    let off: (() => void) | undefined;
    const finish = () => {
      clearTimeout(timer);
      off?.();
      done();
    };
    const timer = setTimeout(finish, 1000);
    api.pause();
    off = api.playerStateChanged.on((e) => e.state === alphaTab.synth.PlayerState.Paused && finish());
  });
  api.settings.player.playerMode = alphaTab.PlayerMode.Disabled;
  api.updateSettings();
  api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
  api.updateSettings();
  resetPluck();
  loadSoundBank(activeTone());
  api.loadMidiForScore();
  if (waitMuted && api.score) api.changeTrackMute([api.score.tracks[waitMuted.track]], true);
  toast(message, { key: 'audio', ms: 6000 });
  // The new player only takes a position once its sounds and MIDI are in.
  for (let i = 0; i < 100 && !api.isReadyForPlayback; i++) await sleep(100);
  if (isPlaying()) return;
  api.playbackRange = range;
  api.tickPosition = tick;
}
