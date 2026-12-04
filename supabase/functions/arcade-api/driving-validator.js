// games/shared/simulation/RoadPath.js
var ROAD_START = -40;
var RoadPath = class {
  constructor({ curvature, elevation }) {
    this.D = 3;
    this.N = 20;
    this.curvature = curvature;
    this.elevation = elevation;
    this._e0 = elevation(0);
    this.pts = /* @__PURE__ */ new Map();
    this.resetPath();
  }
  resetPath() {
    this.pts.clear();
    this.pts.set(ROAD_START, {
      x: 0,
      y: this.elevation(ROAD_START * this.D) - this._e0,
      z: 0,
      h: 0,
      k: this.curvature(ROAD_START * this.D)
    });
    this.genIdx = ROAD_START;
  }
  _ensure(idx) {
    while (this.genIdx < idx) {
      const i = this.genIdx, prev = this.pts.get(i);
      const h = prev.h + prev.k * this.D, havg = (prev.h + h) / 2;
      const s = (i + 1) * this.D;
      this.pts.set(i + 1, {
        x: prev.x + Math.sin(havg) * this.D,
        z: prev.z + Math.cos(havg) * this.D,
        y: this.elevation(s) - this._e0,
        h,
        k: this.curvature(s)
      });
      this.genIdx = i + 1;
    }
  }
  at(s, out = {}) {
    const fi = s / this.D, i = Math.floor(fi), t = fi - i;
    this._ensure(i + 2);
    const a = this.pts.get(i) || this.pts.get(ROAD_START), b = this.pts.get(i + 1) || a;
    if (!a) throw new Error("Road sample is outside the retained replay window");
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.h = a.h + (b.h - a.h) * t;
    out.k = a.k;
    out.fx = Math.sin(out.h);
    out.fz = Math.cos(out.h);
    out.rx = -out.fz;
    out.rz = out.fx;
    out.slope = (b.y - a.y) / this.D;
    return out;
  }
  retain(s, view) {
    const span = this.N * this.D;
    const first = Math.max(-2, Math.floor((s - 110) / span));
    this._ensure((Math.floor((s + view) / span) + 2) * this.N);
    for (const i of this.pts.keys()) if (i < first * this.N) this.pts.delete(i);
  }
  snapshot() {
    const [index, point] = this.pts.entries().next().value;
    return { index, point: { ...point } };
  }
  restore(state) {
    this.genIdx = state.index;
    this.pts = /* @__PURE__ */ new Map([[state.index, { ...state.point }]]);
  }
};

