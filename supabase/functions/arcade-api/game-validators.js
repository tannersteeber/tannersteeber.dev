// games/frostline/Course.js
var gates = [
  [360, -6, 19, 15, "Sunrise Park"],
  [760, 14, 12, 14, "Fir Hollow"],
  [1160, -14, 13, 13, "Glacier Bowl"],
  [1560, 11, 12, 12, "Knife Ridge"],
  [1960, -5, 13, 12, "Village Run"]
];
var finish = gates.at(-1)[0];
var jumps = [
  [110, -16, 7, 6, 20],
  [104, 0, 6, 2, 12],
  [178, 1, 6, 2.6, 14],
  [271, 15, 8, 4, 18],
  [260, -13, 8, 2, 16, true],
  [458, 16, 8, 7, 22],
  [462, -8, 7, 3, 16],
  [543, -12, 7, 3, 16],
  [642, 3, 8, 6, 20],
  [656, -18, 6, 3, 18, true],
  [864, -13, 7, 5, 18],
  [858, 10, 7, 3, 14],
  [934, 9, 7, 2, 12],
  [1040, 0, 8, 7, 20],
  [1054, 19, 6, 3, 16, true],
  [1256, 10, 7, 7, 20],
  [1264, -9, 7, 2, 12, true],
  [1340, -10, 7, 2, 12],
  [1440, -5, 8, 6, 18],
  [1440, 14, 6, 3, 16],
  [1660, -16, 8, 7, 20],
  [1650, 6, 6, 3, 16],
  [1730, 7, 7, 3, 16],
  [1828, 12, 9, 8, 22],
  [1832, -10, 7, 4, 16]
];
var clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
var bell = (d, c, r) => Math.max(0, 1 - ((d - c) / r) ** 2) ** 2;
var width = (d) => 32 - 12 * bell(d, 1340, 185) - 6 * bell(d, 540, 100) + 3 * Math.sin(d / 67);
var base = (d) => -0.269 * d + 2.1 * Math.sin(d / 44) + 3 * Math.sin(d / 89);
function ramp(x, d) {
  for (const j of jumps) {
    if (j[0] < d) continue;
    if (j[0] - d > 22) continue;
    if (d >= j[0] - j[4] && Math.abs(x - j[1]) < j[2] + 3) return j;
  }
}
function weight(x, j) {
  return clamp((j[2] + 3 - Math.abs(x - j[1])) / 4);
}
function vertex(x, d) {
  const bank = Math.max(0, Math.abs(x) - width(d) + 6);
  const wall = bell(d, 978, 180) * Math.max(0, Math.abs(x) - 10) ** 2 * 0.017;
  let y = base(d) + 0.54 * Math.sin(x * 0.16 + d * 0.053) + wall + Math.min(8, bank * bank * 0.055);
  for (const j of jumps) {
    const delta = d - j[0];
    if (delta < -j[4] || delta > 6) continue;
    y += weight(x, j) * j[3] * (delta <= 0 ? (1 + delta / j[4]) ** 2 : 1 - delta / 6);
  }
  return y;
}
function snow(x, d) {
  const a = Math.floor(x), b = Math.floor(d), u = x - a, v = d - b;
  if (u + v < 1) return vertex(a, b) * (1 - u - v) + vertex(a + 1, b) * u + vertex(a, b + 1) * v;
  return vertex(a + 1, b + 1) * (u + v - 1) + vertex(a + 1, b) * (1 - v) + vertex(a, b + 1) * (1 - u);
}

