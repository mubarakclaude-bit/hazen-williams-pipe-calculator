/* ---------- Flo: the wordmark, and the short opening that plays as the app starts ----------
   A plain script, not a module, so the opening is on screen before three.js has finished loading. */
(() => {
  // The letters are one even line: f, then l running on into o.
  const PATHS = [
    'M34 104V48C34 26 44 16 62 16C68 16 72 17 76 19',
    'M18 56H58',
    'M100 12V82C100 96 110 102 124 102C132 102 138 98 142.8 93.2',
    'M142.8 93.2A30 30 0 1 1 185.2 50.8A30 30 0 1 1 142.8 93.2',
  ];
  const mark = (cls, draw) => `<svg class="${cls}" viewBox="0 0 212 120" aria-hidden="true">${PATHS.map((d, i) => `<path d="${d}"${draw ? ` pathLength="1" style="--i:${i}"` : ''}/>`).join('')}</svg>`;
  window.floMark = mark;
  for (const slot of document.querySelectorAll('[data-mark]')) slot.innerHTML = mark('mark');

  const intro = document.querySelector('[data-intro]');
  if (!intro) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // the full opening once per visit; a reload while working gets a quicker one
  let quick = false;
  try { quick = sessionStorage.getItem('flo-seen') === '1'; sessionStorage.setItem('flo-seen', '1'); } catch {}
  intro.querySelector('[data-intro-mark]').innerHTML = mark('mark', true);
  intro.classList.toggle('quick', quick);
  document.body.classList.add('opening');

  // the wordmark draws itself, holds for a beat, then the opening fades and the project settles into place
  let done = false;
  function open() {
    if (done) return;
    done = true;
    intro.classList.add('leaving');
    document.body.classList.remove('opening');
    dispatchEvent(new Event('flo:start'));
    setTimeout(() => intro.remove(), reduced ? 0 : 600);
  }
  const timer = setTimeout(open, reduced ? 250 : quick ? 700 : 1500);
  // a tap or a key moves straight on
  const skip = () => { clearTimeout(timer); open(); };
  intro.addEventListener('pointerdown', skip);
  addEventListener('keydown', (e) => { if (!done && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); skip(); } });
})();
