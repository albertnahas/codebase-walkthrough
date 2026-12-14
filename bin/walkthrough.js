#!/usr/bin/env node
// walkthrough: turn a codebase, or one folder of it, into an interactive
// onboarding page and a narrated video.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { aiWalkthrough } from "../src/ai.js";
import { buildPage } from "../src/build.js";
import { verify } from "../src/check.js";
import { draft } from "../src/draft.js";
import { prune } from "../src/prune.js";
import { scan } from "../src/scan.js";
import { serve } from "../src/serve.js";
import { renderVideo } from "../src/video.js";

const HELP = `walkthrough: a codebase as an interactive onboarding page and a video

  walkthrough <folder> [-o <dir>] [--video] [--no-ai] [--no-open]
      The one command: scan a repo or any folder in it, write the story, build the
      page and open it from a local server (Ctrl+C to stop). Uses Claude Code to read the code when \`claude\` is
      installed, else a static draft. --video also renders the first track.
      Writes walkthroughs/<name>/ (walkthrough.json, index.html, <track>.mp4).

  walkthrough analyze <folder> [-o walkthrough.json] [--ai] [--model <name>]
      Only write the scene file.
  walkthrough verify <walkthrough.json> [--repo <dir>] [--fix]
      Check every file, line range and anchor against the code. --fix moves ranges
      whose anchor moved.
  walkthrough build <walkthrough.json> [--repo <dir>] [-o page.html] [--open]
      Write the interactive page: one HTML file that works offline.
  walkthrough serve <walkthrough.json> [--repo <dir>] [--no-open]
      Rebuild the page next to the scene file and open it from a local server, so
      its Video button can make a film of any track.
  walkthrough video <walkthrough.json> [--repo <dir>] [--track <id>] [-o out.mp4]
                    [--voice <id>|none] [--project <dir>] [--no-render]
      Render one track to MP4, narrated by Kokoro running locally (installed on
      first use). --no-render writes the HyperFrames project only.

The scene file format: docs/scene-format.md`;

const FLAGS = new Set(["ai", "no-ai", "fix", "open", "no-open", "video", "no-render"]);

function parse(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-o") args.out = argv[++i];
    else if (a.startsWith("--")) {
      const key = a.slice(2);
      args[key] = FLAGS.has(key) || argv[i + 1] === undefined || argv[i + 1].startsWith("-") ? true : argv[++i];
    } else args._.push(a);
  }
  return args;
}