// games/frostline/Simulation.js
var FROSTLINE_VERSION = "frostline-v1";
var hz = 60;
var dt = 1 / hz;
var emptyAir = () => ({
  air: 0,
  grab: 0,
  holding: false,
  lastGrab: -100,
  spin: 0,
  flip: 0,
  spinGoal: 0,
  flipGoal: 0,
  spinRate: 0,
  flipRate: 0
});
function newRun(mode) {
  if (!["time", "trick"].includes(mode)) throw Error("Unknown event");
  return {
    version: FROSTLINE_VERSION,
    game: "frostline",
    mode,
    seed: 1,
    tick: 0,
    x: 0,
    d: 0,
    y: snow(0, 0),
    v: 10,
    vx: 0,
    vy: 0,
    edge: 0,
    tuck: 0,
    clock: gates[0][3] * hz,
    gate: 0,
    charge: 0,
    down: false,
    stance: 1,
    pivot: 0,
    pivotDir: 0,
    crash: 0,
    impact: 0,
    launch: 0,
    ...emptyAir(),
    score: 0,
    chain: 0,
    lastTrick: -1e3,
    recent: [],
    grade: "",
    notice: "",
    noticeAt: -200,
    bank: 0,
    ended: false,
    finishReason: null,
    turnOrigin: 0,
    turnDir: 0,
    turns: 0,
    gateTurns: 0,
    gateCrashes: 0,
    activeUntil: 0,
    quality: 0,
    rampJump: false,
    stats: {
      jumps: 0,
      tricks: 0,
      crashes: 0,
      air_ticks: 0,
      peak_mph: 0,
      longest_ft: 0,
      rotations: 0,
      grabs: 0,
      switch_tricks: 0,
      backflips: 0,
      checkpoints: 0,
      best_section: 0,
      best_trick: 0,
      combo: 0,
      combinations: 0
    }
  };
}
function clearActions(s) {
  s.down = false;
  s.charge = 0;
  s.holding = false;
}
var approach = (a, b, step2) => a + clamp(b - a, -step2, step2);
var multiplier = (s) => 1 + Math.min(8, s.chain) * 0.25;
function trick(s) {
  const spins = Math.round(Math.abs(s.spin) / 180), flips = Math.round(Math.abs(s.flip) / 360);
  const grab = s.grab >= 9, sw = s.stance < 0;
  const key = [spins * Math.sign(s.spin), flips * Math.sign(s.flip), Number(grab)].join("/");
  const repeats = s.recent.filter((k) => k === key).length;
  const name = [
    sw ? "Switch" : "",
    spins ? (s.spin * s.stance > 0 ? "Frontside " : "Backside ") + spins * 180 : "",
    flips ? (flips > 1 ? "Double " : "") + (s.flip > 0 ? "Frontflip" : "Backflip") : "",
    grab ? "Grab" : ""
  ].filter(Boolean).join(" ");
  const moves = Number(!!spins) + Number(!!flips) + Number(grab);
  const base2 = spins * (95 + 20 * spins) + flips * (270 + 60 * flips) + (grab ? 65 + 3 * s.grab : 0);
  const points = Math.round(
    base2 * (1 + s.air / 360) * (1 + 0.32 * (moves - 1)) * (sw ? 1.25 : 1) * multiplier(s) * 0.55 ** repeats
  );
  return { spins, flips, grab, key, repeats, name: moves ? name : "Air", moves, points };
}
function announce(s, grade, notice, bank = 0) {
  Object.assign(s, { grade, notice, bank, noticeAt: s.tick });
}
function crash(s, why) {
  Object.assign(s, emptyAir(), {
    crash: 70,
    pivot: 0,
    v: s.v * 0.32,
    vx: 0,
    edge: 0,
    charge: 0,
    chain: 0,
    tuck: 0,
    activeUntil: 0
  });
  s.stats.crashes++;
  announce(s, "CRASH", why);
}
function land(s, slope, cross) {
  const error = Math.abs(s.spin - Math.round(s.spin / 180) * 180) + Math.abs(s.flip - Math.round(s.flip / 360) * 360) * 0.85;
  const risk = error + (s.air - s.lastGrab < 8 ? 48 : 0) + Math.max(0, Math.abs(cross) - 0.35) * 38 + Math.max(0, s.v * slope + s.vx * cross - s.vy - 31) * 2;
  if (risk > 69) {
    crash(s, "Unfinished landing");
    return;
  }
  const grade = risk > 33 ? "SKETCHY" : risk > 7 || s.air - s.lastGrab < 16 ? "CLEAN" : "PERFECT";
  const t = trick(s), a = s.stats;
  a.jumps++;
  a.longest_ft = Math.max(a.longest_ft, Math.round((s.d - s.launch) * 3.28084));
  let bank = 0;
  if (t.moves) {
    bank = Math.round(t.points * (grade === "PERFECT" ? 1.25 : grade === "CLEAN" ? 1 : 0.45));
    s.score += bank;
    a.tricks++;
    if (t.grab) a.grabs++;
    if (s.stance < 0) a.switch_tricks++;
    if (s.flip < 0) a.backflips += t.flips;
    a.rotations = Math.max(a.rotations, t.spins / 2 + t.flips);
    if (s.mode === "trick") {
      a.best_trick = Math.max(a.best_trick, bank);
      a.combo = Math.max(a.combo, multiplier(s));
      if (t.moves >= 2) a.combinations++;
      if (!t.repeats && s.recent.length > 0 && (s.rampJump || t.moves >= 2) && (t.spins || t.flips) && grade !== "SKETCHY") {
        s.activeUntil = s.tick + hz * 8;
        s.quality = clamp(0.15 * t.spins + 0.34 * t.flips + 0.19 * Number(t.grab) + s.chain * 0.06);
      }
    }
    s.chain = grade === "SKETCHY" ? 0 : Math.min(8, s.chain + 1);
    s.lastTrick = s.tick;
    s.recent = [t.key, ...s.recent.slice(0, 2)];
    if (grade !== "SKETCHY") s.v = Math.min(39, s.v + (grade === "PERFECT" ? 2 : 1));
  }
  if (grade === "SKETCHY") {
    s.v *= 0.78;
    s.chain = 0;
  }
  if (t.spins % 2) s.stance *= -1;
  announce(s, grade, t.moves ? t.name : "Touchdown", bank);
  Object.assign(s, emptyAir(), { impact: 18, vy: 0 });
}
function rotate(s, axis, unit, impulse, max, rate) {
  const goal = axis + "Goal", speed = axis + "Rate";
  s[goal] = clamp(s[goal] + impulse * unit, -max, max);
  const diff = s[goal] - s[axis];
  const target = Math.sign(diff) * Math.min(rate, Math.sqrt(Math.abs(diff) * rate * 12));
  s[speed] = approach(s[speed], target, rate / 6);
  if (Math.abs(diff) <= Math.abs(s[speed] * dt) && diff * s[speed] >= 0) {
    s[axis] = s[goal];
    s[speed] = 0;
  } else s[axis] += s[speed] * dt;
}
function end(s, reason) {
  s.ended = true;
  s.finishReason = reason;
}
function step(s, [steer, speed, action, pivot, spin, flip]) {
  if (s.ended) throw Error("Run already finished");
  s.tick++;
  const a = s.stats, pressed = action === 1, fresh = pressed && !s.down;
  const jump = action === 0 && s.down && s.charge > 0;
  s.down = pressed;
  if (action === 2) clearActions(s);
  if (s.impact) s.impact--;
  if (s.pivot) s.pivot--;
  if (s.tick - s.lastTrick > hz * 7) s.chain = 0;
  if (s.crash) {
    s.crash--;
    s.d += s.v * dt;
    s.y = snow(s.x, s.d);
  } else {
    const x = s.x, d = s.d;
    const slope = (snow(x, d + 0.6) - snow(x, d - 0.6)) / 1.2;
    const cross = (snow(x + 0.6, d) - snow(x - 0.6, d)) / 1.2;
    if (!s.air) {
      if (pivot && !s.pivot) {
        s.pivot = 18;
        s.pivotDir = pivot;
        s.stance *= -1;
      }
      if (pressed && (fresh || s.charge)) s.charge = Math.min(42, s.charge + 1);
      s.tuck = approach(s.tuck, speed, 0.075);
      s.edge += (steer * 0.01 - s.edge) * 0.14;
      s.vx += (s.edge * (7 + s.v * 0.27) - s.vx) * 0.095 - cross * 0.14;
      const limit = width(d);
      if (Math.abs(x) > limit - 2) s.vx -= Math.sign(x) * (Math.abs(x) - limit + 2) * 0.28;
      s.v = clamp(
        s.v + dt * (4.25 - 12 * clamp(slope, -0.55, 0.35) + 5.4 * s.tuck - 0.0105 * s.v ** 2 - 3.3 * s.edge ** 2),
        5,
        39
      );
      const dir = Math.sign(s.edge);
      if (Math.abs(s.edge) > 0.2 && dir !== s.turnDir) {
        s.turnDir = dir;
        s.turnOrigin = x;
      }
      if (s.turnDir && (x - s.turnOrigin) * s.turnDir > 3.5 && Math.abs(s.edge) > 0.2 && Math.abs(x) < limit - 3) {
        s.turns++;
        s.turnOrigin = x + 100 * s.turnDir;
        if (s.mode === "time" && s.turns >= 2 && s.gate) {
          s.activeUntil = s.tick + hz * 8;
          s.quality = clamp(0.16 + s.gate * 0.1 + (s.v - 22) * 0.03);
        }
      }
      const j = ramp(x, d);
      const toLip = j ? j[0] - d : Infinity;
      const lip = j && toLip <= s.v * dt && weight(x, j) > 0.12;
      if (jump || lip) {
        const timed = j && toLip < 3;
        const pop = jump || s.charge ? (4.7 + 5.7 * s.charge / 42) * (timed ? 1.24 : 1) : 0;
        const pitch = timed ? Math.max(0, j[3] * 1.85 / j[4] * weight(x, j) - 0.26) : clamp(slope, -0.55, 0.32);
        s.vy = s.v * pitch + pop + clamp(s.vx * cross, -2, 2);
        s.rampJump = !!timed;
        s.air = 1;
        s.launch = d;
        s.charge = 0;
        s.pivot = 0;
      }
    } else {
      s.air++;
      if (fresh) s.holding = true;
      if (!pressed) s.holding = false;
      if (s.holding) {
        s.grab++;
        s.lastGrab = s.air;
      }
      rotate(s, "spin", 180, spin, 1080, 580);
      rotate(s, "flip", 360, flip, 720, 690);
    }
    s.d += s.v * dt;
    s.x += s.vx * dt;
    if (Math.abs(s.x) > width(s.d) + 1) {
      s.x = Math.sign(s.x) * (width(s.d) - 2);
      crash(s, "Outside the ropes");
    }
    const ground = snow(s.x, s.d);
    if (s.air) {
      a.air_ticks++;
      s.vy -= 19 * dt;
      s.y += s.vy * dt;
      if (s.y <= ground && s.air > 3) land(s, slope, cross);
      else s.y = Math.max(ground, s.y);
    }
    if (!s.air) s.y = ground;
  }
  a.peak_mph = Math.max(a.peak_mph, Math.round(s.v * 2.23694));
  const [distance, centre, half] = gates[s.gate];
  if (s.mode === "time") {
    s.clock--;
    a.best_section = s.gate + 1;
  }
  if (s.d >= distance) {
    if (s.mode === "time") {
      if (Math.abs(s.x - centre) > half) {
        end(s, "missed");
        return;
      }
      a.checkpoints++;
      if (s.turns - s.gateTurns >= 2 && s.gateCrashes === a.crashes) {
        s.activeUntil = s.tick + hz * 10;
        s.quality = clamp(0.4 + s.clock / 600);
      }
      s.gateTurns = s.turns;
      s.gateCrashes = a.crashes;
    }
    s.gate++;
    if (s.gate === gates.length) end(s, "finish");
    else if (s.mode === "time") s.clock += gates[s.gate][3] * hz;
  }
  if (s.mode === "time" && s.clock <= 0 && !s.ended) end(s, "timeout");
}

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

// games/shared/services/frostline-validator.js
function initialFrostline(mode) {
  return {
    ...newRun(mode),
    pointTrial: { version: "frostline-activity-v1", estimate: new PointEstimate().snapshot() }
  };
}
var sums = [
  "jumps",
  "tricks",
  "crashes",
  "grabs",
  "switch_tricks",
  "backflips",
  "checkpoints",
  "combinations"
];
var peaks = ["peak_mph", "longest_ft", "rotations", "best_section", "best_trick", "combo"];
function totals(s) {
  const out = { seconds: s.tick / hz, distance: s.d, airtime: s.stats.air_ticks / hz };
  for (const k of [...sums, ...peaks]) if (s.stats[k]) out[k] = s.stats[k];
  if (s.finishReason === "finish") {
    out.completed = 1;
    if (s.mode === "time") {
      out.trials = 1;
      out.alpine_time_v1 = s.tick / hz;
    } else {
      out.attacks = 1;
      if (s.score > 0) out.alpine_score_v1 = s.score;
    }
  }
  return out;
}
function validFrame(f) {
  return Array.isArray(f) && f.length === 6 && f.every(Number.isInteger) && Math.abs(f[0]) <= 100 && [0, 1].includes(f[1]) && [0, 1, 2].includes(f[2]) && f.slice(3).every((n) => Math.abs(n) <= 1);
}
function validateFrostline(session, request, { now, availableSeconds }) {
  const old = session.state;
  if (session.game_id !== "frostline" || session.validator_version !== FROSTLINE_VERSION || old.version !== FROSTLINE_VERSION || old.game !== "frostline" || Number(session.seed) !== 1 || old.seed !== 1 || old.mode !== session.rules_settings.mode || session.status !== "active" || old.ended || !Number.isFinite(now) || !(Date.parse(session.expires_at) > now)) {
    throw Error("Invalid Frostline session");
  }
  const { frames, operation, sequence } = request;
  if (Object.keys(request).length !== 3 || sequence !== session.revision + 1 || !["checkpoint", "pause", "resume", "finish"].includes(operation) || !Array.isArray(frames) || frames.length > 600 || !frames.every(validFrame) || !Number.isFinite(availableSeconds) || frames.length / hz > availableSeconds + 1e-6 || (operation === "resume" ? session.clock_running || frames.length : !session.clock_running) || operation === "checkpoint" && !frames.length) throw Error("Invalid Frostline evidence");
  const state = structuredClone(old);
  const points = new PointEstimate(state.pointTrial.estimate);
  for (const frame of frames) {
    step(state, frame);
    if (state.activeUntil > state.tick && !state.crash) {
      const us = Math.round(state.tick * 1e6 / hz) - Math.round((state.tick - 1) * 1e6 / hz);
      points.add(us, state.quality);
    }
  }
  if (operation === "finish" && !state.ended) throw Error("Course still active");
  if (operation === "pause" || operation === "resume") clearActions(state);
  state.pointTrial.estimate = points.snapshot();
  const metrics = totals(state);
  for (const k of [...sums, "distance", "airtime"]) {
    if (metrics[k]) metrics[k] -= totalsValue(old, k);
  }
  for (const k of peaks) if (metrics[k] === old.stats[k]) delete metrics[k];
  metrics.seconds = frames.length / hz;
  for (const k in metrics) if (!metrics[k] && k !== "seconds") delete metrics[k];
  return {
    state,
    metrics,
    totals: totals(state),
    acceptedSeconds: metrics.seconds,
    finished: state.ended,
    finishReason: state.finishReason,
    verification: "deterministic-input-replay"
  };
}
function totalsValue(s, k) {
  return k === "distance" ? s.d : k === "airtime" ? s.stats.air_ticks / hz : s.stats[k];
}

