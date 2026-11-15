# Flo and the Hazen–Williams pipe calculator

The site opens straight into **Flo** (beta, in `beta/`): build a whole irrigation network in 3D (pump, pipes, fittings, water outlets) with live pressure and flow at every part.
The original single-pipe calculator is still at `calculator/` for anyone with its link.

Both use

    hf = 10.67 · L · Q^1.852 / (C^1.852 · D^4.87)

Q in m³/s, D and L in metres, C the Hazen–Williams roughness factor.

## Run

No build step. Serve the folder and open it in a browser:

```bash
python3 -m http.server 5173
```

Flo loads [three.js](https://threejs.org) from a CDN, so it needs an internet connection.

## Files

- `index.html` — sends visitors straight to Flo in `beta/`. Links shared from the calculator before it moved into `calculator/` are forwarded there.
- `calculator/` — `index.html`, `styles.css`, `calculator.js` (calculation and the pipe animation)
- `beta/` — Flo: `index.html`, `styles.css`, `intro.js` (wordmark and opening), `network.js` (the network model and the hydraulics), `advisor.js` (auto-sizing, pump duty, design check, zones, materials), `demo.js` (the demo project), `app.js` (the 3D view and the controls), `icon.svg` and `apple-touch-icon.png`
- `vercel.json` — makes `/calculator` and `/beta` redirect to the folder, so their relative files resolve
