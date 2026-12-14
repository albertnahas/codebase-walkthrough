// Shared renderers for the scene model. Pure functions that return strings, so the
// same diagram and code markup feed both the interactive player (in the browser)
// and the video scenes (written to disk by Node). No imports on purpose: the player
// inlines this file as is.

export const NODE_W = 232;
export const NODE_H = 88;
const GAP_X = 120;
const GAP_Y = 72;
const PAD = 28;
const ARC = 64;

// Same row, more than one column apart: a straight arrow would cross boxes.
const skips = (a, b) => Math.abs(a.row - b.row) < 0.5 && Math.abs(a.col - b.col) > 1.5;

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Grid position for every node: taken from col/row when the author set them,
// otherwise layered left to right along the edges (longest path from a source).
export function layout(wt) {
  const nodes = wt.nodes;
  const placed = nodes.every((n) => typeof n.col === "number" && typeof n.row === "number");
  const grid = new Map();
  if (placed) {
    for (const n of nodes) grid.set(n.id, { col: n.col, row: n.row });
  } else {
    const rank = new Map(nodes.map((n) => [n.id, 0]));
    for (let i = 0; i < nodes.length; i++) {
      for (const e of wt.edges) {
        if (rank.has(e.from) && rank.has(e.to) && rank.get(e.to) < rank.get(e.from) + 1 && i < nodes.length - 1) {
          rank.set(e.to, rank.get(e.from) + 1);
        }
      }
    }
    // Connected boxes go in columns by rank, a column taller than `max` wraps
    // into the next one; boxes with no arrows line up in rows underneath.
    const linked = new Set(wt.edges.flatMap((e) => [e.from, e.to]));
    const max = Math.max(3, Math.ceil(Math.sqrt(nodes.length)));
    const byRank = new Map();
    for (const n of nodes.filter((n) => linked.has(n.id))) byRank.set(rank.get(n.id), [...(byRank.get(rank.get(n.id)) || []), n]);
    let col = 0;
    let height = 0;
    for (const r of [...byRank.keys()].sort((a, b) => a - b)) {
      const group = byRank.get(r);
      for (let i = 0; i < group.length; i += max) {
        group.slice(i, i + max).forEach((n, row) => grid.set(n.id, { col, row }));
        height = Math.max(height, Math.min(max, group.length - i));
        col++;
      }
    }
    const loose = nodes.filter((n) => !linked.has(n.id));
    const across = Math.max(col, Math.min(loose.length, max + 1));
    loose.forEach((n, i) => grid.set(n.id, { col: i % across, row: height + Math.floor(i / across) }));
  }
  // Arrows that skip over boxes in their row arc above it, so leave room on top.
  const arcs = wt.edges.some((e) => grid.has(e.from) && grid.has(e.to) && skips(grid.get(e.from), grid.get(e.to)));
  const top = PAD + (arcs ? ARC : 0);
  const box = new Map();
  let maxX = 0;
  let maxY = 0;
  for (const [id, { col, row }] of grid) {
    const x = PAD + col * (NODE_W + GAP_X);
    const y = top + row * (NODE_H + GAP_Y);
    box.set(id, { x, y, w: NODE_W, h: NODE_H });
    maxX = Math.max(maxX, x + NODE_W);
    maxY = Math.max(maxY, y + NODE_H);
  }
  return { box, width: maxX + PAD, height: maxY + PAD };
}

