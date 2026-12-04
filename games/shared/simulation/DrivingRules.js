import { smoothstep } from '../engine/MathUtils.js?v=driving-replay-1';
// These functions are the original production rules, shared by the browser and replay.
export const CRUISE_HALF = 3.4;
export const CUTUP_LANES = 4, CUTUP_LANE_WIDTH = 3.6;
export const CUTUP_HALF = CUTUP_LANES * CUTUP_LANE_WIDTH / 2;
export const CUTUP_BARRIER = CUTUP_HALF + 1.8;
export const TRAFFIC_DENSITY = Object.freeze({ low: .6, medium: 1, high: 1.5, extreme: 2.1 });
export const COMBO_WINDOW = 3.2;
export const VEHICLE_EXTRAS = Object.freeze({
  cruise: Object.freeze({ limit: 8.4, roadHalf: CRUISE_HALF, grassDrag: .45, wallScrape: false }),
  cutup: Object.freeze({
    limit: CUTUP_BARRIER - .5 - .95, roadHalf: CUTUP_HALF, grassDrag: 0, wallScrape: true,
  }),
});
const cruisePhases = [.7, 2.1, 4.4, 1.3, 5.2, 3.3];
const cutupPhases = [1.7, .4, 3.9, 2.6];
export const ROAD_RULES = Object.freeze({
  cruise: Object.freeze({
    curvature(s) {
      const ph = cruisePhases, r = Math.sin;
      const tight = 1 + 1.5 * Math.pow(Math.max(0, r(s / 1100 + ph[4])), 2);
      const k = .0045 * r(s / 260 + ph[0]) + .004 * r(s / 130 + ph[1]) +
        .003 * r(s / 610 + ph[2]) + .004 * tight * r(s / 55 + ph[3]) * .8;
      return Math.max(-.0125, Math.min(.0125, k));
    },
    elevation(s) {
      const ph = cruisePhases, r = Math.sin;
      return 6 * r(s / 310 + ph[5]) + 3 * r(s / 140 + ph[1]) + 4 * r(s / 700 + ph[0]);
    },
  }),
  cutup: Object.freeze({
    curvature(s) {
      const ph = cutupPhases, r = Math.sin;
      const straight = smoothstep(.05, .65, r(s / 1700 + ph[0]));
      return straight * (.0016 * r(s / 520 + ph[1]) + .0012 * r(s / 230 + ph[2]));
    },
    elevation(s) {
      const ph = cutupPhases, r = Math.sin;
      return 3 * r(s / 700 + ph[3]) + 1.5 * r(s / 290 + ph[0]);
    },
  }),
});
export function cruiseControls(state, vehicle, dt, input, settings) {
  vehicle.assist = settings.assist ? 1 : 0;
  vehicle.autoSpeed = settings.autoSpeed;
  if (vehicle.autoSpeed) {
    state.speedAdj = Math.max(-16, Math.min(16, state.speedAdj + input.throttle * 9 * dt));
    vehicle.targetSpeed = Math.max(6, Math.min(42, settings.speed + state.speedAdj));
  }
}
export function cutupControls(state, vehicle, input) {
  vehicle.assist = 0;
  vehicle.autoSpeed = true;
  const base = 34 + Math.min(1, state.t / 150) * 22;
  vehicle.targetSpeed = Math.max(27, Math.min(72,
    base + (input.throttle > 0 ? 13 : input.throttle < 0 ? -9 : 0)));
}
export const multiplier = (combo) => Math.min(6, 1 + combo * .5);
export const trafficDensity = (setting, time) =>
  TRAFFIC_DENSITY[setting] * (.85 + .4 * Math.min(1, time / 150));
export function advanceCutupScore(state, dt, speed) {
  state.t += dt;
  if (state.comboT > 0) {
    state.comboT -= dt;
    if (state.comboT <= 0) state.combo = 0;
  }
  state.score += dt * (6 + speed * .5) * (1 + Math.min(state.t, 300) / 600) *
    multiplier(state.combo);
}
export function awardPass(state, gap) {
  const near = gap < .75;
  if (!near && !(gap < 1.3)) return null;
  state.combo++;
  state.passes++;
  state.maxCombo = Math.max(state.maxCombo, state.combo);
  state.comboT = COMBO_WINDOW;
  const points = Math.round((near ? 200 : 80) * multiplier(state.combo));
  state.score += points;
  return { type: near ? 'near-miss' : 'close-pass', points, level: near ? 2 : 1,
    label: near ? 'NEAR MISS' : 'CLOSE PASS' };
}
export function inspectTraffic(vehicle, cars, player, onPass, onCrash) {
  for (const c of cars) {
    if (!c.active) continue;
    const ds = c.s - vehicle.s, dd = c.d - vehicle.d;
    const hl = (player.L + c.L) / 2, hw = (player.W + c.W) / 2;
    if (Math.abs(ds) < hl && Math.abs(dd) < hw) { onCrash(dd); return; }
    const zone = player.L / 2 + c.L / 2 + .6;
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
