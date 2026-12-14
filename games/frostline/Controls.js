import { clamp } from './Course.js';
const arrows = {
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, 1],
  KeyW: [0, 1],
  ArrowDown: [0, -1],
  KeyS: [0, -1],
};
export class Controls {
  constructor(options) {
    this.options = options;
    this.abort = new AbortController();
    this.reset();
  }
  reset() {
    this.pointers = new Map();
    this.keys = new Set();
    this.pivot = this.spin = this.flip = 0;
    this.actions = [];
    this.air = false;
    this.blocked = false;
  }
  sync(s) {
    if (this.air === !!s.air && this.blocked === !!s.crash) return;
    this.air = !!s.air;
    this.blocked = !!s.crash;
    this.pivot = this.spin = this.flip = 0;
    this.actions = [];
    for (const p of this.pointers.values()) {
      if (p.role === 'area' && p.phase !== 'spent') {
        p.phase = this.air ? 'air' : 'spent';
        p.x = p.lastX;
        p.y = p.lastY;
      }
    }
  }
  held(role) {
    if (role === 'action' && this.keys.has('Space')) return true;
    if (role === 'speed' && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'))) {
      return true;
    }
    for (const p of this.pointers.values()) if (p.role === role) return true;
    return false;
  }
  press(id, role, x, y, t, size) {
    const first = role === 'action' && !this.held(role);
    this.pointers.set(id, {
      role,
      x,
      y,
      lastX: x,
      lastY: y,
      t,
      size,
      phase: this.blocked ? 'spent' : this.air ? 'air' : 'pending',
    });
    if (first) this.actions.push(1);
  }
  move(id, x, y, t, release = false) {
    const p = this.pointers.get(id);
    if (!p || p.role !== 'area' || p.phase === 'spent') return;
    p.lastX = x;
    p.lastY = y;
    const dx = (x - p.x) / p.size,
      dy = (y - p.y) / p.size,
      ax = Math.abs(dx),
      ay = Math.abs(dy),
      ms = t - p.t;
    if (p.phase === 'air') {
      if (Math.hypot(dx, dy) * this.options.swipe >= .085) {
        this.spin = ax > ay * .45 ? Math.sign(dx) : 0;
        this.flip = ay > ax * .45 ? -Math.sign(dy) : 0;
        p.phase = 'spent';
      }
    } else if (p.phase === 'pending') {
      if (ms > 150 || ax > .014 && (ax / Math.max(ms, 1) < .00048 || ay > ax * .75)) {
        p.phase = 'steer';
      } else if (release && ax >= .07 && ax > ay * 1.7 && ax / Math.max(ms, 1) >= .00048) {
        this.pivot = Math.sign(dx);
      }
    }
  }
  lift(id, x, y, t, cancel = false) {
    const p = this.pointers.get(id);
    if (!p) return;
    if (!cancel) this.move(id, x, y, t, true);
    this.pointers.delete(id);
    if (p.role === 'action' && !this.held('action')) {
      this.actions = cancel ? [2] : [...this.actions, 0];
    }
  }
  key(code, down) {
    if (!(code in arrows) && !['Space', 'KeyQ', 'ShiftLeft', 'ShiftRight'].includes(code)) {
      return false;
    }
    if (down === this.keys.has(code)) return true;
    const before = this.held('action');
    if (down) this.keys.add(code);
    else this.keys.delete(code);
    if (before !== this.held('action')) this.actions.push(Number(down));
    if (down && !this.blocked) {
      if (code === 'KeyQ' && !this.air) this.pivot = 1;
      if (this.air && arrows[code]) {
        this.spin = arrows[code][0] || this.spin;
        this.flip = arrows[code][1] || this.flip;
      }
    }
    return true;
  }
  frame(now) {
    let steer = 0;
    for (const p of this.pointers.values()) {
      if (p.role !== 'area') continue;
      if (p.phase === 'pending' && now - p.t > 150) p.phase = 'steer';
      if (p.phase === 'steer') {
        const dx = (p.lastX - p.x) / p.size;
        steer = Math.sign(dx) * clamp((Math.abs(dx) - .013) * 5.8 * this.options.steering);
        break;
      }
    }
    const key = Number(this.keys.has('KeyD') || this.keys.has('ArrowRight')) -
      Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft'));
    const frame = [
      Math.round((key || steer) * 100),
      Number(this.held('speed')),
      this.actions.shift() ?? Number(this.held('action')),
      this.pivot,
      this.spin,
      this.flip,
    ];
    this.pivot = this.spin = this.flip = 0;
    return frame;
  }
  bind(elements, playing, pause) {
    const on = (el, type, fn) => el.addEventListener(type, fn, { signal: this.abort.signal });
    for (const [role, el] of Object.entries(elements)) {
      on(el, 'pointerdown', (e) => {
        if (!playing() || e.button !== 0) return;
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        this.press(
          e.pointerId,
          role,
          e.clientX,
          e.clientY,
          e.timeStamp,
          Math.min(innerWidth, innerHeight),
        );
      });
      on(el, 'pointermove', (e) => this.move(e.pointerId, e.clientX, e.clientY, e.timeStamp));
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        on(
          el,
          type,
          (e) => this.lift(e.pointerId, e.clientX, e.clientY, e.timeStamp, type !== 'pointerup'),
        );
      }
    }
    on(window, 'keydown', (e) => {
      if (e.code === 'Escape' && !e.repeat) {
        pause();
        return;
      }
      if (!playing() || e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.repeat) {
        if (this.keys.has(e.code)) e.preventDefault();
        return;
      }
      if (this.key(e.code, true)) e.preventDefault();
    });
    on(window, 'keyup', (e) => this.key(e.code, false));
  }
}
