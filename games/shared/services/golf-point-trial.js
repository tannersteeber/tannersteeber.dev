import { PREDICTIONS } from '../../ripagolf/rules.js';
import { bounded, pointPolicy, PointEstimate } from './point-estimate.js';

export const GOLF_POINT_TRIAL = 'golf-prediction-trial-v1';

export function golfHoleQuality({ won, par, strokes, prediction, streak }) {
  const relativeScore = bounded((par + 1 - strokes) / 3);
  if (!won) return 0.3 * relativeScore;
  const multiplier = PREDICTIONS.find((choice) => choice.id === prediction)?.mult ?? 0;
  const predictionDifficulty = bounded(Math.log2(1 + multiplier) / Math.log2(21));
  const streakProgress = bounded((streak - 1) / 5);
  return 0.4 + 0.3 * relativeScore + 0.15 * predictionDifficulty + 0.15 * streakProgress;
}

// Read time only from the Edge handler. Subtract the previous shot's normal playback
// and cap each decision window. This is a trial proxy for participation, not an idle detector.
export function updateGolfPointTrial(state, { revision, operation, holed, par, enabled, now }) {
  if (!enabled || !Number.isSafeInteger(now) || now < 0) {
    delete state.pointTrial;
    return;
  }
  if (state.pointTrial?.version !== GOLF_POINT_TRIAL) {
    if (revision !== 0 || operation !== 'prediction') return;
    const estimate = new PointEstimate();
    state.pointTrial = { version: GOLF_POINT_TRIAL, estimate: estimate.snapshot(), result: estimate.result(),
      completedHoles: 0, correctGuesses: 0, streak: 0, bestStreak: 0 };
  }
  const trial = state.pointTrial;
  if (operation === 'prediction') {
    trial.hole = { startedAt: now, lastDecisionAt: now, priorFlightMs: 0, decisionUs: 0 };
    return;
  }
  if (operation !== 'shot' || !trial.hole) return;

  const hole = trial.hole;
  const observed = Math.max(now, hole.lastDecisionAt);
  const elapsedUs = (observed - hole.lastDecisionAt) * 1000;
  const decisionUs = Math.max(0, elapsedUs - Math.round(hole.priorFlightMs * 1000));
  hole.decisionUs += Math.min(pointPolicy.golfShotLimit * 1_000_000, decisionUs);
  hole.lastDecisionAt = observed;
  hole.priorFlightMs = state.lastShot.steps * 1000 / 120;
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
  trial.lastHole = { index: state.holeIndex, prediction: state.prediction, won, streak: state.streak,
    estimatedPoints: trial.result.estimatedPoints - before, eligibleSeconds: hole.decisionUs / 1_000_000,
    observedSeconds: (observed - hole.startedAt) / 1000 };
  delete trial.hole;
}
