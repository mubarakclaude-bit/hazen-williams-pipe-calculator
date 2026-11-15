/* ---------- Flo: build a pipe network in 3D, with live velocity and pressure on every part ---------- */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ARCS, BAR, COVERS, FIELDS, GAPS, KINDS, MATERIALS, PUMPS, TURNS, V_GUIDE, V_HIGH, V_LOW, addPart, blank, clamp, removePart, sanitize, solve } from './network.js?v=6';
import { autoSize, bill, check, overlaps, zones } from './advisor.js?v=6';
import { DEMO_NAME, demoProject } from './demo.js?v=6';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const one = (s, root = document) => root.querySelector(s);
const all = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const TICK = 10;                   // ruler px per step, mirrors --tick in styles.css
const STORE = 'hw3d-project', SAVED = 'hw3d-projects';
const MAX_FIT = 200;               // past this the view stops zooming out and follows the newest part instead

const minus = (s) => s.replace('-', '−');
const f2 = (n) => minus(Math.abs(n) < 100 ? n.toFixed(2) : n.toFixed(0));
const fBar = (n) => (n > 0 && n < 0.0005 ? 'under 0.001' : minus(n !== 0 && Math.abs(n) < 0.1 ? n.toFixed(3) : n.toFixed(2)));   // fitting losses are small
const trim = (n, dec = 1) => minus(String(Number(n.toFixed(dec))));
const flow = (q) => (q >= 0.1 ? [f2(q), 'm³/h'] : [String(Math.round(q * 1000)), 'L/h']);   // small outlets read better in litres
const flowText = (q) => flow(q).join(' ');
const metres = (l) => (l < 1 ? `${Math.round(l * 100)} cm` : `${trim(l, 2)} m`);   // short pieces read better in centimetres

// a shared link carries the whole project after the #
const pack = (s) => btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unpack = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

let proj = blank();
try { proj = sanitize(JSON.parse(localStorage.getItem(STORE))); } catch {}
const shared = new URLSearchParams(location.hash.slice(1));
if (shared.has('p')) {
  try { proj = sanitize(JSON.parse(unpack(shared.get('p')))); } catch {}
  history.replaceState(null, '', location.pathname + location.search);
}

let res = solve(proj);
let advice = check(proj, res);
let clash = new Map();             // outlet id → the outlets whose water lands on the same ground    // what the advisor makes of the design as it stands
let sel = { t: 'src' };            // the pump {t:'src'}, a part {t:'part', id} or an open end {t:'end', id, port}
let mode = 'pressure';             // what the pipe colour shows
const tabFor = proj.parts.length ? {} : { src: 'add' };   // last tab used for each kind of selection
const part = () => proj.parts.find((p) => p.id === sel.id);

/* ----- every change goes through edit(), so it can be undone ----- */
const past = [];
let lastTag = '', lastAt = 0;
function edit(tag, fn, opts) {
  const now = performance.now();
  // a swipe on the ruler is one undo step, not hundreds
  if (tag !== lastTag || now - lastAt > 900) { past.push(JSON.stringify({ proj, sel })); if (past.length > 80) past.shift(); }
  lastTag = tag; lastAt = now;
  fn();
  refresh(opts);
}
function undo() {
  const snap = past.pop();
  if (!snap) return;
  const s = JSON.parse(snap);
  proj = sanitize(s.proj); sel = s.sel; lastTag = '';
  refresh();
}
function select(next) { sel = next; refresh(); }

function refresh({ typing } = {}) {
  res = solve(proj);
  advice = check(proj, res);
  clash = new Map();
  for (const { a, b } of overlaps(res, proj.spacing)) {
    clash.set(a.part.id, [...(clash.get(a.part.id) || []), b.title]);
    clash.set(b.part.id, [...(clash.get(b.part.id) || []), a.title]);
  }
  if (sel.t === 'part' && !res.parts.has(sel.id)) sel = { t: 'src' };
  if (sel.t === 'end' && !res.ends.some((e) => e.id === sel.id && e.port === sel.port)) sel = { t: 'src' };
  try { localStorage.setItem(STORE, JSON.stringify(proj)); } catch {}
  one('[data-title]').textContent = proj.name || 'Untitled';
  one('[data-undo]').disabled = !past.length;
  one('[data-hint]').hidden = proj.parts.length > 0;
  one('[data-advice-count]').hidden = !advice.count;
  one('[data-advice-count]').textContent = advice.count;
  rebuild();
  dock(typing);
  hud();
}

/* ================= the 3D space ================= */
const stage = one('[data-stage]'), canvas = one('[data-view]'), labelsEl = one('[data-labels]');
let renderer = null;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch { one('[data-fail]').hidden = false; }
renderer?.setPixelRatio(Math.min(devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x000000, 50, 200);
const camera = new THREE.PerspectiveCamera(36, 1, 0.02, 3000);
const ISO = new THREE.Vector3(-0.45, 0.55, 0.72).normalize(), TOP = new THREE.Vector3(0, 1, 0.001).normalize();
camera.position.copy(ISO).multiplyScalar(14);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = !reduced;
controls.dampingFactor = 0.14;
controls.zoomToCursor = true;
controls.minDistance = 0.4;                     // close enough to look at a 5 cm nipple
controls.maxDistance = 400;
controls.maxPolarAngle = Math.PI * 0.94;
// drag slides the view by default; the turn button swaps it with rotating
function dragTurns(on) {
  controls.mouseButtons = { LEFT: on ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE };
  controls.touches = { ONE: on ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN, TWO: on ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE };
}
dragTurns(false);

scene.add(new THREE.HemisphereLight(0xffffff, 0x5c5c60, 1.7));
const sun = new THREE.DirectionalLight(0xffffff, 2.1);
sun.position.set(-4, 10, 6);
const fill = new THREE.DirectionalLight(0xffffff, 0.7);
fill.position.set(6, 3, -8);
scene.add(sun, fill);

const net = new THREE.Group(), pump = new THREE.Group();
scene.add(net, pump);
let grid = null;

const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const theme = {};
const root = document.documentElement, THEME = 'hw3d-theme', themeBtn = one('[data-theme-btn]');
try { const t = localStorage.getItem(THEME); if (t === 'light' || t === 'dark') root.dataset.theme = t; } catch {}
const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
const halo = new THREE.MeshBasicMaterial({ side: THREE.BackSide });   // outline around the selected part
const matColor = MATERIALS.map((m) => new THREE.Color(m.color));

function readTheme() {
  const cs = getComputedStyle(document.body);
  for (const k of ['bg', 'tile-2', 'ink', 'muted', 'grid', 'accent', 'water', 'ok', 'warn', 'bad']) theme[k] = new THREE.Color(cs.getPropertyValue(`--${k}`).trim());
  scene.background = theme.bg;
  scene.fog.color = theme.bg;
  halo.color = theme.ink;
  // pipe walls read as glass, and spray as water, on either background
  theme.glass = theme.ink.clone().lerp(theme.accent, 0.3);
  theme.drop = isDark() ? theme.water.clone().lerp(new THREE.Color(0xffffff), 0.35) : theme.water.clone();
  themeBtn.dataset.dark = String(isDark());
  if (grid) { scene.remove(grid); grid.geometry.dispose(); grid.material.dispose(); }
  grid = new THREE.GridHelper(480, 300, theme.grid, theme.grid);   // one square is a metre, near the pump
  grid.position.y = -0.5;
  scene.add(grid);
  buildPump();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readTheme(); rebuild(); });
themeBtn.addEventListener('click', () => {
  root.dataset.theme = isDark() ? 'light' : 'dark';
  try { localStorage.setItem(THEME, root.dataset.theme); } catch {}
  readTheme();
  rebuild();
});

// a cylinder from point a to point b
function tube(a, b, r, mat, sides = 22) {
  const A = a.isVector3 ? a : V(a), B = b.isVector3 ? b : V(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), sides, 1), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(Y, B.clone().sub(A).normalize());
  return m;
}
function empty(group) {
  group.traverse((o) => {
    if (!o.geometry) return;
    o.geometry.dispose();
    if (o.material !== halo) { o.material.emissiveMap?.dispose(); o.material.dispose(); }
  });
  group.clear();
}

let PUMP = 0.62, pumpDrawn = -1;   // the pump is drawn small, to leave the network the room, and a little bigger for each size up
function buildPump() {
  empty(pump);
  pumpDrawn = proj.src.pump;
  PUMP = 0.5 + 0.045 * pumpDrawn;
  pump.scale.setScalar(PUMP);
  const metal = (c, k = 1) => new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(k), roughness: 0.55, metalness: 0.2 });
  const grey = theme.muted, blue = theme.water;
  const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
  pump.add(
    box(2.3, 0.1, 1, -1.1, -0.45, 0, metal(grey, 0.55)),               // base plate
    box(2.6, 0.5 / PUMP - 0.5, 1.3, -1.1, -(0.5 / PUMP + 0.5) / 2, 0, metal(grey, 0.32)),   // the plinth that lifts it to pipe height
    box(0.5, 0.2, 0.6, -1.55, -0.34, 0, metal(grey, 0.55)),
    box(0.3, 0.2, 0.6, -0.62, -0.34, 0, metal(grey, 0.55)),
    tube([-2.05, 0, 0], [-1.05, 0, 0], 0.34, metal(blue, 0.62), 28),   // motor
    tube([-2.17, 0, 0], [-2.05, 0, 0], 0.3, metal(blue, 0.42), 28),
    tube([-1.05, 0, 0], [-0.84, 0, 0], 0.12, metal(grey, 0.8)),        // coupling
    tube([-0.84, 0, 0], [-0.44, 0, 0], 0.46, metal(grey), 32),         // pump casing
    tube([-0.44, 0, 0], [0, 0, 0], 0.17, metal(grey)),                 // discharge
    tube([-0.1, 0, 0], [0, 0, 0], 0.25, metal(grey, 0.8)),
    tube([-0.64, 0, 0.4], [-0.64, 0, 0.92], 0.15, metal(grey)),        // suction
    tube([-0.64, 0, 0.82], [-0.64, 0, 0.92], 0.22, metal(grey, 0.8)),
  );
  for (let x = -1.9; x < -1.15; x += 0.15) pump.add(tube([x, 0, 0], [x + 0.04, 0, 0], 0.38, metal(blue, 0.5), 28));   // cooling fins
}

// a soft round dot for water drops
const dropTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d'), grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.5, 'rgba(255,255,255,.9)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
})();
let pulse = null;