function edgeGeometry(a, b) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const dx = bc.x - ac.x;
  const dy = bc.y - ac.y;
  let p1, p2, c1, c2;
  if (Math.abs(dy) < a.h / 2 && Math.abs(dx) > a.w + GAP_X * 1.5) {
    const lift = Math.min(a.y, b.y) - ARC * 1.25;
    p1 = { x: ac.x, y: a.y };
    p2 = { x: bc.x, y: b.y };
    c1 = { x: p1.x, y: lift };
    c2 = { x: p2.x, y: lift };
  } else if (Math.abs(dx) >= Math.abs(dy) * 0.9) {
    const s = Math.sign(dx) || 1;
    p1 = { x: ac.x + (s * a.w) / 2, y: ac.y };
    p2 = { x: bc.x - (s * b.w) / 2, y: bc.y };
    const k = Math.max(36, Math.abs(p2.x - p1.x) * 0.45);
    c1 = { x: p1.x + s * k, y: p1.y };
    c2 = { x: p2.x - s * k, y: p2.y };
  } else {
    const s = Math.sign(dy) || 1;
    p1 = { x: ac.x, y: ac.y + (s * a.h) / 2 };
    p2 = { x: bc.x, y: bc.y - (s * b.h) / 2 };
    const k = Math.max(28, Math.abs(p2.y - p1.y) * 0.45);
    c1 = { x: p1.x, y: p1.y + s * k };
    c2 = { x: p2.x, y: p2.y - s * k };
  }
  const f = (v) => Math.round(v * 10) / 10;
  const d = `M${f(p1.x)},${f(p1.y)} C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(p2.x)},${f(p2.y)}`;
  // Bezier midpoint, where the label sits.
  const mid = {
    x: 0.125 * p1.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p2.x,
    y: 0.125 * p1.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p2.y,
  };
  // Room for a label: the straight gap between the two ends.
  return { d, mid, room: Math.hypot(p2.x - p1.x, p2.y - p1.y) };
}

function wrap(text, max) {
  const words = String(text).split(/\s+/);
  const lines = [""];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if (cur && (cur + " " + w).length > max) lines.push(w);
    else lines[lines.length - 1] = cur ? cur + " " + w : w;
  }
  return lines.slice(0, 2);
}

// The architecture diagram as one SVG. `prefix` keeps ids unique when several
// copies share a page (one per video scene).
export function diagramSVG(wt, { prefix = "d" } = {}) {
  const { box, width, height } = layout(wt);
  const drawn = wt.edges
    .filter((e) => box.has(e.from) && box.has(e.to))
    .map((e) => ({ e, ...edgeGeometry(box.get(e.from), box.get(e.to)) }));
  const edges = drawn
    .map(
      ({ e, d }) =>
        `<g class="edge" data-edge="${esc(e.id)}" id="${prefix}-e-${esc(e.id)}"><path class="edge-base" d="${d}" marker-end="url(#${prefix}-arrow)"/><path class="edge-lit" d="${d}" pathLength="1" marker-end="url(#${prefix}-arrow-lit)"/><path class="edge-flow" d="${d}" pathLength="1"/></g>`,
    )
    .join("");
  // Labels sit above every line. One longer than its gap is shortened, so it never covers a box.
  // Two labels that would touch are pulled apart along the vertical.
  const placed = [];
  const clear = (x, y, w) => !placed.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 + 4 && Math.abs(p.y - y) < 26);
  const labels = drawn
    .filter(({ e }) => e.label)
    .map(({ e, mid, room }) => {
      const fit = Math.max(6, Math.floor((room - 24) / 7.2));
      const text = e.label.length > fit ? e.label.slice(0, fit - 1).trimEnd() + "…" : e.label;
      const w = text.length * 7.2 + 16;
      const x = Math.round(mid.x);
      const y = Math.round([0, 26, -26, 52, -52].map((d) => mid.y + d).find((y) => clear(x, y, w)) ?? mid.y);
      placed.push({ x, y, w });
      return `<g class="edge-label" data-edge="${esc(e.id)}" id="${prefix}-l-${esc(e.id)}" transform="translate(${x},${y})"><title>${esc(e.label)}</title><rect x="${-(text.length * 3.6 + 8)}" y="-11" width="${text.length * 7.2 + 16}" height="22" rx="11"/><text text-anchor="middle" dy="4">${esc(text)}</text></g>`;
    })
    .join("");
  const nodes = wt.nodes
    .map((n) => {
      const b = box.get(n.id);
      const kind = n.kind || "service";
      const lines = wrap(n.label, 18);
      const ty = n.sub ? (lines.length > 1 ? 28 : 36) : lines.length > 1 ? 38 : 50;
      const label = lines
        .map((l, i) => `<text class="node-label" x="${b.w / 2}" y="${ty + i * 22}" text-anchor="middle">${esc(l)}</text>`)
        .join("");
      const subText = n.sub && n.sub.length > 28 ? n.sub.slice(0, 27).trimEnd() + "…" : n.sub;
      const sub = n.sub
        ? `<text class="node-sub" x="${b.w / 2}" y="${ty + lines.length * 22 + 6}" text-anchor="middle"><title>${esc(n.sub)}</title>${esc(subText)}</text>`
        : "";
      const cap = kind === "store" ? `<path class="node-cap" d="M14,14 Q${b.w / 2},30 ${b.w - 14},14"/>` : "";
      return `<g class="node kind-${esc(kind)}" data-node="${esc(n.id)}" id="${prefix}-n-${esc(n.id)}" transform="translate(${b.x},${b.y})" tabindex="0" role="button" aria-label="${esc(n.label)}"><g class="node-body"><rect class="node-glow" x="-6" y="-6" width="${b.w + 12}" height="${b.h + 12}" rx="20"/><rect class="node-box" width="${b.w}" height="${b.h}" rx="14"/>${cap}${label}${sub}</g></g>`;
    })
    .join("");
  const marker = (id, cls) =>
    `<marker id="${prefix}-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="${cls}" d="M0,0 L10,5 L0,10 z"/></marker>`;
  return `<svg class="diagram" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg"><defs>${marker("arrow", "arrow")}${marker("arrow-lit", "arrow-lit")}</defs><g class="edges">${edges}</g><g class="nodes">${nodes}</g><g class="labels">${labels}</g></svg>`;
}

