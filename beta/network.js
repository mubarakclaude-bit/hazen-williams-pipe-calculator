/* ---------- Flo: pipe network model + hydraulics (no DOM, no drawing) ---------- */

export const G = 9.81;
export const BAR = 0.0981;            // bar per metre of water
export const V_LOW = 0.3, V_GUIDE = 1.5, V_HIGH = 2;
export const P_LOW = 1;               // bar; outlets below this are flagged
export const SIZES = [16, 20, 25, 32, 40, 50, 63, 75, 90, 110, 125, 140, 160, 200, 250];

// the values a ruler stops at, when they are not evenly spaced: [from, to, step] stretches joined end to end
const stops = (...runs) => runs.flatMap(([from, to, step], i) => Array.from({ length: Math.round((to - from) / step) + (i === runs.length - 1 ? 1 : 0) }, (_, k) => Number((from + k * step).toFixed(2))));

export const FIELDS = {
  q: { label: 'Design flow', unit: 'm³/h', min: 0.5, max: 120, step: 0.5, def: 12, dec: 1, major: 5, presets: [2, 5, 10, 15, 20, 30, 50, 80, 120] },
  // length can be typed to the nearest centimetre, down to 1 cm for a nipple; the ruler stops every 5 cm below a metre and coarser further up
  l: { label: 'Pipe length', unit: 'm', min: 0.01, max: 1000, step: 0.01, def: 10, dec: 2, plain: true, presets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200],
       scale: stops([0.05, 1, 0.05], [1, 2, 0.1], [2, 10, 0.5], [10, 100, 1], [100, 1000, 10]), marks: [0.05, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000] },
  // diameter is always one of the standard sizes
  d: { label: 'Internal diameter', unit: 'mm', min: 16, max: 250, step: 1, def: 50, dec: 0, snap: true, tick: 30, presets: SIZES, scale: SIZES, marks: SIZES },
  dl: { label: 'Drip line length', unit: 'm', min: 5, max: 300, step: 1, def: 50, dec: 0, major: 10, presets: [10, 20, 30, 50, 80, 100, 150] },
  share: { label: 'Flow to the branch', unit: '%', min: 0, max: 100, step: 1, def: 50, dec: 0, major: 10, presets: [10, 25, 33, 50, 67, 75, 90] },
};

/* Pumps come in market sizes, each with its own delivery size and its own curve: the pressure it gives falls as it is
   asked for more flow. h0 is the head with the outlet shut (m), and the curve runs down to `end` metres at qmax (m³/h):
   head = h0 − (h0 − end) · (Q / qmax)². These are typical figures for centrifugal monoblock pumps; a real project
   should use the chart of the pump being installed. */
export const PUMPS = [
  { name: '0.5 HP', kw: 0.37, out: 25, inch: '1″', h0: 24, end: 8, qmax: 4.5 },
  { name: '1 HP', kw: 0.75, out: 25, inch: '1″', h0: 32, end: 10, qmax: 7 },
  { name: '1.5 HP', kw: 1.1, out: 40, inch: '1½″', h0: 34, end: 12, qmax: 12 },
  { name: '2 HP', kw: 1.5, out: 50, inch: '2″', h0: 36, end: 14, qmax: 17 },
  { name: '3 HP', kw: 2.2, out: 50, inch: '2″', h0: 40, end: 15, qmax: 24 },
  { name: '5 HP', kw: 3.7, out: 65, inch: '2½″', h0: 31, end: 16, qmax: 51.5 },
  { name: '7.5 HP', kw: 5.5, out: 80, inch: '3″', h0: 38, end: 18, qmax: 60 },
  { name: '10 HP', kw: 7.5, out: 80, inch: '3″', h0: 44, end: 20, qmax: 75 },
];
const PUMP_DEFAULT = 4;
// head in metres that pump `i` gives at flow q; past the end of its curve it keeps falling, down to nothing
export const pumpHead = (i, q) => { const p = PUMPS[i]; return Math.max(0, p.h0 - (p.h0 - p.end) * (q / p.qmax) ** 2); };