// red (none) → amber → green → blue (full pump pressure)
function ramp(t) {
  const stops = [theme.bad, theme.warn, theme.ok, theme.water];
  const x = Math.min(1, Math.max(0, t)) * 3, i = Math.min(2, Math.floor(x));
  return stops[i].clone().lerp(stops[i + 1], x - i);
}
const stateColor = (s) => (s === 'bad' ? theme.bad : s === 'warn' ? theme.warn : s === 'idle' ? theme.muted : theme.ok).clone();
// velocity → colour: grey where the water crawls, green through the working range, amber past the guide, red past the limit
const V_TOP = 3;
const V_STOPS = () => [[0, theme.muted], [V_LOW, theme.ok], [1.2, theme.ok], [V_GUIDE, theme.warn], [V_HIGH, theme.bad], [V_TOP, theme.bad]];
function vramp(v) {
  const stops = V_STOPS();
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) return stops[i - 1][1].clone().lerp(stops[i][1], (v - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
  return theme.bad.clone();
}
const topBar = () => Math.max(res.sum.p, 0.1);                  // the pressure the colour scale tops out at: what the pump gives now
const colourOf = (o, head) => (mode === 'pressure' ? ramp(head * BAR / topBar()) : mode === 'velocity' ? vramp(o.v) : matColor[o.m].clone());

// a pipe is a clear wall, tinted with the colour it stands for; the water is the stream of dots running through it
const crossed = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const WHITE = new THREE.Color(0xffffff);
function pipeShapes(o) {
  const a = o.f.p, b = o.outs[0].f.p, solid = mode === 'material';
  const wall = tube(a, b, o.r, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: solid ? 0.5 : 0.3, roughness: 0.1, depthWrite: false }), 26);
  const tint = (head) => (solid ? matColor[o.m].clone() : colourOf(o, head));
  shade(wall.geometry, tint(o.hin), tint(o.outs[0].h));
  wall.renderOrder = 2;
  if (o.q > 0) {
    const c = solid ? theme.drop.clone() : colourOf(o, (o.hin + o.outs[0].h) / 2);
    if (!solid && isDark()) c.lerp(WHITE, 0.4);          // lift the dots off a dark background
    streams.push({ p: a, d: o.f.d, u: o.f.u, w: crossed(o.f.d, o.f.u), len: o.len, r: o.r * 0.8, c, n: Math.min(360, Math.max(24, Math.round(o.len * (26 + 150 * o.r)))), speed: 0.25 + Math.min(o.v, 5) * 0.7 });
  }
  return [wall];
}
// colour runs from the pressure at the inlet to the pressure at the outlet
function shade(geo, c0, c1) {
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const c = pos.getY(i) < 0 ? c0 : c1; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

// the meshes for one part; called again a little fatter, in the halo material, to outline the selection
function shapes(o, grow, outline) {
  const f = o.f, r = o.r + grow;
  if (o.kind === 'pipe') return outline ? [tube(f.p, o.outs[0].f.p, r, outline)] : pipeShapes(o);
  if (o.dev) return outletShapes(o, grow, outline);
  const body = outline || new THREE.MeshStandardMaterial({ color: colourOf(o, o.hin).multiplyScalar(0.82), roughness: 0.5, metalness: 0.15 });
  const knob = outline || new THREE.MeshStandardMaterial({ color: theme.ink, roughness: 0.6, metalness: 0.1 });   // handles and handwheels
  const rb = o.r * 1.2 + grow, rc = o.r * 1.55 + grow, cl = 0.13;
  if (KINDS[o.kind].cap) {                                   // a socket over the pipe end, closed with a shallow dome
    const p = V(f.p), d = V(f.d), top = p.clone().addScaledVector(d, 0.22);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(rc, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), body);
    dome.position.copy(top);
    dome.quaternion.setFromUnitVectors(Y, d);
    dome.scale.y = 0.4;
    return [tube(p, top, rc, body), dome];
  }
  const out = [tube(f.p, V(f.p).addScaledVector(V(f.d), cl), rc, body)];                       // socket at the inlet
  for (const x of o.outs) out.push(tube(V(x.f.p).addScaledVector(V(x.f.d), -cl), x.f.p, rc, body));   // and at each outlet

  if (KINDS[o.kind].angle) {
    const bend = new THREE.Mesh(new THREE.TorusGeometry(o.R, rb, 14, 28, KINDS[o.kind].angle * Math.PI / 180), body);
    const x = V(o.n).negate(), y = V(f.d);
    bend.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
    bend.position.copy(V(f.p).addScaledVector(V(o.n), o.R));
    out.push(bend);
    return out;
  }
  const c = V(o.anchor), up = V(f.u), along = V(f.d);
  if (o.kind === 'tee') {
    out.push(tube(c, f.p, rb, body), ...o.outs.map((x) => tube(c, x.f.p, rb, body)));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(rb, 20, 14), body);
    ball.position.copy(c);
    out.push(ball);
    return out;
  }
  // valves: a body on the line, then whatever sits on top
  out.push(tube(f.p, o.outs[0].f.p, rb, body));
  const at = (h) => c.clone().addScaledVector(up, h);
  const blob = (k) => { const m = new THREE.Mesh(new THREE.SphereGeometry(rb * k, 22, 16), body); m.position.copy(c); return m; };
  const wheel = (h) => { const m = new THREE.Mesh(new THREE.TorusGeometry(Math.max(0.18, o.r * 1.5) + grow, 0.03 + grow, 8, 24), knob); m.position.copy(at(h)); m.quaternion.setFromUnitVectors(Z, up); return m; };
  const lever = (h) => tube(at(h), at(h).addScaledVector(along, Math.max(0.5, o.R * 1.3)), 0.04 + grow, knob, 10);
  if (o.kind === 'gate') out.push(tube(c, at(rb + 0.3), rb * 0.62, body), tube(at(rb + 0.3), at(rb + 0.42), 0.03 + grow, knob, 10), wheel(rb + 0.42));
  if (o.kind === 'globe') out.push(blob(1.5), tube(c, at(rb * 1.5 + 0.2), rb * 0.5, body), wheel(rb * 1.5 + 0.2));
  if (o.kind === 'ball') out.push(blob(1.35), tube(c, at(rb * 1.35 + 0.1), 0.05 + grow, knob, 10), lever(rb * 1.35 + 0.1));
  if (o.kind === 'bfly') out.push(tube(c.clone().addScaledVector(along, -0.07), c.clone().addScaledVector(along, 0.07), rb * 1.7, body), tube(c, at(rb * 1.7 + 0.12), 0.05 + grow, knob, 10), lever(rb * 1.7 + 0.12));
  if (o.kind === 'check') {
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.1 + grow, 0.28, 14), knob);   // points the way it lets water through
    arrow.position.copy(at(rb + 0.3));
    arrow.quaternion.setFromUnitVectors(Y, along);
    out.push(tube(c, at(rb + 0.14), rb * 0.85, body), arrow);
  }
  return out;
}

/* ----- water outlets: the head itself, the ground it wets, and the water in the air ----- */
const HEAD = { spray: 0.5, rotary: 0.5, rotor: 0.62, impact: 0.9, gun: 0.75, micro: 0.55, bubbler: 0.28, mist: 0.9, drip: 0.2 };   // height of the nozzle above the pipe end
const GREY = 0x6a7482, DARK = 0x394049, BRASS = 0xb9923f, RED = 0xd4553a, HOSE = 0x7a6552;
const flat = (a) => new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));   // angle on the ground → direction
const aimOf = (o) => Math.atan2(-o.aim[2], o.aim[0]);

function outletShapes(o, grow, outline) {
  const base = V(o.base), up = (h) => base.clone().addScaledVector(Y, h), aim = V(o.aim), g = grow;
  const mat = (c) => outline || new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.15 });
  const ball = (p, r, m) => { const b = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), m); b.position.copy(p); return b; };
  const body = mat(GREY), h = HEAD[o.kind], top = up(h);
  const out = [tube(o.f.p, base, Math.min(o.r, 0.12) + g, body, 14), ball(base, Math.min(o.r, 0.12) * 1.15 + g, body)];   // the stub that feeds it
  if (o.kind === 'drip') {
    const buried = o.part.bury, y = buried ? o.ground + 0.02 : o.ground + h;
    const from = new THREE.Vector3(base.x, y, base.z), to = from.clone().addScaledVector(aim, o.reach);
    const hose = tube(from, to, 0.05 + g, outline || new THREE.MeshStandardMaterial({ color: HOSE, roughness: 0.7, transparent: !!buried, opacity: buried ? 0.4 : 1 }), 12);
    out.push(tube(base, from, 0.05 + g, body, 10), hose);
    if (!outline && !buried) for (let i = 0; i < dripPoints(o); i++) out.push(ball(from.clone().lerp(to, (i + 0.5) / dripPoints(o)), 0.07, mat(theme.water)));
  } else if (o.kind === 'spray' || o.kind === 'rotary') {
    out.push(tube(base, up(h - 0.08), 0.1 + g, body, 18), tube(up(h - 0.08), up(h - 0.03), 0.125 + g, mat(DARK), 18), tube(up(h - 0.03), top, 0.055 + g, mat(o.kind === 'rotary' ? theme.water : DARK), 12));
  } else if (o.kind === 'rotor') {
    out.push(tube(base, up(h - 0.12), 0.14 + g, body, 20), tube(up(h - 0.12), top, 0.1 + g, mat(DARK), 18));
  } else if (o.kind === 'impact') {
    out.push(tube(base, up(h - 0.08), 0.045 + g, body, 12), ball(up(h - 0.02), 0.1 + g, mat(BRASS)), tube(top, top.clone().addScaledVector(aim, 0.28), 0.03 + g, mat(BRASS), 10));
  } else if (o.kind === 'gun') {
    // the barrel sits in its own group so it can swing round with the jet
    const barrel = new THREE.Group();
    barrel.position.copy(top);
    barrel.add(tube([0, 0, 0], [0.7, 0.31, 0], 0.07 + g, mat(RED), 14));
    barrel.rotation.y = aimOf(o);
    if (!outline) o.barrel = barrel;
    out.push(tube(base, top, 0.07 + g, body, 14), ball(top, 0.1 + g, body), barrel);
  } else if (o.kind === 'micro') {
    out.push(tube(base, top, 0.03 + g, body, 10), ball(top, 0.06 + g, mat(theme.water)));
  } else if (o.kind === 'bubbler') {
    out.push(tube(base, up(h - 0.05), 0.06 + g, body, 14), tube(up(h - 0.05), top, 0.12 + g, mat(DARK), 18));
  } else {
    const side = new THREE.Vector3(-aim.z, 0, aim.x);
    out.push(tube(base, top, 0.03 + g, body, 10),
      tube(top.clone().addScaledVector(aim, -0.14), top.clone().addScaledVector(aim, 0.14), 0.025 + g, body, 8),
      tube(top.clone().addScaledVector(side, -0.14), top.clone().addScaledVector(side, 0.14), 0.025 + g, body, 8));
  }
  return out;
}
const dripPoints = (o) => Math.min(20, Math.max(3, Math.round(o.reach / 0.9)));   // drippers drawn along a line; the real count is in the numbers

// the ground an outlet wets, drawn to the same compressed scale as the pipes, with its radius marked
function wetted(o) {
  const dev = KINDS[o.kind].dev, out = [];
  if (o.dev.q <= 0) return out;
  const tint = clash.has(o.part.id) ? theme.warn : theme.water;     // amber where this water lands on another outlet's ground
  const wash = () => new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.15, depthWrite: false, side: THREE.DoubleSide });
  const edge = () => new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
  const lay = (mesh, x, z) => { mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, o.ground, z); mesh.renderOrder = 1; return mesh; };
  if (dev.line) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(o.reach, 0.5), wash());
    strip.rotation.set(-Math.PI / 2, 0, aimOf(o));
    strip.position.set(o.base[0] + o.aim[0] * o.reach / 2, o.ground, o.base[2] + o.aim[2] * o.reach / 2);
    strip.renderOrder = 1;
    return [strip];
  }
  const a0 = aimOf(o), arc = o.dev.arc * Math.PI / 180, r = o.reach;
  out.push(lay(new THREE.Mesh(new THREE.CircleGeometry(r, 64, a0 - arc / 2, arc), wash()), o.base[0], o.base[2]),
    lay(new THREE.Mesh(new THREE.RingGeometry(r - 0.035, r, 64, 1, a0 - arc / 2, arc), edge()), o.base[0], o.base[2]));
  // the radius line that the readout's "r" refers to
  const from = new THREE.Vector3(o.base[0], o.ground + 0.01, o.base[2]), to = from.clone().addScaledVector(flat(a0), r);
  out.push(new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), new THREE.LineBasicMaterial({ color: theme.water, transparent: true, opacity: 0.8 })));
  return out;
}

// every outlet throws its own kind of water: a fan, turning streams, one sweeping jet, a bubbling dome, drips, or a hanging mist
const COUNT = { fan: 80, streams: 72, jet: 60, gun: 90, foam: 45, mist: 70, pour: 70 };
const FALL = 4.5;                  // how hard the picture's gravity pulls on poured water
let emitters = [], drops = null, seeds = null, streams = [], dots = null, grains = null;
const points = (count, size, colours) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  if (colours) geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const p = new THREE.Points(geo, new THREE.PointsMaterial({ size, map: dropTex, color: colours ? 0xffffff : theme.drop, vertexColors: !!colours, transparent: true, opacity: 0.95, depthWrite: false }));
  p.frustumCulled = false;
  p.renderOrder = 3;
  scene.add(p);
  return p;
};
const scrap = (p) => { if (p) { scene.remove(p); p.geometry.dispose(); p.material.dispose(); } };
// water leaving an open end: how fast it is drawn, the ground it falls to, how long it is in the air, where it lands
function pourOf(e) {
  if (e.q <= 0 || e.bar <= 0) return null;
  const speed = 1 + 0.55 * Math.min(e.v, 4), floor = Math.min(-0.5, e.f.p[1] - 0.3), up = e.f.d[1] * speed;
  const air = (up + Math.sqrt(up * up + 2 * FALL * (e.f.p[1] - floor))) / FALL;
  return { speed, floor, air, land: [e.f.p[0] + e.f.d[0] * speed * air, floor + 0.01, e.f.p[2] + e.f.d[2] * speed * air] };
}

