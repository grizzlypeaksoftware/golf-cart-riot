// The parking lot: scenery, solid obstacles, and everything that can be knocked over.
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GROUP, LIGHT } from './physics.js';
import * as MODELS from './models.js';
import { mat, box, texMat, canvasTexture, MATS, CART_RIDE, RAMP, STAND, BIN, TRUCK } from './models.js';

export const LOT = { minX: -48, maxX: 48, minZ: -65, maxZ: 50 };
export const START = { x: 0, z: 44, yaw: 0 };

const ROW_X = [-32, -10, 10, 32];
const bayZ = (k) => 36.5 - 3 * k; // bay centres along a row
const BAYS = 27;

const CART_COLOURS = [0x2f7dd1, 0xd8262c, 0x2fa866, 0xf08a1c, 0x7b4fc9, 0x18a7a7, 0xe8d23a, 0xd94f9a];

export function createLot(physics, scene) {
  const { world, materials, addStatic } = physics;
  const props = [];
  const groups = new Map(); // stacks that must wake together
  const hooks = { onPropHit: null, onKnock: null };

  // ------------------------------------------------------------ scenery
  const asphalt = canvasTexture(
    512,
    512,
    (c, s) => {
      c.fillStyle = '#5a5c61';
      c.fillRect(0, 0, s, s);
      // aggregate: fine light and dark grit
      for (let i = 0; i < 26000; i++) {
        const v = 55 + Math.random() * 75;
        c.fillStyle = `rgba(${v},${v},${v + 3},${0.2 + Math.random() * 0.3})`;
        const r = 0.6 + Math.random() * 1.1;
        c.fillRect(Math.random() * s, Math.random() * s, r, r);
      }
      // broad patches where the surface has worn or been relaid
      for (let i = 0; i < 14; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        const r = 40 + Math.random() * 90;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        const dark = Math.random() < 0.5;
        g.addColorStop(0, dark ? 'rgba(15,15,18,0.16)' : 'rgba(120,120,125,0.1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g;
        c.fillRect(x - r, y - r, r * 2, r * 2);
      }
    },
    [11, 11]
  );
  const lotW = LOT.maxX - LOT.minX;
  const lotD = LOT.maxZ - LOT.minZ;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(lotW + 2, lotD + 2), texMat(asphalt, 0x35373b, { roughness: 0.93, envMapIntensity: 0.35 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((LOT.minX + LOT.maxX) / 2, 0, (LOT.minZ + LOT.maxZ) / 2);
  ground.receiveShadow = true;
  scene.add(ground);
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), mat(0x55813f, { roughness: 1, envMapIntensity: 0.2 }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.03;
  scene.add(grass);

  // painted lines
  const lines = [];
  const addLine = (x, z, w, d) => lines.push([x, z, w, d]);
  for (const rx of ROW_X) {
    for (let k = 0; k <= BAYS; k++) addLine(rx, 38 - 3 * k, 5, 0.12);
    addLine(rx, (38 + 38 - 3 * BAYS) / 2, 0.12, 3 * BAYS);
  }
  const paint = mat(0xd6d3c8, { roughness: 0.85 });
  const lineMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), paint, lines.length);
  const m4 = new THREE.Matrix4();
  lines.forEach(([x, z, w, d], i) => {
    m4.makeScale(w, 1, d).setPosition(x, 0.012, z);
    lineMesh.setMatrixAt(i, m4);
  });
  lineMesh.receiveShadow = true;
  scene.add(lineMesh);
  // direction arrows down the middle aisle
  const arrowMat = mat(0xd9a012, { roughness: 0.85 });
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0, 1.6);
  arrowShape.lineTo(0.9, 0.3);
  arrowShape.lineTo(0.3, 0.3);
  arrowShape.lineTo(0.3, -1.6);
  arrowShape.lineTo(-0.3, -1.6);
  arrowShape.lineTo(-0.3, 0.3);
  arrowShape.lineTo(-0.9, 0.3);
  const arrowGeo = new THREE.ShapeGeometry(arrowShape).rotateX(-Math.PI / 2);
  for (const z of [36, 24, 10, -8, -42]) {
    const a = new THREE.Mesh(arrowGeo, arrowMat);
    a.position.set(0, 0.014, z);
    a.receiveShadow = true;
    scene.add(a);
  }
  // pavement in front of the shop
  const pave = new THREE.Mesh(new THREE.PlaneGeometry(lotW, 4), mat(0xa9a59a, { roughness: 1 }));
  pave.rotation.x = -Math.PI / 2;
  pave.position.set(0, 0.011, LOT.minZ + 2);
  pave.receiveShadow = true;
  scene.add(pave);

  // the shop
  const shopD = 16;
  const shopH = 10;
  const shop = box(lotW + 10, shopH, shopD, mat(0xe7dfd0), 0, shopH / 2, LOT.minZ - shopD / 2);
  scene.add(shop);
  scene.add(box(lotW + 10, 1.6, 0.4, mat(0xd8262c), 0, shopH - 2.2, LOT.minZ + 0.2));
  scene.add(box(lotW + 10.6, 0.5, shopD + 0.6, mat(0x5c5a55), 0, shopH + 0.25, LOT.minZ - shopD / 2));
  const signTex = canvasTexture(1024, 160, (c, w, h) => {
    c.fillStyle = '#18181b';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#f5b301';
    c.font = 'italic 900 76px Anton, Impact, "Arial Black", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText("HONEST HANK'S HYPERMART", w / 2, h / 2 + 6);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(32, 5), texMat(signTex, 0x18181b));
  sign.position.set(0, shopH - 2.2, LOT.minZ + 0.45);
  scene.add(sign);
  // shop windows and doors
  const glassMat = mat(0x6fb6d9, { roughness: 0.15, metalness: 0.3 });
  for (let x = -42; x <= 42; x += 7) {
    if (Math.abs(x) < 4) continue;
    scene.add(box(5.2, 3.4, 0.2, glassMat, x, 2.6, LOT.minZ + 0.08));
  }
  scene.add(box(5.4, 4, 0.2, mat(0x24323d, { roughness: 0.2 }), 0, 2, LOT.minZ + 0.08));
  addStatic([{ shape: new CANNON.Box(new CANNON.Vec3((lotW + 10) / 2, shopH / 2, shopD / 2)) }], 0, shopH / 2, LOT.minZ - shopD / 2);

  // barriers round the other three sides
  const barrier = (len, x, z, yaw) => {
    const b = MODELS.buildBarrier(len);
    b.position.set(x, 0, z);
    b.rotation.y = yaw;
    scene.add(b);
    addStatic([{ shape: new CANNON.Box(new CANNON.Vec3(len / 2, 0.55, 0.4)) }], x, 0.55, z, yaw);
  };
  barrier(lotW + 0.8, 0, LOT.maxZ + 0.4, 0);
  barrier(lotD, LOT.minX - 0.4, (LOT.minZ + LOT.maxZ) / 2, Math.PI / 2);
  barrier(lotD, LOT.maxX + 0.4, (LOT.minZ + LOT.maxZ) / 2, Math.PI / 2);

  // trees beyond the barrier
  const trunk = mat(0x6b4a2b);
  const leaf = [mat(0x2f6b33, { roughness: 1, envMapIntensity: 0.25 }), mat(0x3c7a38, { roughness: 1, envMapIntensity: 0.25 })];
  const tree = (x, z, s) => {
    scene.add(MODELS.cyl(0.25 * s, 0.35 * s, 2.5 * s, trunk, x, 1.25 * s, z, 7));
    const top = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2 * s, 2), leaf[Math.round(Math.abs(x + z)) % 2]);
    top.position.set(x, 4.1 * s, z);
    top.castShadow = true;
    scene.add(top);
  };
  for (let i = 0; i < 16; i++) {
    const s = 1 + ((i * 7) % 5) * 0.14;
    tree(LOT.minX - 5 - (i % 3) * 3, LOT.minZ + 6 + i * 7.3, s);
    tree(LOT.maxX + 5 + ((i + 1) % 3) * 3, LOT.minZ + 4 + i * 7.3, s);
    if (i < 13) tree(LOT.minX + 4 + i * 8, LOT.maxZ + 6 + (i % 2) * 4, s);
  }
  // oil stains in the bays and a few tyre marks, as any car park has
  const stainTex = canvasTexture(128, 128, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(8,8,10,0.6)');
    g.addColorStop(0.5, 'rgba(8,8,10,0.28)');
    g.addColorStop(1, 'rgba(8,8,10,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, w);
  });
  if (stainTex) {
    const stainMat = new THREE.MeshBasicMaterial({ map: stainTex, transparent: true, depthWrite: false });
    const stainGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 46; i++) {
      const st = new THREE.Mesh(stainGeo, stainMat);
      const rx = ROW_X[i % 4];
      st.position.set(rx + (rnd() - 0.5) * 2.4, 0.016, bayZ(Math.floor(rnd() * BAYS)) + (rnd() - 0.5));
      st.scale.set(0.7 + rnd() * 1.6, 1, 0.7 + rnd() * 1.8);
      st.rotation.y = rnd() * 3;
      scene.add(st);
    }
    // tyre marks: long thin smears in pairs
    for (const [x, z, yaw, len] of [[1, 30, 0.05, 9], [-3, -6, -0.2, 7], [20, 4, 0.1, 8], [-20, 14, 0.3, 6], [14, -30, 1.2, 7], [2, -44, 0.0, 8]]) {
      for (const off of [-0.6, 0.6]) {
        const tm = new THREE.Mesh(stainGeo, stainMat);
        tm.position.set(x + Math.cos(yaw) * off, 0.017, z - Math.sin(yaw) * off);
        tm.scale.set(0.34, 1, len);
        tm.rotation.y = yaw;
        scene.add(tm);
      }
    }
  }

  // one big non-repeating wash over the tarmac so the tiling does not show
  const washTex = canvasTexture(512, 512, (c, s) => {
    let seed = 31;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * s;
      const y = rnd() * s;
      const r = 30 + rnd() * 110;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rnd() < 0.55 ? `rgba(10,10,14,${0.1 + rnd() * 0.14})` : `rgba(190,190,195,${0.05 + rnd() * 0.07})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  if (washTex) {
    const wash = new THREE.Mesh(
      new THREE.PlaneGeometry(lotW, lotD).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: washTex, transparent: true, depthWrite: false })
    );
    wash.position.set(0, 0.008, (LOT.minZ + LOT.maxZ) / 2);
    scene.add(wash);
  }

  // ------------------------------------------------------ bonus targets
  // Hoops to fly through, and putting greens to land on.
  const hoops = [];
  const hoopMat = mat(0xf5b301, { roughness: 0.35, metalness: 0.4, emissive: 0x7a4a00, emissiveIntensity: 0.6 });
  const hoopDone = mat(0x3fd16b, { roughness: 0.35, emissive: 0x0f7a2c, emissiveIntensity: 0.8 });
  const poleMat = mat(0x2a2c30, { roughness: 0.5, metalness: 0.6 });
  function hoop(x, y, z, r) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.16, 10, 40), hoopMat);
    ring.position.set(x, y, z);
    ring.castShadow = true;
    scene.add(ring);
    for (const sx of [-1, 1]) {
      const px = x + sx * (r + 0.16);
      scene.add(MODELS.cyl(0.09, 0.12, y, poleMat, px, y / 2, z, 8));
      addStatic([{ shape: new CANNON.Box(new CANNON.Vec3(0.1, y / 2, 0.1)) }], px, y / 2, z);
    }
    hoops.push({ x, y, z, r, ring, passed: false });
  }
  hoop(0, 4.7, -26.5, 2.5);
  hoop(-21, 4.4, -8, 2.5);
  hoop(21, 4.4, -22, 2.5);

  const greens = [];
  const greenTex = canvasTexture(256, 256, (c, s) => {
    c.clearRect(0, 0, s, s);
    const m = s / 2;
    c.fillStyle = '#2f8a3e';
    c.beginPath();
    c.arc(m, m, m - 2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#45a550';
    c.beginPath();
    c.arc(m, m, m * 0.62, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#6cc46f';
    c.beginPath();
    c.arc(m, m, m * 0.26, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i < 2500; i++) {
      c.fillStyle = `rgba(20,70,25,${Math.random() * 0.18})`;
      c.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    c.fillStyle = '#101010';
    c.beginPath();
    c.arc(m, m, 5, 0, Math.PI * 2);
    c.fill();
  });
  const flagMat = mat(0xd8262c, { side: THREE.DoubleSide, roughness: 0.7 });
  function green(x, z, r) {
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2),
      greenTex ? mat(0xffffff, { map: greenTex, transparent: true, roughness: 1 }) : mat(0x2f8a3e)
    );
    disc.position.set(x, 0.02, z);
    disc.receiveShadow = true;
    scene.add(disc);
    scene.add(MODELS.cyl(0.02, 0.02, 2.4, MATS.white, x, 1.2, z, 6));
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), flagMat);
    flag.position.set(x + 0.42, 2.12, z);
    flag.castShadow = true;
    scene.add(flag);
    greens.push({ x, z, r, pin: r * 0.26 });
  }
  green(0, -45, 5.5);
  green(-21, -32, 5.5);
  green(21, -44, 5.5);
  green(-36, 10, 5);

  // ------------------------------------------------------ solid obstacles
  const lampProto = MODELS.buildLampPost();
  const lamp = (x, z, yaw = 0) => {
    const l = lampProto.clone();
    l.position.set(x, 0, z);
    l.rotation.y = yaw;
    scene.add(l);
    addStatic([{ shape: new CANNON.Box(new CANNON.Vec3(0.13, 3.5, 0.13)) }], x, 3.5, z);
  };
  const planterProto = MODELS.buildPlanter(5, 1.6);
  const planter = (x, z) => {
    const p = planterProto.clone();
    p.position.set(x, 0, z);
    scene.add(p);
    addStatic([{ shape: new CANNON.Box(new CANNON.Vec3(2.5, 0.35, 0.8)) }], x, 0.35, z);
    lamp(x, z);
  };
  for (const rx of ROW_X) {
    planter(rx, 39.3);
    planter(rx, 38 - 3 * BAYS - 1.3);
  }
  lamp(-15.2, -1.5);
  lamp(15.2, -1.5);

  const rampProto = MODELS.buildRamp();
  const ramp = (x, z, yaw = 0) => {
    const r = rampProto.clone();
    r.position.set(x, 0, z);
    r.rotation.y = yaw;
    scene.add(r);
    const rise = Math.sin(RAMP.angle) * RAMP.len;
    const q = new CANNON.Quaternion().setFromEuler(RAMP.angle, 0, 0);
    addStatic(
      [{ shape: new CANNON.Box(new CANNON.Vec3(RAMP.width / 2, RAMP.thick / 2, RAMP.len / 2)), offset: new CANNON.Vec3(0, rise / 2, 0), quat: q }],
      x,
      0,
      z,
      yaw
    );
  };

  // -------------------------------------------------------------- props
  function addProp(type, mesh, shapes, mass, x, y, z, yaw, opts = {}) {
    const body = new CANNON.Body({
      mass,
      material: opts.material || materials.def,
      collisionFilterGroup: GROUP.PROP,
      allowSleep: true,
      sleepSpeedLimit: 0.25,
      sleepTimeLimit: 0.5,
      linearDamping: opts.linearDamping ?? 0.05,
      angularDamping: opts.angularDamping ?? 0.1,
    });
    for (const s of shapes) {
      if (mass < 5) s.shape.collisionFilterGroup = LIGHT; // the cart's nose scoops these up
      body.addShape(s.shape, s.offset, s.quat);
    }
    body.position.set(x, y, z);
    body.quaternion.setFromEuler(0, yaw, 0);
    world.addBody(body);
    body.sleep();
    scene.add(mesh);
    const prop = {
      type,
      body,
      mesh,
      points: opts.points,
      sound: opts.sound,
      group: opts.group,
      knocked: false,
      home: { p: body.position.clone(), q: body.quaternion.clone() },
      moveLimit: opts.moveLimit ?? 1.0,
    };
    if (opts.group !== undefined) {
      if (!groups.has(opts.group)) groups.set(opts.group, { members: [], disturbed: false });
      groups.get(opts.group).members.push(prop);
    }
    body.addEventListener('collide', (e) => {
      if (!hooks.onPropHit) return;
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (v > 1.3) hooks.onPropHit(prop, v, e.body);
    });
    mesh.position.copy(body.position);
    mesh.quaternion.copy(body.quaternion);
    props.push(prop);
    return prop;
  }

  const boxShape = (w, h, d) => new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2));

  let colourIx = 0;
  function parkedCart(x, z, yaw) {
    const mesh = MODELS.buildCart(CART_COLOURS[colourIx++ % CART_COLOURS.length], true);
    addProp(
      'cart',
      mesh,
      [
        { shape: boxShape(1.2, 0.9, 2.3), offset: new CANNON.Vec3(0, -0.07, 0) },
        { shape: boxShape(1.2, 0.92, 1.7), offset: new CANNON.Vec3(0, 0.9, 0.03) },
      ],
      170,
      x,
      CART_RIDE,
      z,
      yaw,
      { points: 120, sound: 'metal', linearDamping: 0.15, angularDamping: 0.3, moveLimit: 0.8 }
    );
  }
  function truck(x, z, yaw) {
    addProp(
      'truck',
      MODELS.buildTruck(),
      [
        { shape: boxShape(TRUCK.width, 1.0, TRUCK.len), offset: new CANNON.Vec3(0, -0.4, 0) },
        { shape: boxShape(TRUCK.width - 0.1, 0.75, 2.6), offset: new CANNON.Vec3(0, 0.47, -0.2) },
      ],
      750,
      x,
      TRUCK.originY,
      z,
      yaw,
      { points: 500, sound: 'metal', linearDamping: 0.2, angularDamping: 0.4, moveLimit: 0.15 }
    );
  }
  function trolley(x, z, yaw) {
    addProp('trolley', MODELS.buildTrolley(), [{ shape: boxShape(0.6, 1.0, 0.96) }], 16, x, 0.5, z, yaw, {
      points: 40,
      sound: 'metal',
      material: materials.slick,
      linearDamping: 0.12,
      angularDamping: 0.3,
    });
  }
  function cone(x, z) {
    addProp('cone', MODELS.buildCone(), [{ shape: boxShape(0.4, 0.66, 0.4) }], 2, x, 0.33, z, 0, {
      points: 10,
      sound: 'plastic',
      moveLimit: 0.6,
    });
  }
  function bin(x, z) {
    addProp('bin', MODELS.buildBin(), [{ shape: new CANNON.Cylinder(BIN.r, BIN.r, BIN.h, 10) }], 9, x, BIN.h / 2, z, 0, {
      points: 30,
      sound: 'metal',
      angularDamping: 0.2,
    });
  }
  let groupId = 0;
  let crateVariant = 0;
  function crate(x, y, z, yaw, size, group) {
    const [w, h, d] = size;
    addProp('crate', MODELS.buildCrate(w, h, d, crateVariant++), [{ shape: boxShape(w, h, d) }], 2.2, x, y, z, yaw, {
      points: 15,
      sound: 'cardboard',
      group,
      moveLimit: 0.7,
    });
  }
  // a wall of boxes, `cols` wide and `rows` tall, across the direction of travel
  function crateWall(x, z, cols, rows, yaw = 0) {
    const g = groupId++;
    const s = 0.8;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    for (let r = 0; r < rows; r++) {
      const n = cols - (r % 2);
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * (s + 0.02);
        crate(x + c * off, s / 2 + r * s, z - sn * off, yaw, [s, s, s], g);
      }
    }
  }
  function cratePyramid(x, z, base) {
    const g = groupId++;
    const s = 0.7;
    for (let level = 0; level < base; level++) {
      const n = base - level;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          crate(x + (i - (n - 1) / 2) * (s + 0.02), s / 2 + level * s, z + (j - (n - 1) / 2) * (s + 0.02), 0, [s, s, s], g);
        }
      }
    }
  }
  function hotDogStand(x, z, yaw) {
    const g = groupId++;
    addProp(
      'stand',
      MODELS.buildStand(),
      [
        { shape: boxShape(STAND.w, STAND.h, STAND.d) },
        { shape: boxShape(1.9, 0.3, 1.9), offset: new CANNON.Vec3(0, STAND.canopyY + 0.2, 0) },
      ],
      110,
      x,
      STAND.h / 2,
      z,
      yaw,
      { points: 300, sound: 'metal', group: g, linearDamping: 0.2, angularDamping: 0.3, moveLimit: 0.6 }
    );
    const top = STAND.h;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const at = (lx, lz) => [x + c * lx + s * lz, z - s * lx + c * lz];
    // a generous heap of hot dogs on the counter: 4 x 2, three deep
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < 8; i++) {
        const [px, pz] = at(-0.72 + (i % 4) * 0.31 + (layer % 2) * 0.03, -0.2 + Math.floor(i / 4) * 0.3);
        addProp('hotdog', MODELS.buildHotdog(1), [{ shape: boxShape(0.3, 0.1, 0.12) }], 0.4, px, top + 0.055 + layer * 0.102, pz, yaw, {
          points: 15,
          sound: 'cardboard',
          group: g,
          moveLimit: 0.5,
        });
      }
    }
    [0xd8262c, 0xf2c200, 0xd8262c, 0xf2c200].forEach((col, i) => {
      const [px, pz] = at(0.56 + (i % 2) * 0.18, -0.15 + Math.floor(i / 2) * 0.3);
      addProp('sauce', MODELS.buildBottle(col), [{ shape: boxShape(0.09, 0.24, 0.09) }], 0.5, px, top + 0.125, pz, yaw, {
        points: 20,
        sound: 'plastic',
        group: g,
        moveLimit: 0.5,
      });
    });
  }

  // ------------------------------------------------------------- layout
  // Middle aisle: the main event.
  for (let x = -5; x <= 5; x += 2) cone(x, 31);
  crateWall(0, 21, 6, 4);
  for (const x of [-2.6, 2.6]) for (const z of [8.5, 7, 5.5]) cone(x, z);
  ramp(0, 2);
  hotDogStand(0, -19, 0);
  bin(-2.4, -18.5);
  bin(2.4, -18.5);
  bin(-3.3, -19.6);
  trolley(3.6, -20.2, 0.6);
  cratePyramid(0, -33, 3);
  for (let i = 0; i < 4; i++) cone(i % 2 ? 2.2 : -2.2, -40 - i * 2.4);
  truck(0, -54, Math.PI / 2); // parked across the aisle, naturally

  // Right-hand aisle: trolley park, ramp, boxes.
  for (let i = 0; i < 6; i++) {
    trolley(19.6, 27 - i * 0.62, 0);
    trolley(20.5, 27 - i * 0.62, 0);
    if (i < 4) trolley(22.6, 26.4 - i * 0.62, 0);
  }
  trolley(18.4, 14, 1.1);
  trolley(23.5, 9, -0.5);
  for (const x of [18.6, 23.4]) for (const z of [-6.5, -8.5]) cone(x, z);
  ramp(21, -12);
  crateWall(21, -29, 5, 5);
  bin(18.2, -31);
  bin(23.8, -31);
  bin(21, -33.2);

  // Left-hand aisle: a jam of carts, then a ramp into a heap.
  parkedCart(-22.6, 22, 0.35);
  parkedCart(-20, 20.5, -1.2);
  parkedCart(-18.6, 23.4, 2.4);
  for (let i = 0; i < 5; i++) cone(-25 + i * 1.6, 12 - Math.abs(i - 2) * 0.8);
  ramp(-21, 2);
  cratePyramid(-21, -15, 4);
  trolley(-24, -17, 0.2);
  trolley(-18, -16.4, -0.3);
  bin(-23.6, -12.5);
  bin(-18.4, -12.5);

  // Parked carts in the bays.
  const parked = {
    0: [1, 5, 9, 14, 20],
    1: [0, 2, 3, 7, 16, 18, 22, 25],
    2: [1, 2, 6, 15, 19, 21, 24],
    3: [3, 8, 13, 17, 23],
  };
  for (const r in parked) {
    for (const k of parked[r]) {
      const side = ROW_X[r] < 0 ? -1 : 1;
      parkedCart(ROW_X[r] - side * 0.2, bayZ(k), (side * Math.PI) / 2 + (k % 3 - 1) * 0.04);
    }
  }
  // Stray trolleys left in bays, as is traditional.
  [[-10.5, bayZ(11), 0.9], [9.2, bayZ(10), 2.2], [-31, bayZ(11), -0.4], [32.5, bayZ(6), 1.7], [10.8, bayZ(12), 0.2]].forEach(
    ([x, z, yaw]) => trolley(x, z, yaw)
  );

  // Shop front: a neat line of trolleys and bins to ruin.
  for (let i = 0; i < 7; i++) trolley(9 + i * 0.72, LOT.minZ + 3, Math.PI / 2);
  for (let i = 0; i < 5; i++) trolley(-13.3 + i * 0.72, LOT.minZ + 3, Math.PI / 2);
  for (const x of [-30, -22, 22, 30, 38, -38]) bin(x, LOT.minZ + 2.4);
  cratePyramid(-5.5, LOT.minZ + 3, 3);
  crateWall(30, LOT.minZ + 6, 4, 3);

  // --------------------------------------------------------------- api
  const tmpUp = new CANNON.Vec3();
  const Y = new CANNON.Vec3(0, 1, 0);
  const homeUp = new CANNON.Vec3();

  function update() {
    for (const p of props) {
      const b = p.body;
      if (b.sleepState === CANNON.Body.SLEEPING) continue;
      p.mesh.position.copy(b.position);
      p.mesh.quaternion.copy(b.quaternion);
      if (b.position.y < -5) {
        // fell out of the world somehow: park it out of the way
        b.position.set(p.home.p.x, 0.5, p.home.p.z);
        b.velocity.setZero();
      }
      if (!p.knocked) {
        b.quaternion.vmult(Y, tmpUp);
        p.home.q.vmult(Y, homeUp);
        const tilt = tmpUp.dot(homeUp);
        const moved = b.position.distanceTo(p.home.p);
        if (tilt < 0.7 || moved > p.moveLimit) {
          p.knocked = true;
          if (hooks.onKnock) hooks.onKnock(p);
        }
      }
      if (p.group !== undefined) {
        const g = groups.get(p.group);
        if (!g.disturbed) {
          // Sleeping bodies do not notice their support leaving, so once a
          // stack is touched keep the whole stack awake.
          g.disturbed = true;
          for (const m of g.members) {
            m.body.allowSleep = false;
            m.body.wakeUp();
          }
        }
      }
    }
  }

  function reset() {
    for (const g of groups.values()) g.disturbed = false;
    for (const h of hoops) {
      h.passed = false;
      h.ring.material = hoopMat;
    }
    for (const p of props) {
      const b = p.body;
      b.position.copy(p.home.p);
      b.quaternion.copy(p.home.q);
      b.velocity.setZero();
      b.angularVelocity.setZero();
      b.force.setZero();
      b.torque.setZero();
      b.allowSleep = true;
      b.sleep();
      p.knocked = false;
      p.mesh.position.copy(b.position);
      p.mesh.quaternion.copy(b.quaternion);
    }
  }

  // put every mesh back where its body is (after a replay has moved them)
  function syncAll() {
    for (const p of props) {
      p.mesh.position.copy(p.body.position);
      p.mesh.quaternion.copy(p.body.quaternion);
    }
  }
  const markHoop = (h) => {
    h.passed = true;
    h.ring.material = hoopDone;
  };
  return { props, hooks, update, reset, syncAll, hoops, greens, markHoop };
}
