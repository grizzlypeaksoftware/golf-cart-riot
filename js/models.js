// All art is built from primitives and canvas-drawn textures. Nothing is loaded.
import * as THREE from 'three';

const hasDOM = typeof document !== 'undefined';

export function canvasTexture(w, h, draw, repeat) {
  if (!hasDOM) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

export function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, envMapIntensity: 0.45, ...opts });
}
export function texMat(tex, fallback, opts = {}) {
  return tex ? mat(0xffffff, { map: tex, ...opts }) : mat(fallback, opts);
}

function shadow(m) {
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
export function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = shadow(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
  m.position.set(x, y, z);
  return m;
}
export function cyl(rt, rb, h, material, x = 0, y = 0, z = 0, seg = 16) {
  const m = shadow(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material));
  m.position.set(x, y, z);
  return m;
}
function sphere(r, material, x = 0, y = 0, z = 0) {
  const m = shadow(new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), material));
  m.position.set(x, y, z);
  return m;
}

const M = {
  black: mat(0x1b1b1f, { roughness: 0.6 }),
  tyre: mat(0x121214, { roughness: 0.92, envMapIntensity: 0.25 }),
  chrome: mat(0xd5d9de, { roughness: 0.18, metalness: 1, envMapIntensity: 1 }),
  cream: mat(0xe6dcc6, { roughness: 0.55 }),
  white: mat(0xf5f5f0),
  glass: mat(0x9fc4d8, { transparent: true, opacity: 0.32, roughness: 0.04, metalness: 0.2, envMapIntensity: 1.6 }),
  lamp: mat(0xfff6c9, { emissive: 0xfff0a0, emissiveIntensity: 0.6 }),
  concrete: mat(0xb9b6ad, { roughness: 0.95 }),
  bush: mat(0x3f8f3a, { roughness: 1 }),
  wood: mat(0xb98a4e),
  orange: mat(0xf2600f, { roughness: 0.6 }),
  dummy: mat(0xe9a800, { roughness: 0.42, envMapIntensity: 0.7 }),
  red: mat(0xd8262c),
  steel: mat(0x9aa0a8, { roughness: 0.35, metalness: 0.9, envMapIntensity: 0.9 }),
};
export const MATS = M;

// ---------------------------------------------------------------- golf cart
// Origin is the physics body origin, which rides 0.52 above the ground.
export const CART_RIDE = 0.52;
export const WHEEL_RADIUS = 0.26;
export const WHEEL_POS = [
  [-0.6, -0.85], // front left
  [0.6, -0.85], // front right
  [-0.6, 0.85], // rear left
  [0.6, 0.85], // rear right
];

// Steering wheel centre, in cart space. The dummy's hands are posed onto it.
const RAKE = 0.75;
export const STEERING = { x: -0.28, y: 0.54 + Math.cos(RAKE) * 0.25, z: -0.39 + Math.sin(RAKE) * 0.25, r: 0.14, rake: RAKE };

let wheelGeo = null;
export function buildWheel() {
  if (!wheelGeo) {
    wheelGeo = {
      tyre: new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.2, 18).rotateZ(Math.PI / 2),
      hub: new THREE.CylinderGeometry(0.13, 0.13, 0.22, 8).rotateZ(Math.PI / 2),
    };
  }
  const g = new THREE.Group();
  g.add(shadow(new THREE.Mesh(wheelGeo.tyre, M.tyre)));
  g.add(new THREE.Mesh(wheelGeo.hub, M.chrome));
  return g;
}

