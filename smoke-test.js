// Headless smoke test: run app.js against a stub DOM and simulate a spin.
// Records every canvas rotate() call to verify intermediate frames draw.
const fs = require("fs");
const vm = require("vm");

const rotations = []; // every ctx.rotate() argument, in order

function makeCtx() {
  const target = {};
  return new Proxy(target, {
    get(t, prop) {
      if (prop === "measureText") return () => ({ width: 100 });
      if (prop === "canvas") return {};
      if (prop === "rotate") return (a) => { rotations.push(a); };
      if (!(prop in t)) t[prop] = (..._a) => undefined;
      return t[prop];
    },
    set(t, prop, v) { t[prop] = v; return true; },
  });
}

function makeEl(id) {
  const listeners = {};
  return {
    id,
    hidden: false,
    disabled: false,
    value: "",
    textContent: "",
    width: 0,
    height: 0,
    clientWidth: 500,
    addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
    fire(ev) { (listeners[ev] || []).forEach((fn) => fn({})); },
    listeners,
    getContext: () => makeCtx(),
  };
}

const els = {};
for (const id of ["wheel", "result", "copyBtn", "choices"]) {
  els[id] = makeEl(id);
}

let fakeNow = 0;
const timers = []; // {fn, active}

const sandbox = {
  console,
  Math,
  Number,
  performance: { now: () => fakeNow },
  URLSearchParams,
  Promise,
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: (fn) => { timers.push({ fn, active: true }); return timers.length; },
  clearInterval: (id) => { if (timers[id - 1]) timers[id - 1].active = false; },
  document: {
    getElementById: (id) => els[id] || null,
    createElement: () => makeEl("offscreen"),
  },
};
sandbox.window = {
  addEventListener: () => {},
  history: { replaceState: () => {} },
  location: { search: "?inputs=A:1,b:2,C:3", pathname: "/index.html" },
  devicePixelRatio: 1,
};
sandbox.navigator = {};
vm.createContext(sandbox);

const code = fs.readFileSync("app.js", "utf8");
try {
  vm.runInContext(code, sandbox);
} catch (e) {
  console.log("LOAD ERROR:", e.message);
  process.exit(1);
}
console.log("load: OK");
console.log("textarea value after URL seed:", JSON.stringify(els.choices.value));

// Simulate user typing choices
els.choices.value = "A,1\nB,2\nC,3";
els.choices.fire("input");
const rotatesBefore = rotations.length;

// Simulate a click on the wheel itself
els.wheel.fire("click");
console.log("active timers after click:", timers.filter((t) => t.active).length);

// Advance the fake clock in ~16ms steps, running timer callbacks
let ticks = 0;
while (timers.some((t) => t.active) && ticks < 100000) {
  fakeNow += 16;
  ticks++;
  timers.filter((t) => t.active).forEach((t) => t.fn());
  if (!els.result.hidden) break;
}

const spinRotations = rotations.slice(rotatesBefore).filter((a) => a !== 0);
const uniq = new Set(spinRotations.map((a) => a.toFixed(4))).size;
const hasNaN = spinRotations.some((a) => !Number.isFinite(a));

console.log("ticks driven:", ticks, `(simulated ${(ticks * 16) / 1000}s)`);
console.log("rotate() calls during spin:", spinRotations.length, "| distinct angles:", uniq);
console.log("first angles:", spinRotations.slice(0, 3).map((a) => Number(a).toFixed(3)).join(", "));
console.log("last angles: ", spinRotations.slice(-3).map((a) => Number(a).toFixed(3)).join(", "));
console.log("result text:", JSON.stringify(els.result.textContent));
console.log("result hidden:", els.result.hidden);
console.log("copyBtn disabled:", els.copyBtn.disabled);

if (els.result.hidden) { console.log("VERDICT: FAIL — result never appeared"); process.exit(1); }
if (hasNaN) { console.log("VERDICT: FAIL — NaN rotation (ctx.rotate would no-op)"); process.exit(1); }
if (uniq < 50) { console.log("VERDICT: FAIL — too few distinct frames, no visible motion"); process.exit(1); }
console.log("VERDICT: OK — animation drew", uniq, "distinct frames and landed on a result");
