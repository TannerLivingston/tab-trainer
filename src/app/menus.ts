// Menus and dialogs: popups, print, backup/restore, MIDI export, install, help, about.
import { makeBackup, restoreBackup } from '../storage';
import { toast } from '../toast';
import { $, api, closePopups, persistPrefs, POPUPS, prefs, THEMES } from './ctx';
import { loadBytes, renderLibrary } from './library';
import { practiceLog } from './parts';
import { persistSong } from './song';

let installPrompt: (Event & { prompt(): Promise<void> }) | null = null;

// Opening a .gp file with the installed app (desktop Chrome/Edge file handling).
type LaunchParams = { files: { getFile(): Promise<File> }[] };

export function setHelp(open: boolean) {
  $('helpModal').hidden = !open;
  closePopups();
}

export function setAbout(open: boolean) {
  $('aboutModal').hidden = !open;
  closePopups();
}

export function init() {
  for (const [btn, menu] of POPUPS) {
    $(btn).addEventListener('click', (e) => {
      e.stopPropagation();
      closePopups(menu);
      $(menu).classList.toggle('open');
      if (menu === 'libraryMenu') renderLibrary();
    });
    $(menu).addEventListener('click', (e) => e.stopPropagation());
  }

  document.addEventListener('click', () => closePopups());

  $('printBtn').onclick = () => {
    closePopups();
    // Always print black on white, whatever sheet theme is on screen.
    const p = THEMES.paper;
    api.print(undefined, {
      display: { resources: { mainGlyphColor: '#000000', secondaryGlyphColor: '#00000066', staffLineColor: p.staff, barSeparatorColor: '#000000', barNumberColor: p.barNum, scoreInfoColor: '#000000' } },
    });
  };

  $('backupBtn').onclick = () => {
    closePopups();
    persistSong();
    practiceLog.flush();
    const backup = makeBackup();
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `tab-trainer-backup-${backup.exportedAt.slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Saved a backup of ${Object.keys(backup.data).length} items (loops, notes, practice log, settings). Recordings aren't included.`, { ms: 5000 });
  };

  $('restoreBtn').onclick = () => {
    closePopups();
    $<HTMLInputElement>('restoreInput').click();
  };

  $<HTMLInputElement>('restoreInput').onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const n = restoreBackup(JSON.parse(await file.text()));
      toast(`Restored ${n} items. Reloading…`, { ms: 2000 });
      setTimeout(() => location.reload(), 1200);
    } catch (err) {
      toast(`Couldn't restore: ${(err as Error).message}`, { ms: 5000 });
    }
  };

  $('midiBtn').onclick = () => {
    closePopups();
    api.downloadMidi();
  };

  if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e as typeof installPrompt;
    $('installBtn').hidden = false;
  });

  $('installBtn').onclick = async () => {
    closePopups();
    await installPrompt?.prompt();
    installPrompt = null;
    $('installBtn').hidden = true;
  };

  (window as unknown as { launchQueue?: { setConsumer(cb: (p: LaunchParams) => void): void } }).launchQueue?.setConsumer(async (p) => {
    const file = await p.files[0]?.getFile();
    if (file) loadBytes(new Uint8Array(await file.arrayBuffer()), file.name, true);
  });

  $('tipsClose').onclick = () => {
    $('tips').hidden = true;
    prefs.seenTips = true;
    persistPrefs();
  };

  $('tipsMore').onclick = () => {
    $('tipsClose').click();
    setHelp(true);
  };

  $('helpBtn').onclick = () => setHelp(true);

  $('shortcutHint').onclick = () => setHelp(true);

  $('helpClose').onclick = () => setHelp(false);

  $('helpModal').onclick = (e) => e.target === $('helpModal') && setHelp(false);

  $('aboutBtn').onclick = () => setAbout(true);

  $('aboutClose').onclick = () => setAbout(false);

  $('aboutModal').onclick = (e) => e.target === $('aboutModal') && setAbout(false);
}
