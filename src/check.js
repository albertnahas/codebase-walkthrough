// Checks a walkthrough against the repo it describes, and reads the code excerpts
// the player and the video show. A code reference is { file, lines: [a, b], anchor }:
// the anchor is a short string that must appear inside lines a..b, so a reference
// that drifts when the code changes is caught instead of silently pointing at the
// wrong lines.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { allScenes } from "./render.js";

export function fileReader(repo) {
  const cache = new Map();
  return (file) => {
    if (!cache.has(file)) {
      const p = join(repo, file);
      cache.set(file, existsSync(p) ? readFileSync(p, "utf8").split(/\r?\n/) : null);
    }
    return cache.get(file);
  };
}

// Returns a list of problems (strings). With `fix`, a reference whose anchor moved
// is shifted to the anchor's new line, keeping its length, and counted as fixed.
export function verify(wt, repo, { fix = false } = {}) {
  const read = fileReader(repo);
  const problems = [];
  let fixed = 0;
  const nodeIds = new Set(wt.nodes.map((n) => n.id));
  const edgeIds = new Set(wt.edges.map((e) => e.id));
  const seen = new Set();
  for (const id of [...nodeIds, ...edgeIds]) {
    if (seen.has(id)) problems.push(`duplicate id "${id}"`);
    seen.add(id);
  }
  for (const e of wt.edges) {
    for (const end of [e.from, e.to]) if (!nodeIds.has(end)) problems.push(`edge ${e.id}: unknown node "${end}"`);
  }
  for (const n of wt.nodes) {
    for (const f of n.files || []) if (!read(f)) problems.push(`node ${n.id}: missing file ${f}`);
  }
  for (const s of allScenes(wt)) {
    const where = `${s.track}/${s.id}`;
    for (const id of s.nodes || []) if (!nodeIds.has(id)) problems.push(`${where}: unknown node "${id}"`);
    for (const id of s.edges || []) if (!edgeIds.has(id)) problems.push(`${where}: unknown edge "${id}"`);
    for (const ref of s.code || []) {
      const r = checkRef(read, ref, { fix });
      if (r === "fixed") fixed++;
      else if (r) problems.push(`${where}: ${r}`);
    }
  }
  return { problems, fixed };
}

// One code reference. Returns null when it holds, "fixed" when `fix` moved it to
// its anchor, or the problem as text.
export function checkRef(read, ref, { fix = false } = {}) {
  const lines = read(ref.file);
  const [a, b] = ref.lines || [];
  if (!lines) return `missing file ${ref.file}`;
  if (!(a >= 1 && b >= a && b <= lines.length)) return `${ref.file} has ${lines.length} lines, reference says ${a}-${b}`;
  if (!ref.anchor || lines.slice(a - 1, b).some((l) => l.includes(ref.anchor))) return null;
  const at = lines.findIndex((l) => l.includes(ref.anchor));
  if (fix && at >= 0) {
    const newA = at + 1;
    ref.lines = [newA, Math.min(lines.length, newA + b - a)];
    return "fixed";
  }
  return `"${ref.anchor}" not in ${ref.file}:${a}-${b}` + (at >= 0 ? ` (found at line ${at + 1})` : " (not in file)");
}

// Excerpts for every reference: the marked range plus a little context, keyed by
// "file:a-b" so the page needs no access to the repo.
export function snippets(wt, repo, { context = 3 } = {}) {
  const read = fileReader(repo);
  const out = {};
  for (const s of allScenes(wt)) {
    for (const ref of s.code || []) {
      const lines = read(ref.file);
      if (!lines) continue;
      const [a, b] = ref.lines;
      const start = Math.max(1, a - context);
      const end = Math.min(lines.length, b + context);
      out[snippetKey(ref)] = { start, lines: lines.slice(start - 1, end) };
    }
  }
  return out;
}

export const snippetKey = (ref) => `${ref.file}:${ref.lines[0]}-${ref.lines[1]}`;
