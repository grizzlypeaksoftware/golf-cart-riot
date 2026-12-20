import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { Sky } from 'three/addons/objects/Sky.js';
import { createPhysics, STEP, GROUP } from './physics.js';
import { createLot, START } from './lot.js';
import { Cart } from './cart.js';
import { Dummy } from './dummy.js';
import { Sound } from './audio.js';
import { Replay, RECORD_AFTER } from './replay.js';
import { canvasTexture } from './models.js';

const $ = (id) => document.getElementById(id);
const BEST_KEY = 'golfCartRiot.best';

// scoring
const PER_METRE = 10;
const PER_SECOND = 30;

// ------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
// Touch devices get on-screen controls (add ?touch=1 to the address to force them).
let touchMode = window.matchMedia('(hover: none) and (pointer: coarse)').matches || /[?&]touch=1/.test(location.search);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, touchMode ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.7;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc3dbec, 180, 700);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 3000);

const SUN_OFFSET = new THREE.Vector3(44, 50, 24);

// A physically based sky, which also lights the scene and gives paint,
// glass and steel something to reflect.
const sky = new Sky();
sky.scale.setScalar(2500);
const skyU = sky.material.uniforms;
skyU.turbidity.value = 2.2;
skyU.rayleigh.value = 2.6;
skyU.mieCoefficient.value = 0.004;
skyU.mieDirectionalG.value = 0.82;
skyU.sunPosition.value.copy(SUN_OFFSET).normalize();
{
  const envScene = new THREE.Scene();
  envScene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene).texture;
  pmrem.dispose();
}
// The sky shader lights the scene; what you see overhead is a plain gradient,
// which holds its colour better than the shader does through tone mapping.
scene.background =
  canvasTexture(8, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#2f6fb5');
    g.addColorStop(0.45, '#7fb2dc');
    g.addColorStop(0.62, '#c3dbec');
    g.addColorStop(1, '#dbe6ee');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }) || new THREE.Color(0x8fbbe0);