function waterworks() {
  scrap(drops); scrap(dots);
  drops = dots = null;
  emitters = [];
  let total = 0;
  for (const o of res.order) {
    if (!o.dev || o.dev.q <= 0 || (o.kind === 'drip' && o.part.bury)) continue;
    const look = KINDS[o.kind].dev.look;
    const n = look === 'drip' ? dripPoints(o) * 3 : o.kind === 'micro' ? 40 : COUNT[look];
    emitters.push({ o, look, n, start: total, a0: aimOf(o), arc: o.dev.arc * Math.PI / 180, x: o.base[0], y: o.base[1] + HEAD[o.kind], z: o.base[2], g: o.ground, r: o.reach });
    total += n;
  }
  for (const e of res.ends) {
    const pour = pourOf(e);
    if (!pour) continue;
    emitters.push({ look: 'pour', n: COUNT.pour, start: total, p: e.f.p, d: e.f.d, u: e.f.u, w: crossed(e.f.d, e.f.u), r: e.r * 0.7, ...pour });
    total += COUNT.pour;
  }
  if (total) { seeds = Float32Array.from({ length: total * 3 }, Math.random); drops = points(total, 0.12); }

  let count = 0;
  for (const s of streams) { s.start = count; count += s.n; }
  if (count) {
    grains = Float32Array.from({ length: count * 3 }, Math.random);
    const colours = new Float32Array(count * 3);
    for (const s of streams) for (let i = 0; i < s.n; i++) colours.set([s.c.r, s.c.g, s.c.b], (s.start + i) * 3);
    dots = points(count, 0.075, colours);
  }
  rain(performance.now() / 1000);
}
const frac = (x) => x - Math.floor(x);
// where a sweeping head points at time t: round and round for a full circle, back and forth across a part circle
const sweep = (e, t, speed) => (e.arc > 6.2 ? e.a0 + t * speed : e.a0 + (Math.abs(2 * frac(t * speed / (2 * e.arc)) - 1) - 0.5) * e.arc);
// move every dot to where it is at time t; nothing is remembered between frames
function rain(t) {
  if (dots) {
    const pos = dots.geometry.attributes.position.array;
    for (const s of streams) {
      for (let i = 0; i < s.n; i++) {
        const j = (s.start + i) * 3, c = grains[j + 2];
        // quicker down the middle of the bore than along the wall
        const along = frac(grains[j] + t * s.speed * (1 - 0.6 * c) / s.len) * s.len, ring = s.r * Math.sqrt(c), turn = grains[j + 1] * 6.283;
        const cu = Math.cos(turn) * ring, cw = Math.sin(turn) * ring;
        pos[j] = s.p[0] + s.d[0] * along + s.u[0] * cu + s.w[0] * cw;
        pos[j + 1] = s.p[1] + s.d[1] * along + s.u[1] * cu + s.w[1] * cw;
        pos[j + 2] = s.p[2] + s.d[2] * along + s.u[2] * cu + s.w[2] * cw;
      }
    }
    dots.geometry.attributes.position.needsUpdate = true;
  }
  if (!drops) return;
  const pos = drops.geometry.attributes.position.array;
  for (const e of emitters) {
    if (e.o?.barrel) e.o.barrel.rotation.y = sweep(e, t, 0.35);
    for (let i = 0; i < e.n; i++) {
      const j = (e.start + i) * 3, a = seeds[j], b = seeds[j + 1], c = seeds[j + 2];
      let angle = 0, reach = 0, u = 0, peak = 0;
      if (e.look === 'pour') {
        // leaves along the pipe, spreads a little and falls to the ground
        u = frac(t / e.air + a);
        const air = u * e.air, ring = e.r * Math.sqrt(c) * (1 + 0.9 * u), cu = Math.cos(b * 6.283) * ring, cw = Math.sin(b * 6.283) * ring;
        pos[j] = e.p[0] + e.d[0] * e.speed * air + e.u[0] * cu + e.w[0] * cw;
        pos[j + 1] = e.p[1] + e.d[1] * e.speed * air - 0.5 * FALL * air * air + e.u[1] * cu + e.w[1] * cw;
        pos[j + 2] = e.p[2] + e.d[2] * e.speed * air + e.u[2] * cu + e.w[2] * cw;
        continue;
      }
      if (e.look === 'drip') {
        // a drop forms on each dripper and falls to the ground
        const k = i % (e.n / 3), at = (k + 0.5) / (e.n / 3) * e.r;
        u = frac(t * 0.8 + a);
        pos[j] = e.x + e.o.aim[0] * at; pos[j + 1] = e.g + (HEAD.drip - 0.04) * (1 - u * u); pos[j + 2] = e.z + e.o.aim[2] * at;
        continue;
      }
      if (e.look === 'mist') {
        // fine droplets hang around the nozzle and drift down slowly
        u = frac(t * 0.2 + a);
        angle = b * 6.283 + 0.5 * Math.sin(t * 0.6 + a * 9); reach = e.r * Math.sqrt(c) * (0.25 + 0.75 * u);
        pos[j] = e.x + Math.cos(angle) * reach; pos[j + 1] = e.y + 0.25 * frac(a * 7) - (e.y - e.g) * 0.6 * u * c; pos[j + 2] = e.z - Math.sin(angle) * reach;
        continue;
      }
      if (e.look === 'fan') { u = frac(t * 0.9 + a); angle = e.a0 + (b - 0.5) * e.arc; reach = e.r * (0.3 + 0.7 * c); peak = 0.12 * reach + 0.08; }
      else if (e.look === 'foam') { u = frac(t * 1.3 + a); angle = b * 6.283; reach = e.r * (0.35 + 0.65 * c); peak = 0.14; }
      else if (e.look === 'streams') {
        const s = i % 8;
        u = frac(t * 0.7 + a);
        angle = (e.arc > 6.2 ? e.a0 + s * 0.785 + t * 0.5 : e.a0 - e.arc / 2 + frac(s / 8 + t * 0.04) * e.arc) + (b - 0.5) * 0.04;
        reach = e.r * (0.6 + 0.2 * (s % 3)); peak = 0.16 * reach + 0.06;
      } else {
        // one jet: each drop keeps the direction the head had when it left, so the stream curves as the head turns
        const gun = e.look === 'gun', air = gun ? 1.3 : 0.9;
        u = frac(t / air + a);
        angle = sweep(e, t - u * air, gun ? 0.35 : 0.7) + (b - 0.5) * (gun ? 0.1 : 0.07);
        reach = e.r * (c < 0.25 ? 0.35 + c : 0.85 + 0.15 * c); peak = (gun ? 0.3 : 0.2) * reach;
      }
      pos[j] = e.x + Math.cos(angle) * reach * u;
      pos[j + 1] = e.y + peak * 4 * u * (1 - u) - (e.y - e.g) * u;
      pos[j + 2] = e.z - Math.sin(angle) * reach * u;
    }
  }
  drops.geometry.attributes.position.needsUpdate = true;
}

/* ----- the profile: a wall standing on the pipes whose height is the pressure (or the velocity) at that point -----
   It falls gently along a pipe as friction takes its share and steps down at fittings, so the whole network reads at a glance.
   The figures on it mark the points that matter: the pump, each tee and each end for pressure, each pipe for velocity. */
let profile = true, tags = [];
const buffer = (points, colours) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  if (colours) geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return geo;
};
function profileWall() {
  tags = [];
  if (!profile || mode === 'material' || !res.order.length) return [];
  const byBar = mode === 'pressure', top = topBar(), unit = byBar ? 'bar' : 'm/s';
  const tall = byBar ? (bar) => 1.7 * Math.min(1.3, Math.max(0, bar) / top) : (v) => 0.55 * Math.min(v, 3.5);
  const hue = byBar ? (bar) => ramp(bar / top) : vramp;
  const lift = (dir, f) => (Math.abs(dir.y) > 0.85 ? new THREE.Vector3(f.u[0], 0, f.u[2]).normalize() : Y);   // on a riser the wall stands out sideways
  const face = [], faceHue = [], rim = [], rimHue = [], guide = [];
  const put = (list, ...items) => { for (const v of items) list.push(v.x ?? v.r, v.y ?? v.g, v.z ?? v.b); };
  const tag = (value, state, at) => tags.push({ html: `<b>${f2(value)}</b> ${unit}`, state, pos: [at.x, at.y, at.z] });

  for (const o of res.order) {
    for (const x of o.outs) {
      const a = V(o.f.p), b = V(x.f.p), n = lift(b.clone().sub(a).normalize(), o.f);
      const va = byBar ? o.hin * BAR : o.v, vb = byBar ? x.h * BAR : x.v, ca = hue(va), cb = hue(vb);
      const a0 = a.addScaledVector(n, o.r), b0 = b.addScaledVector(n, o.r), a1 = a0.clone().addScaledVector(n, tall(va)), b1 = b0.clone().addScaledVector(n, tall(vb));
      put(face, a0, b0, b1, a0, b1, a1); put(faceHue, ca, cb, cb, ca, cb, ca);
      put(rim, a1, b1); put(rimHue, ca, cb);
      if (byBar || o.kind !== 'pipe') continue;
      put(guide, a0.clone().addScaledVector(n, tall(V_GUIDE)), b0.clone().addScaledVector(n, tall(V_GUIDE)));     // the 1.5 m/s line to read the wall against
      tag(o.v, o.q > 0 ? (o.v > V_HIGH ? 'bad' : o.v > V_GUIDE || o.v < V_LOW ? 'warn' : 'ok') : 'idle', a1.clone().lerp(b1, 0.5));
    }
  }
  if (byBar) {
    // a post from the pipe up to the top of the wall, with the pressure there written on it
    const post = (p, r, n, bar, state) => { const foot = V(p).addScaledVector(n, r), head = foot.clone().addScaledVector(n, tall(bar)); put(rim, foot, head); put(rimHue, hue(bar), hue(bar)); tag(bar, state, head); };
    post([0, 0, 0], res.order[0].r, Y, res.sum.p, 'none');
    for (const o of res.order) {
      if (o.kind === 'tee') post(o.anchor, o.r, lift(V(o.f.d), o.f), o.hin * BAR, o.state);
      else if (!o.outs.length) post(o.f.p, o.r, lift(V(o.f.d), o.f), o.hin * BAR, o.state);        // caps and outlets
    }
    for (const e of res.ends) post(e.f.p, e.r, lift(V(e.f.d), e.f), e.bar, e.state === 'idle' ? 'none' : e.state);
  }
  const sheet = new THREE.Mesh(buffer(face, faceHue), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }));
  sheet.renderOrder = 1;
  const out = [sheet, new THREE.LineSegments(buffer(rim, rimHue), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 }))];
  if (guide.length) out.push(new THREE.LineSegments(buffer(guide), new THREE.LineBasicMaterial({ color: theme.warn, transparent: true, opacity: 0.6 })));
  return out;
}

/* ----- labels: a live readout on the part you tap or point at; the labels button shows them all ----- */
let labs = [], labsDirty = true, showAll = false, hover = null;
const same = (a, b) => !!a && !!b && a.t === b.t && a.id === b.id && a.port === b.port;
function label(html, state, pos, r, pri, picked, tag) {
  const el = document.createElement('div');
  el.className = tag ? 'lab tag' : 'lab';
  el.dataset.s = state;
  if (picked) el.dataset.sel = '';
  el.innerHTML = html;
  labelsEl.append(el);
  labs.push({ el, pos: V(pos), r, pri: picked ? 0 : pri });
}

function rebuild() {
  if (!renderer) return;
  if (pumpDrawn !== proj.src.pump) buildPump();
  empty(net);
  streams = []; pulse = null;
  const put = (meshes) => { if (meshes.length) net.add(...meshes); };   // some parts have nothing to draw: a dry outlet wets no ground
  for (const o of res.order) {
    put(shapes(o, 0));
    if (o.dev) {
      put(wetted(o));
      if (o.kind === 'bubbler' && o.dev.q > 0) {             // the bubbling dome over the head
        const foam = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, roughness: 0.9 }));
        foam.position.set(o.base[0], o.base[1] + HEAD.bubbler + 0.05, o.base[2]);
        foam.scale.y = 0.6;
        net.add(foam);
      }
    }
    if (sel.t === 'part' && sel.id === o.part.id) put(shapes(o, 0.05, halo));
  }
  put(profileWall());
  waterworks();
  // every open end is an outlet, and the place the next part connects
  for (const e of res.ends) {
    const on = sel.t === 'end' && sel.id === e.id && sel.port === e.port;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(on ? 0.22 : 0.17, 18, 12), new THREE.MeshBasicMaterial({ color: on ? theme.ink : stateColor(e.state) }));
    dot.position.copy(V(e.at));
    net.add(dot);
    if (on) pulse = dot;
    const pour = pourOf(e);
    if (pour) {                                           // the puddle where the poured water lands
      const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.3 + 0.12 * Math.min(e.v, 4), 32), new THREE.MeshBasicMaterial({ color: theme.water, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }));
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set(...pour.land);
      puddle.renderOrder = 1;
      net.add(puddle);
    }
  }
  if (sel.t === 'src') {
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.5 * PUMP + 0.12, 1.5 * PUMP + 0.19, 64), new THREE.MeshBasicMaterial({ color: theme.ink, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(-1.1 * PUMP, -0.49, 0);
    net.add(ring);
  }
  relabel();
}

