import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { verify } from "../src/check.js";
import { draft } from "../src/draft.js";
import { prune } from "../src/prune.js";
import { codeHTML, diagramSVG, layout } from "../src/render.js";
import { scan } from "../src/scan.js";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "walkthrough-"));
  mkdirSync(join(dir, "api"));
  mkdirSync(join(dir, "web"));
  writeFileSync(join(dir, "README.md"), "# Demo\n\nDemo is a tiny app with an api and a web page that shows a list of things to people.\n\n```sh\nnpm start\n```\n");
  writeFileSync(join(dir, "api", "main.py"), "from fastapi import FastAPI\n\napp = FastAPI()\n\n@app.get('/items')\ndef items():\n    return []\n");
  writeFileSync(join(dir, "web", "index.js"), "fetch('/items').then((r) => r.json());\n");
  return dir;
}

const scene = (code) => ({
  version: 1,
  title: "Demo",
  nodes: [{ id: "api", label: "API" }, { id: "web", label: "Web" }],
  edges: [{ id: "web-api", from: "web", to: "api" }],
  tracks: [{ id: "t", title: "T", scenes: [{ id: "s", title: "S", narration: "n", nodes: ["api"], edges: ["web-api"], code }] }],
});

test("scan and draft produce a walkthrough that verifies", () => {
  const repo = fixture();
  const facts = scan(repo);
  assert.deepEqual(facts.components.map((c) => c.dir), ["api", "web"]);
  const wt = draft(facts);
  assert.equal(wt.nodes.length, 2);
  assert.match(wt.tracks[0].scenes[0].narration, /tiny app/);
  assert.deepEqual(verify(wt, repo).problems, []);
});

test("verify catches a drifted range and --fix moves it to the anchor", () => {
  const repo = fixture();
  const wt = scene([{ file: "api/main.py", lines: [1, 1], anchor: "app = FastAPI()" }]);
  assert.match(verify(wt, repo).problems[0], /found at line 3/);
  const { problems, fixed } = verify(wt, repo, { fix: true });
  assert.equal(fixed, 1);
  assert.deepEqual(problems, []);
  assert.deepEqual(wt.tracks[0].scenes[0].code[0].lines, [3, 3]);
});

test("verify reports missing files, bad ranges and unknown ids", () => {
  const repo = fixture();
  const wt = scene([{ file: "nope.py", lines: [1, 2] }, { file: "api/main.py", lines: [5, 99] }]);
  wt.tracks[0].scenes[0].nodes.push("ghost");
  const { problems } = verify(wt, repo);
  assert.equal(problems.length, 3);
});

test("prune drops references that do not match the code", () => {
  const repo = fixture();
  const wt = scene([{ file: "api/main.py", lines: [1, 2], anchor: "not there" }, { file: "api/main.py", lines: [3, 3], anchor: "FastAPI()" }]);
  wt.edges.push({ id: "bad", from: "web", to: "ghost" });
  assert.equal(prune(wt, repo).length, 1);
  assert.equal(wt.tracks[0].scenes[0].code.length, 1);
  assert.equal(wt.edges.length, 1);
});

test("render draws every node and edge and marks highlighted lines", () => {
  const wt = scene([]);
  const svg = diagramSVG(wt, { prefix: "x" });
  assert.match(svg, /id="x-n-api"/);
  assert.match(svg, /id="x-e-web-api"/);
  assert.ok(layout(wt).box.get("api").x > layout(wt).box.get("web").x, "arrows flow left to right");
  const html = codeHTML({ file: "a.py", lines: [2, 2] }, { start: 1, lines: ["a = 1", "b = '<x>'"] });
  assert.equal((html.match(/class="ln hl"/g) || []).length, 1);
  assert.ok(!html.includes("<x>"), "code is escaped");
});

test("a folder inside a repo is walked through on its own", async () => {
  const { execFileSync } = await import("node:child_process");
  const repo = fixture();
  writeFileSync(join(repo, "api", "routes.py"), Array.from({ length: 70 }, (_, i) => `x${i} = ${i}`).join("\n"));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["add", "."], { cwd: repo });
  const facts = scan(join(repo, "api"));
  assert.deepEqual(facts.scope, { repo: facts.scope.repo, folder: "api" });
  assert.deepEqual(facts.components.map((c) => c.dir).sort(), ["main.py", "routes.py"]);
  const wt = draft(facts);
  assert.match(wt.subtitle, /api folder/);
  assert.deepEqual(verify(wt, join(repo, "api")).problems, []);
});

test("the import graph resolves relative, package and JS imports", async () => {
  const { importGraph } = await import("../src/graph.js");
  const repo = mkdtempSync(join(tmpdir(), "walkthrough-"));
  mkdirSync(join(repo, "pkg"));
  mkdirSync(join(repo, "web"));
  writeFileSync(join(repo, "pkg", "__init__.py"), "");
  writeFileSync(join(repo, "pkg", "a.py"), "from . import b, c as cc\nfrom .d import thing\nimport os\n");
  for (const f of ["b", "c", "d"]) writeFileSync(join(repo, "pkg", `${f}.py`), "x = 1\n");
  writeFileSync(join(repo, "main.py"), "from pkg import a\n");
  writeFileSync(join(repo, "web", "app.js"), "import { x } from './util';\nconst y = require('../web/util.js');\nimport 'react';\n");
  writeFileSync(join(repo, "web", "util.js"), "export const x = 1;\n");
  const files = ["pkg/__init__.py", "pkg/a.py", "pkg/b.py", "pkg/c.py", "pkg/d.py", "main.py", "web/app.js", "web/util.js"];
  const g = importGraph(repo, files);
  assert.deepEqual([...g.get("pkg/a.py").keys()].sort(), ["pkg/b.py", "pkg/c.py", "pkg/d.py"]);
  assert.deepEqual([...g.get("main.py").keys()], ["pkg/a.py"]);
  assert.deepEqual([...g.get("web/app.js").keys()], ["web/util.js"]);
});