export const MATERIALS = [
  { name: 'PVC / uPVC', short: 'PVC', C: 150, color: '#dde3e8' },
  { name: 'HDPE / PE', short: 'HDPE', C: 140, color: '#2b313a' },
  { name: 'Stainless steel', short: 'Stainless', C: 140, color: '#b7c2cd' },
  { name: 'Mild steel (new)', short: 'Mild steel', C: 120, color: '#5a626e' },
  { name: 'Galvanised iron (aged)', short: 'Galv. iron', C: 100, color: '#8b949e' },
];

// K: typical resistance factors, valves fully open. A tee has one for the straight run and one for the branch.
export const KINDS = {
  pipe:  { name: 'Pipe', short: 'Pipe' },
  e90:   { name: '90° elbow', short: '90°', K: 0.9, angle: 90 },
  e45:   { name: '45° elbow', short: '45°', K: 0.4, angle: 45 },
  tee:   { name: 'Tee', short: 'Tee', K: 0.6, Kb: 1.8 },
  gate:  { name: 'Gate valve', short: 'Gate', K: 0.2, valve: true },
  ball:  { name: 'Ball valve', short: 'Ball', K: 0.1, valve: true },
  bfly:  { name: 'Butterfly valve', short: 'Butterfly', K: 0.4, valve: true },
  check: { name: 'Check valve', short: 'Check', K: 2.5, valve: true },
  globe: { name: 'Globe valve', short: 'Globe', K: 10, valve: true },
  cap:   { name: 'End cap', short: 'Cap', cap: true, term: true },      // closes a pipe end; nothing connects after it
};

/* Water outlets: what finally delivers the water. Figures are typical catalogue values at the rated pressure p0 (bar):
   q in m³/h and throw radius r in metres for a full circle. Flow follows q = q0 · (P / p0)^0.5 and throw r0 · (P / p0)^0.4;
   pressure-compensating outlets (pc) hold their flow from pmin upwards. Always check the chosen product's own chart. */
const OUTLETS = {
  spray:   { name: 'Pop-up spray', short: 'Spray', look: 'fan', p0: 2.1, pmin: 1.0, pmax: 3.0, arc: true, byArc: true, rain: true, def: 3,
             sizes: [{ name: '8 series', r: 2.4, q: 0.24 }, { name: '10 series', r: 3.1, q: 0.36 }, { name: '12 series', r: 3.7, q: 0.59 }, { name: '15 series', r: 4.6, q: 0.84 }] },
  rotary:  { name: 'Rotary nozzle', short: 'Rotary', look: 'streams', p0: 2.8, pmin: 2.1, pmax: 3.8, arc: true, byArc: true, rain: true, def: 1,
             sizes: [{ name: '1000', r: 4.1, q: 0.17 }, { name: '2000', r: 6.0, q: 0.34 }, { name: '3000', r: 9.1, q: 0.83 }] },
  rotor:   { name: 'Rotor', short: 'Rotor', look: 'jet', p0: 2.5, pmin: 1.7, pmax: 4.5, arc: true, rain: true, def: 1,
             sizes: [{ name: 'Nozzle 2.0', r: 10.7, q: 0.41 }, { name: 'Nozzle 3.0', r: 11.2, q: 0.62 }, { name: 'Nozzle 4.0', r: 11.9, q: 0.82 }, { name: 'Nozzle 6.0', r: 12.8, q: 1.23 }] },
  impact:  { name: 'Impact sprinkler', short: 'Impact', look: 'jet', p0: 3.0, pmin: 2.0, pmax: 4.0, arc: true, rain: true, def: 0,
             sizes: [{ name: '4.0 mm', r: 13, q: 1.0 }, { name: '4.5 mm', r: 14, q: 1.3 }, { name: '5.0 mm', r: 15, q: 1.6 }] },
  gun:     { name: 'Rain gun', short: 'Rain gun', look: 'gun', p0: 4.0, pmin: 3.0, pmax: 6.0, arc: true, rain: true, def: 0,
             sizes: [{ name: '12 mm', r: 25, q: 10 }, { name: '16 mm', r: 31, q: 18 }, { name: '20 mm', r: 36, q: 28 }] },
  micro:   { name: 'Micro-sprinkler', short: 'Micro', look: 'fan', p0: 2.0, pmin: 1.5, pmax: 3.0, rain: true, def: 1,
             sizes: [{ name: '40 L/h', r: 2.5, q: 0.04 }, { name: '70 L/h', r: 3.0, q: 0.07 }, { name: '120 L/h', r: 3.5, q: 0.12 }] },
  bubbler: { name: 'Bubbler', short: 'Bubbler', look: 'foam', p0: 2.0, pmin: 1.4, pmax: 6.2, pc: true, def: 1,
             sizes: [{ name: '57 L/h', r: 0.3, q: 0.057 }, { name: '114 L/h', r: 0.4, q: 0.114 }, { name: '227 L/h', r: 0.5, q: 0.227 }, { name: '454 L/h', r: 0.6, q: 0.454 }] },
  drip:    { name: 'Drip line', short: 'Drip', look: 'drip', p0: 1.0, pmin: 0.5, pmax: 4.0, pc: true, line: true, def: 1,
             sizes: [{ name: '1.6 L/h', q: 0.0016 }, { name: '2 L/h', q: 0.002 }, { name: '4 L/h', q: 0.004 }, { name: '8 L/h', q: 0.008 }] },
  mist:    { name: 'Fogger', short: 'Fogger', look: 'mist', p0: 4.0, pmin: 3.0, pmax: 5.0, def: 1,
             sizes: [{ name: 'Single, 7 L/h', r: 0.8, q: 0.007 }, { name: '4-way, 28 L/h', r: 1.2, q: 0.028 }] },
};
for (const [kind, dev] of Object.entries(OUTLETS)) KINDS[kind] = { name: dev.name, short: dev.short, dev, term: true };
export const ARCS = [360, 180, 90];
export const GAPS = [20, 30, 40, 50, 100];        // drip emitter spacing, cm
export const COVERS = [100, 90, 80, 75];          // a sprinkler's radius screw: how far its throw can be turned down, in % of the nozzle's throw
const DRIP_BORE = 13.6;                            // mm, inside a 16 mm drip line
const OUTLET_DEFAULTS = (kind) => { const dev = KINDS[kind].dev; return { size: dev.def, reg: 0, ...(dev.rain ? { cov: 100 } : {}), ...(dev.arc ? { arc: 360 } : {}), ...(dev.line ? { dl: FIELDS.dl.def, gap: 30, bury: 0 } : {}) }; };
// the least pressure an outlet should be designed for: its rated pressure, or for one that holds its flow, where that begins
export const wants = (kind) => { const dev = KINDS[kind].dev; return dev.pc ? dev.pmin : dev.p0; };

