/* ---------- Flo: the advisor — sizes pipes, picks the pump, checks the design, lists the materials (no DOM) ---------- */
import { BAR, COVERS, KINDS, MATERIALS, PUMPS, SIZES, V_GUIDE, V_HIGH, V_LOW, addPart, clamp, outletAt, pumpHead, rated, solve, velocity, wants } from './network.js?v=6';

const LAST = SIZES[SIZES.length - 1];
const flowText = (q) => (q >= 0.1 ? `${q.toFixed(2)} m³/h` : `${Math.round(q * 1000)} L/h`);
const pipesTo = (proj, part) => { const path = []; for (let p = part; p; p = proj.parts.find((x) => x.id === p.up)) if (p.kind === 'pipe') path.push(p); return path; };
// an outlet is served when it has the pressure it works at, all the way along if it is a drip line
const served = (o) => o.dev.bar >= KINDS[o.kind].dev.pmin - 1e-6 && (o.dev.endBar === undefined || o.dev.endBar >= KINDS[o.kind].dev.pmin - 1e-6);

/* ----- auto-size: the smallest standard pipe that keeps each run at or under the velocity guide, then wider where an outlet is still short ----- */
export function autoSize(proj) {
  const before = new Map(proj.parts.filter((p) => p.kind === 'pipe').map((p) => [p.id, p.d]));
  // flow depends on pressure and pressure on size, so size, solve again, and repeat until nothing moves
  for (let round = 0; round < 8; round++) {
    let moved = 0;
    for (const o of solve(proj).order) {
      if (o.kind !== 'pipe' || o.q <= 0) continue;
      const fit = SIZES.find((s) => velocity(o.q, s) <= V_GUIDE) ?? LAST;
      if (fit !== o.part.d) { o.part.d = fit; moved++; }
    }
    if (!moved) break;
  }
  // an outlet still short of pressure: widen the pipe on its way from the pump that loses the most, one size at a time
  for (let step = 0; step < 80; step++) {
    const res = solve(proj);
    const short = res.order.filter((o) => o.dev && !served(o)).sort((a, b) => a.dev.bar - b.dev.bar)[0];
    if (!short) break;
    const worst = pipesTo(proj, short.part).map((p) => res.parts.get(p.id)).filter((o) => o.part.d < LAST).sort((a, b) => b.outs[0].loss - a.outs[0].loss)[0];
    if (!worst || worst.outs[0].loss * BAR < 0.01) break;      // nothing left that a bigger pipe would help
    worst.part.d = SIZES[SIZES.indexOf(worst.part.d) + 1];
  }
  return proj.parts.filter((p) => p.kind === 'pipe' && before.get(p.id) !== p.d).length;
}

/* ----- pump duty: what the pump must give for every outlet to run at its rated pressure, and the smallest standard pump that does ----- */
export function duty(proj) {
  const res = rated(proj);
  const devs = res.order.filter((o) => o.dev);
  if (!devs.length) return null;
  let bar = 0, hardest = null;
  for (const o of devs) {
    // rated pressure at the outlet, plus what is lost and climbed on the way there, plus the loss along a drip line itself
    const along = o.dev.endBar === undefined ? 0 : o.dev.bar - o.dev.endBar;
    const need = wants(o.kind) + along - o.hin * BAR;
    if (need > bar) { bar = need; hardest = o; }
  }
  const q = res.sum.q;
  const meets = (i) => q <= PUMPS[i].qmax && pumpHead(i, q) * BAR >= bar - 1e-6;
  return { q, bar, hardest: hardest.title, pump: PUMPS.findIndex((_, i) => meets(i)), ok: meets(proj.src.pump), gives: pumpHead(proj.src.pump, q) * BAR };
}

/* ----- zones: when the pump cannot run every outlet at once, the groups it can run one after another ----- */
export function zones(proj) {
  const ids = solve(proj).order.filter((o) => o.dev).map((o) => o.part.id);
  const runs = (group) => { const res = solve(proj, new Set(group)); return !res.sum.short && res.order.every((o) => !o.dev || o.off || served(o)) ? res : null; };
  const out = [];
  let group = [];
  const close = () => { if (group.length) { const res = runs(group); out.push({ ids: group, q: res.sum.q, bar: res.sum.p, titles: group.map((id) => res.parts.get(id).title) }); } group = []; };
  // walk the outlets in network order, so neighbours share a zone, and start a new zone when one more would starve it
  for (const id of ids) {
    if (runs([...group, id])) { group.push(id); continue; }
    close();
    if (runs([id])) group = [id];
    else return null;                                          // this outlet cannot be served even on its own
  }
  close();
  return out;
}

