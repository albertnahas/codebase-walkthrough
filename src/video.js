// Renders one track of a walkthrough to MP4 with HyperFrames (HTML rendered to
// video by seeking a paused GSAP timeline frame by frame, so every render is the
// same). Writes a normal HyperFrames project you can open and edit, one scene
// file per scene, then renders it. Narration comes from local text to speech
// (Kokoro through `hyperframes tts`); the voice length sets each scene's length.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { snippets, snippetKey } from "./check.js";
import { codeHTML, diagramSVG, esc, layout } from "./render.js";

const HF = ["-y", "hyperframes@0.10.43"];
const W = 1920;
const H = 1080;
const COLORS = {
  bg: "#0b0f14", surface: "#121821", node: "#141b25", nodeLit: "#0f2e2d", ink: "#e7ecf2", muted: "#8b97a7",
  faint: "#556273", line: "#222d3a", lineStrong: "#3a4757", accent: "#2dd4bf", accentInk: "#5eead4",
};
const asset = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");

function npx(args, cwd) {
  return execFileSync("npx", [...HF, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 });
}

// Every finding of `hyperframes check`, wherever it sits in the report.
function checkFindings(project) {
  let out;
  try {
    out = npx(["check", "--json"], project);
  } catch (e) {
    out = e.stdout;
  }
  const found = [];
  const walk = (x) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") {
      if (x.code && x.severity) found.push(x);
      Object.values(x).forEach(walk);
    }
  };
  walk(JSON.parse(out));
  return found;
}

// Length of a PCM WAV file in seconds, from its header.
function wavSeconds(file) {
  const b = readFileSync(file);
  let byteRate = 0;
  for (let i = 12; i < b.length - 8; ) {
    const id = b.toString("ascii", i, i + 4);
    const size = b.readUInt32LE(i + 4);
    if (id === "fmt ") byteRate = b.readUInt32LE(i + 16);
    if (id === "data") return size / byteRate;
    i += 8 + size + (size % 2);
  }
  throw new Error(`no audio data in ${file}`);
}

function speak(text, file, voice, cwd) {
  const txt = file.replace(/\.wav$/, ".txt");
  const key = `${voice}\n${text}`;
  if (!(existsSync(file) && existsSync(txt) && readFileSync(txt, "utf8") === key)) {
    writeFileSync(txt, key);
    writeFileSync(txt + ".say", text);
    npx(["tts", "--text-file", txt + ".say", "-o", file, "--voice", voice], cwd);
  }
  return wavSeconds(file);
}

// Narration split into caption lines of at most ~14 words, timed by word count.
function captions(text, start, length) {
  const chunks = [];
  for (const sentence of text.match(/[^.!?]+[.!?]*/g) || [text]) {
    // Long sentences break at a comma or colon near the middle, else at the middle.
    let rest = sentence.trim().split(/\s+/);
    while (rest.length > 14) {
      const half = Math.ceil(rest.length / 2);
      const marks = rest.map((w, i) => (/[,;:]$/.test(w) && i >= 3 && i < rest.length - 3 ? i : -1)).filter((i) => i >= 0);
      const cut = marks.length ? marks.reduce((a, b) => (Math.abs(b - half) < Math.abs(a - half) ? b : a)) + 1 : half;
      chunks.push(rest.slice(0, cut).join(" "));
      rest = rest.slice(cut);
    }
    chunks.push(rest.join(" "));
  }
  const total = chunks.reduce((n, c) => n + c.split(/\s+/).length, 0);
  let t = start;
  return chunks.map((c) => {
    const d = (c.split(/\s+/).length / total) * length;
    const out = { text: c, start: +t.toFixed(2), duration: +d.toFixed(2) };
    t += d;
    return out;
  });
}

