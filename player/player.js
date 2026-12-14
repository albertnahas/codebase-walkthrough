// Interactive player. Runs after render.js in the same inline module, so
// diagramSVG, codeHTML and esc are in scope. Reads the scene file and code
// excerpts embedded in the page: it works from file:// with no server.

const { wt, snippets, videos, scene: sceneFile } = JSON.parse(document.getElementById("walkthrough-data").textContent);
const $ = (sel) => document.querySelector(sel);
const root = document.documentElement;

const state = { track: 0, scene: 0, playing: false, timer: null, started: 0 };

// Theme: the reader's choice, else the system's. Storage can be off (sandboxed
// frames, data: URLs); the page then just forgets the choice.
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
const savedTheme = store.get("walkthrough-theme");
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => (root.dataset.theme = savedTheme || (systemDark.matches ? "dark" : "light"));
applyTheme();
systemDark.addEventListener("change", () => !store.get("walkthrough-theme") && applyTheme());
function toggleTheme() {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  store.set("walkthrough-theme", root.dataset.theme);
}

$("#title").textContent = wt.title;
$("#subtitle").textContent = wt.subtitle || "";
document.title = `${wt.title} · walkthrough`;
$("#diagram").innerHTML = diagramSVG(wt, { prefix: "p" });
// Wide diagrams sit on top at full width, with the story below; others sit beside it.
const geo = layout(wt);
const { width: dw, height: dh } = geo;
document.body.dataset.layout = dw / dh > 1.7 ? "wide" : "tall";

// Camera: on narrow screens the view zooms to the lit boxes, so a wide diagram
// stays readable on a phone. Elsewhere it shows the whole diagram.
const narrow = matchMedia("(max-width: 900px)");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let view = [0, 0, dw, dh];
let viewAnim = 0;
function camera(ids) {
  let target = [0, 0, dw, dh];
  const boxes = ids.map((id) => geo.box.get(id)).filter(Boolean);
  if (narrow.matches && boxes.length && boxes.length < wt.nodes.length) {
    const pad = 36;
    let x0 = Math.min(...boxes.map((b) => b.x)) - pad;
    let y0 = Math.min(...boxes.map((b) => b.y)) - pad;
    let x1 = Math.max(...boxes.map((b) => b.x + b.w)) + pad;
    let y1 = Math.max(...boxes.map((b) => b.y + b.h)) + pad;
    const minW = 560;
    if (x1 - x0 < minW) [x0, x1] = [(x0 + x1 - minW) / 2, (x0 + x1 + minW) / 2];
    target = [x0, y0, x1 - x0, y1 - y0];
  }
  const from = view;
  const start = performance.now();
  const ms = reduced.matches ? 0 : 600;
  cancelAnimationFrame(viewAnim);
  const step = (now) => {
    const f = ms ? Math.min(1, (now - start) / ms) : 1;
    const e = 1 - Math.pow(1 - f, 3);
    view = from.map((v, i) => v + (target[i] - v) * e);
    svg.setAttribute("viewBox", view.map((v) => v.toFixed(1)).join(" "));
    if (f < 1) viewAnim = requestAnimationFrame(step);
  };
  viewAnim = requestAnimationFrame(step);
}
const svg = $("#diagram svg");

$("#tracks").innerHTML = wt.tracks
  .map((t, i) => `<button role="tab" data-track="${i}" title="${esc(t.summary || "")}">${esc(t.title)}</button>`)
  .join("");

const track = () => wt.tracks[state.track];
const scene = () => track().scenes[state.scene];
const sceneSeconds = (s) => s.duration || Math.max(6, Math.round(s.narration.split(/\s+/).length / 2.5 + 2));

function renderProgress() {
  $("#progress").innerHTML = track()
    .scenes.map((s, i) => `<button data-scene="${i}" title="${esc(s.title)}" aria-label="Step ${i + 1}: ${esc(s.title)}" class="${i < state.scene ? "done" : ""}"><i></i></button>`)
    .join("");
}