scene.add(new THREE.HemisphereLight(0xdcebff, 0x5d5a50, 0.55));
const sun = new THREE.DirectionalLight(0xffe9c4, 4.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -48;
sun.shadow.camera.right = 48;
sun.shadow.camera.top = 48;
sun.shadow.camera.bottom = -48;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 200;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

// ---------------------------------------------------------------- world
const physics = createPhysics();
const lot = createLot(physics, scene);
const cart = new Cart(physics, scene, START);
const dummy = new Dummy(physics, scene, cart);
const sound = new Sound();

const replay = new Replay(cart, dummy, lot);
let simTime = 0; // game clock: slows down with the slow motion
const crashInfo = { pos: new THREE.Vector3(), speed: 0, rocket: false };

let state = 'title'; // title | drive | fly | replay | score
let wreckCount = 0;
let wreckPoints = 0;
let best = 0;
try {
  best = Number(localStorage.getItem(BEST_KEY)) || 0;
} catch (e) {
  /* private mode: the best score just will not persist */
}
let timeScale = 1;
let slowMo = 0;
let shake = 0;
let stateTime = 0;
let scoreAnim = null;

const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const flyDir = new THREE.Vector3(0, 0, -1);
const lastFwd = new THREE.Vector3(0, 0, -1);

// loudness falls off with distance from the camera
const tmp = new THREE.Vector3();
function nearness(p) {
  tmp.set(p.x, p.y, p.z);
  return 1 / (1 + tmp.distanceTo(camera.position) / 22);
}

lot.hooks.onKnock = (prop) => {
  if (state !== 'drive' && state !== 'fly') return;
  wreckCount++;
  wreckPoints += prop.points;
  if (prop.type === 'hotdog' && ++hotdogs === 16) award('Lunch rush', 300);
};

// ---------------------------------------------------------------- bonuses
let bonuses = [];
let hotdogs = 0;
function award(name, points) {
  if (state !== 'drive' && state !== 'fly' && state !== 'score') return;
  bonuses.push({ name, points });
  if (state === 'score') return; // landing bonuses go straight on the card
  const t = $('toast');
  t.textContent = `${name} +${points}`;
  t.classList.remove('show');
  void t.offsetWidth; // restart the animation
  t.classList.add('show');
  sound.bonus();
}

// Hoops: did this thing pass through the ring between the last frame and now?
const prevCart = new THREE.Vector3();
const prevDummy = new THREE.Vector3();
function checkHoops(prev, cur, isDummy) {
  for (const h of lot.hoops) {
    if (h.passed) continue;
    if ((prev.z - h.z) * (cur.z - h.z) > 0 || prev.z === cur.z) continue;
    const k = (h.z - prev.z) / (cur.z - prev.z);
    const x = prev.x + (cur.x - prev.x) * k;
    const y = prev.y + (cur.y - prev.y) * k;
    // well inside the ring: a pass that clips or clears the rim does not count
    if (Math.hypot(x - h.x, y - h.y) < h.r - 0.45) {
      lot.markHoop(h);
      if (isDummy) award('Through the hoop', 750);
      else award('Cart through the hoop', 500);
    }
  }
}

function landingBonuses() {
  const p = dummy.torso.mesh.position;
  for (const g of lot.greens) {
    const d = Math.hypot(p.x - g.x, p.z - g.z);
    if (d < g.pin) award('Hole in one', 2500);
    else if (d < g.r) award('On the green', 500);
  }
}
lot.hooks.onPropHit = (prop, v) => {
  sound.impact(prop.sound, Math.min(1, v / 11) * nearness(prop.body.position));
};
cart.onHit = (v, other, eff) => {
  if (eff > 1.2) sound.impact('thud', Math.min(1, eff / 7));
  if (state === 'drive') shake = Math.max(shake, Math.min(0.35, eff * 0.04));
};
dummy.onThud = (s, pos, other) => {
  // first proper bounce off the ground or scenery: the replay marks it
  if (state === 'fly' && replay.landT === null && other.mass === 0 && dummy.flightTime > 0.3) replay.landT = simTime;
  sound.impact('thud', Math.min(1, s / 9) * nearness(pos));
};

// ---------------------------------------------------------------- input
const keys = new Set();
const DRIVE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];
const TURBO_KEYS = ['ShiftLeft', 'ShiftRight', 'Space'];
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (DRIVE_KEYS.includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  sound.init();

  if (state === 'title') {
    if (ready) beginRun(true);
    return;
  }
  if (e.code === 'KeyM') {
    setHint(sound.toggleMute() ? 'Sound off' : 'Sound on', 1.5);
  } else if (e.code === 'KeyH') {
    sound.horn();
  } else if (e.code === 'KeyR') {
    beginRun(false);
  } else if (state === 'replay' && (e.code === 'Space' || e.code === 'Enter')) {
    endReplay();
  } else if (state === 'score' && (e.code === 'Space' || e.code === 'Enter') && scoreAnim && scoreAnim.done) {
    beginRun(false);
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// ---------------------------------------------------------------- touch
const touch = { steer: 0, gas: false, brake: false, turbo: false };
function enableTouch() {
  touchMode = true;
  document.body.classList.add('touch');
}
if (touchMode) enableTouch();
// a touchscreen that did not announce itself: switch over on first contact
window.addEventListener('touchstart', enableTouch, { once: true, passive: true });

// keep receiving a finger's events even if it slides off the control
function capture(el, e) {
  try {
    el.setPointerCapture(e.pointerId);
  } catch (err) {
    /* not capturable: the control still works while the finger stays on it */
  }
}
function holdButton(id, name) {
  const el = $(id);
  const set = (on) => {
    touch[name] = on;
    el.classList.toggle('on', on);
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    capture(el, e);
    sound.init();
    set(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, () => set(false));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
holdButton('t-gas', 'gas');
holdButton('t-brake', 'brake');
holdButton('t-turbo', 'turbo');

// steering pad: how far the thumb is from the middle is how hard it steers
{
  const pad = $('steer');
  const knob = $('steer-knob');
  const move = (e) => {
    const r = pad.getBoundingClientRect();
    const half = r.width / 2 - 40;
    const x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / half));
    touch.steer = Math.abs(x) < 0.12 ? 0 : x;
    knob.style.transform = `translateX(${x * half}px)`;
  };
  let padHeld = false;
  const release = () => {
    padHeld = false;
    touch.steer = 0;
    knob.style.transform = '';
  };
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    capture(pad, e);
    sound.init();
    padHeld = true;
    move(e);
  });
  pad.addEventListener('pointermove', (e) => {
    if (padHeld) move(e);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, release);
  pad.addEventListener('contextmenu', (e) => e.preventDefault());
}

const tapButton = (id, fn) =>
  $(id).addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    sound.init();
    fn();
  });
