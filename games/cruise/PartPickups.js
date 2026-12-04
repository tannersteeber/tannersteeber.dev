/* A small, bounded pool of original car-part collectibles, placed in road coordinates. */
import * as THREE from '../vendor/three.module.js';
import { color, MeshBuilder } from '../shared/engine/MeshBuilder.js';
import { PickupSimulation } from '../shared/simulation/PickupSimulation.js';

function append(b, geometry, tint) {
  const p = geometry.attributes.position, n = geometry.attributes.normal, start = b.n;
  for (let i = 0; i < p.count; i++) {
    b.vert(p.getX(i), p.getY(i), p.getZ(i), tint, n.getX(i), n.getY(i), n.getZ(i));
  }
  const indices = geometry.index;
  for (let i = 0; i < (indices ? indices.count : p.count); i += 3) {
    b.tri(...[0, 1, 2].map((j) => start + (indices ? indices.getX(i + j) : i + j)));
  }
  geometry.dispose();
}
function models() {
  const steel = color(0xc6d2df), dark = color(0x344355), light = color(0xe8edf4);
  const piston = new MeshBuilder();
  piston.cyl(0, 0.12, 0, .29, .29, .42, 16, steel, light, { cap: true });
  for (const y of [.38, .47]) {
    append(
      piston,
      new THREE.TorusGeometry(.291, .018, 5, 20).rotateX(Math.PI / 2).translate(0, y, 0),
      dark,
    );
  }
  piston.box(0, -.16, 0, .13, .56, .14, 0, steel);
  append(piston, new THREE.TorusGeometry(.15, .05, 6, 16).translate(0, -.49, 0), light);
  const rotor = new MeshBuilder();
  append(rotor, new THREE.RingGeometry(.2, .55, 24).translate(0, 0, .055), steel);
  append(rotor, new THREE.RingGeometry(.2, .55, 24).rotateY(Math.PI).translate(0, 0, -.055), steel);
  append(rotor, new THREE.TorusGeometry(.53, .04, 6, 24), light);
  append(rotor, new THREE.CylinderGeometry(.21, .21, .18, 12).rotateX(Math.PI / 2), dark);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    rotor.box(Math.cos(a) * .39, Math.sin(a) * .39, .06, .045, .13, .018, 0, dark);
  }
  return [piston.build(), rotor.build()];
}

export class PartPickups extends PickupSimulation {
  constructor(scene, road, seed, palette, onCollect) {
    super(seed, onCollect);
    this.scene = scene;
    this.road = road;
    this.seed = seed;
    this.onCollect = onCollect;
    this.geometry = models();
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.haloMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: .65,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.haloGeometry = new THREE.RingGeometry(.62, .71, 24);
    this.items = this.items.map((item) => {
      const mesh = new THREE.Mesh(this.geometry[0], this.material);
      const halo = new THREE.Mesh(this.haloGeometry, this.haloMaterial);
      halo.rotation.x = -Math.PI / 2;
      mesh.visible = halo.visible = false;
      scene.add(mesh, halo);
      return Object.assign(item, { mesh, halo });
    });
    this.sample = {};
    this.setPalette(palette);
    this.reset(0);
  }
  setPalette(palette) {
    this.haloMaterial.color.copy(palette.accent);
    this.material.emissive.copy(palette.accent).multiplyScalar(.12);
  }
  reset(view) {
    super.reset(view);
    this.time = 0;
    if (this.geometry) this.render();
  }
  update(dt, vehicle, collect, view) {
    this.time += dt;
    this.advance(vehicle, collect, view);
    this.render();
  }
  render() {
    for (const item of this.items) {
      item.mesh.visible = item.halo.visible = item.active;
      if (item.active) item.mesh.geometry = this.geometry[item.type];
    }
    for (const item of this.items) {
      if (!item.active) continue;
      const p = this.road.at(item.s, this.sample), x = p.x + p.rx * item.d, z = p.z + p.rz * item.d;
      item.mesh.position.set(x, p.y + .95 + Math.sin(this.time * 2 + item.s) * .12, z);
      item.mesh.rotation.y = this.time * .85 + item.s;
      item.halo.position.set(x, p.y + .075, z);
    }
  }
  dispose() {
    for (const item of this.items) this.scene.remove(item.mesh, item.halo);
    this.geometry.forEach((g) => g.dispose());
    this.haloGeometry.dispose();
    this.material.dispose();
    this.haloMaterial.dispose();
  }
}