// games/shared/engine/MathUtils.js?v=driving-replay-1
function mulberry32(a) {
  const random = function() {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  random.snapshot = () => a >>> 0;
  random.restore = (state) => {
    a = state >>> 0;
  };
  return random;
}
var smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// games/shared/simulation/DrivingRules.js
var CRUISE_HALF = 3.4;
var CUTUP_LANES = 4;
var CUTUP_LANE_WIDTH = 3.6;
var CUTUP_HALF = CUTUP_LANES * CUTUP_LANE_WIDTH / 2;
var CUTUP_BARRIER = CUTUP_HALF + 1.8;
var TRAFFIC_DENSITY = Object.freeze({ low: 0.6, medium: 1, high: 1.5, extreme: 2.1 });
var COMBO_WINDOW = 3.2;
var VEHICLE_EXTRAS = Object.freeze({
  cruise: Object.freeze({ limit: 8.4, roadHalf: CRUISE_HALF, grassDrag: 0.45, wallScrape: false }),
  cutup: Object.freeze({
    limit: CUTUP_BARRIER - 0.5 - 0.95,
    roadHalf: CUTUP_HALF,
    grassDrag: 0,
    wallScrape: true
  })
});
var cruisePhases = [0.7, 2.1, 4.4, 1.3, 5.2, 3.3];
var cutupPhases = [1.7, 0.4, 3.9, 2.6];
var ROAD_RULES = Object.freeze({
  cruise: Object.freeze({
    curvature(s) {
      const ph = cruisePhases, r = Math.sin;
      const tight = 1 + 1.5 * Math.pow(Math.max(0, r(s / 1100 + ph[4])), 2);
      const k = 45e-4 * r(s / 260 + ph[0]) + 4e-3 * r(s / 130 + ph[1]) + 3e-3 * r(s / 610 + ph[2]) + 4e-3 * tight * r(s / 55 + ph[3]) * 0.8;
      return Math.max(-0.0125, Math.min(0.0125, k));
    },
    elevation(s) {
      const ph = cruisePhases, r = Math.sin;
      return 6 * r(s / 310 + ph[5]) + 3 * r(s / 140 + ph[1]) + 4 * r(s / 700 + ph[0]);
    }
  }),
  cutup: Object.freeze({
    curvature(s) {
      const ph = cutupPhases, r = Math.sin;
      const straight = smoothstep(0.05, 0.65, r(s / 1700 + ph[0]));
      return straight * (16e-4 * r(s / 520 + ph[1]) + 12e-4 * r(s / 230 + ph[2]));
    },
    elevation(s) {
      const ph = cutupPhases, r = Math.sin;
      return 3 * r(s / 700 + ph[3]) + 1.5 * r(s / 290 + ph[0]);
    }
  })
});
function cruiseControls(state, vehicle, dt, input, settings) {
  vehicle.assist = settings.assist ? 1 : 0;
  vehicle.autoSpeed = settings.autoSpeed;
  if (vehicle.autoSpeed) {
    state.speedAdj = Math.max(-16, Math.min(16, state.speedAdj + input.throttle * 9 * dt));
    vehicle.targetSpeed = Math.max(6, Math.min(42, settings.speed + state.speedAdj));
  }
}
function cutupControls(state, vehicle, input) {
  vehicle.assist = 0;
  vehicle.autoSpeed = true;
  const base = 34 + Math.min(1, state.t / 150) * 22;
  vehicle.targetSpeed = Math.max(27, Math.min(
    72,
    base + (input.throttle > 0 ? 13 : input.throttle < 0 ? -9 : 0)
  ));
}
var multiplier = (combo) => Math.min(6, 1 + combo * 0.5);
var trafficDensity = (setting, time) => TRAFFIC_DENSITY[setting] * (0.85 + 0.4 * Math.min(1, time / 150));
function advanceCutupScore(state, dt, speed) {
  state.t += dt;
  if (state.comboT > 0) {
    state.comboT -= dt;
    if (state.comboT <= 0) state.combo = 0;
  }
  state.score += dt * (6 + speed * 0.5) * (1 + Math.min(state.t, 300) / 600) * multiplier(state.combo);
}
function awardPass(state, gap) {
  const near = gap < 0.75;
  if (!near && !(gap < 1.3)) return null;
  state.combo++;
  state.passes++;
  state.maxCombo = Math.max(state.maxCombo, state.combo);
  state.comboT = COMBO_WINDOW;
  const points = Math.round((near ? 200 : 80) * multiplier(state.combo));
  state.score += points;
  return {
    type: near ? "near-miss" : "close-pass",
    points,
    level: near ? 2 : 1,
    label: near ? "NEAR MISS" : "CLOSE PASS"
  };
}
function inspectTraffic(vehicle, cars, player, onPass, onCrash) {
  for (const c of cars) {
    if (!c.active) continue;
    const ds = c.s - vehicle.s, dd = c.d - vehicle.d;
    const hl = (player.L + c.L) / 2, hw = (player.W + c.W) / 2;
    if (Math.abs(ds) < hl && Math.abs(dd) < hw) {
      onCrash(dd);
      return;
    }
    const zone = player.L / 2 + c.L / 2 + 0.6;
    if (Math.abs(ds) < zone) {
      c.inZone = true;
      c.minGap = Math.min(c.minGap, Math.abs(dd) - (player.W + c.W) / 2);
    } else if (c.inZone) {
      c.inZone = false;
      if (ds < 0) onPass(c.minGap);
      c.minGap = 99;
    }
  }
}

// games/shared/engine/VehicleController.js?v=driving-replay-1
var clamp = (v, a, b) => Math.max(a, Math.min(b, v));
var damp = (k, dt) => 1 - Math.exp(-k * dt);
var SNAPSHOT_FIELDS = [
  "s",
  "d",
  "speed",
  "lat",
  "steer",
  "yaw",
  "roll",
  "rollV",
  "pitch",
  "pitchV",
  "heave",
  "prevSlope",
  "accelNow",
  "targetSpeed",
  "crashed",
  "crashSpin",
  "crashRollV",
  "crashLat",
  "offRoad",
  "scraping",
  "slope",
  "assist",
  "autoSpeed",
  "roadHeading"
];
var VEHICLE_PRESETS = {
  cruise: {
    maxSpeed: 45,
    accel: 5,
    brake: 12,
    steerResponse: 5,
    lateralResponse: 4.2,
    maxYaw: 0.3,
    speedRef: 25,
    speedFalloff: 1,
    drift: 8,
    roll: 0.05,
    laneWidth: 3.4,
    lanes: 2
  },
  cutup: {
    maxSpeed: 80,
    accel: 9,
    brake: 18,
    steerResponse: 10,
    lateralResponse: 9,
    maxYaw: 0.27,
    speedRef: 40,
    speedFalloff: 1,
    drift: 3,
    roll: 0.07,
    laneWidth: 3.6,
    lanes: 4
  }
};
var VehicleController = class {
  constructor(road, cfg) {
    this.road = road;
    this.cfg = Object.assign({}, cfg);
    this.sample = {};
    this.reset();
  }
  reset(s = 0, speed = 0) {
    this.s = s;
    this.d = 0;
    this.speed = speed;
    this.lat = 0;
    this.steer = 0;
    this.yaw = 0;
    this.roll = 0;
    this.rollV = 0;
    this.pitch = 0;
    this.pitchV = 0;
    this.heave = 0;
    this.prevSlope = 0;
    this.accelNow = 0;
    this.targetSpeed = speed;
    this.crashed = false;
    this.crashSpin = 0;
    this.crashRollV = 0;
    this.crashLat = 0;
    this.offRoad = false;
    this.scraping = false;
    this.slope = 0;
    this.assist = 0;
    this.autoSpeed = true;
    this.position = { x: 0, y: 0, z: 0 };
    this._place();
  }
  crash(dir = 1) {
    if (this.crashed) return;
    this.crashed = true;
    this.crashSpin = dir * (3 + Math.random() * 2);
    this.crashRollV = dir * 2.5;
    this.crashLat = dir * 3.5;
  }
  /** input: { steer, throttle }. opts: { autoSpeed, targetSpeed, assist(0..1), limit, roadHalf, grassDrag } */
  update(dt, input) {
    const c = this.cfg, road = this.road;
    const prevSpeed = this.speed;
    if (this.crashed) {
      this.speed *= Math.exp(-2.6 * dt);
      this.d += this.crashLat * dt;
      this.crashLat *= Math.exp(-1.5 * dt);
      this.yaw += this.crashSpin * dt;
      this.crashSpin *= Math.exp(-1.2 * dt);
      this.roll += this.crashRollV * dt;
      this.crashRollV *= Math.exp(-1.5 * dt);
      this.s += this.speed * dt;
      this._place();
      return;
    }
    this.steer += (clamp(input.steer, -1, 1) - this.steer) * damp(c.steerResponse, dt);
    const v = this.speed;
    const maxYaw = c.maxYaw / (1 + Math.pow(v / c.speedRef, 2) * c.speedFalloff);
    const lowSpeed = clamp(v / 6, 0, 1);
    let latTarget = this.steer * v * Math.tan(maxYaw) * lowSpeed;
    const k = this.road.at(this.s, this.sample).k;
    const assist = this.assist;
    latTarget += k * v * c.drift * (1 - 0.85 * assist);
    if (assist > 0) {
      const n = c.lanes, cen = (Math.round(this.d / c.laneWidth + (n - 1) / 2) - (n - 1) / 2) * c.laneWidth;
      const free = 1 - Math.min(1, Math.abs(this.steer) * 3);
      latTarget += -(this.d - clamp(cen, -c.laneWidth * (n - 1) / 2, c.laneWidth * (n - 1) / 2)) * 0.8 * assist * free;
    }
    this.lat += (latTarget - this.lat) * damp(c.lateralResponse, dt);
    this.d += this.lat * dt;
    const limit = c.limit, half = c.roadHalf;
    this.scraping = false;
    if (Math.abs(this.d) > limit) {
      this.d = clamp(this.d, -limit, limit);
      if (c.wallScrape) {
        this.scraping = true;
        this.speed *= Math.exp(-0.9 * dt);
      }
      this.lat *= 0.2;
    }
    this.offRoad = Math.abs(this.d) > half + 0.2;
    const max = c.maxSpeed;
    if (this.autoSpeed) {
      const err = this.targetSpeed - this.speed;
      this.speed += clamp(err * 0.9, -c.brake, c.accel) * dt;
    } else {
      const t = input.throttle;
      if (t > 0) this.speed += c.accel * t * (1 - this.speed / max) * dt;
      else if (t < 0) this.speed += c.brake * t * dt;
      else this.speed -= (0.6 + this.speed * 0.02) * dt;
      this.speed -= this.slope * 9.8 * 0.25 * dt;
    }
    if (this.offRoad && c.grassDrag) this.speed -= this.speed * c.grassDrag * dt;
    this.speed = clamp(this.speed, 0, max);
    this.accelNow += ((this.speed - prevSpeed) / Math.max(dt, 1e-4) - this.accelNow) * damp(6, dt);
    this.s += this.speed * dt;
    const rollTarget = -this.steer * c.roll * clamp(v / c.speedRef, 0, 1.2) - this.lat * 4e-3;
    this.rollV += (70 * (rollTarget - this.roll) - 9 * this.rollV) * dt;
    this.roll += this.rollV * dt;
    const pitchTarget = -this.accelNow * 6e-3;
    this.pitchV += (60 * (pitchTarget - this.pitch) - 8 * this.pitchV) * dt;
    this.pitch += this.pitchV * dt;
    const smp = road.at(this.s, this.sample);
    const dSlope = (smp.slope - this.prevSlope) / Math.max(dt, 1e-4);
    this.prevSlope = smp.slope;
    const heaveTarget = clamp(-dSlope * this.speed * 0.02, -0.12, 0.12);
    this.heave += (heaveTarget - this.heave) * damp(7, dt);
    this.yaw = smp.h - Math.atan2(this.lat, Math.max(this.speed, 5));
    this._place();
  }
  _place() {
    const s = this.road.at(this.s, this.sample);
    this.slope = s.slope;
    this.position.x = s.x + s.rx * this.d;
    this.position.z = s.z + s.rz * this.d;
    this.position.y = s.y;
    this.roadHeading = s.h;
    if (!this.crashed) this.yaw = s.h - Math.atan2(this.lat, Math.max(this.speed, 5));
  }
  applyTo(obj) {
    obj.position.set(this.position.x, this.position.y + 0.02 + this.heave, this.position.z);
    obj.rotation.set(-Math.atan(this.slope) + this.pitch, this.yaw, this.roll);
  }
  snapshot() {
    return Object.fromEntries(SNAPSHOT_FIELDS.map((key) => [key, this[key]]));
  }
  // Only restore a previously accepted server checkpoint, never a client position.
  restore(state) {
    for (const key of SNAPSHOT_FIELDS) this[key] = state[key];
    this._place();
  }
};

// games/shared/simulation/VehicleDimensions.js
var CAR_TYPES = {
  player: { L: 4.4, W: 1.88 },
  sedan: { L: 4.6, W: 1.84 },
  suv: { L: 4.8, W: 1.96 },
  van: { L: 5.4, W: 2.05 },
  truck: { L: 8.6, W: 2.5 }
};

// games/shared/simulation/PickupSimulation.js
var PART_TYPES = Object.freeze([
  Object.freeze({ name: "Piston", points: 100 }),
  Object.freeze({ name: "Brake rotor", points: 150 })
]);
var PickupSimulation = class {
  constructor(seed, onCollect = () => {
  }) {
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
      const crossed = Math.min(this.lastS, vehicle.s) <= item.s + 2.5 && Math.max(this.lastS, vehicle.s) >= item.s - 2.5;
      if (collect && crossed && Math.abs(d - item.d) < 1.3) {
        item.active = false;
        this.onCollect(PART_TYPES[item.type], item.type);
      } else if (item.s < vehicle.s - 6 || item.s > vehicle.s + view + 30) item.active = false;
    }
    this.nextS = Math.max(this.nextS, vehicle.s + 30);
    for (const item of this.items) {
      if (item.active || this.nextS > vehicle.s + view * 0.85) continue;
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
    return {
      seed: this.seed,
      rng: this.rng.snapshot(),
      nextS: this.nextS,
      lastS: this.lastS,
      lastD: this.lastD,
      items: this.items.map(({ active, s, d, type }) => ({ active, s, d, type }))
    };
  }
  restore(state) {
    this.seed = state.seed;
    this.rng = mulberry32(state.rng);
    this.nextS = state.nextS;
    this.lastS = state.lastS;
    this.lastD = state.lastD;
    state.items.forEach((item, i) => Object.assign(this.items[i], item));
  }
};

// games/shared/simulation/TrafficSimulation.js
var TYPES = [["sedan", 5], ["suv", 3], ["van", 1.6], ["truck", 1.4]];
var LANE_SPEED = [[23, 27], [19, 23], [15, 19], [12, 15]];
var TrafficSimulation = class {
  constructor({ lanes = 4, laneWidth = 3.6, max = 28, seed = 1 } = {}) {
    this.lanes = lanes;
    this.laneW = laneWidth;
    this.max = max;
    this.seed = seed;
    this.cars = Array.from({ length: max }, () => ({
      active: false,
      s: 0,
      d: 0,
      lane: 0,
      speed: 0,
      pref: 0,
      L: 4.6,
      W: 1.84,
      type: "sedan",
      minGap: 99,
      inZone: false,
      appearance: 0
    }));
    this.reset();
  }
  reset() {
    this.rng = mulberry32(this.seed);
    this.spawnSerial = 0;
    this.cars.forEach((c) => {
      c.active = false;
    });
    this.spawnDist = 0;
    this.nextGap = 40;
    this.wallT = 0;
  }
  _pickType() {
    let r = this.rng() * TYPES.reduce((a, t) => a + t[1], 0);
    for (const [t, w] of TYPES) if ((r -= w) <= 0) return t;
    return "sedan";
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
      if (type === "truck" && lane < 2) lane = 2 + (this.rng() < 0.5 ? 0 : 1);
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
      if (type === "truck") pref = Math.min(pref, 16);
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
        inZone: false
      });
      free.appearance = this.spawnSerial++;
      this._place(free);
      return true;
    }
    return false;
  }
  /** Fill the road ahead so a run never starts on an empty highway. */
  prefill(playerS, viewDist, density) {
    for (let s = playerS + 110; s < playerS + viewDist * 0.85; s += (55 + this.rng() * 40) / density) this.spawnAt(s, playerS);
  }
  _place() {
  }
  // Rendering hook; never consumes gameplay randomness.
  update(dt, playerS, playerSpeed, density, viewDist) {
    this.spawnDist += playerSpeed * dt;
    if (this.spawnDist >= this.nextGap) {
      const ok = this.spawnAt(playerS + viewDist * 0.9 + this.rng() * 30, playerS);
      this.spawnDist = ok ? 0 : this.nextGap * 0.6;
      this.nextGap = 62 / density * (0.6 + this.rng() * 0.8);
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
    this.wallT += dt;
    if (this.wallT > 0.3) {
      this.wallT = 0;
      for (const a of act) {
        if (a.s < playerS + 45) continue;
        const lanes = /* @__PURE__ */ new Set(), group = [];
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
    return {
      seed: this.seed,
      rng: this.rng.snapshot(),
      spawnSerial: this.spawnSerial,
      spawnDist: this.spawnDist,
      nextGap: this.nextGap,
      wallT: this.wallT,
      cars: this.cars.map(({ mesh, ...car }) => ({ ...car }))
    };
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
};

// games/shared/simulation/DrivingSimulation.js
var DRIVING_VERSION = "driving-replay-v1";
var DRIVING_HORIZONS = Object.freeze([300, 460, 650]);
var COUNTERS = [
  "t",
  "runTime",
  "speedAdj",
  "parts",
  "pistons",
  "rotors",
  "score",
  "combo",
  "comboT",
  "maxCombo",
  "passes",
  "nearMisses",
  "closePasses"
];
function drivingSettings(game, values = {}, current = null) {
  if (!Object.hasOwn(ROAD_RULES, game) || !values || typeof values !== "object" || Array.isArray(values)) throw new Error("Invalid driving settings");
  const defaults = game === "cruise" ? { view: 460, assist: false, autoSpeed: true, speed: 22 } : { view: 460, density: "medium" };
  const result = { ...current || defaults };
  for (const [key, value] of Object.entries(values)) {
    if (!Object.hasOwn(defaults, key)) throw new Error("Invalid driving setting: " + key);
    if (key === "view") {
      if (!DRIVING_HORIZONS.includes(value) || current && value !== current.view) {
        throw new Error("Invalid or changed driving horizon");
      }
    } else if (key === "speed") {
      if (!Number.isFinite(value) || value < 8 || value > 40) throw new Error("Invalid speed");
    } else if (key === "density") {
      if (!Object.hasOwn(TRAFFIC_DENSITY, value)) throw new Error("Invalid traffic density");
    } else if (typeof value !== "boolean") throw new Error("Invalid driving assistance");
    result[key] = value;
  }
  return result;
}
var DrivingSimulation = class _DrivingSimulation {
  constructor(game, seed, settings = {}) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
      throw new Error("Invalid driving seed");
    }
    this.settings = drivingSettings(game, settings);
    this.game = game;
    this.seed = seed;
    this.road = new RoadPath(ROAD_RULES[game]);
    this.vehicle = new VehicleController(this.road, {
      ...VEHICLE_PRESETS[game],
      ...VEHICLE_EXTRAS[game]
    });
    this.vehicle.reset(0, game === "cruise" ? 18 : 30);
    this.vehicle.targetSpeed = game === "cruise" ? 18 : 34;
    for (const key of COUNTERS) this[key] = 0;
    this.ended = false;
    this.finishReason = null;
    this.mixedDifficulty = false;
    this.events = [];
    if (game === "cruise") {
      this.pickups = new PickupSimulation(seed, (part, type) => {
        this.parts++;
        this[type === 0 ? "pistons" : "rotors"]++;
        this.score += part.points;
        this.events.push({ type: "part", part: type, points: part.points });
      });
      this.pickups.reset(this.settings.view);
    } else {
      this.traffic = new TrafficSimulation({ seed });
      this.traffic.prefill(0, this.settings.view, TRAFFIC_DENSITY[this.settings.density]);
    }
    this.road.retain(0, this.settings.view);
  }
  step(dt, input, settings = null) {
    if (this.ended) throw new Error("Driving run already ended");
    if (!Number.isFinite(dt) || dt < 0 || dt > 0.05 || !input || !Number.isFinite(input.steer) || Math.abs(input.steer) > 1 || !Number.isFinite(input.throttle) || Math.abs(input.throttle) > 1) {
      throw new Error("Invalid driving frame");
    }
    if (settings) {
      const next = drivingSettings(this.game, settings, this.settings);
      if (next.density !== this.settings.density) this.mixedDifficulty = true;
      this.settings = next;
    }
    this.events = [];
    if (this.game === "cruise") cruiseControls(this, this.vehicle, dt, input, this.settings);
    else cutupControls(this, this.vehicle, input);
    this.vehicle.update(dt, input);
    if (this.game === "cruise") {
      this.runTime += dt;
      this.pickups.advance(this.vehicle, true, this.settings.view);
    } else {
      this.traffic.update(
        dt,
        this.vehicle.s,
        this.vehicle.speed,
        trafficDensity(this.settings.density, this.t),
        this.settings.view
      );
      advanceCutupScore(this, dt, this.vehicle.speed);
      inspectTraffic(this.vehicle, this.traffic.cars, CAR_TYPES.player, (gap) => {
        const event = awardPass(this, gap);
        if (!event) return;
        this[event.type === "near-miss" ? "nearMisses" : "closePasses"]++;
        this.events.push(event);
      }, () => {
        this.ended = true;
        this.finishReason = "collision";
        this.events.push({ type: "collision" });
      });
    }
    this.road.retain(this.vehicle.s, this.settings.view);
    return this.events;
  }
  finish() {
    if (this.ended) throw new Error("Driving run already ended");
    this.ended = true;
    this.finishReason = "voluntary";
  }
  metrics() {
    const common = {
      distance: Math.max(0, this.vehicle.s),
      seconds: this.game === "cruise" ? this.runTime : this.t,
      score: Math.floor(this.score)
    };
    return this.game === "cruise" ? { ...common, parts: this.parts, pistons: this.pistons, rotors: this.rotors } : {
      ...common,
      passes: this.passes,
      close_passes: this.closePasses,
      near_misses: this.nearMisses,
      combo: this.maxCombo,
      max_multiplier: multiplier(this.maxCombo)
    };
  }
  snapshot() {
    return {
      version: DRIVING_VERSION,
      game: this.game,
      seed: this.seed,
      settings: { ...this.settings },
      ended: this.ended,
      finishReason: this.finishReason,
      mixedDifficulty: this.mixedDifficulty,
      counters: Object.fromEntries(COUNTERS.map((key) => [key, this[key]])),
      road: this.road.snapshot(),
      vehicle: this.vehicle.snapshot(),
      ...this.pickups ? { pickups: this.pickups.snapshot() } : { traffic: this.traffic.snapshot() }
    };
  }
  // Only trusted checkpoint state may be passed here. Public evidence contains inputs, not snapshots.
  static restore(state) {
    if (state?.version !== DRIVING_VERSION) throw new Error("Unsupported driving checkpoint");
    const simulation = new _DrivingSimulation(state.game, state.seed, state.settings);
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
};

// games/shared/services/point-estimate.js
var pointPolicy = Object.freeze({
  activityWindow: 30,
  qualityWindow: 60,
  golfShotLimit: 20,
  base: 8,
  bonus: 7,
  dailyCap: 3600
});
var bounded = (value) => Math.max(0, Math.min(1, value));
var timeUnit = 1e6;
var qualityScale = 1e4;
var unitsPerPoint = BigInt(60 * timeUnit * qualityScale);
var PointEstimate = class {
  constructor(saved) {
    this.eligibleUs = saved?.eligibleUs ?? 0;
    this.units = BigInt(saved?.units ?? "0");
  }
  snapshot() {
    return { eligibleUs: this.eligibleUs, units: this.units.toString() };
  }
  add(eligibleUs, quality) {
    this.eligibleUs += eligibleUs;
    const rate = pointPolicy.base * qualityScale + pointPolicy.bonus * Math.round(bounded(quality) * qualityScale);
    this.units += BigInt(eligibleUs) * BigInt(rate);
  }
  result() {
    return {
      eligibleSeconds: this.eligibleUs / timeUnit,
      estimatedPoints: Math.min(pointPolicy.dailyCap, Number(this.units / unitsPerPoint))
    };
  }
};

// games/shared/services/driving-point-trial.js
var DRIVING_POINT_TRIAL = "driving-activity-trial-v1";
function drivingMotion(simulation) {
  const { s, d, speed } = simulation.vehicle;
  return { distance: s, lateral: d, speed, multiplier: multiplier(simulation.combo) };
}
var DrivingEligibility = class {
  constructor(game, estimate, saved) {
    this.game = game;
    this.estimate = estimate;
    this.elapsedUs = saved?.elapsedUs ?? 0;
    this.lastActivityUs = saved?.lastActivityUs ?? null;
    this.lastThrottle = saved?.lastThrottle ?? null;
    this.history = saved?.history ?? [];
    this.window = saved?.window ?? null;
  }
  observe(dtUs, input, before, after, events) {
    const window = this.window ??= {
      timeUs: 0,
      start: before,
      end: before,
      steeringUs: 0,
      firstThrottle: this.lastThrottle ?? input.throttle,
      lastThrottle: input.throttle,
      pickups: 0,
      passes: 0,
      multiplier: 1
    };
    window.timeUs += dtUs;
    window.steeringUs += dtUs * input.steer;
    window.end = after;
    window.lastThrottle = input.throttle;
    this.lastThrottle = input.throttle;
    for (const event of events) {
      if (event.type === "part") window.pickups += event.part === 1 ? 1.5 : 1;
      if (event.type === "near-miss") window.passes += 2;
      if (event.type === "close-pass") window.passes += 1;
    }
    window.multiplier = Math.max(window.multiplier, after.multiplier ?? 1);
    if (window.timeUs >= timeUnit) this.flush();
  }
  flush() {
    const window = this.window;
    if (!window) return;
    this.window = null;
    this.elapsedUs += window.timeUs;
    const lateral = window.end.lateral - window.start.lateral;
    const speed = window.end.speed - window.start.speed;
    const steerChangedTrajectory = Math.abs(window.steeringUs) >= 14e4 && Math.abs(lateral) >= 0.35 && Math.sign(lateral) === Math.sign(window.steeringUs);
    const speedInputChanged = Math.abs(window.lastThrottle - window.firstThrottle) >= 0.5 && Math.abs(speed) >= 0.8;
    const moving = window.end.distance - window.start.distance >= 2 * window.timeUs / timeUnit;
    if (!moving) return;
    if (steerChangedTrajectory || speedInputChanged) this.lastActivityUs = this.elapsedUs;
    if (this.lastActivityUs === null || this.elapsedUs - this.lastActivityUs >= pointPolicy.activityWindow * timeUnit) return;
    const end = this.estimate.eligibleUs + window.timeUs;
    const last = this.history.at(-1);
    if (last && Math.ceil(last.end / timeUnit) === Math.ceil(end / timeUnit)) {
      last.end = end;
      last.pickups += window.pickups;
      last.passes += window.passes;
      last.multiplier = Math.max(last.multiplier, window.multiplier);
    } else {
      this.history.push({ end, pickups: window.pickups, passes: window.passes, multiplier: window.multiplier });
    }
    while (this.history[0].end <= end - pointPolicy.qualityWindow * timeUnit) this.history.shift();
    const quality = this.game === "cruise" ? bounded(this.history.reduce((sum, item) => sum + item.pickups, 0) / 12) : 0.8 * bounded(this.history.reduce((sum, item) => sum + item.passes, 0) / 12) + 0.2 * bounded((Math.max(...this.history.map((item) => item.multiplier)) - 1) / 5);
    this.estimate.add(window.timeUs, quality);
  }
  pause() {
    this.flush();
    this.lastActivityUs = null;
    this.lastThrottle = null;
  }
};
function saveDrivingPointTrial(activity) {
  return {
    version: DRIVING_POINT_TRIAL,
    estimate: activity.estimate.snapshot(),
    result: activity.estimate.result(),
    elapsedUs: activity.elapsedUs,
    lastActivityUs: activity.lastActivityUs,
    lastThrottle: activity.lastThrottle,
    history: activity.history,
    window: activity.window
  };
}
function observeDrivingFrame(activity, simulation, frame) {
  const [dt, steer, throttle, settings] = frame;
  const input = { steer, throttle };
  if (!activity) return simulation.step(dt, input, settings);
  const clock = simulation.game === "cruise" ? "runTime" : "t";
  const before = drivingMotion(simulation), elapsedUs = Math.round(simulation[clock] * timeUnit);
  const events = simulation.step(dt, input, settings);
  activity.observe(Math.round(simulation[clock] * timeUnit) - elapsedUs, input, before, drivingMotion(simulation), events);
  return events;
}

// games/shared/services/driving-validator.js
var DRIVING_LIMITS = Object.freeze({ bytes: 65536, frames: 1800, seconds: 10 });
var permittedKeys = /* @__PURE__ */ new Set(["operation", "sequence", "frames"]);
function validateDriving(session, request, context) {
  if (!session || !["cruise", "cutup"].includes(session.game_id) || session.validator_version !== DRIVING_VERSION || session.status !== "active" || !Number.isInteger(session.revision) || session.revision < 0) {
    throw new Error("Invalid driving session");
  }
  if (!request || typeof request !== "object" || Array.isArray(request) || Object.keys(request).some((key) => !permittedKeys.has(key)) || !["checkpoint", "pause", "resume", "finish"].includes(request.operation) || request.sequence !== session.revision + 1) throw new Error("Invalid driving request or sequence");
  const now = context?.now;
  const budget = context?.availableSeconds;
  if (!Number.isFinite(now) || !Number.isFinite(budget) || budget < 0 || !Number.isFinite(Date.parse(session.expires_at)) || Date.parse(session.expires_at) <= now) {
    throw new Error("Expired driving session or missing server time budget");
  }
  if (session.state?.game !== session.game_id || session.state.seed !== Number(session.seed)) {
    throw new Error("Driving checkpoint does not match session");
  }
  const frames = request.frames;
  if (!Array.isArray(frames) || frames.length > DRIVING_LIMITS.frames || frames.length === 0 && request.operation === "checkpoint" || request.operation === "resume" && frames.length !== 0 || session.clock_running === false && frames.length !== 0) throw new Error("Invalid driving frames");
  if (new TextEncoder().encode(JSON.stringify(request)).length > DRIVING_LIMITS.bytes) {
    throw new Error("Driving evidence is too large");
  }
  let duration = 0;
  for (const frame of frames) {
    if (!Array.isArray(frame) || frame.length !== 3 && frame.length !== 4 || !Number.isFinite(frame[0]) || frame[0] <= 0 || frame[0] > 0.05 || !Number.isFinite(frame[1]) || Math.abs(frame[1]) > 1 || !Number.isFinite(frame[2]) || Math.abs(frame[2]) > 1) throw new Error("Invalid driving frame");
    duration += frame[0];
    if (frame.length === 4) drivingSettings(session.game_id, frame[3], session.state.settings);
  }
  if (duration > DRIVING_LIMITS.seconds + 1e-9 || duration > budget + 1e-9) {
    throw new Error("Driving evidence exceeds the server time budget");
  }
  const simulation = DrivingSimulation.restore(session.state), before = simulation.metrics();
  const savedTrial = session.state.pointTrial;
  const activity = context.pointTrialEnabled === true && savedTrial?.version === DRIVING_POINT_TRIAL ? new DrivingEligibility(session.game_id, new PointEstimate(savedTrial.estimate), structuredClone(savedTrial)) : null;
  const events = [];
  for (const frame of frames) events.push(...observeDrivingFrame(activity, simulation, frame));
  if (request.operation === "finish" && !simulation.ended) simulation.finish();
  const totals = simulation.metrics();
  const metrics = {
    distance: Math.max(0, totals.distance - before.distance),
    seconds: Math.max(0, totals.seconds - before.seconds)
  };
  for (const key of session.game_id === "cruise" ? ["parts", "pistons", "rotors"] : ["passes", "close_passes", "near_misses"]) {
    metrics[key] = totals[key] - before[key];
  }
  if (session.game_id === "cruise") metrics.game_points = totals.score - before.score;
  if (simulation.ended) Object.assign(metrics, {
    runs: 1,
    score: totals.score,
    longest_distance: totals.distance,
    ...session.game_id === "cutup" ? {
      combo: totals.combo,
      max_multiplier: totals.max_multiplier,
      longest_seconds: totals.seconds,
      most_passes: totals.passes
    } : {}
  });
  const state = simulation.snapshot();
  if (activity) {
    if (simulation.ended) activity.flush();
    else if (request.operation === "pause" || request.operation === "resume") activity.pause();
    state.pointTrial = saveDrivingPointTrial(activity);
  }
  return {
    state,
    metrics,
    totals,
    events,
    finished: simulation.ended,
    finishReason: simulation.finishReason,
    acceptedSeconds: duration,
    verification: "deterministic-input-replay",
    rewardsEnabled: false,
    rankingsEnabled: false
  };
}
export {
  DRIVING_LIMITS,
  DRIVING_VERSION,
  DrivingSimulation,
  drivingSettings,
  validateDriving
};