// what an outlet does with `inlet` bar reaching it; a regulator, if fitted, holds what it sees down to its rated pressure
export function outletAt(part, inlet) {
  const dev = KINDS[part.kind].dev, size = dev.sizes[part.size];
  const bar = part.reg ? Math.min(inlet, dev.p0) : inlet, reg = !!part.reg && inlet > dev.p0;
  const arc = dev.arc ? part.arc : 360, share = arc / 360;
  if (dev.line) {
    const n = Math.max(1, Math.round(part.dl / (part.gap / 100)));
    const q = bar <= 0 ? 0 : n * size.q * Math.sqrt(Math.min(1, bar / dev.pmin));
    // friction along the line itself, with the usual 0.36 factor for flow that leaves all the way along
    const endBar = bar - hazen(q, DRIP_BORE, part.dl, 140) * 0.36 * BAR;
    return { bar: inlet, at: bar, reg, arc, size, n, q, each: q / n * 1000, endBar, perM: q * 1000 / part.dl };
  }
  const ratio = bar <= 0 ? 0 : dev.pc ? Math.min(1, bar / dev.pmin) : bar / dev.p0;
  const q = size.q * (dev.byArc ? share : 1) * Math.sqrt(ratio);
  const r = size.r * Math.min(1.1, Math.pow(ratio, 0.4)) * (dev.rain ? (part.cov || 100) / 100 : 1);
  // application rate at head-to-head square spacing, the figure sprinkler charts quote
  const rain = dev.rain && r > 0 ? 1000 * q / (share * r * r) : 0;
  return { bar: inlet, at: bar, reg, arc, size, q, r, area: share * Math.PI * r * r, rain };
}
function outletVerdict(dev, d) {
  if (d.bar <= 0) return ['bad', 'No pressure', 'no water reaches this outlet'];
  if (d.bar < dev.pmin * 0.6) return ['bad', 'Too little pressure', `needs ${dev.pmin}–${dev.pmax} bar`];
  if (d.bar < dev.pmin) return ['warn', 'Low pressure', `needs at least ${dev.pmin} bar`];
  if (d.at > dev.pmax) return ['warn', 'Too much pressure', `over ${dev.pmax} bar, fit a pressure regulator`];
  if (dev.line && d.endBar < dev.pmin) return ['warn', 'Line too long', `the far end drops to ${d.endBar.toFixed(2)} bar`];
  return ['ok', 'Working', `inside its ${dev.pmin}–${dev.pmax} bar range`];
}
export const TURNS = { L: 'Left', R: 'Right', U: 'Up', D: 'Down' };
const OPPOSITE = { L: 'R', R: 'L', U: 'D', D: 'U' };