const KEYWORDS = new Set(
  (
    "def class return if elif else for while in not and or is None True False import from as with try except finally raise " +
    "async await yield lambda pass break continue global const let var function new this null undefined true false export default " +
    "extends switch case throw typeof instanceof select insert update delete create table where join on values into alter add " +
    "primary key references index not null default unique set then fi do done esac echo local server location listen proxy_pass"
  ).split(" "),
);

function highlight(line) {
  let out = "";
  const re = /(#.*$|\/\/.*$|--\s.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][\w]*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(line))) {
    out += esc(line.slice(last, m.index));
    if (m[1]) out += `<span class="t-c">${esc(m[1])}</span>`;
    else if (m[2]) out += `<span class="t-s">${esc(m[2])}</span>`;
    else if (m[3]) out += `<span class="t-n">${esc(m[3])}</span>`;
    else if (KEYWORDS.has(m[4].toLowerCase()) && m[4] === m[4].toLowerCase()) out += `<span class="t-k">${esc(m[4])}</span>`;
    else if (line[re.lastIndex] === "(") out += `<span class="t-f">${esc(m[4])}</span>`;
    else out += esc(m[4]);
    last = re.lastIndex;
  }
  return out + esc(line.slice(last));
}

// A code excerpt: `snip` is { start, lines[] } read from the repo, `ref` is the
// scene's { file, lines: [a, b], label }. Lines inside [a, b] are marked.
export function codeHTML(ref, snip, { maxLines = Infinity } = {}) {
  const [a, b] = ref.lines;
  let lines = snip.lines.map((text, i) => ({ n: snip.start + i, text }));
  if (lines.length > maxLines) {
    const from = Math.max(0, Math.min(a - snip.start - 1, lines.length - maxLines));
    lines = lines.slice(from, from + maxLines);
  }
  const indent = Math.min(...lines.filter((l) => l.text.trim()).map((l) => l.text.match(/^\s*/)[0].length));
  const body = lines
    .map(({ n, text }) => {
      const hl = n >= a && n <= b ? " hl" : "";
      return `<div class="ln${hl}"><span class="no">${n}</span><span class="tx">${highlight(text.slice(indent).replace(/\t/g, "  ")) || " "}</span></div>`;
    })
    .join("");
  const range = a === b ? `${a}` : `${a}-${b}`;
  return `<figure class="code"><figcaption><span class="path">${esc(ref.file)}</span><span class="range">${range}</span></figcaption>${
    ref.label ? `<div class="code-label">${esc(ref.label)}</div>` : ""
  }<pre>${body}</pre></figure>`;
}

// Every scene across all tracks, flattened, with its track attached.
export function allScenes(wt) {
  return wt.tracks.flatMap((t) => t.scenes.map((s, i) => ({ ...s, track: t.id, index: i })));
}
