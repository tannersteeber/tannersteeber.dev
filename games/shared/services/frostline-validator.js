import { clearActions, FROSTLINE_VERSION, hz, newRun, step } from '../../frostline/Simulation.js';
import { PointEstimate } from './point-estimate.js';
export { FROSTLINE_VERSION };
export function initialFrostline(mode) {
  return {
    ...newRun(mode),
    pointTrial: { version: 'frostline-activity-v1', estimate: new PointEstimate().snapshot() },
  };
}
const sums = [
  'jumps',
  'tricks',
  'crashes',
  'grabs',
  'switch_tricks',
  'backflips',
  'checkpoints',
  'combinations',
];
const peaks = ['peak_mph', 'longest_ft', 'rotations', 'best_section', 'best_trick', 'combo'];
export function totals(s) {
  const out = { seconds: s.tick / hz, distance: s.d, airtime: s.stats.air_ticks / hz };
  for (const k of [...sums, ...peaks]) if (s.stats[k]) out[k] = s.stats[k];
  if (s.finishReason === 'finish') {
    out.completed = 1;
    if (s.mode === 'time') {
      out.trials = 1;
      out.alpine_time_v1 = s.tick / hz;
    } else {
      out.attacks = 1;
      if (s.score > 0) out.alpine_score_v1 = s.score;
    }
  }
  return out;
}
export function validFrame(f) {
  return Array.isArray(f) && f.length === 6 && f.every(Number.isInteger) && Math.abs(f[0]) <= 100 &&
    [0, 1].includes(f[1]) && [0, 1, 2].includes(f[2]) && f.slice(3).every((n) => Math.abs(n) <= 1);
}
export function validateFrostline(session, request, { now, availableSeconds }) {
  const old = session.state;
  if (
    session.game_id !== 'frostline' || session.validator_version !== FROSTLINE_VERSION ||
    old.version !== FROSTLINE_VERSION ||
    old.game !== 'frostline' || Number(session.seed) !== 1 || old.seed !== 1 ||
    old.mode !== session.rules_settings.mode ||
    session.status !== 'active' || old.ended || !Number.isFinite(now) ||
    !(Date.parse(session.expires_at) > now)
  ) {
    throw Error('Invalid Frostline session');
  }
  const { frames, operation, sequence } = request;
  if (
    Object.keys(request).length !== 3 || sequence !== session.revision + 1 ||
    !['checkpoint', 'pause', 'resume', 'finish'].includes(operation) ||
    !Array.isArray(frames) || frames.length > 600 || !frames.every(validFrame) ||
    !Number.isFinite(availableSeconds) || frames.length / hz > availableSeconds + .000001 ||
    (operation === 'resume' ? (session.clock_running || frames.length) : !session.clock_running) ||
    (operation === 'checkpoint' && !frames.length)
  ) throw Error('Invalid Frostline evidence');
  const state = structuredClone(old);
  const points = new PointEstimate(state.pointTrial.estimate);
  for (const frame of frames) {
    step(state, frame);
    if (state.activeUntil > state.tick && !state.crash) {
      const us = Math.round(state.tick * 1e6 / hz) - Math.round((state.tick - 1) * 1e6 / hz);
      points.add(us, state.quality);
    }
  }
  if (operation === 'finish' && !state.ended) throw Error('Course still active');
  if (operation === 'pause' || operation === 'resume') clearActions(state);
  state.pointTrial.estimate = points.snapshot();
  const metrics = totals(state);
  for (const k of [...sums, 'distance', 'airtime']) {
    if (metrics[k]) metrics[k] -= totalsValue(old, k);
  }
  for (const k of peaks) if (metrics[k] === old.stats[k]) delete metrics[k];
  metrics.seconds = frames.length / hz;
  for (const k in metrics) if (!metrics[k] && k !== 'seconds') delete metrics[k];
  return {
    state,
    metrics,
    totals: totals(state),
    acceptedSeconds: metrics.seconds,
    finished: state.ended,
    finishReason: state.finishReason,
    verification: 'deterministic-input-replay',
  };
}
function totalsValue(s, k) {
  return k === 'distance' ? s.d : k === 'airtime' ? s.stats.air_ticks / hz : s.stats[k];
}
