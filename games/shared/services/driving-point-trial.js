import { multiplier } from '../simulation/DrivingRules.js';

import { bounded, timeUnit, pointPolicy, PointEstimate } from './point-estimate.js';

export const DRIVING_POINT_TRIAL = 'driving-activity-trial-v1';

export function drivingMotion(simulation) {
  const { s, d, speed } = simulation.vehicle;
  return { distance: s, lateral: d, speed, multiplier: multiplier(simulation.combo) };
}

// Sample actual motion alongside raw inputs in one-second windows, independent of upload batches.
export class DrivingEligibility {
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
    const window = this.window ??= { timeUs: 0, start: before, end: before,
      steeringUs: 0, firstThrottle: this.lastThrottle ?? input.throttle,
      lastThrottle: input.throttle, pickups: 0, passes: 0, multiplier: 1 };
    window.timeUs += dtUs;
    window.steeringUs += dtUs * input.steer;
    window.end = after;
    window.lastThrottle = input.throttle;
    this.lastThrottle = input.throttle;
    for (const event of events) {
      if (event.type === 'part') window.pickups += event.part === 1 ? 1.5 : 1;
      if (event.type === 'near-miss') window.passes += 2;
      if (event.type === 'close-pass') window.passes += 1;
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
    const steerChangedTrajectory = Math.abs(window.steeringUs) >= 140_000 &&
      Math.abs(lateral) >= 0.35 && Math.sign(lateral) === Math.sign(window.steeringUs);
    const speedInputChanged = Math.abs(window.lastThrottle - window.firstThrottle) >= 0.5 &&
      Math.abs(speed) >= 0.8;
    const moving = window.end.distance - window.start.distance >= 2 * window.timeUs / timeUnit;
    if (!moving) return;
    if (steerChangedTrajectory || speedInputChanged) this.lastActivityUs = this.elapsedUs;
    if (this.lastActivityUs === null || this.elapsedUs - this.lastActivityUs >= pointPolicy.activityWindow * timeUnit) return;

    const end = this.estimate.eligibleUs + window.timeUs;
    // Combine partial windows within one eligible second to bound persisted history.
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
    const quality = this.game === 'cruise'
      ? bounded(this.history.reduce((sum, item) => sum + item.pickups, 0) / 12)
      : 0.8 * bounded(this.history.reduce((sum, item) => sum + item.passes, 0) / 12) +
        0.2 * bounded((Math.max(...this.history.map((item) => item.multiplier)) - 1) / 5);
    this.estimate.add(window.timeUs, quality);
  }

  pause() {
    this.flush();
    this.lastActivityUs = null;
    this.lastThrottle = null;
  }
}

export function initialDrivingPointTrial() {
  const estimate = new PointEstimate();
  return { version: DRIVING_POINT_TRIAL, estimate: estimate.snapshot(), result: estimate.result() };
}

export function saveDrivingPointTrial(activity) {
  return { version: DRIVING_POINT_TRIAL, estimate: activity.estimate.snapshot(), result: activity.estimate.result(),
    elapsedUs: activity.elapsedUs, lastActivityUs: activity.lastActivityUs, lastThrottle: activity.lastThrottle,
    history: activity.history, window: activity.window };
}

export function observeDrivingFrame(activity, simulation, frame) {
  const [dt, steer, throttle, settings] = frame;
  const input = { steer, throttle };
  if (!activity) return simulation.step(dt, input, settings);
  const clock = simulation.game === 'cruise' ? 'runTime' : 't';
  const before = drivingMotion(simulation), elapsedUs = Math.round(simulation[clock] * timeUnit);
  const events = simulation.step(dt, input, settings);
  activity.observe(Math.round(simulation[clock] * timeUnit) - elapsedUs, input, before, drivingMotion(simulation), events);
  return events;
}