const STYLE = `
  #root { position: absolute; inset: 0; background: ${COLORS.bg}; color: ${COLORS.ink}; font-family: Inter, sans-serif;
    --font-ui: Inter, sans-serif; --font-mono: "JetBrains Mono", monospace;
    --surface: ${COLORS.surface}; --node-bg: ${COLORS.node}; --ink: ${COLORS.ink}; --muted: ${COLORS.muted}; --faint: ${COLORS.faint};
    --line: ${COLORS.line}; --line-strong: ${COLORS.lineStrong}; --accent: ${COLORS.accent}; --accent-ink: ${COLORS.accentInk};
    --accent-soft: ${COLORS.nodeLit}; --hl-bg: rgba(45, 212, 191, 0.12); --code-bg: #0e141c; --code-ink: #d5dde6;
    --tok-k: #c792ea; --tok-s: #a5d6a7; --tok-c: #6b7889; --tok-n: #f5b971; --tok-f: #82aaff; }
  .top { position: absolute; left: 96px; right: 96px; top: 56px; display: flex; justify-content: space-between; font-size: 22px; color: ${COLORS.muted}; font-weight: 500; }
  .top b { color: ${COLORS.ink}; font-weight: 700; }
  .top .count { font-variant-numeric: tabular-nums; color: ${COLORS.accentInk}; }
  .stage { position: absolute; left: 96px; top: 130px; width: 940px; height: 720px; border: 1px solid ${COLORS.line}; border-radius: 28px; background: ${COLORS.surface}; padding: 28px; overflow: hidden; }
  .stage svg { width: 100%; height: 100%; }
  .panel { position: absolute; left: 1090px; top: 130px; width: 734px; height: 720px; display: flex; flex-direction: column; gap: 22px; }
  .kicker { font-size: 20px; font-weight: 600; color: ${COLORS.accentInk}; letter-spacing: 0.02em; }
  .panel h1 { margin: 0; font-size: 50px; line-height: 1.12; letter-spacing: -0.025em; font-weight: 800; max-width: 640px; }
  .panel h2 { margin: 0; font-size: 44px; line-height: 1.14; letter-spacing: -0.02em; font-weight: 800; max-width: 640px; }
  .panel .lead { margin: 0; font-size: 28px; line-height: 1.45; color: ${COLORS.muted}; max-width: 620px; }
  .code { border-radius: 18px; }
  .code figcaption { font-size: 17px; padding: 12px 18px; }
  .code-label { font-size: 18px; padding: 12px 18px 0; }
  .code pre { font-size: 18px; line-height: 1.62; overflow: hidden; padding: 10px 0 14px; }
  .code .ln { border-left-width: 4px; }
  .cap { position: absolute; left: 192px; right: 192px; top: 884px; text-align: center; font-size: 34px; line-height: 1.35; font-weight: 500; color: ${COLORS.ink}; text-wrap: balance; }
`;

const page = (id, body, script) => `<template>
<style>${asset("../player/diagram.css")}${STYLE}</style>
<div id="root" data-composition-id="${id}" data-width="${W}" data-height="${H}">
${body}
</div>
<script>
${script}
window.__timelines["${id}"] = tl;
</script>
</template>
`;

// The stage's inner size; camera boxes keep this shape so nothing letterboxes.
const STAGE = { w: 884, h: 664 };

// Camera box around the lit boxes (the whole diagram when nothing or everything
// is lit), padded and widened to the stage's shape.
function cameraOf(wt, ids) {
  const geo = layout(wt);
  const boxes = ids.map((id) => geo.box.get(id)).filter(Boolean);
  const all = !boxes.length || boxes.length === wt.nodes.length;
  const pad = all ? 0 : 48;
  let x0 = all ? 0 : Math.min(...boxes.map((b) => b.x)) - pad;
  let y0 = all ? 0 : Math.min(...boxes.map((b) => b.y)) - pad;
  let x1 = all ? geo.width : Math.max(...boxes.map((b) => b.x + b.w)) + pad;
  let y1 = all ? geo.height : Math.max(...boxes.map((b) => b.y + b.h)) + pad;
  let w = Math.max(x1 - x0, 620);
  let h = y1 - y0;
  if (w / h > STAGE.w / STAGE.h) h = (w * STAGE.h) / STAGE.w;
  else w = (h * STAGE.w) / STAGE.h;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const box = (k) => [cx - (w * k) / 2, cy - (h * k) / 2, w * k, h * k].map((v) => v.toFixed(1)).join(" ");
  // A slow push-in across the scene keeps the frame alive while the voice talks.
  return { view: box(1), push: box(0.95) };
}

