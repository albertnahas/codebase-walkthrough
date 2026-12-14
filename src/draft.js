// Turns scan facts into a first walkthrough with no AI: one box per component, a
// tour of the parts and a "run it" track. Every code reference points at real
// lines with an anchor, so `verify` passes on the draft. The AI pass (ai.js)
// replaces it with a richer story when it is available.

import { readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";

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

function firstLines(repo, file, max = 24) {
  let lines;
  try {
    lines = readFileSync(join(repo, file), "utf8").split(/\r?\n/);
  } catch {
    return null;
  }
  // Skip leading blank lines and a shebang.
  let a = 0;
  while (a < lines.length - 1 && (!lines[a].trim() || lines[a].startsWith("#!"))) a++;
  const b = Math.min(lines.length, a + max);
  const anchor = lines.slice(a, b).map((l) => l.trim()).find((l) => l.length > 3)?.slice(0, 60);
  return anchor ? { file, lines: [a + 1, b], anchor } : null;
}

function words(text, max) {
  const w = String(text).split(/\s+/);
  return w.length > max ? w.slice(0, max).join(" ").replace(/[,;:]$/, "") + "…" : text;
}

export function draft(facts) {
  const comps = facts.components.length
    ? facts.components
    : [{ dir: ".", files: facts.files, languages: facts.languages.map(([l]) => l), entries: facts.entries, largest: [], manifests: [] }];
  const cols = Math.ceil(Math.sqrt(comps.length));
  const nodes = comps.map((c, i) => ({
    id: slug(c.dir === "." ? facts.name : c.dir),
    label: c.dir === "." ? pretty(facts.name) : pretty(c.dir),
    sub: c.languages.join(" · ") || `${c.files} files`,
    kind: "service",
    col: i % cols,
    row: Math.floor(i / cols),
    files: [...c.entries, ...c.largest].filter((f, j, a) => a.indexOf(f) === j).slice(0, 4),
    summary: extname(c.dir) ? `The file ${c.dir}.` : `${count(c.files, "file")} in ${where(c)}.`,
  }));

  const overviewCode = facts.readme?.lines
    ? [{ file: facts.readme.file, lines: facts.readme.lines, anchor: facts.readme.text.slice(0, 40), label: "From the README" }]
    : [];
  const tour = [
    {
      id: "overview",
      title: `What ${facts.name} is`,
      narration: facts.readme?.text ? words(facts.readme.text, 45) : `${facts.name} has ${facts.files} files, mostly ${facts.languages[0]?.[0] || "code"}.`,
      nodes: nodes.map((n) => n.id),
      edges: [],
      code: overviewCode,
    },
    ...comps.map((c, i) => {
      const start = [...c.entries, ...c.largest][0];
      const ref = start && firstLines(facts.repo, start);
      return {
        id: nodes[i].id,
        title: nodes[i].label,
        narration:
          (extname(c.dir)
            ? `${nodes[i].label} lives in ${c.dir}, ${c.languages[0] || "code"}.`
            : `${nodes[i].label} lives in ${where(c)}: ${count(c.files, "file")}, mostly ${c.languages[0] || "code"}.`) +
          (start ? ` A good first file to read is ${basename(start)}.` : ""),
        nodes: [nodes[i].id],
        edges: [],
        code: ref ? [{ ...ref, label: c.entries.includes(start) ? "Entry point" : "Largest file" }] : [],
      };
    }),
  ];

  const runScenes = [];
  for (const block of facts.readme?.commands || []) {
    if (runScenes.length >= 3) break;
    const first = block.lines[0];
    const last = block.lines[block.lines.length - 1];
    runScenes.push({
      id: `run-${runScenes.length + 1}`,
      title: runScenes.length ? "More commands from the README" : "Run it the way the README says",
      narration: `The README gives these commands. Run them from the repo root, top to bottom.`,
      nodes: [],
      edges: [],
      code: [{ file: block.file, lines: [first.n, last.n], anchor: first.text.slice(0, 40), label: "Shell" }],
    });
  }
  const byFile = new Map();
  for (const h of facts.run) byFile.set(h.file, [...(byFile.get(h.file) || []), h]);
  for (const [file, hints] of byFile) {
    if (runScenes.length >= 6) break;
    const a = hints[0].line;
    const b = Math.min(hints[hints.length - 1].line, a + 14);
    const owner = nodes.find((n, i) => comps[i].dir !== "." && file.startsWith(comps[i].dir + "/"));
    runScenes.push({
      id: `run-${slug(file)}`,
      title: `How ${owner ? owner.label : basename(file)} starts`,
      narration: `${file} says how this part starts: ${hints
        .slice(0, 3)
        .map((h) => h.kind)
        .join(", ")}.`,
      nodes: owner ? [owner.id] : [],
      edges: [],
      code: [{ file, lines: [a, b], anchor: hints[0].text.slice(0, 40), label: basename(file) }],
    });
  }
  if (facts.workflows.length) {
    const wf = firstLines(facts.repo, facts.workflows[0], 18);
    runScenes.push({
      id: "ci",
      title: "What CI runs",
      narration: `Continuous integration lives in .github/workflows: ${facts.workflows.map((w) => basename(w)).slice(0, 4).join(", ")}.`,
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
    edges: [],
    tracks: [
      { id: "tour", title: "The parts", summary: "Each part of the codebase, one at a time.", scenes: tour },
      ...(runScenes.length ? [{ id: "run", title: "Run it", summary: "How to start it on your machine.", scenes: runScenes }] : []),
    ],
  };
}
