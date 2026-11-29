/**
 * Matching CMS keys to snapshot models. Shared by webflow-sync.js and
 * webflow-seed.js so both agree on which CMS item is which Arena model.
 */
import { readFile } from "node:fs/promises";

// Arena moved from slugs ("claude-opus-4-7") to display names
// ("Claude Opus 4.7"), while CMS items keep the slug. Both sides, plus
// canonical_id ("claude-opus-4.7"), reduce to the same key here.
export function norm(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/[()]/g, "")
    .replace(/[.\s_,]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Base variants first — site convention. Each model is reachable by both its
// canonical_id and its arena_model_name. A key that normalises onto two
// different base models keeps the first and warns rather than guessing.
// Reasoning variants are indexed afterwards, only under keys no base variant
// holds, best rank first: a model Arena only rates with reasoning on
// (Claude Opus 5.5 (High)) is picked by pickVendorTop and has to resolve.
export function buildIndex(models, warnings) {
  const index = new Map();
  const reasoning = models
    .filter((m) => m.reasoning_mode !== null)
    .sort((a, b) => (a.arena_rank ?? Number.MAX_SAFE_INTEGER) - (b.arena_rank ?? Number.MAX_SAFE_INTEGER));
  for (const m of models) {
    if (m.reasoning_mode !== null) continue;
    const keys = new Set([norm(m.canonical_id), norm(m.arena_model_name)]);
    for (const k of keys) {
      if (!k) continue;
      const prev = index.get(k);
      if (prev && prev !== m) {
        warnings.push(
          `WARN: normalised key "${k}" matches both "${prev.arena_model_name}" and "${m.arena_model_name}" — keeping the first`
        );
        continue;
      }
      index.set(k, m);
    }
  }
  for (const m of reasoning) {
    for (const k of new Set([norm(m.canonical_id), norm(m.arena_model_name)])) {
      if (k && !index.has(k)) index.set(k, m);
    }
  }
  return index;
}

export function makeResolver(index, aliases) {
  return (key) => {
    if (key == null || !String(key).trim()) return null;
    const alias = aliases[key];
    if (alias) {
      const viaAlias = index.get(norm(alias));
      if (viaAlias) return viaAlias;
    }
    return index.get(norm(key)) ?? null;
  };
}

// Old CMS key -> canonical_id, for items whose arena-model-name no longer
// normalises to anything in the snapshot (renames, dated suffixes). A missing
// file just means no aliases.
export async function readAliases(path) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw new Error(`cannot read config/arena-aliases.json — ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`invalid arena-aliases.json — ${err.message}`);
  }
}
