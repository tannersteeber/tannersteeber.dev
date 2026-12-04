// Seeded traffic rules shared by browser rendering and headless replay.
import { mulberry32 } from '../engine/MathUtils.js?v=driving-replay-1';
import { CAR_TYPES } from './VehicleDimensions.js';
const TYPES = [['sedan', 5], ['suv', 3], ['van', 1.6], ['truck', 1.4]];
const LANE_SPEED = [[23, 27], [19, 23], [15, 19], [12, 15]];
export class TrafficSimulation {
  constructor({ lanes = 4, laneWidth = 3.6, max = 28, seed = 1 } = {}) {
    this.lanes = lanes;
    this.laneW = laneWidth;
    this.max = max;
    this.seed = seed;
    this.cars = Array.from({ length: max }, () => ({
      active: false, s: 0, d: 0, lane: 0, speed: 0, pref: 0,
      L: 4.6, W: 1.84, type: 'sedan', minGap: 99, inZone: false, appearance: 0,
    }));
    this.reset();
  }
  reset() {
    this.rng = mulberry32(this.seed);
    this.spawnSerial = 0;
    this.cars.forEach((c) => { c.active = false; });
    this.spawnDist = 0;
    this.nextGap = 40;
    this.wallT = 0;
  }
  _pickType() {
    let r = this.rng() * TYPES.reduce((a, t) => a + t[1], 0);
    for (const [t, w] of TYPES) if ((r -= w) <= 0) return t;
    return 'sedan';
  }

  /** Try to place one car at distance s. Returns true when spawned. */
  spawnAt(s, playerS) {
    const free = this.cars.find((c) => !c.active);
    if (!free) return false;
    const type = this._pickType(), dims = CAR_TYPES[type];
    const order = Array.from({ length: this.lanes }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (let lane of order) {
      if (type === 'truck' && lane < 2) lane = 2 + (this.rng() < 0.5 ? 0 : 1);
      let blocked = false, rowCount = 0, aheadSpeed = Infinity;
      for (const c of this.cars) {
        if (!c.active) continue;
        const ds = c.s - s;
        if (c.lane === lane) {
          if (Math.abs(ds) < (c.L + dims.L) / 2 + 16) {
            blocked = true;
            break;
          }
          if (ds > 0 && ds < 90) aheadSpeed = Math.min(aheadSpeed, c.speed);
        } else if (Math.abs(ds) < 24) rowCount++;
      }
      if (blocked || rowCount >= this.lanes - 1) continue;
      const band = LANE_SPEED[Math.min(lane, LANE_SPEED.length - 1)];
      let pref = band[0] + this.rng() * (band[1] - band[0]);
      if (type === 'truck') pref = Math.min(pref, 16);
      pref = Math.min(pref, aheadSpeed);
      Object.assign(free, {
        active: true,
        s,
        lane,
        d: (lane - (this.lanes - 1) / 2) * this.laneW,
        speed: pref,
        pref,
        type,
        L: dims.L,
        W: dims.W,
        minGap: 99,
        inZone: false,
      });
      free.appearance = this.spawnSerial++;
      this._place(free);
      return true;
    }
    return false;
  }

  /** Fill the road ahead so a run never starts on an empty highway. */
  prefill(playerS, viewDist, density) {
    for (
      let s = playerS + 110;
      s < playerS + viewDist * 0.85;
      s += (55 + this.rng() * 40) / density
    ) this.spawnAt(s, playerS);
  }

  _place() {} // Rendering hook; never consumes gameplay randomness.

  update(dt, playerS, playerSpeed, density, viewDist) {
    // spawn by distance travelled so density feels the same at every speed
    this.spawnDist += playerSpeed * dt;
    if (this.spawnDist >= this.nextGap) {
      const ok = this.spawnAt(playerS + viewDist * 0.9 + this.rng() * 30, playerS);
      this.spawnDist = ok ? 0 : this.nextGap * 0.6;
      this.nextGap = (62 / density) * (0.6 + this.rng() * 0.8);
    }

    const act = this.cars.filter((c) => c.active);
    for (const c of act) {
      let target = c.pref, ahead = null, best = Infinity;
      for (const o of act) {
        if (o === c || o.lane !== c.lane || o.s <= c.s) continue;
        if (o.s - c.s < best) {
          best = o.s - c.s;
          ahead = o;
        }
      }
      if (ahead) {
        const gap = best - (c.L + ahead.L) / 2;
        if (gap < 14 + c.speed * 0.8) target = Math.min(target, ahead.speed * (gap < 8 ? 0.85 : 1));
      }
      c.speed += Math.max(-5 * dt, Math.min(3 * dt, target - c.speed));
      c.s += c.speed * dt;
    }

    // wall check: never allow every lane to be blocked within ~28 m of each other, ahead of the player
    this.wallT += dt;
    if (this.wallT > 0.3) {
      this.wallT = 0;
      for (const a of act) {
        if (a.s < playerS + 45) continue;
        const lanes = new Set(), group = [];
        for (const o of act) {
          if (Math.abs(o.s - a.s) < 14) {
            lanes.add(o.lane);
            group.push(o);
          }
        }
        if (lanes.size >= this.lanes) {
          const victim = group[Math.floor(this.rng() * group.length)];
          victim.pref = Math.max(9, victim.pref - 6);
          break;
        }
      }
    }

    for (const c of act) {
      if (c.s < playerS - 70 || c.s > playerS + viewDist + 140) {
        c.active = false;
        continue;
      }
      this._place(c);
    }
  }

  snapshot() {
    return { seed: this.seed, rng: this.rng.snapshot(), spawnSerial: this.spawnSerial,
      spawnDist: this.spawnDist, nextGap: this.nextGap, wallT: this.wallT,
      cars: this.cars.map(({ mesh, ...car }) => ({ ...car })) };
  }
  restore(state) {
    this.seed = state.seed;
    this.rng = mulberry32(state.rng);
    this.spawnSerial = state.spawnSerial;
    this.spawnDist = state.spawnDist;
    this.nextGap = state.nextGap;
    this.wallT = state.wallT;
    state.cars.forEach((car, i) => Object.assign(this.cars[i], car));
  }
}