/* ----- coverage: where the water from two outlets lands on the same ground ----- */
// Each sprinkler wets a circle, or a slice of one, on the ground. Distances are real metres, measured along the pipes.
const spread = (o) => ({ x: o.real[0], y: o.real[2], r: o.dev.r, a: Math.atan2(o.aim[2], o.aim[0]), arc: o.dev.arc * Math.PI / 180 });
const inside = (s, x, y) => {
  const dx = x - s.x, dy = y - s.y;
  if (dx * dx + dy * dy > s.r * s.r) return false;
  if (s.arc >= 6.28) return true;
  const off = Math.abs(((Math.atan2(dy, dx) - s.a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  return off <= s.arc / 2 + 1e-9;
};
// the share of one outlet's ground that the other also wets, sampled evenly over its slice
function shared(s, t) {
  let hit = 0, all = 0;
  for (let i = 0; i < 8; i++) {
    const rr = s.r * Math.sqrt((i + 0.5) / 8);
    for (let k = 0; k < 24; k++) {
      const ang = s.a - s.arc / 2 + s.arc * (k + 0.5) / 24;
      all++;
      if (inside(t, s.x + Math.cos(ang) * rr, s.y + Math.sin(ang) * rr)) hit++;
    }
  }
  return hit / all;
}
// With head-to-head spacing, sprinklers of one kind are meant to throw to each other: only those closer than that, or two
// different kinds watering the same ground at different rates, still count.
const CLOSE = 0.8;             // nearer than 80% of the throw is more overlap than head-to-head needs
export function overlaps(res, spacing = 'apart') {
  const wet = res.order.filter((o) => o.dev && !o.off && o.dev.q > 0 && o.dev.r > 0 && KINDS[o.kind].dev.rain);
  const out = [];
  for (let i = 0; i < wet.length; i++) {
    for (let j = i + 1; j < wet.length; j++) {
      const a = wet[i], b = wet[j], sa = spread(a), sb = spread(b);
      const gap = Math.hypot(sa.x - sb.x, sa.y - sb.y);
      if (gap >= sa.r + sb.r) continue;
      const area = Math.max(shared(sa, sb) * a.dev.area, shared(sb, sa) * b.dev.area);
      if (area <= 0.05) continue;
      let why = 'apart';
      if (spacing === 'h2h') {
        if (a.kind !== b.kind) why = 'mixed';
        else if (gap < CLOSE * Math.max(sa.r, sb.r)) why = 'close';
        else continue;
      }
      out.push({ a, b, gap, area, why });
    }
  }
  return out;
}
// The gentlest change that keeps their water apart: first the radius screws alone, then smaller nozzles as well,
// choosing whatever leaves the two throwing the furthest. Nothing, if even the smallest nozzles turned fully down still meet.
function separate(pair) {
  const { a, b, gap } = pair;
  const ways = (o) => {
    const list = [];
    for (let size = o.part.size; size >= 0; size--) for (const cov of COVERS) list.push({ size, cov, r: outletAt({ ...o.part, size, cov }, o.dev.bar).r });
    return list;
  };
  let best = null;
  for (const wa of ways(a)) for (const wb of ways(b)) {
    if (wa.r + wb.r > gap) continue;
    const swaps = (wa.size !== a.part.size) + (wb.size !== b.part.size);
    // fewer nozzle swaps first, then the most throw kept
    if (!best || swaps < best.swaps || (swaps === best.swaps && wa.r + wb.r > best.reach)) best = { wa, wb, swaps, reach: wa.r + wb.r };
  }
  if (!best) return null;
  const say = (o, w) => {
    if (w.size === o.part.size && w.cov === (o.part.cov || 100)) return '';
    const nozzle = w.size !== o.part.size ? ` the ${KINDS[o.kind].dev.sizes[w.size].name} nozzle` : '';
    return `${o.title}${nozzle}${nozzle ? ' at' : ' to'} ${w.cov}%`;
  };
  const words = [say(a, best.wa), say(b, best.wb)].filter(Boolean).join(', ');
  const ida = a.part.id, idb = b.part.id, { wa, wb } = best;
  return { label: best.swaps ? `Fit ${words}` : `Turn ${words}`, apply: (p) => { Object.assign(p.parts.find((x) => x.id === ida), { size: wa.size, cov: wa.cov }); Object.assign(p.parts.find((x) => x.id === idb), { size: wb.size, cov: wb.cov }); } };
}

/* ----- the design check: what is wrong, in plain words, with a fix where one tap can make it ----- */
export function check(proj, res) {
  const { sum } = res, list = [];
  const say = (level, text, at, fix) => list.push({ level, text, at, fix });
  const pump = PUMPS[proj.src.pump], need = sum.demand ? duty(proj) : null;
  const usePump = (i) => ({ label: `Use the ${PUMPS[i].name} pump`, apply: (p) => { p.src.pump = i; } });

  if (need && !need.ok) {
    const why = need.q > pump.qmax ? `more than the ${pump.name} pump's ${pump.qmax} m³/h` : `the ${pump.name} pump gives ${need.gives.toFixed(2)} bar at that flow`;
    const none = need.pump < 0 ? ' No standard pump does that as the pipes are: auto-size them, or water in turns.' : '';
    say('bad', `The outlets need ${flowText(need.q)} at ${need.bar.toFixed(2)} bar: ${why}.${none}`, { t: 'src' }, need.pump >= 0 ? usePump(need.pump) : null);
  } else if (need && need.pump >= 0 && need.pump < proj.src.pump) {
    say('info', `A ${PUMPS[need.pump].name} pump would be enough for ${flowText(need.q)} at ${need.bar.toFixed(2)} bar.`, { t: 'src' }, usePump(need.pump));
  } else if (!sum.demand && sum.short) {
    say('bad', `${sum.q} m³/h is more than the ${pump.name} pump's ${pump.qmax} m³/h.`, { t: 'src' }, null);
  }
  if (!sum.demand && proj.parts.length) say('info', 'Fit water outlets on the open ends to get the pump duty and a pump recommendation.', null, null);

  for (const o of res.order) {
    const at = { t: 'part', id: o.part.id }, id = o.part.id;
    const set = (label, change) => ({ label, apply: (p) => change(p.parts.find((x) => x.id === id)) });
    if (o.kind === 'pipe' && o.q > 0) {
      const resize = o.tip ? set(`Make it ${o.tip} mm`, (part) => { part.d = o.tip; }) : null;
      if (o.v > V_GUIDE) say(o.v > V_HIGH ? 'bad' : 'warn', `${o.title} (${o.d} mm) runs at ${o.v.toFixed(2)} m/s, over the ${V_GUIDE} m/s guide.`, at, resize);
      else if (o.v < V_LOW && o.tip) say('info', `${o.title} (${o.d} mm) is bigger than it needs to be: only ${o.v.toFixed(2)} m/s.`, at, resize);
    }
    if (!o.dev) continue;
    const dev = KINDS[o.kind].dev, d = o.dev;
    if (d.at > dev.pmax) say('warn', `${o.title} gets ${d.bar.toFixed(2)} bar, over its ${dev.pmax} bar limit.`, at, set('Fit a regulator', (part) => { part.reg = 1; }));
    else if (d.bar < dev.pmin) say(d.bar < dev.pmin * 0.6 ? 'bad' : 'warn', `${o.title} gets ${d.bar.toFixed(2)} bar and needs at least ${dev.pmin}.`, at, null);
    else if (d.endBar !== undefined && d.endBar < dev.pmin) {
      // the longest this line can be before its far end drops under the dripper's working pressure
      let lo = 5, hi = o.part.dl;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (outletAt({ ...o.part, dl: mid }, d.bar).endBar >= dev.pmin) lo = mid; else hi = mid; }
      const max = clamp('dl', Math.floor(lo));
      say('warn', `${o.title} is too long: its far end drops to ${d.endBar.toFixed(2)} bar.`, at, max < o.part.dl ? set(`Shorten to ${max} m`, (part) => { part.dl = max; }) : null);
    }
  }

  // the first place the pump's pressure is used up, by friction or by the climb
  const spent = res.order.find((o) => !o.dev && o.low < 0);
  if (spent) say('bad', `The pressure runs out at ${spent.title.toLowerCase()}: this pump cannot push the water that far or that high.`, { t: 'part', id: spent.part.id }, null);

  for (const pair of overlaps(res, proj.spacing)) {
    const { a, b, gap, area, why } = pair, apart = (a.dev.r + b.dev.r - gap).toFixed(1);
    if (why === 'close') {
      const reach = Math.max(a.dev.r, b.dev.r);
      say('warn', `${a.title} and ${b.title} are closer than head-to-head: ${gap.toFixed(1)} m apart while they throw ${a.dev.r.toFixed(1)} m and ${b.dev.r.toFixed(1)} m. Head-to-head puts them about ${reach.toFixed(1)} m apart, so each just reaches the other; any closer overwaters the middle.`, { t: 'part', id: a.part.id }, null);
      continue;
    }
    const fix = separate(pair);
    if (why === 'mixed') {
      say('warn', `${a.title} and ${b.title} water the same ${area.toFixed(1)} m² at different rates (${a.dev.rain.toFixed(0)} and ${b.dev.rain.toFixed(0)} mm/h), so part of it gets too much or too little. Keep different kinds of sprinkler on their own ground.`, { t: 'part', id: a.part.id }, fix);
      continue;
    }
    say('warn', `${a.title} and ${b.title} overlap: about ${area.toFixed(1)} m² gets water from both. They are ${gap.toFixed(1)} m apart and throw ${a.dev.r.toFixed(1)} m and ${b.dev.r.toFixed(1)} m.${fix ? '' : ` Move them ${apart} m further apart, use smaller nozzles, or turn one to face away.`}`, { t: 'part', id: a.part.id }, fix);
  }

  const dry = sum.demand ? res.ends : [];
  if (dry.length) say('info', `${dry.length} open end${dry.length > 1 ? 's are' : ' is'} dry. Cap ${dry.length > 1 ? 'them' : 'it'}, or fit an outlet.`, { t: 'end', id: dry[0].id, port: dry[0].port },
    { label: dry.length > 1 ? 'Cap them' : 'Cap it', apply: (p) => { for (const e of dry) addPart(p, { id: e.id, port: e.port }, 'cap'); } });
  return { list, need, count: list.filter((x) => x.level !== 'info').length };
}

/* ----- bill of materials: what to order ----- */
export function bill(proj, res) {
  const tally = (rows, key, row, add = 1) => { const hit = rows.get(key) || rows.set(key, { ...row, n: 0 }).get(key); hit.n += add; };
  const pipes = new Map(), fittings = new Map(), outlets = new Map();
  for (const o of res.order) {
    if (o.kind === 'pipe') tally(pipes, `${o.d}:${o.m}`, { d: o.d, name: MATERIALS[o.m].name }, o.part.l);
    else if (o.dev) tally(outlets, `${o.kind}:${o.part.size}:${o.part.arc || ''}:${o.part.cov || ''}:${o.part.reg}:${o.part.dl || ''}:${o.part.gap || ''}`, { name: KINDS[o.kind].name,
      detail: [o.dev.size.name, o.dev.arc < 360 ? `${o.dev.arc}°` : '', o.dev.n ? `${o.part.dl} m, drippers every ${o.part.gap} cm` : '', o.part.cov && o.part.cov < 100 ? `throw turned to ${o.part.cov}%` : '', o.part.reg ? 'with regulator' : ''].filter(Boolean).join(', ') });
    else tally(fittings, `${o.kind}:${o.d}`, { d: o.d, name: KINDS[o.kind].name });
  }
  const sorted = (rows) => [...rows.values()].sort((a, b) => (b.d || 0) - (a.d || 0) || a.name.localeCompare(b.name));
  const pump = PUMPS[proj.src.pump];
  return { pump: `${pump.name} (${pump.kw} kW) centrifugal pump, ${pump.out} mm (${pump.inch}) delivery`, pipes: sorted(pipes), fittings: sorted(fittings), outlets: sorted(outlets) };
}