tapButton('t-restart', () => beginRun(false));
tapButton('t-horn', () => sound.horn());
tapButton('t-mute', () => setHint(sound.toggleMute() ? 'Sound off' : 'Sound on', 1.5));

// iOS will not start audio from the press itself, only from the release,
// so try again on every kind of completed gesture.
for (const type of ['touchend', 'pointerup', 'click']) {
  window.addEventListener(type, () => sound.init(), { passive: true });
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sound.unlock();
});

// Anywhere else on the screen: start, skip the replay, or go again.
window.addEventListener('pointerdown', (e) => {
  if (!touchMode || e.pointerType === 'mouse' || e.target.closest('#touch')) return;
  sound.init();
  if (state === 'title') {
    if (ready) beginRun(true);
  } else if (state === 'replay' && stateTime > 0.6) {
    endReplay();
  } else if (state === 'score' && scoreAnim && scoreAnim.done) {
    beginRun(false);
  }
});

function readInput() {
  if (window.riot.autopilot) return window.riot.autopilot; // test hook
  if (touchMode && (touch.gas || touch.brake || touch.turbo || touch.steer)) {
    return { throttle: (touch.gas ? 1 : 0) - (touch.brake ? 1 : 0), steer: touch.steer, turbo: touch.turbo };
  }
  const up = keys.has('KeyW') || keys.has('ArrowUp');
  const down = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const turbo = TURBO_KEYS.some((k) => keys.has(k));
  return { throttle: (up ? 1 : 0) - (down ? 1 : 0), steer: (right ? 1 : 0) - (left ? 1 : 0), turbo };
}

// ------------------------------------------------------------------ HUD
let hintTimer = 0;
function setHint(text, seconds = 0) {
  $('hint').textContent = text;
  hintTimer = seconds;
}
$('best').textContent = best;

function beginRun(first) {
  lot.reset();
  dummy.seat();
  cart.reset();
  cart.armed = true;
  wreckCount = 0;
  wreckPoints = 0;
  bonuses = [];
  hotdogs = 0;
  replay.clear();
  $('replay').classList.add('hidden');
  $('hud').classList.remove('replaying');
  $('comic').textContent = '';
  $('toast').classList.remove('show');
  timeScale = 1;
  slowMo = 0;
  shake = 0;
  scoreAnim = null;
  state = 'drive';
  stateTime = 0;
  $('title').classList.add('hidden');
  $('score').classList.add('hidden');
  $('flight').classList.add('hidden');
  $('hud').classList.remove('hidden');
  setHint(first ? (touchMode ? 'Find something solid. Hit it fast.' : 'Find something solid. Hit it fast. Shift or Space for turbo.') : '', 6);
  if (!first) sound.blip();
  snapCamera();
  prevCart.copy(cart.group.position);
}

function startFlight(crash) {
  cart.sync();
  const airborne = cart.grounded === 0 && cart.body.position.y > 1.1;
  const rocket = cart.boosting && crash.kind === 'impact';
  replay.crashT = simTime;
  crashInfo.pos.copy(cart.group.position);
  crashInfo.speed = crash.speed;
  crashInfo.rocket = rocket;
  dummy.eject(crash.velocity, crash.kind, crash.speed);
  cart.armed = false;
  flyDir.copy(dummy.launchDir);
  Object.assign(flyCam, { swing: 0, back: 8, up: 2.4 });
  state = 'fly';
  stateTime = 0;
  slowMo = 0.5;
  shake = Math.min(1, 0.35 + crash.speed * 0.04);
  sound.crash(crash.speed / 15);
  sound.eject();
  setHint('');
  $('flight').classList.remove('hidden');
  prevDummy.copy(dummy.origin);
  if (rocket) award('Rocket powered', 300);
  else if (airborne) award('Flying start', 300);
}