function relabel() {
  labelsEl.textContent = ''; labs = [];
  const wanted = (target) => showAll || same(target, sel) || same(target, hover);
  for (const o of res.order) {
    const target = { t: 'part', id: o.part.id };
    if (!wanted(target)) continue;
    const text = o.kind === 'pipe' ? `<b>${f2(o.v)}</b> m/s · <b>${f2(o.low * BAR)}</b> bar`
      : KINDS[o.kind].cap ? `Cap · <b>${f2(o.low * BAR)}</b> bar`
      : o.dev ? `${KINDS[o.kind].short} <b>${flow(o.dev.q)[0]}</b> ${flow(o.dev.q)[1]} · <b>${f2(o.dev.bar)}</b> bar · ${o.dev.r === undefined ? `${o.dev.n} drippers` : `r ${o.dev.r.toFixed(1)} m`}`
      : `${KINDS[o.kind].short} <b>${f2(o.v)}</b> m/s · <b>${f2(o.low * BAR)}</b> bar`;
    label(text, o.state, o.anchor, o.kind === 'pipe' ? o.r : o.r * 1.6, o.kind === 'pipe' ? 3 : 4, same(target, sel));
  }
  for (const e of res.ends) {
    const target = { t: 'end', id: e.id, port: e.port };
    if (proj.parts.length && wanted(target)) label(res.sum.demand ? 'Open end · dry' : `Outlet <b>${f2(e.bar)}</b> bar · ${trim(e.q, 2)} m³/h`, e.state, e.at, 0.22, 2, same(target, sel));
  }
  if (wanted({ t: 'src' })) label(`<b>${res.sum.pump.name} pump</b> ${trim(res.sum.q, 2)} m³/h · ${f2(res.sum.p)} bar`, 'none', [-1.1 * PUMP, 0.5 * PUMP, 0], 0, 1, sel.t === 'src');
  if (profile && mode !== 'material' && !showAll) for (const t of tags) label(t.html, t.state, t.pos, 0, 5, false, true);
  for (const l of labs) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
  labs.sort((a, b) => a.pri - b.pri);
  labsDirty = true;
}

let W = 1, H = 1;
const tmp = new THREE.Vector3();
// screen position of a point, and how many pixels one unit is at that depth
function toScreen(v) {
  const depth = -tmp.copy(v).applyMatrix4(camera.matrixWorldInverse).z;
  if (depth <= camera.near) return null;
  tmp.copy(v).project(camera);
  return { x: (tmp.x * 0.5 + 0.5) * W, y: (0.5 - tmp.y * 0.5) * H, px: H / (2 * Math.tan(camera.fov * Math.PI / 360)) / depth };
}
// place labels by priority and hide the ones that would sit on top of another
function placeLabels() {
  const placed = [];
  for (const l of labs) {
    const s = toScreen(l.pos);
    let ok = !!s;
    if (ok) {
      const x = Math.round(s.x - l.w / 2), y = Math.round(s.y - l.r * s.px - 8 - l.h);
      ok = x + l.w > 0 && y + l.h > 0 && x < W && y < H && !placed.some((q) => x < q.x + q.w + 4 && x + l.w + 4 > q.x && y < q.y + q.h + 3 && y + l.h + 3 > q.y);
      if (ok) { placed.push({ x, y, w: l.w, h: l.h }); l.el.style.transform = `translate(${x}px, ${y}px)`; }
    }
    l.el.toggleAttribute('data-off', !ok);
  }
}

/* ----- picking: the part nearest the tap, measured on screen so thin pipes are easy to hit ----- */
function pick(x, y, touch) {
  let best = null, bestD = Infinity;
  const point = (target, p, r) => { const s = toScreen(V(p)); if (s) { const d = Math.hypot(x - s.x, y - s.y) - r * s.px; if (d < bestD) { bestD = d; best = target; } } };
  const line = (target, a, b, r) => {
    const A = toScreen(V(a)), B = toScreen(V(b));
    if (!A || !B) return;
    const dx = B.x - A.x, dy = B.y - A.y, len = dx * dx + dy * dy;
    const t = len ? Math.min(1, Math.max(0, ((x - A.x) * dx + (y - A.y) * dy) / len)) : 0;
    const d = Math.hypot(x - (A.x + dx * t), y - (A.y + dy * t)) - r * (A.px + (B.px - A.px) * t);
    if (d < bestD) { bestD = d; best = target; }
  };
  for (const o of res.order) {
    const target = { t: 'part', id: o.part.id };
    if (o.kind === 'pipe') line(target, o.f.p, o.outs[0].f.p, o.r);
    else { line(target, o.f.p, o.anchor, o.r * 1.5); for (const out of o.outs) line(target, o.anchor, out.f.p, o.r * 1.5); if (o.tail) line(target, o.base, o.tail, 0.2); }
  }
  for (const e of res.ends) point({ t: 'end', id: e.id, port: e.port }, e.at, 0.4);   // generous, so an end wins over the pipe behind it
  point({ t: 'src' }, [-1.1 * PUMP, 0, 0], 0.9 * PUMP);
  return bestD <= (touch ? 22 : 10) ? best : null;
}
let down = null;
canvas.addEventListener('pointerdown', (e) => { down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; });
canvas.addEventListener('pointerup', (e) => {
  const from = down;
  down = null;
  if (!from || !e.isPrimary || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) return;   // that was a drag
  const box = canvas.getBoundingClientRect();
  const hit = pick(e.clientX - box.left, e.clientY - box.top, e.pointerType !== 'mouse');
  if (hit) select(hit);
});
// with a mouse, pointing at a part is enough to read it
const pointAt = (hit) => { if (same(hit, hover) || (!hit && !hover)) return; hover = hit; canvas.style.cursor = hit ? 'pointer' : ''; relabel(); };
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || e.buttons) return;
  const box = canvas.getBoundingClientRect();
  pointAt(pick(e.clientX - box.left, e.clientY - box.top, false));
});
canvas.addEventListener('pointerleave', () => pointAt(null));

/* ----- camera: glide to a new framing ----- */
let flight = null, zoom = null;
const distance = () => camera.position.distanceTo(controls.target);
const inRange = (dist) => Math.min(controls.maxDistance, Math.max(controls.minDistance, dist));
function fly(target, dist, dir, instant) {
  const off = camera.position.clone().sub(controls.target);
  zoom = null;
  flight = {
    t0: performance.now(), ms: instant || reduced ? 0 : 520,
    a: controls.target.clone(), b: target.clone(),
    d0: off.clone().normalize(), d1: (dir || off).clone().normalize(),
    l0: off.length(), l1: inRange(dist),
  };
}
controls.addEventListener('start', () => { flight = null; zoom = null; });

// wheel and trackpad: set a distance to ease towards, keeping the point under the cursor where it is
const ray = new THREE.Raycaster(), ground = new THREE.Plane(), ndc = new THREE.Vector2();
stage.addEventListener('wheel', (e) => {
  if (e.target !== canvas) return;
  e.preventDefault();
  e.stopPropagation();                    // the orbit controls would jump straight there
  flight = null;
  const box = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
  ray.setFromCamera(ndc, camera);
  ground.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), controls.target);
  const at = ray.ray.intersectPlane(ground, new THREE.Vector3()) || controls.target.clone();
  const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * H : e.deltaY;
  zoom = { at, goal: inRange((zoom ? zoom.goal : distance()) * Math.exp(px * (e.ctrlKey ? 0.012 : 0.0016))) };
}, { capture: true, passive: false });

// where to aim and how far back to sit so the whole network, wetted ground included, fills the view from direction `dir`
function framing(dir) {
  const pts = [[-2.3, -0.8, -0.6], [0.3, 0.7, 1], [-2.3, 0.7, 1], [0.3, -0.8, -0.6]].map((p) => V(p).multiplyScalar(PUMP));
  for (const o of res.order) {
    pts.push(V(o.f.p));
    for (const x of o.outs) pts.push(V(x.f.p));
    if (!o.dev) continue;
    const r = o.dev.q > 0 ? o.reach : 0.5;
    for (let a = 0; a < 6.2; a += 0.785) pts.push(new THREE.Vector3(o.base[0] + Math.cos(a) * r, o.ground, o.base[2] + Math.sin(a) * r));
    pts.push(V(o.base).addScaledVector(Y, 1));
  }
  for (const e of res.ends) { pts.push(V(e.at)); const pour = pourOf(e); if (pour) pts.push(V(pour.land)); }
  const box = new THREE.Box3().setFromPoints(pts), center = box.getCenter(new THREE.Vector3());
  const half = camera.fov * Math.PI / 360, eye = camera.clone(), p = new THREE.Vector3();
  const way = (dir || camera.position.clone().sub(controls.target)).clone().normalize();
  let dist = box.getSize(p).length() / Math.sin(Math.min(half, Math.atan(Math.tan(half) * eye.aspect))) + 2;
  // look, measure how much of the picture the points take up, then re-centre and move in; a few rounds settle it
  for (let i = 0; i < 5; i++) {
    eye.position.copy(center).addScaledVector(way, dist);
    eye.lookAt(center);
    eye.updateMatrixWorld();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of pts) { p.copy(q).project(eye); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const tall = dist * Math.tan(half);
    center.addScaledVector(p.setFromMatrixColumn(eye.matrixWorld, 0), (x0 + x1) / 2 * tall * eye.aspect).addScaledVector(p.setFromMatrixColumn(eye.matrixWorld, 1), (y0 + y1) / 2 * tall);
    dist *= Math.max((x1 - x0) / 2, (y1 - y0) / 2, 0.02) / 0.8;      // leave a margin for the readouts and buttons round the edge
  }
  return { center, dist: Math.max(dist, 2) };
}
// frame the whole network; once it is too big for that, keep the newest part in view instead
function fit(focus, instant) {
  const view = framing();
  if (view.dist > MAX_FIT && focus) fly(V(focus), MAX_FIT, null, instant);
  else fly(view.center, view.dist, null, instant);
}

all('[data-view-btn]').forEach((b) => b.addEventListener('click', () => {
  const what = b.dataset.viewBtn;
  if (what === 'in' || what === 'out') return fly(controls.target, distance() * (what === 'in' ? 0.7 : 1.43));
  if (what === 'fit') return fit();
  const on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', String(on));
  if (what === 'turn') dragTurns(on);
  if (what === 'labels') { showAll = on; relabel(); }
  if (what === 'plan') fly(controls.target, distance(), on ? TOP : ISO);
}));

/* ----- colour mode ----- */
function legend() {
  const dot = (c, text) => `<em style="--c:${c}">${text}</em>`;
  // a scale bar with its values marked, and what the wall above the pipes stands for
  const bar = (css, marks, unit) => `<span class="scale" style="background:${css}">${marks.map(([at, text]) => `<b style="left:${at}%">${text}</b>`).join('')}</span><span>${unit}</span>`;
  const top = topBar(), walls = profile ? '<span class="wall">wall height = ' : '';
  one('[data-legend]').innerHTML = mode === 'pressure' ? `${bar('linear-gradient(to right, var(--bad), var(--warn), var(--ok), var(--water))', [[0, '0'], [50, f2(top / 2)], [100, f2(top)]], 'bar')}${walls && `${walls}pressure</span>`}`
    : mode === 'velocity' ? `${bar(`linear-gradient(to right, ${V_STOPS().map(([v, c]) => `#${c.getHexString()} ${v / V_TOP * 100}%`).join(', ')})`, [[0, '0'], [V_LOW / V_TOP * 100, V_LOW], [V_GUIDE / V_TOP * 100, V_GUIDE], [V_HIGH / V_TOP * 100, '2'], [100, V_TOP]], 'm/s')}${walls && `${walls}velocity · line = ${V_GUIDE} m/s</span>`}`
    : [...new Set(res.order.filter((o) => o.kind === 'pipe').map((o) => o.m))].map((m) => dot(MATERIALS[m].color, MATERIALS[m].short)).join('');
}
all('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  mode = b.dataset.mode;
  all('[data-mode]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
  rebuild();
  legend();
}));
one('[data-profile]').addEventListener('click', (e) => {
  profile = !profile;
  e.currentTarget.setAttribute('aria-pressed', String(profile));
  rebuild();
  legend();
});