// games/shared/engine/MathUtils.js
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

// games/ripagolf/SurfacePhysics.js?v=20261026-touch-9
var SURFACE_PHYSICS = Object.freeze({
  green: {
    restitution: 0.16,
    contactFriction: 0.38,
    landingDrag: 0.035,
    rolling: 0.22,
    grip: 0.25,
    launch: 1
  },
  fairway: {
    restitution: 0.34,
    contactFriction: 0.11,
    rolling: 0.85,
    speedDrag: 0.02,
    grip: 1.05,
    launch: 1
  },
  tee: { restitution: 0.32, contactFriction: 0.1, rolling: 0.8, speedDrag: 0.02, grip: 1, launch: 1 },
  rough: {
    restitution: 0.13,
    contactFriction: 0.36,
    rolling: 2.25,
    speedDrag: 0.03,
    grip: 2.7,
    launch: 0.8
  },
  sand: {
    restitution: 0.04,
    contactFriction: 0.72,
    rolling: 4.8,
    speedDrag: 0.04,
    grip: 5.5,
    launch: 0.65
  },
  water: { restitution: 0, contactFriction: 1, rolling: 8, grip: 8, launch: 0 }
});
var surfacePhysics = (lie) => SURFACE_PHYSICS[lie] || SURFACE_PHYSICS.rough;

// games/ripagolf/rules.js?v=20261026-touch-9
var CLUBS = [
  { id: "driver", name: "Driver", speed: 75, loft: 16, spin: 2400, accuracy: 7, carry: 246 },
  { id: "wood", name: "Fairway wood", speed: 64, loft: 19, spin: 3200, accuracy: 6, carry: 228 },
  { id: "hybrid", name: "Hybrid", speed: 57, loft: 23, spin: 4e3, accuracy: 5, carry: 218 },
  { id: "long", name: "Long iron", speed: 51, loft: 28, spin: 4700, accuracy: 4.5, carry: 201 },
  { id: "mid", name: "Mid iron", speed: 44, loft: 34, spin: 5600, accuracy: 4, carry: 161 },
  { id: "short", name: "Short iron", speed: 37, loft: 41, spin: 6600, accuracy: 3.5, carry: 117 },
  { id: "pitch", name: "Pitching wedge", speed: 30, loft: 48, spin: 7600, accuracy: 3, carry: 77 },
  { id: "sand", name: "Sand wedge", speed: 24, loft: 56, spin: 8400, accuracy: 2.5, carry: 47 },
  { id: "putter", name: "Putter", speed: 4.4, loft: 0, spin: 0, accuracy: 2, carry: 40 }
];
var clamp2 = (v, a, b) => Math.max(a, Math.min(b, v));

