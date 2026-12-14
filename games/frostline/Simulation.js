import { clamp, gates, ramp, snow, weight, width } from './Course.js';
export const FROSTLINE_VERSION = 'frostline-v1';
export const hz = 60;
const dt = 1 / hz;
const emptyAir = () => ({
  air: 0,
  grab: 0,
  holding: false,
  lastGrab: -100,
  spin: 0,
  flip: 0,
  spinGoal: 0,
  flipGoal: 0,
  spinRate: 0,
  flipRate: 0,
});
export function newRun(mode) {
  if (!['time', 'trick'].includes(mode)) throw Error('Unknown event');
  return {
    version: FROSTLINE_VERSION,
    game: 'frostline',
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
    lastTrick: -1000,
    recent: [],
    grade: '',
    notice: '',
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
      combinations: 0,
    },
  };
}
export function clearActions(s) {
  s.down = false;
  s.charge = 0;
  s.holding = false;
}
const approach = (a, b, step) => a + clamp(b - a, -step, step);
export const multiplier = (s) => 1 + Math.min(8, s.chain) * .25;
export function trick(s) {
  const spins = Math.round(Math.abs(s.spin) / 180), flips = Math.round(Math.abs(s.flip) / 360);
  const grab = s.grab >= 9, sw = s.stance < 0;
  const key = [spins * Math.sign(s.spin), flips * Math.sign(s.flip), Number(grab)].join('/');
  const repeats = s.recent.filter((k) => k === key).length;
  const name = [
    sw ? 'Switch' : '',
    spins ? (s.spin * s.stance > 0 ? 'Frontside ' : 'Backside ') + spins * 180 : '',
    flips ? (flips > 1 ? 'Double ' : '') + (s.flip > 0 ? 'Frontflip' : 'Backflip') : '',
    grab ? 'Grab' : '',
  ].filter(Boolean).join(' ');
  const moves = Number(!!spins) + Number(!!flips) + Number(grab);
  const base = spins * (95 + 20 * spins) + flips * (270 + 60 * flips) +
    (grab ? 65 + 3 * s.grab : 0);
  const points = Math.round(
    base * (1 + s.air / 360) * (1 + .32 * (moves - 1)) * (sw ? 1.25 : 1) * multiplier(s) *
      .55 ** repeats,
  );
  return { spins, flips, grab, key, repeats, name: moves ? name : 'Air', moves, points };
}
function announce(s, grade, notice, bank = 0) {
  Object.assign(s, { grade, notice, bank, noticeAt: s.tick });
}
function crash(s, why) {
  Object.assign(s, emptyAir(), {
    crash: 70,
    pivot: 0,
    v: s.v * .32,
    vx: 0,
    edge: 0,
    charge: 0,
    chain: 0,
    tuck: 0,
    activeUntil: 0,
  });
  s.stats.crashes++;
  announce(s, 'CRASH', why);
}
function land(s, slope, cross) {
  const error = Math.abs(s.spin - Math.round(s.spin / 180) * 180) +
    Math.abs(s.flip - Math.round(s.flip / 360) * 360) * .85;
  const risk = error + (s.air - s.lastGrab < 8 ? 48 : 0) + Math.max(0, Math.abs(cross) - .35) * 38 +
    Math.max(0, s.v * slope + s.vx * cross - s.vy - 31) * 2;
  if (risk > 69) {
    crash(s, 'Unfinished landing');
    return;
  }
  const grade = risk > 33 ? 'SKETCHY' : risk > 7 || s.air - s.lastGrab < 16 ? 'CLEAN' : 'PERFECT';
  const t = trick(s), a = s.stats;
  a.jumps++;
  a.longest_ft = Math.max(a.longest_ft, Math.round((s.d - s.launch) * 3.28084));
  let bank = 0;
  if (t.moves) {
    bank = Math.round(t.points * (grade === 'PERFECT' ? 1.25 : grade === 'CLEAN' ? 1 : .45));
    s.score += bank;
    a.tricks++;
    if (t.grab) a.grabs++;
    if (s.stance < 0) a.switch_tricks++;
    if (s.flip < 0) a.backflips += t.flips;
    a.rotations = Math.max(a.rotations, t.spins / 2 + t.flips);
    if (s.mode === 'trick') {
      a.best_trick = Math.max(a.best_trick, bank);
      a.combo = Math.max(a.combo, multiplier(s));
      if (t.moves >= 2) a.combinations++;
      if (
        !t.repeats && s.recent.length > 0 && (s.rampJump || t.moves >= 2) && (t.spins || t.flips) &&
        grade !== 'SKETCHY'
      ) {
        s.activeUntil = s.tick + hz * 8;
        s.quality = clamp(.15 * t.spins + .34 * t.flips + .19 * Number(t.grab) + s.chain * .06);
      }
    }
    s.chain = grade === 'SKETCHY' ? 0 : Math.min(8, s.chain + 1);
    s.lastTrick = s.tick;
    s.recent = [t.key, ...s.recent.slice(0, 2)];
    if (grade !== 'SKETCHY') s.v = Math.min(39, s.v + (grade === 'PERFECT' ? 2 : 1));
  }
  if (grade === 'SKETCHY') {
    s.v *= .78;
    s.chain = 0;
  }
  if (t.spins % 2) s.stance *= -1;
  announce(s, grade, t.moves ? t.name : 'Touchdown', bank);
  Object.assign(s, emptyAir(), { impact: 18, vy: 0 });
}
function rotate(s, axis, unit, impulse, max, rate) {
  const goal = axis + 'Goal', speed = axis + 'Rate';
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
// Fixed tick evidence: analog edge, tuck, contextual press (2 cancels), pivot, spin, flip.
export function step(s, [steer, speed, action, pivot, spin, flip]) {
  if (s.ended) throw Error('Run already finished');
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
    const slope = (snow(x, d + .6) - snow(x, d - .6)) / 1.2;
    const cross = (snow(x + .6, d) - snow(x - .6, d)) / 1.2;
    if (!s.air) {
      if (pivot && !s.pivot) {
        s.pivot = 18;
        s.pivotDir = pivot;
        s.stance *= -1;
      }
      if (pressed && (fresh || s.charge)) s.charge = Math.min(42, s.charge + 1);
      s.tuck = approach(s.tuck, speed, .075);
      s.edge += (steer * .01 - s.edge) * .14;
      s.vx += (s.edge * (7 + s.v * .27) - s.vx) * .095 - cross * .14;
      const limit = width(d);
      if (Math.abs(x) > limit - 2) s.vx -= Math.sign(x) * (Math.abs(x) - limit + 2) * .28;
      s.v = clamp(
        s.v +
          dt *
            (4.25 - 12 * clamp(slope, -.55, .35) + 5.4 * s.tuck - .0105 * s.v ** 2 -
              3.3 * s.edge ** 2),
        5,
        39,
      );
      const dir = Math.sign(s.edge);
      if (Math.abs(s.edge) > .2 && dir !== s.turnDir) {
        s.turnDir = dir;
        s.turnOrigin = x;
      }
      if (
        s.turnDir && (x - s.turnOrigin) * s.turnDir > 3.5 && Math.abs(s.edge) > .2 &&
        Math.abs(x) < limit - 3
      ) {
        s.turns++;
        s.turnOrigin = x + 100 * s.turnDir;
        if (s.mode === 'time' && s.turns >= 2 && s.gate) {
          s.activeUntil = s.tick + hz * 8;
          s.quality = clamp(.16 + s.gate * .1 + (s.v - 22) * .03);
        }
      }
      const j = ramp(x, d);
      const toLip = j ? j[0] - d : Infinity;
      const lip = j && toLip <= s.v * dt && weight(x, j) > .12;
      if (jump || lip) {
        const timed = j && toLip < 3;
        const pop = (jump || s.charge) ? (4.7 + 5.7 * s.charge / 42) * (timed ? 1.24 : 1) : 0;
        const pitch = timed
          ? Math.max(0, (j[3] * 1.85 / j[4]) * weight(x, j) - .26)
          : clamp(slope, -.55, .32);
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
      rotate(s, 'spin', 180, spin, 1080, 580);
      rotate(s, 'flip', 360, flip, 720, 690);
    }
    s.d += s.v * dt;
    s.x += s.vx * dt;
    if (Math.abs(s.x) > width(s.d) + 1) {
      s.x = Math.sign(s.x) * (width(s.d) - 2);
      crash(s, 'Outside the ropes');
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
  if (s.mode === 'time') {
    s.clock--;
    a.best_section = s.gate + 1;
  }
  if (s.d >= distance) {
    if (s.mode === 'time') {
      if (Math.abs(s.x - centre) > half) {
        end(s, 'missed');
        return;
      }
      a.checkpoints++;
      if (s.turns - s.gateTurns >= 2 && s.gateCrashes === a.crashes) {
        s.activeUntil = s.tick + hz * 10;
        s.quality = clamp(.4 + s.clock / 600);
      }
      s.gateTurns = s.turns;
      s.gateCrashes = a.crashes;
    }
    s.gate++;
    if (s.gate === gates.length) end(s, 'finish');
    else if (s.mode === 'time') s.clock += gates[s.gate][3] * hz;
  }
  if (s.mode === 'time' && s.clock <= 0 && !s.ended) end(s, 'timeout');
}
