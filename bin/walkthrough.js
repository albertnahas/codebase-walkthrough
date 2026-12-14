#!/usr/bin/env node
// walkthrough: turn a codebase into an interactive onboarding page and a video.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { aiWalkthrough } from "../src/ai.js";
import { buildPage } from "../src/build.js";
import { verify } from "../src/check.js";
import { draft } from "../src/draft.js";
import { prune } from "../src/prune.js";
import { scan } from "../src/scan.js";
import { renderVideo } from "../src/video.js";

const HELP = `walkthrough: a codebase as an interactive onboarding page and a video

  walkthrough analyze <repo> [-o walkthrough.json] [--ai] [--model <name>]
      Scan the repo and write the scene file. --ai lets Claude Code read the code
      and write the story (needs the \`claude\` CLI); without it you get a draft.
  walkthrough verify <walkthrough.json> [--repo <dir>] [--fix]
      Check every file, line range and anchor against the code. --fix moves ranges
      whose anchor moved.
  walkthrough build <walkthrough.json> [--repo <dir>] [-o page.html] [--open]
      Write the interactive page: one HTML file that works offline.
  walkthrough video <walkthrough.json> [--repo <dir>] [--track <id>] [-o out.mp4]
                    [--voice <id>|none] [--project <dir>] [--no-render]
      Render one track to MP4 with HyperFrames, narrated by local text to speech.
      --no-render writes and checks the HyperFrames project only.

The scene file format: docs/scene-format.md`;

function parse(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-o") args.out = argv[++i];
    else if (a.startsWith("--")) {
      const key = a.slice(2);
      const nextIsValue = argv[i + 1] !== undefined && !argv[i + 1].startsWith("-");
      args[key] = ["ai", "fix", "open"].includes(key) || !nextIsValue ? true : argv[++i];
    } else args._.push(a);
  }
  return args;
}

const load = (file) => JSON.parse(readFileSync(file, "utf8"));
// The scene file remembers its repo relative to itself; --repo overrides.
const repoOf = (file, wt, args) => resolve(args.repo || resolve(dirname(file), wt.repo?.path || "."));
const die = (msg) => {
  console.error(msg);
  process.exit(1);
};

async function main() {
  const [cmd, target] = process.argv.slice(2);
  const args = parse(process.argv.slice(4));
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h" || !target) return console.log(HELP);

  if (cmd === "analyze") {
    const repo = resolve(target);
    if (!existsSync(repo)) die(`no such folder: ${repo}`);
    const out = resolve(args.out || "walkthrough.json");
    const facts = scan(repo);
    console.log(`scanned ${facts.files} files, ${facts.components.length} parts`);
    let wt = draft(facts);
    if (args.ai) {
      console.log("asking Claude Code to read the code and write the story (a few minutes)…");
      wt = await aiWalkthrough(facts, wt, { model: args.model });
      const dropped = prune(wt, repo);
      for (const d of dropped) console.log(`  dropped, did not match the code: ${d}`);
    }
    wt.repo = { ...wt.repo, name: facts.name, commit: facts.commit, path: relative(dirname(out), repo) || "." };
    writeFileSync(out, JSON.stringify(wt, null, 2) + "\n");
    const scenes = wt.tracks.reduce((n, t) => n + t.scenes.length, 0);
    console.log(`wrote ${out}: ${wt.nodes.length} parts, ${wt.tracks.length} tracks, ${scenes} scenes`);
    return;
  }

  const file = resolve(target);
  const wt = load(file);
  const repo = repoOf(file, wt, args);

  if (cmd === "verify") {
    const { problems, fixed } = verify(wt, repo, { fix: args.fix });
    if (fixed) {
      writeFileSync(file, JSON.stringify(wt, null, 2) + "\n");
      console.log(`moved ${fixed} reference(s) to where their anchor is now`);
    }
    for (const p of problems) console.log(`✗ ${p}`);
    const refs = wt.tracks.flatMap((t) => t.scenes).reduce((n, s) => n + (s.code || []).length, 0);
    if (problems.length) die(`${problems.length} problem(s) in ${refs} code references`);
    console.log(`✓ ${refs} code references match ${repo}`);
    return;
  }

  if (cmd === "build") {
    const { problems } = verify(wt, repo);
    if (problems.length) die(problems.map((p) => `✗ ${p}`).join("\n") + "\nfix these first (walkthrough verify --fix helps)");
    const out = resolve(args.out || file.replace(/\.json$/, "") + ".html");
    writeFileSync(out, buildPage(wt, repo));
    console.log(`wrote ${out}`);
    if (args.open) execFileSync(process.platform === "darwin" ? "open" : "xdg-open", [out]);
    return;
  }

  if (cmd === "video") {
    const { problems } = verify(wt, repo);
    if (problems.length) die(problems.map((p) => `✗ ${p}`).join("\n"));
    const out = resolve(args.out || file.replace(/\.json$/, "") + ".mp4");
    await renderVideo(wt, repo, {
      track: args.track,
      out,
      voice: args.voice === "none" ? null : args.voice || "am_michael",
      project: resolve(args.project || out.replace(/\.mp4$/, "") + "-video"),
      render: !args["no-render"],
    });
    return;
  }

  die(`unknown command: ${cmd}\n\n${HELP}`);
}

main().catch((e) => die(e.stack || String(e)));
