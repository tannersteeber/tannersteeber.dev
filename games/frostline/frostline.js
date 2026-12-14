import { GameRenderer } from '../shared/engine/Renderer.js';
import { SiteTheme } from '../shared/engine/SettingsManager.js?v=0.9.12';
import { GameEngine } from '../shared/engine/GameEngine.js';
import { clearActions, FROSTLINE_VERSION, hz, newRun, step } from './Simulation.js';
import { Controls } from './Controls.js';
import { Mountain } from './Mountain.js';
import { Sound } from './Sound.js';
import { Interface, preferences } from './Interface.js';
import { validFrame } from '../shared/services/frostline-validator.js';

export default class Frostline {
  async init(root) {
    this.options = preferences();
    const gr = new GameRenderer(root, this.options.graphics);
    this.engine = new GameEngine(gr);
    this.world = new Mountain(gr, this.options);
    this.audio = new Sound(this.options);
    this.input = new Controls(this.options);
    this.ui = new Interface(this, root);
    this.draft = this.platform.drivingKey('draft');
    this.state = this.active()?.state || newRun('time');
    this.frames = [];
    this.points = 0;
    this.engine.update = (dt) => this.update(dt);
    this.engine.onHidden = () => this.pause();
    const signal = this.input.abort.signal;
    this.input.bind(
      { area: gr.canvas, speed: this.ui.speed, action: this.ui.action },
      () => this.playing,
      () => this.toggle(),
    );
    window.addEventListener('blur', () => this.pause(), { signal });
    window.addEventListener('pagehide', (e) => {
      this.pause();
      if (!e.persisted) {
        this.input.abort.abort();
        this.engine.destroy();
        this.world.dispose();
        this.audio.dispose();
        clearInterval(this.platform.timer);
      }
    }, { signal });
    window.addEventListener('storage', (e) => {
      if (['site-theme', 'page-theme', 'rain-hue'].includes(e.key)) {
        SiteTheme.apply();
        this.world.apply();
      }
    }, { signal });
    this.ui.home();
    this.engine.start();
  }
  active() {
    const s = this.platform.session;
    return s?.status === 'active' && s.validator_version === FROSTLINE_VERSION ? s : null;
  }
  toggle() {
    if (this.busy || this.platform.panel) return;
    if (this.playing) this.pause();
    else if (this.ui.view === 'pause') this.paused ? this.resume() : this.ui.home();
    else if (['help', 'settings'].includes(this.ui.view)) this.ui.backToMenu();
    else this.ui.pause();
  }
  select(mode) {
    this.active() ? this.ui.confirm(mode) : this.start(mode);
  }
  async wait(task) {
    if (this.busy) return;
    this.busy = true;
    this.ui.menu.inert = true;
    try {
      await this.saving;
      await task();
    } finally {
      this.busy = false;
      this.ui.menu.inert = false;
    }
  }
  start(mode) {
    if (this.busy) return;
    this.audio.unlock();
    return this.wait(async () => {
      const previous = this.active()?.id;
      const run = await this.platform.retry(() => this.platform.startFrostline(mode, previous));
      localStorage.removeItem(this.draft);
      this.frames = [];
      this.points = 0;
      this.begin(run);
    });
  }
  begin(run) {
    this.state = structuredClone(run.state);
    this.paused = false;
    this.playing = true;
    this.acc = 0;
    this.input.reset();
    this.input.sync(this.state);
    this.ui.show('play');
    this.ui.update(this.state, this.input);
    if (document.hidden) this.pause();
  }
  remember() {
    const run = this.active();
    if (!run) return;
    const revision = run.revision + (this.pending ? 1 : 0);
    if (this.frames.length) {
      localStorage.setItem(
        this.draft,
        JSON.stringify({ id: run.id, revision, frames: this.frames }),
      );
    } else localStorage.removeItem(this.draft);
  }
  async submit(operation) {
    const frames = this.frames;
    this.frames = [];
    const sequence = this.active().revision + 1;
    this.pending = true;
    const result = await this.platform.retry(() =>
      this.platform.driving({ operation, sequence, frames })
    );
    this.pending = false;
    this.points += result.arcadePointsAwarded || 0;
    this.state = structuredClone(result.state);
    for (const frame of this.frames) step(this.state, frame);
    this.remember();
    return result;
  }
  flush() {
    if (this.saving) return this.saving;
    const task = this.submit('checkpoint').finally(() => {
      if (this.saving === task) this.saving = null;
    });
    this.saving = task;
    return task;
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.paused = true;
    this.audio.mute();
    this.input.reset();
    clearActions(this.state);
    this.remember();
    this.ui.pause();
    const prior = this.saving;
    this.saving = (async () => {
      if (prior) await prior;
      if (this.active()?.clock_running) await this.submit('pause');
      this.saving = null;
    })();
  }
  resume() {
    if (this.busy) return;
    this.audio.unlock();
    return this.wait(async () => {
      const r = this.active();
      if (!r) return this.ui.home();
      if (r.clock_running) {
        let draft;
        try {
          draft = JSON.parse(localStorage.getItem(this.draft));
        } catch {}
        if (
          draft?.id === r.id && draft.revision === r.revision && Array.isArray(draft.frames) &&
          draft.frames.length <= 600 && draft.frames.every(validFrame)
        ) {
          this.frames = draft.frames;
        }
        const paused = await this.submit('pause');
        if (paused.finished) return this.results();
      }
      await this.submit('resume');
      this.begin(this.active());
    });
  }
  async results() {
    this.paused = false;
    localStorage.removeItem(this.draft);
    await this.platform.retry(() => this.platform.loadVerifiedStats());
    this.ui.results(this.state, this.points);
  }
  finish() {
    this.playing = false;
    this.input.reset();
    this.remember();
    this.ui.show('saving', 'Saving run…');
    this.wait(async () => {
      if (this.active()) await this.submit('finish');
      await this.results();
    });
  }
  update(dt) {
    if (this.playing) {
      // Drain a full second batch as soon as a slow first request returns.
      if (this.frames.length >= 300 && !this.saving) this.flush();
      this.acc += dt;
      while (this.acc >= 1 / hz && this.frames.length < 600) {
        this.acc -= 1 / hz;
        const frame = this.input.frame(performance.now());
        this.frames.push(frame);
        step(this.state, frame);
        this.input.sync(this.state);
        this.audio.update(this.state);
        if (this.state.ended) {
          this.finish();
          break;
        }
        if (this.frames.length % 60 === 0) this.remember();
        if (this.frames.length >= 300 && !this.saving) this.flush();
      }
      if (this.frames.length === 600) this.acc = 0;
      this.ui.syncing.hidden = this.frames.length < 600;
      if (this.playing) this.ui.update(this.state, this.input);
    }
    this.world.update(this.state, dt, !this.playing);
  }
}
