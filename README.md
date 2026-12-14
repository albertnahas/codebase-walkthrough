# codebase-walkthrough

**Onboard onto any codebase in minutes. Turn a repo, or one folder of it, into an interactive onboarding walkthrough and a narrated video, with every claim checked against the code.**

[![Live demo](https://img.shields.io/badge/live_demo-open-2dd4bf)](https://albertnahas.github.io/codebase-walkthrough/)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node 18+](https://img.shields.io/badge/node-18%2B-339933)](https://nodejs.org)
![No dependencies](https://img.shields.io/badge/dependencies-0-success)

![An architecture diagram that lights up part by part, next to the code behind each step](docs/social-preview.png)

**[Try the live demo](https://albertnahas.github.io/codebase-walkthrough/)**: a walkthrough of [Boarding City](https://github.com/albertnahas/boarding-city), made by this tool.

A code tour for people who are new to a codebase: the new hire, the engineer taking over a service, the reviewer of an unfamiliar module. You get an architecture diagram that lights up part by part, plain-language narration, and the exact lines of code behind every step. Every code reference is checked against the source, so the walkthrough cannot quietly drift from the code. The same scene file also renders a narrated onboarding video.

- **Works on any repo or any folder** (a service in a monorepo, one package), in any language; arrows from imports for Python, JavaScript and TypeScript.
- **Free mode with no AI** from static analysis and git history, or a story written by [Claude Code](https://claude.com/claude-code) reading the code.
- **One offline HTML page**: keyboard driven, light and dark, works on a phone.
- **Narrated MP4** with a local Kokoro voice: no Python, no account, nothing sent anywhere.
- **Plain JSON you can edit**, verified against the code in CI with `walkthrough verify`.

## Quick start

Needs Node 18 or newer. Point it at a repo, or at any folder inside one:

```bash
npx github:albertnahas/codebase-walkthrough ./my-repo
npx github:albertnahas/codebase-walkthrough ./my-repo/services/billing --video
```

The page opens in your browser. Everything lands in `walkthroughs/<name>/`: the scene file, the page and any films.

## Free, or written by AI

Both modes give you the same page and the same video. They differ in who writes the story.

| | **Free** (`--no-ai`) | **AI** (default when Claude Code is installed) |
|---|---|---|
| Cost | Nothing | Your Claude Code usage. On API billing about $0.40 for a 60-file repo (Boarding City: 17 turns) |
| Time | Under a second | 3 to 6 minutes |
| Leaves your machine | Nothing | The code Claude reads, through your own Claude Code login |
| Boxes | Folders and main files | The real runtime parts: services, jobs, databases, outside APIs |
| Arrows | Real imports between parts | Calls and data flows, labelled |
| Tracks | **The parts** (what each uses and what uses it), **Follow the code** (from the entry point, one import at a time), **Make a change** (the files that change most in git history, how to run it, CI) | **The parts**, **Follow one item** (one piece of data from where it enters to where someone sees it), **Make a change** (the likely first changes, with the files to touch) |
| Narration | Facts in plain sentences: "flows.py defines propose and trace" | A story: what it is for, why it works this way, what to watch out for |

Every code reference is checked against the source in both modes. The free mode is a good start for any repo and a fast way to get your bearings; the AI mode is the one to hand a new teammate. You can also run the free mode, then edit the scene file by hand.

**Free mode, a folder of Boarding City, "Follow the code":**

![Free mode: boxes from folders and files, arrows from imports, a path from the entry point](docs/free-mode.png)

**AI mode, Boarding City, "Follow one item":**

![AI mode: the runtime parts of the app, one build followed through them](docs/ai-mode.png)

## The page

`build` writes one HTML file with everything inlined. It opens from disk, works offline and can be shared as an attachment.

- Step with `←` `→`, play with `space`, switch tracks with `1` `2` `3`, toggle light and dark with `t`.
- Click any box to see what it does, its key files, and every scene that talks about it.
- Wide diagrams sit on top with the story below; on a phone the view zooms to the lit parts.
- Links point at a scene: `page.html#tour/api`.
- The film button (top right) shows the video of the current track. Opened with `walkthrough <folder>` or `walkthrough serve`, it makes the film right there and plays it when ready. Opened as a plain file, it plays a film already made next to it, or shows the one command that makes one.

![The video button: make a narrated film of the current track from the page](docs/video-button.png)

## One folder, not the whole repo

Point it at a folder to onboard onto one module: a service in a monorepo, a package, a single app. It scans only that folder, draws its files and subfolders as the parts, and keeps every path relative to the folder. The AI pass knows the folder sits inside a larger repo, so it explains how the module talks to the rest, reading outside it only for context.

## The video

`video` renders one track to MP4 with [HyperFrames](https://hyperframes.heygen.com), which turns HTML into video by seeking a paused animation timeline frame by frame, so every render is identical. Each scene reuses the page's diagram and code views, the camera moves to the parts being discussed, and captions follow the narration.

Narration is [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), an open text-to-speech model that runs on your CPU in Node: no Python, no account, nothing sent anywhere. The voice sets each scene's length, and a scene whose words did not change keeps its recording. Pick a voice with `--voice` (for example `am_michael`, `af_heart`, `bf_emma`) or `--voice none` for a silent cut. `--no-render` writes the HyperFrames project without rendering, so you can open it in the HyperFrames app and edit it.

## Commands

```text
walkthrough <folder> [-o <dir>] [--video] [--no-ai] [--no-open]
walkthrough analyze <folder> [-o walkthrough.json] [--ai] [--model <name>]
walkthrough verify  <walkthrough.json> [--repo <dir>] [--fix]
walkthrough build   <walkthrough.json> [--repo <dir>] [-o page.html] [--open]
walkthrough serve   <walkthrough.json> [--repo <dir>]
walkthrough video   <walkthrough.json> [--repo <dir>] [--track <id>] [-o out.mp4] [--voice <id>|none] [--no-render]
```

The first form does everything and keeps the page open from a local server until you press Ctrl+C. The others are its steps, for when you edit the scene file by hand: change the narration, then `serve` to see it and make films from the page. Install it once with `npm install -g github:albertnahas/codebase-walkthrough` to type `walkthrough` instead of the `npx` line.

## How it works

1. **Scan.** Lists files with `git ls-files`, finds the parts (folders with a Dockerfile, package.json, pyproject.toml and so on), entry points, run commands, tests and CI. No network, no AI.
2. **Free mode.** Reads which file imports which (Python, JavaScript, TypeScript), what each file defines, and which files change most in git history, and turns that into the three free tracks.
3. **AI mode (when Claude Code is installed).** Runs Claude Code headless inside the folder with read-only tools, starting from the free walkthrough. It reads the code itself and returns the scene file.
4. **Check.** Every code reference carries an `anchor`, a short string that must appear in its lines. References that fail are dropped after the AI pass, and `verify` reports them when you edit by hand. `verify --fix` follows an anchor that moved.
5. **Render.** The same scene file feeds the page and the video.

The scene file is plain JSON meant to be edited by hand: see [docs/scene-format.md](docs/scene-format.md). Narration beyond the highlighted lines is not checked mechanically, so read it once against the code before you share it.

## Example

[`examples/boarding-city.json`](examples/boarding-city.json) is the walkthrough of [Boarding City](https://github.com/albertnahas/boarding-city), written by the AI pass. Clone that repo next to this one, then:

```bash
npx github:albertnahas/codebase-walkthrough build examples/boarding-city.json --open
```

## Privacy

The page embeds the code excerpts it shows. Treat a walkthrough of private code like the code itself, and keep generated files out of public places (this repo ignores `examples-private/` for that).

## License

MIT
