// Audio engine: <audio> element -> Web Audio graph
//   source -> preamp -> 10-band EQ -> analyser -> balance -> volume -> speakers
// The analyser sits before volume/balance so visualizers keep moving at low volume.

export const EQ_FREQS = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];

export class AudioEngine {
  constructor() {
    this.el = new Audio();
    this.el.preload = 'auto';
    this.ctx = null;
    this.volume = 0.8;
    this.balance = 0;
    this.eq = { on: true, pre: 0, gains: new Array(EQ_FREQS.length).fill(0) };
    this.freq = new Uint8Array(1024);
    this.wave = new Uint8Array(2048);
  }

  /** Create the audio graph lazily (browsers require a user gesture first). */
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = (this.ctx = new AC());
    const src = ctx.createMediaElementSource(this.el);
    this.pre = ctx.createGain();
    this.filters = EQ_FREQS.map((f, i) => {
      const b = ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 1.1;
      return b;
    });
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.78;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -12;
    this.panner = ctx.createStereoPanner();
    this.gain = ctx.createGain();

    let node = src.connect(this.pre);
    for (const f of this.filters) node = node.connect(f);
    node.connect(this.analyser);
    this.analyser.connect(this.panner);
    this.panner.connect(this.gain);
    this.gain.connect(ctx.destination);
    this._applyAll();
    return ctx;
  }

  get sampleRate() { return this.ctx ? this.ctx.sampleRate : 44100; }

  _applyAll() {
    if (!this.ctx) return;
    this.gain.gain.value = this.volume * this.volume;
    this.panner.pan.value = this.balance;
    this.setEq(this.eq);
  }

  setVolume(v) {
    this.volume = v;
    if (this.gain) this.gain.gain.value = v * v;
  }

  setBalance(b) {
    this.balance = b;
    if (this.panner) this.panner.pan.value = b;
  }

  setEq({ on, pre, gains }) {
    this.eq = { on, pre, gains: [...gains] };
    if (!this.ctx) return;
    const db = x => Math.pow(10, x / 20);
    this.pre.gain.value = on ? db(pre) : 1;
    this.filters.forEach((f, i) => { f.gain.value = on ? gains[i] : 0; });
  }

  load(url) {
    this.el.src = url;
    this.el.load();
  }

  async play() {
    const ctx = this.ensure();
    if (ctx.state === 'suspended') await ctx.resume();
    return this.el.play();
  }
  pause() { this.el.pause(); }
  stop() { this.el.pause(); this.el.currentTime = 0; }
  seek(t) { if (isFinite(t)) this.el.currentTime = Math.max(0, t); }
  get playing() { return !this.el.paused && !this.el.ended; }

  /** Fill this.freq / this.wave with the latest analyser data. */
  readData() {
    if (!this.analyser) { this.freq.fill(0); this.wave.fill(128); return; }
    this.analyser.getByteFrequencyData(this.freq);
    this.analyser.getByteTimeDomainData(this.wave);
  }
}
