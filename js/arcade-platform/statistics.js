import { miles } from '../../games/shared/engine/Units.js';
const drivingDistance = (definition) => ['cruise', 'cutup', 'frostline'].includes(definition.game_id) &&
  (definition.unit === 'distance' || ['distance', 'longest_distance'].includes(definition.stat));
const duration = (definition) =>
  definition.unit === 'seconds' || ['seconds', 'verified_seconds', 'longest_seconds'].includes(definition.stat);
export function statisticLabel(definition) {
  if (definition.game_id === 'cutup' && definition.stat === 'combo') return 'Longest combo';
  const label = definition.label || definition.stat;
  if (drivingDistance(definition)) {
    return label.replace(/\s*\((?:metres|kilometres|km|mi|miles)\)/gi, '') + ' (mi)';
  }
  return duration(definition) ? label.replace(/\s*\(seconds\)/i, '') : label;
}
export function formatStatistic(definition, value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  if (drivingDistance(definition)) return miles(number);
  if (definition.stat === 'alpine_time_v1') return number.toFixed(2) + 's';
  if (definition.game_id === 'frostline' && definition.stat === 'combo') return number + '×';
  if (duration(definition)) {
    const seconds = Math.floor(number);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    return [hours && hours + 'h', minutes && minutes + 'm', seconds % 60 + 's'].filter(Boolean).join(' ');
  }
  if (definition.unit === 'multiplier' || definition.stat === 'max_multiplier') return number.toFixed(1) + '×';
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(number);
}
export const statisticDefinition = (definitions, game, stat) =>
  definitions.find((d) => d.game_id === game && d.stat === stat) || { game_id: game, stat, label: stat };
