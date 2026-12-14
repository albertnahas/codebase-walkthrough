# codebase-walkthrough

**Turn any codebase into an onboarding walkthrough you can click through, and a narrated video, from one editable scene file.**

You get an architecture diagram that lights up part by part, plain-language narration, and the exact lines of code behind every claim. Every code reference is checked against the source, so the walkthrough cannot quietly drift from the code.

## Quick start

Needs Node 18 or newer. Point it at a repo, or at any folder inside one:

```bash
npx github:albertnahas/codebase-walkthrough ./my-repo
npx github:albertnahas/codebase-walkthrough ./my-repo/services/billing --video
```

The page opens in your browser. Everything lands in `walkthroughs/<name>/`: the scene file, the page and, with `--video`, the film.

- With [Claude Code](https://claude.com/claude-code) installed, Claude reads the code and writes the story. Without it you get a static draft from the folder layout (`--no-ai` forces that).
- The video needs nothing else installed. On the first video it fetches what it needs once into `~/.cache`: the Kokoro voice (about 500 MB), a headless Chrome, and FFmpeg when your system has none.

## Three ways in

A walkthrough holds several **tracks**, each a different way into the same code. The AI pass writes these three:

| Track | For | Shape |
|---|---|---|
| **The parts** | "What is all this?" | A tour of each part: what it does, where it lives, its entry point |
| **Follow one item** | "How does it actually work?" | One piece of data followed from where it enters to where a person sees it, one hop per scene |
| **Make a change** | "I need to ship something" | Run it locally, run the tests, and the first changes you are likely to make, with the files to touch |

## The page

`build` writes one HTML file with everything inlined. It opens from disk, works offline and can be shared as an attachment.

- Step with `←` `→`, play with `space`, switch tracks with `1` `2` `3`, toggle light and dark with `t`.
- Click any box to see what it does, its key files, and every scene that talks about it.
- Wide diagrams sit on top with the story below; on a phone the view zooms to the lit parts.
- Links point at a scene: `page.html#tour/api`.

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
walkthrough video   <walkthrough.json> [--repo <dir>] [--track <id>] [-o out.mp4] [--voice <id>|none] [--no-render]
```

The first form does everything. The others are its steps, for when you edit the scene file by hand: change the narration, then rerun `build` or `video`. Install it once with `npm install -g github:albertnahas/codebase-walkthrough` to type `walkthrough` instead of the `npx` line.

## How it works

1. **Scan.** Lists files with `git ls-files`, finds the parts (folders with a Dockerfile, package.json, pyproject.toml and so on), entry points, run commands, tests and CI. No network, no AI.
2. **Draft.** Turns the scan into a first walkthrough that already passes the checks.
3. **Write the story (optional).** `--ai` runs Claude Code headless inside the repo with read-only tools. It reads the code itself and returns the scene file.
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