function show() {
  const t = track();
  const s = scene();
  for (const b of document.querySelectorAll("#tracks button")) b.setAttribute("aria-selected", String(+b.dataset.track === state.track));
  const lit = new Set(s.nodes || []);
  const litEdges = new Set(s.edges || []);
  svg.classList.toggle("focus", lit.size + litEdges.size > 0);
  for (const g of svg.querySelectorAll(".node")) g.classList.toggle("lit", lit.has(g.dataset.node));
  for (const g of svg.querySelectorAll(".edge, .edge-label")) g.classList.toggle("lit", litEdges.has(g.dataset.edge));
  camera([...lit]);
  $("#stage-track").textContent = t.title;
  $("#stage-hint").textContent = "Click a box to explore it";
  const codes = (s.code || [])
    .map((ref, i) => {
      const snip = snippets[`${ref.file}:${ref.lines[0]}-${ref.lines[1]}`];
      return snip ? `<div class="fade-in d${Math.min(i + 2, 3)}">${codeHTML(ref, snip)}</div>` : "";
    })
    .join("");
  $("#panel").innerHTML = `<div class="story"><div class="step"><span class="pill">${state.scene + 1} / ${t.scenes.length}</span><span>${esc(t.summary || t.title)}</span></div><h2 class="fade-in">${esc(s.title)}</h2><p class="narration fade-in d1">${esc(s.narration)}</p></div><div class="codes">${codes}</div>`;
  $("#panel").scrollTop = 0;
  for (const pre of document.querySelectorAll("#panel pre")) {
    const hl = pre.querySelector(".hl");
    if (hl) pre.scrollTop = Math.max(0, hl.offsetTop - pre.clientHeight / 4);
  }
  renderProgress();
  $("#prev").disabled = state.scene === 0 && state.track === 0;
  $("#next .label").textContent = state.scene === t.scenes.length - 1 ? (state.track < wt.tracks.length - 1 ? "Next track" : "Done") : "Next";
  $("#next").disabled = state.scene === t.scenes.length - 1 && state.track === wt.tracks.length - 1;
  try { history.replaceState(null, "", `#${t.id}/${s.id}`); } catch {}
  if (state.playing) schedule();
}

function go(track, sceneIndex) {
  state.track = track;
  state.scene = sceneIndex;
  closeCard();
  show();
  if (document.getElementById("video-panel").classList.contains("open")) renderVideoPanel();
}
function next() {
  if (state.scene < track().scenes.length - 1) go(state.track, state.scene + 1);
  else if (state.track < wt.tracks.length - 1) go(state.track + 1, 0);
  else setPlaying(false);
}
function prev() {
  if (state.scene > 0) go(state.track, state.scene - 1);
  else if (state.track > 0) go(state.track - 1, wt.tracks[state.track - 1].scenes.length - 1);
}

// Autoplay: each scene stays for its duration, the progress bar fills meanwhile.
function schedule() {
  cancelAnimationFrame(state.timer);
  state.started = performance.now();
  const total = sceneSeconds(scene()) * 1000;
  const tick = (now) => {
    const bar = document.querySelector(`#progress button[data-scene="${state.scene}"] i`);
    const f = Math.min(1, (now - state.started) / total);
    if (bar) bar.style.width = `${f * 100}%`;
    if (f >= 1) next();
    else state.timer = requestAnimationFrame(tick);
  };
  state.timer = requestAnimationFrame(tick);
}
function setPlaying(on) {
  state.playing = on;
  $("#play").innerHTML = on
    ? `<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>`
    : `<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>`;
  $("#play").setAttribute("aria-label", on ? "Pause" : "Play");
  if (on) schedule();
  else {
    cancelAnimationFrame(state.timer);
    renderProgress();
  }
}

