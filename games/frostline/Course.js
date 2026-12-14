// Metres downhill, metres across. Each lip is followed by a clear landing apron.
export const gates = [
  [360, -6, 19, 15, 'Sunrise Park'],
  [760, 14, 12, 14, 'Fir Hollow'],
  [1160, -14, 13, 13, 'Glacier Bowl'],
  [1560, 11, 12, 12, 'Knife Ridge'],
  [1960, -5, 13, 12, 'Village Run'],
];
export const finish = gates.at(-1)[0];
// Lip, centre, half-width, rise, length, unpainted snow feature.
export const jumps = [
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
  [1832, -10, 7, 4, 16],
];
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const bell = (d, c, r) => Math.max(0, 1 - ((d - c) / r) ** 2) ** 2;
export const width = (d) =>
  32 - 12 * bell(d, 1340, 185) - 6 * bell(d, 540, 100) + 3 * Math.sin(d / 67);
export const base = (d) => -.269 * d + 2.1 * Math.sin(d / 44) + 3 * Math.sin(d / 89);
export function ramp(x, d) {
  for (const j of jumps) {
    if (j[0] < d) continue;
    if (j[0] - d > 22) continue;
    if (d >= j[0] - j[4] && Math.abs(x - j[1]) < j[2] + 3) return j;
  }
}
export function weight(x, j) {
  return clamp((j[2] + 3 - Math.abs(x - j[1])) / 4);
}
export function vertex(x, d) {
  const bank = Math.max(0, Math.abs(x) - width(d) + 6);
  const wall = bell(d, 978, 180) * Math.max(0, Math.abs(x) - 10) ** 2 * .017;
  let y = base(d) + .54 * Math.sin(x * .16 + d * .053) + wall + Math.min(8, bank * bank * .055);
  for (const j of jumps) {
    const delta = d - j[0];
    if (delta < -j[4] || delta > 6) continue;
    y += weight(x, j) * j[3] * (delta <= 0 ? (1 + delta / j[4]) ** 2 : 1 - delta / 6);
  }
  return y;
}
// The same two triangles per grid cell are used by the snow mesh and collision.
export function snow(x, d) {
  const a = Math.floor(x), b = Math.floor(d), u = x - a, v = d - b;
  if (u + v < 1) return vertex(a, b) * (1 - u - v) + vertex(a + 1, b) * u + vertex(a, b + 1) * v;
  return vertex(a + 1, b + 1) * (u + v - 1) + vertex(a + 1, b) * (1 - v) +
    vertex(a, b + 1) * (1 - u);
}
