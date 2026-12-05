/**
 * Pushes data/leaderboard.json into two Webflow CMS collections so the
 * /leaderboard page renders the top of every board in its HTML:
 *
 *   Leaderboard Rows    top TOP_N models per board, slug "<board>-<position>"
 *   Leaderboard Boards  one item per board + "all" (hero totals, table footer)
 *
 * Both collections and their fields are created on first run. After that the
 * script only diffs: unchanged items are not touched.
 *
 *   node --env-file-if-exists=.env src/webflow-leaderboard.js            # write
 *   node --env-file-if-exists=.env src/webflow-leaderboard.js --dry-run  # print plan only
 *
 * Needs WEBFLOW_TOKEN with cms:read, cms:write.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, "data", "leaderboard.json");
const API = "https://api.webflow.com/v2";
const TOKEN = process.env.WEBFLOW_TOKEN;
const DRY = process.argv.includes("--dry-run");

// Any collection we already sync lives on the target site; used to find it.
const ANCHOR_COLLECTION = "6aa6df5545b8d20c8c2936d2"; // Model Versions
// ai.setapp.com — data-wf-site on the live page.
const SITE_ID = "6a073f70e995e81c0dd7cb2e";
const TOP_N = 50;

const ROWS = {
  displayName: "Leaderboard Rows",
  singularName: "Leaderboard Row",
  slug: "leaderboard-rows",
  fields: [
    { slug: "board", type: "PlainText", displayName: "Board" },
    { slug: "position", type: "Number", displayName: "Position" },
    { slug: "rank", type: "Number", displayName: "Rank" },
    { slug: "provider", type: "PlainText", displayName: "Provider" },
    { slug: "score", type: "Number", displayName: "Score" },
    { slug: "ci", type: "PlainText", displayName: "CI" },
    { slug: "ci-low", type: "Number", displayName: "CI Low" },
    { slug: "ci-high", type: "Number", displayName: "CI High" },
    { slug: "bar-pct", type: "Number", displayName: "Bar Pct" },
    { slug: "votes", type: "PlainText", displayName: "Votes" },
    { slug: "license", type: "PlainText", displayName: "License" },
    { slug: "is-open", type: "Switch", displayName: "Is Open" },
    { slug: "on-gateway", type: "Switch", displayName: "On Gateway" },
    { slug: "gateway-id", type: "PlainText", displayName: "Gateway ID" },
    { slug: "score-label", type: "PlainText", displayName: "Score Label" },
  ],
};

const BOARDS = {
  displayName: "Leaderboard Boards",
  singularName: "Leaderboard Board",
  slug: "leaderboard-boards",
  fields: [
    { slug: "board", type: "PlainText", displayName: "Board" },
    { slug: "order", type: "Number", displayName: "Order" },
    { slug: "models", type: "PlainText", displayName: "Models" },
    { slug: "votes", type: "PlainText", displayName: "Votes" },
    { slug: "on-gateway", type: "PlainText", displayName: "On Gateway" },
    { slug: "published", type: "PlainText", displayName: "Published" },
    { slug: "leader", type: "PlainText", displayName: "Leader" },
    { slug: "leader-score", type: "Number", displayName: "Leader Score" },
    { slug: "votes-short", type: "PlainText", displayName: "Votes Short" },
    { slug: "updated-label", type: "PlainText", displayName: "Updated Label" },
  ],
};

const RATE_MS = 1100;
let lastCall = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body) {
  for (let attempt = 0; ; attempt++) {
    const wait = lastCall + RATE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${TOKEN}`,
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 && attempt < 5) {
      const backoff = Math.max(Number(res.headers.get("retry-after") ?? 0) * 1000, (attempt + 1) * 2000);
      console.warn(`  429 rate limited, retrying in ${Math.round(backoff / 1000)}s`);
      await sleep(backoff);
      continue;
    }
    if (res.status === 401) throw new Error("401 — token rejected");
    if (res.status === 403) throw new Error(`403 on ${method} ${path} — token lacks a scope (cms:read, cms:write)`);
    if (!res.ok) throw new Error(`HTTP ${res.status} on ${method} ${path}: ${(await res.text()).slice(0, 400)}`);
    return res.status === 204 ? {} : res.json();
  }
}

const fmt = (n) => Number(n).toLocaleString("en-US");
// 9,134,567 -> "9.1M+", 412,345 -> "412K+": floor, so the "+" stays true.
export const short = (n) =>
  n >= 1e6 ? `${Math.floor(n / 1e5) / 10}M+` : n >= 1e3 ? `${Math.floor(n / 1e3)}K+` : String(n);
const fmtDate = (d) =>
  d ? new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";

export function buildItems(data) {
  const rows = [];
  const boards = [];
  data.boards.forEach((b, i) => {
    const top = b.categories.overall.slice(0, TOP_N);
    const max = top[0]?.s ?? 0;
    const min = top[top.length - 1]?.s ?? 0;
    top.forEach((r, p) => {
      // Bar length within the visible slice: last row 8%, leader 100%.
      const pct = max === min ? 100 : Math.round(8 + (92 * (r.s - min)) / (max - min));
      rows.push({
        slug: `${b.key}-${p + 1}`,
        fieldData: {
          name: r.n,
          board: b.key,
          position: p + 1,
          rank: r.r,
          provider: r.o,
          score: r.s,
          ci: `±${r.c}`,
          "ci-low": r.lo,
          "ci-high": r.hi,
          "bar-pct": pct,
          votes: fmt(r.v),
          license: r.l,
          "is-open": r.l !== "Proprietary",
          "on-gateway": Boolean(r.g),
          "gateway-id": r.g ?? "",
          "score-label": `Arena score ${r.s} ±${r.c}`,
        },
      });
    });
    const lead = b.categories.overall[0];
    boards.push({
      slug: b.key,
      fieldData: {
        name: b.label,
        board: b.key,
        order: i + 1,
        models: fmt(b.models),
        votes: fmt(b.votes),
        "on-gateway": fmt(b.on_gateway),
        published: fmtDate(b.published_at),
        leader: lead?.n ?? "",
        "leader-score": lead?.s ?? 0,
        "votes-short": short(b.votes),
        "updated-label": `Updated ${fmtDate(b.published_at)}`,
      },
    });
  });
  // Hero totals. Dates: the newest board publish.
  const newest = data.boards.map((b) => b.published_at).filter(Boolean).sort().pop();
  boards.push({
    slug: "all",
    fieldData: {
      name: "All boards",
      board: "all",
      order: 0,
      models: fmt(new Set(data.boards.flatMap((b) => b.categories.overall.map((r) => r.n))).size),
      votes: fmt(data.boards.reduce((a, b) => a + b.votes, 0)),
      "on-gateway": fmt(new Set(data.boards.flatMap((b) => b.categories.overall.filter((r) => r.g).map((r) => r.g))).size),
      published: fmtDate(newest),
      leader: "",
      "leader-score": 0,
      "votes-short": short(data.boards.reduce((a, b) => a + b.votes, 0)),
      "updated-label": `Updated ${fmtDate(newest)}`,
    },
  });
  return { rows, boards };
}

async function findSiteId() {
  // Listing /sites needs sites:read, which the token lacks; cms:read is enough here.
  const { collections } = await api("GET", `/sites/${SITE_ID}/collections`);
  if (!collections?.some((c) => c.id === ANCHOR_COLLECTION)) throw new Error(`site ${SITE_ID} has no Model Versions collection — wrong site id?`);
  return { siteId: SITE_ID, collections };
}

async function ensureCollection(siteId, existing, spec) {
  let col = existing.find((c) => c.slug === spec.slug);
  if (!col) {
    console.log(`create collection ${spec.displayName}`);
    col = await api("POST", `/sites/${siteId}/collections`, {
      displayName: spec.displayName,
      singularName: spec.singularName,
      slug: spec.slug,
    });
  }
  const full = await api("GET", `/collections/${col.id}`);
  const have = new Set((full.fields ?? []).map((f) => f.slug));
  for (const f of spec.fields) {
    if (have.has(f.slug)) continue;
    console.log(`  add field ${spec.slug}.${f.slug} (${f.type})`);
    const made = await api("POST", `/collections/${col.id}/fields`, { type: f.type, displayName: f.displayName, isRequired: false });
    // Webflow derives the slug from the display name; stop if it differs.
    if (made.slug !== f.slug) throw new Error(`field "${f.displayName}" got slug "${made.slug}", expected "${f.slug}"`);
  }
  return col.id;
}

async function allItems(collectionId) {
  const out = [];
  for (let offset = 0; ; ) {
    const page = await api("GET", `/collections/${collectionId}/items?limit=100&offset=${offset}`);
    const batch = page.items ?? [];
    out.push(...batch);
    offset += batch.length;
    if (!batch.length || out.length >= (page.pagination?.total ?? Infinity)) break;
  }
  return out;
}

const same = (a, b) => (a ?? "") === (b ?? "") || (typeof b === "boolean" && Boolean(a) === b);

export function plan(existing, wanted) {
  const bySlug = new Map(existing.map((it) => [it.fieldData?.slug, it]));
  const create = [];
  const update = [];
  const publish = [];
  for (const w of wanted) {
    const cur = bySlug.get(w.slug);
    bySlug.delete(w.slug);
    if (!cur) {
      create.push(w);
      continue;
    }
    const changed = Object.entries(w.fieldData).filter(([k, v]) => !same(cur.fieldData?.[k], v));
    if (changed.length || cur.isDraft || cur.isArchived) update.push({ id: cur.id, slug: w.slug, fieldData: w.fieldData, changed: changed.map(([k]) => k) });
    // Saved earlier but never published (e.g. the collection was not on the
    // published site yet): publish without patching.
    else if (!cur.lastPublished || Date.parse(cur.lastUpdated) > Date.parse(cur.lastPublished)) publish.push(cur.id);
  }
  return { create, update, publish, remove: [...bySlug.values()] };
}

async function apply(collectionId, label, p) {
  const touched = [...(p.publish ?? [])];
  for (let i = 0; i < p.create.length; i += 100) {
    const chunk = p.create.slice(i, i + 100);
    const res = await api("POST", `/collections/${collectionId}/items`, {
      items: chunk.map((w) => ({ isDraft: false, isArchived: false, fieldData: { ...w.fieldData, slug: w.slug } })),
    });
    touched.push(...(res.items ?? []).map((it) => it.id));
  }
  for (let i = 0; i < p.update.length; i += 100) {
    const chunk = p.update.slice(i, i + 100);
    await api("PATCH", `/collections/${collectionId}/items`, {
      items: chunk.map((u) => ({ id: u.id, isDraft: false, isArchived: false, fieldData: { ...u.fieldData, slug: u.slug } })),
    });
    touched.push(...chunk.map((u) => u.id));
  }
  if (p.remove.length) {
    await api("DELETE", `/collections/${collectionId}/items`, { items: p.remove.map((it) => ({ id: it.id })) });
  }
  // Publishing works once the collection is on the published site. A brand
  // new collection is not, until the site is published once from Webflow.
  for (let i = 0; i < touched.length; i += 100) {
    try {
      await api("POST", `/collections/${collectionId}/items/publish`, { itemIds: touched.slice(i, i + 100) });
    } catch (e) {
      console.warn(`  WARN ${label}: items saved but not published (${e.message.slice(0, 160)}). Publish the site once, then rerun.`);
      return;
    }
  }
  if (p.remove.length) {
    // Deleting the staged item leaves the live copy; take it down too.
    await api("DELETE", `/collections/${collectionId}/items/live`, { items: p.remove.map((it) => ({ id: it.id })) }).catch((e) =>
      console.warn(`  WARN ${label}: live delete failed (${e.message.slice(0, 160)})`)
    );
  }
}

function report(label, p) {
  console.log(`${label}: +${p.create.length} new, ~${p.update.length} changed, -${p.remove.length} removed, ${p.publish.length} to publish`);
  for (const u of p.update.slice(0, 10)) console.log(`  ~ ${u.slug}: ${u.changed.join(", ") || "publish state"}`);
  for (const r of p.remove.slice(0, 10)) console.log(`  - ${r.fieldData?.slug}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const data = JSON.parse(await readFile(SOURCE, "utf8"));
  if (data.schema_version !== 1 || !data.boards?.length) throw new Error("leaderboard.json: unexpected shape");
  const { rows, boards } = buildItems(data);
  console.log(`source ${data.generated_at}: ${rows.length} rows, ${boards.length} board items`);

  if (!TOKEN) {
    if (!DRY) throw new Error("WEBFLOW_TOKEN missing");
    for (const b of boards) console.log(`  ${b.slug.padEnd(15)} ${JSON.stringify(b.fieldData)}`);
    console.log(`  ${rows[0].slug}: ${JSON.stringify(rows[0].fieldData)}`);
    process.exit(0);
  }

  const { siteId, collections } = await findSiteId();
  if (DRY) {
    for (const spec of [BOARDS, ROWS]) {
      const col = collections.find((c) => c.slug === spec.slug);
      const wanted = spec === ROWS ? rows : boards;
      if (!col) console.log(`${spec.displayName}: collection missing — would create it and ${wanted.length} items`);
      else report(spec.displayName, plan(await allItems(col.id), wanted));
    }
    process.exit(0);
  }

  const boardsId = await ensureCollection(siteId, collections, BOARDS);
  const rowsId = await ensureCollection(siteId, collections, ROWS);
  for (const [id, label, wanted] of [[boardsId, BOARDS.displayName, boards], [rowsId, ROWS.displayName, rows]]) {
    const p = plan(await allItems(id), wanted);
    report(label, p);
    await apply(id, label, p);
  }
  console.log("done");
}
