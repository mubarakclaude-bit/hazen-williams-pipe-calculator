# Hazen–Williams pipe calculator

A standalone, single-page calculator for head loss, velocity and pressure drop in a pipe segment.
Mobile first: the result card stays on screen and the inputs sit in a bottom dock (swipe ruler, − / +, quick values, typed entry).

    hf = 10.67 · L · Q^1.852 / (C^1.852 · D^4.87)

Q in m³/s, D and L in metres, C the Hazen–Williams roughness factor.

## Run

No build step and no dependencies. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 5173
```

## Files

- `index.html` — markup
- `styles.css` — styles
- `calculator.js` — calculation and the pipe animation