/* ----- summary across the top of the view ----- */
function hud() {
  const { sum } = res, h = (k) => one(`[data-h="${k}"]`);
  h('q').textContent = trim(sum.q, sum.q < 10 ? 2 : 1);
  h('q').closest('div').dataset.s = sum.short ? 'warn' : 'ok';
  h('p').textContent = f2(sum.p);
  h('low').textContent = sum.lowest ? f2(sum.lowest.bar) : '–';
  h('fast').textContent = sum.fastest ? f2(sum.fastest.v) : '–';
  one('[data-hs="low"]').dataset.s = sum.lowest ? sum.lowest.state : 'idle';
  one('[data-hs="fast"]').dataset.s = sum.fastest && sum.fastest.v > 1.5 ? (sum.fastest.v > 2 ? 'bad' : 'warn') : 'ok';
  legend();
}

/* ================= the dock: adjust the selected part, connect the next one ================= */
const suggest = one('[data-suggest]'), input = one('[data-value]'), ruler = one('[data-ruler]'), track = one('[data-track]');
const presets = one('[data-presets]'), choices = one('[data-choices]'), tabsEl = one('[data-tabs]'), addEl = one('[data-add]');

// the tabs offered for the current selection; getters look the part up fresh, since undo replaces the project
function tabsFor() {
  const num = (key, k, obj) => ({ key, k, panel: 'num', f: FIELDS[key], get: () => obj()[key], set: (n) => { obj()[key] = clamp(key, n); }, text: () => (key === 'l' ? metres(obj().l) : `${trim(obj()[key], FIELDS[key].dec)} ${FIELDS[key].unit}`) });
  const choice = (key, k, obj, options) => ({ key, k, panel: 'choice', options, get: () => obj()[key], set: (v) => { obj()[key] = v; }, text: () => options.find((o) => o.v === obj()[key])?.short ?? '' });
  // a water outlet can only go on an end that is still open
  const tail = [{ key: 'add', k: 'Connect', panel: 'add', text: () => '+ Part' }, ...(isOpen(attachAt()) ? [{ key: 'out', k: 'Water', panel: 'out', text: () => '+ Outlet' }] : [])];
  if (sel.t === 'end') return tail;
  if (sel.t === 'src') {
    // the pump comes in market sizes; its delivery size and its pressure follow from the size picked
    const src = () => proj.src, pumps = choice('pump', 'Pump', src, PUMPS.map((p, i) => ({ v: i, name: p.name, short: p.name, sub: `${p.inch} · to ${p.qmax} m³/h` })));
    return res.sum.demand ? [pumps, ...tail] : [pumps, num('q', 'Flow', src), ...tail];       // with outlets fitted, they decide the flow
  }
  const kind = part().kind, k = KINDS[kind];
  const turns = Object.entries(TURNS).map(([v, name]) => ({ v, name, short: name }));
  if (k.cap) return [{ key: 'note', k: 'End cap', panel: 'note', text: () => 'Closed' }];
  if (k.dev) {
    const dev = k.dev;
    const size = choice('size', dev.line ? 'Dripper' : 'Nozzle', part, dev.sizes.map((s, i) => ({ v: i, name: s.name, short: s.name, sub: dev.line ? 'each' : `${flowText(s.q)} · ${s.r} m` })));
    if (dev.line) return [num('dl', 'Length', part), size, choice('gap', 'Spacing', part, GAPS.map((g) => ({ v: g, name: `Every ${g} cm`, short: `${g} cm` }))), choice('bury', 'Laid', part, [{ v: 0, name: 'On the surface', short: 'Surface' }, { v: 1, name: 'Buried', short: 'Buried', sub: 'sub-surface' }]), choice('reg', 'Regulator', part, [{ v: 0, name: 'None', short: 'None' }, { v: 1, name: 'Fitted', short: 'Fitted', sub: `holds ${dev.p0} bar` }])];
    const reg = choice('reg', 'Regulator', part, [{ v: 0, name: 'None', short: 'None' }, { v: 1, name: 'Fitted', short: 'Fitted', sub: `holds ${dev.p0} bar` }]);
    // how far it throws: the radius screw turns a sprinkler down to three quarters of its nozzle's throw
    const o = res.parts.get(sel.id), full = o && o.dev.r ? o.dev.r / ((part().cov || 100) / 100) : 0;
    const cover = dev.rain ? [choice('cov', 'Coverage', part, COVERS.map((c) => ({ v: c, name: c === 100 ? 'Full throw' : `${c}%`, short: `${c}%`, sub: full ? `r ${(full * c / 100).toFixed(1)} m` : '' })))] : [];
    return dev.arc ? [size, choice('arc', 'Arc', part, ARCS.map((a) => ({ v: a, name: a === 360 ? 'Full circle' : a === 180 ? 'Half circle' : 'Quarter circle', short: `${a}°`, sub: `${a}°` }))), ...cover, reg] : [size, ...cover, reg];
  }
  if (kind === 'pipe') return [num('l', 'Length', part), num('d', 'Diameter', part), choice('m', 'Material', part, MATERIALS.map((m, i) => ({ v: i, name: m.name, short: m.short, sub: `C ${m.C}` }))), ...tail];
  if (k.angle) return [choice('turn', 'Turns', part, turns), ...tail];
  // once outlets decide the flow, the share setting has nothing to do
  if (kind === 'tee') return [choice('turn', 'Branch', part, turns), choice('thru', 'Run', part, [{ v: 0, name: 'Straight on', short: 'Straight', sub: `K ${k.K}` }, { v: 1, name: 'Opposite side', short: 'Opposite', sub: `K ${k.Kb}` }]), ...(res.sum.demand ? [] : [num('share', 'To branch', part)]), ...tail];
  return tail;
}

let tabs = [], cur = null, sig = '';
const selKind = () => (sel.t === 'part' ? part().kind : sel.t);
// a ruler's stops: listed on the field when they are uneven (pipe length, standard diameters), else every step from min to max
const stopsOf = (f) => (f.scale ??= Array.from({ length: Math.round((f.max - f.min) / f.step) + 1 }, (_, i) => Number((f.min + i * f.step).toFixed(f.dec))));
const tickOf = (f) => f.tick || TICK;
const within = (f, i) => Math.min(stopsOf(f).length - 1, Math.max(0, i));
// the stop nearest the current value; a typed value can sit between two
const index = () => { const s = stopsOf(cur.f), v = cur.get(); let best = 0; for (let i = 1; i < s.length; i++) if (Math.abs(s[i] - v) < Math.abs(s[best] - v)) best = i; return best; };
function dock(typing) {
  tabs = tabsFor();
  cur = tabs.find((t) => t.key === tabFor[selKind()]) || tabs[0];
  const next = `${sel.t}:${sel.id}:${sel.port}:${cur.key}:${tabs.length}`;
  if (next !== sig) { sig = next; mount(); }
  sync(typing);
}

// lay out the tabs and the panel for the chosen one
function mount() {
  tabsEl.innerHTML = tabs.map((t) => `<button type="button" role="tab" class="tab" data-tab="${t.key}" aria-selected="${t === cur}"><span class="tab-k">${t.k}</span><span class="tab-v" data-tab-v="${t.key}"></span></button>`).join('');
  for (const p of all('[data-panel]')) p.hidden = p.dataset.panel !== cur.panel;
  if (cur.panel === 'num') {
    const f = cur.f;
    one('[data-value-label]').textContent = f.label;
    one('[data-unit]').textContent = f.unit;
    input.min = f.min; input.max = f.max; input.step = f.step;
    input.inputMode = f.dec ? 'decimal' : 'numeric';
    ruler.setAttribute('aria-label', f.label);
    ruler.setAttribute('aria-valuemin', f.min);
    ruler.setAttribute('aria-valuemax', f.max);
    // ruler marks: a tall labelled tick at every round value
    const stops = stopsOf(f), tick = tickOf(f);
    const marked = f.marks ? (v) => f.marks.includes(v) : (v) => Math.abs(v / f.major - Math.round(v / f.major)) < 1e-6;
    ruler.style.setProperty('--tick', `${tick}px`);
    track.style.width = `${(stops.length - 1) * tick + 1}px`;
    track.innerHTML = stops.map((v, i) => (marked(v) ? `<i class="major" style="left:${i * tick}px"><span>${v}</span></i>` : '')).join('');
    presets.innerHTML = f.presets.map((p) => `<button type="button" class="chip" data-preset="${p}" aria-pressed="false" aria-label="${p} ${f.unit}">${p}</button>`).join('');
    ruler.scrollLeft = index() * tick;
  }
  if (cur.panel === 'choice') {
    choices.setAttribute('aria-label', cur.k);
    choices.innerHTML = cur.options.map((o) => `<button type="button" class="mat" role="radio" data-choice="${o.v}" aria-checked="false"><span>${o.name}</span>${o.sub ? `<small>${o.sub}</small>` : ''}</button>`).join('');
  }
}

// what the header says about the selection: [title, state, verdict, detail, suggested size]
function describe() {
  const { sum } = res;
  const pumpName = `Pump · ${sum.pump.name} · ${sum.pump.out} mm (${sum.pump.inch}) delivery`;
  if (sel.t === 'src' && sum.demand) {
    if (!sum.flowing) return [pumpName, 'idle', 'No flow', 'no pressure reaches the outlets'];
    const small = sum.short || (advice.need && !advice.need.ok);
    const word = small ? 'Pump too small' : { ok: 'All good', idle: 'All good', warn: 'Needs a look', bad: 'Problem' }[sum.state];
    return [pumpName, small && sum.state === 'ok' ? 'warn' : sum.state, word, `gives ${f2(sum.p)} bar at the ${flowText(sum.q)} that ${sum.outlets} outlets take · ${trim(sum.pipeLen)} m of pipe`];
  }
  if (sel.t === 'src') {
    if (!sum.flowing) return [pumpName, 'idle', 'Closed', 'every end is capped, so nothing flows'];
    const word = sum.short ? 'Pump too small' : { ok: 'All good', idle: 'All good', warn: 'Needs a look', bad: 'Problem' }[sum.state];
    return [pumpName, sum.short && sum.state === 'ok' ? 'warn' : sum.state, word, `gives ${f2(sum.p)} bar at ${trim(sum.q)} m³/h${proj.parts.length ? ` · ${sum.pipes} pipes · ${trim(sum.pipeLen)} m · ${sum.fittings} fittings` : ' · nothing connected yet'}`];
  }
  if (sel.t === 'end') {
    const e = res.ends.find((x) => x.id === sel.id && x.port === sel.port);
    if (sum.demand) return ['Open end', e.state === 'bad' ? 'bad' : 'idle', 'Dry', `no outlet fitted here yet · ${f2(e.bar)} bar waiting`];
    const word = { ok: 'Outlet', idle: 'No flow', warn: 'Low pressure', bad: 'No pressure' }[e.state];
    return ['Open end', e.state, word, `${f2(e.bar)} bar · ${trim(e.q, 2)} m³/h${e.z ? ` · ${e.z > 0 ? '+' : ''}${trim(e.z)} m high` : ''}`];
  }
  const o = res.parts.get(sel.id), a = o.outs[0];
  if (KINDS[o.kind].cap) return [`${o.title} · ${o.d} mm`, o.state, o.label, `holds ${f2(o.low * BAR)} bar · no water passes`];
  if (o.dev) {
    const d = o.dev, why = o.state === 'ok' ? null : o.why;
    const facts = d.n ? [`${d.n} drippers give ${flowText(d.q)}`, `${f2(d.bar)} bar in, ${f2(d.endBar)} at the far end`]
      : [`${flowText(d.q)} at ${f2(d.bar)} bar${d.reg ? `, regulated to ${f2(d.at)}` : ''}`, `covers ${d.area.toFixed(0)} m², ${d.r.toFixed(1)} m${d.arc < 360 ? ` over ${d.arc}°` : ''}`, d.rain ? `${d.rain.toFixed(0)} mm/h` : null];
    const meets = clash.get(o.part.id);
    if (meets && o.state === 'ok') return [o.title, 'warn', 'Overlaps', [`water lands on ${meets.join(', ')}'s ground`, ...facts].join(' · ')];
    return [o.title, o.state, o.label, [why, ...facts].filter(Boolean).join(' · ')];
  }
  if (o.kind === 'pipe') return [`${o.title} · ${trim(o.q, 2)} m³/h`, o.state, o.label, [o.state === 'ok' ? null : o.why, `loses ${fBar(a.loss * BAR)} bar`, o.dz ? `${o.dz > 0 ? 'climb costs' : 'drop gives'} ${fBar(Math.abs(o.dz) * BAR)} bar` : null].filter(Boolean).join(' · '), o.tip];
  if (o.kind === 'tee') return [`${o.title} · ${o.d} mm`, o.state, o.label, `run ${trim(a.q, 2)} · branch ${trim(o.outs[1].q, 2)} m³/h`];
  return [`${o.title} · ${o.d} mm`, o.state, o.label, `${f2(o.v)} m/s · loses ${fBar(a.loss * BAR)} bar`];
}

