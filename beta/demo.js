/* ---------- Flo: the demo project — a villa garden to explore and learn from (no DOM) ---------- */
import { addPart, blank, solve } from './network.js';
import { autoSize, check } from './advisor.js';

export const DEMO_NAME = 'Demo · villa garden';

// Laid out the way a crew would build it, then sized and checked by the advisor so it opens with nothing to fix.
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

  // the lawn: a lateral of rotors, each on a short riser
  let tee = add(main, 'tee', { turn: 'R' });
  let lateral = branch(tee, 'pipe', { l: 4 });
  for (let i = 0; i < 3; i++) {
    const t = add(lateral, 'tee', { turn: i % 2 ? 'L' : 'R' });
    add(branch(t, 'pipe', { l: 0.5 }), 'rotor', { size: 1, arc: i === 1 ? 360 : 180 });
    lateral = add(t, 'pipe', { l: 9 });
  }
  add(lateral, 'rotor', { size: 1, arc: 90 });
  main = add(tee, 'pipe', { l: 10 });

  // the shrub beds: pop-up sprays along the path edge
  tee = add(main, 'tee', { turn: 'L' });
  lateral = branch(tee, 'pipe', { l: 3 });
  for (let i = 0; i < 3; i++) {
    const t = add(lateral, 'tee', { turn: 'R' });
    add(branch(t, 'pipe', { l: 0.3 }), 'spray', { size: 2, arc: 180 });
    lateral = add(t, 'pipe', { l: 3.5 });
  }
  add(lateral, 'spray', { size: 2, arc: 90 });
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
  return p;
}