// Per-node and per-edge visual state, so a scene can tween from the last one.
function stateOf(wt, scene) {
  const nodes = new Set(scene?.nodes || []);
  const edges = new Set(scene?.edges || []);
  const focus = nodes.size + edges.size > 0;
  return {
    ...cameraOf(wt, [...nodes]),
    node: Object.fromEntries(wt.nodes.map((n) => [n.id, { lit: nodes.has(n.id), opacity: focus && !nodes.has(n.id) ? 0.4 : 1 }])),
    edge: Object.fromEntries(wt.edges.map((e) => [e.id, { lit: edges.has(e.id), opacity: focus && !edges.has(e.id) ? 0.3 : 1 }])),
  };
}

// GSAP for the diagram: from the previous scene's state to this one's.
function diagramScript(prefix, from, to, length, { build = false } = {}) {
  return `const D = ${JSON.stringify({ prefix, from, to, length, build })};
const C = ${JSON.stringify(COLORS)};
const tl = gsap.timeline({ paused: true });
const q = (s) => document.querySelector(s);
const svg = q("#" + D.prefix + "-stage svg");
tl.fromTo(svg, { attr: { viewBox: D.from.push } }, { attr: { viewBox: D.to.view }, duration: 1.1, ease: "power2.inOut" }, 0);
tl.fromTo(svg, { attr: { viewBox: D.to.view } }, { attr: { viewBox: D.to.push }, duration: Math.max(0.5, D.length - 1.1), ease: "none" }, 1.1);
let i = 0;
for (const id in D.to.node) {
  const g = q("#" + D.prefix + "-n-" + CSS.escape(id));
  const a = D.from.node[id], b = D.to.node[id];
  const at = D.build ? 0.3 + i++ * 0.12 : 0.1;
  tl.fromTo(g, { opacity: D.build ? 0 : a.opacity }, { opacity: b.opacity, duration: 0.55, ease: "power2.out" }, at);
  if (D.build) tl.fromTo(g.querySelector(".node-body"), { y: 14 }, { y: 0, duration: 0.55, ease: "power2.out" }, at);
  tl.fromTo(g.querySelector(".node-glow"), { opacity: a.lit ? 0.35 : 0 }, { opacity: b.lit ? 0.35 : 0, duration: 0.5 }, at);
  tl.fromTo(g.querySelector(".node-box"), { fill: a.lit ? C.nodeLit : C.node, stroke: a.lit ? C.accent : C.lineStrong },
    { fill: b.lit ? C.nodeLit : C.node, stroke: b.lit ? C.accent : C.lineStrong, duration: 0.5 }, at);
}
const edgeStart = D.build ? 0.5 + i * 0.12 : 0.35;
let j = 0;
for (const id in D.to.edge) {
  const g = q("#" + D.prefix + "-e-" + CSS.escape(id));
  const a = D.from.edge[id], b = D.to.edge[id];
  const at = D.build ? edgeStart + j++ * 0.08 : edgeStart;
  const rest = [g.querySelector(".edge-base"), q("#" + D.prefix + "-l-" + CSS.escape(id))].filter(Boolean);
  tl.fromTo(rest, { opacity: D.build ? 0 : a.opacity }, { opacity: b.opacity, duration: 0.5 }, D.build ? at : 0.1);
  const lit = g.querySelector(".edge-lit"), flow = g.querySelector(".edge-flow");
  if (b.lit) {
    tl.fromTo(lit, { opacity: 1, strokeDashoffset: a.lit ? 0 : 1 }, { strokeDashoffset: 0, duration: 0.9, ease: "power2.inOut" }, at);
    tl.fromTo(flow, { opacity: 0 }, { opacity: 0.9, duration: 0.4 }, at + 0.7);
    tl.fromTo(flow, { strokeDashoffset: 0 }, { strokeDashoffset: -0.064 * Math.round(D.length / 1.6), duration: D.length, ease: "none" }, 0);
  } else {
    tl.fromTo(lit, { opacity: a.lit ? 1 : 0, strokeDashoffset: 0 }, { opacity: 0, duration: 0.4 }, 0.1);
    tl.set(flow, { opacity: 0 }, 0);
  }
}`;
}

