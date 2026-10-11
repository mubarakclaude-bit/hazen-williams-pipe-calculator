# Hazen–Williams pipe tools

Two tools for irrigation pipework, served from one site. The home page offers both.

- **Pipe calculator** (`calculator/`): a single-page calculator for head loss, velocity and pressure drop in one pipe run.
  Mobile first: the result card stays on screen and the inputs sit in a bottom dock (swipe ruler, − / +, quick values, typed entry).
- **Hazen 3D, beta** (`beta/`): build a whole network in 3D (pump, pipes, fittings, water outlets) with live pressure and flow at every part.

Both use

    hf = 10.67 · L · Q^1.852 / (C^1.852 · D^4.87)

Q in m³/s, D and L in metres, C the Hazen–Williams roughness factor.

## Run

No build step. Serve the folder and open it in a browser:

```bash
python3 -m http.server 5173
```

The beta loads [three.js](https://threejs.org) from a CDN, so it needs an internet connection.

## Files

- `index.html` — home page with the two choices. Links shared from the calculator before it moved into `calculator/` are forwarded there.
- `calculator/` — `index.html`, `styles.css`, `calculator.js` (calculation and the pipe animation)
- `beta/` — `index.html`, `styles.css`, `network.js` (the network model and the hydraulics), `advisor.js` (auto-sizing, pump duty, design check, zones, materials), `app.js` (the 3D view and the controls)
- `vercel.json` — makes `/calculator` and `/beta` redirect to the folder, so their relative files resolve
