/* Spin Wheel — vanilla JS, no dependencies. */

(() => {
  "use strict";

  const canvas = document.getElementById("wheel");
  const ctx = canvas.getContext("2d");
  const resultEl = document.getElementById("result");
  const copyBtn = document.getElementById("copyBtn");
  const textarea = document.getElementById("choices");

  const ARROW_ANGLE = -Math.PI / 2; // arrow sits at 12 o'clock
  const SIZE = 600;                 // internal canvas resolution

  /** Distinct, light background colors (black text stays readable). */
  function sliceColor(i, n) {
    // Golden-angle hue stepping keeps neighbors visually distinct.
    const hue = (i * 137.508) % 360;
    const light = n > 12 ? 82 : 78; // slightly lighter when hues crowd
    return `hsl(${hue.toFixed(1)}, 72%, ${light}%)`;
  }

  /**
   * Parse the textarea format: one choice per line, `text,weight`.
   * Weight defaults to 1 when omitted or invalid. Blank lines ignored.
   */
  function parseChoices(text) {
    const choices = [];
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const comma = line.lastIndexOf(",");
      let label = line;
      let weight = 1;
      if (comma > 0) {
        const w = Number(line.slice(comma + 1).trim());
        if (Number.isInteger(w) && w > 0) {
          label = line.slice(0, comma).trim();
          weight = w;
        }
      }
      if (label) choices.push({ label, weight });
    }
    return choices;
  }

  /**
   * Read `?inputs=A:1,b:2,C:3` (comma-separated `text:weight`, labels
   * percent-encoded). Returns textarea lines, or null when absent.
   */
  function choicesFromURL() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("inputs");
    if (!raw) return null;
    const lines = [];
    for (const part of raw.split(",")) {
      const item = part.trim();
      if (!item) continue;
      const colon = item.lastIndexOf(":");
      if (colon > 0) {
        const w = Number(item.slice(colon + 1).trim());
        if (Number.isInteger(w) && w > 0) {
          const encoded = item.slice(0, colon).trim();
          let label = encoded;
          try { label = decodeURIComponent(encoded); } catch (_) { /* keep raw */ }
          lines.push(`${label},${w}`);
          continue;
        }
      }
      lines.push(item); // no valid weight → defaults to 1
    }
    return lines.join("\n");
  }

  /** Serialise choices to the URL format: `A:1,b:2,C:3` (labels encoded). */
  function serialiseChoices(choices) {
    return choices.map((c) => `${encodeURIComponent(c.label)}:${c.weight}`).join(",");
  }

  /** Keep the `inputs` URL param in sync with the textbox (shareable link). */
  let urlSyncTimer = null;
  function syncURL(choices) {
    clearTimeout(urlSyncTimer);
    urlSyncTimer = setTimeout(() => {
      const inputs = serialiseChoices(choices);
      const params = new URLSearchParams(window.location.search);
      params.delete("inputs");
      const rest = params.toString();
      const parts = [];
      if (inputs) parts.push(`inputs=${inputs}`);
      if (rest) parts.push(rest);
      const qs = parts.join("&");
      const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
      window.history.replaceState(null, "", url);
    }, 250);
  }

  class Wheel {
    constructor(canvas) {
      this.canvas = canvas;
      this.choices = [];
      this.rotation = 0;       // current wheel rotation (radians, clockwise)
      this.lastChosen = null;   // result of the most recent spin
      this.spinning = false;
      this.onSpinEnd = null;
      this.dpr = 1;
      this.#resize();
      window.addEventListener("resize", () => this.#resize());
    }

    /** Match the backing store to the CSS size for crisp rendering. */
    #resize() {
      const cssSize = this.canvas.clientWidth || SIZE;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = SIZE;
      this.canvas.height = SIZE;
      this.draw();
    }

    setChoices(choices) {
      this.choices = choices;
      this.draw();
    }

    /** Weighted random pick. */
    #pick() {
      const total = this.choices.reduce((s, c) => s + c.weight, 0);
      let r = Math.random() * total;
      for (const c of this.choices) {
        r -= c.weight;
        if (r < 0) return c;
      }
      return this.choices[this.choices.length - 1];
    }

    spin() {
      if (this.spinning || this.choices.length === 0) return;
      this.spinning = true;
      resultEl.hidden = true;

      const chosen = this.#pick();
      const total = this.choices.reduce((s, c) => s + c.weight, 0);

      // Slice sweep and the chosen slice's center angle (wheel space,
      // where the first slice starts at 12 o'clock, matching draw()).
      const sliceAngle = (c) => (c.weight / total) * Math.PI * 2;
      let start = -Math.PI / 2;
      let chosenOffset = 0;
      for (const c of this.choices) {
        if (c === chosen) {
          chosenOffset = start + sliceAngle(c) / 2;
          break;
        }
        start += sliceAngle(c);
      }

      // Land with the chosen slice center (plus small jitter inside the
      // slice) under the arrow. The fractional part of the spin rounds is
      // folded into delta, so alignment stays exact.
      const jitter = (Math.random() - 0.5) * sliceAngle(chosen) * 0.7;
      const rounds = 3 + Math.random() * 2; // 3~5 full rounds
      const fracTurn = rounds - Math.floor(rounds);
      let delta = (ARROW_ANGLE - chosenOffset - jitter - this.rotation - fracTurn * Math.PI * 2) % (Math.PI * 2);
      if (delta < 0) delta += Math.PI * 2; // always spin clockwise
      const target = this.rotation + rounds * Math.PI * 2 + delta;

      this.#animate(this.rotation, target, 3400 + Math.random() * 600, () => {
        this.rotation = target % (Math.PI * 2);
        this.spinning = false;
        this.draw();
        this.#showResult(chosen);
        if (this.onSpinEnd) this.onSpinEnd(chosen);
      });
    }

    /**
     * Drive frames from a 60Hz timer + wall-clock easing instead of
     * requestAnimationFrame. rAF is tied to the display link and gets
     * throttled/stalled in preview panes, occluded windows and some
     * webviews — which renders the wheel frozen while the spin still
     * "completes". Timers keep ticking there, and reading the clock
     * directly (never the callback argument) rules out NaN timestamps.
     */
    #animate(from, to, duration, done) {
      const startAt = performance.now();
      const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
      let timer = null;
      const finish = () => {
        clearInterval(timer);
        this.rotation = to;
        this.draw();
        done();
      };
      timer = setInterval(() => {
        const t = Math.min(Math.max((performance.now() - startAt) / duration, 0), 1);
        if (t >= 1) { finish(); return; }
        this.rotation = from + (to - from) * easeOutCubic(t);
        this.draw();
      }, 1000 / 60);
    }

    #showResult(chosen) {
      this.lastChosen = chosen;
      resultEl.textContent = chosen.label;
      resultEl.hidden = false;
      copyBtn.disabled = false;
    }

    draw() {
      const c = this.choices;
      const total = c.reduce((s, x) => s + x.weight, 0);
      const cx = SIZE / 2;
      const cy = SIZE / 2;
      const radius = SIZE / 2 - 12;

      ctx.save();
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.translate(cx, cy);

      if (c.length === 0) {
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fillStyle = "#2a2540";
        ctx.fill();
        ctx.fillStyle = "#9a92b5";
        ctx.font = "600 26px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Add choices to begin", 0, 0);
        ctx.restore();
        return;
      }

      ctx.rotate(this.rotation);

      let angle = -Math.PI / 2; // start at 12 o'clock in wheel space
      const isSingle = c.length === 1;
      c.forEach((choice, i) => {
        const sweep = (choice.weight / total) * Math.PI * 2;
        const color = sliceColor(i, c.length);

        // Slice
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, angle, angle + sweep, false);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = "rgba(20, 18, 31, 0.85)";
        ctx.lineWidth = isSingle ? 0 : 3;
        if (!isSingle) ctx.stroke();

        // Label: centered in the slice, rotated around the circle's center
        if (sweep > 0.02) {
          const mid = angle + sweep / 2;
          const labelRadius = radius * (c.length > 6 ? 0.72 : 0.62);
          ctx.save();
          ctx.rotate(mid);
          ctx.translate(labelRadius, 0);
          ctx.rotate(Math.PI / 2); // text runs radially, reads outward
          const fontSize = Math.min(30, Math.max(12, radius / (choice.label.length * 0.55 + 2)));
          ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
          ctx.fillStyle = "#000000";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const maxChars = Math.floor(radius * 0.85 / (fontSize * 0.55));
          const label = choice.label.length > maxChars
            ? choice.label.slice(0, maxChars - 1) + "…" : choice.label;
          ctx.fillText(label, 0, 0, sweep * labelRadius * 1.6);
          ctx.restore();
        }

        angle += sweep;
      });

      // Hub
      ctx.rotate(-this.rotation); // keep hub decor upright
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fillStyle = "#fff3df";
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = "#4a3f78";
      ctx.stroke();

      ctx.restore();
    }
  }

  /** Wrap `text` into lines that fit `maxW` at the current font. */
  function wrapText(c2d, text, maxW) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    const fits = (s) => c2d.measureText(s).width <= maxW;
    for (const word of words) {
      const next = line ? line + " " + word : word;
      if (fits(next)) { line = next; continue; }
      if (line) lines.push(line);
      // Hard-break words longer than maxW
      let chunk = "";
      for (const ch of word) {
        if (fits(chunk + ch)) { chunk += ch; }
        else { lines.push(chunk); chunk = ch; }
      }
      line = chunk;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [text];
  }

  function roundedRect(c2d, x, y, w, h, r) {
    c2d.beginPath();
    c2d.moveTo(x + r, y);
    c2d.arcTo(x + w, y, x + w, y + h, r);
    c2d.arcTo(x + w, y + h, x, y + h, r);
    c2d.arcTo(x, y + h, x, y, r);
    c2d.arcTo(x, y, x + w, y, r);
    c2d.closePath();
  }

  /**
   * Compose a shareable snapshot: wheel + arrow + the result banner,
   * mirroring the on-screen DOM look. Background stays transparent so the
   * PNG blends into whatever it is pasted onto.
   */
  function buildResultImage() {
    // Snug padding: the rivet above the wheel needs headroom; the wheel
    // itself bounds the sides and bottom.
    const padTop = 52;
    const padSide = 16;
    const padBottom = 16;
    const width = SIZE + padSide * 2;
    const height = SIZE + padTop + padBottom;
    const off = document.createElement("canvas");
    off.width = width;
    off.height = height;
    const o = off.getContext("2d");
    const cx = padSide + SIZE / 2;
    const wheelTop = padTop;
    const wheelCX = padSide + SIZE / 2;
    const wheelCY = padTop + SIZE / 2;

    // Wheel + a thin dark rim so the circle keeps its edge on light
    // backgrounds (PNG background itself stays transparent).
    o.drawImage(canvas, padSide, wheelTop);
    o.beginPath();
    o.arc(wheelCX, wheelCY, SIZE / 2 - 8, 0, Math.PI * 2);
    o.lineWidth = 12;
    o.strokeStyle = "#2a2540";
    o.stroke();

    // Arrow at 12 o'clock (mirrors the CSS arrow)
    const tipY = wheelTop + 20;
    o.beginPath();
    o.moveTo(cx - 20, tipY - 44);
    o.lineTo(cx + 20, tipY - 44);
    o.lineTo(cx, tipY);
    o.closePath();
    o.fillStyle = "#ffb347";
    o.fill();
    o.beginPath();
    o.arc(cx, tipY - 55, 9, 0, Math.PI * 2);
    o.fillStyle = "#fff3df";
    o.fill();

    // Result banner, like the DOM .result box
    if (wheel.lastChosen && !resultEl.hidden) {
      const label = wheel.lastChosen.label;
      o.font = "700 34px system-ui, sans-serif";
      const lines = wrapText(o, label, 380);
      const lineH = 42;
      const textW = Math.max(...lines.map((l) => o.measureText(l).width));
      const boxW = Math.min(width - padSide * 4, textW + 72);
      const boxH = lines.length * lineH + 40;
      const bx = (width - boxW) / 2;
      const by = wheelCY - boxH / 2;

      o.save();
      o.shadowColor = "rgba(0, 0, 0, 0.5)";
      o.shadowBlur = 24;
      o.shadowOffsetY = 10;
      roundedRect(o, bx, by, boxW, boxH, 14);
      o.fillStyle = "#ffffff";
      o.fill();
      o.restore();

      o.lineWidth = 6;
      o.strokeStyle = "#ffb347";
      roundedRect(o, bx, by, boxW, boxH, 14);
      o.stroke();

      o.fillStyle = "#14121f";
      o.textAlign = "center";
      o.textBaseline = "middle";
      lines.forEach((l, i) => {
        o.fillText(l, wheelCX, by + 20 + lineH * (i + 0.5), boxW - 40);
      });
    }

    return off;
  }

  /** Fallback when clipboard image writes are unavailable/blocked. */
  function downloadResultImage(off) {
    const a = document.createElement("a");
    a.download = "spin-result.png";
    a.href = off.toDataURL("image/png");
    a.click();
    flashCopyBtn("Clipboard blocked — downloaded instead");
  }

  function flashCopyBtn(msg) {
    const original = "Copy result";
    copyBtn.textContent = msg;
    setTimeout(() => { copyBtn.textContent = original; }, 2200);
  }

  async function copyResultImage() {
    if (resultEl.hidden || !wheel.lastChosen) return;
    const off = buildResultImage();
    try {
      // Promise form works in Safari too; blob form in Chromium/Firefox.
      const item = new ClipboardItem({
        "image/png": new Promise((res) => off.toBlob(res, "image/png")),
      });
      await navigator.clipboard.write([item]);
      flashCopyBtn("Copied ✓");
    } catch (err) {
      downloadResultImage(off);
    }
  }

  // ----- Wiring -----

  const wheel = new Wheel(canvas);

  function syncFromTextarea() {
    const parsed = parseChoices(textarea.value);
    wheel.setChoices(parsed);
    wheel.lastChosen = null;
    resultEl.hidden = true;
    copyBtn.disabled = true;
    syncURL(parsed);
  }

  textarea.addEventListener("input", syncFromTextarea);

  const doSpin = () => wheel.spin();
  canvas.addEventListener("click", doSpin);
  copyBtn.addEventListener("click", copyResultImage);
  // Seed from `?inputs=A:1,b:2,C:3` when present.
  const fromURL = choicesFromURL();
  if (fromURL !== null) textarea.value = fromURL;
  syncFromTextarea();
})();
