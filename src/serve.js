// A small local server for the page, so its Video button can make a film of any
// track and play it in place. Loopback only; it serves the walkthrough folder
// and two endpoints. Opened as a plain file, the page shows the command instead.

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { renderVideo } from "./video.js";

const TYPES = { ".html": "text/html; charset=utf-8", ".mp4": "video/mp4", ".json": "application/json" };

export function serve({ wt, repo, dir, voice = "am_michael", port = 0 }) {
  const jobs = {}; // track id -> { state: "running" | "done" | "error", message }
  const videoOf = (id) => join(dir, `${id}.mp4`);
  const status = () =>
    Object.fromEntries(
      wt.tracks.map((t) => [t.id, jobs[t.id]?.state === "running" ? jobs[t.id] : existsSync(videoOf(t.id)) ? { state: "done", url: `${t.id}.mp4` } : jobs[t.id] || { state: "none" }]),
    );

  async function make(id) {
    jobs[id] = { state: "running", message: "starting" };
    try {
      await renderVideo(wt, repo, {
        track: id,
        out: videoOf(id),
        voice,
        project: join(dir, `${id}-video`),
        log: (m) => {
          jobs[id].message = m.trim();
          console.log(`[${id}] ${m}`);
        },
      });
      jobs[id] = { state: "done", url: `${id}.mp4` };
    } catch (e) {
      jobs[id] = { state: "error", message: e.message.split("\n")[0] };
      console.error(e);
    }
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/videos") {
      if (req.method === "POST") {
        // Only this page may start a render, not another site the browser has open.
        if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return res.writeHead(403).end();
        const id = url.searchParams.get("track");
        if (!wt.tracks.some((t) => t.id === id)) return res.writeHead(404).end();
        if (jobs[id]?.state !== "running") make(id);
      }
      res.writeHead(200, { "content-type": TYPES[".json"], "cache-control": "no-store" });
      return res.end(JSON.stringify(status()));
    }
    // Static files from the walkthrough folder, with byte ranges so video seeks.
    const file = normalize(join(dir, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)));
    if (!file.startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    const size = statSync(file).size;
    const type = TYPES[extname(file)] || "application/octet-stream";
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const start = range[1] ? +range[1] : size - +range[2];
      const end = range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1;
      res.writeHead(206, { "content-type": type, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes", "content-length": end - start + 1 });
      return createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { "content-type": type, "content-length": size, "accept-ranges": "bytes", "cache-control": "no-store" });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}/`)));
}
