// Keeps only what checks out: code references that fail the check are dropped
// (after moving any whose anchor sits elsewhere in the file), and scenes stop
// pointing at boxes or arrows that do not exist. Used after the AI pass, the way
// a reviewer strikes unsupported claims.

import { checkRef, fileReader } from "./check.js";

export function prune(wt, repo) {
  const read = fileReader(repo);
  const nodeIds = new Set(wt.nodes.map((n) => n.id));
  wt.edges = wt.edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));
  const edgeIds = new Set(wt.edges.map((e) => e.id));
  const dropped = [];
  for (const n of wt.nodes) n.files = (n.files || []).filter((f) => read(f));
  for (const t of wt.tracks) {
    for (const s of t.scenes) {
      s.nodes = (s.nodes || []).filter((id) => nodeIds.has(id));
      s.edges = (s.edges || []).filter((id) => edgeIds.has(id));
      s.code = (s.code || []).filter((ref) => {
        const r = checkRef(read, ref, { fix: true });
        if (r && r !== "fixed") dropped.push(`${t.id}/${s.id}: ${r}`);
        return !r || r === "fixed";
      });
    }
  }
  return dropped;
}
