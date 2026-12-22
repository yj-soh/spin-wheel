# Spin Wheel 🎡

A simple spinner wheel that picks one choice from many. Plain HTML/CSS/JavaScript — no dependencies, no build step.

## Usage

- Type choices in the textbox, one per line: `<choice>,<weight>` (weight is an optional positive integer, default 1 — bigger weight = bigger slice).
- Click the wheel to spin. It rotates 3–5 rounds clockwise and lands with the arrow pointing at the winner, shown in a box over the wheel.
- **Copy result** copies the wheel + winner as an image to the clipboard (falls back to a download if the clipboard blocks images).
- The URL stays in sync with the textbox (`?inputs=A:1,b:2,C:3`, labels percent-encoded), so you can bookmark or share a pre-filled wheel. You can also seed it directly: [index.html?inputs=A:1,b:2,C:3](index.html?inputs=A:1,b:2,C:3)
- `test.html` is a standalone diagnostic page for the spin animation; `smoke-test.js` is a headless logic check (`node smoke-test.js`).

## Run locally

Any static server works:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy to GitHub Pages

Repo → Settings → Pages → Source: *Deploy from a branch* → branch `main`, folder `/ (root)`. The site serves at `https://<user>.github.io/<repo>/`.
