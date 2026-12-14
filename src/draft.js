// The free mode: a walkthrough from static facts alone, no AI and no network.
// Boxes are the parts of the code, arrows are real imports between them, and
// three tracks come from the code and its history:
//   - "The parts": each part, what it uses and what uses it.
//   - "Follow the code": from the main entry point, one import at a time.
//   - "Make a change": where change happens most, how to run it, what CI runs.
// Every code reference points at real lines with an anchor, so `verify` passes.
// The AI pass (ai.js) starts from this draft and writes a richer story.

import { readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { definitions, hotspots, importGraph } from "./graph.js";

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "part";
const pretty = (dir) =>
  basename(dir)
    .replace(/\.\w+$/, "")
    .replace(/[-_.]+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

// Where a part lives, in words: a folder, a single file, or the root.
const where = (c) => (c.dir === "." ? "the repo root" : extname(c.dir) ? c.dir : c.dir + "/");
const count = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

function read(repo, file) {
  try {
    return readFileSync(join(repo, file), "utf8").split(/\r?\n/);
  } catch {
    return null;
  }
}

function firstLines(repo, file, max = 24) {
  const lines = read(repo, file);
  if (!lines) return null;
  // Skip leading blank lines and a shebang.
  let a = 0;
  while (a < lines.length - 1 && (!lines[a].trim() || lines[a].startsWith("#!"))) a++;
  const b = Math.min(lines.length, a + max);
  const anchor = lines.slice(a, b).map((l) => l.trim()).find((l) => l.length > 3)?.slice(0, 60);
  return anchor ? { file, lines: [a + 1, b], anchor } : null;
}

// A reference to one line, anchored on its own text.
function lineRef(repo, file, n, span = 0) {
  const lines = read(repo, file);
  const anchor = lines?.[n - 1]?.trim().slice(0, 60);
  return anchor ? { file, lines: [n, Math.min(lines.length, n + span)], anchor } : null;
}

function words(text, max) {
  const w = String(text).split(/\s+/);
  return w.length > max ? w.slice(0, max).join(" ").replace(/[,;:]$/, "") + "…" : text;
}

function defsSentence(repo, file) {
  const defs = definitions(repo, file);
  if (!defs.length) return { text: "", first: null };
  const names = defs.slice(0, 4).map((d) => d.name);
  const more = defs.length > 4 ? `, plus ${defs.length - 4} more` : "";
  return { text: ` It defines ${list(names)}${more}.`, first: defs[0] };
}

export function draft(facts) {
  const repo = facts.repo;
  const comps = facts.components.length
    ? facts.components
    : [{ dir: ".", files: facts.files, languages: facts.languages.map(([l]) => l), entries: facts.entries, largest: [], manifests: [] }];
  const ids = comps.map((c) => slug(c.dir === "." ? facts.name : c.dir));
  const owner = (f) => {
    const i = comps.findIndex((c) => c.dir === "." || f === c.dir || f.startsWith(c.dir + "/"));
    return i >= 0 ? ids[i] : null;
  };

  // Arrows: imports between parts, counted.
  const graph = importGraph(repo, facts.paths);
  const between = new Map();
  for (const [a, targets] of graph) {
    for (const b of targets.keys()) {
      const [from, to] = [owner(a), owner(b)];
      if (from && to && from !== to) between.set(`${from}>${to}`, (between.get(`${from}>${to}`) || 0) + 1);
    }
  }
  const edges = [...between].map(([key, n]) => {
    const [from, to] = key.split(">");
    return { id: `${from}--${to}`, from, to, label: count(n, "import") };
  });
  const edgeId = (a, b) => edges.find((e) => e.from === a && e.to === b)?.id;

  // With arrows, the layout follows them (importers left); without, a grid.
  const cols = Math.ceil(Math.sqrt(comps.length));
  const nodes = comps.map((c, i) => ({
    id: ids[i],
    label: c.dir === "." ? pretty(facts.name) : pretty(c.dir),
    sub: c.languages.join(" · ") || count(c.files, "file"),
    kind: "service",
    ...(edges.length ? {} : { col: i % cols, row: Math.floor(i / cols) }),
    files: [...c.entries, ...c.largest].filter((f, j, a) => a.indexOf(f) === j).slice(0, 4),
    summary: extname(c.dir) ? `The file ${c.dir}.` : `${count(c.files, "file")} in ${where(c)}.`,
  }));
  const label = (id) => nodes.find((n) => n.id === id).label;

  // Track 1: the parts.
  const tour = [
    {
      id: "overview",
      title: facts.scope ? `What the ${basename(facts.scope.folder)} folder holds` : `What ${facts.name} is`,
      narration: facts.readme?.text
        ? words(facts.readme.text, 45)
        : `${facts.scope ? `This folder of ${facts.scope.repo}` : facts.name} has ${count(facts.files, "file")}, mostly ${
            facts.languages[0]?.[0] || "code"
          }, in ${count(nodes.length, "part")}.`,
      nodes: nodes.map((n) => n.id),
      edges: edges.map((e) => e.id),
      code: facts.readme?.lines
        ? [{ file: facts.readme.file, lines: facts.readme.lines, anchor: facts.readme.text.slice(0, 40), label: "From the README" }]
        : [],
    },
    ...comps.map((c, i) => {
      const id = ids[i];
      const start = [...c.entries, ...c.largest][0];
      const ref = start && firstLines(repo, start);
      const uses = edges.filter((e) => e.from === id).map((e) => label(e.to));
      const usedBy = edges.filter((e) => e.to === id).map((e) => label(e.from));
      return {
        id,
        title: nodes[i].label,
        narration:
          (extname(c.dir)
            ? `${nodes[i].label} lives in ${c.dir}, ${c.languages[0] || "code"}.`
            : `${nodes[i].label} lives in ${where(c)}: ${count(c.files, "file")}, mostly ${c.languages[0] || "code"}.`) +
          (uses.length ? ` It uses ${list(uses)}.` : "") +
          (usedBy.length ? ` ${list(usedBy)} ${usedBy.length > 1 ? "use" : "uses"} it.` : "") +
          (start ? ` Start reading at ${basename(start)}.` : ""),
        nodes: [id, ...edges.filter((e) => e.from === id || e.to === id).map((e) => (e.from === id ? e.to : e.from))],
        edges: edges.filter((e) => e.from === id || e.to === id).map((e) => e.id),
        code: ref ? [{ ...ref, label: c.entries.includes(start) ? "Entry point" : "Largest file" }] : [],
      };
    }),
  ];

  // Track 2: follow the code from the entry point that imports the most, one
  // import at a time, always into the next file that leads furthest.
  const reach = (f, seen = new Set()) => {
    if (seen.has(f)) return 0;
    seen.add(f);
    return 1 + [...(graph.get(f)?.keys() || [])].reduce((n, g) => n + reach(g, seen), 0);
  };
  const entries = facts.entries.filter((f) => graph.has(f));
  const candidates = entries.length ? entries : [...graph.keys()].sort((a, b) => graph.get(b).size - graph.get(a).size).slice(0, 30);
  const entry = candidates.map((f) => [f, reach(f)]).sort((a, b) => b[1] - a[1])[0]?.[0];
  const journey = [];
  if (entry) {
    const first = defsSentence(repo, entry);
    const imports = [...graph.get(entry).keys()].map((f) => basename(f));
    journey.push({
      id: "start",
      title: `1. Start at ${basename(entry)}`,
      narration: `Start at ${entry}, the entry point that reaches the most code. It pulls in ${list(imports.slice(0, 4))}${imports.length > 4 ? ` and ${count(imports.length - 4, "more file")}` : ""}.${first.text}`,
      nodes: [owner(entry)].filter(Boolean),
      edges: [],
      code: [firstLines(repo, entry, 18)].filter(Boolean).map((r) => ({ ...r, label: "Entry point" })),
    });
    // Each step takes the import, from any file seen so far, that leads to the
    // most code not yet seen; so the path never dead-ends while code remains.
    const seen = new Set([entry]);
    while (journey.length < 7) {
      const next = [...seen]
        .flatMap((from) => [...(graph.get(from)?.entries() || [])].map(([file, line]) => ({ from, file, line })))
        .filter((s) => !seen.has(s.file))
        .map((s) => ({ ...s, gain: reach(s.file, new Set(seen)) }))
        .sort((a, b) => b.gain - a.gain)[0];
      if (!next) break;
      const { from: at, file, line } = next;
      seen.add(file);
      const d = defsSentence(repo, file);
      const [a, b] = [owner(at), owner(file)];
      journey.push({
        id: `step-${journey.length + 1}`,
        title: `${journey.length + 1}. ${basename(file)}`,
        narration: `${basename(at)} imports ${basename(file)}${a !== b && b ? `, in ${label(b)}` : ""}.${d.text || " It holds code the previous step calls."}`,
        nodes: [...new Set([a, b].filter(Boolean))],
        edges: [edgeId(a, b)].filter(Boolean),
        code: [
          { ...lineRef(repo, at, line), label: `The import in ${basename(at)}` },
          d.first ? { ...lineRef(repo, file, d.first.line, 12), label: d.first.name } : { ...firstLines(repo, file, 12), label: basename(file) },
        ].filter((r) => r.file),
      });
    }
  }

  // Track 3: where change happens, how to run it, what CI runs.
  const changes = [];
  const hot = hotspots(repo, facts.paths).filter((h) => /\.\w+$/.test(h.file) && !/\.(md|json|lock|ya?ml|txt)$/.test(h.file));
  if (hot.length) {
    changes.push({
      id: "hotspots",
      title: "Where change happens",
      narration: `Recent history says where you will work: ${list(
        hot.slice(0, 3).map((h) => `${hot.filter((o) => basename(o.file) === basename(h.file)).length > 1 ? h.file : basename(h.file)} changed in ${count(h.changes, "commit")}`),
      )}.`,
      nodes: [...new Set(hot.slice(0, 3).map((h) => owner(h.file)).filter(Boolean))],
      edges: [],
      code: hot
        .slice(0, 2)
        .map((h) => firstLines(repo, h.file, 12))
        .filter(Boolean)
        .map((r) => ({ ...r, label: "Changes often" })),
    });
  }
  for (const block of facts.readme?.commands || []) {
    if (changes.length >= 3) break;
    const first = block.lines[0];
    const last = block.lines[block.lines.length - 1];
    changes.push({
      id: `run-${changes.length + 1}`,
      title: changes.some((s) => s.id.startsWith("run-")) ? "More commands from the README" : "Run it the way the README says",
      narration: `The README gives these commands. Run them from ${facts.scope ? "this folder" : "the repo root"}, top to bottom.`,
      nodes: [],
      edges: [],
      code: [{ file: block.file, lines: [first.n, last.n], anchor: first.text.slice(0, 40), label: "Shell" }],
    });
  }
  const byFile = new Map();
  for (const h of facts.run) byFile.set(h.file, [...(byFile.get(h.file) || []), h]);
  for (const [file, hints] of byFile) {
    if (changes.length >= 6) break;
    const a = hints[0].line;
    const b = Math.min(hints[hints.length - 1].line, a + 14);
    const part = owner(file);
    changes.push({
      id: `run-${slug(file)}`,
      title: `How ${part && part !== ids[0] ? label(part) : basename(file)} starts`,
      narration: `${file} says how this starts: ${list(hints.slice(0, 3).map((h) => h.kind))}.`,
      nodes: part ? [part] : [],
      edges: [],
      code: [{ file, lines: [a, b], anchor: hints[0].text.slice(0, 40), label: basename(file) }],
    });
  }
  if (facts.tests) {
    changes.push({
      id: "tests",
      title: "The tests",
      narration: `There ${facts.tests === 1 ? "is one test file" : `are ${facts.tests} test files`}. Run them before and after your change.`,
      nodes: [],
      edges: [],
      code: [],
    });
  }
  if (facts.workflows.length) {
    const wf = firstLines(repo, facts.workflows[0], 18);
    changes.push({
      id: "ci",
      title: "What CI runs",
      narration: `Continuous integration lives in .github/workflows: ${list(facts.workflows.map((w) => basename(w)).slice(0, 4))}.`,
      nodes: [],
      edges: [],
      code: wf ? [{ ...wf, label: "Workflow" }] : [],
    });
  }

  return {
    version: 1,
    title: pretty(facts.name),
    subtitle: facts.readme?.text
      ? words(facts.readme.text, 18)
      : facts.scope
        ? `The ${facts.scope.folder} folder of ${facts.scope.repo}`
        : count(facts.files, "file"),
    repo: { name: facts.name, commit: facts.commit },
    nodes,
    edges,
    tracks: [
      { id: "tour", title: "The parts", summary: "Each part, what it uses and what uses it.", scenes: tour },
      ...(journey.length > 1 ? [{ id: "journey", title: "Follow the code", summary: "From the entry point, one import at a time.", scenes: journey }] : []),
      ...(changes.length ? [{ id: "changes", title: "Make a change", summary: "Where change happens, and how to run it.", scenes: changes }] : []),
    ],
  };
}
