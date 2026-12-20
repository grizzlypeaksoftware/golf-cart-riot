import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GROUP } from './physics.js';
import { buildDummyPart, STEERING } from './models.js';

// Part sizes are [width, height (along the bone), depth]. Local +y runs up
// the bone and -z is the dummy's front.
const PARTS = {
  pelvis: { size: [0.3, 0.18, 0.18], mass: 6 },
  torso: { size: [0.34, 0.38, 0.2], mass: 10 },
  head: { size: [0.26, 0.26, 0.26], mass: 3, sphere: true },
  upperArmL: { size: [0.09, 0.28, 0.09], mass: 1.5 },
  upperArmR: { size: [0.09, 0.28, 0.09], mass: 1.5 },
  lowerArmL: { size: [0.08, 0.3, 0.08], mass: 1.2 },
  lowerArmR: { size: [0.08, 0.3, 0.08], mass: 1.2 },
  upperLegL: { size: [0.12, 0.38, 0.12], mass: 4 },
  upperLegR: { size: [0.12, 0.38, 0.12], mass: 4 },
  lowerLegL: { size: [0.1, 0.42, 0.1], mass: 3 },
  lowerLegR: { size: [0.1, 0.42, 0.1], mass: 3 },
};

// Joints: [parent, child, pivot in parent, pivot in child, cone angle, twist angle]
const JOINTS = [
  ['pelvis', 'torso', [0, 0.1, 0], [0, -0.2, 0], 0.5, 0.4],
  ['torso', 'head', [0, 0.21, 0], [0, -0.16, 0], 0.7, 0.6],
  ['torso', 'upperArmL', [-0.225, 0.14, 0], [0, 0.15, 0], 2.3, 1.2],
  ['torso', 'upperArmR', [0.225, 0.14, 0], [0, 0.15, 0], 2.3, 1.2],
  ['upperArmL', 'lowerArmL', [0, -0.15, 0], [0, 0.16, 0], 1.9, 0.5],
  ['upperArmR', 'lowerArmR', [0, -0.15, 0], [0, 0.16, 0], 1.9, 0.5],
  ['pelvis', 'upperLegL', [-0.09, -0.1, 0], [0, 0.2, 0], 1.85, 0.5],
  ['pelvis', 'upperLegR', [0.09, -0.1, 0], [0, 0.2, 0], 1.85, 0.5],
  ['upperLegL', 'lowerLegL', [0, -0.2, 0], [0, 0.22, 0], 1.9, 0.3],
  ['upperLegR', 'lowerLegR', [0, -0.2, 0], [0, 0.22, 0], 1.9, 0.3],
];

// Seated pose: rotation about x for each part (positive tips the top of the
// bone backwards), relative to the cart.
const SEAT = new THREE.Vector3(-0.28, 0.39, 0.32);
const POSE = {
  pelvis: 0.06,
  torso: 0.1,
  head: 0,
  upperArmL: 0.95,
  upperArmR: 0.95,
  lowerArmL: 1.5,
  lowerArmR: 1.5,
  upperLegL: 1.48,
  upperLegR: 1.48,
  lowerLegL: 0.5,
  lowerLegR: 0.5,
};

const REST_SPEED = 0.45;
const REST_TIME = 1.1;
const MAX_FLIGHT = 16;