export const clamp = (k, n) => {
  const f = FIELDS[k];
  n = Number(n);
  if (!Number.isFinite(n)) n = f.def;
  if (f.snap) return f.scale.reduce((best, v) => (Math.abs(v - n) < Math.abs(best - n) ? v : best));
  const snapped = Math.round(n / f.step) * f.step;
  return Number(Math.min(f.max, Math.max(f.min, snapped)).toFixed(f.dec));
};
export const velocity = (qm3h, dmm) => (qm3h / 3600) / (Math.PI * (dmm / 1000) ** 2 / 4);
// pipe friction, metres of head
export const hazen = (qm3h, dmm, L, C) => (10.67 * L * Math.pow(qm3h / 3600, 1.852)) / (Math.pow(C, 1.852) * Math.pow(dmm / 1000, 4.8704));

/* ----- the project: a pump and a tree of parts, each hanging off its upstream part's port ----- */
// spacing: 'apart' keeps every outlet's water off its neighbours' ground; 'h2h' is head-to-head, where lawn sprinklers throw to each other on purpose
export const blank = () => ({ name: '', spacing: 'apart', src: { pump: PUMP_DEFAULT, q: FIELDS.q.def }, parts: [], nid: 1 });

const child = (proj, up, port) => proj.parts.find((p) => p.up === up && p.port === port);
const byId = (proj, id) => proj.parts.find((p) => p.id === id);

// size and material a new part should start with: the nearest pipe upstream, else downstream
function sizeNear(proj, id) {
  for (let p = byId(proj, id); p; p = byId(proj, p.up)) if (p.kind === 'pipe') return p;
  for (let p = child(proj, id, 0); p; p = child(proj, p.id, 0)) if (p.kind === 'pipe') return p;
  return { d: clamp('d', PUMPS[proj.src.pump].out), m: 0 };     // nothing to copy yet: start at the pump's own delivery size
}

// connect a new part at {id, port}; whatever was there moves downstream of it
export function addPart(proj, at, kind) {
  const next = child(proj, at.id, at.port);
  if (next && KINDS[kind].term) return null;      // a cap or an outlet only fits on an open end
  const part = { id: proj.nid++, kind, up: at.id, port: at.port };
  if (kind === 'pipe') { const s = sizeNear(proj, at.id); Object.assign(part, { l: FIELDS.l.def, d: s.d, m: s.m }); }
  else if (kind === 'tee') Object.assign(part, { turn: 'L', thru: 0, share: FIELDS.share.def });
  else if (KINDS[kind].angle) part.turn = 'L';
  else if (KINDS[kind].dev) Object.assign(part, OUTLET_DEFAULTS(kind));
  if (next) { next.up = part.id; next.port = 0; }
  proj.parts.push(part);
  return part;
}

// take a part out and close the gap; a tee takes its branch with it. Returns where it was connected.
export function removePart(proj, id) {
  const part = byId(proj, id);
  if (!part) return null;
  const gone = new Set([id]);
  if (part.kind === 'tee') {
    const queue = [child(proj, id, 1)];
    for (let p = queue.pop(); p; p = queue.pop()) { gone.add(p.id); queue.push(...proj.parts.filter((c) => c.up === p.id)); }
  }
  const next = child(proj, id, 0);
  if (next) { next.up = part.up; next.port = part.port; }
  proj.parts = proj.parts.filter((p) => !gone.has(p.id));
  return { id: part.up, port: part.port };
}

