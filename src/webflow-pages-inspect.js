/**
 * Read-only dump of the collections behind /models/* and /compare/*:
 * every field (slug, type) plus a sample item, so new pages are created
 * with the same fields the existing ones use.
 *
 *   node --env-file-if-exists=.env src/webflow-pages-inspect.js
 */
const TOKEN = process.env.WEBFLOW_TOKEN;
if (!TOKEN) throw new Error("WEBFLOW_TOKEN missing");
const API = "https://api.webflow.com/v2";
const SITE_ID = "6a073f70e995e81c0dd7cb2e";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path) {
  await sleep(1100);
  const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${TOKEN}`, accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const short = (v) => {
  if (v == null) return v;
  if (typeof v === "string") return v.length > 90 ? v.slice(0, 90) + "…" : v;
  if (typeof v === "object") return JSON.stringify(v).slice(0, 90);
  return v;
};

// Which scopes the token has (asset uploads need assets:write).
try {
  const intro = await api("/token/introspect");
  console.log("token scopes:", JSON.stringify(intro.authorization?.authorization?.scopes ?? intro.authorization?.scopes ?? intro).slice(0, 400));
} catch (e) { console.log("introspect failed:", e.message); }
try { const a = await api(`/sites/${SITE_ID}/assets?limit=1`); console.log("assets read ok, total:", a.pagination?.total ?? a.assets?.length); } catch (e) { console.log("assets read failed:", e.message); }

const { collections } = await api(`/sites/${SITE_ID}/collections`);
console.log("COLLECTIONS");
for (const c of collections) console.log(`  ${c.displayName.padEnd(24)} ${c.slug.padEnd(22)} ${c.id}`);

for (const slug of ["models", "compare", "comparisons", "model-versions", "tools", "apps", "blogs", "blog", "authors", "categories"]) {
  const c = collections.find((x) => x.slug === slug);
  if (!c) continue;
  const full = await api(`/collections/${c.id}`);
  console.log(`\n== ${c.displayName} (${c.slug}) ${c.id}`);
  for (const f of full.fields) {
    const extra = f.validations?.collectionId ? ` -> ${collections.find((x) => x.id === f.validations.collectionId)?.slug ?? f.validations.collectionId}` : "";
    console.log(`  ${f.slug.padEnd(28)} ${String(f.type).padEnd(16)}${extra}`);
  }
  if (slug === "model-versions") continue;
  const { items } = await api(`/collections/${c.id}/items?limit=100`);
  console.log(`  items: ${items.length}`);
  for (const it of items) console.log(`  - ${it.fieldData.slug}${it.isDraft ? " [draft]" : ""}${it.isArchived ? " [archived]" : ""}`);
  const sample = items.find((i) => /claude|ai-translator|transcrybe|gemini-3-for/.test(i.fieldData.slug)) ?? items[0];
  if (sample) {
    console.log(`  sample ${sample.fieldData.slug}:`);
    for (const [k, v] of Object.entries(sample.fieldData)) console.log(`    ${k.padEnd(28)} ${short(v)}`);
  }
}
