// Read-only: Switch/Option fields of the Models collection and their values per item.
const TOKEN = process.env.WEBFLOW_TOKEN;
const C = '6a72e32efc969860203df096';
const api = async (p) => (await fetch('https://api.webflow.com/v2' + p, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
const f = (await api(`/collections/${C}`)).fields;
const sw = f.filter((x) => ['Switch', 'Option'].includes(x.type) || /index|seo|robot|search|sitemap/i.test(x.slug));
console.log('fields:', sw.map((x) => `${x.displayName}(${x.slug},${x.type})`).join(' | '));
for (const it of (await api(`/collections/${C}/items?limit=100`)).items)
  console.log(it.fieldData.slug.padEnd(12), sw.map((x) => `${x.slug}=${JSON.stringify(it.fieldData[x.slug])}`).join(' '));