export async function renderVideo(wt, repo, { track: trackId, out, voice, project, render = true }) {
  const track = trackId ? wt.tracks.find((t) => t.id === trackId) : wt.tracks[0];
  if (!track) throw new Error(`no track "${trackId}"; tracks: ${wt.tracks.map((t) => t.id).join(", ")}`);
  mkdirSync(join(project, "compositions"), { recursive: true });
  mkdirSync(join(project, "assets"), { recursive: true });
  const snips = snippets(wt, repo, { context: 2 });

  const intro = { id: "intro", text: track.summary ? `${wt.title}. ${track.summary}` : `${wt.title}: ${track.title}.` };
  const beats = [intro, ...track.scenes.map((s, i) => ({ id: `s${String(i + 1).padStart(2, "0")}`, text: s.narration, scene: s }))];
  console.log(`video: ${beats.length} scenes from track "${track.id}"${voice ? `, voice ${voice}` : ""}`);
  let t = 0;
  for (const [i, b] of beats.entries()) {
    const words = b.text.split(/\s+/).length;
    if (voice) {
      process.stdout.write(`  voice ${i + 1}/${beats.length}\r`);
      b.audio = `assets/${b.id}.wav`;
      b.speech = speak(b.text, join(project, b.audio), voice, project);
    } else b.speech = words / 2.6;
    b.voiceAt = i === 0 ? 0.8 : 0.5;
    b.length = +(Math.max(b.scene?.duration || 0, b.voiceAt + b.speech + (i === 0 ? 1.2 : 0.9))).toFixed(2);
    b.start = +t.toFixed(2);
    t += b.length;
  }
  const total = +t.toFixed(2);

  const top = (count) =>
    `<div class="top"><span><b>${esc(wt.title)}</b> · ${esc(track.title)}</span>${count ? `<span class="count">${count}</span>` : ""}</div>`;
  const caps = (b) =>
    captions(b.text, b.voiceAt, b.speech)
      .map((c, k) => `<div id="${b.id}-cap${k}" class="cap clip" data-start="${c.start}" data-duration="${c.duration}">${esc(c.text)}</div>`)
      .join("\n");
  const blank = stateOf(wt, null);

  // Intro: the diagram builds box by box while the title lands.
  writeFileSync(
    join(project, "compositions", "intro.html"),
    page(
      "intro",
      `${top("")}<div class="stage" id="intro-stage" data-layout-allow-overflow>${diagramSVG(wt, { prefix: "intro" })}</div>
<div class="panel"><div class="kicker" id="intro-kicker">Codebase walkthrough</div><h1 id="intro-title">${esc(wt.title)}</h1><p class="lead" id="intro-lead">${esc(track.title)}${wt.subtitle ? `: ${esc(wt.subtitle)}` : ""}</p></div>
${caps(intro)}`,
      `${diagramScript("intro", blank, blank, intro.length, { build: true })}
tl.fromTo("#intro-kicker", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5, ease: "power3.out" }, 0.15);
tl.fromTo("#intro-title", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.6, ease: "power3.out" }, 0.25);
tl.fromTo("#intro-lead", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.6, ease: "power3.out" }, 0.45);
tl.fromTo(".panel", { opacity: 1 }, { opacity: 0, duration: 0.3 }, ${intro.length - 0.35});`,
    ),
  );

  let prev = blank;
  for (const [i, b] of beats.slice(1).entries()) {
    const s = b.scene;
    const cur = stateOf(wt, s);
    const refs = (s.code || []).slice(0, 2);
    const maxLines = refs.length > 1 ? 7 : 14;
    const code = refs
      .map((ref, k) => `<div class="codewrap" id="${b.id}-code${k}" data-layout-allow-overflow>${codeHTML(ref, snips[snippetKey(ref)], { maxLines })}</div>`)
      .join("");
    writeFileSync(
      join(project, "compositions", `${b.id}.html`),
      page(
        b.id,
        `${top(`${i + 1} / ${track.scenes.length}`)}<div class="stage" id="${b.id}-stage" data-layout-allow-overflow>${diagramSVG(wt, { prefix: b.id })}</div>
<div class="panel" id="${b.id}-panel"><h2 id="${b.id}-title">${esc(s.title)}</h2>${code}</div>
${caps(b)}`,
        `${diagramScript(b.id, prev, cur, b.length)}
tl.fromTo("#${b.id}-title", { opacity: 0, y: 22 }, { opacity: 1, y: 0, duration: 0.55, ease: "power3.out" }, 0.15);
document.querySelectorAll("#${b.id}-panel .codewrap").forEach((el, k) => {
  tl.fromTo(el, { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.55, ease: "power3.out" }, 0.4 + k * 0.15);
  tl.fromTo(el.querySelectorAll(".ln.hl"), { backgroundColor: "rgba(45,212,191,0)" }, { backgroundColor: "rgba(45,212,191,0.14)", duration: 0.35, stagger: 0.04 }, 0.9 + k * 0.15);
});
tl.fromTo("#${b.id}-panel", { opacity: 1 }, { opacity: 0, duration: 0.3 }, ${(b.length - 0.35).toFixed(2)});`,
      ),
    );
    prev = cur;
  }

  const hosts = beats
    .map(
      (b, i) =>
        `<div id="${b.id}" data-composition-id="${b.id}" data-composition-src="compositions/${b.id}.html" data-start="${b.start}" data-duration="${b.length}" data-track-index="1" data-track-kind="graphics" data-width="${W}" data-height="${H}"></div>`,
    )
    .join("\n      ");
  const audio = beats
    .filter((b) => b.audio)
    .map((b) => `<audio id="${b.id}-voice" class="clip" src="${b.audio}" data-start="${(b.start + b.voiceAt).toFixed(2)}" data-duration="${b.speech.toFixed(2)}" data-track-index="2" data-volume="1"></audio>`)
    .join("\n      ");
  writeFileSync(
    join(project, "index.html"),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: ${COLORS.bg}; }
      #bg { position: absolute; inset: 0; background: ${COLORS.bg}; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${W}" data-height="${H}">
      <div id="bg"></div>
      ${hosts}
      ${audio}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`,
  );
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "walkthrough-video", private: true, type: "module" }, null, 2) + "\n");

  // Bring each voice clip to about -16 LUFS, as loud as its peaks allow.
  for (const b of beats.filter((b) => b.audio)) npx(["normalize-audio", "--target", `${b.id}-voice`, "--write", "--json"], project);
  console.log(`video: project written to ${project} (${total.toFixed(1)} s); checking…`);
  const findings = checkFindings(project);
  const counts = {};
  for (const f of findings) counts[`${f.severity} ${f.code}`] = (counts[`${f.severity} ${f.code}`] || 0) + 1;
  for (const [k, n] of Object.entries(counts)) console.log(`  ${n} × ${k}`);
  for (const f of findings.filter((f) => f.severity === "error").slice(0, 5)) console.log(`  ✗ ${f.sourceFile || ""} ${f.selector || ""}: ${f.message}`);
  if (!render) return console.log(`video: preview with \`npx hyperframes preview\` in ${project}`);
  console.log("video: rendering (a few minutes)…");
  execFileSync("npx", [...HF, "render", "-o", out, "--quiet"], { cwd: project, stdio: "inherit" });
  console.log(`wrote ${out}`);
}