// anything loaded from storage or a shared link goes through here
export function sanitize(raw) {
  const proj = blank();
  if (!raw || typeof raw !== 'object') return proj;
  proj.name = String(raw.name || '').slice(0, 40);
  proj.spacing = raw.spacing === 'h2h' ? 'h2h' : 'apart';
  proj.src.q = clamp('q', raw.src?.q);
  proj.src.pump = PUMPS[raw.src?.pump] ? Number(raw.src.pump) : PUMP_DEFAULT;
  const kids = new Map();
  for (const r of Array.isArray(raw.parts) ? raw.parts : []) {
    if (!r || !KINDS[r.kind] || !Number.isInteger(r.id) || r.id < 1) continue;
    const key = `${r.up}:${r.port ? 1 : 0}`;
    if (!kids.has(key)) kids.set(key, r);
  }
  // keep only what is reachable from the pump
  const seen = new Set();
  const queue = [[0, 0]];
  for (let at = queue.pop(); at; at = queue.pop()) {
    const r = kids.get(`${at[0]}:${at[1]}`);
    if (!r || seen.has(r.id)) continue;
    seen.add(r.id);
    const part = { id: r.id, kind: r.kind, up: at[0], port: at[1] };
    if (r.kind === 'pipe') Object.assign(part, { l: clamp('l', r.l), d: clamp('d', r.d), m: MATERIALS[r.m] ? Number(r.m) : 0 });
    else if (r.kind === 'tee') Object.assign(part, { turn: TURNS[r.turn] ? r.turn : 'L', thru: r.thru ? 1 : 0, share: clamp('share', r.share) });
    else if (KINDS[r.kind].angle) part.turn = TURNS[r.turn] ? r.turn : 'L';
    else if (KINDS[r.kind].dev) {
      const dev = KINDS[r.kind].dev, def = OUTLET_DEFAULTS(r.kind);
      part.size = dev.sizes[r.size] ? Number(r.size) : def.size;
      part.reg = r.reg ? 1 : 0;
      if (dev.rain) part.cov = COVERS.includes(r.cov) ? r.cov : 100;
      if (dev.arc) part.arc = ARCS.includes(r.arc) ? r.arc : 360;
      if (dev.line) Object.assign(part, { dl: clamp('dl', r.dl), gap: GAPS.includes(r.gap) ? r.gap : 30, bury: r.bury ? 1 : 0 });
    }
    proj.parts.push(part);
    if (!KINDS[r.kind].term) queue.push([r.id, 0]);
    if (r.kind === 'tee') queue.push([r.id, 1]);
  }
  proj.nid = proj.parts.reduce((n, p) => Math.max(n, p.id), 0) + 1;
  return proj;
}

/* ----- layout: every part gets a frame {p: position, d: flow direction, u: its "up"} ----- */
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const tidy = (a) => a.map((n) => Math.round(n * 1e9) / 1e9);

// the sideways unit vector a turn bends towards
const side = (f, turn) => {
  const right = cross(f.d, f.u);
  return turn === 'L' ? scale(right, -1) : turn === 'R' ? right : turn === 'U' ? f.u : scale(f.u, -1);
};
// direction and up after bending `deg` towards `turn`
function turned(f, turn, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const d = tidy(add(scale(f.d, c), side(f, turn), s));
  const u = turn === 'U' ? tidy(add(scale(f.u, c), f.d, -s)) : turn === 'D' ? tidy(add(scale(f.u, c), f.d, s)) : f.u;
  return { d, u };
}

// The picture keeps short lengths true to each other, so a 50 cm piece is half a 1 m piece and a 5 cm nipple looks like one;
// long runs are drawn shorter and shorter so a 500 m main still fits. Up close, 1 m of pipe is 1.6 units; bores are drawn wider than life.
const UNIT = 1.6, BEYOND = 25;                 // nearly true to scale up to about 25 m, so coverage circles and the gaps between outlets agree
export const visLen = (l) => UNIT * BEYOND * Math.log(1 + l / BEYOND);
export const visR = (dmm) => 0.1 + 0.34 * Math.sqrt((dmm - 16) / 234);
const bendR = (r) => r * 2;                        // fittings are sized to the pipe they sit on

