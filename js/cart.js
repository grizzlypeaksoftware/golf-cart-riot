import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GROUP, LIGHT } from './physics.js';
import { buildCart, buildWheel, cyl, mat, CART_RIDE, WHEEL_RADIUS, WHEEL_POS } from './models.js';

const MASS = 220;
const MAX_SPEED = 17; // m/s, about 60 km/h. It is a very keen golf cart.
const MAX_REVERSE = 6;
const ENGINE_FORCE = 1250;
const BRAKE = 14;
const TURBO_FORCE = 2700; // rocket thrust, straight through the bodywork
const TURBO_SPEED = 30; // m/s the rockets top out at
const TURBO_BURN = 0.4; // tank fractions per second
const TURBO_REFILL = 0.14;
const CRASH_SPEED = 4.6; // effective impact speed that throws the dummy
const CRASH_DV = 4.2; // or this much velocity lost in a single physics step

const tmpV = new CANNON.Vec3();
const FWD = new CANNON.Vec3(0, 0, -1);
const UP = new CANNON.Vec3(0, 1, 0);

export class Cart {
  constructor(physics, scene, start) {
    this.world = physics.world;
    this.start = start; // {x, z, yaw}
    this.maxSpeed = MAX_SPEED;

    const body = new CANNON.Body({
      mass: MASS,
      material: physics.materials.cart,
      collisionFilterGroup: GROUP.CART,
      allowSleep: false,
      angularDamping: 0.25,
      linearDamping: 0.01,
    });
    // Bodywork. The nose is two overlapping shapes: a square one for solid
    // things, and a sloping one that only light props feel, so boxes and cones
    // ride up over the bonnet instead of wedging underneath and beaching the cart.
    body.addShape(new CANNON.Box(new CANNON.Vec3(0.6, 0.3, 0.8)), new CANNON.Vec3(0, 0.08, 0.35));
    const nose = new CANNON.Box(new CANNON.Vec3(0.6, 0.3, 0.35));
    nose.collisionFilterMask = ~LIGHT;
    body.addShape(nose, new CANNON.Vec3(0, 0.08, -0.8));
    const y0 = -0.46;
    const y1 = 0.38;
    const z0 = -1.2;
    const z1 = -0.45;
    // vertices are given about the wedge's own centre, as the library expects
    const cy = (y0 + y0 + y1) / 3;
    const cz = (z0 + z1 + z1) / 3;
    const pt = (x, y, z) => new CANNON.Vec3(x, y - cy, z - cz);
    const scoop = new CANNON.ConvexPolyhedron({
      vertices: [pt(-0.6, y0, z0), pt(-0.6, y0, z1), pt(-0.6, y1, z1), pt(0.6, y0, z0), pt(0.6, y0, z1), pt(0.6, y1, z1)],
      faces: [
        [0, 1, 2],
        [3, 5, 4],
        [0, 3, 4, 1],
        [1, 4, 5, 2],
        [0, 2, 5, 3],
      ],
    });
    scoop.collisionFilterMask = LIGHT;
    body.addShape(scoop, new CANNON.Vec3(0, cy, cz));
    body.addShape(new CANNON.Box(new CANNON.Vec3(0.6, 0.46, 0.85)), new CANNON.Vec3(0, 0.9, 0.03));
    this.body = body;

    const vehicle = new CANNON.RaycastVehicle({
      chassisBody: body,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });
    const opt = {
      radius: WHEEL_RADIUS,
      directionLocal: new CANNON.Vec3(0, -1, 0),
      axleLocal: new CANNON.Vec3(-1, 0, 0),
      suspensionStiffness: 45,
      suspensionRestLength: 0.32,
      maxSuspensionTravel: 0.28,
      dampingRelaxation: 2.8,
      dampingCompression: 4.4,
      maxSuspensionForce: 100000,
      frictionSlip: 2.4,
      rollInfluence: 0.06,
      customSlidingRotationalSpeed: -30,
      useCustomSlidingRotationalSpeed: true,
      chassisConnectionPointLocal: new CANNON.Vec3(),
    };
    for (const [x, z] of WHEEL_POS) {
      opt.chassisConnectionPointLocal.set(x, 0, z);
      opt.frictionSlip = z < 0 ? 2.6 : 2.2; // a touch of oversteer
      vehicle.addWheel(opt);
    }
    vehicle.addToWorld(this.world);
    // Wheels only ride on the ground and solid scenery (ramps, planters).
    // Loose props are shoved by the bodywork instead of being driven up onto.
    const world = this.world;
    const rayOpts = { collisionFilterMask: GROUP.GROUND | GROUP.STATIC, skipBackfaces: true };
    vehicle.world = { rayTest: (from, to, result) => world.raycastClosest(from, to, rayOpts, result) };
    this.vehicle = vehicle;

    this.group = buildCart(0xf2f0e6, false);
    scene.add(this.group);
    this.wheels = WHEEL_POS.map(() => {
      const w = buildWheel();
      scene.add(w);
      return w;
    });

    // two rocket bottles strapped to the back, with flames for when they are lit
    const bottle = mat(0xd8262c, { roughness: 0.35, metalness: 0.3 });
    const nozzle = mat(0x2a2a2e, { roughness: 0.4, metalness: 0.6 });
    this.flames = [];
    for (const x of [-0.3, 0.3]) {
      const b = cyl(0.11, 0.11, 0.62, bottle, x, 0.36, 0.88, 12);
      b.rotation.x = Math.PI / 2;
      this.group.add(b);
      const n = cyl(0.07, 0.12, 0.14, nozzle, x, 0.36, 1.24, 12);
      n.rotation.x = Math.PI / 2;
      this.group.add(n);
      const flame = new THREE.Group();
      const outer = new THREE.Mesh(
        new THREE.ConeGeometry(0.13, 1, 10).rotateX(Math.PI / 2).translate(0, 0, 0.5),
        new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      const core = new THREE.Mesh(
        new THREE.ConeGeometry(0.07, 0.6, 10).rotateX(Math.PI / 2).translate(0, 0, 0.3),
        new THREE.MeshBasicMaterial({ color: 0xfff3a8, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      flame.add(outer, core);
      flame.position.set(x, 0.36, 1.3);
      flame.visible = false;
      this.group.add(flame);
      this.flames.push(flame);
    }

    this.turbo = 1; // tank, 0..1
    this.boosting = false;
    this.steer = 0;
    this.speed = 0; // signed forward speed
    this.skid = 0;
    this.grounded = 4;
    this.throttle = 0;
    this.armed = false;
    this.pendingCrash = null;
    this.flipTime = 0;
    this.prevVel = new CANNON.Vec3();
    this.onHit = null; // (impactSpeed, otherBody)

    body.addEventListener('collide', (e) => {
      const other = e.body;
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      const isStatic = other.mass === 0;
      const eff = v * (isStatic ? 1 : Math.min(1, (2 * other.mass) / (other.mass + MASS)));
      if (this.onHit) this.onHit(v, other, eff);
      if (this.armed && eff > CRASH_SPEED) this.flagCrash(eff, 'impact');
    });

    this.reset();
  }

  flagCrash(speed, kind) {
    if (this.pendingCrash) return;
    // Use whichever is faster: the velocity now or just before the hit.
    const v = this.body.velocity.lengthSquared() > this.prevVel.lengthSquared() ? this.body.velocity : this.prevVel;
    this.pendingCrash = { speed, kind, velocity: new THREE.Vector3(v.x, v.y, v.z) };
  }

  reset() {
    const b = this.body;
    b.position.set(this.start.x, CART_RIDE + 0.03, this.start.z);
    b.quaternion.setFromEuler(0, this.start.yaw, 0);
    b.velocity.setZero();
    b.angularVelocity.setZero();
    b.force.setZero();
    b.torque.setZero();
    this.prevVel.setZero();
    this.steer = 0;
    this.flipTime = 0;
    this.stuckTime = 0;
    this.turbo = 1;
    this.boosting = false;
    this.pendingCrash = null;
    this.armed = false;
    for (let i = 0; i < 4; i++) {
      this.vehicle.applyEngineForce(0, i);
      this.vehicle.setBrake(0, i);
      this.vehicle.setSteeringValue(0, i);
    }
    this.sync();
  }

  // input: {throttle: -1..1, steer: -1..1 (positive = right)} or null when nobody is driving
  preStep(input, dt) {
    const v = this.vehicle;
    const b = this.body;
    b.quaternion.vmult(FWD, tmpV);
    const speed = b.velocity.dot(tmpV);
    this.speed = speed;

    let engine = 0;
    let brake = 0.25;
    let steerTarget = 0;
    this.throttle = 0;
    if (input) {
      if (input.throttle > 0) {
        engine = ENGINE_FORCE * Math.max(0, 1 - Math.max(0, speed) / MAX_SPEED);
        if (speed < -0.5) brake = BRAKE;
        else brake = 0;
        this.throttle = 1;
      } else if (input.throttle < 0) {
        if (speed > 1) brake = BRAKE;
        else {
          engine = -ENGINE_FORCE * 0.7 * Math.max(0, 1 - Math.max(0, -speed) / MAX_REVERSE);
          brake = 0;
          this.throttle = 0.6;
        }
      }
      const limit = 0.55 - 0.33 * Math.min(1, Math.abs(speed) / MAX_SPEED);
      steerTarget = -input.steer * limit;
    } else {
      brake = 3; // nobody at the wheel: roll to a stop
    }
    const rate = (steerTarget === 0 ? 3.2 : 2.2) * dt;
    this.steer += Math.max(-rate, Math.min(rate, steerTarget - this.steer));

    // Turbo: rockets push on the body itself, so they work in the air too.
    this.boosting = false;
    if (input && input.turbo && this.turbo > 0) {
      this.turbo = Math.max(0, this.turbo - TURBO_BURN * dt);
      this.boosting = true;
      b.quaternion.vmult(FWD, tmpV);
      const thrust = TURBO_FORCE * Math.max(0, 1 - Math.max(0, speed) / TURBO_SPEED);
      b.applyForce(tmpV.scale(thrust, tmpV));
    } else if (!input || !input.turbo) {
      this.turbo = Math.min(1, this.turbo + TURBO_REFILL * dt);
    }

    // Beached on wreckage with the wheels in the air: scrabble free rather
    // than leave the player stranded.
    if (input && input.throttle !== 0 && Math.abs(speed) < 1.5 && this.grounded < 4) {
      this.stuckTime += dt;
      if (this.stuckTime > 0.35) {
        b.quaternion.vmult(FWD, tmpV);
        tmpV.y = 0;
        tmpV.normalize();
        const push = input.throttle * 3200;
        b.applyForce(tmpV.scale(push, tmpV));
        b.angularVelocity.y += -input.steer * 1.2 * dt;
      }
    } else {
      this.stuckTime = 0;
    }

    v.setSteeringValue(this.steer, 0);
    v.setSteeringValue(this.steer, 1);
    v.applyEngineForce(engine, 2);
    v.applyEngineForce(engine, 3);
    for (let i = 0; i < 4; i++) v.setBrake(i < 2 ? brake * 0.6 : brake, i);
  }

  postStep(dt) {
    const b = this.body;
    if (this.armed) {
      const dv = b.velocity.distanceTo(this.prevVel);
      if (dv > CRASH_DV) this.flagCrash(dv, 'impact');
      b.quaternion.vmult(UP, tmpV);
      if (tmpV.y < 0.3) {
        this.flipTime += dt;
        if (this.flipTime > 0.45) this.flagCrash(3, 'tip');
      } else {
        this.flipTime = 0;
      }
    }
    this.prevVel.copy(b.velocity);
    // read wheel state here: updating the wheel transforms for drawing clears it
    let sliding = 0;
    let grounded = 0;
    for (const w of this.vehicle.wheelInfos) {
      if (w.isInContact) {
        grounded++;
        if (w.sliding) sliding++;
      }
    }
    this.grounded = grounded;
    this.skid = Math.abs(this.speed) > 3 ? sliding / 4 : 0;
  }

  sync() {
    const b = this.body;
    this.group.position.copy(b.position);
    this.group.quaternion.copy(b.quaternion);
    for (const f of this.flames) {
      f.visible = this.boosting;
      if (this.boosting) f.scale.set(1, 1, 0.8 + Math.random() * 0.7);
    }
    for (let i = 0; i < 4; i++) {
      this.vehicle.updateWheelTransform(i);
      const t = this.vehicle.wheelInfos[i].worldTransform;
      this.wheels[i].position.copy(t.position);
      this.wheels[i].quaternion.copy(t.quaternion);
    }
  }

  get wheelsOnGround() {
    return this.grounded;
  }
}