export function buildCart(color, withWheels) {
  const g = new THREE.Group();
  // lacquered paint: a coloured base under a glossy clear coat
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.14, envMapIntensity: 0.4 });
  const seat = mat(0x2b2f3a, { roughness: 0.7 });

  g.add(box(1.2, 0.12, 2.3, M.black, 0, -0.16, 0)); // floor pan
  g.add(box(1.2, 0.3, 0.62, paint, 0, 0.05, -0.84)); // nose
  const cowl = box(1.16, 0.3, 0.5, paint, 0, 0.3, -0.72);
  cowl.rotation.x = 0.35;
  g.add(cowl);
  g.add(box(1.26, 0.09, 0.1, M.black, 0, -0.14, -1.17)); // front bumper
  g.add(box(1.26, 0.09, 0.1, M.black, 0, -0.14, 1.17)); // rear bumper
  for (const x of [-0.4, 0.4]) {
    const l = cyl(0.09, 0.09, 0.05, M.lamp, x, 0.12, -1.16, 12);
    l.rotation.x = Math.PI / 2;
    g.add(l);
  }
  g.add(box(1.18, 0.32, 0.56, paint, 0, 0.06, 0.3)); // seat plinth, top kept below the cushion's
  g.add(box(1.1, 0.1, 0.52, seat, 0, 0.23, 0.3)); // seat cushion (top at 0.28)
  const back = box(1.1, 0.44, 0.1, seat, 0, 0.55, 0.6);
  back.rotation.x = 0.12;
  g.add(back);
  g.add(box(1.2, 0.34, 0.5, paint, 0, 0.07, 0.9)); // rear deck
  g.add(box(1.0, 0.04, 0.4, M.black, 0, 0.25, 0.9));

  // roof and posts
  for (const x of [-0.56, 0.56]) {
    const fp = box(0.05, 1.02, 0.05, M.black, x, 0.83, -0.62);
    fp.rotation.x = -0.2;
    g.add(fp);
    g.add(box(0.05, 1.1, 0.05, M.black, x, 0.78, 0.7));
  }
  g.add(box(1.28, 0.07, 1.75, M.cream, 0, 1.335, 0.03));
  g.add(box(1.2, 0.03, 1.65, paint, 0, 1.385, 0.03));
  const screen = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.78, 0.02), M.glass);
  screen.position.set(0, 0.86, -0.63);
  screen.rotation.x = -0.2;
  g.add(screen);

  // steering
  // The column rises from the dash back towards the driver; the wheel sits
  // square on the end of it.
  const rake = STEERING.rake;
  const col = cyl(0.025, 0.025, 0.5, M.black, STEERING.x, 0.54, -0.39, 8);
  col.rotation.x = rake;
  g.add(col);
  const wheel = shadow(new THREE.Mesh(new THREE.TorusGeometry(STEERING.r, 0.022, 8, 20), M.black));
  wheel.position.set(STEERING.x, STEERING.y, STEERING.z);
  wheel.rotation.x = rake - Math.PI / 2;
  wheel.add(new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.025, 0.02), M.black));
  wheel.add(new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.02), M.black));
  wheel.children[1].position.y = -0.07;
  g.add(wheel);

  if (withWheels) {
    for (const [x, z] of WHEEL_POS) {
      const w = buildWheel();
      w.position.set(x, WHEEL_RADIUS - CART_RIDE, z);
      g.add(w);
    }
  }
  return g;
}

// ------------------------------------------------------------------ dummy
let markerTex;
function markerMaterial() {
  if (markerTex === undefined) {
    markerTex = canvasTexture(128, 128, (c, w) => {
      const r = w / 2;
      c.clearRect(0, 0, w, w);
      c.fillStyle = '#f5b301';
      c.beginPath();
      c.arc(r, r, r - 4, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#111';
      c.beginPath();
      c.moveTo(r, r);
      c.arc(r, r, r - 4, 0, Math.PI / 2);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(r, r);
      c.arc(r, r, r - 4, Math.PI, Math.PI * 1.5);
      c.closePath();
      c.fill();
      c.lineWidth = 7;
      c.strokeStyle = '#111';
      c.beginPath();
      c.arc(r, r, r - 6, 0, Math.PI * 2);
      c.stroke();
    });
  }
  return markerTex ? mat(0xffffff, { map: markerTex, transparent: true, roughness: 0.6 }) : M.black;
}
function marker(radius) {
  return new THREE.Mesh(new THREE.CircleGeometry(radius, 24), markerMaterial());
}
function limb(w, h, material) {
  const r = w / 2;
  return shadow(new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, h - w), 4, 10), material));
}

