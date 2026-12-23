// Fills the static comparison-table fields on Compares from Models + Model Versions.
// Dry run by default; pass --apply to write staged + live.
const TOKEN = process.env.WEBFLOW_TOKEN;
const C_COMPARES = '6aef0ce9b43f0fc19ff8634c';
const C_MODELS = '6a72e32efc969860203df096';
const C_VERSIONS = '6aa6df5545b8d20c8c2936d2';
const APPLY = process.argv.includes('--apply');
if (!TOKEN) { console.error('WEBFLOW_TOKEN missing'); process.exit(1); }

const api = async (path, opts = {}) => {
  const r = await fetch('https://api.webflow.com/v2' + path, {
    ...opts, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status + ' ' + path + ' ' + JSON.stringify(body));
  return body;
};
const schema = async (id) => (await api('/collections/' + id)).fields;
// Paged: Model Versions is past 100 items, and an unpaged read silently
// dropped the newest versions (pages fell back to old Opus 4.6/4.7, 23 Dec).
const items = async (id, live = false) => { const out = []; for (let o = 0; ; o += 100) { const p = await api('/collections/' + id + '/items' + (live ? '/live' : '') + '?limit=100&offset=' + o); out.push(...p.items); if (p.items.length < 100) return out; } };
const finder = (fields, label) => (name) => {
  const f = fields.find((x) => x.displayName.trim().toLowerCase() === name.toLowerCase());
  if (!f) throw new Error(label + ': field not found: ' + name + ' (have: ' + fields.map((x) => x.displayName).join(', ') + ')');
  return f;
};

const [fC, fM, fV] = await Promise.all([schema(C_COMPARES), schema(C_MODELS), schema(C_VERSIONS)]);
const [iC, iM, iV] = await Promise.all([items(C_COMPARES), items(C_MODELS), items(C_VERSIONS)]);
// Live can differ from staged (an item published from the CMS UI), so an item
// is only skipped when both already hold exactly the values we would write.
const liveById = new Map((await items(C_COMPARES, true)).map((x) => [x.id, x]));
const c = finder(fC, 'Compares'), v = finder(fV, 'Model Versions');

const S = {
  modelA: c('Model A').slug, modelB: c('Model B').slug,
  versionA: c('Version A').slug, versionB: c('Version B').slug,
  // Optional third column (GPT Sol vs Terra vs Luna); absent before compares-c ran.
  versionC: fC.find((x) => x.displayName.trim() === 'Version C')?.slug,
  shownOn: v('Shown on').slug, isDefault: v('Is default').slug, provider: v('Provider').slug,
  score: v('Arena score').slug, rank: v('Arena rank').slug, votes: v('Arena votes').slug,
  ctx: v('Context label').slug, pin: v('Price input').slug, pout: v('Price output').slug,
  pinM: v('Price input manual').slug, poutM: v('Price output manual').slug,
  date: v('Arena date label').slug,
};
const licField = v('License');
const licOptions = new Map((licField.validations?.options || []).map((o) => [o.id, o.name]));
const license = (val) => (licOptions.size ? licOptions.get(val) : val) || '';

const vendorName = new Map(iM.map((m) => [m.id, m.fieldData.name]));
const num = (x) => (x === null || x === undefined || x === '' ? null : Number(x));
const rankOf = (x) => num(x.fieldData[S.rank]) ?? 1e9;

function pick(vendorId, avoidId) {
  const list = iV.filter((x) => (x.fieldData[S.shownOn] || []).includes(vendorId) && x.id !== avoidId)
    .sort((a, b) => rankOf(a) - rankOf(b));
  // Draft versions are not on the live site, so the page widget cannot show them.
  const pub = list.filter((x) => !x.isDraft);
  const def = list.find((x) => x.fieldData[S.isDefault]);
  if (def && !def.isDraft) return def;
  // Default still a draft (a new release): take the best published model from the
  // same provider, which is also what the widget starts from.
  const same = def && pub.find((x) => x.fieldData[S.provider] === def.fieldData[S.provider]);
  return same || pub[0] || null;
}
const money = (n) => (n == null ? '—' : '$' + n.toFixed(2) + ' / 1M');
function fmt(x) {
  const d = x.fieldData;
  const score = num(d[S.score]), rank = num(d[S.rank]), votes = num(d[S.votes]);
  return {
    model: d.name, provider: d[S.provider] || '',
    score: score == null ? '—' : score.toLocaleString('en-US', { maximumFractionDigits: 1 }),
    rank: rank == null ? '—' : '#' + rank,
    votes: votes == null ? '—' : votes.toLocaleString('en-US'),
    context: d[S.ctx] || '—',
    'input price': money(num(d[S.pinM]) ?? num(d[S.pin])),
    'output price': money(num(d[S.poutM]) ?? num(d[S.pout])),
    license: license(d[licField.slug]) || '—',
    date: d[S.date] || '',
  };
}

const updates = [];
for (const item of iC) {
  const d = item.fieldData;
  // Version A / B pin exact models (same-vendor pages); otherwise the vendor's default.
  const byId = (id) => (id ? iV.find((x) => x.id === id) || null : null);
  const a = byId(d[S.versionA]) || pick(d[S.modelA]);
  const b = byId(d[S.versionB]) || pick(d[S.modelB], a && a.id);
  if (!a || !b) { console.log('SKIP', d.name, '- no model for', !a ? vendorName.get(d[S.modelA]) : vendorName.get(d[S.modelB])); continue; }
  const A = fmt(a), B = fmt(b);
  const cv = S.versionC ? byId(d[S.versionC]) : null;
  const C = cv ? fmt(cv) : null;
  const fieldData = { [c('Data date').slug]: A.date || B.date };
  const KEYS = ['model', 'provider', 'score', 'rank', 'votes', 'context', 'input price', 'output price', 'license'];
  for (const [side, M] of [['A', A], ['B', B]]) {
    for (const k of KEYS) fieldData[c(`${side} ${k}`).slug] = M[k];
  }
  // C fields stay empty unless the page pins Version C (Designer shows the
  // third column only when "C model" is set).
  if (S.versionC) for (const k of KEYS) fieldData[c(`C ${k}`).slug] = C ? C[k] : '';
  console.log(d.name.padEnd(20), '|', `${A.model} ${A.score} ${A.rank} ${A['input price']}`, '||', `${B.model} ${B.score} ${B.rank} ${B['input price']}`, C ? `|| ${C.model} ${C.score} ${C.rank}` : '', '|', fieldData[c('Data date').slug]);
  const same = (src) => Object.entries(fieldData).every(([k, val]) => (src?.[k] ?? '') === val);
  if (same(d) && same(liveById.get(item.id)?.fieldData)) continue;
  updates.push({ id: item.id, fieldData });
}

console.log('\nitems to update:', updates.length, 'of', iC.length);
if (!updates.length) { console.log('nothing to update'); process.exit(0); }
if (!APPLY) { console.log('DRY RUN, nothing written. Re-run with --apply.'); process.exit(0); }
await api('/collections/' + C_COMPARES + '/items', { method: 'PATCH', body: JSON.stringify({ items: updates }) });
console.log('patched staged');
// Draft pages (not published yet) have no live copy to patch.
const liveUpdates = updates.filter((u) => liveById.has(u.id));
if (!liveUpdates.length) { console.log('no published items to patch live'); process.exit(0); }
const res = await api('/collections/' + C_COMPARES + '/items/live', { method: 'PATCH', body: JSON.stringify({ items: liveUpdates }) });
console.log('patched live:', (res.items || []).length, 'item(s)');
