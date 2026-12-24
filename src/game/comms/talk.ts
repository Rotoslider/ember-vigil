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
const FORMATS = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];

function micError(e: unknown): string {
  const name = e instanceof Error || (typeof DOMException !== 'undefined' && e instanceof DOMException) ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The microphone is blocked. Allow it for this page in the browser, or type your message.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone found. You can type to VESTA instead.';
  if (name === 'NotReadableError') return 'The microphone is in use by another program.';
  return 'The microphone could not be opened. You can type to VESTA instead.';
}

export class PushToTalk {
  /** Counts presses: anything asynchronous that belongs to an older press is ignored. */
  private press = 0;
  private held = false;
  private recorder: MediaRecorder | null = null;
  private limit: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly d: TalkDeps) {}

  async start(): Promise<void> {
    if (this.held) return;
    this.held = true;
    const press = ++this.press;
    if (!(await this.d.sttReady().catch(() => false))) return this.fail(press, 'Voice input is offline. You can type to VESTA instead.');
    if (press !== this.press || !this.held) return;
    let stream: MediaStream;
    try {
      stream = await (this.d.getStream ?? openMic)();
    } catch (e) {
      return this.fail(press, micError(e));
    }
    const close = (): void => stream.getTracks().forEach((t) => t.stop());
    if (press !== this.press || !this.held) return close(); // let go while the browser was asking
    try {
      const rec = (this.d.createRecorder ?? record)(stream);
      const chunks: Blob[] = [];
      const began = performance.now();
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        close();
        if (press === this.press) void this.finish(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), performance.now() - began);
      };
      rec.start();
      this.recorder = rec;
      this.limit = setTimeout(() => this.stop(), MAX_MS);
      this.d.onListening(true);
    } catch (e) {
      close();
      this.fail(press, micError(e));
    }
  }

  stop(): void {
    this.held = false;
    clearTimeout(this.limit);
    const rec = this.recorder;
    this.recorder = null;
    if (!rec) return;
    this.d.onListening(false);
    if (rec.state !== 'inactive') rec.stop();
  }

  dispose(): void {
    this.press++;
    this.stop();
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