// One mesh group per ragdoll part. Part origin is the part centre, +y runs
// up the bone, -z is the dummy's front.
export function buildDummyPart(name, size) {
  const g = new THREE.Group();
  const [w, h, d] = size;
  if (name === 'head') {
    g.add(sphere(w / 2, M.dummy));
    for (const s of [-1, 1]) {
      const mk = marker(0.075);
      mk.position.x = s * (w / 2 + 0.004);
      mk.rotation.y = (s * Math.PI) / 2;
      g.add(mk);
    }
    g.add(cyl(0.05, 0.05, 0.08, M.black, 0, -w / 2 - 0.01, 0, 10)); // neck
    g.add(cyl(0.045, 0.045, 0.03, M.black, 0, w / 2 - 0.005, 0, 10)); // cap bolt
  } else if (name === 'torso') {
    g.add(box(w, h, d, M.dummy));
    g.add(box(w * 0.96, 0.05, d * 1.04, M.black, 0, -h / 2 + 0.02, 0));
    const mk = marker(0.095);
    mk.position.set(0, 0.03, -d / 2 - 0.004);
    mk.rotation.y = Math.PI;
    g.add(mk);
    const mk2 = marker(0.095);
    mk2.position.set(0, 0.03, d / 2 + 0.004);
    g.add(mk2);
    for (const s of [-1, 1]) g.add(sphere(0.07, M.black, s * (w / 2 + 0.03), h / 2 - 0.05, 0));
  } else if (name === 'pelvis') {
    g.add(box(w, h, d, M.black));
    g.add(box(w * 0.7, h * 0.6, d * 1.04, M.dummy));
  } else {
    g.add(limb(w, h, M.dummy));
    g.add(sphere(w * 0.55, M.black, 0, -h / 2, 0)); // elbow / wrist / knee / ankle
    if (name.startsWith('lowerArm')) g.add(box(0.07, 0.1, 0.09, M.dummy, 0, -h / 2 - 0.06, 0));
    if (name.startsWith('lowerLeg')) g.add(box(0.1, 0.07, 0.24, M.black, 0, -h / 2 - 0.03, -0.07));
  }
  return g;
}

// ------------------------------------------------------------------ props
let trolleyProto;
export function buildTrolley() {
  if (!trolleyProto) {
    const g = new THREE.Group();
    // wire basket as one line-segment mesh
    const pts = [];
    const x0 = -0.27, x1 = 0.27, y0 = 0.0, y1 = 0.48, z0 = -0.46, z1 = 0.42;
    const line = (a, b) => pts.push(...a, ...b);
    for (let i = 0; i <= 7; i++) {
      const z = z0 + ((z1 - z0) * i) / 7;
      line([x0, y0, z], [x0, y1, z]);
      line([x1, y0, z], [x1, y1, z]);
      line([x0, y0, z], [x1, y0, z]);
    }
    for (let i = 0; i <= 4; i++) {
      const x = x0 + ((x1 - x0) * i) / 4;
      line([x, y0, z0], [x, y1, z0]);
      line([x, y0, z1], [x, y1, z1]);
      line([x, y0, z0], [x, y0, z1]);
    }
    for (let i = 0; i <= 4; i++) {
      const y = y0 + ((y1 - y0) * i) / 4;
      line([x0, y, z0], [x0, y, z1]);
      line([x1, y, z0], [x1, y, z1]);
      line([x0, y, z0], [x1, y, z0]);
      line([x0, y, z1], [x1, y, z1]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xdfe5ec })));
    // faint solid basket so it reads at a distance and throws a shadow
    const fill = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.48, 0.88),
      mat(0xcfd6de, { transparent: true, opacity: 0.22, roughness: 0.3 })
    );
    fill.position.set(0, 0.24, -0.02);
    fill.castShadow = true;
    g.add(fill);
    for (const x of [-0.27, 0.27]) {
      g.add(box(0.03, 0.03, 0.9, M.steel, x, 0.49, -0.02)); // top rail
      g.add(box(0.03, 0.03, 0.9, M.steel, x, -0.33, 0)); // bottom rail
      const leg = box(0.03, 0.56, 0.03, M.steel, x, -0.06, 0.38);
      leg.rotation.x = 0.25;
      g.add(leg);
      g.add(box(0.03, 0.34, 0.03, M.steel, x, -0.16, -0.36));
      for (const z of [-0.4, 0.4]) {
        const c = cyl(0.06, 0.06, 0.04, M.black, x, -0.44, z, 10);
        c.rotation.z = Math.PI / 2;
        g.add(c);
      }
    }
    g.add(box(0.54, 0.02, 0.86, M.steel, 0, -0.33, 0));
    const handle = cyl(0.022, 0.022, 0.62, M.red, 0, 0.55, 0.47, 8);
    handle.rotation.z = Math.PI / 2;
    g.add(handle);
    trolleyProto = g;
  }
  return trolleyProto.clone();
}