// ----------------------------------------------------------------- replay
// A comic-book burst with a word in it, pinned to a point in the world.
const BURST_COLOURS = [['#f5b301', '#d8262c'], ['#ff5a2b', '#fff3a8'], ['#fff3a8', '#d8262c'], ['#4fc3f7', '#fff3a8']];
let burstSeed = 1;
const projected = new THREE.Vector3();
function comicBurst(word, worldPos, lift = 0) {
  projected.copy(worldPos);
  projected.y += lift;
  projected.project(camera);
  // Keep the word clear of the action: tuck it under the top bar, on the
  // opposite side of the screen from whatever it is commenting on.
  const actionX = projected.x * 0.5 + 0.5;
  const x = actionX < 0.5 ? 0.82 : 0.18;
  const y = 0.25;
  // a spiky star: alternate long and short points, each a little uneven
  let seed = burstSeed++ * 7919;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const spikes = 14;
  const pts = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const r = i % 2 ? 0.62 + rnd() * 0.1 : 0.9 + rnd() * 0.22;
    pts.push(`${(210 + Math.cos(a) * 205 * r).toFixed(1)},${(160 + Math.sin(a) * 150 * r).toFixed(1)}`);
  }
  const [fill, ink] = BURST_COLOURS[burstSeed % BURST_COLOURS.length];
  const size = word.length > 8 ? 54 : word.length > 6 ? 66 : 82;
  const id = 'dots' + burstSeed;
  const el = document.createElement('div');
  el.className = 'burst';
  el.style.left = x * 100 + '%';
  el.style.top = y * 100 + '%';
  el.style.setProperty('--tilt', (rnd() * 20 - 12).toFixed(1) + 'deg');
  el.innerHTML =
    `<svg viewBox="0 0 420 320"><defs><pattern id="${id}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">` +
    `<circle cx="6" cy="6" r="2.6" fill="rgba(0,0,0,0.16)"/></pattern></defs>` +
    `<polygon points="${pts.join(' ')}" fill="#111" transform="translate(9,10)"/>` +
    `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="#111" stroke-width="7" stroke-linejoin="round"/>` +
    `<polygon points="${pts.join(' ')}" fill="url(#${id})"/>` +
    `<text x="210" y="160" fill="${ink === '#d8262c' ? '#fff' : ink}" style="font-size:${size}px">${word}</text></svg>`;
  $('comic').appendChild(el);
  el.addEventListener('animationend', () => el.remove());
}

function impactWord() {
  if (crashInfo.rocket) return 'KABOOM!';
  const s = crashInfo.speed;
  if (s < 6.5) return 'BONK!';
  if (s < 10) return 'WHAM!';
  if (s < 14) return 'KA-POW!';
  return 'BOOM!';
}
function landingWord() {
  const d = dummy.distance;
  if (d < 6) return 'OOF!';
  if (d < 16) return 'SPLAT!';
  if (d < 30) return 'GNARLY!';
  return 'LEGENDARY!';
}

const replaySide = new THREE.Vector3();
function startReplay() {
  if (!replay.start()) {
    showScore();
    return;
  }
  state = 'replay';
  stateTime = 0;
  $('flight').classList.add('hidden');
  $('replay').classList.remove('hidden');
  $('hud').classList.add('replaying');
  // side-on to the direction of flight, from whichever side has the clearer view
  replaySide.set(-flyDir.z, 0, flyDir.x);
  look.copy(crashInfo.pos);
  look.y += 1.2;
  const a = sight(look, trial.copy(look).addScaledVector(replaySide, 13));
  const b = sight(look, trial.copy(look).addScaledVector(replaySide, -13));
  if (b > a) replaySide.negate();
  replay.apply(replay.t0);
  replayTarget();
  camPos.copy(desired);
  camLook.copy(look);
}

