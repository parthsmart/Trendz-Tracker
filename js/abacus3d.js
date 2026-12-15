// Trendz Abacus home page: the 3D abacus in the hero (three.js).
// Loaded with a dynamic import after the page has painted, so the hero text never waits for it.
// Modelled on the real Trendz classroom abacus: black frame, seven rods, one coloured bead set per rod,
// a black ring round every bead, white unit dots on the beam.

import {
  NeutralToneMapping, CanvasTexture, Color, CylinderGeometry, Group, LatheGeometry, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, Raycaster, Scene, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Bead colours of the real Trendz abacus, left (millions) to right (ones).
export const ROD_COLOURS = ['#f47fb4', '#e63b2e', '#2eaa52', '#ffd426', '#ff8a1f', '#2363d8', '#f2f2f2'];
const RODS = ROD_COLOURS.length;
const PLACE = ['millions', 'hundred thousands', 'ten thousands', 'thousands', 'hundreds', 'tens', 'ones'];

// Geometry, in scene units.
const SPACING = 1.06;
const BEAD_R = 0.47;
const BEAD_H = 0.5;
const BEAM_Y = 1.25;
const BEAM_T = 0.24;
const HEAVEN_SET = BEAM_Y + BEAM_T / 2 + BEAD_H / 2 + 0.01;
const HEAVEN_REST = HEAVEN_SET + 0.62;
const EARTH_SET = (k) => BEAM_Y - BEAM_T / 2 - BEAD_H / 2 - 0.01 - k * BEAD_H;
const EARTH_GAP = 0.62;
const EARTH_REST = (k) => EARTH_SET(k) - EARTH_GAP;
const TOP_IN = HEAVEN_REST + BEAD_H / 2 + 0.02;
const BOTTOM_IN = EARTH_REST(3) - BEAD_H / 2 - 0.02;
const BAR = 0.34;
const WIDTH = RODS * SPACING + 0.32;

function beadGeometry() {
  // A rounded bicone, like the real beads.
  const pts = [];
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 bottom, 1 top
    const y = (t - 0.5) * BEAD_H;
    const u = 1 - Math.abs(t - 0.5) * 2; // 0 at the poles, 1 at the equator
    const r = 0.13 + (BEAD_R - 0.13) * Math.pow(u, 0.78) - 0.035 * Math.pow(u, 6);
    pts.push(new Vector2(Math.max(0.0001, r), y));
  }
  pts.unshift(new Vector2(0.0001, -BEAD_H / 2));
  pts.push(new Vector2(0.0001, BEAD_H / 2));
  const g = new LatheGeometry(pts, 48);
  g.computeVertexNormals();
  return g;
}

function brandTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 96;
  const x = c.getContext('2d');
  x.font = '700 52px Inter, system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = '#f2f2f2';
  const left = 'TRENDZ', dot = '  ·  ', right = 'ABACUS';
  if ('letterSpacing' in x) x.letterSpacing = '10px';
  const wl = x.measureText(left).width, wd = x.measureText(dot).width, wr = x.measureText(right).width;
  let start = c.width / 2 - (wl + wd + wr) / 2;
  x.textAlign = 'left';
  x.fillText(left, start, 50); start += wl;
  x.fillStyle = '#ff6b1a'; x.fillText(dot, start, 50); start += wd;
  x.fillStyle = '#f2f2f2'; x.fillText(right, start, 50);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(20, 33, 75, .34)');
  g.addColorStop(0.55, 'rgba(20, 33, 75, .12)');
  g.addColorStop(1, 'rgba(20, 33, 75, 0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * Mount the abacus in `host` (a sized element). Returns a small controller, or null without WebGL.
 * opts.onChange(value) runs whenever the number shown changes.
 */
export function mountAbacus(host, opts = {}) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  if (!renderer.getContext()) return null;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  const canvas = renderer.domElement;
  canvas.className = 'abacus-canvas';
  host.append(canvas);

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new PerspectiveCamera(26, 1, 0.1, 100);
  camera.position.set(0, 0.6, 17.5);
  camera.lookAt(0, 0.15, 0);

  const rig = new Group(); // turned by the visitor
  const abacus = new Group(); // floats
  rig.add(abacus);
  rig.position.x = -0.3;
  scene.add(rig);
  const midY = (TOP_IN + BOTTOM_IN) / 2;
  abacus.position.y = -midY + 0.2;

  // Frame
  const frameMat = new MeshPhysicalMaterial({ color: '#141418', roughness: 0.42, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.35 });
  const outerH = TOP_IN - BOTTOM_IN + BAR * 2;
  const top = new Mesh(new RoundedBoxGeometry(WIDTH + BAR * 2, BAR * 1.55, 0.62, 4, 0.1), frameMat);
  top.position.y = TOP_IN + BAR * 0.775;
  const bottom = new Mesh(new RoundedBoxGeometry(WIDTH + BAR * 2, BAR, 0.62, 4, 0.1), frameMat);
  bottom.position.y = BOTTOM_IN - BAR / 2;
  const sideGeo = new RoundedBoxGeometry(BAR, outerH + BAR * 0.55, 0.62, 4, 0.1);
  const left = new Mesh(sideGeo, frameMat); left.position.set(-WIDTH / 2 - BAR / 2, (TOP_IN + BOTTOM_IN) / 2 + BAR * 0.27, 0);
  const right = new Mesh(sideGeo, frameMat); right.position.set(WIDTH / 2 + BAR / 2, left.position.y, 0);
  abacus.add(top, bottom, left, right);

  const label = new Mesh(new PlaneGeometry(WIDTH * 0.9, BAR * 0.95), new MeshBasicMaterial({ map: brandTexture(), transparent: true, toneMapped: false }));
  label.position.set(0, top.position.y, 0.312);
  abacus.add(label);

  // Beam with unit dots
  const beam = new Mesh(new RoundedBoxGeometry(WIDTH, BEAM_T, 0.5, 3, 0.05), new MeshPhysicalMaterial({ color: '#2b2b31', roughness: 0.35, metalness: 0.2, clearcoat: 0.4 }));
  beam.position.y = BEAM_Y;
  abacus.add(beam);
  const dotGeo = new SphereGeometry(0.055, 16, 12);
  const dotMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
  [0, 3, 6].forEach((r) => {
    const d = new Mesh(dotGeo, dotMat);
    d.position.set((r - (RODS - 1) / 2) * SPACING + SPACING / 2, BEAM_Y, 0.25);
    abacus.add(d);
  });

  // Rods and beads
  const rodGeo = new CylinderGeometry(0.045, 0.045, TOP_IN - BOTTOM_IN + 0.1, 16);
  const rodMat = new MeshStandardMaterial({ color: '#9a9aa2', metalness: 0.9, roughness: 0.28 });
  const beadGeo = beadGeometry();
  const ringGeo = new TorusGeometry(BEAD_R - 0.035, 0.03, 10, 48);
  const ringMat = new MeshStandardMaterial({ color: '#0d0d10', roughness: 0.5 });

  const state = ROD_COLOURS.map(() => ({ heaven: false, earth: 0 }));
  const beads = []; // { mesh, rod, kind, k, target, y, v }
  const pickables = [];
  ROD_COLOURS.forEach((hex, r) => {
    const x = (r - (RODS - 1) / 2) * SPACING;
    const rod = new Mesh(rodGeo, rodMat);
    rod.position.set(x, (TOP_IN + BOTTOM_IN) / 2, 0);
    abacus.add(rod);
    const base = new Color(hex);
    const mat = new MeshPhysicalMaterial({
      color: base, roughness: r === 6 ? 0.3 : 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12,
      sheen: 0.2, emissive: base.clone().multiplyScalar(0.04),
    });
    const make = (kind, k, y) => {
      const m = new Mesh(beadGeo, mat);
      const ring = new Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      m.add(ring);
      m.position.set(x, y, 0);
      m.userData = { rod: r, kind, k };
      abacus.add(m);
      pickables.push(m);
      const b = { mesh: m, rod: r, kind, k, target: y, y, v: 0 };
      beads.push(b);
      return b;
    };
    make('heaven', 0, HEAVEN_REST);
    for (let k = 0; k < 4; k++) make('earth', k, EARTH_REST(k));
  });

  // Soft contact shadow
  const shadow = new Mesh(new PlaneGeometry(WIDTH * 1.5, 3.2), new MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, toneMapped: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = BOTTOM_IN - BAR - 0.55 - midY + 0.2;
  rig.add(shadow);

  // Rod highlight for keyboard use
  const focusMat = new MeshBasicMaterial({ color: '#ff6b1a', transparent: true, opacity: 0 });
  const focusBar = new Mesh(new RoundedBoxGeometry(SPACING * 0.92, 0.08, 0.08, 2, 0.03), focusMat);
  focusBar.position.set(0, BOTTOM_IN - BAR - 0.16, 0.25);
  abacus.add(focusBar);

  /* ---------- State ---------- */
  const value = () => state.reduce((acc, s) => acc * 10 + (s.heaven ? 5 : 0) + s.earth, 0);
  function placeBeads(instant = false) {
    beads.forEach((b) => {
      const s = state[b.rod];
      if (b.kind === 'heaven') b.target = s.heaven ? HEAVEN_SET : HEAVEN_REST;
      else b.target = b.k < s.earth ? EARTH_SET(b.k) : EARTH_REST(b.k);
      if (instant || reduce) { b.y = b.target; b.v = 0; b.mesh.position.y = b.y; }
    });
    opts.onChange?.(value());
    wake();
  }
  function setDigit(r, d) { state[r] = { heaven: d >= 5, earth: d % 5 }; }
  function setNumber(n, { instant = false } = {}) {
    const digits = String(Math.max(0, Math.floor(n))).padStart(RODS, '0').slice(-RODS);
    [...digits].forEach((d, r) => setDigit(r, Number(d)));
    placeBeads(instant);
  }
  function tapBead(b) {
    const s = state[b.rod];
    if (b.kind === 'heaven') s.heaven = !s.heaven;
    else s.earth = b.k < s.earth ? b.k : b.k + 1;
    placeBeads();
  }

  /* ---------- Size ---------- */
  function resize() {
    const w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep the whole abacus in view on narrow screens.
    const need = (WIDTH + 2.2) / 2 / Math.tan((camera.fov * Math.PI) / 360) / camera.aspect;
    camera.position.z = Math.max(13.2, need * 1.02);
    camera.updateProjectionMatrix();
    wake();
  }
  new ResizeObserver(resize).observe(host);

  /* ---------- Pointer: tap a bead, drag to turn ---------- */
  const ray = new Raycaster();
  const ndc = new Vector2();
  const baseYaw = -0.24, basePitch = 0.14;
  let yaw = reduce ? baseYaw : baseYaw - 0.9, pitch = basePitch, yawT = baseYaw, pitchT = basePitch;
  let drag = null; let lastTouch = 0;
  function hit(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects(pickables, false)[0];
    return h ? beads.find((b) => b.mesh === h.object) : null;
  }
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw: yawT, pitch: pitchT, moved: false, id: e.pointerId };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) {
      if (e.pointerType === 'mouse') canvas.style.cursor = hit(e) ? 'pointer' : 'grab';
      return;
    }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true;
      try { canvas.setPointerCapture(drag.id); } catch { /* ignore */ }
      canvas.style.cursor = 'grabbing';
    }
    if (drag.moved) {
      yawT = Math.max(-1.1, Math.min(0.6, drag.yaw + dx * 0.006));
      pitchT = Math.max(-0.1, Math.min(0.45, drag.pitch + dy * 0.003));
      lastTouch = performance.now();
      wake();
    }
  });
  const end = (e) => {
    if (drag && !drag.moved && e.type === 'pointerup') {
      const b = hit(e);
      if (b) { tapBead(b); opts.onTap?.(); }
    }
    drag = null;
    lastTouch = performance.now();
    if (e.pointerType === 'mouse') canvas.style.cursor = 'grab';
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { if (!drag) canvas.style.cursor = ''; });

  /* ---------- Keyboard: pick a rod, move its beads ---------- */
  let focusRod = RODS - 1;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-roledescription', 'abacus');
  const describe = () => canvas.setAttribute('aria-label', `Abacus showing ${value().toLocaleString('en-IN')}. Left and right arrows pick a rod, now the ${PLACE[focusRod]} rod. Up and down arrows add or take away one.`);
  canvas.addEventListener('keydown', (e) => {
    const s = state[focusRod];
    let d = (s.heaven ? 5 : 0) + s.earth;
    if (e.key === 'ArrowLeft') focusRod = Math.max(0, focusRod - 1);
    else if (e.key === 'ArrowRight') focusRod = Math.min(RODS - 1, focusRod + 1);
    else if (e.key === 'ArrowUp') { d = Math.min(9, d + 1); setDigit(focusRod, d); placeBeads(); }
    else if (e.key === 'ArrowDown') { d = Math.max(0, d - 1); setDigit(focusRod, d); placeBeads(); }
    else return;
    e.preventDefault();
    describe();
    wake();
  });
  canvas.addEventListener('focus', () => { focusMat.opacity = canvas.matches(':focus-visible') ? 1 : 0; describe(); wake(); });
  canvas.addEventListener('blur', () => { focusMat.opacity = 0; wake(); });

  /* ---------- Loop: runs only while something moves and the abacus is on screen ---------- */
  let lastT = performance.now();
  let visible = true; let running = false; let t = 0;
  function frame() {
    if (!running) return;
    const now = performance.now();
    const dt = Math.min((now - lastT) / 1000, 1 / 20);
    lastT = now;
    t += dt;
    let moving = false;
    // Springy beads
    beads.forEach((b) => {
      const f = (b.target - b.y) * 260 - b.v * 24;
      b.v += f * dt;
      b.y += b.v * dt;
      if (Math.abs(b.target - b.y) < 0.0005 && Math.abs(b.v) < 0.002) { b.y = b.target; b.v = 0; } else moving = true;
      b.mesh.position.y = b.y;
    });
    // Turn back to rest a few seconds after the visitor lets go
    if (!drag && performance.now() - lastTouch > 3500) { yawT = baseYaw; pitchT = basePitch; }
    yaw += (yawT - yaw) * Math.min(1, dt * (drag ? 14 : 2.4));
    pitch += (pitchT - pitch) * Math.min(1, dt * (drag ? 14 : 2.4));
    if (Math.abs(yawT - yaw) > 0.0008 || Math.abs(pitchT - pitch) > 0.0008) moving = true;
    rig.rotation.set(pitch, yaw, 0);
    if (!reduce) {
      abacus.position.y = -midY + 0.2 + Math.sin(t * 1.1) * 0.06;
      abacus.rotation.z = Math.sin(t * 0.7) * 0.012;
      moving = true;
    }
    const fx = (focusRod - (RODS - 1) / 2) * SPACING;
    focusBar.position.x += (fx - focusBar.position.x) * Math.min(1, dt * 18);
    renderer.render(scene, camera);
    if (!host.classList.contains('is-ready')) { host.classList.add('is-ready'); opts.onReady?.(); }
    if (moving && visible) requestAnimationFrame(frame); else running = false;
  }
  function wake() {
    if (running || !visible) return;
    running = true;
    lastT = performance.now();
    requestAnimationFrame(frame);
  }
  new IntersectionObserver(([en]) => { visible = en.isIntersecting && !document.hidden; wake(); }).observe(host);
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; wake(); });

  resize();
  setNumber(0, { instant: true });
  describe();

  return {
    setNumber,
    value,
    /** Count the rods in one at a time from the right, ending on n. */
    playIntro(n) {
      if (reduce) { setNumber(n, { instant: true }); return; }
      yawT = baseYaw;
      const digits = String(n).padStart(RODS, '0').slice(-RODS);
      [...digits].reverse().forEach((d, i) => {
        setTimeout(() => { setDigit(RODS - 1 - i, Number(d)); placeBeads(); }, 450 + i * 170);
      });
    },
  };
}