// bring every readout in the dock up to date
function sync(typing) {
  const [title, state, word, detail, tip] = describe();
  document.body.dataset.state = state;
  one('[data-sel-title]').textContent = title;
  one('[data-status]').textContent = word;
  one('[data-reason]').textContent = `· ${detail}`;
  suggest.hidden = !tip;
  if (tip) { suggest.dataset.size = tip; suggest.textContent = `Try ${tip} mm`; }
  one('[data-delete]').hidden = sel.t !== 'part';
  for (const t of tabs) one(`[data-tab-v="${t.key}"]`).textContent = t.text();

  if (cur.panel === 'num') {
    const f = cur.f, tick = tickOf(f), text = f.plain ? String(cur.get()) : cur.get().toFixed(f.dec);
    if (!typing) input.value = text;
    input.style.width = `${Math.max(2, input.value.length) + 0.4}ch`;
    ruler.setAttribute('aria-valuenow', cur.get());
    ruler.setAttribute('aria-valuetext', `${text} ${f.unit}`);
    if (!folded() && Math.round(ruler.scrollLeft / tick) !== index()) ruler.scrollLeft = index() * tick;
    all('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.preset) === cur.get())));
  }
  if (cur.panel === 'choice') all('[data-choice]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.choice === String(cur.get()))));
  if (cur.panel === 'add') {
    const o = sel.t === 'part' && res.parts.get(sel.id);
    const follows = o && proj.parts.some((p) => p.up === sel.id && p.port === 0);
    one('[data-kind="cap"]').disabled = !isOpen(attachAt());   // a cap only fits an open end
    one('[data-add-sum]').textContent = sel.t === 'end' ? 'Connects to this open end.'
      : sel.t === 'src' ? (proj.parts.length ? 'Goes in right after the pump.' : 'Pick the first part. It connects to the pump.')
      : follows ? `Goes in right after ${o.title.toLowerCase()}, before what follows.` : `Connects to the end of ${o.title.toLowerCase()}.`;
  }
}
// where the next part connects: the chosen open end, or straight after the selected part
const attachAt = () => (sel.t === 'end' ? { id: sel.id, port: sel.port } : { id: sel.t === 'src' ? 0 : sel.id, port: 0 });
const isOpen = (at) => !proj.parts.some((p) => p.up === at.id && p.port === at.port);
const setValue = (n, typing) => edit(`set:${sig}`, () => cur.set(n), { typing });

// the dock folds down to its header and tabs to give the 3D space the room; tapping a tab opens it again
const dockEl = one('.dock'), grab = one('[data-grab]'), FOLD = 'hw3d-dock';
const folded = () => dockEl.dataset.min === 'true';
function fold(on) {
  dockEl.dataset.min = String(on);
  grab.setAttribute('aria-expanded', String(!on));
  try { localStorage.setItem(FOLD, on ? 'min' : ''); } catch {}
  if (!on && cur) sync();                                // the ruler lost its place while it was hidden
}
grab.addEventListener('click', () => fold(!folded()));
tabsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { tabFor[selKind()] = b.dataset.tab; fold(false); dock(); } });

/* ----- ruler ----- */
ruler.addEventListener('scroll', () => {
  if (cur.panel !== 'num' || folded()) return;
  const i = within(cur.f, Math.round(ruler.scrollLeft / tickOf(cur.f)));
  if (i !== index()) setValue(stopsOf(cur.f)[i]);        // only when the ruler has moved to another stop, so a typed in-between value stays
}, { passive: true });
// settle exactly on a tick when the swipe ends
const settle = () => { if (cur.panel === 'num' && !folded()) ruler.scrollTo({ left: index() * tickOf(cur.f), behavior: reduced ? 'auto' : 'smooth' }); };
let settleTimer;
if ('onscrollend' in window) ruler.addEventListener('scrollend', settle);
else ruler.addEventListener('scroll', () => { clearTimeout(settleTimer); settleTimer = setTimeout(settle, 140); }, { passive: true });
// mouse: drag or wheel
let drag = null;
ruler.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { drag = { x: e.clientX, left: ruler.scrollLeft }; ruler.setPointerCapture(e.pointerId); } });
ruler.addEventListener('pointermove', (e) => { if (drag) ruler.scrollLeft = drag.left - (e.clientX - drag.x); });
ruler.addEventListener('pointerup', () => { drag = null; });
ruler.addEventListener('pointercancel', () => { drag = null; });
ruler.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); ruler.scrollLeft += e.deltaY; } }, { passive: false });
ruler.addEventListener('keydown', (e) => {
  const i = index();
  const to = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, PageUp: i + 10, PageDown: i - 10, Home: 0, End: Infinity }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  setValue(stopsOf(cur.f)[within(cur.f, to)]);
});

/* ----- − / + (hold to repeat), typed value, quick values, choices ----- */
all('[data-step]').forEach((b) => {
  const step = () => {
    const s = stopsOf(cur.f), i = index(), v = cur.get(), up = Number(b.dataset.step) > 0;
    // from a typed value between two stops, go to the stop on that side first
    setValue(s[within(cur.f, up ? (s[i] > v ? i : i + 1) : (s[i] < v ? i : i - 1))]);
  };
  let hold, repeat;
  const stop = () => { clearTimeout(hold); clearInterval(repeat); };
  b.addEventListener('pointerdown', () => { step(); hold = setTimeout(() => { repeat = setInterval(step, 55); }, 380); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
  b.addEventListener('click', (e) => { if (e.detail === 0) step(); });   // keyboard
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});
input.addEventListener('input', () => { if (input.value !== '' && !Number.isNaN(Number(input.value))) setValue(Number(input.value), true); });
input.addEventListener('change', () => setValue(Number(input.value) || cur.f.def));
input.addEventListener('focus', () => input.select());
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
presets.addEventListener('click', (e) => { const b = e.target.closest('[data-preset]'); if (b) setValue(Number(b.dataset.preset)); });
choices.addEventListener('click', (e) => {
  const b = e.target.closest('[data-choice]');
  if (b) edit(`set:${sig}`, () => cur.set(cur.options.find((o) => String(o.v) === b.dataset.choice).v));
});
suggest.addEventListener('click', () => edit(`size:${sel.id}`, () => { part().d = clamp('d', suggest.dataset.size); }));

/* ----- connect the next part, remove one ----- */
const GLYPH = {
  pipe: 'M3 12h18', e90: 'M3 18h8a6 6 0 0 0 6-6V4', e45: 'M3 18h7l9-9', tee: 'M3 16h18M12 16V5',
  gate: 'M4 9l16 8V9L4 17zM12 13V6M9 6h6', ball: 'M4 9l16 8V9L4 17zM12 13V7h6', bfly: 'M4 9l16 8V9L4 17zM12 6v14',
  check: 'M5 8v10l9-5zM18 8v10', globe: 'M4 10l16 8v-8L4 18zM12 14V7M9 5h6M9 7h6', cap: 'M3 12h11M14 6h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3z',
  spray: 'M12 21v-9M4 11a8 8 0 0 1 16 0M8 11a4 4 0 0 1 8 0', rotary: 'M12 21v-9M12 12L5 5M12 12l7-7M12 12V3M12 12H3M12 12h9',
  rotor: 'M10 21v-8h4v8M14 13c2-5 5-7 8-7M14 13c-2-3-5-4-8-4', impact: 'M12 21v-9M12 12l9-6M9 8l5 6M3 9l3-1',
  gun: 'M5 21l4-7 4 7M9 14l11-8M17 4l4 3M21 6l1-1', micro: 'M12 21V10M6 9a6 6 0 0 1 12 0M12 9v.01',
  bubbler: 'M12 21v-6M8 15h8M6 12a6 5 0 0 1 12 0M9 9a3 2.5 0 0 1 6 0', drip: 'M3 7h18M7 11v3M12 11v6M17 11v3',
  mist: 'M12 21v-8M6 10v.01M10 7v.01M14 10v.01M18 7v.01M8 4v.01M16 4v.01M12 10v.01',
};
const card = ([kind, k]) => `<button type="button" class="fit" data-kind="${kind}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${GLYPH[kind]}" /></svg><span class="fit-n">${k.name}</span><span class="fit-k">${kind === 'pipe' ? 'length · size' : kind === 'tee' ? `K ${k.K} / ${k.Kb}` : k.cap ? 'closes the end' : k.dev ? `${k.dev.pmin}–${k.dev.pmax} bar` : `K ${k.K}`}</span></button>`;
const outEl = one('[data-out]');
addEl.innerHTML = Object.entries(KINDS).filter(([, k]) => !k.dev).map(card).join('');
outEl.innerHTML = Object.entries(KINDS).filter(([, k]) => k.dev).map(card).join('');
one('[data-out-sum]').textContent = 'What delivers the water here. It closes this end.';
for (const el of [addEl, outEl]) el.addEventListener('click', (e) => {
  const b = e.target.closest('[data-kind]');
  if (!b) return;
  if (b.disabled) return;
  const at = attachAt();
  let made;
  edit(`add:${proj.nid}`, () => {
    made = addPart(proj, at, b.dataset.kind);
    delete tabFor[made.kind];                 // open the new part on its first setting
    sel = { t: 'part', id: made.id };
  });
  fit(res.parts.get(made.id).anchor);
});
function removeSelected() {
  if (sel.t !== 'part') return;
  edit(`del:${sel.id}`, () => { const at = removePart(proj, sel.id); sel = at.id ? { t: 'part', id: at.id } : { t: 'src' }; });
}
one('[data-delete]').addEventListener('click', removeSelected);
one('[data-undo]').addEventListener('click', undo);
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, dialog')) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && document.activeElement === document.body) { e.preventDefault(); removeSelected(); }
});

/* ================= sheets: how it works, and the project ================= */
const sheet = one('[data-sheet]'), projectSheet = one('[data-project-sheet]'), adviceSheet = one('[data-advice-sheet]');
one('[data-info]').addEventListener('click', () => sheet.showModal());
all('[data-project-open]').forEach((b) => b.addEventListener('click', () => { say(''); nameInput.value = proj.name; renderSaved(); projectSheet.showModal(); }));
for (const d of [sheet, projectSheet, adviceSheet]) {
  one('[data-close]', d).addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}

