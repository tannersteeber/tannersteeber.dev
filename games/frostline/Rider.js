import * as T from '../vendor/three.module.js';
import { clamp, snow } from './Course.js';
const V = T.Vector3, up = new V(0, 1, 0), rad = Math.PI / 180;
const white = 0xfff5dc, ink = 0x101a33, slate = 0x293556;
export class Rider {
  constructor(scene) {
    this.root = new T.Group();
    this.body = new T.Group();
    this.root.add(this.body);
    scene.add(this.root);
    const mats = new Map();
    const mesh = (geometry, id, parent = this.body) => {
      if (!mats.has(id)) {
        mats.set(
          id,
          new T.MeshStandardMaterial({
            color: typeof id === 'number' ? id : 0xffffff,
            roughness: .62,
            flatShading: true,
          }),
        );
      }
      const m = new T.Mesh(geometry, mats.get(id));
      parent.add(m);
      m.castShadow = true;
      return m;
    };
    const box = (p, c, x, y, z, w, h, d) => {
      const b = mesh(new T.BoxGeometry(w, h, d), c, p);
      b.position.set(x, y, z);
      return b;
    };
    const ball = (p, c, x, y, z, w, h, d) => {
      const b = mesh(new T.SphereGeometry(1, 12, 8), c, p);
      b.position.set(x, y, z);
      b.scale.set(w, h, d);
      return b;
    };
    const tube = (c, r) => mesh(new T.CylinderGeometry(r, r * .9, 1, 9), c);
    const board = new T.Group();
    this.body.add(board);
    // A sidecut deck with rolled tips, a contrasting base, stripes and binding pads.
    const path = new T.Shape();
    path.moveTo(0, -.89);
    path.bezierCurveTo(.27, -.89, .12, -.5, .14, 0);
    path.bezierCurveTo(.12, .5, .27, .89, 0, .89);
    path.bezierCurveTo(-.27, .89, -.12, .5, -.14, 0);
    path.bezierCurveTo(-.12, -.5, -.27, -.89, 0, -.89);
    for (const [c, y] of [['board', .042], [ink, .019]]) {
      const g = new T.ExtrudeGeometry(path, {
        depth: .022,
        bevelEnabled: false,
        curveSegments: 12,
      });
      g.rotateX(-Math.PI / 2);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pos.setY(i, pos.getY(i) + Math.max(0, Math.abs(pos.getZ(i)) - .61) ** 2 * 1.45);
      }
      g.computeVertexNormals();
      mesh(g, c, board).position.y = y;
    }
    for (const z of [-.56, -.47, .52]) {
      box(board, white, 0, .034, z, .31, .068, .04).rotation.y = .19;
    }
    this.limbs = [];
    for (const side of [-1, 1]) {
      const z = side * .32;
      box(board, ink, 0, .085, z, .335, .06, .19);
      box(board, white, -.12, .174, z, .06, .19, .16);
      box(board, ink, .025, .156, z, .32, .12, .168).rotation.y = -side * .22;
      box(board, 'board', .055, .21, z, .075, .045, .18);
      this.limbs.push({
        side,
        thigh: tube(slate, .123),
        calf: tube(ink, .114),
        knee: ball(this.body, slate, 0, 0, 0, .123, .122, .122),
        upper: tube('coat', .104),
        lower: tube('coat', .09),
        elbow: ball(this.body, 'coat', 0, 0, 0, .096, .096, .096),
        hand: ball(this.body, ink, 0, 0, 0, .083, .103, .08),
      });
    }
    this.coat = new T.Group();
    this.body.add(this.coat);
    const c = this.coat;
    mesh(new T.CylinderGeometry(.247, .214, .56, 10), 'coat', c).position.y = .25;
    ball(c, ink, 0, .015, 0, .213, .102, .23);
    ball(c, 'coat', 0, .47, 0, .241, .15, .267);
    ball(c, slate, -.072, .56, 0, .203, .112, .21);
    box(c, ink, -.209, .3, 0, .115, .37, .3);
    box(c, 'board', -.272, .345, 0, .027, .04, .29);
    mesh(new T.CylinderGeometry(.227, .224, .062, 10), white, c).position.y = .155;
    this.head = new T.Group();
    c.add(this.head);
    this.head.position.set(.04, .712, 0);
    ball(this.head, ink, 0, 0, 0, .174, .197, .166);
    ball(this.head, white, 0, .07, 0, .193, .153, .18);
    ball(this.head, ink, 0, .02, 0, .199, .065, .184);
    ball(this.head, 'lens', .133, .016, 0, .084, .079, .162);
    box(this.head, 'board', 0, .21, 0, .23, .022, .046);
    this.mats = mats;
    this.reach = 0;
  }
  colors(coat, board) {
    this.mats.get('coat').color.set(coat);
    this.mats.get('board').color.set(board);
    this.mats.get('lens').color.set(board).lerp(new T.Color(0xc3faff), .3);
  }
  pose(s, dt, idle) {
    const { d, x, y, air, crash, stance } = s;
    const ease = 1 - Math.exp(-16 * dt);
    this.reach += ((s.holding ? 1 : 0) - this.reach) * ease;
    const grab = this.reach;
    const pitch = air
      ? clamp(Math.atan2(s.vy, s.v), -.5, .5)
      : Math.atan((snow(x, d + .65) - snow(x, d - .65)) / 1.3);
    const bank = air ? 0 : Math.atan(snow(x + .5, d) - snow(x - .5, d));
    this.root.position.set(x, y + .046 + (crash ? .34 : 0), -d);
    this.root.rotation.set(pitch, -Math.atan2(s.vx, s.v), bank - s.edge * .16, 'YXZ');
    const pivot = clamp(s.pivot / 18);
    const spin = (stance < 0 ? Math.PI : 0) -
      s.pivotDir * Math.PI * pivot * pivot * (3 - 2 * pivot) - s.spin * rad;
    this.body.rotation.set(
      -s.flip * rad + (crash ? crash * .13 : 0),
      spin,
      crash ? Math.sin(crash * .11) * 1.5 : air ? .23 * Math.sin(air * .055) + grab * .25 : 0,
      'YXZ',
    );
    const lift = air ? .76 : 0;
    this.body.position.set(0, lift, 0);
    if (air) this.body.position.sub(new V(0, lift, 0).applyQuaternion(this.body.quaternion));
    const crouch = clamp(
      air
        ? (.4 + grab * .6) * clamp(air / 16)
        : Math.max(s.charge / 42, s.tuck * .68, s.impact / 18, Math.abs(s.edge) * .46),
    );
    const hip = new V(
      -.07 - .085 * crouch,
      .81 - .255 * crouch + (idle ? .018 * Math.sin(performance.now() * .003) : 0),
      0,
    );
    this.coat.position.copy(hip);
    this.coat.rotation.set(
      .09,
      -stance * .58,
      -.13 - .5 * crouch - .34 * grab - s.edge * stance * .18,
    );
    this.head.rotation.y = stance * .93;
    this.head.rotation.z = .15 + .35 * crouch;
    const link = (mesh, a, b) => {
      mesh.position.lerpVectors(a, b, .5);
      mesh.scale.y = a.distanceTo(b) + .054;
      mesh.quaternion.setFromUnitVectors(up, new V().subVectors(b, a).normalize());
    };
    for (const l of this.limbs) {
      const k = l.side;
      const ankle = new V(-.01, .217, k * .32);
      const joint = hip.clone().add(new V(0, 0, k * .112));
      const knee = l.knee.position.lerpVectors(joint, ankle, .5);
      knee.x += Math.sqrt(Math.max(.012, .36 ** 2 - joint.distanceToSquared(ankle) / 4));
      knee.z += k * .06;
      link(l.thigh, joint, knee);
      link(l.calf, knee, ankle);
      const shoulder = new V(0, .47, k * .205).applyQuaternion(this.coat.quaternion).add(hip);
      const hand = l.hand.position.copy(shoulder);
      hand.add(
        new V(
          .095,
          -.44 + crouch * .11 + (air ? .31 : 0),
          k * (.34 + (air ? .17 : 0) + s.edge * k * .12),
        ),
      );
      if (k === -stance) hand.lerp(new V(.137, .095, k * .19), grab);
      const elbow = l.elbow.position.lerpVectors(shoulder, hand, .5);
      elbow.x -= .085;
      elbow.z += k * .114;
      link(l.upper, shoulder, elbow);
      link(l.lower, elbow, hand);
    }
  }
}
