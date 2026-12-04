/* Traffic meshes adapt the shared seeded simulation; geometry and paint never affect its RNG. */
import * as THREE from '../../vendor/three.module.js';
import { TrafficSimulation } from '../simulation/TrafficSimulation.js';
import { mulberry32 } from './MathUtils.js?v=driving-replay-1';
const COLORS = [0xc0392b, 0x2c5fa8, 0xe0b020, 0xf2f2f2, 0x2b2d31, 0x7a838c, 0x2f8f5b, 0xd9702a, 0x8e5aa8, 0x9aa5b1];
const TRUCK_COLORS = [0xf2f2f2, 0xd9702a, 0x2c5fa8, 0x2f8f5b, 0x9aa5b1];
export class TrafficSystem extends TrafficSimulation {
  constructor(scene, assets, road, opts) {
    super(opts);
    this.assets = assets;
    this.road = road;
    this._tmp = {};
    for (const car of this.cars) {
      const mesh = new THREE.Mesh(assets.carGeometry('sedan', 0xffffff), assets.material);
      mesh.visible = false;
      mesh.rotation.order = 'YXZ';
      mesh.frustumCulled = true;
      scene.add(mesh);
      car.mesh = mesh;
    }
  }
  reset() {
    super.reset();
    for (const car of this.cars) if (car.mesh) car.mesh.visible = false;
  }
  _place(car) {
    if (car.mesh.userData.appearance !== car.appearance || car.mesh.userData.seed !== this.seed) {
      const colors = car.type === 'truck' ? TRUCK_COLORS : COLORS;
      const random = mulberry32((this.seed ^ car.appearance ^ 0x4f1bbcdc) >>> 0);
      car.mesh.geometry = this.assets.carGeometry(car.type, colors[Math.floor(random() * colors.length)]);
      car.mesh.userData.appearance = car.appearance;
      car.mesh.userData.seed = this.seed;
    }
    car.mesh.visible = true;
    const p = this.road.at(car.s, this._tmp);
    car.mesh.position.set(p.x + p.rx * car.d, p.y + .02, p.z + p.rz * car.d);
    car.mesh.rotation.set(-Math.atan(p.slope), p.h, 0);
  }
  update(...args) {
    super.update(...args);
    for (const car of this.cars) if (!car.active) car.mesh.visible = false;
  }
  render() {
    for (const car of this.cars) {
      car.mesh.visible = car.active;
      if (car.active) this._place(car);
    }
  }
  dispose(scene) {
    this.cars.forEach((car) => scene.remove(car.mesh));
    this.cars = [];
  }
}