const load = (file) => JSON.parse(readFileSync(file, "utf8"));
const save = (file, wt) => writeFileSync(file, JSON.stringify(wt, null, 2) + "\n");
// The scene file remembers its repo relative to itself; --repo overrides.
const repoOf = (file, wt, args) => resolve(args.repo || resolve(dirname(file), wt.repo?.path || "."));
const die = (msg) => {
  console.error(msg);
  process.exit(1);
};
const claudeInstalled = () => {
  try {
    execFileSync("claude", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const openFile = (file) => execFileSync(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open", [file]);

// Scan, draft, and (when asked) let Claude Code write the story. A failed AI
// pass falls back to the draft, so the command always produces a walkthrough.
async function analyze(repo, out, { ai, model }) {
  const facts = scan(repo);
  const where = facts.scope ? ` (the ${facts.scope.folder} folder of ${facts.scope.repo})` : "";
  console.log(`scanned ${facts.files} files${where}, ${facts.components.length} parts`);
  let wt = draft(facts);
  if (ai) {
    console.log("asking Claude Code to read the code and write the story (a few minutes)…");
    try {
      wt = await aiWalkthrough(facts, wt, { model });
      for (const d of prune(wt, repo)) console.log(`  dropped, did not match the code: ${d}`);
    } catch (e) {
      console.log(`  the AI pass failed, keeping the static draft: ${e.message.split("\n")[0]}`);
    }
  }
  wt.repo = { ...wt.repo, name: facts.name, commit: facts.commit, path: relative(dirname(out), repo) || "." };
  save(out, wt);
  const scenes = wt.tracks.reduce((n, t) => n + t.scenes.length, 0);
  console.log(`wrote ${out}: ${wt.nodes.length} parts, ${wt.tracks.length} tracks, ${scenes} scenes`);
  return wt;
}

// The page, with any film already made next to it (<track>.mp4) ready to play.
function build(wt, repo, out, sceneFile) {
  const { problems } = verify(wt, repo);
  if (problems.length) die(problems.map((p) => `✗ ${p}`).join("\n") + "\nfix these first (walkthrough verify --fix helps)");
  const videos = Object.fromEntries(wt.tracks.filter((t) => existsSync(join(dirname(out), `${t.id}.mp4`))).map((t) => [t.id, `${t.id}.mp4`]));
  writeFileSync(out, buildPage(wt, repo, { videos, scene: relative(dirname(out), sceneFile) }));
  console.log(`wrote ${out}`);
}

// Serve the folder so the page's Video button can make films; runs until Ctrl+C.
async function open(wt, repo, dir, args) {
  const url = await serve({ wt, repo, dir, voice: args.voice || "am_michael" });
  console.log(`\nopen ${url}  (the Video button makes a film of any track; Ctrl+C to stop)`);
  if (!args["no-open"]) openFile(url);
}

async function video(wt, repo, out, args) {
  const { problems } = verify(wt, repo);
  if (problems.length) die(problems.map((p) => `✗ ${p}`).join("\n"));
  await renderVideo(wt, repo, {
    track: args.track,
    out,
    voice: args.voice === "none" ? null : args.voice || "am_michael",
    project: resolve(args.project || out.replace(/\.mp4$/, "") + "-video"),
    render: !args["no-render"],
  });
}

async function main() {
  const [cmd, target] = process.argv.slice(2);
  if (!cmd || ["help", "--help", "-h"].includes(cmd)) return console.log(HELP);
  const commands = ["analyze", "verify", "build", "serve", "video"];

  // The one command: walkthrough <folder>.
  if (!commands.includes(cmd)) {
    const repo = resolve(cmd);
    if (!existsSync(repo) || !statSync(repo).isDirectory())
      die(`no folder at ${repo}\nusage: walkthrough <path to a repo or a folder in it>   (walkthrough --help for more)`);
    const args = parse(process.argv.slice(3));
    const dir = resolve(args.out || join("walkthroughs", basename(repo)));
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "walkthrough.json");
    const ai = !args["no-ai"] && claudeInstalled();
    if (!ai && !args["no-ai"]) console.log("tip: install Claude Code (`claude`) for a walkthrough written from the code itself");
    const wt = await analyze(repo, file, { ai, model: args.model });
    if (args.video) {
      const track = args.track || wt.tracks[0].id;
      await video(wt, repo, join(dir, `${track}.mp4`), { ...args, track });
    }
    build(wt, repo, join(dir, "index.html"), file);
    console.log(`edit ${relative(process.cwd(), file)}, then \`walkthrough serve ${relative(process.cwd(), file)}\` to see it again`);
    if (!args["no-open"]) await open(wt, repo, dir, args);
    return;
  }

  if (!target) return console.log(HELP);
  const args = parse(process.argv.slice(4));

  if (cmd === "analyze") {
    const repo = resolve(target);
    if (!existsSync(repo)) die(`no such folder: ${repo}`);
    await analyze(repo, resolve(args.out || "walkthrough.json"), { ai: args.ai, model: args.model });
    return;
  }

  const file = resolve(target);
  const wt = load(file);
  const repo = repoOf(file, wt, args);

  if (cmd === "verify") {
    const { problems, fixed } = verify(wt, repo, { fix: args.fix });
    if (fixed) {
      save(file, wt);
      console.log(`moved ${fixed} reference(s) to where their anchor is now`);
    }
    for (const p of problems) console.log(`✗ ${p}`);
    const refs = wt.tracks.flatMap((t) => t.scenes).reduce((n, s) => n + (s.code || []).length, 0);
    if (problems.length) die(`${problems.length} problem(s) in ${refs} code references`);
    console.log(`✓ ${refs} code references match ${repo}`);
  } else if (cmd === "build") {
    const out = resolve(args.out || file.replace(/\.json$/, "") + ".html");
    build(wt, repo, out, file);
    if (args.open) openFile(out);
  } else if (cmd === "serve") {
    const dir = dirname(file);
    build(wt, repo, join(dir, "index.html"), file);
    await open(wt, repo, dir, args);
  } else {
    await video(wt, repo, resolve(args.out || file.replace(/\.json$/, "") + ".mp4"), args);
  }
}

main().catch((e) => die(e.stack || String(e)));
