// Static pass: reads a repository and collects plain facts (files, languages,
// components, entry points, how to run it). No AI, no network. The draft and the
// AI pass both start from these facts.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative } from "node:path";

const LANG = {
  ".py": "Python", ".js": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript", ".jsx": "JavaScript",
  ".ts": "TypeScript", ".tsx": "TypeScript", ".go": "Go", ".rs": "Rust", ".rb": "Ruby", ".java": "Java",
  ".kt": "Kotlin", ".swift": "Swift", ".cs": "C#", ".php": "PHP", ".c": "C", ".cc": "C++", ".cpp": "C++",
  ".h": "C", ".sql": "SQL", ".sh": "Shell", ".html": "HTML", ".css": "CSS", ".vue": "Vue", ".svelte": "Svelte",
};
const SOURCE = new Set(Object.keys(LANG).filter((e) => ![".html", ".css", ".sql"].includes(e)));
const MANIFESTS = ["Dockerfile", "package.json", "pyproject.toml", "go.mod", "Cargo.toml", "Gemfile", "pom.xml", "setup.py"];
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|vendor|\.venv|venv|__pycache__|\.next|coverage|\.claude|\.cache)(\/|$)/;
const NOT_COMPONENT = /(^|\/)(tests?|__tests__|spec|docs?|examples?|fixtures?|\.github|assets|static|public|scripts?)(\/|$)/i;
const ENTRY_NAMES = [
  "main.py", "app.py", "__main__.py", "manage.py", "server.py", "cli.py", "wsgi.py", "asgi.py",
  "index.ts", "index.js", "main.ts", "main.js", "server.ts", "server.js", "app.ts", "app.js", "cli.js", "cli.ts",
  "main.go", "main.rs", "lib.rs", "index.html",
];
const ENTRY_MARKERS = [/if __name__ == ["']__main__["']/, /\bFastAPI\(/, /\bFlask\(/, /\bexpress\(\)/, /createServer\(/, /^#!\/usr\/bin\/env/];

function git(repo, args) {
  try {
    return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

function listFiles(repo) {
  const tracked = git(repo, ["ls-files"]);
  if (tracked) return tracked.split("\n").filter((f) => !SKIP_DIR.test(f) && existsSync(join(repo, f)));
  const out = [];
  const walk = (rel) => {
    for (const name of readdirSync(join(repo, rel))) {
      const r = rel ? `${rel}/${name}` : name;
      if (SKIP_DIR.test(r) || name.startsWith(".")) continue;
      if (statSync(join(repo, r)).isDirectory()) walk(r);
      else out.push(r);
    }
  };
  walk("");
  return out;
}

const readLines = (repo, f) => {
  try {
    return readFileSync(join(repo, f), "utf8").split(/\r?\n/);
  } catch {
    return [];
  }
};

function readme(repo, files) {
  const file = files.find((f) => /^readme(\.md|\.rst|\.txt)?$/i.test(f));
  if (!file) return null;
  const lines = readLines(repo, file);
  // First real prose paragraph (12+ words): skip the title, badges, taglines, html.
  const paragraphs = [];
  let a = -1;
  for (let i = 0; i <= lines.length; i++) {
    const l = (lines[i] ?? "").trim();
    const prose = l && !/^(#|!\[|\[!\[|<|```|\||-{3,}|={3,}|[-*] )/.test(l);
    if (a < 0 && prose) a = i;
    else if (a >= 0 && !prose) {
      paragraphs.push([a, i - 1]);
      a = -1;
    }
  }
  const words = ([x, y]) => lines.slice(x, y + 1).join(" ").split(/\s+/).length;
  const [pa, pb] = paragraphs.find((p) => words(p) >= 12) || paragraphs[0] || [-1, -1];
  const commands = [];
  let inShell = false;
  let block = null;
  lines.forEach((l, i) => {
    const fence = l.trim().match(/^```(\w*)/);
    if (fence) {
      if (inShell) {
        block.end = i + 1;
        if (block.lines.length) commands.push(block);
        inShell = false;
      } else if (/^(sh|bash|shell|zsh|console)?$/.test(fence[1])) {
        inShell = true;
        block = { file, start: i + 2, end: i + 2, lines: [] };
      }
      return;
    }
    if (inShell && l.trim() && !l.trim().startsWith("#")) block.lines.push({ n: i + 1, text: l.trim().replace(/^\$\s*/, "") });
  });
  const text = pa >= 0 ? lines.slice(pa, pb + 1).join(" ").replace(/[*_`]{1,2}([^*_`]+)[*_`]{1,2}/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, " ").trim() : "";
  return { file, text, lines: pa >= 0 ? [pa + 1, pb + 1] : null, commands };
}

const isEntry = (repo, f) =>
  ENTRY_NAMES.includes(basename(f)) ||
  (SOURCE.has(extname(f)) && readLines(repo, f).slice(0, 400).some((l) => ENTRY_MARKERS.some((m) => m.test(l))));

function entryPoints(repo, files) {
  const named = files.filter((f) => ENTRY_NAMES.includes(basename(f)));
  const marked = files.filter((f) => !named.includes(f) && isEntry(repo, f));
  return [...named, ...marked].filter((f) => !NOT_COMPONENT.test(dirname(f)) || dirname(f) === ".");
}

function components(repo, files) {
  const dirs = new Set();
  for (const f of files) {
    const d = dirname(f);
    if (d !== "." && MANIFESTS.includes(basename(f)) && d.split("/").length <= 3 && !NOT_COMPONENT.test(d)) dirs.add(d);
  }
  // Keep the outermost of nested manifest folders.
  let list = [...dirs].filter((d) => ![...dirs].some((o) => o !== d && d.startsWith(o + "/")));
  if (list.length < 2) {
    const top = new Map();
    for (const f of files) {
      const parts = f.split("/");
      const code = SOURCE.has(extname(f)) || extname(f) === ".html";
      if (parts.length < 2 || !code || NOT_COMPONENT.test(parts[0]) || parts[0].startsWith(".")) continue;
      top.set(parts[0], (top.get(parts[0]) || 0) + 1);
    }
    // Also the main files at the top, which carry a single folder or small repo.
    const mains = files.filter(
      (f) => !f.includes("/") && SOURCE.has(extname(f)) && (isEntry(repo, f) || readLines(repo, f).length >= 60),
    );
    // Biggest first when there are too many to draw.
    const size = (p) => (top.has(p) ? top.get(p) * 100 : readLines(repo, p).length);
    const parts = [...top.keys(), ...mains].sort((a, b) => size(b) - size(a));
    if (parts.length >= 2) list = parts.slice(0, 10);
  }
  return list.sort();
}

function dominant(files) {
  const count = {};
  for (const f of files) {
    const l = LANG[extname(f)];
    if (l) count[l] = (count[l] || 0) + 1;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1]);
}

function runHints(repo, files) {
  const hints = [];
  for (const f of files.filter((f) => basename(f) === "package.json" && !f.includes("node_modules"))) {
    const lines = readLines(repo, f);
    lines.forEach((l, i) => {
      const m = l.match(/^\s*"(dev|start|build|test|serve|preview)"\s*:\s*"(.*)"/);
      if (m) hints.push({ file: f, line: i + 1, kind: `npm run ${m[1]}`, text: m[2] });
    });
  }
  for (const f of files.filter((f) => /(^|\/)Dockerfile[^/]*$/.test(f))) {
    readLines(repo, f).forEach((l, i) => {
      if (/^\s*(CMD|ENTRYPOINT|EXPOSE)\b/.test(l)) hints.push({ file: f, line: i + 1, kind: l.trim().split(/\s/)[0], text: l.trim() });
    });
  }
  for (const f of files.filter((f) => /(^|\/)(docker-)?compose\.ya?ml$/.test(f) || basename(f) === "Makefile" || basename(f) === "Procfile")) {
    readLines(repo, f).forEach((l, i) => {
      if (basename(f) === "Makefile" ? /^[a-zA-Z][\w-]*:/.test(l) : basename(f) === "Procfile" ? /^\w+:/.test(l) : /^ {2}[\w-]+:\s*$/.test(l))
        hints.push({ file: f, line: i + 1, kind: basename(f), text: l.trim() });
    });
  }
  return hints;
}

export function scan(repo) {
  const files = listFiles(repo);
  const name =
    (() => {
      try {
        return JSON.parse(readFileSync(join(repo, "package.json"), "utf8")).name;
      } catch {
        return null;
      }
    })() || basename(repo);
  // A folder inside a larger repo is walked through on its own: paths stay
  // relative to the folder, and the facts say where it sits.
  const top = git(repo, ["rev-parse", "--show-toplevel"]);
  const inside = top && realpathSync(top) !== realpathSync(repo) ? relative(realpathSync(top), realpathSync(repo)) : null;
  const comps = components(repo, files).map((dir) => {
    const own = files.filter((f) => f === dir || f.startsWith(dir + "/"));
    const entries = entryPoints(repo, own);
    const big = own
      .filter((f) => SOURCE.has(extname(f)) && !NOT_COMPONENT.test(f.slice(dir.length)))
      .map((f) => ({ f, n: readLines(repo, f).length }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 3)
      .map((x) => x.f);
    return {
      dir,
      files: own.length,
      languages: dominant(own).slice(0, 2).map(([l]) => l),
      manifests: own.filter((f) => MANIFESTS.includes(basename(f)) && dirname(f) === dir),
      entries: entries.slice(0, 4),
      largest: big,
    };
  });
  return {
    name,
    repo,
    ...(inside && { scope: { repo: basename(top), folder: inside } }),
    commit: git(repo, ["rev-parse", "HEAD"]) || null,
    files: files.length,
    languages: dominant(files).slice(0, 5),
    readme: readme(repo, files),
    components: comps,
    entries: entryPoints(repo, files).slice(0, 12),
    run: runHints(repo, files).slice(0, 30),
    tests: files.filter((f) => /(^|\/)(tests?|__tests__|spec)\//.test(f) || /\.(test|spec)\.\w+$/.test(f) || /(^|\/)test_\w+\.py$/.test(f)).length,
    workflows: files.filter((f) => f.startsWith(".github/workflows/")),
    tree: files.slice(0, 600),
    paths: files,
  };
}