// games/ripagolf/Course.js
var Course = class {
  constructor(seed, index = 1) {
    this.seed = seed >>> 0;
    this.index = index;
    const r = this.rng = mulberry32(this.seed);
    this.par = [3, 4, 5][Math.floor(r() * 3)];
    this.length = { 3: 115, 4: 245, 5: 365 }[this.par] + r() * { 3: 55, 4: 90, 5: 95 }[this.par];
    this.bend = (r() - 0.5) * (this.par === 3 ? 18 : 58);
    this.phase = r() * 6.28;
    this.width = 16 - Math.min(index / 20, 3) + r() * 3;
    this.pin = { x: this.center(this.length) + (r() - 0.5) * 6, z: this.length };
    this.greenRadius = 15 + r() * 3;
    this.greenX = (r() - 0.5) * 0.025;
    this.greenZ = (r() - 0.5) * 0.025;
    this.terrainStrength = 1;
    this.greenBase = this.baseHeight(this.pin.x, this.pin.z) + 2.4;
    this.tee = { x: 0, z: 0 };
    this.hazards = [];
    for (let i = 0; i < 2 + (this.par > 3 ? 2 : 0); i++) {
      const z = 35 + r() * Math.max(15, this.length - 75), side = r() < 0.5 ? -1 : 1, water = i === 0 && this.par > 3;
      this.hazards.push({
        x: this.center(z) + side * (this.width + 10 + r() * 9),
        z,
        rx: water ? 9 + r() * 5 : 5 + r() * 4,
        rz: water ? 16 + r() * 9 : 7 + r() * 7,
        type: water ? "water" : "sand"
      });
    }
    this.hazards.push({
      x: this.pin.x + (r() < 0.5 ? -1 : 1) * (this.greenRadius + 6),
      z: this.length - 6,
      rx: 5,
      rz: 9,
      type: "sand"
    });
    for (const h of this.hazards) if (h.type === "water") h.level = this.baseHeight(h.x, h.z) - 0.65;
    const angle = r() * Math.PI * 2, speed = 1.5 + r() * (3.2 + Math.min(index, 20) * 0.08);
    this.wind = { x: Math.sin(angle) * speed, z: Math.cos(angle) * speed, speed, angle };
    this.trees = [];
    for (let i = 0; i < 90; i++) {
      const z = -15 + r() * (this.length + 60), x = (r() < 0.5 ? -1 : 1) * (38 + r() * 42);
      if (Math.hypot(x - this.pin.x, z - this.pin.z) < this.greenRadius + 8 || this.surface(x, z) !== "rough" || Math.abs(x - this.center(z)) < this.width + 5) continue;
      this.trees.push({ x, z, scale: 0.8 + r() * 1.1 });
    }
    this.rebuildTerrain();
    for (let attempt = 0; !this.validation.valid && attempt < 4; attempt++) {
      this.terrainStrength *= 0.65;
      this.rebuildTerrain();
    }
    if (!this.validation.valid) throw new Error("Course failed playability validation");
  }
  center(z) {
    return this.bend * Math.pow(Math.sin(clamp2(z / this.length, 0, 1) * Math.PI), 2);
  }
  baseHeight(x, z) {
    const t = this.terrainStrength ?? 1;
    return t * (5.8 * Math.sin(z / 87 + this.phase) + 2.6 * Math.sin(z / 39 + this.phase * 0.7) + 2.5 * Math.sin(x / 61 + this.phase) * Math.sin(z / 113 + 0.4) + 0.6 * Math.sin(x / 22 + z / 36));
  }
  rawHeight(x, z) {
    let y = this.baseHeight(x, z), t = this.terrainStrength ?? 1;
    const g = 1 - smoothstep(
      this.greenRadius - 3,
      this.greenRadius + 12,
      Math.hypot(x - this.pin.x, z - this.pin.z)
    );
    const green = this.baseHeight(this.pin.x, this.pin.z) + 2.4 * t + (x - this.pin.x) * this.greenX + (z - this.pin.z) * this.greenZ;
    y = y * (1 - g) + green * g;
    const tee = 1 - smoothstep(5, 23, Math.hypot(x, z));
    y = y * (1 - tee) + (this.baseHeight(0, 0) + 1.8 * t) * tee;
    for (const h of this.hazards) {
      const radius = Math.hypot((x - h.x) / h.rx, (z - h.z) / h.rz), blend = 1 - smoothstep(0.25, 1.12, radius);
      if (h.type === "sand") y -= 0.85 * t * blend;
      else y = y * (1 - blend) + (h.level - 1.5) * blend;
    }
    return y;
  }
  rebuildTerrain() {
    const step2 = 1.5, sorted = (min, max, extra) => [
      .../* @__PURE__ */ new Set([
        ...Array.from(
          { length: Math.ceil((max - min) / step2) + 1 },
          (_, i) => Math.min(max, min + i * step2)
        ),
        ...extra
      ])
    ].sort((a, b) => a - b);
    const xs = sorted(-91, 91, [this.pin.x - 0.25, this.pin.x + 0.25]), zs = sorted(-30, this.length + 70, [this.pin.z - 0.25, this.pin.z + 0.25]);
    const heights = new Float32Array(xs.length * zs.length);
    for (let j = 0; j < zs.length; j++) {
      for (let i = 0; i < xs.length; i++) {
        heights[j * xs.length + i] = this.rawHeight(xs[i], zs[j]);
      }
    }
    this.heightfield = { xs, zs, heights };
    this.validation = this.validate();
  }
  cell(axis, value) {
    let lo = 0, hi = axis.length - 1;
    while (hi - lo > 1) {
      const mid = lo + hi >> 1;
      if (axis[mid] <= value) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  sample(x, z) {
    const f = this.heightfield;
    if (!f || x < f.xs[0] || x > f.xs.at(-1) || z < f.zs[0] || z > f.zs.at(-1)) {
      return { height: this.rawHeight(x, z), slope: null };
    }
    const i = this.cell(f.xs, x), j = this.cell(f.zs, z), dx = f.xs[i + 1] - f.xs[i], dz = f.zs[j + 1] - f.zs[j], u = (x - f.xs[i]) / dx, v = (z - f.zs[j]) / dz, k = j * f.xs.length + i;
    const a = f.heights[k], b = f.heights[k + f.xs.length], c = f.heights[k + 1], d = f.heights[k + f.xs.length + 1];
    return u + v <= 1 ? { height: a + u * (c - a) + v * (b - a), slope: { x: (c - a) / dx, z: (b - a) / dz } } : {
      height: d + (1 - u) * (b - d) + (1 - v) * (c - d),
      slope: { x: (d - b) / dx, z: (d - c) / dz }
    };
  }
  height(x, z) {
    return this.sample(x, z).height;
  }
  slope(x, z) {
    const value = this.sample(x, z);
    if (value.slope) return value.slope;
    const e = 0.05;
    return {
      x: (this.rawHeight(x + e, z) - this.rawHeight(x - e, z)) / (2 * e),
      z: (this.rawHeight(x, z + e) - this.rawHeight(x, z - e)) / (2 * e)
    };
  }
  waterAt(x, z) {
    const h = this.hazards.find(
      (h2) => h2.type === "water" && ((x - h2.x) / h2.rx) ** 2 + ((z - h2.z) / h2.rz) ** 2 < 1
    );
    return h ? { level: h.level } : null;
  }
  validate() {
    let maxSlope = 0;
    const issues = [];
    for (let z = 0; z <= this.length; z += 3) {
      const x = this.center(z), s = this.slope(x, z);
      maxSlope = Math.max(maxSlope, Math.hypot(s.x, s.z));
      if (!["tee", "fairway", "green"].includes(this.surface(x, z))) issues.push("blocked route");
    }
    if (maxSlope > 0.28) issues.push("route slope");
    if (this.surface(this.pin.x, this.pin.z) !== "green" || !this.inBounds(this.pin.x, this.pin.z)) issues.push("pin");
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8, s = this.slope(this.pin.x + Math.cos(a) * 4, this.pin.z + Math.sin(a) * 4);
      if (Math.hypot(s.x, s.z) > 0.035) issues.push("putting slope");
    }
    return { valid: issues.length === 0, maxSlope, issues: [...new Set(issues)] };
  }
  surface(x, z) {
    if (Math.hypot(x - this.pin.x, z - this.pin.z) < this.greenRadius) return "green";
    if (Math.hypot(x, z) < 7) return "tee";
    for (const h of this.hazards) {
      if (((x - h.x) / h.rx) ** 2 + ((z - h.z) / h.rz) ** 2 < 1) return h.type;
    }
    if (z >= 0 && z <= this.length && Math.abs(x - this.center(z)) < this.width * (0.9 + 0.1 * Math.sin(z / 30))) return "fairway";
    return "rough";
  }
  inBounds(x, z) {
    return Math.abs(x) < 88 && z > -24 && z < this.length + 48;
  }
  relief(x, z) {
    let at = clamp2(z - 8, 8, this.length - 20);
    while (this.surface(this.center(at), at) === "water" && at > 8) at -= 4;
    return { x: this.center(at), z: at };
  }
  windAt(time) {
    const factor = 1 + 0.08 * Math.sin(time * 0.25 + this.phase);
    return { x: this.wind.x * factor, z: this.wind.z * factor };
  }
  distance(x, z) {
    return Math.hypot(x - this.pin.x, z - this.pin.z);
  }
};

// games/ripagolf/CupPhysics.js?v=20261026-touch-9
var BALL_RADIUS = 0.04267 / 2;
var CUP_RADIUS = 0.108 / 2;
var CUP_DEPTH = 0.1016;
var CUP_CLEARANCE = CUP_RADIUS - BALL_RADIUS;
function cupSweep(a, b, pin, radius = CUP_CLEARANCE) {
  const x = a.x - pin.x, z = a.z - pin.z, dx = b.x - a.x, dz = b.z - a.z, A = dx * dx + dz * dz;
  const closest = A ? clamp2(-(x * dx + z * dz) / A, 0, 1) : 0;
  const miss = Math.hypot(x + dx * closest, z + dz * closest);
  if (miss > radius) return null;
  if (A < 1e-14) return { enter: 0, exit: 1, closest, miss };
  const B = 2 * (x * dx + z * dz), D = B * B - 4 * A * (x * x + z * z - radius * radius);
  if (D < 0) return null;
  const enter = Math.max(0, (-B - Math.sqrt(D)) / (2 * A)), exit = Math.min(1, (-B + Math.sqrt(D)) / (2 * A));
  return enter <= exit ? { enter, exit, closest, miss } : null;
}
function cupContact(before, after, velocity, course, rolling) {
  const pin = course.pin, level = course.height(pin.x, pin.z), speed = Math.hypot(velocity.x, velocity.z);
  const hit = cupSweep(before, after, pin);
  if (hit) {
    const chord = 2 * Math.sqrt(Math.max(0, CUP_CLEARANCE * CUP_CLEARANCE - hit.miss * hit.miss));
    const fallTime = Math.sqrt(2 * BALL_RADIUS * 0.55 / 9.81);
    const slow = speed < Math.max(0.18, chord / fallTime);
    const crossing = before.y >= level + BALL_RADIUS - 2e-3 && after.y <= level + BALL_RADIUS;
    const steep = velocity.y < -0.4 && -velocity.y > speed * 1.5;
    if (rolling && slow || !rolling && crossing && (slow || steep)) {
      const t = rolling ? hit.closest : clamp2((before.y - level - BALL_RADIUS) / (before.y - after.y || 1), 0, 1);
      const x = before.x + (after.x - before.x) * t, z = before.z + (after.z - before.z) * t;
      if (Math.hypot(x - pin.x, z - pin.z) <= CUP_CLEARANCE + 1e-5) {
        return { type: "entry", x, z, level };
      }
    }
  }
  const dx = after.x - before.x, dz = after.z - before.z, travel = Math.hypot(dx, dz);
  const impactParameter = travel ? Math.abs((before.x - pin.x) * dz - (before.z - pin.z) * dx) / travel : Infinity;
  const rim = cupSweep(before, after, pin, CUP_RADIUS + BALL_RADIUS * 0.5);
  if (rolling && rim && impactParameter > CUP_CLEARANCE * 0.82 && rim.enter > 0 && speed > 0.3) {
    const x = before.x + (after.x - before.x) * rim.enter - pin.x, z = before.z + (after.z - before.z) * rim.enter - pin.z, d = Math.hypot(x, z) || 1;
    return { type: "rim", nx: x / d, nz: z / d };
  }
  return null;
}

// games/ripagolf/Aerodynamics.js?v=20261026-touch-9
function airAcceleration(v, wind, spin, sideSpin = 0) {
  const x = v.x - wind.x, y = v.y, z = v.z - wind.z, speed = Math.hypot(x, y, z), horizontal = Math.hypot(x, z);
  if (speed < 1e-3) return { x: 0, y: -9.81, z: 0 };
  const ratio = Math.abs(spin) * Math.PI / 30 * BALL_RADIUS / speed;
  const lift = 0.0185 * Math.min(0.24, 0.65 * ratio) * speed * speed * Math.sign(spin);
  const drag = 31e-4 * speed, curve = 0.0185 * 0.075 * sideSpin * speed;
  return {
    x: -drag * x - (horizontal ? lift * y * x / (speed * horizontal) : 0) + curve * z,
    y: -9.81 - drag * y + lift * horizontal / speed,
    z: -drag * z - (horizontal ? lift * y * z / (speed * horizontal) : 0) - curve * x
  };
}

// games/ripagolf/BallPhysics.js
var STEP = 1 / 120;
var contactHeight = (course, x, z) => {
  const s = course.slope(x, z);
  return course.height(x, z) + BALL_RADIUS * Math.hypot(1, s.x, s.z);
};
var BallPhysics = class {
  constructor(course) {
    this.course = course;
    this.reset(course.tee);
  }
  reset(p) {
    this.p = { x: p.x, y: contactHeight(this.course, p.x, p.z), z: p.z };
    this.previous = { ...this.p };
    this.v = { x: 0, y: 0, z: 0 };
    this.status = "rest";
    this.spin = 0;
    this.sideSpin = 0;
    this.age = 0;
    this.restTime = 0;
    this.origin = { ...this.p };
    this.accumulator = 0;
    this.windClock = null;
    this.cupTime = 0;
    this.shot = null;
  }
  launch({ club = 4, power = 0.8, aim = 0, error = 0, spin = 0, shape = 0, loft = 0 }) {
    if (this.status !== "rest") return false;
    const c = CLUBS[club];
    if (!c) return false;
    this.origin = { ...this.p };
    const lie = this.course.surface(this.p.x, this.p.z), surface = surfacePhysics(lie);
    const resistance = lie === "sand" && club === 7 ? 0.9 : surface.launch;
    const speed = c.speed * Math.pow(clamp2(power, 2e-3, 1), club === 8 ? 0.7 : 0.5) * resistance;
    const theta = (club === 8 ? 0 : clamp2(c.loft + loft, 5, 70)) * Math.PI / 180, yaw = aim + clamp2(error, -1, 1) * c.accuracy * Math.PI / 180;
    this.v = {
      x: Math.sin(yaw) * speed * Math.cos(theta),
      y: club === 8 ? 0 : speed * Math.sin(theta),
      z: Math.cos(yaw) * speed * Math.cos(theta)
    };
    this.spin = club === 8 ? 0 : c.spin * (1 + clamp2(spin, -1, 1) * (spin < 0 ? 1.25 : 0.55));
    this.sideSpin = clamp2(shape + error * 0.18, -1, 1);
    this.status = club === 8 ? "rolling" : "flight";
    this.age = 0;
    this.restTime = 0;
    this.accumulator = 0;
    this.windClock = null;
    this.cupTime = 0;
    this.shot = {
      club,
      power: clamp2(power, 2e-3, 1),
      carry: club === 8 ? 0 : null,
      total: 0,
      lie,
      launchSpeed: speed
    };
    return true;
  }
  snapshot() {
    return {
      version: 2,
      p: { ...this.p },
      v: { ...this.v },
      status: this.status,
      spin: this.spin,
      sideSpin: this.sideSpin,
      age: this.age,
      origin: { ...this.origin },
      restTime: this.restTime,
      accumulator: this.accumulator,
      windClock: this.windClock,
      cupTime: this.cupTime,
      shot: this.shot ? { ...this.shot } : null
    };
  }
  restore(s) {
    if (!s?.p || !s?.v || ![s.p.x, s.p.y, s.p.z, s.v.x, s.v.y, s.v.z].every(Number.isFinite)) {
      return;
    }
    this.p = { ...s.p };
    this.previous = { ...this.p };
    this.v = { ...s.v };
    this.status = ["rest", "flight", "rolling", "cupping", "holed"].includes(s.status) ? s.status : "rest";
    this.spin = Number.isFinite(s.spin) ? s.spin : 0;
    this.sideSpin = Number.isFinite(s.sideSpin) ? s.sideSpin : 0;
    this.age = s.age || 0;
    this.origin = { ...s.origin || s.p };
    this.restTime = s.restTime || 0;
    this.accumulator = clamp2(s.accumulator || 0, 0, STEP);
    this.windClock = Number.isFinite(s.windClock) ? s.windClock : null;
    this.cupTime = s.cupTime || 0;
    this.shot = s.shot ? { ...s.shot } : null;
    if (s.version !== 2) {
      this.p.y = contactHeight(this.course, this.p.x, this.p.z);
      if (this.status !== "holed") this.status = "rest";
      this.v = { x: 0, y: 0, z: 0 };
    }
  }
  renderedPosition() {
    const a = clamp2(this.accumulator / STEP, 0, 1);
    return this.status === "rest" || this.status === "holed" ? this.p : {
      x: this.previous.x + (this.p.x - this.previous.x) * a,
      y: this.previous.y + (this.p.y - this.previous.y) * a,
      z: this.previous.z + (this.p.z - this.previous.z) * a
    };
  }
  summary() {
    return this.shot ? {
      ...this.shot,
      total: Math.hypot(this.p.x - this.origin.x, this.p.z - this.origin.z),
      lie: this.status === "holed" ? "cup" : this.course.surface(this.p.x, this.p.z),
      remaining: this.course.distance?.(this.p.x, this.p.z) ?? Math.hypot(this.p.x - this.course.pin.x, this.p.z - this.course.pin.z)
    } : null;
  }
  update(dt2, windTime = 0) {
    if (this.status === "rest" || this.status === "holed") return null;
    if (this.windClock === null) this.windClock = windTime - dt2;
    this.accumulator += Math.min(Math.max(0, dt2), 0.1);
    let event = null;
    while (this.accumulator + 1e-12 >= STEP) {
      this.accumulator = Math.max(0, this.accumulator - STEP);
      this.previous = { ...this.p };
      this.windClock += STEP;
      event = this.step(STEP, this.windClock);
      if (event) break;
    }
    return event;
  }
  dropIntoCup(dt2) {
    const p = this.p, v = this.v, c = this.course, level = c.height(c.pin.x, c.pin.z), floor = level - CUP_DEPTH + BALL_RADIUS;
    this.cupTime += dt2;
    v.y -= 9.81 * dt2;
    p.x += v.x * dt2;
    p.z += v.z * dt2;
    p.y += v.y * dt2;
    const x = p.x - c.pin.x, z = p.z - c.pin.z, d = Math.hypot(x, z);
    if (d > CUP_CLEARANCE) {
      const nx = x / d, nz = z / d, dot = v.x * nx + v.z * nz;
      p.x = c.pin.x + nx * CUP_CLEARANCE;
      p.z = c.pin.z + nz * CUP_CLEARANCE;
      if (dot > 0) {
        v.x -= 1.15 * dot * nx;
        v.z -= 1.15 * dot * nz;
      }
    }
    if (p.y <= floor) {
      p.y = floor;
      v.x *= 0.5;
      v.z *= 0.5;
      v.y = Math.min(0.55, Math.abs(v.y) * 0.08);
      if (this.cupTime > 0.16 && Math.hypot(v.x, v.y, v.z) < 0.16) {
        this.status = "holed";
        v.x = v.y = v.z = 0;
        return { type: "holed" };
      }
    }
    return null;
  }
  step(dt2, time) {
    if (this.status === "cupping") return this.dropIntoCup(dt2);
    const p = this.p, v = this.v, c = this.course, before = { ...p };
    this.age += dt2;
    const rolling = this.status === "rolling";
    if (!rolling) {
      const a = airAcceleration(v, c.windAt(time), this.spin, this.sideSpin);
      v.x += a.x * dt2;
      v.y += a.y * dt2;
      v.z += a.z * dt2;
      this.spin *= Math.exp(-0.025 * dt2);
    } else {
      const s = c.slope(p.x, p.z), mat = surfacePhysics(c.surface(p.x, p.z)), den = 1 + s.x * s.x + s.z * s.z;
      const gx = -9.81 * s.x / den, gz = -9.81 * s.z / den, slopeForce = Math.hypot(gx, gz), speed = Math.hypot(v.x, v.z);
      if (speed < 0.018 && slopeForce < mat.grip) {
        v.x = v.z = 0;
        this.restTime += dt2;
      } else {
        this.restTime = 0;
        v.x += gx * dt2;
        v.z += gz * dt2;
        const moving = Math.hypot(v.x, v.z), deceleration = mat.rolling + moving * 0.012 + ((mat.speedDrag || 0) + (this.shot?.club < 8 ? mat.landingDrag || 0 : 0)) * moving * moving, f = Math.max(0, 1 - deceleration * dt2 / (moving || 1));
        v.x *= f;
        v.z *= f;
      }
      v.y = 0;
      if (this.restTime > 0.15) {
        this.status = "rest";
        return { type: "rest" };
      }
    }
    p.x += v.x * dt2;
    p.z += v.z * dt2;
    p.y += v.y * dt2;
    if (rolling) p.y = contactHeight(c, p.x, p.z);
    const water = c.waterAt?.(p.x, p.z);
    if (water && p.y - BALL_RADIUS <= water.level || c.surface(p.x, p.z) === "water" && p.y - BALL_RADIUS <= c.height(p.x, p.z) + 5e-3) {
      const summary = this.summary(), drop = c.relief(p.x, p.z);
      this.reset(drop);
      return {
        type: "penalty",
        reason: "Water \xB7 one penalty stroke and fairway relief",
        penalty: 1,
        summary
      };
    }
    if (!c.inBounds(p.x, p.z)) {
      const summary = this.summary();
      this.reset(this.origin);
      return {
        type: "penalty",
        reason: "Out of bounds \xB7 stroke and distance",
        penalty: 1,
        summary
      };
    }
    const cup = cupContact(before, p, v, c, rolling);
    if (cup?.type === "entry") {
      if (this.shot?.carry === null) {
        this.shot.carry = Math.hypot(cup.x - this.origin.x, cup.z - this.origin.z);
      }
      p.x = cup.x;
      p.z = cup.z;
      p.y = Math.min(p.y, cup.level + BALL_RADIUS);
      v.x *= 0.35;
      v.z *= 0.35;
      v.y = Math.min(v.y, -0.08);
      this.status = "cupping";
      this.cupTime = 0;
      return { type: "cup-entry" };
    }
    if (cup?.type === "rim") {
      const dot = v.x * cup.nx + v.z * cup.nz;
      if (dot < 0) {
        v.x -= 1.2 * dot * cup.nx;
        v.z -= 1.2 * dot * cup.nz;
        this.onRim?.();
      }
    }
    const ground = contactHeight(c, p.x, p.z);
    if (!rolling && p.y <= ground) {
      let lo = 0, hi = 1;
      for (let i = 0; i < 12; i++) {
        const t = (lo + hi) / 2, x2 = before.x + (p.x - before.x) * t, z2 = before.z + (p.z - before.z) * t, y = before.y + (p.y - before.y) * t;
        if (y > contactHeight(c, x2, z2)) lo = t;
        else hi = t;
      }
      const x = before.x + (p.x - before.x) * hi, z = before.z + (p.z - before.z) * hi;
      p.x = x;
      p.z = z;
      p.y = contactHeight(c, x, z);
      const lie = c.surface(x, z), mat = surfacePhysics(lie), s = c.slope(x, z), len = Math.hypot(s.x, 1, s.z), n = { x: -s.x / len, y: 1 / len, z: -s.z / len };
      const normal = v.x * n.x + v.y * n.y + v.z * n.z, impact = Math.max(0, -normal);
      if (this.shot?.carry === null) {
        this.shot.carry = Math.hypot(p.x - this.origin.x, p.z - this.origin.z);
      }
      if (normal < 0) {
        const tx = v.x - normal * n.x, ty = v.y - normal * n.y, tz = v.z - normal * n.z;
        const spinBrake = clamp2(this.spin / 1e4, 0, 0.6), retain = Math.max(0.05, 1 - mat.contactFriction - spinBrake * impact / 24);
        v.x = tx * retain - normal * mat.restitution * n.x;
        v.y = ty * retain - normal * mat.restitution * n.y;
        v.z = tz * retain - normal * mat.restitution * n.z;
        this.spin *= 0.38;
        if (impact > 1) this.onBounce?.(impact, lie);
      }
      if (impact * mat.restitution < 0.5) {
        this.status = "rolling";
        v.y = 0;
      }
    }
    for (const tree of c.trees) {
      const x = p.x - tree.x, z = p.z - tree.z, d = Math.hypot(x, z), radius = (0.4 - 0.15 * clamp2((p.y - c.height(tree.x, tree.z)) / (3.5 * tree.scale), 0, 1)) * tree.scale + BALL_RADIUS;
      if (d < radius && p.y < c.height(tree.x, tree.z) + 3.5 * tree.scale) {
        const nx = x / (d || 1), nz = z / (d || 1), dot = v.x * nx + v.z * nz;
        if (dot < 0) {
          v.x -= 1.45 * dot * nx;
          v.z -= 1.45 * dot * nz;
          p.x = tree.x + nx * radius;
          p.z = tree.z + nz * radius;
        }
      }
    }
    return null;
  }
};

// games/ripagolf/rules.js
var PREDICTIONS = [
  { id: "bogey", name: "Bogey or better", mult: 0.5, delta: 1, exact: false },
  { id: "par", name: "Par or better", mult: 1, delta: 0, exact: false },
  { id: "exact-par", name: "Exact par", mult: 1.5, delta: 0, exact: true },
  { id: "birdie", name: "Birdie or better", mult: 2, delta: -1, exact: false },
  { id: "exact-birdie", name: "Exact birdie", mult: 3, delta: -1, exact: true },
  { id: "eagle", name: "Eagle or better", mult: 5, delta: -2, exact: false },
  { id: "exact-eagle", name: "Exact eagle", mult: 8, delta: -2, exact: true },
  { id: "ace", name: "Hole-in-one", mult: 20, strokes: 1, exact: true }
];
function predictions(par) {
  return PREDICTIONS.filter(
    (p) => par === 3 ? !["eagle", "exact-eagle"].includes(p.id) : p.id !== "ace"
  );
}
function predictionWon(id, par, strokes) {
  const p = predictions(par).find((p2) => p2.id === id);
  if (!p || !Number.isInteger(strokes) || strokes < 1) return false;
  const target = p.strokes ?? par + p.delta;
  return p.exact ? strokes === target : strokes <= target;
}
function scoreName(par, strokes) {
  if (strokes === 1) return "Hole-in-one";
  const relative = strokes - par;
  return {
    "-3": "Albatross",
    "-2": "Eagle",
    "-1": "Birdie",
    0: "Par",
    1: "Bogey",
    2: "Double bogey",
    3: "Triple bogey"
  }[relative] ?? (relative < 0 ? `${-relative} under par` : `${relative} over par`);
}
function reward(id, streak) {
  const p = PREDICTIONS.find((p2) => p2.id === id);
  return p ? Math.round(1e3 * p.mult * (1 + Math.min(50, Math.max(0, streak - 1)) * 0.04)) : 0;
}

// games/shared/services/golf-point-trial.js
var GOLF_POINT_TRIAL = "golf-prediction-trial-v1";
function golfHoleQuality({ won, par, strokes, prediction, streak }) {
  const relativeScore = bounded((par + 1 - strokes) / 3);
  if (!won) return 0.3 * relativeScore;
  const multiplier3 = PREDICTIONS.find((choice) => choice.id === prediction)?.mult ?? 0;
  const predictionDifficulty = bounded(Math.log2(1 + multiplier3) / Math.log2(21));
  const streakProgress = bounded((streak - 1) / 5);
  return 0.4 + 0.3 * relativeScore + 0.15 * predictionDifficulty + 0.15 * streakProgress;
}
function updateGolfPointTrial(state, { revision, operation, holed, par, enabled, now }) {
  if (!enabled || !Number.isSafeInteger(now) || now < 0) {
    delete state.pointTrial;
    return;
  }
  if (state.pointTrial?.version !== GOLF_POINT_TRIAL) {
    if (revision !== 0 || operation !== "prediction") return;
    const estimate2 = new PointEstimate();
    state.pointTrial = {
      version: GOLF_POINT_TRIAL,
      estimate: estimate2.snapshot(),
      result: estimate2.result(),
      completedHoles: 0,
      correctGuesses: 0,
      streak: 0,
      bestStreak: 0
    };
  }
  const trial = state.pointTrial;
  if (operation === "prediction") {
    trial.hole = { startedAt: now, lastDecisionAt: now, priorFlightMs: 0, decisionUs: 0 };
    return;
  }
  if (operation !== "shot" || !trial.hole) return;
  const hole = trial.hole;
  const observed = Math.max(now, hole.lastDecisionAt);
  const elapsedUs = (observed - hole.lastDecisionAt) * 1e3;
  const decisionUs = Math.max(0, elapsedUs - Math.round(hole.priorFlightMs * 1e3));
  hole.decisionUs += Math.min(pointPolicy.golfShotLimit * 1e6, decisionUs);
  hole.lastDecisionAt = observed;
  hole.priorFlightMs = state.lastShot.steps * 1e3 / 120;
  if (!holed) return;
  const won = state.result.won;
  const quality = golfHoleQuality({ won, par, strokes: state.strokes, prediction: state.prediction, streak: state.streak });
  const estimate = new PointEstimate(trial.estimate);
  const before = estimate.result().estimatedPoints;
  estimate.add(hole.decisionUs, quality);
  trial.estimate = estimate.snapshot();
  trial.result = estimate.result();
  trial.completedHoles++;
  trial.correctGuesses += Number(won);
  trial.streak = state.streak;
  trial.bestStreak = Math.max(trial.bestStreak, state.streak);
  trial.lastHole = {
    index: state.holeIndex,
    prediction: state.prediction,
    won,
    streak: state.streak,
    estimatedPoints: trial.result.estimatedPoints - before,
    eligibleSeconds: hole.decisionUs / 1e6,
    observedSeconds: (observed - hole.startedAt) / 1e3
  };
  delete trial.hole;
}

// games/shared/services/golf-validator.js
var GOLF_VERSION = "golf-v1";
function golfCourse(seed, index) {
  return new Course(Number(seed) + Math.imul(index, 2654435769) >>> 0, index);
}
function validateGolf(session, request, context = {}) {
  const state = structuredClone(session.state), metrics = {};
  if (!Number.isInteger(state.holeIndex) || state.holeIndex < 1 || state.holeIndex > 1e4) {
    throw new Error("Invalid course state");
  }
  const course = golfCourse(session.seed, state.holeIndex);
  if (request.operation === "prediction") {
    if (state.prediction || state.result) throw new Error("Prediction is already locked");
    if (!predictions(course.par).some((p) => p.id === request.prediction)) {
      throw new Error("Invalid prediction");
    }
    state.prediction = request.prediction;
  } else if (request.operation === "next") {
    if (!state.result?.won) throw new Error("Win the current hole before continuing");
    state.holeIndex++;
    state.strokes = 0;
    state.prediction = null;
    state.ball = null;
    state.windTime = 0;
    state.result = null;
  } else if (request.operation === "shot") {
    if (!state.prediction || state.result) throw new Error("Lock a prediction before shooting");
    if (state.strokes >= 30) throw new Error("Stroke limit reached. Start a new run.");
    const spec = request.spec;
    if (!spec || !Number.isInteger(spec.club) || spec.club < 0 || spec.club > 8) {
      throw new Error("Invalid club");
    }
    for (const [key, lo, hi] of [
      ["power", 5e-3, 1],
      ["aim", -Math.PI, Math.PI],
      ["error", -1, 1],
      ["spin", -1, 1],
      ["shape", -1, 1],
      ["loft", -10, 10]
    ]) {
      if (!Number.isFinite(spec[key]) || spec[key] < lo || spec[key] > hi) {
        throw new Error("Invalid " + key);
      }
    }
    const wait = request.wait ?? 0;
    if (!Number.isFinite(wait) || wait < 0 || wait > 120) throw new Error("Invalid shot timing");
    const ball = new BallPhysics(course);
    if (state.ball) ball.restore(state.ball);
    const windStart = (state.windTime || 0) + wait;
    if (!ball.launch(spec)) throw new Error("Ball is not ready");
    state.strokes++;
    let event, time = windStart, steps = 0;
    for (; steps < 120 * 60; steps++) {
      time += 1 / 120;
      event = ball.update(1 / 120, time);
      if (event?.type === "penalty" || ball.status === "rest" || ball.status === "holed") break;
    }
    if (steps === 120 * 60) throw new Error("Shot did not settle within the simulation limit");
    state.windTime = time;
    state.ball = ball.snapshot();
    state.lastShot = { spec, windStart, steps: steps + 1, event: event?.type ?? null };
    if (event?.type === "penalty") state.strokes += event.penalty;
    metrics.strokes = 1 + (event?.type === "penalty" ? event.penalty : 0);
    if (ball.status === "holed") {
      const won = predictionWon(state.prediction, course.par, state.strokes);
      state.streak = won ? state.streak + 1 : 0;
      const points = won ? reward(state.prediction, state.streak) : 0;
      state.score += points;
      state.result = {
        won,
        points,
        streak: state.streak,
        score: state.score,
        name: scoreName(course.par, state.strokes)
      };
      Object.assign(metrics, {
        holes: 1,
        game_points: points,
        relative_over: Math.max(0, state.strokes - course.par),
        relative_under: Math.max(0, course.par - state.strokes),
        birdies: Number(state.strokes - course.par === -1),
        eagles: Number(state.strokes - course.par === -2),
        aces: Number(state.strokes === 1),
        won: Number(won),
        lost: Number(!won),
        streak: state.streak,
        score: state.score
      });
    }
  } else throw new Error("Unknown golf operation");
  updateGolfPointTrial(state, {
    revision: session.revision,
    operation: request.operation,
    holed: metrics.holes === 1,
    par: course.par,
    enabled: context.pointTrialEnabled === true,
    now: context.now
  });
  return { state, metrics, finished: !!state.result && !state.result.won };
}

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
function mulberry322(a) {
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
var smoothstep2 = (a, b, x) => {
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
      const straight = smoothstep2(0.05, 0.65, r(s / 1700 + ph[0]));
      return straight * (16e-4 * r(s / 520 + ph[1]) + 12e-4 * r(s / 230 + ph[2]));
    },
    elevation(s) {
      const ph = cutupPhases, r = Math.sin;
      return 3 * r(s / 700 + ph[3]) + 1.5 * r(s / 290 + ph[0]);
    }
  })
});
function cruiseControls(state, vehicle, dt2, input, settings) {
  vehicle.assist = settings.assist ? 1 : 0;
  vehicle.autoSpeed = settings.autoSpeed;
  if (vehicle.autoSpeed) {
    state.speedAdj = Math.max(-16, Math.min(16, state.speedAdj + input.throttle * 9 * dt2));
    vehicle.targetSpeed = Math.max(6, Math.min(42, settings.speed + state.speedAdj));
  }
}
function cutupControls(state, vehicle, input) {
  vehicle.assist = 0;
  vehicle.autoSpeed = true;
  const base2 = 34 + Math.min(1, state.t / 150) * 22;
  vehicle.targetSpeed = Math.max(27, Math.min(
    72,
    base2 + (input.throttle > 0 ? 13 : input.throttle < 0 ? -9 : 0)
  ));
}
var multiplier2 = (combo) => Math.min(6, 1 + combo * 0.5);
var trafficDensity = (setting, time) => TRAFFIC_DENSITY[setting] * (0.85 + 0.4 * Math.min(1, time / 150));
function advanceCutupScore(state, dt2, speed) {
  state.t += dt2;
  if (state.comboT > 0) {
    state.comboT -= dt2;
    if (state.comboT <= 0) state.combo = 0;
  }
  state.score += dt2 * (6 + speed * 0.5) * (1 + Math.min(state.t, 300) / 600) * multiplier2(state.combo);
}
function awardPass(state, gap) {
  const near = gap < 0.75;
  if (!near && !(gap < 1.3)) return null;
  state.combo++;
  state.passes++;
  state.maxCombo = Math.max(state.maxCombo, state.combo);
  state.comboT = COMBO_WINDOW;
  const points = Math.round((near ? 200 : 80) * multiplier2(state.combo));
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
var clamp3 = (v, a, b) => Math.max(a, Math.min(b, v));
var damp = (k, dt2) => 1 - Math.exp(-k * dt2);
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
  update(dt2, input) {
    const c = this.cfg, road = this.road;
    const prevSpeed = this.speed;
    if (this.crashed) {
      this.speed *= Math.exp(-2.6 * dt2);
      this.d += this.crashLat * dt2;
      this.crashLat *= Math.exp(-1.5 * dt2);
      this.yaw += this.crashSpin * dt2;
      this.crashSpin *= Math.exp(-1.2 * dt2);
      this.roll += this.crashRollV * dt2;
      this.crashRollV *= Math.exp(-1.5 * dt2);
      this.s += this.speed * dt2;
      this._place();
      return;
    }
    this.steer += (clamp3(input.steer, -1, 1) - this.steer) * damp(c.steerResponse, dt2);
    const v = this.speed;
    const maxYaw = c.maxYaw / (1 + Math.pow(v / c.speedRef, 2) * c.speedFalloff);
    const lowSpeed = clamp3(v / 6, 0, 1);
    let latTarget = this.steer * v * Math.tan(maxYaw) * lowSpeed;
    const k = this.road.at(this.s, this.sample).k;
    const assist = this.assist;
    latTarget += k * v * c.drift * (1 - 0.85 * assist);
    if (assist > 0) {
      const n = c.lanes, cen = (Math.round(this.d / c.laneWidth + (n - 1) / 2) - (n - 1) / 2) * c.laneWidth;
      const free = 1 - Math.min(1, Math.abs(this.steer) * 3);
      latTarget += -(this.d - clamp3(cen, -c.laneWidth * (n - 1) / 2, c.laneWidth * (n - 1) / 2)) * 0.8 * assist * free;
    }
    this.lat += (latTarget - this.lat) * damp(c.lateralResponse, dt2);
    this.d += this.lat * dt2;
    const limit = c.limit, half = c.roadHalf;
    this.scraping = false;
    if (Math.abs(this.d) > limit) {
      this.d = clamp3(this.d, -limit, limit);
      if (c.wallScrape) {
        this.scraping = true;
        this.speed *= Math.exp(-0.9 * dt2);
      }
      this.lat *= 0.2;
    }
    this.offRoad = Math.abs(this.d) > half + 0.2;
    const max = c.maxSpeed;
    if (this.autoSpeed) {
      const err = this.targetSpeed - this.speed;
      this.speed += clamp3(err * 0.9, -c.brake, c.accel) * dt2;
    } else {
      const t = input.throttle;
      if (t > 0) this.speed += c.accel * t * (1 - this.speed / max) * dt2;
      else if (t < 0) this.speed += c.brake * t * dt2;
      else this.speed -= (0.6 + this.speed * 0.02) * dt2;
      this.speed -= this.slope * 9.8 * 0.25 * dt2;
    }
    if (this.offRoad && c.grassDrag) this.speed -= this.speed * c.grassDrag * dt2;
    this.speed = clamp3(this.speed, 0, max);
    this.accelNow += ((this.speed - prevSpeed) / Math.max(dt2, 1e-4) - this.accelNow) * damp(6, dt2);
    this.s += this.speed * dt2;
    const rollTarget = -this.steer * c.roll * clamp3(v / c.speedRef, 0, 1.2) - this.lat * 4e-3;
    this.rollV += (70 * (rollTarget - this.roll) - 9 * this.rollV) * dt2;
    this.roll += this.rollV * dt2;
    const pitchTarget = -this.accelNow * 6e-3;
    this.pitchV += (60 * (pitchTarget - this.pitch) - 8 * this.pitchV) * dt2;
    this.pitch += this.pitchV * dt2;
    const smp = road.at(this.s, this.sample);
    const dSlope = (smp.slope - this.prevSlope) / Math.max(dt2, 1e-4);
    this.prevSlope = smp.slope;
    const heaveTarget = clamp3(-dSlope * this.speed * 0.02, -0.12, 0.12);
    this.heave += (heaveTarget - this.heave) * damp(7, dt2);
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
    this.rng = mulberry322(this.seed + 6197);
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
    this.rng = mulberry322(state.rng);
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
    this.rng = mulberry322(this.seed);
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
  update(dt2, playerS, playerSpeed, density, viewDist) {
    this.spawnDist += playerSpeed * dt2;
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
      c.speed += Math.max(-5 * dt2, Math.min(3 * dt2, target - c.speed));
      c.s += c.speed * dt2;
    }
    this.wallT += dt2;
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
    this.rng = mulberry322(state.rng);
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
  step(dt2, input, settings = null) {
    if (this.ended) throw new Error("Driving run already ended");
    if (!Number.isFinite(dt2) || dt2 < 0 || dt2 > 0.05 || !input || !Number.isFinite(input.steer) || Math.abs(input.steer) > 1 || !Number.isFinite(input.throttle) || Math.abs(input.throttle) > 1) {
      throw new Error("Invalid driving frame");
    }
    if (settings) {
      const next = drivingSettings(this.game, settings, this.settings);
      if (next.density !== this.settings.density) this.mixedDifficulty = true;
      this.settings = next;
    }
    this.events = [];
    if (this.game === "cruise") cruiseControls(this, this.vehicle, dt2, input, this.settings);
    else cutupControls(this, this.vehicle, input);
    this.vehicle.update(dt2, input);
    if (this.game === "cruise") {
      this.runTime += dt2;
      this.pickups.advance(this.vehicle, true, this.settings.view);
    } else {
      this.traffic.update(
        dt2,
        this.vehicle.s,
        this.vehicle.speed,
        trafficDensity(this.settings.density, this.t),
        this.settings.view
      );
      advanceCutupScore(this, dt2, this.vehicle.speed);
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
      max_multiplier: multiplier2(this.maxCombo)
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

// games/shared/services/driving-point-trial.js
var DRIVING_POINT_TRIAL = "driving-activity-trial-v1";
function drivingMotion(simulation) {
  const { s, d, speed } = simulation.vehicle;
  return { distance: s, lateral: d, speed, multiplier: multiplier2(simulation.combo) };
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
    const end2 = this.estimate.eligibleUs + window.timeUs;
    const last = this.history.at(-1);
    if (last && Math.ceil(last.end / timeUnit) === Math.ceil(end2 / timeUnit)) {
      last.end = end2;
      last.pickups += window.pickups;
      last.passes += window.passes;
      last.multiplier = Math.max(last.multiplier, window.multiplier);
    } else {
      this.history.push({ end: end2, pickups: window.pickups, passes: window.passes, multiplier: window.multiplier });
    }
    while (this.history[0].end <= end2 - pointPolicy.qualityWindow * timeUnit) this.history.shift();
    const quality = this.game === "cruise" ? bounded(this.history.reduce((sum, item) => sum + item.pickups, 0) / 12) : 0.8 * bounded(this.history.reduce((sum, item) => sum + item.passes, 0) / 12) + 0.2 * bounded((Math.max(...this.history.map((item) => item.multiplier)) - 1) / 5);
    this.estimate.add(window.timeUs, quality);
  }
  pause() {
    this.flush();
    this.lastActivityUs = null;
    this.lastThrottle = null;
  }
};
function initialDrivingPointTrial() {
  const estimate = new PointEstimate();
  return { version: DRIVING_POINT_TRIAL, estimate: estimate.snapshot(), result: estimate.result() };
}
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
  const [dt2, steer, throttle, settings] = frame;
  const input = { steer, throttle };
  if (!activity) return simulation.step(dt2, input, settings);
  const clock = simulation.game === "cruise" ? "runTime" : "t";
  const before = drivingMotion(simulation), elapsedUs = Math.round(simulation[clock] * timeUnit);
  const events = simulation.step(dt2, input, settings);
  activity.observe(Math.round(simulation[clock] * timeUnit) - elapsedUs, input, before, drivingMotion(simulation), events);
  return events;
}

// games/shared/services/driving-validator.js?v=driving-checkpoints-1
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
  const totals2 = simulation.metrics();
  const metrics = {
    distance: Math.max(0, totals2.distance - before.distance),
    seconds: Math.max(0, totals2.seconds - before.seconds)
  };
  for (const key of session.game_id === "cruise" ? ["parts", "pistons", "rotors"] : ["passes", "close_passes", "near_misses"]) {
    metrics[key] = totals2[key] - before[key];
  }
  if (session.game_id === "cruise") metrics.game_points = totals2.score - before.score;
  if (simulation.ended) Object.assign(metrics, {
    runs: 1,
    score: totals2.score,
    longest_distance: totals2.distance,
    ...session.game_id === "cutup" ? {
      combo: totals2.combo,
      max_multiplier: totals2.max_multiplier,
      longest_seconds: totals2.seconds,
      most_passes: totals2.passes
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
    totals: totals2,
    events,
    finished: simulation.ended,
    finishReason: simulation.finishReason,
    acceptedSeconds: duration,
    verification: "deterministic-input-replay",
    rewardsEnabled: false,
    rankingsEnabled: false
  };
}

// games/shared/services/game-validators.js
var GAME_VALIDATORS = Object.freeze({
  frostline: Object.freeze({
    version: FROSTLINE_VERSION,
    enabled: false,
    databaseGated: true,
    verification: "deterministic-input-replay",
    validate: validateFrostline
  }),
  ripagolf: Object.freeze({
    version: GOLF_VERSION,
    enabled: true,
    verification: "server-simulated-decisions",
    validate: validateGolf
  }),
  cruise: Object.freeze({
    version: DRIVING_VERSION,
    enabled: false,
    databaseGated: true,
    verification: "deterministic-input-replay",
    validate: validateDriving
  }),
  cutup: Object.freeze({
    version: DRIVING_VERSION,
    enabled: false,
    databaseGated: true,
    verification: "deterministic-input-replay",
    validate: validateDriving
  })
});
function validateGameplay(session, request, context = {}) {
  const entry = Object.hasOwn(GAME_VALIDATORS, session?.game_id) ? GAME_VALIDATORS[session.game_id] : null;
  if (!entry || entry.version !== session.validator_version || !entry.enabled && context.prototype !== true && !(entry.databaseGated && context.verificationEnabled === true)) throw new Error("Game validator is not enabled");
  return entry.validate(session, request, context);
}
export {
  DRIVING_VERSION,
  DrivingSimulation,
  FROSTLINE_VERSION,
  GAME_VALIDATORS,
  GOLF_VERSION,
  drivingSettings,
  initialDrivingPointTrial,
  initialFrostline,
  validateGameplay
};
