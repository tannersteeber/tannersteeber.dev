// Experimental amounts for local comparisons. Game scores and wallet balances are separate.
export const pointPolicy = Object.freeze({ activityWindow: 30, qualityWindow: 60, golfShotLimit: 20,
  base: 8, bonus: 7, dailyCap: 3600 });
export const bounded = (value) => Math.max(0, Math.min(1, value));
export const timeUnit = 1_000_000;
const qualityScale = 10_000;
const unitsPerPoint = BigInt(60 * timeUnit * qualityScale);

export class PointEstimate {
  constructor(saved) {
    this.eligibleUs = saved?.eligibleUs ?? 0;
    this.units = BigInt(saved?.units ?? '0');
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
      estimatedPoints: Math.min(pointPolicy.dailyCap, Number(this.units / unitsPerPoint)),
    };
  }
}
