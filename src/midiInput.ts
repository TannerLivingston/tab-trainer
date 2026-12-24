// MIDI input (a MIDI guitar pickup, or any MIDI instrument) for wait mode: exact notes, any number
// at once, with no microphone guesswork. Web MIDI works in Chrome, Edge and Firefox, not Safari.

export class MidiInput {
  private access: MIDIAccess | null = null;
  running = false;

  /** `channel` is 0–15; a guitar synth in mono mode sends each string on its own channel. */
  constructor(private onNote: (midi: number, velocity: number, channel: number) => void) {}

  static get supported() {
    return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  }

  /** Start listening to every connected input (and any plugged in later). Returns their names. */
  async start(): Promise<string[]> {
    this.running = true;
    if (!this.access) {
      try {
        this.access = await navigator.requestMIDIAccess();
      } catch (err) {
        this.running = false;
        throw err;
      }
      this.access.onstatechange = () => this.running && this.bind();
    }
    // stop() may have been called while the permission prompt was up.
    if (this.running) this.bind();
    return this.devices;
  }

  stop() {
    this.running = false;
    this.access?.inputs.forEach((input) => (input.onmidimessage = null));
  }

  get devices(): string[] {
    const names: string[] = [];
    this.access?.inputs.forEach((input) => input.state === 'connected' && names.push(input.name || 'MIDI input'));
    return names;
  }

  private bind() {
    this.access?.inputs.forEach((input) => {
      input.onmidimessage = (e) => {
        const d = e.data;
        if (!d || d.length < 3) return;
        // Note-on with a velocity (a note-on with velocity 0 is a note-off).
        if ((d[0] & 0xf0) === 0x90 && d[2] > 0) this.onNote(d[1], d[2], d[0] & 0x0f);
      };
    });
  }
}
