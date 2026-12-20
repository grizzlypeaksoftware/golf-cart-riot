// Records the last few seconds of the run so the crash can be played back in
// slow motion from the side.
import * as THREE from 'three';

const MAX_FRAMES = 700;
const BEFORE = 0.9; // seconds of run-up shown before the impact
const AFTER = 2.0; // seconds shown after it (longer if the dummy is still in the air)
export const RECORD_AFTER = 3.6; // keep recording this long after the crash

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const cartPos = new THREE.Vector3();
const cartQuat = new THREE.Quaternion();

export class Replay {
  constructor(cart, dummy, lot) {
    this.cart = cart;
    this.dummy = dummy;
    this.props = lot.props;
    this.partNames = Object.keys(dummy.parts);
    // layout of one frame: time, boosting, flying, then pos+quat for the cart,
    // its four wheels, each dummy part and every prop
    this.oCart = 3;
    this.oWheels = this.oCart + 7;
    this.oDummy = this.oWheels + 4 * 7;
    this.oProps = this.oDummy + this.partNames.length * 7;
    this.stride = this.oProps + this.props.length * 7;
    this.frames = [];
    this.pool = [];
    this.clear();
  }

  clear() {
    while (this.frames.length) this.pool.push(this.frames.pop());
    this.crashT = null;
    this.landT = null;
    this.playing = false;
  }

  write(f, o, obj) {
    const p = obj.position;
    const q = obj.quaternion;
    f[o] = p.x;
    f[o + 1] = p.y;
    f[o + 2] = p.z;
    f[o + 3] = q.x;
    f[o + 4] = q.y;
    f[o + 5] = q.z;
    f[o + 6] = q.w;
  }

  record(t) {
    const last = this.frames[this.frames.length - 1];
    if (last && t - last[0] < 1 / 240) return;
    let f;
    if (this.frames.length >= MAX_FRAMES) f = this.frames.shift();
    else f = this.pool.pop() || new Float32Array(this.stride);
    f[0] = t;
    f[1] = this.cart.boosting ? 1 : 0;
    f[2] = this.dummy.flying ? 1 : 0;
    this.write(f, this.oCart, this.cart.group);
    for (let i = 0; i < 4; i++) this.write(f, this.oWheels + i * 7, this.cart.wheels[i]);
    if (this.dummy.flying) {
      this.partNames.forEach((n, i) => this.write(f, this.oDummy + i * 7, this.dummy.parts[n].mesh));
    }
    for (let i = 0; i < this.props.length; i++) this.write(f, this.oProps + i * 7, this.props[i].mesh);
    this.frames.push(f);
  }

  // Start playback. Returns false if there is nothing worth showing.
  start() {
    if (this.crashT === null || this.frames.length < 10) return false;
    const first = this.frames[0][0];
    const last = this.frames[this.frames.length - 1][0];
    this.t0 = Math.max(first, this.crashT - BEFORE);
    let end = this.crashT + AFTER;
    if (this.landT !== null) end = Math.max(end, this.landT + 0.7);
    this.t1 = Math.min(last, end);
    if (this.t1 - this.t0 < 0.5) return false;
    this.t = this.t0;
    this.index = 0;
    this.playing = true;
    return true;
  }

  // Slowest right at the moment of impact.
  rate() {
    const d = this.t - this.crashT;
    if (d > -0.2 && d < 0.3) return 0.22;
    return d < 0 ? 0.6 : 0.5;
  }

  // Advance and pose everything. Returns true when the replay has finished.
  update(dt) {
    const prev = this.t;
    this.t = Math.min(this.t1, this.t + dt * this.rate());
    this.crossedCrash = prev < this.crashT && this.t >= this.crashT;
    this.crossedLand = this.landT !== null && prev < this.landT && this.t >= this.landT;
    this.apply(this.t);
    return this.t >= this.t1;
  }

  read(a, b, k, o, obj) {
    obj.position.set(a[o] + (b[o] - a[o]) * k, a[o + 1] + (b[o + 1] - a[o + 1]) * k, a[o + 2] + (b[o + 2] - a[o + 2]) * k);
    qa.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]);
    qb.set(b[o + 3], b[o + 4], b[o + 5], b[o + 6]);
    obj.quaternion.slerpQuaternions(qa, qb, k);
  }

  apply(t) {
    const fr = this.frames;
    while (this.index < fr.length - 2 && fr[this.index + 1][0] <= t) this.index++;
    const a = fr[this.index];
    const b = fr[Math.min(this.index + 1, fr.length - 1)];
    const span = b[0] - a[0];
    const k = span > 0 ? Math.max(0, Math.min(1, (t - a[0]) / span)) : 0;

    const cart = this.cart;
    this.read(a, b, k, this.oCart, cart.group);
    for (let i = 0; i < 4; i++) this.read(a, b, k, this.oWheels + i * 7, cart.wheels[i]);
    for (const fl of cart.flames) {
      fl.visible = a[1] > 0;
      if (fl.visible) fl.scale.set(1, 1, 0.8 + Math.random() * 0.7);
    }

    const flying = a[2] > 0 && b[2] > 0;
    cartPos.copy(cart.group.position);
    cartQuat.copy(cart.group.quaternion);
    this.partNames.forEach((n, i) => {
      const p = this.dummy.parts[n];
      if (flying) {
        this.read(a, b, k, this.oDummy + i * 7, p.mesh);
      } else {
        // still in the seat: ride along with the cart
        p.mesh.position.copy(p.seatPos).applyQuaternion(cartQuat).add(cartPos);
        p.mesh.quaternion.copy(cartQuat).multiply(p.seatQuat);
      }
    });
    for (let i = 0; i < this.props.length; i++) this.read(a, b, k, this.oProps + i * 7, this.props[i].mesh);
  }
}