/* ----- the advisor: the pump the network needs, one-tap fixes, watering in turns, and what to order ----- */
const adviceEl = one('[data-advice]');
let adviceNote = '';
function renderAdvice() {
  const { list, need } = advice, { sum } = res, pump = sum.pump, order = bill(proj, res);
  const fixable = list.some((x) => x.fix && x.level !== 'info');
  const turns = need && !need.ok ? zones(proj) : undefined;         // only worth working out when the pump cannot run everything at once
  const rows = (items, fn) => items.map(fn).join('');
  adviceEl.innerHTML = `
    <div class="duty">${need
    ? `<p class="duty-k">Pump duty</p><p class="duty-v">${flowText(need.q)} at ${f2(need.bar)} bar</p><p>That runs every outlet at its rated pressure; ${esc(need.hardest)} is the hardest to reach. The ${pump.name} pump gives ${f2(need.gives)} bar at that flow${need.ok ? ', so it is enough.' : ', which is not enough.'}</p>`
    : `<p class="duty-k">Pump</p><p class="duty-v">${pump.name} · ${f2(sum.p)} bar at ${trim(sum.q)} m³/h</p><p>Fit water outlets on the open ends and this will show the flow and pressure the pump must give.</p>`}</div>
    <div class="share-row"><button type="button" class="btn btn-primary" data-do="size">Auto-size pipes</button><button type="button" class="btn" data-do="all"${fixable ? '' : ' disabled'}>Apply fixes</button><button type="button" class="btn" data-do="undo"${past.length ? '' : ' disabled'}>Undo</button></div>
    <p class="share-msg" aria-live="polite">${esc(adviceNote)}</p>
    <h3>Sprinkler spacing</h3>
    <div class="seg spacing" role="radiogroup" aria-label="Sprinkler spacing">
      <button type="button" role="radio" data-spacing="apart" aria-checked="${proj.spacing === 'apart'}">Keep apart</button>
      <button type="button" role="radio" data-spacing="h2h" aria-checked="${proj.spacing === 'h2h'}">Head-to-head</button>
    </div>
    <p>${proj.spacing === 'h2h' ? 'Lawn sprinklers throw to each other on purpose, for even watering. Flo only flags heads closer than that, and different kinds of sprinkler sharing ground.' : 'No outlet may wet another\u2019s ground. Every overlap is flagged.'}</p>
    <h3>Checks</h3>
    <ul class="issues">${rows(list, (x, i) => `<li data-s="${x.level}"><button type="button" class="issue" data-goto="${i}"${x.at ? '' : ' disabled'}>${esc(x.text)}</button>${x.fix ? `<button type="button" class="btn" data-fix="${i}">${esc(x.fix.label)}</button>` : ''}</li>`) || '<li data-s="ok"><span class="issue">Nothing to fix. Every pipe and outlet is inside its range.</span></li>'}</ul>
    ${turns === undefined ? '' : turns ? `<h3>Watering in turns</h3><p>This pump cannot run every outlet at once. It can run them as ${turns.length} zones, one after another, with a valve on each:</p><ol class="zones">${rows(turns, (z, i) => `<li><b>Zone ${i + 1}</b> · ${flowText(z.q)} at ${f2(z.bar)} bar<span>${esc(z.titles.join(', '))}</span></li>`)}</ol>` : '<h3>Watering in turns</h3><p>Even one outlet at a time is too much for this pump. It needs a bigger pump or wider pipes.</p>'}
    <h3>Materials</h3>
    <table class="bill"><tbody><tr><td>${order.pump}</td><td>1</td></tr>${rows(order.pipes, (p) => `<tr><td>${p.d} mm ${p.name} pipe</td><td>${trim(p.n)} m</td></tr>`)}${rows(order.fittings, (f) => `<tr><td>${f.d} mm ${f.name.toLowerCase()}</td><td>${f.n}</td></tr>`)}${rows(order.outlets, (o) => `<tr><td>${o.name}, ${o.detail}</td><td>${o.n}</td></tr>`)}</tbody></table>`;
}
one('[data-advice-open]').addEventListener('click', () => { adviceNote = ''; renderAdvice(); adviceSheet.showModal(); });
adviceEl.addEventListener('click', (e) => {
  const go = e.target.closest('[data-goto]'), fix = e.target.closest('[data-fix]'), act = e.target.closest('[data-do]')?.dataset.do;
  if (go) { select(advice.list[go.dataset.goto].at); adviceSheet.close(); return; }
  const spacing = e.target.closest('[data-spacing]')?.dataset.spacing;
  if (spacing) {
    if (spacing !== proj.spacing) { edit('spacing', () => { proj.spacing = spacing; }); adviceNote = spacing === 'h2h' ? 'Now allowing head-to-head overlap between sprinklers of one kind.' : 'Now flagging every overlap.'; }
    renderAdvice();
    return;
  }
  if (fix) {
    const item = advice.list[fix.dataset.fix];
    edit(`fix:${past.length}`, () => item.fix.apply(proj));
    adviceNote = `Done: ${item.fix.label.toLowerCase()}.`;
  } else if (act === 'size') {
    let n = 0;
    edit(`size:${past.length}`, () => { n = autoSize(proj); });
    adviceNote = n ? `${n} pipe${n > 1 ? 's' : ''} resized.` : 'Every pipe is already the right size.';
  } else if (act === 'all') {
    // one fix can uncover another (a new pump changes every pressure), so go round until nothing is left
    let n = 0;
    edit(`all:${past.length}`, () => {
      for (let round = 0; round < 5; round++) {
        const todo = check(proj, solve(proj)).list.filter((x) => x.fix && x.level !== 'info');
        if (!todo.length) break;
        for (const x of todo) { x.fix.apply(proj); n++; }
      }
    });
    adviceNote = `${n} fix${n === 1 ? '' : 'es'} applied.`;
  } else if (act === 'undo') { undo(); adviceNote = 'Undone.'; } else return;
  renderAdvice();
});

