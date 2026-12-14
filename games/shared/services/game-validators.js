import { FROSTLINE_VERSION, initialFrostline, validateFrostline } from './frostline-validator.js';
export { FROSTLINE_VERSION, initialFrostline };
import { GOLF_VERSION, validateGolf } from './golf-validator.js';
import { DRIVING_VERSION, validateDriving, DrivingSimulation, drivingSettings } from './driving-validator.js?v=driving-checkpoints-1';
export { GOLF_VERSION, DRIVING_VERSION, DrivingSimulation, drivingSettings };
export { initialDrivingPointTrial } from './driving-point-trial.js';

// Server-owned integration catalog. Prototype flags are never read from browser evidence.
export const GAME_VALIDATORS = Object.freeze({
  frostline: Object.freeze({ version: FROSTLINE_VERSION, enabled: false, databaseGated: true,
    verification: 'deterministic-input-replay', validate: validateFrostline }),
  ripagolf: Object.freeze({ version: GOLF_VERSION, enabled: true,
    verification: 'server-simulated-decisions', validate: validateGolf }),
  cruise: Object.freeze({ version: DRIVING_VERSION, enabled: false, databaseGated: true,
    verification: 'deterministic-input-replay', validate: validateDriving }),
  cutup: Object.freeze({ version: DRIVING_VERSION, enabled: false, databaseGated: true,
    verification: 'deterministic-input-replay', validate: validateDriving }),
});

export function validateGameplay(session, request, context = {}) {
  const entry = Object.hasOwn(GAME_VALIDATORS, session?.game_id)
    ? GAME_VALIDATORS[session.game_id] : null;
  if (!entry || entry.version !== session.validator_version ||
    (!entry.enabled && context.prototype !== true &&
      !(entry.databaseGated && context.verificationEnabled === true))) throw new Error('Game validator is not enabled');
  return entry.validate(session, request, context);
}
