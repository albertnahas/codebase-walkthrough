// Static code facts for the free mode: which file imports which (first-party
// only), what each file defines, and which files change most. Regex based, so it
// is fast and has no dependencies; good enough to draw arrows and pick a path.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";

const PY = /^\s*(?:from\s+(\.*[\w.]*)\s+import\s+([\w*, ()]+)|import\s+([\w.]+(?:\s*,\s*[\w.]+)*))/;
const JS = /(?:import\s[^'"]*?from\s*|import\s*|require\(\s*|import\(\s*)['"]([^'"]+)['"]/g;
const DEF = {
  ".py": /^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/,
  js: /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\*?\s+([A-Za-z_$][\w$]*)|class\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\(|function))/,
};
const JS_EXT = [".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"];

const lines = (repo, f) => {
  try {
    return readFileSync(join(repo, f), "utf8").split(/\r?\n/);
  } catch {
    return [];
  }
};

// Resolves an import to a file of this repo, or null for a library.
function resolver(files) {
  const set = new Set(files);
  const first = (cands) => cands.find((c) => set.has(c)) ?? null;
  return {
    py(from, mod, name) {
      const dots = mod.match(/^\.*/)[0].length;
      const parts = mod.slice(dots).split(".").filter(Boolean);
      const bases = dots ? [normalize(join(dirname(from), ...Array(dots - 1).fill("..")))] : [dirname(from), "."];
      const path = (...segs) => segs.filter((x) => x && x !== ".").join("/");
      for (const b of bases) {
        const p = path(b, ...parts);
        // `from pkg import mod` names a module first, else a name inside pkg.
        const hit = first([...(name ? [path(p, `${name}.py`), path(p, name, "__init__.py")] : []), `${p}.py`, path(p, "__init__.py")]);
        if (hit) return hit;
      }
      return null;
    },
    js(from, spec) {
      if (!spec.startsWith(".")) return null;
      const p = normalize(join(dirname(from), spec));
      return first([p, ...JS_EXT.map((e) => p + e), ...JS_EXT.map((e) => `${p}/index${e}`), p.replace(/\.js$/, ".ts")]);
    },
  };
}

export function importGraph(repo, files) {
  const resolve = resolver(files);
  const edges = new Map(); // file -> Map(imported file -> line number)
  const add = (a, b, n) => {
    if (!b || a === b) return;
    if (!edges.has(a)) edges.set(a, new Map());
    if (!edges.get(a).has(b)) edges.get(a).set(b, n);
  };
  for (const f of files) {
    const ext = extname(f);
    if (ext !== ".py" && !JS_EXT.includes(ext)) continue;
    lines(repo, f).forEach((l, i) => {
      if (ext === ".py") {
        const m = l.match(PY);
        if (!m) return;
        if (m[1] !== undefined) {
          for (const name of m[2].replace(/[()]/g, "").split(",").map((s) => s.trim().split(/\s+/)[0]))
            add(f, resolve.py(f, m[1] || ".", name), i + 1);
        } else for (const mod of m[3].split(",")) add(f, resolve.py(f, mod.trim()), i + 1);
      } else for (const m of l.matchAll(JS)) add(f, resolve.js(f, m[1]), i + 1);
    });
  }
  return edges;
}

// Top-level names a file defines, with their line numbers.
export function definitions(repo, f) {
  const re = extname(f) === ".py" ? DEF[".py"] : JS_EXT.includes(extname(f)) ? DEF.js : null;
  if (!re) return [];
  return lines(repo, f)
    .map((l, i) => {
      const m = l.match(re);
      return m && { name: m[1] || m[2] || m[3], line: i + 1 };
    })
    .filter(Boolean);
}

// Files by how many of the last commits touched them.
export function hotspots(repo, files, commits = 300) {
  let log = "";
  try {
    log = execFileSync("git", ["log", `-${commits}`, "--name-only", "--format=", "--relative", "--", "."], {
      cwd: repo,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 << 20,
    });
  } catch {
    return [];
  }
  const known = new Set(files);
  const count = new Map();
  for (const f of log.split("\n")) if (known.has(f)) count.set(f, (count.get(f) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([file, changes]) => ({ file, changes }));
}