function replayTarget() {
  // follow the cart up to the crash, then the dummy
  const p = replay.t < replay.crashT ? cart.group.position : dummy.torso.mesh.position;
  look.set(p.x, Math.max(1, p.y * 0.8 + 0.4), p.z);
  desired.copy(look).addScaledVector(replaySide, 13);
  desired.y = 2.6;
  const clear = sight(look, desired);
  if (clear < 1) desired.lerpVectors(look, desired, Math.max(0.3, clear - 0.08));
}

function updateReplay(dt) {
  const done = replay.update(dt);
  if (replay.crossedCrash) {
    comicBurst(impactWord(), crashInfo.pos, 2.2);
    sound.crash(0.5);
    shake = 0.3;
  }
  if (replay.crossedLand) {
    comicBurst(landingWord(), dummy.torso.mesh.position, 1.6);
    sound.impact('thud', 0.9);
  }
  if (done) endReplay();
}

function endReplay() {
  if (state !== 'replay') return;
  replay.playing = false;
  $('replay').classList.add('hidden');
  $('hud').classList.remove('replaying');
  // put everything back where the physics left it
  cart.sync();
  dummy.sync();
  lot.syncAll();
  for (const f of cart.flames) f.visible = false;
  showScore();
}

function verdict(total) {
  if (total < 250) return 'Fender bender';
  if (total < 600) return 'Minor paperwork';
  if (total < 1100) return 'Insurance says no';
  if (total < 1800) return 'Write-off';
  if (total < 2800) return 'Car park legend';
  return 'Total riot';
}

function showScore() {
  state = 'score';
  stateTime = 0;
  chooseScoreCam();
  landingBonuses();
  const bonusPoints = bonuses.reduce((a, b) => a + b.points, 0);
  const dist = dummy.distance;
  const time = dummy.tumbleTime;
  const rows = [
    { id: 's-dist', value: Math.round(dist * PER_METRE) },
    { id: 's-time', value: Math.round(time * PER_SECOND) },
    { id: 's-wreck', value: wreckPoints },
    { id: 's-bonus', value: bonusPoints },
  ];
  const total = rows.reduce((a, r) => a + r.value, 0);
  rows.push({ id: 's-total', value: total });
  for (const r of rows) $(r.id).textContent = '0';
  $('s-dist-v').textContent = dist.toFixed(1) + ' m';
  $('s-time-v').textContent = time.toFixed(1) + ' s';
  $('s-wreck-v').textContent = wreckCount;
  $('s-bonus-v').textContent = bonuses.length;
  $('s-bonus-list').textContent = bonuses.map((b) => b.name).join(' · ');
  $('verdict').textContent = verdict(total);
  $('s-best').textContent = '';
  $('s-best').classList.remove('new');
  $('again').classList.add('hidden');
  $('again').classList.remove('ready');
  $('flight').classList.add('hidden');
  $('score').classList.remove('hidden');
  scoreAnim = { rows, total, t: 0, done: false, lastShown: -1 };
}

function updateScoreAnim(dt) {
  const a = scoreAnim;
  if (!a || a.done) return;
  a.t += dt;
  const per = 0.5;
  a.rows.forEach((r, i) => {
    const k = Math.max(0, Math.min(1, (a.t - 0.3 - i * per) / (per * 0.85)));
    const shown = Math.round(r.value * k);
    if ($(r.id).textContent !== String(shown)) {
      $(r.id).textContent = shown;
      sound.tick(1 + i * 0.18);
    }
  });
  if (a.t > 0.3 + a.rows.length * per) {
    a.done = true;
    const isBest = a.total > best;
    if (isBest) {
      best = a.total;
      try {
        localStorage.setItem(BEST_KEY, String(best));
      } catch (e) {
        /* ignore */
      }
      $('best').textContent = best;
      $('s-best').textContent = 'New best!';
      $('s-best').classList.add('new');
    } else {
      $('s-best').textContent = 'Best ' + best;
    }
    sound.fanfare(isBest);
    $('again').classList.remove('hidden');
    $('again').classList.add('ready');
  }
}

// --------------------------------------------------------------- camera
const fwd = new THREE.Vector3();
const desired = new THREE.Vector3();
const look = new THREE.Vector3();

