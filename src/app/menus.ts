// Menus and dialogs: popups, print, backup/restore, MIDI export, install, help, about.
import { type BackupContents, makeBackup, readBackup, restoreBackup } from '../storage';
import { toast } from '../toast';
import { $, api, closePopups, persistPrefs, POPUPS, prefs, SCORE_INFO, THEMES } from './ctx';
import { setPractice } from './exercise';
import { loadBytes } from './library';
import { practiceLog } from './parts';
import { setProgress } from './progress';
import { persistSong } from './song';
import { setSoloModal } from './solo';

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

/** Download everything kept in this browser as a file. Returns how many items it holds. */
function saveBackup() {
  persistSong();
  practiceLog.flush();
  const backup = makeBackup();
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `tab-trainer-backup-${backup.exportedAt.slice(0, 10)}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return Object.keys(backup.data).length;
}

/** The backup waiting for a yes in the restore dialog. */
let toRestore: BackupContents | null = null;

/** Ask before a backup replaces what's here; null closes the dialog. */
export function setRestore(backup: BackupContents | null) {
  toRestore = backup;
  if (backup) {
    const when = backup.exportedAt?.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    const songs = `${backup.songs} song${backup.songs === 1 ? '' : 's'}`;
    $('restoreWhat').textContent = `This backup ${when ? `is from ${when} and ` : ''}has practice data for ${songs}.${backup.damaged ? ' Parts of the file are damaged and will be left out.' : ''}`;
    $<HTMLInputElement>('restoreCopy').checked = true;
  }
  $('restoreModal').hidden = !backup;
}

function restoreNow() {
  if (!toRestore) return;
  try {
    if ($<HTMLInputElement>('restoreCopy').checked) saveBackup();
    restoreBackup(toRestore.entries);
    toast(`Restored ${toRestore.entries.length} items. Reloading…`, { ms: 2000 });
    setTimeout(() => location.reload(), 1200);
  } catch (err) {
    toast(`Couldn't restore. ${(err as Error).message}`, { ms: 6000 });
  }
  setRestore(null);
}

export function init() {
  for (const [btn, menu] of POPUPS) {
    $(btn).addEventListener('click', (e) => {
      e.stopPropagation();
      closePopups(menu);
      $(menu).classList.toggle('open');
    });
    $(menu).addEventListener('click', (e) => e.stopPropagation());
  }

  document.addEventListener('click', () => closePopups());

  // Closing a menu gives focus back to the button that opened it.
  for (const b of document.querySelectorAll<HTMLElement>('.menu-close'))
    b.onclick = () => {
      closePopups();
      $(b.dataset.opener!).focus({ preventScroll: true });
    };

  $('displayItem').onclick = () => {
    closePopups();
    $('displayMenu').classList.add('open');
    $('displayMenu').querySelector<HTMLElement>('.menu-close')!.focus({ preventScroll: true });
  };

  // Exercises, Progress and the solo review are pages beside the rail: using the rail leaves them.
  document.querySelector('.rail')!.addEventListener(
    'click',
    (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.id !== 'railExercises' && !$('practiceModal').hidden) setPractice(false);
      if (b.id !== 'railProgress' && b.id !== 'goalRing' && !$('progressModal').hidden) setProgress(false);
      if (!$('soloModal').hidden) setSoloModal(false);
    },
    true,
  );

  $('printBtn').onclick = () => {
    closePopups();
    // Always print black on white, whatever sheet theme is on screen.
    const p = THEMES.paper;
    api.print(undefined, {
      // The title and credits are left off the sheet on screen (the header has them), not off paper.
      notation: { elements: new Map(SCORE_INFO.map((e) => [e, true])) },
      display: { resources: { mainGlyphColor: '#000000', secondaryGlyphColor: '#00000066', staffLineColor: p.staff, barSeparatorColor: '#000000', barNumberColor: p.barNum, scoreInfoColor: '#000000' } },
    });
  };

  $('backupBtn').onclick = () => {
    closePopups();
    toast(`Saved a backup of ${saveBackup()} items (loops, notes, practice log, settings). Recordings aren't included.`, { ms: 5000 });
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
      setRestore(readBackup(await file.text()));
    } catch (err) {
      toast(`Couldn't restore. ${(err as Error).message}`, { ms: 5000 });
    }
  };

  $('restoreGo').onclick = restoreNow;

  $('restoreCancel').onclick = () => setRestore(null);

  $('restoreClose').onclick = () => setRestore(null);

  $('restoreModal').onclick = (e) => {
    if (e.target === $('restoreModal')) setRestore(null);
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

  // Clicking outside a dialog closes it. These handlers mustn't return `false`: that would cancel
  // every click inside, so links and checkboxes would do nothing.
  $('helpModal').onclick = (e) => {
    if (e.target === $('helpModal')) setHelp(false);
  };

  $('aboutBtn').onclick = () => setAbout(true);

  $('aboutClose').onclick = () => setAbout(false);

  $('aboutModal').onclick = (e) => {
    if (e.target === $('aboutModal')) setAbout(false);
  };
}