/* ----- save: named projects kept on this device ----- */
const nameInput = one('[data-name]'), savedList = one('[data-saved]');
const say = (msg) => { one('[data-share-msg]').textContent = msg; };
const readSaved = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || []; } catch { return []; } };
const writeSaved = (list) => { try { localStorage.setItem(SAVED, JSON.stringify(list)); } catch {} renderSaved(); };
nameInput.addEventListener('input', () => { proj.name = nameInput.value.trim(); refresh(); });
function renderSaved() {
  const list = readSaved();
  savedList.innerHTML = list.length ? list.map((s, i) => {
    const pipes = (s.parts || []).filter((p) => p.kind === 'pipe');
    return `<li><button type="button" class="saved-load" data-load="${i}"><b>${esc(s.name)}</b><span>${pipes.length} pipes · ${trim(pipes.reduce((t, p) => t + (Number(p.l) || 0), 0))} m · ${(s.parts || []).length - pipes.length} fittings · ${esc(s.src?.q)} m³/h</span></button><button type="button" class="icon-btn" data-del="${i}" aria-label="Delete ${esc(s.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" /></svg></button></li>`;
  }).join('') : '<li><span class="empty">Nothing saved yet. Name this project and tap Save.</span></li>';
}
one('[data-save-form]').addEventListener('submit', (e) => {
  e.preventDefault();
  const list = readSaved();
  if (!proj.name) { proj.name = `Project ${list.length + 1}`; nameInput.value = proj.name; }
  const at = list.findIndex((s) => s.name === proj.name);
  const copy = JSON.parse(JSON.stringify(proj));
  if (at >= 0) list[at] = copy; else list.unshift(copy);
  writeSaved(list);
  refresh();
  say(at >= 0 ? `Updated “${proj.name}”.` : `Saved “${proj.name}”.`);
});
// before the project is replaced, put unsaved work in the saved list, so opening the demo or a new project never loses it
function keep() {
  if (!proj.parts.length || proj.name === DEMO_NAME) return null;
  const list = readSaved(), copy = JSON.parse(JSON.stringify(proj));
  if (list.some((s) => JSON.stringify(s) === JSON.stringify(copy))) return null;
  copy.name ||= `Untitled, ${new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
  const at = list.findIndex((s) => s.name === copy.name);
  if (at >= 0) list[at] = copy; else list.unshift(copy);
  writeSaved(list);
  return copy.name;
}
let toastTimer;
function toast(text) {
  const el = one('[data-toast]');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}
one('[data-demo]').addEventListener('click', () => {
  const kept = keep();
  load(demoProject());
  projectSheet.close();
  toast(`Demo open${kept ? `, and your work is saved as “${kept}”` : ''}. It has a few faults: tap ✦ to find and fix them.`);
});

function load(next) {
  edit('open', () => { proj = sanitize(next); sel = { t: 'src' }; tabFor.src = proj.parts.length ? 'pump' : 'add'; });
  nameInput.value = proj.name;
  fit();
}
savedList.addEventListener('click', (e) => {
  const chosen = e.target.closest('[data-load]'), del = e.target.closest('[data-del]');
  const list = readSaved();
  if (chosen) { load(list[chosen.dataset.load]); projectSheet.close(); }
  if (del) { list.splice(del.dataset.del, 1); writeSaved(list); }
});

/* ----- the report drawing: the same 3D view on white, seen whole, with every part numbered and marked ----- */
function drawing() {
  if (!renderer) return '';
  const w = 1800, h = 1160;
  const keep = { theme: root.dataset.theme, pos: camera.position.clone(), target: controls.target.clone(), aspect: camera.aspect, W, H, sel, hover, ratio: renderer.getPixelRatio() };
  root.dataset.theme = 'light';
  sel = { t: 'none' }; hover = null; flight = null; zoom = null;
  readTheme();
  scene.background = new THREE.Color(0xffffff);
  scene.fog.near = 1e5; scene.fog.far = 1e6;
  grid.visible = false;
  rebuild();
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const view = framing(ISO);
  camera.position.copy(view.center).addScaledVector(ISO, view.dist * 1.14);   // a little further back leaves room for the markings
  camera.lookAt(view.center);
  camera.updateMatrixWorld();
  renderer.render(scene, camera);
  const sheet = document.createElement('canvas');
  sheet.width = w; sheet.height = h;
  const g = sheet.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.drawImage(canvas, 0, 0, w, h);
  W = w; H = h;
  markings(g);

  // put the live view back exactly as it was
  if (keep.theme) root.dataset.theme = keep.theme; else delete root.dataset.theme;
  ({ sel, hover, W, H } = keep);
  readTheme();
  rebuild();
  renderer.setPixelRatio(keep.ratio);
  renderer.setSize(W, H, false);
  camera.aspect = keep.aspect;
  camera.updateProjectionMatrix();
  camera.position.copy(keep.pos);
  controls.target.copy(keep.target);
  controls.update();
  return sheet.toDataURL('image/png');
}

// a numbered balloon on every part, matching the "No." column of the tables, with its size or name beside it
function markings(g) {
  const R = 17, placed = [];
  const clear = (r) => r.x > 6 && r.y > 6 && r.x + r.w < W - 6 && r.y + r.h < H - 6 && !placed.some((q) => r.x < q.x + q.w + 5 && r.x + r.w + 5 > q.x && r.y < q.y + q.h + 5 && r.y + r.h + 5 > q.y);
  const spots = [[0, -1], [0.8, -0.7], [-0.8, -0.7], [1, 0], [-1, 0], [0, 1], [0.8, 0.7], [-0.8, 0.7]];
  g.textBaseline = 'middle';
  // keep the markings off the drawing itself: block a patch round every part and along every pipe
  const block = (pos, half = 15) => { const s = toScreen(pos.isVector3 ? pos : V(pos)); if (s) placed.push({ x: s.x - half, y: s.y - half, w: 2 * half, h: 2 * half }); };
  block([-1.1 * PUMP, 0, 0], 30);
  for (const o of res.order) {
    block(o.anchor);
    if (o.kind === 'pipe') for (const t of [0.15, 0.32, 0.68, 0.85]) block(V(o.f.p).lerp(V(o.outs[0].f.p), t));
    if (o.dev) block([o.base[0], o.base[1] + HEAD[o.kind], o.base[2]], 20);
  }
  const mark = (pos, no, text) => {
    const s = toScreen(V(pos));
    if (!s) return;
    g.font = '500 21px system-ui, -apple-system, sans-serif';
    const tw = text ? g.measureText(text).width + 12 : 0;
    // try close and above first, then further out, then without the words
    let spot = null;
    for (const words of text ? [true, false] : [false]) {
      for (const far of [52, 88, 130, 180]) {
        for (const [dx, dy] of spots) {
          const cx = s.x + dx * far, cy = s.y + dy * far, left = dx < 0;
          const box = { x: cx - R - (words && left ? tw : 0), y: cy - R, w: 2 * R + (words ? tw : 0), h: 2 * R };
          if (clear(box)) { spot = { cx, cy, left, words, box }; break; }
        }
        if (spot) break;
      }
      if (spot) break;
    }
    if (!spot) spot = { cx: s.x, cy: s.y - 52, left: false, words: false, box: { x: s.x - R, y: s.y - 52 - R, w: 2 * R, h: 2 * R } };
    placed.push(spot.box);
    g.strokeStyle = '#111'; g.fillStyle = '#111'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(spot.cx, spot.cy); g.stroke();
    g.beginPath(); g.arc(s.x, s.y, 3.5, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.arc(spot.cx, spot.cy, R, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#111'; g.textAlign = 'center';
    g.font = `700 ${String(no).length > 2 ? 15 : 19}px system-ui, -apple-system, sans-serif`;
    g.fillText(no, spot.cx, spot.cy + 1);
    if (spot.words) {
      g.font = '500 21px system-ui, -apple-system, sans-serif';
      g.textAlign = spot.left ? 'right' : 'left';
      const tx = spot.cx + (spot.left ? -R - 6 : R + 6);
      g.lineWidth = 5; g.strokeStyle = '#fff'; g.strokeText(text, tx, spot.cy + 1);
      g.fillText(text, tx, spot.cy + 1);
    }
  };
  // pipes carry their size, outlets their name and reach; fittings just the number, the table has the rest
  const words = (o) => (o.kind === 'pipe' ? `${o.d} mm × ${metres(o.part.l)}` : o.dev ? `${KINDS[o.kind].short}${o.dev.n ? ` ${o.part.dl} m` : ` r ${o.dev.r.toFixed(1)} m`}` : '');
  mark([-1.1 * PUMP, 0.3 * PUMP, 0], 'P', `${res.sum.pump.name} pump`);
  // pipes and outlets get first pick of the space, fittings fill in after
  const numbered = res.order.map((o, i) => [o, i + 1]);
  for (const [o, no] of numbered) if (o.kind === 'pipe' || o.dev) mark(o.dev ? [o.base[0], o.base[1] + HEAD[o.kind], o.base[2]] : o.anchor, no, words(o));
  for (const [o, no] of numbered) if (o.kind !== 'pipe' && !o.dev) mark(o.anchor, no, words(o));
}

/* ----- share: link, printable report ----- */
function fillReport() {
  const { sum } = res;
  const row = (k, v) => `<tr><th>${k}</th><td class="n">${v}</td></tr>`;
  const shot = drawing();
  const size = (o) => (o.kind === 'pipe' ? `${o.d} mm ${MATERIALS[o.m].short}, ${metres(o.part.l)}` : o.dev ? o.dev.size.name : `${o.d} mm`);
  const both = (o, fn) => o.outs.map(fn).join(' / ');
  const no = new Map(res.order.map((o, i) => [o, i + 1]));
  const devs = res.order.filter((o) => o.dev);
  const { need, list } = advice, order = bill(proj, res), turns = need && !need.ok ? zones(proj) : undefined;
  const wets = (d) => (d.n ? `${d.n} drippers, ${d.perM.toFixed(1)} L/h per m` : `r ${d.r.toFixed(1)} m${d.arc < 360 ? `, ${d.arc}°` : ''} (${d.area.toFixed(0)} m²)`);
  one('[data-report]').innerHTML = `
    ${window.floMark ? window.floMark('mark') : ''}
    <h1>Pipe network${proj.name ? ` — ${esc(proj.name)}` : ''}</h1>
    <p class="meta">Flo · Hazen–Williams · ${new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}</p>
    ${shot ? `<img alt="" src="${shot}" /><p class="cap">Schematic, not to scale. Numbers match the tables below; P is the pump. Shaded ground is what each outlet wets.</p>` : ''}
    <h2>Summary</h2>
    <table>${row('Pump', `${sum.pump.name} (${sum.pump.kw} kW), ${sum.pump.out} mm (${sum.pump.inch}) delivery`)}${row(sum.demand ? 'Flow the outlets take' : 'Design flow', `${f2(sum.q)} m³/h (${(sum.q / 3.6).toFixed(2)} L/s)`)}${row('Pressure at the pump at that flow', `${f2(sum.p)} bar`)}${need ? row('Pump duty for rated pressure at every outlet', `${flowText(need.q)} at ${f2(need.bar)} bar — this pump ${need.ok ? 'meets it' : 'does not meet it'}`) : ''}${row('Sprinkler spacing', proj.spacing === 'h2h' ? 'Head-to-head: sprinklers of one kind may throw to each other' : 'Kept apart: no outlet wets another\u2019s ground')}${row('Pipe', `${sum.pipes} runs, ${trim(sum.pipeLen)} m`)}${row('Fittings', sum.fittings)}${sum.demand ? row('Water outlets', devs.length) : ''}${sum.lowest ? row(sum.demand ? 'Lowest outlet pressure' : 'Lowest open-end pressure', `${f2(sum.lowest.bar)} bar${sum.lowest.title ? ` (${sum.lowest.title})` : ''}`) : row('Outlets', 'none: every end is capped')}${sum.fastest ? row('Fastest pipe', `${f2(sum.fastest.v)} m/s (${sum.fastest.title})`) : ''}</table>
    <h2>Parts, from the pump downstream</h2>
    <table><thead><tr><th>No.</th><th>Part</th><th>Size</th><th class="n">Flow m³/h</th><th class="n">Velocity m/s</th><th class="n">Loss bar</th><th class="n">Pressure after, bar</th><th>Check</th></tr></thead>
    <tbody>${res.order.map((o) => `<tr><td>${no.get(o)}</td><td>${o.title}${o.kind === 'tee' ? ' (run / branch)' : ''}</td><td>${size(o)}</td><td class="n">${o.kind === 'tee' ? both(o, (x) => trim(x.q, 2)) : trim(o.q, 3)}</td><td class="n">${f2(o.v)}</td><td class="n">${both(o, (x) => fBar(x.loss * BAR)) || '–'}</td><td class="n">${both(o, (x) => f2(x.h * BAR)) || f2(o.low * BAR)}</td><td>${o.label}</td></tr>`).join('')}</tbody></table>
    ${devs.length ? `<h2>Water outlets</h2>
    <table><thead><tr><th>No.</th><th>Outlet</th><th>Fitted with</th><th class="n">Pressure bar</th><th class="n">Works at bar</th><th class="n">Flow</th><th>Wets</th><th class="n">Rate mm/h</th><th>Check</th></tr></thead>
    <tbody>${devs.map((o) => { const k = KINDS[o.kind].dev, d = o.dev; return `<tr><td>${no.get(o)}</td><td>${o.title}</td><td>${d.size.name}${o.part.cov && o.part.cov < 100 ? `, throw turned to ${o.part.cov}%` : ''}${d.n ? `, every ${o.part.gap} cm, ${o.part.dl} m${o.part.bury ? ', buried' : ''}` : ''}</td><td class="n">${f2(d.bar)}</td><td class="n">${k.pmin}–${k.pmax}</td><td class="n">${flowText(d.q)}</td><td>${wets(d)}</td><td class="n">${d.rain ? d.rain.toFixed(0) : '–'}</td><td>${o.label}${o.state === 'ok' ? '' : `: ${o.why}`}</td></tr>`; }).join('')}</tbody></table>` : ''}
    ${res.ends.length ? `<h2>Open ends</h2>
    <table><thead><tr><th>After</th><th class="n">Flow m³/h</th><th class="n">Pressure bar</th><th class="n">Height m</th></tr></thead>
    <tbody>${res.ends.map((e) => `<tr><td>${e.id ? `${no.get(res.parts.get(e.id))}. ${res.parts.get(e.id).title}` : 'Pump'}${e.port ? ' (branch)' : ''}</td><td class="n">${sum.demand ? 'dry' : trim(e.q, 2)}</td><td class="n">${f2(e.bar)}</td><td class="n">${trim(e.z)}</td></tr>`).join('')}</tbody></table>` : ''}
    <h2>Design check</h2>
    ${list.length ? `<ul>${list.map((x) => `<li>${esc(x.text)}${x.fix ? ` Suggested: ${esc(x.fix.label.toLowerCase())}.` : ''}</li>`).join('')}</ul>` : '<p>Nothing to fix. Every pipe and outlet is inside its range.</p>'}
    ${turns ? `<p>This pump cannot run every outlet at once. It can run them as ${turns.length} zones, one after another:</p><ol>${turns.map((z) => `<li>${flowText(z.q)} at ${f2(z.bar)} bar: ${esc(z.titles.join(', '))}</li>`).join('')}</ol>` : ''}
    <h2>Materials</h2>
    <table><thead><tr><th>Item</th><th class="n">Quantity</th></tr></thead>
    <tbody><tr><td>${order.pump}</td><td class="n">1</td></tr>${order.pipes.map((p) => `<tr><td>${p.d} mm ${p.name} pipe</td><td class="n">${trim(p.n)} m</td></tr>`).join('')}${order.fittings.map((f) => `<tr><td>${f.d} mm ${f.name.toLowerCase()}</td><td class="n">${f.n}</td></tr>`).join('')}${order.outlets.map((o) => `<tr><td>${o.name}, ${o.detail}</td><td class="n">${o.n}</td></tr>`).join('')}</tbody></table>
    <p class="fine">Indicative only. Pump pressure from a typical curve for its size. Pipe friction by Hazen–Williams; fittings by K × v² / 2g with typical K values for fully open valves. ${sum.demand ? 'Outlet flow and throw are scaled from typical catalogue figures at rated pressure (flow with the square root of pressure, throw with pressure to the power 0.4; pressure-compensating outlets hold their flow). Application rate is at head-to-head square spacing.' : 'No water outlets are fitted, so the design flow is shared out to the open ends as set at each tee.'} Final sizing should be confirmed per project in design software and against the chosen products' own charts.</p>`;
}
const local = ['localhost', '127.0.0.1', ''].includes(location.hostname);
projectSheet.addEventListener('click', async (e) => {
  const how = e.target.closest('[data-share]')?.dataset.share;
  if (!how) return;
  if (how === 'new') { keep(); load(blank()); projectSheet.close(); return; }
  if (how === 'pdf') { fillReport(); projectSheet.close(); setTimeout(() => window.print(), 80); return; }
  const link = `${location.origin}${location.pathname}#p=${pack(JSON.stringify(proj))}`;
  try {
    if (navigator.share) await navigator.share({ title: proj.name || 'Pipe network', url: link });
    else { await navigator.clipboard.writeText(link); say(`Link copied.${local ? ' It only opens on this device until the page is hosted online.' : ''}`); }
  } catch (err) { if (err.name !== 'AbortError') say(link); }
});

/* ================= go ================= */
one('[data-hint]').textContent = 'Water starts at the pump. Add the first pipe below, or open the demo from the project menu.';
try { fold(localStorage.getItem(FOLD) === 'min' && proj.parts.length > 0); } catch { fold(false); }
readTheme();
refresh();

if (renderer) {
  let first = true;
  new ResizeObserver(() => {
    W = stage.clientWidth; H = stage.clientHeight;
    if (!W || !H) return;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    if (first) { first = false; fit(null, true); }
    labsDirty = true;
  }).observe(stage);

  const seenPos = new THREE.Vector3(), seenRot = new THREE.Quaternion();
  let last = performance.now();
  const frame = (now) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (flight) {
      const k = flight.ms ? Math.min(1, (now - flight.t0) / flight.ms) : 1, ease = 1 - Math.pow(1 - k, 3);
      controls.target.lerpVectors(flight.a, flight.b, ease);
      camera.position.copy(controls.target).addScaledVector(flight.d0.clone().lerp(flight.d1, ease).normalize(), flight.l0 + (flight.l1 - flight.l0) * ease);
      if (k === 1) flight = null;
    }
    if (zoom) {
      const now = distance(), k = reduced ? 1 : 1 - Math.exp(-dt * 8);
      const next = Math.abs(zoom.goal - now) < now * 0.002 ? zoom.goal : now + (zoom.goal - now) * k;
      camera.position.sub(zoom.at).multiplyScalar(next / now).add(zoom.at);
      controls.target.sub(zoom.at).multiplyScalar(next / now).add(zoom.at);
      if (next === zoom.goal) zoom = null;
    }
    controls.update();
    if (!reduced) rain(now / 1000);
    if (pulse && !reduced) pulse.scale.setScalar(1 + 0.18 * Math.sin(now / 240));
    const dist = distance();
    scene.fog.near = dist * 1.6; scene.fog.far = dist * 5 + 30;
    renderer.render(scene, camera);
    if (labsDirty || !seenPos.equals(camera.position) || !seenRot.equals(camera.quaternion)) {
      seenPos.copy(camera.position); seenRot.copy(camera.quaternion);
      labsDirty = false;
      placeLabels();
    }
  };
  requestAnimationFrame(frame);

  // as the opening fades, the camera eases in onto the network
  addEventListener('flo:start', () => {
    const view = framing(ISO);
    camera.position.copy(view.center).addScaledVector(TOP.clone().lerp(ISO, 0.7).normalize(), view.dist * 1.35);
    controls.target.copy(view.center);
    fly(view.center, view.dist, ISO);
    flight.ms = reduced ? 0 : 1100;
  });
}
