// Renderer-independent center-line sampling. Keep the integration order identical to the road mesh.
export const ROAD_START = -40;
export class RoadPath {
  constructor({ curvature, elevation }) {
    this.D = 3;
    this.N = 20;
    this.curvature = curvature;
    this.elevation = elevation;
    this._e0 = elevation(0);
    this.pts = new Map();
    this.resetPath();
  }
  resetPath() {
    this.pts.clear();
    this.pts.set(ROAD_START, {
      x: 0, y: this.elevation(ROAD_START * this.D) - this._e0, z: 0, h: 0,
      k: this.curvature(ROAD_START * this.D),
    });
    this.genIdx = ROAD_START;
  }
  _ensure(idx) {
    while (this.genIdx < idx) {
      const i = this.genIdx, prev = this.pts.get(i);
      const h = prev.h + prev.k * this.D, havg = (prev.h + h) / 2;
      const s = (i + 1) * this.D;
      this.pts.set(i + 1, {
        x: prev.x + Math.sin(havg) * this.D,
        z: prev.z + Math.cos(havg) * this.D,
        y: this.elevation(s) - this._e0, h, k: this.curvature(s),
      });
      this.genIdx = i + 1;
    }
  }
  at(s, out = {}) {
    const fi = s / this.D, i = Math.floor(fi), t = fi - i;
    this._ensure(i + 2);
    const a = this.pts.get(i) || this.pts.get(ROAD_START), b = this.pts.get(i + 1) || a;
    if (!a) throw new Error('Road sample is outside the retained replay window');
    out.x = a.x + (b.x - a.x) * t;
    out.y = a.y + (b.y - a.y) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.h = a.h + (b.h - a.h) * t;
    out.k = a.k;
    out.fx = Math.sin(out.h);
    out.fz = Math.cos(out.h);
    out.rx = -out.fz;
    out.rz = out.fx;
    out.slope = (b.y - a.y) / this.D;
    return out;
  }
  retain(s, view) {
    const span = this.N * this.D;
    const first = Math.max(-2, Math.floor((s - 110) / span));
    this._ensure((Math.floor((s + view) / span) + 2) * this.N);
    for (const i of this.pts.keys()) if (i < first * this.N) this.pts.delete(i);
  }
  snapshot() {
    // Everything after the earliest retained sample is deterministic. Store one anchor,
    // not hundreds of derived points in every durable checkpoint and event response.
    const [index, point] = this.pts.entries().next().value;
    return { index, point: { ...point } };
  }
  restore(state) {
    this.genIdx = state.index;
    this.pts = new Map([[state.index, { ...state.point }]]);
  }
}