// Clicking a box opens what it is, its files and every scene that talks about it.
function openCard(id) {
  const n = wt.nodes.find((x) => x.id === id);
  if (!n) return;
  const about = wt.tracks.flatMap((t, ti) =>
    t.scenes.map((s, si) => ({ s, ti, si, t })).filter(({ s }) => (s.nodes || []).includes(id)),
  );
  $("#card").innerHTML = `<button class="close" aria-label="Close">×</button><h3>${esc(n.label)}</h3>${n.sub ? `<div class="sub">${esc(n.sub)}</div>` : ""}${
    n.summary ? `<p>${esc(n.summary)}</p>` : ""
  }${n.files?.length ? `<h4>Key files</h4><ul class="files">${n.files.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}${
    about.length
      ? `<h4>Scenes about it</h4><ul class="scenes">${about
          .slice(0, 8)
          .map(({ s, ti, si, t }) => `<li><button data-go="${ti}:${si}">${esc(s.title)} <span>· ${esc(t.title)}</span></button></li>`)
          .join("")}</ul>`
      : ""
  }`;
  $("#card").classList.add("open");
  for (const g of svg.querySelectorAll(".node")) g.classList.toggle("lit", g.dataset.node === id);
  svg.classList.add("focus");
  camera([id, ...wt.edges.flatMap((e) => (e.from === id ? [e.to] : e.to === id ? [e.from] : []))]);
  for (const g of svg.querySelectorAll(".edge, .edge-label"))
    g.classList.toggle("lit", wt.edges.some((e) => e.id === g.dataset.edge && (e.from === id || e.to === id)));
}
function closeCard() {
  if (!$("#card").classList.contains("open")) return false;
  $("#card").classList.remove("open");
  return true;
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-track]");
  if (t) return go(+t.dataset.track, 0);
  const s = e.target.closest("[data-scene]");
  if (s) return go(state.track, +s.dataset.scene);
  const g = e.target.closest("[data-go]");
  if (g) {
    const [ti, si] = g.dataset.go.split(":").map(Number);
    return go(ti, si);
  }
  const n = e.target.closest(".node");
  if (n) return openCard(n.dataset.node);
  if (e.target.closest(".close") || (e.target.closest("#diagram") && closeCard())) {
    closeCard();
    show();
  }
});
$("#prev").onclick = prev;
$("#next").onclick = next;
$("#play").onclick = () => setPlaying(!state.playing);
$("#theme").onclick = toggleTheme;
narrow.addEventListener("change", () => camera(scene().nodes || []));

document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === "ArrowRight" || k === "j") next();
  else if (k === "ArrowLeft" || k === "k") prev();
  else if (k === " ") setPlaying(!state.playing);
  else if (k === "Home") go(state.track, 0);
  else if (k === "End") go(state.track, track().scenes.length - 1);
  else if (k === "t") toggleTheme();
  else if (k === "Escape") (closeCard() && show(), toggleVideoPanel(false));
  else if (/^[1-9]$/.test(k) && wt.tracks[+k - 1]) go(+k - 1, 0);
  else if (k === "Enter" && document.activeElement?.classList.contains("node")) openCard(document.activeElement.dataset.node);
  else return;
  e.preventDefault();
});

// Deep links: #track/scene.
const [hashTrack, hashScene] = decodeURIComponent(location.hash.slice(1)).split("/");
const ti = Math.max(0, wt.tracks.findIndex((t) => t.id === hashTrack));
const si = Math.max(0, wt.tracks[ti].scenes.findIndex((s) => s.id === hashScene));
setPlaying(false);
go(ti, si);

// Video of the current track. Served by `walkthrough <folder>`, the page can make
// the film and play it here; opened as a plain file, it plays a film made
// earlier or shows the one command that makes it.
const panel = $("#video-panel");
let served = null; // per-track status from the local server, or null for a plain file
let poll = 0;

async function refreshVideos() {
  try {
    const r = await fetch("api/videos", { cache: "no-store" });
    served = r.ok ? await r.json() : null;
  } catch {
    served = null;
  }
}

function renderVideoPanel() {
  const t = track();
  const s = served?.[t.id] || (videos[t.id] ? { state: "done", url: videos[t.id] } : { state: "none" });
  const cmd = `npx github:albertnahas/codebase-walkthrough video ${sceneFile} --track ${t.id} -o ${t.id}.mp4`;
  let body;
  if (s.state === "done")
    body = `<video controls playsinline preload="metadata" src="${esc(s.url)}"></video><div class="row"><a href="${esc(s.url)}" download>Download ${esc(s.url)}</a>${
      served ? `<button class="link" data-make>Make it again</button>` : ""
    }</div>`;
  else if (s.state === "running")
    body = `<div class="progress-line"><span class="spinner"></span><span>${esc(s.message || "working")}</span></div><p class="muted">A narrated film takes a few minutes. The first one also downloads the voice once (about 500 MB). You can keep reading meanwhile.</p>`;
  else if (served)
    body = `${s.state === "error" ? `<p class="error">${esc(s.message)}</p>` : ""}<p class="muted">A narrated film of this track, made on your machine. It takes a few minutes; the first one also downloads the voice once.</p><button class="nav-btn primary" data-make>Make the video</button>`;
  else
    body = `<p class="muted">Make a narrated film of this track on your machine. Run this next to ${esc(sceneFile)}:</p><pre class="cmd"><code>${esc(cmd)}</code></pre><button class="nav-btn" data-copy>Copy</button><p class="muted small">Or open the page with <code>walkthrough &lt;folder&gt;</code> and use this button to make it here.</p>`;
  panel.innerHTML = `<div class="video-head"><b>Video</b><span>${esc(t.title)}</span><button class="close" aria-label="Close">×</button></div>${body}`;
  clearTimeout(poll);
  if (s.state === "running") poll = setTimeout(async () => (await refreshVideos(), panel.classList.contains("open") && renderVideoPanel()), 1500);
}

async function toggleVideoPanel(open = !panel.classList.contains("open")) {
  panel.classList.toggle("open", open);
  $("#video-btn").setAttribute("aria-expanded", String(open));
  if (open) {
    await refreshVideos();
    renderVideoPanel();
  } else clearTimeout(poll);
}

$("#video-btn").onclick = () => toggleVideoPanel();
panel.addEventListener("click", async (e) => {
  if (e.target.closest(".close")) return toggleVideoPanel(false);
  if (e.target.closest("[data-copy]")) {
    await navigator.clipboard.writeText(panel.querySelector(".cmd code").textContent);
    e.target.closest("[data-copy]").textContent = "Copied";
  }
  if (e.target.closest("[data-make]")) {
    served = await (await fetch(`api/videos?track=${encodeURIComponent(track().id)}`, { method: "POST" })).json();
    renderVideoPanel();
  }
});