function chaseTarget() {
  fwd.set(0, 0, -1).applyQuaternion(cart.group.quaternion);
  fwd.y = 0;
  if (fwd.lengthSq() > 0.05) lastFwd.copy(fwd.normalize());
  const p = cart.group.position;
  desired.copy(p).addScaledVector(lastFwd, -6.6);
  desired.y = Math.max(p.y + 2.6, 2.2);
  look.copy(p).addScaledVector(lastFwd, 3.2);
  look.y = p.y + 0.9;
}

// Line of sight from the dummy to a camera position: 1 if nothing solid is
// in the way, otherwise how far along the first obstruction is.
const rayFrom = new CANNON.Vec3();
const rayTo = new CANNON.Vec3();
const rayResult = new CANNON.RaycastResult();
const RAY_OPTS = { collisionFilterMask: GROUP.STATIC | GROUP.PROP | GROUP.CART, skipBackfaces: false };
function sight(from, to) {
  rayFrom.set(from.x, from.y, from.z);
  rayTo.set(to.x, to.y, to.z);
  rayResult.reset();
  physics.world.raycastClosest(rayFrom, rayTo, RAY_OPTS, rayResult);
  return rayResult.hasHit ? rayResult.distance / Math.max(0.001, from.distanceTo(to)) : 1;
}

// where the camera sits relative to the dummy: swing is an angle round from
// straight behind the direction of flight
const flyCam = { swing: 0, back: 8, up: 2.4 };
function placeFlightCam(p, swing, back, up, out) {
  const dx = flyDir.x * Math.cos(swing) - flyDir.z * Math.sin(swing);
  const dz = flyDir.x * Math.sin(swing) + flyDir.z * Math.cos(swing);
  return out.set(p.x - dx * back, Math.max(1.3, p.y + up), p.z - dz * back);
}

// For the score screen, look for a spot with a clear view of the dummy.
const trial = new THREE.Vector3();
function chooseScoreCam() {
  const p = dummy.torso.mesh.position;
  look.set(p.x, Math.max(0.5, p.y) + 0.3, p.z);
  const options = [];
  for (const swing of [0.5, -0.5, 1.1, -1.1, 0, 1.8, -1.8, 2.5, -2.5, Math.PI]) options.push({ swing, back: 6, up: 2.4 });
  for (const swing of [0.5, -0.5, 1.8, -1.8]) options.push({ swing, back: 3.5, up: 5 }); // boxed in: look down
  let bestOpt = options[0];
  let bestClear = -1;
  for (const o of options) {
    const clear = sight(look, placeFlightCam(p, o.swing, o.back, o.up, trial));
    if (clear > bestClear) {
      bestClear = clear;
      bestOpt = o;
      if (clear >= 1) break;
    }
  }
  Object.assign(flyCam, bestOpt);
}

function flightTarget() {
  const p = dummy.torso.mesh.position;
  const swing = flyCam.swing + (state === 'score' ? Math.sin(stateTime * 0.35) * 0.22 : 0);
  placeFlightCam(p, swing, flyCam.back, flyCam.up, desired);
  look.set(p.x, Math.max(0.5, p.y), p.z);
  // never sit behind or inside something: pull in to just short of it
  trial.set(look.x, look.y + 0.3, look.z);
  const clear = sight(trial, desired);
  if (clear < 1) {
    desired.lerpVectors(trial, desired, Math.max(0.15, clear - 0.1));
    desired.y += (1 - clear) * 2.5;
  }
}

function snapCamera() {
  cart.sync();
  chaseTarget();
  camPos.copy(desired);
  camLook.copy(look);
}

