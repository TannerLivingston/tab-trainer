import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** localStorage with room for `max` characters, like a browser's quota. */
class FakeStorage {
  map = new Map<string, string>();
  constructor(private max = Infinity) {}
  get length() {
    return this.map.size;
  }
  key = (i: number) => [...this.map.keys()][i] ?? null;
  getItem = (k: string) => this.map.get(k) ?? null;
  removeItem = (k: string) => void this.map.delete(k);
  setItem = (k: string, v: string) => {
    const others = [...this.map].reduce((n, [key, val]) => n + (key === k ? 0 : key.length + val.length), 0);
    if (others + k.length + v.length > this.max) throw new DOMException('full', 'QuotaExceededError');
    this.map.set(k, v);
  };
}

let store: FakeStorage;
let storage: typeof import('../src/storage');
const use = async (max?: number) => {
  store = new FakeStorage(max);
  vi.stubGlobal('localStorage', store);
  vi.stubGlobal('window', globalThis);
  vi.resetModules(); // `frozen` lasts until the page reloads
  storage = await import('../src/storage');
};
beforeEach(() => use());
afterEach(() => vi.unstubAllGlobals());

const file = (data: Record<string, unknown>, extra = {}) =>
  JSON.stringify({ app: 'woodshed', version: 1, exportedAt: '2026-11-03T10:00:00.000Z', data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)])), ...extra });

describe('reading a backup', () => {
  it('says when it was made and how many songs it has', () => {
    const b = storage.readBackup(file({ 'woodshed.prefs': {}, 'woodshed.song.a': {}, 'woodshed.song.b': {}, 'other.app': {} }));
    expect(b.exportedAt?.toISOString()).toBe('2026-11-03T10:00:00.000Z');
    expect(b.songs).toBe(2);
    expect(b.entries.map(([k]) => k)).toEqual(['woodshed.prefs', 'woodshed.song.a', 'woodshed.song.b']);
  });
  it('copes with a missing or odd date', () => {
    expect(storage.readBackup(file({ 'woodshed.prefs': {} }, { exportedAt: undefined })).exportedAt).toBeNull();
    expect(storage.readBackup(file({ 'woodshed.prefs': {} }, { exportedAt: '<b>soon</b>' })).exportedAt).toBeNull();
  });
  it.each([
    ['text that is not JSON', 'hello', /isn't a Tab Trainer backup/],
    ['null', 'null', /isn't a Tab Trainer backup/],
    ['another app’s file', '{"app":"other","data":{}}', /isn't a Tab Trainer backup/],
    ['no entries', file({}), /empty/],
    ['an entry that is not JSON', '{"app":"woodshed","data":{"woodshed.prefs":"{oops"}}', /damaged/],
  ])('refuses %s', (_what, text, message) => expect(() => storage.readBackup(text)).toThrow(message));
});

describe('restoring a backup', () => {
  it('brings back what was backed up, and nothing saves over it before the reload', () => {
    storage.savePrefs({ ...storage.loadPrefs(), zoom: 120 });
    store.setItem('woodshed.song.a', '{"speed":70}');
    const text = JSON.stringify(storage.makeBackup());
    storage.savePrefs({ ...storage.loadPrefs(), zoom: 90 });
    store.setItem('woodshed.song.a', '{"speed":100}');
    storage.restoreBackup(storage.readBackup(text).entries);
    storage.savePrefs({ ...storage.loadPrefs(), zoom: 50 });
    expect(storage.loadPrefs().zoom).toBe(120);
    expect(storage.loadSong('woodshed.song.a')).toEqual({ speed: 70 });
    expect(storage.storageFrozen()).toBe(true);
  });

  it('changes nothing when it does not fit, and saving carries on', async () => {
    await use(600);
    store.setItem('woodshed.song.a', '{"speed":70}');
    store.setItem('woodshed.log', JSON.stringify({ days: {}, titles: { a: 'x'.repeat(300) } }));
    const before = new Map(store.map);
    const { entries } = storage.readBackup(file({ 'woodshed.song.a': { speed: 1 }, 'woodshed.song.new': { speed: 2 }, 'woodshed.log': { days: {}, titles: { a: 'y'.repeat(900) } } }));
    expect(() => storage.restoreBackup(entries)).toThrow(/Nothing was changed/);
    expect(Object.fromEntries(store.map)).toEqual(Object.fromEntries(before));
    expect(storage.storageFrozen()).toBe(false);
    storage.saveMeta('a.gp', { title: 'A', artist: '', tracks: 1, bars: 1, key: 'a' });
    expect(storage.loadMeta()['a.gp'].title).toBe('A');
  });
});
