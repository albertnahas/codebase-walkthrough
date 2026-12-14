// Optional AI pass. Runs Claude Code headless (`claude -p`) inside the repo with
// read-only tools, so it reads the code itself instead of a summary of it. The
// result is plain JSON in the scene format; every code reference is then checked
// against the source and dropped if it does not hold (see check.js).

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FORMAT = readFileSync(fileURLToPath(new URL("../docs/scene-format.md", import.meta.url)), "utf8");

function prompt(facts, draft) {
  const { tree, paths, ...rest } = facts;
  return `You are writing an onboarding walkthrough of the code in the current directory, for an engineer who is about to own it.

${
    facts.scope
      ? `This is the ${facts.scope.folder} folder inside the ${facts.scope.repo} repository, not the whole repository. Walk through this folder: what it is for, its parts, how they connect, and how it talks to the rest of the repository. You may read files outside it for context, but every file path you write must be relative to this folder and inside it.\n\n`
      : ""
  }Read the code with your tools before writing. Every claim must be true of this code at this commit. Write in plain, friendly language a tired reader gets on the first read. Never use em dashes. Describe data shapes, never real user data, secrets, or the contents of test fixtures.

Return ONLY one JSON object in this format (no prose, no code fence):

${FORMAT}

What to produce:
- nodes: 4 to 10 boxes for the real runtime parts (services, jobs, stores, clients, external systems), with col/row placed so arrows mostly flow left to right. Give each a summary and its key files.
- edges: the real calls and data flows between them, with short labels.
- tracks, in this order:
  1. "tour": "The parts". Start with what the app does and who uses it, then one scene per part.
  2. "journey": "Follow one item". One unit of data followed from where it enters to where a person sees it, one hop per scene.
  3. "changes": "Make a change". The 4 to 6 most likely first changes (add a feature of the most common kind, change config, run it locally, run the tests), each naming the exact files to touch.
- 5 to 9 scenes per track. Narration of 20 to 45 words per scene. Each scene lights the boxes and arrows it talks about and highlights 1 or 2 code ranges of 3 to 25 lines.
- Every code reference needs an "anchor": a short exact substring of one of its highlighted lines.

Facts from a static scan (trust the code over these):
${JSON.stringify(rest, null, 1).slice(0, 20000)}

Files (first 600):
${tree.join("\n")}

A mechanical first draft you may reuse or discard:
${JSON.stringify(draft).slice(0, 8000)}`;
}

function run(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { ...opts, stdio: ["pipe", "pipe", "inherit"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited with ${code}: ${out.slice(-600)}`))));
    p.stdin.end(opts.input);
  });
}

export async function aiWalkthrough(facts, draft, { model } = {}) {
  const args = ["-p", "--output-format", "json", "--no-session-persistence", "--allowedTools", "Read", "Grep", "Glob"];
  if (model) args.push("--model", model);
  // A fresh, independent session even when called from inside Claude Code.
  const env = { ...process.env };
  for (const k of ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID"]) delete env[k];
  const out = await run("claude", args, { cwd: facts.repo, env, input: prompt(facts, draft) });
  const reply = JSON.parse(out);
  if (reply.is_error) throw new Error(`claude: ${reply.result}`);
  if (reply.total_cost_usd) console.log(`  Claude: ${reply.num_turns} turns, about $${reply.total_cost_usd.toFixed(2)} at API prices`);
  const text = reply.result;
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  return JSON.parse(json);
}