let crateMats;
export function buildCrate(w, h, d, variant = 0) {
  if (!crateMats) {
    const make = (label) =>
      texMat(
        canvasTexture(128, 128, (c, s) => {
          c.fillStyle = '#c69a5d';
          c.fillRect(0, 0, s, s);
          for (let i = 0; i < 500; i++) {
            c.fillStyle = `rgba(90,60,25,${Math.random() * 0.12})`;
            c.fillRect(Math.random() * s, Math.random() * s, 6, 1);
          }
          c.fillStyle = '#e2c48f';
          c.fillRect(0, s * 0.44, s, s * 0.12);
          c.strokeStyle = '#7d5a2c';
          c.lineWidth = 4;
          c.strokeRect(2, 2, s - 4, s - 4);
          c.fillStyle = '#6b4a22';
          c.font = 'bold 17px sans-serif';
          c.textAlign = 'center';
          c.fillText(label, s / 2, s * 0.3);
          // "this way up" arrows
          c.beginPath();
          c.moveTo(s * 0.5, s * 0.66);
          c.lineTo(s * 0.62, s * 0.8);
          c.lineTo(s * 0.38, s * 0.8);
          c.closePath();
          c.fill();
          c.fillRect(s * 0.46, s * 0.8, s * 0.08, s * 0.1);
        }),
        0xc69a5d
      );
    crateMats = [make('FRAGILE'), make('BEANS x48'), make('DO NOT DROP')];
  }
  return box(w, h, d, crateMats[variant % crateMats.length]);
}

let coneProto;
export function buildCone() {
  if (!coneProto) {
    const g = new THREE.Group();
    // origin at the centre of a 0.66 tall body
    g.add(box(0.44, 0.05, 0.44, M.orange, 0, -0.305, 0));
    g.add(shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.17, 0.6, 14), M.orange)));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.083, 0.117, 0.15, 14), M.white));
    g.children[2].position.y = 0.05;
    coneProto = g;
  }
  return coneProto.clone();
}

let binProto;
export const BIN = { r: 0.32, h: 0.9 };
export function buildBin() {
  if (!binProto) {
    const g = new THREE.Group();
    const green = mat(0x2d6e4e, { roughness: 0.6 });
    g.add(cyl(BIN.r, BIN.r * 0.86, BIN.h - 0.06, green, 0, -0.03, 0, 14));
    g.add(cyl(BIN.r + 0.02, BIN.r + 0.02, 0.07, M.black, 0, BIN.h / 2 - 0.035, 0, 14));
    g.add(cyl(BIN.r * 0.99, BIN.r * 0.96, 0.08, M.white, 0, 0.15, 0, 14));
    binProto = g;
  }
  return binProto.clone();
}

// Hot dog stand. Origin at the centre of a 1.8 x 1.3 x 1.1 cart body.
export const STAND = { w: 1.8, h: 1.3, d: 1.1, canopyY: 1.55 };
export function buildHotdog(scale = 1) {
  const g = new THREE.Group();
  const bun = mat(0xe0a95a);
  const sausage = mat(0xb5412a, { roughness: 0.5 });
  const b = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.16, 4, 8), bun));
  b.rotation.z = Math.PI / 2;
  b.scale.set(1, 1, 1.25);
  g.add(b);
  const s = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.24, 4, 8), sausage));
  s.rotation.z = Math.PI / 2;
  s.position.y = 0.035;
  g.add(s);
  g.scale.setScalar(scale);
  return g;
}
export function buildBottle(color) {
  const g = new THREE.Group();
  const m = mat(color, { roughness: 0.4 });
  g.add(cyl(0.04, 0.04, 0.16, m, 0, -0.03, 0, 10));
  g.add(cyl(0.012, 0.035, 0.07, m, 0, 0.085, 0, 10));
  return g;
}
export function buildStand() {
  const g = new THREE.Group();
  const { w, h, d } = STAND;
  const stripes = texMat(
    canvasTexture(256, 128, (c, cw, ch) => {
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? '#f6f1e4' : '#d8262c';
        c.fillRect((i * cw) / 8, 0, cw / 8, ch);
      }
      c.fillStyle = '#ffd23c';
      c.fillRect(0, ch * 0.28, cw, ch * 0.44);
      c.fillStyle = '#7a1418';
      c.font = 'bold 44px Anton, Impact, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('HOT DOGS', cw / 2, ch / 2 + 2);
    }),
    0xd8262c
  );
  g.add(box(w, h - 0.3, d, stripes, 0, 0.15, 0));
  g.add(box(w + 0.16, 0.06, d + 0.16, M.chrome, 0, h / 2 - 0.03, 0)); // counter
  for (const x of [-0.6, 0.6]) {
    for (const z of [-d / 2 - 0.03, d / 2 + 0.03]) {
      const wh = cyl(0.3, 0.3, 0.07, M.tyre, x, -h / 2 + 0.3, z, 16);
      wh.rotation.x = Math.PI / 2;
      g.add(wh);
    }
  }
  g.add(cyl(0.03, 0.03, STAND.canopyY - h / 2 + 0.1, M.steel, 0, (STAND.canopyY + h / 2) / 2, 0, 8));
  const canopyTex = canvasTexture(256, 16, (c, cw, ch) => {
    for (let i = 0; i < 8; i++) {
      c.fillStyle = i % 2 ? '#f6f1e4' : '#d8262c';
      c.fillRect((i * cw) / 8, 0, cw / 8, ch);
    }
  });
  const canopy = shadow(
    new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.5, 8), texMat(canopyTex, 0xd8262c, { side: THREE.DoubleSide }))
  );
  canopy.position.y = STAND.canopyY + 0.2;
  g.add(canopy);
  const sign = buildHotdog(3.2);
  sign.position.y = STAND.canopyY + 0.62;
  g.add(sign);
  return g;
}