export class Dummy {
  constructor(physics, scene, cart) {
    this.world = physics.world;
    this.material = physics.materials.dummy;
    this.scene = scene;
    this.cart = cart;
    this.parts = {};
    this.bodies = [];
    this.constraints = [];
    this.flying = false;
    this.onThud = null; // (impactSpeed, position)

    // solve the seated pose by walking the joint chain out from the pelvis
    const X = new THREE.Vector3(1, 0, 0);
    for (const name in PARTS) {
      const p = { name, ...PARTS[name], mesh: buildDummyPart(name, PARTS[name].size), body: null };
      p.seatQuat = new THREE.Quaternion().setFromAxisAngle(X, POSE[name]);
      p.seatPos = new THREE.Vector3();
      this.parts[name] = p;
    }
    this.parts.pelvis.seatPos.copy(SEAT);
    const solveChain = () => {
      for (const [a, b, pa, pb] of JOINTS) {
        const A = this.parts[a];
        const B = this.parts[b];
        B.seatPos
          .copy(A.seatPos)
          .add(new THREE.Vector3(...pa).applyQuaternion(A.seatQuat))
          .sub(new THREE.Vector3(...pb).applyQuaternion(B.seatQuat));
      }
    };
    solveChain();

    // Arms: two-bone IK from each shoulder to a grip on the steering wheel rim.
    const torso = this.parts.torso;
    const Y = new THREE.Vector3(0, 1, 0);
    const upperLen = 0.3; // shoulder pivot to elbow pivot
    const lowerLen = 0.37; // elbow pivot to the middle of the hand
    for (const [suffix, sx] of [['L', -1], ['R', 1]]) {
      const shoulder = new THREE.Vector3(sx * 0.225, 0.14, 0).applyQuaternion(torso.seatQuat).add(torso.seatPos);
      const grip = new THREE.Vector3(STEERING.x + sx * STEERING.r, STEERING.y, STEERING.z);
      const reach = grip.clone().sub(shoulder);
      const d = Math.min(reach.length(), upperLen + lowerLen - 0.002);
      const dir = reach.normalize();
      const along = (upperLen * upperLen - lowerLen * lowerLen + d * d) / (2 * d);
      const out = Math.sqrt(Math.max(0, upperLen * upperLen - along * along));
      // elbows drop down and slightly outwards
      const pole = new THREE.Vector3(sx * 0.45, -1, 0.15);
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const elbow = shoulder.clone().addScaledVector(dir, along).addScaledVector(pole, out);
      this.parts['upperArm' + suffix].seatQuat.setFromUnitVectors(Y, shoulder.clone().sub(elbow).normalize());
      this.parts['lowerArm' + suffix].seatQuat.setFromUnitVectors(Y, elbow.clone().sub(grip).normalize());
    }
    solveChain();
    this.seat();
  }

  get torso() {
    return this.parts.torso;
  }

  // Put the dummy back in the driving seat.
  seat() {
    for (const c of this.constraints) this.world.removeConstraint(c);
    for (const b of this.bodies) this.world.removeBody(b);
    this.constraints.length = 0;
    this.bodies.length = 0;
    for (const name in this.parts) {
      const p = this.parts[name];
      p.body = null;
      this.cart.group.add(p.mesh);
      p.mesh.position.copy(p.seatPos);
      p.mesh.quaternion.copy(p.seatQuat);
    }
    this.flying = false;
  }