function updateCamera(dt) {
  if (state === 'title') {
    const a = stateTime * 0.22 + 2.4;
    const p = cart.group.position;
    camPos.set(p.x + Math.sin(a) * 7.2, 2.3, p.z + Math.cos(a) * 7.2);
    camLook.set(p.x, p.y + 0.5, p.z);
  } else if (state === 'replay') {
    replayTarget();
    camPos.lerp(desired, 1 - Math.exp(-dt * 4));
    camLook.lerp(look, 1 - Math.exp(-dt * 7));
  } else if (state === 'drive') {
    chaseTarget();
    camPos.lerp(desired, 1 - Math.exp(-dt * 5.5));
    camLook.lerp(look, 1 - Math.exp(-dt * 9));
  } else {
    flightTarget();
    camPos.lerp(desired, 1 - Math.exp(-dt * 3.2));
    camLook.lerp(look, 1 - Math.exp(-dt * 12));
  }
  camera.position.copy(camPos);
  if (shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
    camera.position.z += (Math.random() - 0.5) * shake;
    shake *= Math.exp(-dt * 6);
  }
  camera.lookAt(camLook);
  sun.target.position.copy(camLook);
  sun.position.copy(camLook).add(SUN_OFFSET);
}

// ----------------------------------------------------------------- loop
let last = performance.now();
let acc = 0;
let ready = false;

function frame(now) {
  requestAnimationFrame(frame);
  const dtReal = Math.min(0.05, (now - last) / 1000);
  last = now;
  stateTime += dtReal;
  if (document.body.dataset.state !== state) document.body.dataset.state = state; // lets the stylesheet react

  if (slowMo > 0) {
    slowMo -= dtReal;
    timeScale = 0.25;
  } else {
    timeScale = Math.min(1, timeScale + dtReal * 2.5);
  }

  const input = state === 'drive' ? readInput() : null;
  if (state === 'replay') {
    updateReplay(dtReal);
  } else {
    simTime += dtReal * timeScale;
    acc += dtReal * timeScale;
  }
  let n = 0;
  while (acc >= STEP && n < 8) {
    cart.preStep(input, STEP);
    physics.world.step(STEP);
    cart.postStep(STEP);
    dummy.postStep(STEP);
    acc -= STEP;
    n++;
    if (state === 'drive' && cart.pendingCrash) {
      startFlight(cart.pendingCrash);
      break;
    }
  }
  if (n === 8) acc = 0;

  if (state !== 'replay') {
    cart.sync();
    dummy.sync();
    lot.update();
    if (state === 'drive' || (state === 'fly' && simTime < replay.crashT + RECORD_AFTER)) replay.record(simTime);
  }

  if (state === 'drive') checkHoops(prevCart, cart.group.position, false);
  prevCart.copy(cart.group.position);
  if (state === 'fly') {
    checkHoops(prevDummy, dummy.torso.mesh.position, true);
    prevDummy.copy(dummy.torso.mesh.position);
  }
  if (state === 'fly') {
    $('f-dist').textContent = dummy.distance.toFixed(1);
    $('f-time').textContent = dummy.flightTime.toFixed(1);
    if (dummy.atRest) startReplay();
  } else if (state === 'score') {
    updateScoreAnim(dtReal);
  }
  if (state === 'drive' || state === 'fly') {
    $('speed').textContent = Math.round(Math.abs(cart.speed) * 3.6);
    $('wreck').textContent = wreckCount;
    $('turbo-fill').style.width = Math.round(cart.turbo * 100) + '%';
  }
  if (hintTimer > 0) {
    hintTimer -= dtReal;
    if (hintTimer <= 0) $('hint').textContent = '';
  }

  const driving = state === 'drive';
  sound.setEngine(Math.min(1, Math.abs(cart.speed) / cart.maxSpeed), driving ? cart.throttle : 0, driving);
  sound.setSkid(driving ? cart.skid : 0);
  const boosting = driving && cart.boosting;
  sound.setBoost(boosting);
  if (boosting) shake = Math.max(shake, 0.05);
  const fov = state === 'replay' ? 44 : boosting ? 76 : 62;
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * (1 - Math.exp(-dtReal * 4));
    camera.updateProjectionMatrix();
  }

  updateCamera(dtReal);
  renderer.render(scene, camera);
}

snapCamera();
ready = true;
$('go').textContent = touchMode ? 'Tap to start' : 'Press any key to start';
$('go').classList.add('ready');
requestAnimationFrame(frame);

// handy for poking at the game from the console
window.riot = {
  cart,
  dummy,
  lot,
  physics,
  keys,
  autopilot: null, // set to {throttle, steer} to drive from the console
  get state() {
    return state;
  },
};
