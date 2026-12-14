import * as T from '../vendor/three.module.js';
import { color, MeshBuilder } from '../shared/engine/MeshBuilder.js';
import { SiteTheme } from '../shared/engine/SettingsManager.js?v=0.9.12';
import { base, clamp, gates, jumps, ramp, snow, vertex, width } from './Course.js';
import { Rider } from './Rider.js';
const ice = color(0xe8f6ff),
  spruce = color(0x194059),
  dark = color(0x142b43),
  warm = color(0xff662c),
  gold = color(0xffd359);
const rand = (n) => Math.abs(Math.sin(n * 13.541) * 34871) % 1;
function cabin(b, x, y, z, scale) {
  const w = scale, h = w * .75;
  b.box(x, y + h * .33, z, w, h, w * .84, 0, color(0x914939));
  for (const k of [-1, 1]) {
    const edge = x + k * w * .61;
    b.face(
      [
        [x, y + h * 1.16, z - w * .5],
        [x, y + h * 1.16, z + w * .5],
        [edge, y + h * .7, z + w * .5],
        [edge, y + h * .7, z - w * .5],
      ],
      ice,
      [0, 1, 0],
    );
    for (const offset of [-.23, 0, .23]) {
      b.box(x + k * w * .5, y + h * .4, z + w * offset, .12, h * .23, w * .14, 0, gold);
      b.box(x + offset * w, y + h * .4, z + k * w * .42, w * .14, h * .23, .14, 0, gold);
    }
    b.face(
      [[x - w * .5, y + h * .68, z + k * w * .42], [x, y + h * 1.14, z + k * w * .42], [
        x + w * .5,
        y + h * .68,
        z + k * w * .42,
      ]],
      dark,
      [0, 0, k],
    );
  }
  b.box(x + w * .31, y + h, z - w * .22, w * .1, h * .44, w * .1, 0, dark);
}
function chunk(start) {
  const b = new MeshBuilder(), trees = new MeshBuilder(), w = 44;
  for (let d = start; d <= start + 100; d++) {
    for (let x = -w; x <= w; x++) {
      const j = ramp(x, d);
      const stripe = j && !j[5] && Math.abs(x - j[1]) <= j[2] &&
        (Math.abs(x - j[1]) === j[2] || d === j[0] ||
          Math.abs(j[0] - d - 4 - Math.abs(x - j[1]) * .73) < .66);
      const c = stripe
        ? (j[3] >= 5 ? warm : color(0x00a6c9))
        : j && !j[5]
        ? color(0xbcd9ea)
        : Math.abs(x) > width(d)
        ? color(0xc3d9ed)
        : ice;
      const i = b.vert(x, vertex(x, d), -d, c);
      if (x > -w && d > start) {
        const z = 2 * w + 1;
        b.tri(i - z - 1, i - z, i - 1);
        b.tri(i - 1, i - z, i);
      }
    }
  }
  const ground = b.build(true), props = new MeshBuilder();
  for (const [lip, x, w, rise, , natural] of jumps) {
    if (natural || lip < start || lip >= start + 100) continue;
    for (const side of [-1, 1]) {
      const px = x + side * (w + 1), y = snow(px, lip);
      props.box(px, y + 1.5, -lip, .12, 3.6, .12, 0, dark);
      props.box(
        px + .55 * side,
        y + 2.6,
        -lip,
        1.14,
        1.32,
        .13,
        0,
        rise >= 5 ? warm : color(0x0087c1),
      );
      props.box(px + .55 * side, y + 2.6, -lip + .08, 1.14, .19, .06, 0, ice);
    }
  }
  for (let d = start; d < start + 100; d++) {
    for (const side of [-1, 1]) {
      const cliff = d > 1170 && d < 1550 && side === -1;
      const edge = (d) => side * (cliff ? width(d) + 5 : 44);
      const outer = side * 180;
      const back = cliff ? -90 : 45 + 36 * Math.sin(d / 52 + side);
      props.face(
        [[edge(d), vertex(edge(d), d) - .15, -d], [outer, base(d) + back, -d], [
          outer,
          base(d + 1) + (cliff ? -90 : 45 + 36 * Math.sin((d + 1) / 52 + side)),
          -d - 1,
        ], [edge(d + 1), vertex(edge(d + 1), d + 1) - .15, -d - 1]],
        ice,
        [0, 1, 0],
      );
      if (d % 10 === 0) {
        const x = side * width(d), y = snow(x, d);
        props.box(x, y + .89, -d, .16, 2.3, .16, 0, dark);
        props.box(x, y + 1.72, -d, .22, .69, .22, 0, warm);
      }
      if (cliff) continue;
      const village = d > 1710 || d > 540 && d < 680;
      if (village && d % 23 === 0) {
        cabin(props, side * (width(d) + 7), base(d) + 4, -d, 7 + rand(d) * 6);
      }
      if (rand(d + side * .3) < (village ? .78 : .36)) continue;
      const x = side * (width(d) + 2.4 + rand(d * side + 53) * 8);
      const h = 4 + rand(d + 12) * 10, y = snow(x, d) - 1.5;
      trees.cyl(x, y, -d, h * .04, .11, h * .58, 5, dark);
      for (let i = 0; i < 3; i++) {
        const r = h * (.24 - .048 * i), bottom = y + h * (.16 + i * .21);
        trees.cyl(x, bottom, -d, r, 0, h * .5, 7, spruce, dark);
        trees.cyl(
          x,
          bottom + h * (.035 + rand(d + i) * .1),
          -d,
          r * .87,
          0,
          h * .414,
          7,
          color(0xb0ccdc),
          ice,
        );
      }
    }
    if (d % 64 === 0) {
      props.box(-39, base(d) + 12, -d, .6, 29, .6, 0, dark);
      props.box(-39, base(d) + 26, -d, 6, .5, .5, 0, warm);
    }
    if (d % 8 === 0) {
      for (const x of [-41, -37]) {
        const Y = base(d) + 26;
        props.face(
          [[x, Y, -d], [x, Y + .11, -d], [x, base(d + 8) + 26.11, -d - 8], [
            x,
            base(d + 8) + 26,
            -d - 8,
          ]],
          dark,
          [1, 0, 0],
        );
      }
    }
  }
  return [ground, props.build(), trees.build()];
}
function peaks() {
  const b = new MeshBuilder();
  for (let i = 0; i < 36; i++) {
    const x = (i % 18 - 8.5) * 94,
      z = i < 18 ? -620 : -445,
      y = rand(i + 23) * 92 - (i < 18 ? 96 : 143);
    const end = (a) => [x + Math.cos(a) * 238, -315, z + Math.sin(a) * 99];
    for (let j = 0; j < 12; j++) {
      const a = j * Math.PI / 6, u = end(a), v = end(a + Math.PI / 6);
      const mid = (p, k) => [x * .62 + .38 * p[0], y - 21 - rand(k) * 38, z * .62 + .38 * p[2]];
      const p = mid(u, j + i), q = mid(v, (j + 1) % 12 + i);
      const shade = Math.cos(a) < 0;
      b.face([[x, y, z], p, q], shade ? color(0xadcde5) : ice, [0, 1, 0]);
      b.face([p, u, q], shade ? color(0x85a5c3) : color(0xacc5d8), [0, 1, 0]);
      b.face([u, v, q], shade ? color(0x7496b9) : color(0x96b7cf), [0, 1, 0]);
    }
  }
  return b.build();
}
function snowTexture(binary) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  if (binary) {
    c.font = 'bold 31px monospace';
    c.fillText('01', 8, 35);
  } else {
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, 'white');
    g.addColorStop(.58, '#ffffffae');
    g.addColorStop(1, '#ffffff00');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }
  return new T.CanvasTexture(canvas);
}
function label(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 96;
  const c = canvas.getContext('2d');
  c.fillStyle = '#122b46';
  c.fillRect(0, 0, 1024, 96);
  c.fillStyle = '#ff662c';
  for (const x of [0, 26, 974, 1000]) c.fillRect(x, 0, 16, 96);
  c.fillStyle = 'white';
  c.font = '900 italic 64px sans-serif';
  c.textAlign = 'center';
  c.fillText(text, 512, 71, 880);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
const palettes = {
  signature: ['#3a92ce', '#ffe9c7', '#ffffff', '#ffffff', '#ff662c', '#00e1e6'],
  night: ['#10214b', '#df9eb0', '#8baff2', '#6581ad', '#ff752c', '#51faff'],
  retro: ['#5120a1', '#ff9970', '#ffa6ef', '#a873dc', '#ff457c', '#32ffff'],
  christmas: ['#083c4e', '#fff2b6', '#c7edeb', '#94bcc9', '#ed233d', '#fbd24c'],
  rain: ['#001419', '#16564c', '#398679', '#398679', '#21fc94', '#f5ff9f'],
};
export class Mountain {
  constructor(gr, options) {
    this.gr = gr;
    this.options = options;
    const { scene } = gr;
    const add = (obj) => {
      scene.add(obj);
      return obj;
    };
    this.sky = document.createElement('canvas');
    this.sky.width = 512;
    this.sky.height = 512;
    this.background = new T.CanvasTexture(this.sky);
    this.background.colorSpace = T.SRGBColorSpace;
    scene.background = this.background;
    scene.fog = new T.Fog(0xc4e7ef, 70, 390);
    this.light = add(new T.DirectionalLight(0xffedce, 1.64));
    add(this.light.target);
    this.light.shadow.mapSize.set(1024, 1024);
    Object.assign(this.light.shadow.camera, {
      left: -16,
      right: 16,
      top: 16,
      bottom: -16,
      near: 1,
      far: 90,
    });
    this.light.shadow.normalBias = .035;
    add(new T.HemisphereLight(0xcfeaff, 0xb7a6bb, 1.67));
    const grain = new Uint8Array(128 * 128 * 4);
    for (let i = 0; i < grain.length; i += 4) {
      const tone = 255 - Math.floor(14 * rand(i) + (i % 16 === 0 ? 5 : 0));
      grain.set([tone, tone, tone, 255], i);
    }
    const texture = new T.DataTexture(grain, 128, 128);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.generateMipmaps = true;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.magFilter = T.LinearFilter;
    texture.needsUpdate = true;
    this.land = new T.MeshLambertMaterial({ map: texture, vertexColors: true, side: T.DoubleSide });
    this.props = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
    this.ridge = add(
      new T.Mesh(
        peaks(),
        new T.MeshBasicMaterial({ fog: false, vertexColors: true, side: T.DoubleSide }),
      ),
    );
    this.chunks = [];
    for (let d = -100; d <= 2000; d += 100) {
      const meshes = chunk(d).map((g, i) => {
        if (!i) {
          const p = g.attributes.position, uv = new Float32Array(p.count * 2);
          for (let k = 0; k < p.count; k++) {
            uv[k * 2] = p.getX(k) / 9;
            uv[k * 2 + 1] = p.getZ(k) / 14;
          }
          g.setAttribute('uv', new T.BufferAttribute(uv, 2));
        }
        const m = add(new T.Mesh(g, i ? this.props : this.land));
        m.receiveShadow = i === 0;
        return m;
      });
      this.chunks.push({ d, meshes });
    }
    this.signs = gates.map(([d, x, w], i) => {
      const b = new MeshBuilder(), y = base(d);
      for (const k of [-1, 1]) {
        b.box(x + k * w, y + 4, -d, .56, 12, .56, 0, warm);
        b.box(x + k * (w + .91), y + 5, -d, 1.55, 8, .16, 0, dark);
        for (let j = 1; j <= 3; j++) {
          b.box(x + k * (w + .91), y + 1 + j * 1.1, -d, 1.65, .45, .24, 0, ice);
        }
      }
      const group = add(new T.Group());
      group.add(new T.Mesh(b.build(), this.props));
      const m = new T.Mesh(
        new T.PlaneGeometry(w * 2, 2.95),
        new T.MeshBasicMaterial({
          map: label(i === 4 ? 'FINISH' : 'GATE  0' + (i + 1) + '   /   +' + gates[i + 1][3] + 's'),
        }),
      );
      m.position.set(x, y + 8.7, -d);
      group.add(m);
      return group;
    });
    const lift = new MeshBuilder();
    lift.box(0, 0, 0, 3, 2.5, 3, 0, warm);
    lift.box(0, .29, 0, 3.12, 1.25, 3.12, 0, dark);
    lift.box(0, 1.32, 0, 3.16, .21, 3.16, 0, ice);
    lift.box(0, 2, 0, .16, 2.5, .16, 0, dark);
    const car = lift.build();
    this.cars = Array.from({ length: 10 }, () => add(new T.Mesh(car, this.props)));
    this.rider = new Rider(scene);
    this.shadow = add(
      new T.Mesh(
        new T.CircleGeometry(1, 16),
        new T.MeshBasicMaterial({
          color: 0x182546,
          transparent: true,
          opacity: .33,
          depthWrite: false,
        }),
      ),
    );
    this.shadow.scale.set(.48, 1.09, 1);
    const tracks = new T.BufferGeometry();
    tracks.setAttribute(
      'position',
      new T.BufferAttribute(new Float32Array(96 * 18).fill(-10000), 3),
    );
    this.tracks = add(
      new T.Mesh(
        tracks,
        new T.MeshBasicMaterial({
          color: 0x6287a4,
          opacity: .34,
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
        }),
      ),
    );
    this.tracks.frustumCulled = false;
    this.trackIndex = 0;
    this.snowTexture = snowTexture(false);
    this.binaryTexture = snowTexture(true);
    this.spray = this.particles(96, 0xffffff, .082);
    this.flakes = this.particles(780, 0xffffff, .06);
    this.t = 0;
    this.apply();
  }
  particles(count, color, size) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3).fill(-10000), 3));
    const p = new T.Points(
      g,
      new T.PointsMaterial({ color, size, transparent: true, opacity: .75, depthWrite: false }),
    );
    p.material.map = this.snowTexture;
    p.frustumCulled = false;
    this.gr.scene.add(p);
    return p;
  }
  apply() {
    const theme = SiteTheme.pageTheme(), q = this.options;
    const [top, bottom, land, peaks, coat, board] =
      palettes[theme === 'signature' && SiteTheme.isDark() ? 'night' : theme];
    const c = this.sky.getContext('2d'), g = c.createLinearGradient(0, 0, 0, 240);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 512);
    const glow = c.createRadialGradient(370, 72, 0, 370, 72, 94);
    glow.addColorStop(0, '#fff9d5ee');
    glow.addColorStop(1, '#fff9d500');
    c.fillStyle = glow;
    c.fillRect(0, 0, 512, 512);
    if (theme !== 'signature') {
      c.fillStyle = '#fffc';
      for (let i = 0; i < 100; i++) c.fillRect(rand(i) * 512, rand(i + 10) * 162, 1.1, 1.1);
    }
    this.background.needsUpdate = true;
    this.gr.scene.fog.color.set(bottom).lerp(new T.Color(peaks), .6);
    this.land.color.set(land);
    this.props.color.set(land);
    this.ridge.material.color.set(peaks);
    this.rider.colors(q.coat || coat, q.board || board);
    this.flakes.material.color.set(theme === 'rain' ? coat : 0xffffff);
    this.flakes.material.map = theme === 'rain' ? this.binaryTexture : this.snowTexture;
    this.flakes.material.size = theme === 'rain' ? .32 : .075;
    if (theme === 'rain') {
      const neon = new T.Color().setHSL(SiteTheme.rainHue() / 360, .91, .46);
      this.flakes.material.color.copy(neon);
      this.land.color.lerp(neon, .19);
    }
    this.gr.renderer.shadowMap.type = T.PCFShadowMap;
    this.light.color.set(theme === 'christmas' ? 0xffdfa7 : 0xffedce);
    this.sunIntensity = theme === 'rain' ? 1.05 : 1.64;
    this.gr.setQuality(q.graphics);
    this.gr.renderer.shadowMap.enabled = this.light.castShadow = q.shadows && q.graphics !== 'low';
    this.shadow.visible = q.shadows && q.graphics === 'low';
  }
  update(s, dt, idle) {
    const { x, d, y, air, v } = s, { camera, w, h } = this.gr, o = this.options;
    this.t += dt;
    const far = o.graphics === 'low' ? 190 : o.graphics === 'medium' ? 270 : 370;
    for (const c of this.chunks) {
      for (let i = 0; i < 3; i++) {
        c.meshes[i].visible = c.d + 100 > d - 27 && c.d < d + far - (i === 2 ? 55 : 0);
      }
    }
    this.signs.forEach((g, i) => g.visible = s.mode === 'time' || i === 4);
    this.ridge.position.set(x * .84, base(d), -d);
    for (const [i, m] of this.cars.entries()) {
      const t = this.t * (i < 5 ? 4 : -4) + (i % 5) * 76;
      const pos = d - 40 + ((t - d + 40) % 380 + 380) % 380;
      m.position.set(i < 5 ? -41 : -37, base(pos) + 23, -pos);
      m.rotation.z = .065 * Math.sin(this.t + i);
    }
    this.rider.pose(s, dt, idle);
    this.light.intensity = this.sunIntensity + .13 * Math.sin(d / 58);
    const ground = snow(x, d), height = Math.max(0, y - ground);
    this.light.position.set(x + 16, y + 31, 12 - d);
    this.light.target.position.set(x, y, -d);
    this.shadow.position.set(x, ground + .08, -d);
    this.shadow.rotation.x = -Math.PI / 2 + Math.atan((snow(x, d + 1) - snow(x, d - 1)) / 2);
    this.shadow.material.opacity = .36 / (1 + height * .17);
    const move = o.motion ? 1 : 0;
    const fov = (w < h ? 69 : 56) + move * clamp((v - 10) / 27) * 6;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    const distance = o.camera + clamp(height * .26, 0, 3.5) * move;
    const targetX = x - s.vx * .065 * move;
    const targetY = Math.max(y + distance * .68 + height * .14, snow(x, d - distance) + 1.75);
    const a = idle || !this.last || Math.abs(this.last - d) > 5 ? 1 : 1 - Math.exp(-dt * 14);
    camera.position.x += (targetX - camera.position.x) * a;
    camera.position.y += (targetY - camera.position.y) * a;
    camera.position.y = Math.max(camera.position.y, snow(x, d - distance) + 1.4);
    camera.position.z = distance - d;
    camera.lookAt(x + s.vx * .12 * move, y - 2.55 - height * .43, -d - 14);
    this.last = d;
    const tracks = this.tracks.geometry.attributes.position;
    if (d < 2) tracks.array.fill(-10000);
    if (!idle && !air && this.trackD != null && d > this.trackD && d - this.trackD < 3) {
      const n = (this.trackIndex++ % 96) * 6;
      for (let i = 0; i < 6; i++) {
        const last = i === 0 || i === 1 || i === 3;
        const tx = (last ? this.trackX : x) + ([0, 2, 4].includes(i) ? -.097 : .097);
        const td = last ? this.trackD : d;
        tracks.setXYZ(n + i, tx, snow(tx, td) + .042, -td);
      }
      tracks.needsUpdate = true;
    }
    this.trackD = air ? null : d;
    this.trackX = x;
    const spray = this.spray.geometry.attributes.position;
    const n = air || idle ? 0 : Math.floor((.13 + Math.abs(s.edge)) * 78 * o.density);
    this.spray.geometry.setDrawRange(0, n);
    for (let i = 0; i < n; i++) {
      const t = (rand(i) + this.t * 2.8) % 1;
      spray.setXYZ(
        i,
        x + (.5 - rand(i + 21) - s.edge) * t * 1.65,
        y + .08 + t * rand(i + 13) * 1.25,
        -d + 1 + t * 2.7,
      );
    }
    spray.needsUpdate = true;
    const flakes = this.flakes.geometry.attributes.position;
    const count = Math.floor((far + 95) * o.density);
    this.flakes.geometry.setDrawRange(0, count);
    for (let i = 0; i < count; i++) {
      const t = (rand(i) * 48 + d + this.t) % 48;
      flakes.setXYZ(
        i,
        (rand(i + 57) - .5) * 80,
        base(d) + (rand(i + 119) * 24 - this.t * 1.75 % 24 + 24) % 24 - 7,
        -d - 41 + t,
      );
    }
    flakes.needsUpdate = true;
  }
  dispose() {
    this.snowTexture.dispose();
    this.binaryTexture.dispose();
    this.land.map.dispose();
    this.background.dispose();
    for (const g of this.signs) g.children[1].material.map.dispose();
    this.light.shadow.dispose();
    this.gr.dispose();
  }
}
