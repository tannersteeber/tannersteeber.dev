import { RoadPath } from './RoadPath.js';
import { ROAD_RULES, VEHICLE_EXTRAS, TRAFFIC_DENSITY, cruiseControls, cutupControls,
  trafficDensity, advanceCutupScore, awardPass, inspectTraffic, multiplier } from './DrivingRules.js';
import { VehicleController, VEHICLE_PRESETS } from '../engine/VehicleController.js?v=driving-replay-1';
import { CAR_TYPES } from './VehicleDimensions.js';
import { PickupSimulation } from './PickupSimulation.js';
import { TrafficSimulation } from './TrafficSimulation.js';

export const DRIVING_VERSION = 'driving-replay-v1';
export const DRIVING_HORIZONS = Object.freeze([300, 460, 650]);
const COUNTERS = ['t', 'runTime', 'speedAdj', 'parts', 'pistons', 'rotors', 'score', 'combo',
  'comboT', 'maxCombo', 'passes', 'nearMisses', 'closePasses'];

export function drivingSettings(game, values = {}, current = null) {
  if (!Object.hasOwn(ROAD_RULES, game) || !values || typeof values !== 'object' ||
    Array.isArray(values)) throw new Error('Invalid driving settings');
  const defaults = game === 'cruise'
    ? { view: 460, assist: false, autoSpeed: true, speed: 22 }
    : { view: 460, density: 'medium' };
  const result = { ...(current || defaults) };
  for (const [key, value] of Object.entries(values)) {
    if (!Object.hasOwn(defaults, key)) throw new Error('Invalid driving setting: ' + key);
    if (key === 'view') {
      if (!DRIVING_HORIZONS.includes(value) || (current && value !== current.view)) {
        throw new Error('Invalid or changed driving horizon');
      }
    } else if (key === 'speed') {
      if (!Number.isFinite(value) || value < 8 || value > 40) throw new Error('Invalid speed');
    } else if (key === 'density') {
      if (!Object.hasOwn(TRAFFIC_DENSITY, value)) throw new Error('Invalid traffic density');
    } else if (typeof value !== 'boolean') throw new Error('Invalid driving assistance');
    result[key] = value;
  }
  return result;
}

// Authoritative mechanics for a legal input stream. This does not prove human participation.
export class DrivingSimulation {
  constructor(game, seed, settings = {}) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
      throw new Error('Invalid driving seed');
    }
    this.settings = drivingSettings(game, settings);
    this.game = game;
    this.seed = seed;
    this.road = new RoadPath(ROAD_RULES[game]);
    this.vehicle = new VehicleController(this.road, {
      ...VEHICLE_PRESETS[game], ...VEHICLE_EXTRAS[game],
    });
    this.vehicle.reset(0, game === 'cruise' ? 18 : 30);
    this.vehicle.targetSpeed = game === 'cruise' ? 18 : 34;
    for (const key of COUNTERS) this[key] = 0;
    this.ended = false;
    this.finishReason = null;
    this.mixedDifficulty = false;
    this.events = [];
    if (game === 'cruise') {
      this.pickups = new PickupSimulation(seed, (part, type) => {
        this.parts++;
        this[type === 0 ? 'pistons' : 'rotors']++;
        this.score += part.points;
        this.events.push({ type: 'part', part: type, points: part.points });
      });
      this.pickups.reset(this.settings.view);
    } else {
      this.traffic = new TrafficSimulation({ seed });
      this.traffic.prefill(0, this.settings.view, TRAFFIC_DENSITY[this.settings.density]);
    }
    this.road.retain(0, this.settings.view);
  }
  step(dt, input, settings = null) {
    if (this.ended) throw new Error('Driving run already ended');
    if (!Number.isFinite(dt) || dt < 0 || dt > .05 || !input ||
      !Number.isFinite(input.steer) || Math.abs(input.steer) > 1 ||
      !Number.isFinite(input.throttle) || Math.abs(input.throttle) > 1) {
      throw new Error('Invalid driving frame');
    }
    if (settings) {
      const next = drivingSettings(this.game, settings, this.settings);
      if (next.density !== this.settings.density) this.mixedDifficulty = true;
      this.settings = next;
    }
    this.events = [];
    if (this.game === 'cruise') cruiseControls(this, this.vehicle, dt, input, this.settings);
    else cutupControls(this, this.vehicle, input);
    this.vehicle.update(dt, input);
    if (this.game === 'cruise') {
      this.runTime += dt;
      this.pickups.advance(this.vehicle, true, this.settings.view);
    } else {
      this.traffic.update(dt, this.vehicle.s, this.vehicle.speed,
        trafficDensity(this.settings.density, this.t), this.settings.view);
      advanceCutupScore(this, dt, this.vehicle.speed);
      inspectTraffic(this.vehicle, this.traffic.cars, CAR_TYPES.player, (gap) => {
        const event = awardPass(this, gap);
        if (!event) return;
        this[event.type === 'near-miss' ? 'nearMisses' : 'closePasses']++;
        this.events.push(event);
      }, () => {
        this.ended = true;
        this.finishReason = 'collision';
        this.events.push({ type: 'collision' });
      });
    }
    this.road.retain(this.vehicle.s, this.settings.view);
    return this.events;
  }
  finish() {
    if (this.ended) throw new Error('Driving run already ended');
    this.ended = true;
    this.finishReason = 'voluntary';
  }
  metrics() {
    const common = { distance: Math.max(0, this.vehicle.s),
      seconds: this.game === 'cruise' ? this.runTime : this.t, score: Math.floor(this.score) };
    return this.game === 'cruise'
      ? { ...common, parts: this.parts, pistons: this.pistons, rotors: this.rotors }
      : { ...common, passes: this.passes, close_passes: this.closePasses,
        near_misses: this.nearMisses, combo: this.maxCombo, max_multiplier: multiplier(this.maxCombo) };
  }
  snapshot() {
    return { version: DRIVING_VERSION, game: this.game, seed: this.seed,
      settings: { ...this.settings }, ended: this.ended, finishReason: this.finishReason,
      mixedDifficulty: this.mixedDifficulty,
      counters: Object.fromEntries(COUNTERS.map((key) => [key, this[key]])),
      road: this.road.snapshot(), vehicle: this.vehicle.snapshot(),
      ...(this.pickups ? { pickups: this.pickups.snapshot() } : { traffic: this.traffic.snapshot() }),
    };
  }
  // Only trusted checkpoint state may be passed here. Public evidence contains inputs, not snapshots.
  static restore(state) {
    if (state?.version !== DRIVING_VERSION) throw new Error('Unsupported driving checkpoint');
    const simulation = new DrivingSimulation(state.game, state.seed, state.settings);
    simulation.road.restore(state.road);
    simulation.vehicle.restore(state.vehicle);
    for (const key of COUNTERS) simulation[key] = state.counters[key];
    simulation.ended = state.ended;
    simulation.finishReason = state.finishReason;
    simulation.mixedDifficulty = state.mixedDifficulty;
    if (simulation.pickups) simulation.pickups.restore(state.pickups);
    else simulation.traffic.restore(state.traffic);
    return simulation;
  }
}
