/* ---------- Hazen–Williams calculator ---------- */
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const one = (s, root = document) => root.querySelector(s);
  const all = (s, root = document) => [...root.querySelectorAll(s)];

  const SIZES = [16, 20, 25, 32, 40, 50, 63, 75, 90, 110, 125, 140, 160, 200, 250];
  const FIELDS = {
    q: { label: 'Flow rate', unit: 'm³/h', min: 0.5, max: 120, step: 0.5, def: 12, dec: 1, major: 5, presets: [2, 5, 10, 15, 20, 30, 50, 80, 120] },
    d: { label: 'Internal diameter', unit: 'mm', min: 16, max: 250, step: 1, def: 50, dec: 0, major: 10, presets: [20, 25, 32, 40, 50, 63, 75, 90, 110, 160, 200] },
    l: { label: 'Pipe length', unit: 'm', min: 5, max: 1000, step: 5, def: 100, dec: 0, major: 50, presets: [10, 25, 50, 100, 200, 300, 500, 1000] },
  };
  // [full name, short name for the tab, C factor]
  const MATERIALS = [
    ['PVC / uPVC', 'PVC', 150],
    ['HDPE / PE', 'HDPE', 140],
    ['Stainless steel', 'Stainless', 140],
    ['Mild steel (new)', 'Mild steel', 120],
    ['Galvanised iron (aged)', 'Galv. iron', 100],
  ];
  const V_LOW = 0.3, V_GUIDE = 1.5, V_HIGH = 2, V_SCALE = 3;
  const TICK = 10;                 // ruler px per step, mirrors --tick in styles.css
  const STORE = 'hw-calc';
  const DEFAULTS = { q: FIELDS.q.def, d: FIELDS.d.def, l: FIELDS.l.def, m: 0 };

  const val = { ...DEFAULTS, tab: 'q' };
  try { Object.assign(val, JSON.parse(localStorage.getItem(STORE)) || {}); } catch {}
  if (!MATERIALS[val.m]) val.m = 0;
  if (!FIELDS[val.tab] && val.tab !== 'm') val.tab = 'q';

  const state = { v: 0, D: 0.05, loss: 0 };
  const r = (k) => one(`[data-r="${k}"]`);
  const suggest = one('[data-suggest]');
  const input = one('[data-value]');
  const ruler = one('[data-ruler]');
  const track = one('[data-track]');
  const presets = one('[data-presets]');
  const mats = one('[data-materials]');

  const clamp = (k, n) => {
    const f = FIELDS[k];
    const snapped = Math.round(n / f.step) * f.step;
    return Number(Math.min(f.max, Math.max(f.min, snapped)).toFixed(f.dec));
  };
  const velocity = (qm3h, dmm) => (qm3h / 3600) / (Math.PI * (dmm / 1000) ** 2 / 4);
  const fmt = (n) => n < 100 ? n.toFixed(2) : n < 10000 ? n.toFixed(0) : new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 }).format(n);
  const short = (k) => String(Number(val[k].toFixed(FIELDS[k].dec)));
  const field = () => FIELDS[val.tab];      // undefined on the material tab
  const index = (k) => Math.round((val[k] - FIELDS[k].min) / FIELDS[k].step);

  function set(k, n, typing) {
    val[k] = clamp(k, n);
    compute(typing);
  }

  /* ----- tabs: pick which input the dock controls ----- */
  all('[data-tab]').forEach((b) => b.addEventListener('click', () => selectTab(b.dataset.tab)));
  function selectTab(t) {
    val.tab = t;
    all('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    one('[data-panel="num"]').hidden = t === 'm';
    one('[data-panel="mat"]').hidden = t !== 'm';
    const f = field();
    if (f) {
      one('[data-value-label]').textContent = f.label;
      one('[data-unit]').textContent = f.unit;
      input.min = f.min; input.max = f.max; input.step = f.step;
      input.inputMode = f.dec ? 'decimal' : 'numeric';
      ruler.setAttribute('aria-label', f.label);
      ruler.setAttribute('aria-valuemin', f.min);
      ruler.setAttribute('aria-valuemax', f.max);
      // ruler marks: a tall labelled tick at every round value
      const majors = [];
      for (let m = Math.ceil(f.min / f.major) * f.major; m <= f.max; m += f.major) majors.push(`<i class="major" style="left:${((m - f.min) / f.step) * TICK}px"><span>${m}</span></i>`);
      track.style.width = `${((f.max - f.min) / f.step) * TICK + 1}px`;
      track.innerHTML = majors.join('');
      presets.innerHTML = f.presets.map((p) => `<button type="button" class="chip" data-preset="${p}" aria-pressed="false" aria-label="${p} ${f.unit}">${p}</button>`).join('');
      ruler.scrollLeft = index(t) * TICK;
    }
    compute();
  }

  /* ----- ruler ----- */
  ruler.addEventListener('scroll', () => {
    const f = field();
    if (!f) return;
    const v = clamp(val.tab, f.min + Math.round(ruler.scrollLeft / TICK) * f.step);
    if (v !== val[val.tab]) { val[val.tab] = v; compute(); }
  }, { passive: true });
  // settle exactly on a tick when the swipe ends
  const settle = () => { if (field()) ruler.scrollTo({ left: index(val.tab) * TICK, behavior: reduced ? 'auto' : 'smooth' }); };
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
    const f = field(), k = val.tab;
    const to = { ArrowRight: val[k] + f.step, ArrowUp: val[k] + f.step, ArrowLeft: val[k] - f.step, ArrowDown: val[k] - f.step, PageUp: val[k] + f.step * 10, PageDown: val[k] - f.step * 10, Home: f.min, End: f.max }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    set(k, to);
  });

  /* ----- − / + (hold to repeat), typed value, quick values, materials ----- */
  all('[data-step]').forEach((b) => {
    const step = () => set(val.tab, val[val.tab] + Number(b.dataset.step) * field().step);
    let hold, repeat;
    const stop = () => { clearTimeout(hold); clearInterval(repeat); };
    b.addEventListener('pointerdown', () => { step(); hold = setTimeout(() => { repeat = setInterval(step, 55); }, 380); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
    b.addEventListener('click', (e) => { if (e.detail === 0) step(); });   // keyboard
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  input.addEventListener('input', () => { if (input.value !== '' && !Number.isNaN(Number(input.value))) set(val.tab, Number(input.value), true); });
  input.addEventListener('change', () => set(val.tab, Number(input.value) || field().def));
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  presets.addEventListener('click', (e) => { const b = e.target.closest('[data-preset]'); if (b) set(val.tab, Number(b.dataset.preset)); });

  mats.innerHTML = MATERIALS.map(([name, , c], i) => `<button type="button" class="mat" role="radio" data-mat="${i}" aria-checked="false"><span>${name}</span><small>C ${c}</small></button>`).join('');
  mats.addEventListener('click', (e) => { const b = e.target.closest('[data-mat]'); if (b) { val.m = Number(b.dataset.mat); compute(); } });

  suggest.addEventListener('click', () => set('d', Number(suggest.dataset.size)));
  one('[data-reset]').addEventListener('click', () => { Object.assign(val, DEFAULTS); compute(); });

  const sheet = one('[data-sheet]');
  one('[data-info]').addEventListener('click', () => sheet.showModal());
  one('[data-sheet-close]').addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

  /* ----- maths + readouts ----- */
  function compute(typing) {
    const Q = val.q / 3600;          // m³/s
    const D = val.d / 1000;          // m
    const L = val.l;                 // m
    const C = MATERIALS[val.m][2];
    const hf = (10.67 * L * Math.pow(Q, 1.852)) / (Math.pow(C, 1.852) * Math.pow(D, 4.8704));
    const v = velocity(val.q, val.d);

    r('v').textContent = fmt(v);
    r('hf').textContent = fmt(hf);
    r('hf100').textContent = fmt(hf / L * 100);
    r('bar').textContent = fmt(hf * 0.0981);
    one('[data-loss]').textContent = `Outlet · −${fmt(hf)} m`;
    one('[data-subst]').textContent = `Now: Q = ${Q.toFixed(5)} m³/s · D = ${D.toFixed(3)} m · L = ${L} m · C = ${C}`;

    // verdict, plus the pipe size that would bring velocity back into range
    const fits = SIZES.find((s) => velocity(val.q, s) <= V_GUIDE);
    let s = 'ok', label = 'Good', why = `within ${V_LOW}–${V_GUIDE} m/s`, tip = null;
    if (v > V_HIGH) { s = 'bad'; label = 'Too fast'; why = 'surge risk'; tip = fits; }
    else if (v > V_GUIDE) { s = 'warn'; label = 'A bit fast'; why = `above ${V_GUIDE} m/s`; tip = fits; }
    else if (v < V_LOW) { s = 'warn'; label = 'Slow'; why = 'pipe oversized'; tip = fits < val.d ? fits : null; }
    if (v > V_GUIDE && !fits) why = 'reduce or split the flow';
    document.body.dataset.state = s;
    one('[data-status]').textContent = label;
    one('[data-reason]').textContent = `· ${why}`;
    suggest.hidden = !tip;
    if (tip) { suggest.dataset.size = tip; suggest.textContent = `Try ${tip} mm`; }
    one('[data-mark]').style.left = `${Math.min(1, v / V_SCALE) * 100}%`;

    // dock
    for (const k of Object.keys(FIELDS)) one(`[data-tab-v="${k}"]`).textContent = `${short(k)} ${FIELDS[k].unit}`;
    one('[data-tab-v="m"]').textContent = MATERIALS[val.m][1];
    all('[data-mat]').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.mat) === val.m)));
    const f = field();
    if (f) {
      const k = val.tab, text = val[k].toFixed(f.dec);
      if (!typing) input.value = text;
      input.style.width = `${Math.max(2, input.value.length) + 0.4}ch`;
      ruler.setAttribute('aria-valuenow', val[k]);
      ruler.setAttribute('aria-valuetext', `${text} ${f.unit}`);
      if (Math.round(ruler.scrollLeft / TICK) !== index(k)) ruler.scrollLeft = index(k) * TICK;
      all('[data-preset]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.preset) === val[k])));
    }

    state.v = v; state.D = D; state.loss = Math.min(1, Math.sqrt(hf / 50));
    readTheme();
    try { localStorage.setItem(STORE, JSON.stringify(val)); } catch {}
  }

  /* ----- pipe picture: particle speed = velocity, bore = diameter, falling line = head lost ----- */
  const cv = one('[data-pipe-viz]');
  const ctx = cv.getContext('2d');
  const theme = {};
  function readTheme() {
    const cs = getComputedStyle(document.body);
    for (const k of ['accent', 'muted', 'state']) theme[k] = cs.getPropertyValue(`--${k}`).trim();
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readTheme);

  const parts = Array.from({ length: 120 }, () => ({ x: Math.random(), y: Math.random() * 2 - 1, s: 0.6 + Math.random() * 0.4 }));
  let running = false;
  const draw = () => {
    if (!running) return;
    requestAnimationFrame(draw);
    const dpr = Math.min(devicePixelRatio, 2);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // energy line: level dashes = head at the inlet, solid line falls by the head lost
    const lineTop = 24, lineRoom = Math.max(10, (h - lineTop) * 0.3), drop = state.loss * lineRoom;
    ctx.globalAlpha = 0.2; ctx.fillStyle = theme.state;
    ctx.beginPath(); ctx.moveTo(0, lineTop); ctx.lineTo(w, lineTop); ctx.lineTo(w, lineTop + drop); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.5; ctx.strokeStyle = theme.muted; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(0, lineTop); ctx.lineTo(w, lineTop); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.strokeStyle = theme.state; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, lineTop); ctx.lineTo(w, lineTop + drop); ctx.stroke();

    // pipe
    const room = h - lineTop - lineRoom - 14;
    const bore = 8 + Math.min(1, (state.D * 1000 - 16) / 234) * Math.max(0, room - 8);
    const cy = lineTop + lineRoom + 6 + room / 2, top = cy - bore / 2;
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, theme.accent); g.addColorStop(1, theme.state);
    ctx.globalAlpha = 0.18; ctx.fillStyle = g; ctx.fillRect(0, top, w, bore);
    ctx.globalAlpha = 0.6; ctx.strokeStyle = theme.muted; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(w, top); ctx.moveTo(0, top + bore); ctx.lineTo(w, top + bore); ctx.stroke();

    const speed = reduced ? 0 : Math.min(state.v, 6) * 0.006;
    ctx.fillStyle = theme.accent;
    for (const p of parts) {
      // faster at the centre line, slower at the walls
      const prof = 1 - p.y * p.y * 0.7;
      p.x += speed * prof * p.s;
      if (p.x > 1) p.x -= 1;
      const len = Math.min(36, Math.max(2, state.v * 7 * prof));
      ctx.globalAlpha = 0.35 + 0.5 * prof;
      ctx.fillRect(p.x * w, cy + p.y * Math.max(1, bore / 2 - 2) - 0.75, len, 1.5);
    }
    ctx.globalAlpha = 1;
  };
  // only animate while the pipe is on screen
  new IntersectionObserver(([entry]) => {
    running = entry.isIntersecting;
    if (running) draw();
  }).observe(cv);

  selectTab(val.tab);
})();
