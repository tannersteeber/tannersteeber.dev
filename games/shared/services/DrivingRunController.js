import { DrivingFrameBatch } from './DrivingFrameBatch.js?v=driving-checkpoints-1';
import { DrivingSimulation } from '../simulation/DrivingSimulation.js';

// Keep one input batch open while a background checkpoint is being acknowledged.
export class DrivingRunController {
  constructor(game, platform) {
    this.game = game;
    this.platform = platform;
    this.busy = false;
    this.pending = null;
    this.completed = false;
    this.lastResult = null;
    this.draftAt = 0;
  }
  attach(state, applySettings = true) {
    this.applyState(state, applySettings);
    this.batch = new DrivingFrameBatch(
      this.game.cfg.id,
      this.platform.session.revision + 1,
      state.settings,
    );
    this.completed = state.ended;
    this.draftAt = 0;
  }
  applyState(state, applySettings = false, simulation = DrivingSimulation.restore(state)) {
    const g = this.game;
    g.seed = state.seed;
    g.runView = state.settings.view;
    g.finalMetrics = null;
    if (applySettings) g.road.rebuildAll();
    g.road.restore(state.road);
    g.vehicle.restore(state.vehicle);
    for (const [key, value] of Object.entries(state.counters)) g[key] = value;
    if (g.pickups) {
      g.pickups.restore(state.pickups);
      g.pickups.render();
    } else {
      g.traffic.restore(state.traffic);
      g.traffic.render();
    }
    if (applySettings) {
      const mapping = g.cfg.id === 'cruise'
        ? { assist: 'cruise.assist', autoSpeed: 'cruise.autoSpeed', speed: 'cruise.speed' }
        : { density: 'cutup.traffic' };
      for (const [key, preference] of Object.entries(mapping)) {
        g.settings.set(preference, state.settings[key]);
      }
    }
    if (state.ended) {
      g.finalMetrics = simulation.metrics();
      if (state.finishReason === 'collision') g.vehicle.crash(1);
    }
    g.road.update(g.vehicle.s, g.view, 110, Infinity);
    g.vehicle.applyTo(g.car.group);
    if (applySettings) g.cameraCtl.snap();
    g.updateHud();
  }
  record(dt, input) {
    if (this.busy || this.completed) return false;
    const settings = this.game.drivingSettings(), changes = {};
    for (const [key, value] of Object.entries(settings)) {
      if (value !== this.batch.settings[key]) changes[key] = value;
    }
    if (!this.batch.append(dt, input, Object.keys(changes).length ? changes : null)) {
      if (this.pending) return false;
      this.checkpoint('checkpoint');
      if (this.busy || !this.batch.append(dt, input, Object.keys(changes).length ? changes : null)) return false;
    }
    if (this.batch.seconds - this.draftAt >= 1) this.persistDraft();
    return true;
  }
  persistDraft() {
    try {
      localStorage.setItem(
        this.platform.drivingKey('draft'),
        JSON.stringify({
          session: this.platform.session.id,
          sequence: this.batch.sequence,
          frames: this.batch.frames,
        }),
      );
      this.draftStorageFailed = false;
    } catch {
      this.warnDraftStorage();
    }
    this.draftAt = this.batch.seconds;
  }
  warnDraftStorage() {
    if (!this.draftStorageFailed) {
      this.game.hud?.toast?.(
        'Local recovery unavailable. Keep this tab open until progress is saved.',
        'info',
      );
    }
    this.draftStorageFailed = true;
  }
  discardDraft() {
    try {
      localStorage.removeItem(this.platform.drivingKey('draft'));
    } catch {
      this.warnDraftStorage();
    }
  }
  afterFrame() {
    if (!this.pending && !this.completed && this.batch.seconds >= 8) this.checkpoint('checkpoint');
  }
  checkpoint(operation) {
    void this.flush(operation).catch((error) =>
      this.platform.problem(error, () => location.reload())
    );
  }
  flush(operation) {
    if (this.pending) return this.pending.then(() => this.flush(operation));
    if (this.completed) return Promise.resolve(this.lastResult);
    if (operation === 'checkpoint' && !this.batch.frames.length) return Promise.resolve(null);
    const current = this.batch;
    const batch = current.seal(operation);
    const background = operation === 'checkpoint' && this.game.state === 'playing';
    this.busy = !background;
    if (background) {
      this.batch = new DrivingFrameBatch(this.game.cfg.id, batch.sequence + 1, current.settings);
      this.draftAt = 0;
    }
    const task = this.platform.retry(() => this.platform.driving(batch)).then((result) => {
      if (result.revision !== this.platform.session.revision) {
        throw Object.assign(new Error('A newer checkpoint exists. Reload accepted progress.'), {
          code: '40001',
        });
      }
      if (result.finished) {
        const stat = this.game.cfg.id === 'cruise' ? 'longest_distance' : 'score';
        const previous = this.platform.verifiedStats[stat] ?? 0;
        const value = Number(result.metrics?.[stat]);
        this.game.newBest = Number.isFinite(value) && value > previous;
        if (this.game.newBest) this.platform.verifiedStats[stat] = value;
      }
      this.lastResult = result;
      this.completed = result.finished;
      const collision = this.reconcile(result, background);
      if (collision && this.game.state === 'playing') this.game._crash(1);
      return result;
    });
    this.pending = task.finally(() => {
      this.pending = null;
      this.busy = false;
    });
    return this.pending;
  }
  reconcile(result, background) {
    const { state, revision } = result;
    if (background && !result.finished && this.batch.frames.length) {
      const head = DrivingSimulation.restore(state);
      const frames = this.batch.frames;
      let accepted = 0;
      for (const [dt, steer, throttle, settings] of frames) {
        if (head.ended) break;
        head.step(dt, { steer, throttle }, settings);
        accepted++;
      }
      if (accepted < frames.length) {
        const next = new DrivingFrameBatch(this.game.cfg.id, revision + 1, state.settings);
        for (const [dt, steer, throttle, settings] of frames.slice(0, accepted)) {
          next.append(dt, { steer, throttle }, settings);
        }
        this.batch = next;
      }
      this.applyState(head.snapshot(), false, head);
      this.persistDraft();
      return head.finishReason === 'collision';
    }
    this.batch = new DrivingFrameBatch(this.game.cfg.id, revision + 1, state.settings);
    this.applyState(state);
    this.draftAt = 0;
    this.discardDraft();
    return result.finishReason === 'collision';
  }
  async restoreAndResume() {
    const key = this.platform.drivingKey('draft');
    let draft;
    try {
      draft = JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
      this.warnDraftStorage();
    }
    this.attach(this.platform.session.state);
    if (
      draft?.session === this.platform.session.id && draft.sequence === this.batch.sequence &&
      this.platform.session.clock_running && Array.isArray(draft.frames) && draft.frames.length
    ) {
      let evidence;
      try {
        const recovered = new DrivingFrameBatch(
          this.game.cfg.id,
          draft.sequence,
          this.batch.settings,
        );
        for (const frame of draft.frames) {
          if (
            !Array.isArray(frame) || frame.length < 3 || frame.length > 4 ||
            !recovered.append(frame[0], { steer: frame[1], throttle: frame[2] }, frame[3])
          ) {
            throw new Error('Invalid local driving draft');
          }
        }
        evidence = recovered.seal('pause');
      } catch {
        this.game.hud?.toast?.(
          'Local draft could not be restored. Resuming your last saved checkpoint.',
          'info',
        );
      }
      if (evidence) {
        // Network/server failures retain their normal retry flow; only invalid local input is discarded.
        await this.platform.retry(() => this.platform.driving(evidence));
        this.attach(this.platform.session.state);
      }
    }
    this.discardDraft();
    if (!this.completed) await this.flush('resume');
  }
}