export const SOURCE = { p: [0, 0, 0], d: [1, 0, 0], u: [0, 1, 0] };

function verdict(kind, v, q, low) {
  if (low < 0) return ['bad', 'No pressure', 'the pump pressure is used up before here'];
  if (KINDS[kind].cap) return ['idle', 'Closed', 'no water passes this cap'];
  if (q <= 0) return ['idle', 'No flow', 'nothing flows this way'];
  if (v > V_HIGH) return ['bad', 'Too fast', 'surge risk'];
  if (v > V_GUIDE) return ['warn', 'A bit fast', `above ${V_GUIDE} m/s`];
  if (v < V_LOW && kind === 'pipe') return ['warn', 'Slow', 'pipe oversized'];
  return ['ok', 'Good', kind === 'pipe' ? `within ${V_LOW}–${V_GUIDE} m/s` : 'velocity in range'];
}

/* ----- solve: walk downstream from the pump, carrying flow, pressure head and elevation -----
   Two ways the flow is set:
   - no outlets fitted yet: the pump's flow is pushed through and shared out at each tee, so pipes can be sized;
   - outlets fitted: each outlet takes what its pressure gives it, and every pipe carries the sum of what is downstream.
     Pressure and flow depend on each other, so this is repeated until they agree. */
export function solve(proj, only) {
  // `only`: the outlets that are running; the rest are shut, as when the network is watered one zone at a time
  const kids = new Map(proj.parts.map((p) => [p.up * 2 + p.port, p]));
  const outlets = proj.parts.filter((p) => KINDS[p.kind].dev);
  const demand = outlets.length > 0;
  const takes = new Map(outlets.filter((p) => !only || only.has(p.id)).map((p) => [p.id, outletAt(p, KINDS[p.kind].dev.p0).q]));
  let res = pass(proj, kids, demand, takes);
  // Each outlet's flow is moved part of the way towards what its pressure would give, and the pressures are worked out again.
  // On a network that is short of pressure a full step overshoots and the flows swing back and forth, so the step shrinks
  // whenever the mismatch grows and stretches again while it falls.
  let step = 0.5, last = Infinity;
  for (let i = 0; demand && i < 600; i++) {
    const live = res.order.filter((o) => o.dev && takes.has(o.part.id));
    const miss = Math.max(0, ...live.map((o) => Math.abs(o.dev.q - o.q) / Math.max(o.dev.q, o.q, 1e-9)));
    if (miss < 2e-5) break;
    step = miss > last ? Math.max(0.01, step * 0.5) : Math.min(0.7, step * 1.15);
    last = miss;
    for (const o of live) takes.set(o.part.id, o.q + (o.dev.q - o.q) * step);
    res = pass(proj, kids, demand, takes);
  }
  return res;
}

// every outlet running at the flow it is rated for, with no pump: each part's pressure is then minus what is lost on the way to it
export function rated(proj) {
  const kids = new Map(proj.parts.map((p) => [p.up * 2 + p.port, p]));
  const takes = new Map(proj.parts.filter((p) => KINDS[p.kind].dev).map((p) => [p.id, outletAt(p, wants(p.kind)).q]));
  return pass(proj, kids, true, takes, 0);
}

