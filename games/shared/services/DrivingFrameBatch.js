import { DRIVING_LIMITS } from './driving-validator.js?v=driving-checkpoints-1';
import { drivingSettings } from '../simulation/DrivingSimulation.js';

// Bounded evidence builder for the future checkpoint transport. No network or wallet access.
// A full batch returns false before consuming a frame: seal it, then append to the next batch.
export class DrivingFrameBatch {
  constructor(game, sequence, settings = {}) {
    if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Invalid batch sequence');
    this.game = game;
    this.sequence = sequence;
    this.settings = drivingSettings(game, settings);
    this.frames = [];
    this.seconds = 0;
    this.bytes = 1024; // Reserve the session/request envelope and operation/sequence fields.
    this.sealed = false;
  }
  append(dt, input, changes = null) {
    if (this.sealed) throw new Error('Driving batch is sealed');
    if (!Number.isFinite(dt) || dt <= 0 || dt > .05 || !input ||
      !Number.isFinite(input.steer) || Math.abs(input.steer) > 1 ||
      !Number.isFinite(input.throttle) || Math.abs(input.throttle) > 1) {
      throw new Error('Invalid driving frame');
    }
    const settings = changes ? drivingSettings(this.game, changes, this.settings) : this.settings;
    const frame = [dt, input.steer, input.throttle];
    if (changes) frame.push({ ...changes });
    const bytes = new TextEncoder().encode(JSON.stringify(frame)).length + 1;
    if (this.frames.length >= DRIVING_LIMITS.frames || this.bytes + bytes > DRIVING_LIMITS.bytes ||
      this.seconds + dt > DRIVING_LIMITS.seconds + 1e-9) return false;
    this.frames.push(frame);
    this.seconds += dt;
    this.bytes += bytes;
    this.settings = settings;
    return true;
  }
  seal(operation = 'checkpoint') {
    if (this.sealed || !['checkpoint', 'pause', 'resume', 'finish'].includes(operation) ||
      (!this.frames.length && operation === 'checkpoint') ||
      (this.frames.length && operation === 'resume')) throw new Error('Invalid batch settlement');
    this.sealed = true;
    return Object.freeze({ operation, sequence: this.sequence,
      frames: Object.freeze(this.frames.map((frame) => Object.freeze(frame.length === 3
        ? [...frame] : [...frame.slice(0, 3), Object.freeze({ ...frame[3] })]))) });
  }
}