export function buildLampPost() {
  const g = new THREE.Group();
  g.add(cyl(0.09, 0.13, 7, M.steel, 0, 3.5, 0, 10));
  g.add(box(2.4, 0.1, 0.12, M.steel, 0, 6.9, 0));
  for (const x of [-1.2, 1.2]) {
    g.add(box(0.7, 0.12, 0.34, M.black, x, 6.82, 0));
    g.add(box(0.6, 0.03, 0.26, M.lamp, x, 6.75, 0));
  }
  return g;
}

export function buildPlanter(w, d) {
  const g = new THREE.Group();
  g.add(box(w, 0.7, d, M.concrete, 0, 0.35, 0));
  g.add(box(w - 0.3, 0.06, d - 0.3, mat(0x4b3a2a), 0, 0.7, 0));
  const n = Math.max(2, Math.round(w / 1.3));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n;
    if (Math.abs(x) < 0.5) continue; // leave room for the lamp post
    const b = shadow(new THREE.Mesh(new THREE.IcosahedronGeometry(0.55 + (i % 2) * 0.12, 1), M.bush));
    b.position.set(x, 1.0, 0);
    b.scale.y = 0.8;
    g.add(b);
  }
  return g;
}

export const RAMP = { len: 6.4, width: 3.6, angle: 0.27, thick: 0.16 };
export function buildRamp() {
  // Origin at ground level under the middle of the plank; ramp climbs toward -z.
  const g = new THREE.Group();
  const { len, width, angle, thick } = RAMP;
  const top = texMat(
    canvasTexture(256, 512, (c, w, h) => {
      c.fillStyle = '#b98a4e';
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 8; i++) {
        c.fillStyle = 'rgba(70,45,20,0.35)';
        c.fillRect((i * w) / 8, 0, 2, h);
      }
      // chevrons pointing up the ramp
      c.strokeStyle = '#f5b301';
      c.lineWidth = 22;
      for (let y = 60; y < h; y += 120) {
        c.beginPath();
        c.moveTo(40, y + 60);
        c.lineTo(w / 2, y);
        c.lineTo(w - 40, y + 60);
        c.stroke();
      }
      c.fillStyle = '#111';
      for (let i = 0; i < 9; i++) if (i % 2) c.fillRect((i * w) / 9, h - 26, w / 9, 26);
    }),
    0xb98a4e
  );
  const rise = Math.sin(angle) * len;
  const plank = box(width, thick, len, [M.wood, M.wood, top, M.wood, M.wood, M.wood], 0, rise / 2, 0);
  plank.rotation.x = angle;
  g.add(plank);
  const run = Math.cos(angle) * len;
  for (const x of [-width / 2 + 0.12, width / 2 - 0.12]) {
    for (const t of [0.55, 0.78, 0.98]) {
      const hgt = rise * t - 0.05;
      g.add(box(0.12, hgt, 0.12, M.steel, x, hgt / 2, run / 2 - run * t));
    }
    const brace = box(0.07, 0.07, len * 0.95, M.steel, x, rise / 2 - 0.35, 0);
    brace.rotation.x = angle;
    g.add(brace);
  }
  g.add(box(width, 0.07, 0.07, M.steel, 0, rise * 0.98 - 0.4, -run / 2 + run * 0.02));
  return g;
}

