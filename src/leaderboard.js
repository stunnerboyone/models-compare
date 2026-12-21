/**
 * LLM leaderboard data for ai.setapp.com/leaderboard.
 *
 * Pulls all 8 Arena boards (overall + a set of categories each) from the
 * official Hugging Face dataset, marks which models are reachable through
 * Setapp AI Gateway, and writes data/leaderboard.json.
 *
 *   node src/leaderboard.js            # fetch + write
 *   node src/leaderboard.js --dry-run  # fetch + print summary only
 *
 * The page renders the top of every board server-side from the CMS
 * (webflow-leaderboard.js). This JSON feeds the interactive extras only:
 * "Show all", the category dropdown and search.
 */
import { writeFile, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { norm } from "./arena-keys.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "leaderboard.json");
// Models no longer callable through their vendor's API stay off the site.
const UNAVAILABLE = new Set(JSON.parse(readFileSync(join(ROOT, "config", "unavailable-models.json"), "utf8")).models);

const HF = "https://datasets-server.huggingface.co/filter";
const DATASET = "lmarena-ai/leaderboard-dataset";
const GATEWAY = "https://api.macpaw.com/ai/api/v1/model/info";

// Tab order and Arena config per tab. style_control variants are what
// arena.ai shows by default where they exist.
export const BOARDS = [
  { key: "text", label: "Text", config: "text_style_control" },
  { key: "webdev", label: "WebDev", config: "webdev" },
  { key: "vision", label: "Vision", config: "vision_style_control" },
  { key: "text-to-image", label: "Text-to-Image", config: "text_to_image" },
  { key: "image-edit", label: "Image Edit", config: "image_edit" },
  { key: "search", label: "Search", config: "search_style_control" },
  { key: "text-to-video", label: "Text-to-Video", config: "text_to_video" },
  { key: "image-to-video", label: "Image-to-Video", config: "image_to_video" },
];

// Language and industry slices are not offered in the Category dropdown.
const SKIP_CATEGORY = /^(chinese|english|french|german|japanese|korean|polish|russian|spanish|non_english|exclude_ties|hard_prompts_english)$|^industry_/;

const ORG = {
  openai: "OpenAI", google: "Google", alibaba: "Alibaba", anthropic: "Anthropic", meta: "Meta",
  deepseek: "DeepSeek", xai: "xAI", mistral: "Mistral AI", zai: "Zhipu AI", nvidia: "NVIDIA",
  tencent: "Tencent", amazon: "Amazon", ibm: "IBM", moonshot: "Moonshot AI", xiaomi: "Xiaomi",
  allenai: "Ai2", microsoft: "Microsoft", cohere: "Cohere", minimax: "MiniMax", stepfun: "StepFun",
  baidu: "Baidu", bytedance: "ByteDance", meituan: "Meituan", upstage: "Upstage",
  "ant-group": "Ant Group", "inception-ai": "Inception", reflection: "Reflection AI", thinky: "Thinking Machines",
  "black-forest-labs": "Black Forest Labs", runway: "Runway", kuaishou: "Kuaishou", luma: "Luma AI",
  ideogram: "Ideogram", recraft: "Recraft", midjourney: "Midjourney", heygen: "HeyGen", pika: "Pika",
};

export function orgLabel(org) {
  const k = String(org ?? "").trim().toLowerCase();
  if (!k) return "";
  if (ORG[k]) return ORG[k];
  return k.split(/[-_\s]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

export function licenseLabel(license) {
  const l = String(license ?? "").trim();
  if (!l || /^proprietary$/i.test(l)) return "Proprietary";
  let x = l.replace(/^Apache-2\.0$/i, "Apache 2.0");
  if (/^llama/i.test(x)) x = "Llama";
  else if (/^gemma/i.test(x)) x = "Gemma";
  else if (/^qwen|qianwen/i.test(x)) x = "Qwen";
  // Slug-style ids ("ltx-2-community-license-agreement") read as words.
  if (/^[a-z0-9]+(-[a-z0-9.]+)+$/.test(x) && !/^cc-/i.test(x)) {
    x = x.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }
  x = x.replace(/\s+license(\s+agreement)?$/i, "").trim();
  if (!x || /^(-|open|other)$/i.test(x)) return "Open";
  return `Open (${x})`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BACKOFF = [3000, 10000, 25000, 45000];

async function hf(config, where, offset, length = 100) {
  const params = new URLSearchParams({
    dataset: DATASET, config, split: "latest", where, orderby: '"rank"',
    offset: String(offset), length: String(length),
  });
  let last = "";
  for (let attempt = 0; attempt <= BACKOFF.length; attempt++) {
    if (attempt) await sleep(BACKOFF[attempt - 1]);
    let res;
    try {
      res = await fetch(`${HF}?${params}`, { headers: { accept: "application/json" } });
    } catch (e) {
      last = e.message;
      continue;
    }
    if (res.ok) return res.json();
    const body = await res.text().catch(() => "");
    last = `HTTP ${res.status} ${body.slice(0, 120)}`;
    if (!(res.status >= 500 || res.status === 429 || /index is loading|try again/i.test(body))) break;
  }
  throw new Error(`hf ${config} ${where} @${offset}: ${last}`);
}

async function rowsFor(config, category, limit = Infinity) {
  const where = `"category"='${category.replace(/'/g, "''")}'`;
  const first = await hf(config, where, 0);
  const total = Math.min(Number(first.num_rows_total) || 0, limit);
  const rows = first.rows.map((r) => r.row);
  for (let off = 100; rows.length < total && off < 2000; off += 100) {
    const next = await hf(config, where, off);
    if (!next.rows.length) break;
    rows.push(...next.rows.map((r) => r.row));
  }
  return rows.slice(0, total);
}

async function categoriesFor(config) {
  // Every category has a rank-1 row, so this lists them in one request.
  const res = await hf(config, '"rank"=1', 0);
  return [...new Set(res.rows.map((r) => r.row.category))];
}

// Arena labels reasoning effort in a trailing "(High)"; the gateway model is
// the same either way, so match on the name without it.
export function gatewayKey(name) {
  return norm(String(name).replace(/\s*\([^)]*\)\s*$/, ""))
    .replace(/-\d{4}-\d{2}-\d{2}$/, "")
    .replace(/-\d{8}$/, "");
}

export async function fetchGatewayIndex() {
  const res = await fetch(GATEWAY, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`gateway: HTTP ${res.status}`);
  const json = await res.json();
  const index = new Map();
  for (const e of json.data ?? []) {
    const id = e?.model_name;
    if (typeof id !== "string" || !id.includes("/")) continue;
    const k = gatewayKey(id.split("/").pop());
    if (k && !index.has(k)) index.set(k, id);
  }
  return index;
}

function toRow(r, gw) {
  const ci = Math.max(r.rating_upper - r.rating, r.rating - r.rating_lower);
  return {
    r: r.rank,
    n: r.model_name,
    o: orgLabel(r.organization),
    l: licenseLabel(r.license),
    s: Math.round(r.rating),
    c: Math.round(ci),
    lo: Math.round(r.rating_lower),
    hi: Math.round(r.rating_upper),
    v: r.vote_count,
    g: gw ? gw.get(gatewayKey(r.model_name)) ?? null : null,
  };
}

export async function buildLeaderboard({ log = console.log } = {}) {
  let gw = null;
  try {
    gw = await fetchGatewayIndex();
    log(`gateway: ${gw.size} models`);
  } catch (e) {
    log(`WARN gateway unavailable (${e.message}) — AI Gateway flags left empty`);
  }

  const boards = [];
  for (const b of BOARDS) {
    const cats = (await categoriesFor(b.config)).filter((c) => !SKIP_CATEGORY.test(c));
    if (!cats.includes("overall")) throw new Error(`${b.config}: no overall category`);
    const categories = {};
    let published = null;
    for (const c of ["overall", ...cats.filter((x) => x !== "overall")]) {
      const raw = await rowsFor(b.config, c);
      if (!raw.length) continue;
      published = published ?? raw[0].leaderboard_publish_date;
      categories[c] = raw.filter((r) => !UNAVAILABLE.has(r.model_name)).map((r) => toRow(r, gw));
    }
    const overall = categories.overall;
    boards.push({
      key: b.key,
      label: b.label,
      config: b.config,
      published_at: published,
      models: overall.length,
      votes: overall.reduce((a, r) => a + (r.v || 0), 0),
      on_gateway: overall.filter((r) => r.g).length,
      categories,
    });
    log(`${b.label.padEnd(15)} ${String(overall.length).padStart(4)} models, ${Object.keys(categories).length} categories, ${overall.filter((r) => r.g).length} on gateway, published ${published}`);
  }

  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    source: "https://arena.ai/leaderboard",
    license: "CC-BY-4.0",
    boards,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dry = process.argv.includes("--dry-run");
  const data = await buildLeaderboard();
  const text = data.boards.find((b) => b.key === "text");
  console.log(`\ntext top 5:`);
  for (const r of text.categories.overall.slice(0, 5)) {
    console.log(`  #${r.r} ${r.n} (${r.o}) ${r.s} ±${r.c} ${r.l} ${r.g ?? "—"}`);
  }
  if (!dry) {
    await mkdir(dirname(OUT), { recursive: true });
    await writeFile(OUT, JSON.stringify(data));
    console.log(`\nwrote ${OUT}`);
  }
}
