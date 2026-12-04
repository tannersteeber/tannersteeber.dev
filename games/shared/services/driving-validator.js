import { DrivingSimulation, DRIVING_VERSION, drivingSettings } from '../simulation/DrivingSimulation.js';
import { DRIVING_POINT_TRIAL, DrivingEligibility, observeDrivingFrame, saveDrivingPointTrial } from './driving-point-trial.js';
import { PointEstimate } from './point-estimate.js';
export { DRIVING_VERSION, DrivingSimulation, drivingSettings };
export const DRIVING_LIMITS = Object.freeze({ bytes: 65536, frames: 1800, seconds: 10 });
const permittedKeys = new Set(['operation', 'sequence', 'frames']);

// Ownership, atomic CAS/exactly-once commit and the driving clock lease belong to the shared route.
export function validateDriving(session, request, context) {
  if (!session || !['cruise', 'cutup'].includes(session.game_id) ||
    session.validator_version !== DRIVING_VERSION || session.status !== 'active' ||
    !Number.isInteger(session.revision) || session.revision < 0) {
    throw new Error('Invalid driving session');
  }
  if (!request || typeof request !== 'object' || Array.isArray(request) ||
    Object.keys(request).some((key) => !permittedKeys.has(key)) ||
    !['checkpoint', 'pause', 'resume', 'finish'].includes(request.operation) ||
    request.sequence !== session.revision + 1) throw new Error('Invalid driving request or sequence');
  const now = context?.now;
  const budget = context?.availableSeconds;
  // Both values must come from trusted server accounting, never request time or browser heartbeats.
  if (!Number.isFinite(now) || !Number.isFinite(budget) || budget < 0 ||
    !Number.isFinite(Date.parse(session.expires_at)) || Date.parse(session.expires_at) <= now) {
    throw new Error('Expired driving session or missing server time budget');
  }
  if (session.state?.game !== session.game_id || session.state.seed !== Number(session.seed)) {
    throw new Error('Driving checkpoint does not match session');
  }
  const frames = request.frames;
  if (!Array.isArray(frames) || frames.length > DRIVING_LIMITS.frames ||
    (frames.length === 0 && request.operation === 'checkpoint') ||
    (request.operation === 'resume' && frames.length !== 0) ||
    (session.clock_running === false && frames.length !== 0)) throw new Error('Invalid driving frames');
  if (new TextEncoder().encode(JSON.stringify(request)).length > DRIVING_LIMITS.bytes) {
    throw new Error('Driving evidence is too large');
  }
  // Validate the complete batch before simulation. Never partially accept malformed evidence.
  let duration = 0;
  for (const frame of frames) {
    if (!Array.isArray(frame) || (frame.length !== 3 && frame.length !== 4) ||
      !Number.isFinite(frame[0]) || frame[0] <= 0 || frame[0] > .05 ||
      !Number.isFinite(frame[1]) || Math.abs(frame[1]) > 1 ||
      !Number.isFinite(frame[2]) || Math.abs(frame[2]) > 1) throw new Error('Invalid driving frame');
    duration += frame[0];
    if (frame.length === 4) drivingSettings(session.game_id, frame[3], session.state.settings);
  }
  if (duration > DRIVING_LIMITS.seconds + 1e-9 || duration > budget + 1e-9) {
    throw new Error('Driving evidence exceeds the server time budget');
  }
  const simulation = DrivingSimulation.restore(session.state), before = simulation.metrics();
  const savedTrial = session.state.pointTrial;
  const activity = context.pointTrialEnabled === true && savedTrial?.version === DRIVING_POINT_TRIAL
    ? new DrivingEligibility(session.game_id, new PointEstimate(savedTrial.estimate), structuredClone(savedTrial))
    : null;
  const events = [];
  for (const frame of frames) events.push(...observeDrivingFrame(activity, simulation, frame));
  if (request.operation === 'finish' && !simulation.ended) simulation.finish();
  const totals = simulation.metrics();
  const metrics = { distance: Math.max(0, totals.distance - before.distance),
    seconds: Math.max(0, totals.seconds - before.seconds) };
  for (const key of session.game_id === 'cruise'
    ? ['parts', 'pistons', 'rotors'] : ['passes', 'close_passes', 'near_misses']) {
    metrics[key] = totals[key] - before[key];
  }
  if (session.game_id === 'cruise') metrics.game_points = totals.score - before.score;
  if (simulation.ended) Object.assign(metrics, { runs: 1, score: totals.score,
    longest_distance: totals.distance, ...(session.game_id === 'cutup'
      ? { combo: totals.combo, max_multiplier: totals.max_multiplier,
        longest_seconds: totals.seconds, most_passes: totals.passes } : {}) });
  const state = simulation.snapshot();
  if (activity) {
    if (simulation.ended) activity.flush();
    else if (request.operation === 'pause' || request.operation === 'resume') activity.pause();
    state.pointTrial = saveDrivingPointTrial(activity);
  }
  return { state, metrics, totals, events, finished: simulation.ended,
    finishReason: simulation.finishReason, acceptedSeconds: duration,
    verification: 'deterministic-input-replay', rewardsEnabled: false, rankingsEnabled: false };
}