function pass(proj, kids, demand, takes, head) {
  const res = { parts: new Map(), order: [], ends: [] };
  const counts = {};
  const sizeAhead = (p) => { for (; p; p = kids.get(p.id * 2)) if (p.kind === 'pipe') return p; return null; };
  // water only runs towards an open end: a run that finishes in a cap carries nothing
  const open = new Map();
  const alive = (up, port) => {
    for (;;) {
      const p = kids.get(up * 2 + port);
      if (!p) return true;
      if (KINDS[p.kind].term) return !KINDS[p.kind].cap;
      if (p.kind === 'tee') { if (!open.has(p.id)) open.set(p.id, [alive(p.id, 0), alive(p.id, 1)]); return open.get(p.id).some(Boolean); }
      up = p.id; port = 0;
    }
  };
  // with outlets fitted: everything the outlets downstream of this port take
  const sums = new Map();
  const need = (up, port) => {
    for (;;) {
      const p = kids.get(up * 2 + port);
      if (!p) return 0;
      if (KINDS[p.kind].term) return takes.get(p.id) || 0;
      if (p.kind === 'tee') { if (!sums.has(p.id)) sums.set(p.id, [need(p.id, 0), need(p.id, 1)]); return sums.get(p.id)[0] + sums.get(p.id)[1]; }
      up = p.id; port = 0;
    }
  };

  // one run of parts in series; a tee starts another run for its branch
  // `at` is where this run starts on the ground in real metres; the drawing compresses long pipes, the coverage checks need the truth
  function run(up, port, f, h, z, q, ref, at) {
    for (;;) {
      const part = kids.get(up * 2 + port);
      if (!part) {
        const bar = h * BAR;
        const state = bar < 0 ? 'bad' : q <= 0 ? 'idle' : bar < P_LOW ? 'warn' : 'ok';
        const bore = ref ? ref.d : FIELDS.d.def;
        res.ends.push({ id: up, port, f, q, h, z, bar, state, at: add(f.p, f.d, 0.45), v: velocity(q, bore), r: visR(bore), real: at });
        return;
      }
      const k = KINDS[part.kind];
      const size = part.kind === 'pipe' ? part : ref || sizeAhead(part) || { d: FIELDS.d.def, m: 0 };
      const r = visR(size.d), R = bendR(r);
      const v = velocity(q, size.d);
      const o = { part, kind: part.kind, n: (counts[part.kind] = (counts[part.kind] || 0) + 1), q, v, d: size.d, m: size.m, r, R, f, hin: h, zin: z, real: at };

      if (part.kind === 'pipe') {
        const loss = hazen(q, part.d, part.l, MATERIALS[part.m].C);
        const dz = part.l * f.d[1];
        o.len = visLen(part.l);
        o.dz = dz;
        o.outs = [{ f: { p: add(f.p, f.d, o.len), d: f.d, u: f.u }, q, v, loss, h: h - loss - dz, z: z + dz }];
        o.anchor = add(f.p, f.d, o.len / 2);
        o.fits = SIZES.find((s) => velocity(q, s) <= V_GUIDE);
      } else if (k.angle) {
        const a = k.angle * Math.PI / 180, n = side(f, part.turn);
        const loss = k.K * v * v / (2 * G);
        const arc = (t) => add(add(f.p, f.d, R * Math.sin(t)), n, R * (1 - Math.cos(t)));
        o.n = n;
        o.outs = [{ f: { p: arc(a), ...turned(f, part.turn, k.angle) }, q, v, loss, h: h - loss, z }];
        o.anchor = arc(a / 2);
      } else if (part.kind === 'tee') {
        const n = side(f, part.turn), j = add(f.p, f.d, R);
        let qr, qb;
        if (demand) { need(up, port); [qr, qb] = sums.get(part.id); }
        else {
          alive(up, port);                                // fills in which sides of this tee lead to an open end
          const [runOpen, branchOpen] = open.get(part.id);
          qb = !branchOpen ? 0 : runOpen ? q * part.share / 100 : q;
          qr = runOpen ? q - qb : 0;
        }
        const out = (frame, qo, K) => { const vo = velocity(qo, size.d), loss = K * vo * vo / (2 * G); return { f: frame, q: qo, v: vo, loss, h: h - loss, z }; };
        o.n = n;
        o.anchor = j;
        o.outs = [
          part.thru ? out({ p: add(j, n, -R), ...turned(f, OPPOSITE[part.turn], 90) }, qr, k.Kb) : out({ p: add(j, f.d, R), d: f.d, u: f.u }, qr, k.K),
          out({ p: add(j, n, R), ...turned(f, part.turn, 90) }, qb, k.Kb),
        ];
      } else if (k.cap) {
        o.outs = [];
        o.anchor = add(f.p, f.d, 0.15);
      } else if (k.dev) {
        // an outlet stands on a short riser just past the pipe end; `aim` is the way the pipe was heading, flat on the ground
        const flat = Math.hypot(f.d[0], f.d[2]) > 0.3 ? [f.d[0], 0, f.d[2]] : Math.hypot(f.u[0], f.u[2]) > 0.3 ? [f.u[0], 0, f.u[2]] : [1, 0, 0];
        const len = Math.hypot(flat[0], flat[2]);
        o.outs = [];
        o.dev = outletAt(part, h * BAR);
        o.off = !takes.has(part.id);
        if (o.off) o.dev = { ...o.dev, q: 0 };
        o.aim = [flat[0] / len, 0, flat[2] / len];
        o.base = add(f.p, o.aim, 0.3);
        o.ground = f.p[1] - r - 0.03;
        o.anchor = add(o.base, [0, 1, 0], 0.6);
        o.reach = visLen(k.dev.line ? part.dl : o.dev.r);       // how far it reaches, on the same scale as the pipes
        o.tail = k.dev.line ? add(o.base, o.aim, o.reach) : null;
        o.z = z;
      } else {
        const loss = k.K * v * v / (2 * G);
        o.outs = [{ f: { p: add(f.p, f.d, 2 * R), d: f.d, u: f.u }, q, v, loss, h: h - loss, z }];
        o.anchor = add(f.p, f.d, R);
      }

      const low = o.outs.length ? Math.min(...o.outs.map((x) => x.h)) : h;
      o.low = low;
      [o.state, o.label, o.why] = o.off ? ['idle', 'Shut', 'resting while another zone runs'] : k.dev ? outletVerdict(k.dev, o.dev) : verdict(part.kind, v, q, low);
      // the pipe size that would bring velocity back into range
      o.tip = null;
      if (part.kind === 'pipe' && q > 0) {
        if (v > V_GUIDE) { o.tip = o.fits || null; if (!o.fits && low >= 0) o.why = 'reduce or split the flow'; }
        else if (v < V_LOW && o.fits < part.d) o.tip = o.fits;
        // slow water in the smallest pipe that fits is just the tail end of a lateral, not a fault
        if (o.label === 'Slow' && !o.tip) [o.state, o.label, o.why] = ['ok', 'Good', 'slow, but no smaller size would do'];
      }
      o.title = part.kind === 'pipe' || k.dev ? `${k.name} ${o.n}` : k.name;
      res.parts.set(part.id, o);
      res.order.push(o);
      if (k.term) return;

      if (part.kind === 'tee') { const b = o.outs[1]; run(part.id, 1, b.f, b.h, b.z, b.q, size, at); }
      const a = o.outs[0];
      if (part.kind === 'pipe') at = add(at, f.d, part.l);          // fittings are short enough to leave out
      up = part.id; port = 0; f = a.f; h = a.h; z = a.z; q = a.q; ref = size;
    }
  }
  const flowing = demand ? need(0, 0) > 0 : alive(0, 0);
  const q = demand ? need(0, 0) : flowing ? proj.src.q : 0;
  const pump = PUMPS[proj.src.pump], h0 = head ?? pumpHead(proj.src.pump, q);     // the pump gives what its curve allows at this flow
  run(0, 0, SOURCE, h0, 0, q, null, [0, 0, 0]);

  const pipes = res.order.filter((o) => o.kind === 'pipe');
  const devs = res.order.filter((o) => o.dev && !o.off);
  const fastest = pipes.reduce((a, o) => (!a || o.v > a.v ? o : a), null);
  // the weakest point: the outlet (or, before any is fitted, the open end) with the least pressure
  const lowest = demand ? devs.reduce((a, o) => (!a || o.dev.bar < a.bar ? { bar: o.dev.bar, state: o.state, title: o.title } : a), null)
    : res.ends.reduce((a, e) => (!a || e.bar < a.bar ? e : a), null);
  const rank = { idle: 0, ok: 0, warn: 1, bad: 2 };
  const short = q > pump.qmax + 1e-9;                     // more flow than this pump's curve covers
  let worst = [...res.order, ...res.ends].reduce((s, o) => (rank[o.state] > rank[s] ? o.state : s), 'ok');
  if (short && worst !== 'bad') worst = 'warn';
  res.sum = {
    q, p: h0 * BAR, pump, cap: pump.qmax, demand, short, flowing, state: worst, fastest, lowest,
    pipeLen: pipes.reduce((t, o) => t + o.part.l, 0),
    pipes: pipes.length, fittings: res.order.filter((o) => o.kind !== 'pipe' && !o.dev).length, outlets: demand ? devs.length : res.ends.length,
  };
  return res;
}
