/* ---------- Flo: the demo project — a villa garden to explore and learn from (no DOM) ---------- */
import { addPart, blank, solve } from './network.js?v=6';
import { autoSize, check } from './advisor.js?v=6';

export const DEMO_NAME = 'Demo · villa garden';

// Laid out the way a crew would build it, sized and checked by the advisor, and then given a few everyday faults
// for a learner to find in the design check and put right: one at a time, or all at once with Apply fixes.
export function demoProject() {
  const p = blank();
  p.name = DEMO_NAME;
  p.src.pump = 3;                                   // 2 HP
  const add = (from, kind, props = {}, port = 0) => Object.assign(addPart(p, { id: from ? from.id : 0, port }, kind), props);
  const branch = (from, kind, props) => add(from, kind, props, 1);

  // the pump set: short nipples either side of the valves, then the main heads out into the garden
  let main = add(null, 'pipe', { l: 0.1 });
  main = add(main, 'gate');
  main = add(main, 'pipe', { l: 0.1 });
  main = add(main, 'check');
  main = add(main, 'pipe', { l: 0.3 });
  main = add(main, 'e90', { turn: 'L' });
  main = add(main, 'pipe', { l: 6 });

  // the lawn: a lateral of rotors on short risers, half circles all facing the lawn, spaced so their water never meets
  let tee = add(main, 'tee', { turn: 'R' });
  let lateral = branch(tee, 'pipe', { l: 4 });
  const lawnFeed = lateral;
  for (let i = 0; i < 2; i++) {
    const t = add(lateral, 'tee', { turn: 'R' });
    add(branch(t, 'pipe', { l: 0.5 }), 'rotor', { size: 0, arc: 180 });
    lateral = add(t, 'pipe', { l: 20 });
  }
  add(lateral, 'rotor', { size: 0, arc: 90 });
  main = add(tee, 'pipe', { l: 14 });

  // the shrub beds: pop-up sprays along the path edge
  const sprays = [];
  let firstGap = null;
  tee = add(main, 'tee', { turn: 'L' });
  lateral = branch(tee, 'pipe', { l: 3 });
  for (let i = 0; i < 3; i++) {
    const t = add(lateral, 'tee', { turn: 'R' });
    sprays.push(add(branch(t, 'pipe', { l: 0.3 }), 'spray', { size: 2, arc: 180 }));
    lateral = add(t, 'pipe', { l: 8 });
    if (i === 0) firstGap = lateral;
  }
  sprays.push(add(lateral, 'spray', { size: 2, arc: 90 }));
  main = add(tee, 'pipe', { l: 8 });

  // the terrace: up the slope, then bubblers for the trees
  tee = add(main, 'tee', { turn: 'R' });
  let climb = branch(tee, 'e45', { turn: 'U' });
  climb = add(climb, 'pipe', { l: 5 });
  climb = add(climb, 'e45', { turn: 'D' });
  climb = add(climb, 'pipe', { l: 2 });
  for (let i = 0; i < 2; i++) {
    const t = add(climb, 'tee', { turn: 'L' });
    add(branch(t, 'pipe', { l: 1 }), 'bubbler', { size: 1 });
    climb = add(t, 'pipe', { l: 4 });
  }
  add(climb, 'bubbler', { size: 1 });
  main = add(tee, 'pipe', { l: 6 });

  // the hedge: a drip line behind its own ball valve
  const beforeHedge = main;
  main = add(main, 'ball');
  main = add(main, 'pipe', { l: 2 });
  add(main, 'drip', { dl: 40, gap: 30 });

  // size every pipe, then take the advisor's fixes until there are none left
  autoSize(p);
  for (let round = 0; round < 6; round++) {
    const todo = check(p, solve(p)).list.filter((x) => x.fix);
    if (!todo.length) break;
    for (const x of todo) x.fix.apply(p);
  }

  // now the faults, each one the design check finds and can fix:
  const part = (o) => p.parts.find((x) => x.id === o.id);
  part(lawnFeed).d = 16;                            // the lawn lateral starts too small, so the water rushes through it
  for (const s of sprays) part(s).reg = 0;          // the sprays went in without their pressure regulators
  part(firstGap).l = 5;                             // two sprays set too close together, so their water overlaps
  addPart(p, { id: beforeHedge.id, port: 0 }, 'tee');   // a spare tee left open, so that end runs dry
  return p;
}
