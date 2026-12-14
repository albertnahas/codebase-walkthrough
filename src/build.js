// Builds the interactive page: one self-contained HTML file with the scene file,
// the code excerpts, styles and script inlined. Opens from disk, no server.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { snippets } from "./check.js";

const asset = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");
const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

// `videos` maps a track id to a film already made next to the page; `scene` is
// the scene file's path from the page, for the command the Video panel shows.
export function buildPage(wt, repo, { videos = {}, scene = "walkthrough.json" } = {}) {
  const data = JSON.stringify({ wt, snippets: snippets(wt, repo), videos, scene }).replace(/</g, "\\u003c");
  const script = asset("./render.js").replace(/^export /gm, "") + "\n" + asset("../player/player.js");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:,">
<title>Walkthrough</title>
<style>
${asset("../player/diagram.css")}
${asset("../player/player.css")}
</style>
</head>
<body>
<header>
  <div class="brand"><h1 id="title"></h1><p id="subtitle"></p></div>
  <nav class="tracks" id="tracks" role="tablist" aria-label="Ways through the code"></nav>
  <button class="icon-btn" id="video-btn" aria-label="Video of this track" title="Video of this track" aria-expanded="false">${icon("M4 6h11v12H4zM15 10l5-3v10l-5-3")}</button>
  <button class="icon-btn" id="theme" aria-label="Switch light or dark (T)" title="Light or dark (T)">${icon("M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z")}</button>
</header>
<aside class="video-panel" id="video-panel" aria-live="polite"></aside>
<main>
  <section class="stage" aria-label="Architecture">
    <div class="stage-head"><b id="stage-track"></b><span id="stage-hint"></span></div>
    <div class="diagram-wrap" id="diagram"></div>
    <aside class="card" id="card" aria-live="polite"></aside>
  </section>
  <section class="panel" id="panel" aria-live="polite"></section>
</main>
<footer>
  <button class="nav-btn" id="prev" aria-label="Previous (left arrow)">${icon("M15 18l-6-6 6-6")}<span class="label">Back</span></button>
  <button class="nav-btn" id="play" aria-label="Play"></button>
  <div class="progress" id="progress"></div>
  <span class="keys"><kbd>←</kbd> <kbd>→</kbd> step · <kbd>space</kbd> play · <kbd>1</kbd>-<kbd>${wt.tracks.length}</kbd> track</span>
  <button class="nav-btn primary" id="next" aria-label="Next (right arrow)"><span class="label">Next</span>${icon("M9 18l6-6-6-6")}</button>
</footer>
<script type="application/json" id="walkthrough-data">${data}</script>
<script type="module">
${script}
</script>
</body>
</html>
`;
}
