/** Push-to-talk: hold, record, transcribe. Every failure ends in one clear sentence. */
export interface TalkDeps {
  /** Speech to text; null when it failed. */
  stt(audio: Blob): Promise<string | null>;
  sttReady(): Promise<boolean>;
  onListening(on: boolean): void;
  onText(text: string): void;
  onError(message: string): void;
  onBusy?(busy: boolean): void;
  /** Replaceable for tests. */
  getStream?(): Promise<MediaStream>;
  createRecorder?(stream: MediaStream): MediaRecorder;
}

const MIN_MS = 300;
const MAX_MS = 20_000;
/** Recording goes on for this long after the key comes up: the last word is still in the air. */
const TAIL_MS = 250;
/** The microphone is given back when nobody has spoken for this long. */
const KEEP_OPEN_MS = 5 * 60_000;
const FORMATS = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];

function micError(e: unknown): string {
  const name = e instanceof Error || (typeof DOMException !== 'undefined' && e instanceof DOMException) ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The microphone is blocked. Allow it for this page in the browser, or type your message.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone found. You can type to VESTA instead.';
  if (name === 'NotReadableError') return 'The microphone is in use by another program.';
  return 'The microphone could not be opened. You can type to VESTA instead.';
}

/**
 * The first word of an order is the verb, and a recording that begins late loses it: "place a Scorch" with 150 ms missing is heard
 * as "a scorch", with 400 ms as "scorch" (tried with synthesized speech). So nothing stands between the key and the recorder:
 * - the microphone is opened once and stays open between presses (opening it takes a few hundred milliseconds every time), until
 *   the battle ends or nobody has spoken for five minutes;
 * - whether the recogniser is there is asked beside the recording, not before it, once it has been there before;
 * - the recording goes on for a moment after the key comes up.
 */
export class PushToTalk {
  /** Counts presses: anything asynchronous that belongs to an older press is ignored. */
  private press = 0;
  private held = false;
  private recorder: MediaRecorder | null = null;
  private limit: ReturnType<typeof setTimeout> | undefined;
  private tail: { timer: ReturnType<typeof setTimeout>; end: () => void } | null = null;
  private stream: MediaStream | null = null;
  private idle: ReturnType<typeof setTimeout> | undefined;
  /** What the recogniser said of itself last time. Null: not asked yet. */
  private ready: boolean | null = null;

  constructor(private readonly d: TalkDeps) {
    // Known by the first press, so that it does not have to wait for the answer.
    void this.d.sttReady().then((ok) => { this.ready ??= ok; }, () => undefined);
  }

  async start(): Promise<void> {
    if (this.held) return;
    this.held = true;
    const press = ++this.press;
    this.tail?.end(); // a press on the heels of the last one: that recording ends now
    clearTimeout(this.idle);
    const asked = this.d.sttReady().then((ok) => (this.ready = ok), () => (this.ready = false));
    // A recogniser that was away last time, or was never heard of, is asked first: no microphone is opened for nothing.
    if (this.ready !== true && !(await asked)) return this.fail(press, 'Voice input is offline. You can type to VESTA instead.');
    if (press !== this.press || !this.held) return;
    let stream = this.stream;
    if (!stream) {
      try {
        stream = await (this.d.getStream ?? openMic)();
      } catch (e) {
        return this.fail(press, micError(e));
      }
      if (press !== this.press || !this.held) return stream.getTracks().forEach((t) => t.stop()); // let go while the browser was asking
      this.stream = stream;
    }
    try {
      const rec = (this.d.createRecorder ?? record)(stream);
      const chunks: Blob[] = [];
      const began = performance.now();
      let spoken = 0;
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        this.rest();
        if (press === this.press) void this.finish(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), spoken || performance.now() - began);
      };
      rec.start();
      this.recorder = rec;
      this.ended = () => { spoken = performance.now() - began; };
      this.limit = setTimeout(() => this.stop(), MAX_MS);
      this.d.onListening(true);
    } catch (e) {
      this.close();
      return this.fail(press, micError(e));
    }
    // Asked beside the recording: if the recogniser has gone since the last time, say so and throw the recording away.
    if (!(await asked) && press === this.press) {
      this.press++;
      this.stop(true);
      this.held = false;
      this.d.onError('Voice input is offline. You can type to VESTA instead.');
    }
  }

  /** How long the key was held, noted when it comes up. */
  private ended: () => void = () => undefined;

  /** The key came up. `now`: without the moment for the last word. */
  stop(now = false): void {
    this.held = false;
    clearTimeout(this.limit);
    const rec = this.recorder;
    this.recorder = null;
    if (!rec) return;
    this.ended();
    const end = (): void => {
      if (this.tail?.end === end) {
        clearTimeout(this.tail.timer);
        this.tail = null;
      }
      this.d.onListening(false);
      if (rec.state !== 'inactive') rec.stop();
    };
    if (now) return end();
    this.tail = { timer: setTimeout(end, TAIL_MS), end };
  }

  dispose(): void {
    this.press++;
    this.stop(true);
    this.tail?.end();
    this.close();
  }

  /** The microphone stays open for the next press, and is given back after a while of silence. */
  private rest(): void {
    clearTimeout(this.idle);
    if (this.stream) this.idle = setTimeout(() => { if (!this.recorder) this.close(); }, KEEP_OPEN_MS);
  }

  private close(): void {
    clearTimeout(this.idle);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  private fail(press: number, message: string): void {
    if (press !== this.press) return;
    this.held = false;
    this.d.onError(message);
  }

  private async finish(audio: Blob, ms: number): Promise<void> {
    if (ms < MIN_MS || !audio.size) return this.d.onError('Hold the key while you speak.');
    const press = this.press;
    this.d.onBusy?.(true);
    let text: string | null = null;
    try {
      text = await this.d.stt(audio);
    } catch {
      text = null;
    } finally {
      this.d.onBusy?.(false);
    }
    if (press !== this.press) return;
    const said = text?.trim();
    if (said && /[\p{L}\p{N}]/u.test(said)) this.d.onText(said);
    else this.d.onError(text === null ? 'Speech recognition did not answer. Try again, or type.' : 'I could not make out any words. Try again.');
  }
}

function openMic(): Promise<MediaStream> {
  // Missing on insecure origins: anything but https and localhost.
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    return Promise.reject(new Error('unsupported'));
  }
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}

function record(stream: MediaStream): MediaRecorder {
  const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
  return new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
}
