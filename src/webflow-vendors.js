/**
 * The Webflow side of "which Arena models belong to which vendor page".
 *
 * Shared by webflow-seed.js, which creates the Model Versions drafts, and
 * webflow-sync.js, which reports when Arena moves a model into a vendor's
 * top-N and the CMS has not caught up. The two have to agree on the
 * selection: if they drift, the seed creates items the sync then flags, or
 * the sync keeps suggesting something the seed would never create.
 *
 * Not to be confused with config/vendors.json, which decides what each
 * /models/<vendor> page renders. That one is keyed by page slug and matches
 * on name prefixes; this one is keyed by the item name in the Webflow
 * "Models" collection and maps it to an Arena organization.
 */

import { readFileSync } from "node:fs";

// Products that run on other vendors' models (mode "curated" in
// config/vendors.json) take their list from there instead of an org.
const CONFIG = JSON.parse(
  readFileSync(new URL("../config/vendors.json", import.meta.url), "utf8")
);
const curated = (slug) => {
  const v = CONFIG.vendors?.[slug];
  return v?.mode === "curated" && v.models?.length ? { curated: v.models, default: v.default } : null;
};

// Vendor label (the item's name in the Models CMS) -> Arena organization.
// namePrefix is an optional escape hatch: Arena bundles some non-Llama
// models under organization "meta" (muse-spark-*), so Llama explicitly
// restricts to arena_model_name starting with "llama". Add the field to
// any other vendor that ends up in the same situation.
export const VENDORS = [
  { label: "ChatGPT",    org: "openai" },
  { label: "Claude",     org: "anthropic" },
  { label: "Gemini",     org: "google", excludePrefix: "gemma" },
  { label: "DeepSeek",   org: "deepseek" },
  { label: "Grok",       org: "xai" },
  { label: "Llama",      org: "meta", namePrefix: "llama" },
  { label: "Mistral",    org: "mistral" },
  { label: "Qwen",       org: "alibaba" },
  { label: "Copilot",    org: "openai", ...curated("copilot") },
  { label: "Perplexity", org: "perplexity" },
  { label: "Kimi",       org: "moonshot", namePrefix: "kimi" },
  { label: "GLM",        org: "zai", namePrefix: "glm" },
];

export const VENDOR_BY_LABEL = new Map(VENDORS.map((v) => [v.label, v]));

// Unranked sorts last rather than nowhere, so a model with no Arena rank
// only reaches a top-N that has room left over. A sentinel rather than
// Infinity: Infinity - Infinity is NaN, which makes a comparator lie.
const UNRANKED = Number.MAX_SAFE_INTEGER;

/** Sort value for an Arena rank, including a missing one. */
export const rankValue = (rank) => rank ?? UNRANKED;

const rankOrder = (model) => rankValue(model.arena_rank);

/**
 * A vendor's strongest models, best Arena rank first. One entry per model.
 *
 *   organization    must match, narrowed by namePrefix / excludePrefix
 *   variants        Arena lists reasoning variants of one model separately
 *                   ("Claude Opus 4.6" and "Claude Opus 4.6 (High)"), linked
 *                   by canonical_id. The base variant wins when Arena has
 *                   one; a model Arena only rates with reasoning on (Claude
 *                   Opus 5.5 (High)) is represented by its best variant
 *                   instead of being dropped.
 *   price           required. A page entry with no price reads as broken, so
 *                   a model with none is not a candidate for either caller:
 *                   not for the seed to create, not for the sync to suggest.
 */
export function pickVendorTop(models, { org, namePrefix, excludePrefix, curated: list0 }, { limit } = {}) {
  // Curated: exactly the listed models, best rank first.
  if (list0) {
    const wanted = new Set(list0);
    return models
      .filter((m) => wanted.has(m.arena_model_name))
      .sort((a, b) => rankOrder(a) - rankOrder(b))
      .slice(0, limit ?? list0.length);
  }

  let list = models
    .filter((m) => m.organization === org)
    .filter((m) => m.price_input_per_mtok != null);

  // Arena switched arena_model_name from slugs to display names ("Llama 4",
  // "Gemma 4 31B"), so prefixes are compared case-insensitively.
  const starts = (m, p) => m.arena_model_name?.toLowerCase().startsWith(p.toLowerCase());
  if (namePrefix) list = list.filter((m) => starts(m, namePrefix));
  // Gemma is Google's open-weight line, not Gemini: keep it off the Gemini page.
  if (excludePrefix) list = list.filter((m) => !starts(m, excludePrefix));

  const byModel = new Map();
  for (const m of list.sort((a, b) => rankOrder(a) - rankOrder(b))) {
    const key = m.canonical_id || m.arena_model_name;
    const prev = byModel.get(key);
    if (!prev) byModel.set(key, m);
    else if (prev.reasoning_mode !== null && m.reasoning_mode === null) byModel.set(key, m);
  }

  return [...byModel.values()].sort((a, b) => rankOrder(a) - rankOrder(b)).slice(0, limit);
}
