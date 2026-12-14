// Heavy helpers the video needs (the Kokoro voice, FFmpeg) install themselves
// into a cache folder on first use, the way browsers download on demand. The
// page needs none of them, so the tool itself stays dependency-free.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

const ROOT = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "codebase-walkthrough");
const win = process.platform === "win32";

// Installs `pkg` ("name@version") into its own cache folder once; returns its folder.
export function cached(pkg, folder, why) {
  const dir = join(ROOT, folder);
  const name = pkg.slice(0, pkg.lastIndexOf("@"));
  const home = join(dir, "node_modules", name);
  if (!existsSync(join(home, "package.json"))) {
    console.log(`setup: installing ${why} into ${dir} (once)…`);
    mkdirSync(dir, { recursive: true });
    if (!existsSync(join(dir, "package.json"))) writeFileSync(join(dir, "package.json"), '{ "private": true }\n');
    execFileSync(win ? "npm.cmd" : "npm", ["install", pkg, "--no-audit", "--no-fund", "--loglevel=error"], { cwd: dir, stdio: "inherit" });
  }
  return home;
}

const onPath = (bin) => {
  try {
    execFileSync(bin, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

// An environment where `ffmpeg` and `ffprobe` resolve: the system's when it has
// them, else static builds fetched once.
export function videoEnv() {
  if (onPath("ffmpeg") && onPath("ffprobe")) return process.env;
  const ffmpeg = cached("ffmpeg-static@5.3.0", "ffmpeg", "FFmpeg (about 80 MB)");
  const ffprobe = cached("ffprobe-static@3.1.0", "ffmpeg", "FFprobe");
  const probeBin = join(ffprobe, "bin", process.platform, process.arch);
  return { ...process.env, PATH: [ffmpeg, probeBin, process.env.PATH].join(delimiter) };
}

