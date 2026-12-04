import { mulberry32 } from '../engine/MathUtils.js?v=driving-replay-1';
export const PART_TYPES = Object.freeze([
  Object.freeze({ name: 'Piston', points: 100 }),
  Object.freeze({ name: 'Brake rotor', points: 150 }),
]);
// Original pickup placement/crossing rules, without meshes or visual time.
export class PickupSimulation {
  constructor(seed, onCollect = () => {}) {
    this.seed = seed;
    this.onCollect = onCollect;
    this.items = Array.from({ length: 12 }, () => ({ active: false, s: 0, d: 0, type: 0 }));
    this.reset(0);
  }
  reset(view) {
    this.rng = mulberry32(this.seed + 6197);
    this.nextS = 45;
    this.lastS = this.lastD = 0;
    for (const item of this.items) item.active = false;
    this.advance({ s: 0, d: 0 }, false, view);
  }
  advance(vehicle, collect, view) {
    for (const item of this.items) {
      if (!item.active) continue;
      const span = vehicle.s - this.lastS;
      const t = span > 0 ? Math.max(0, Math.min(1, (item.s - this.lastS) / span)) : 1;
      const d = this.lastD + (vehicle.d - this.lastD) * t;
      const crossed = Math.min(this.lastS, vehicle.s) <= item.s + 2.5 &&
        Math.max(this.lastS, vehicle.s) >= item.s - 2.5;
      if (collect && crossed && Math.abs(d - item.d) < 1.3) {
        item.active = false;
        this.onCollect(PART_TYPES[item.type], item.type);
      } else if (item.s < vehicle.s - 6 || item.s > vehicle.s + view + 30) item.active = false;
    }
    this.nextS = Math.max(this.nextS, vehicle.s + 30);
    for (const item of this.items) {
      if (item.active || this.nextS > vehicle.s + view * .85) continue;
      item.s = this.nextS;
      item.d = [-2.3, -1.7, 0, 1.7, 2.3][Math.floor(this.rng() * 5)];
      item.type = Math.floor(this.rng() * PART_TYPES.length);
      item.active = true;
      this.nextS += 65 + this.rng() * 40;
    }
    this.lastS = vehicle.s;
    this.lastD = vehicle.d;
  }
  snapshot() {
    return { seed: this.seed, rng: this.rng.snapshot(), nextS: this.nextS,
      lastS: this.lastS, lastD: this.lastD,
      items: this.items.map(({ active, s, d, type }) => ({ active, s, d, type })) };
  }
  restore(state) {
    this.seed = state.seed;
    this.rng = mulberry32(state.rng);
    this.nextS = state.nextS;
    this.lastS = state.lastS;
    this.lastD = state.lastD;
    state.items.forEach((item, i) => Object.assign(this.items[i], item));
  }
}
