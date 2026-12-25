/** Live recordings: copies what the page sends to the speakers, sample by sample, without touching it. Runs before the page's scripts. */
(() => {
  const RealContext = window.AudioContext;
  if (!RealContext) return;
  const tap = window.__tap = { blocks: [], ctx: null, rate: 0, pairs: [] };
  const CODE = `registerProcessor('rec-tap', class extends AudioWorkletProcessor {
    constructor() { super(); this.n = 0; this.b = [new Float32Array(4096), new Float32Array(4096)]; }
    process([i]) {
      const l = i[0], r = i[1] ?? i[0];
      if (this.n === 0) this.at = currentFrame;
      for (let c = 0; c < 2; c++) { const s = c ? r : l; if (s) this.b[c].set(s, this.n); else this.b[c].fill(0, this.n, this.n + 128); }
      this.n += 128;
      if (this.n === 4096) { const p = this.b; this.port.postMessage([this.at, p[0], p[1]], [p[0].buffer, p[1].buffer]); this.b = [new Float32Array(4096), new Float32Array(4096)]; this.n = 0; }
      return true;
    }
  });`;
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    const { context } = this;
    if (to === context.destination && context instanceof RealContext && (!tap.ctx || tap.ctx === context) && !this.__tap) {
      if (!tap.ctx) {
        tap.ctx = context;
        tap.rate = context.sampleRate;
        tap.gather = context.createGain();
        tap.ready = context.audioWorklet.addModule(URL.createObjectURL(new Blob([CODE], { type: 'text/javascript' }))).then(() => {
          const node = new AudioWorkletNode(context, 'rec-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
          node.port.onmessage = (e) => tap.blocks.push(e.data);
          node.__tap = true;
          connect.call(tap.gather, node);
          connect.call(node, context.destination); // silent: only keeps the tap running
        });
        // Which sample belongs to which moment of the picture: read once per frame.
        const pair = (t) => { if (tap.pairs.length < 40000 && context.state === 'running') tap.pairs.push([t, context.currentTime]); requestAnimationFrame(pair); };
        requestAnimationFrame(pair);
      }
      connect.call(this, tap.gather);
    }
    return connect.call(this, to, ...rest);
  };
})();