  // Throw the dummy out. velocity is the cart's velocity going into the crash.
  eject(velocity, kind, impact = 0) {
    if (this.flying) return;
    const cartGroup = this.cart.group;
    cartGroup.updateMatrixWorld(true);

    const speed = Math.hypot(velocity.x, velocity.z);
    const launch = new THREE.Vector3(velocity.x * 1.08, 0, velocity.z * 1.08);
    // The throw scales with how hard the hit was, so a low-speed bump tips
    // the dummy out instead of firing it into the air.
    const force = Math.max(speed, impact * 0.6);
    launch.y = Math.max(velocity.y * 0.6, 0) + (kind === 'tip' ? 3.2 : 1.2 + force * 0.55);
    if (kind === 'tip' && speed < 2) {
      // tipped over at a crawl: pop out sideways-ish so it still reads
      const side = new THREE.Vector3(0, 1, 0).applyQuaternion(cartGroup.quaternion);
      launch.x += side.x * 2.2;
      launch.z += side.z * 2.2;
    }
    // tumble head-first in the direction of travel
    const dir = speed > 0.5 ? new THREE.Vector3(velocity.x, 0, velocity.z).normalize() : new THREE.Vector3(0, 0, -1);
    const spin = new THREE.Vector3(dir.z, 0, -dir.x).multiplyScalar(0.6 + Math.min(force, 18) * 0.5);

    const torsoPos = new THREE.Vector3();
    this.parts.torso.mesh.getWorldPosition(torsoPos);
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    const r = new THREE.Vector3();

    for (const name in this.parts) {
      const p = this.parts[name];
      p.mesh.getWorldPosition(wp);
      p.mesh.getWorldQuaternion(wq);
      this.scene.attach(p.mesh);
      const [w, h, d] = p.size;
      const body = new CANNON.Body({
        mass: p.mass,
        material: this.material,
        collisionFilterGroup: GROUP.DUMMY,
        // ignore the cart for a moment so the dummy clears the roof and screen
        collisionFilterMask: GROUP.GROUND | GROUP.STATIC | GROUP.PROP,
        allowSleep: false,
        linearDamping: 0.03,
        angularDamping: 0.25,
      });
      body.addShape(p.sphere ? new CANNON.Sphere(w / 2) : new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)));
      body.position.set(wp.x, wp.y, wp.z);
      body.quaternion.set(wq.x, wq.y, wq.z, wq.w);
      r.copy(wp).sub(torsoPos);
      const v = new THREE.Vector3().crossVectors(spin, r).add(launch);
      body.velocity.set(v.x, v.y, v.z);
      body.angularVelocity.set(spin.x, spin.y, spin.z);
      body.addEventListener('collide', (e) => {
        if (!this.onThud) return;
        const s = Math.abs(e.contact.getImpactVelocityAlongNormal());
        if (s > 1.2) this.onThud(s, body.position, e.body);
      });
      p.body = body;
      this.bodies.push(body);
      this.world.addBody(body);
    }

    const Y = new CANNON.Vec3(0, 1, 0);
    for (const [a, b, pa, pb, angle, twist] of JOINTS) {
      const c = new CANNON.ConeTwistConstraint(this.parts[a].body, this.parts[b].body, {
        pivotA: new CANNON.Vec3(...pa),
        pivotB: new CANNON.Vec3(...pb),
        axisA: Y,
        axisB: Y,
        angle,
        twistAngle: twist,
        collideConnected: false,
      });
      this.constraints.push(c);
      this.world.addConstraint(c);
    }

    this.flying = true;
    this.flightTime = 0;
    this.stillTime = 0;
    this.atRest = false;
    this.cartGhost = 0.55;
    this.origin = torsoPos.clone();
    this.distance = 0;
    this.maxHeight = torsoPos.y;
    this.launchDir = dir.clone();
  }

  // Called after every physics step while in flight.
  postStep(dt) {
    if (!this.flying || this.atRest) return;
    this.flightTime += dt;

    if (this.cartGhost > 0) {
      this.cartGhost -= dt;
      if (this.cartGhost <= 0) {
        for (const b of this.bodies) b.collisionFilterMask |= GROUP.CART;
      }
    }

    // keep the solver honest
    for (const b of this.bodies) {
      const v2 = b.velocity.lengthSquared();
      if (v2 > 45 * 45) b.velocity.scale(45 / Math.sqrt(v2), b.velocity);
      const w2 = b.angularVelocity.lengthSquared();
      if (w2 > 30 * 30) b.angularVelocity.scale(30 / Math.sqrt(w2), b.angularVelocity);
    }

    const t = this.parts.torso.body;
    const dx = t.position.x - this.origin.x;
    const dz = t.position.z - this.origin.z;
    this.distance = Math.hypot(dx, dz);
    if (t.position.y > this.maxHeight) this.maxHeight = t.position.y;

    const moving =
      t.velocity.length() > REST_SPEED ||
      this.parts.pelvis.body.velocity.length() > REST_SPEED ||
      this.parts.head.body.velocity.length() > REST_SPEED * 1.6;
    if (moving) this.stillTime = 0;
    else this.stillTime += dt;
    if ((this.flightTime > 0.8 && this.stillTime > REST_TIME) || this.flightTime > MAX_FLIGHT) {
      this.atRest = true;
      this.tumbleTime = Math.max(0, this.flightTime - this.stillTime);
    }
  }

  sync() {
    if (!this.flying) return;
    for (const name in this.parts) {
      const p = this.parts[name];
      p.mesh.position.copy(p.body.position);
      p.mesh.quaternion.copy(p.body.quaternion);
    }
  }
}