export function buildBarrier(len) {
  const g = new THREE.Group();
  const tex = canvasTexture(256, 64, (c, w, h) => {
    c.fillStyle = '#c9c5ba';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#f5b301';
    c.fillRect(0, 0, w, 20);
    c.fillStyle = '#18181b';
    for (let i = -1; i < 9; i++) {
      c.beginPath();
      c.moveTo(i * 32, 20);
      c.lineTo(i * 32 + 16, 20);
      c.lineTo(i * 32 + 36, 0);
      c.lineTo(i * 32 + 20, 0);
      c.closePath();
      c.fill();
    }
  }, [len / 4, 1]);
  const m = texMat(tex, 0xc9c5ba);
  g.add(box(len, 1.1, 0.8, [M.concrete, M.concrete, M.concrete, M.concrete, m, m], 0, 0.55, 0));
  return g;
}

// A big angular stainless-steel pickup. Origin is the centre of its physics
// body, TRUCK.originY above the ground; the front is -z.
export const TRUCK = { len: 5.6, width: 2.0, height: 1.85, originY: 0.9 };
export function buildTruck() {
  const g = new THREE.Group();
  const inner = new THREE.Group();
  inner.position.y = -TRUCK.originY;
  g.add(inner);
  const L = TRUCK.len / 2;
  const W = TRUCK.width;
  const steel = mat(0xc9cdd2, { roughness: 0.3, metalness: 0.95, envMapIntensity: 1.1 });
  const dark = mat(0x0e1013, { roughness: 0.08, metalness: 0.6, envMapIntensity: 1.5 });

  // one flat-sided wedge: nose, a single peak over the cab, long sloping tail
  const side = (pts) => {
    const sh = new THREE.Shape();
    pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    return sh;
  };
  const profile = side([[L, 0.45], [L, 0.98], [0.55, 1.85], [-L, 1.28], [-L, 0.45]]);
  const bodyGeo = new THREE.ExtrudeGeometry(profile, { depth: W, bevelEnabled: false }).translate(0, 0, -W / 2).rotateY(Math.PI / 2);
  inner.add(shadow(new THREE.Mesh(bodyGeo, steel)));

  // glass: side windows, windscreen and the roof panel
  const glassShape = side([[1.75, 1.3], [0.55, 1.76], [-0.9, 1.5], [-0.9, 1.22], [1.75, 1.22]]);
  const glassGeo = new THREE.ShapeGeometry(glassShape).rotateY(Math.PI / 2);
  for (const sx of [-1, 1]) {
    const gl = new THREE.Mesh(glassGeo, dark);
    gl.material.side = THREE.DoubleSide;
    gl.position.x = sx * (W / 2 + 0.006);
    inner.add(gl);
  }
  const slope = (x0, y0, x1, y1, inset) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(W - inset, len), dark);
    p.rotation.order = 'YXZ';
    // plane normal starts as +z; lay it on the slope facing up and out
    p.rotation.x = -Math.PI / 2 + Math.atan2(y1 - y0, -(x1 - x0)) * -1;
    p.position.set(0, (y0 + y1) / 2 + 0.008, -(x0 + x1) / 2);
    return p;
  };
  inner.add(slope(1.9, 1.335, 0.62, 1.82, 0.24)); // windscreen
  // light bars
  inner.add(box(W - 0.1, 0.05, 0.04, M.lamp, 0, 0.94, -L - 0.01));
  inner.add(box(W - 0.1, 0.05, 0.04, mat(0xff2a2a, { emissive: 0xff2020, emissiveIntensity: 0.7 }), 0, 1.22, L + 0.01));
  inner.add(box(W + 0.04, 0.22, TRUCK.len + 0.06, dark, 0, 0.5, 0)); // sill and bumpers

  // wheels and angular arches
  const tyre = new THREE.CylinderGeometry(0.46, 0.46, 0.34, 18).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.27, 0.27, 0.36, 6).rotateZ(Math.PI / 2);
  const archShape = side([[-0.75, 0.42], [-0.5, 1.02], [0.5, 1.02], [0.75, 0.42]]);
  const archGeo = new THREE.ShapeGeometry(archShape).rotateY(Math.PI / 2);
  for (const sx of [-1, 1]) {
    for (const z of [-1.75, 1.8]) {
      const t = shadow(new THREE.Mesh(tyre, M.tyre));
      t.position.set(sx * (W / 2 - 0.12), 0.46, z);
      inner.add(t);
      const h = new THREE.Mesh(hub, steel);
      h.position.copy(t.position);
      inner.add(h);
      const a = new THREE.Mesh(archGeo, dark);
      a.position.set(sx * (W / 2 + 0.004), 0, z);
      inner.add(a);
    }
  }
  return g;
}
