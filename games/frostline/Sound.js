// Wind and edge noise share one generated buffer. No samples or network requests.
export class Sound {
  constructor(options) {
    this.options = options;
  }
  unlock() {
    if (!window.AudioContext || !this.options.volume) return;
    if (!this.ctx) {
      const c = this.ctx = new AudioContext();
      this.master = c.createGain();
      this.master.connect(c.destination);
      const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const data = b.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.bands = [320, 1800].map((f) => {
        const src = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
        src.buffer = b;
        src.loop = true;
        filter.frequency.value = f;
        gain.gain.value = 0;
        src.connect(filter).connect(gain).connect(this.master);
        src.start();
        return gain.gain;
      });
    }
    this.ctx.resume().catch(() => {});
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.value = this.options.volume;
  }
  mute() {
    if (this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, .035);
  }
  note(freq, length = .16, delay = 0, end = freq) {
    if (!this.ctx) return;
    const c = this.ctx,
      t = c.currentTime + delay,
      osc = c.createOscillator(),
      gain = c.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    osc.frequency.exponentialRampToValueAtTime(end, t + length);
    gain.gain.setValueAtTime(.001, t);
    gain.gain.linearRampToValueAtTime(.19, t + .008);
    gain.gain.exponentialRampToValueAtTime(.001, t + length);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + length + .02);
  }
  update(s) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.bands[0].setTargetAtTime((s.v / 40) ** 2 * .39 + (s.air ? .12 : 0), t, .07);
    this.bands[1].setTargetAtTime(
      s.air ? 0 : s.crash ? .42 : .024 + Math.abs(s.edge) * .21,
      t,
      .055,
    );
    if (s.air === 1) this.note(140, .2, 0, 440);
    if (s.holding && !this.grab) this.note(247, .09);
    if (s.noticeAt === s.tick) {
      if (s.crash) this.note(170, .54, 0, 27);
      else {
        this.note(s.bank ? 523 : 155);
        if (s.grade === 'PERFECT') this.note(784, .23, .09);
        if (s.bank && s.chain % 3 === 0) this.note(1046, .26, .2);
      }
    }
    if (s.gate > this.gate && s.mode === 'time') this.note(660, .34, 0, 1320);
    if (s.mode === 'time' && s.clock <= 300 && !(s.clock % 60)) this.note(350, .12);
    if (s.ended) {
      for (const band of this.bands) band.setTargetAtTime(0, t, .09);
      (s.finishReason === 'finish' ? [392, 494, 587, 784] : [392, 330, 220]).forEach((n, i) =>
        this.note(n, .4, .12 * i)
      );
    }
    this.grab = s.holding;
    this.gate = s.gate;
  }
  dispose() {
    this.ctx?.close();
  }
}
