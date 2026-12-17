'use strict';
/*
 * Angebotsprüfung für Notes.
 * Sucht für Punkte in Listen mit eingeschalteter Angebotsprüfung nach aktuellen
 * Prospekt-Angeboten bei marktguru (inoffizielle Schnittstelle, wie sie auch die
 * Open-Source-Bibliotheken „marktguru“ und „@udondan/marktguru“ nutzen).
 * Fällt die Schnittstelle aus, zeigt Notes einfach keine Angebote – sonst passiert nichts.
 */

const WEB = process.env.MARKTGURU_WEB || 'https://www.marktguru.de';
const API = process.env.MARKTGURU_API || 'https://api.marktguru.de/api/v1';
const TIMEOUT = 15000;
const BROWSER_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'de-DE,de;q=0.9',
};

// Märkte, die man in den Einstellungen auswählen kann (so wie marktguru sie nennt)
const RETAILERS = [
  'Aldi Nord', 'Aldi Süd', 'Edeka', 'E center', 'Globus', 'Kaufland', 'Lidl', 'Marktkauf',
  'Netto Marken-Discount', 'Norma', 'Penny', 'Rewe', 'dm', 'Rossmann', 'Trinkgut', 'Getränke Hoffmann',
];

const norm = (s) => String(s || '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '');

const words = (s) => String(s || '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .split(/[^a-z0-9]+/).filter(Boolean);

// Aus „2x Butter 250 g“ wird „Butter“
function searchTerm(title) {
  return String(title || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\b\d+([.,]\d+)?\s*(x|stk|stück|st|g|gr|kg|ml|l|liter|pck|pack|packung|dosen?|flaschen?|kisten?|kasten)\b\.?/gi, ' ')
    .replace(/\b\d+\s*x\b/gi, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w, _, all) => all.length === 1 || !PACK_WORDS.has(w.toLowerCase()))
    .join(' ')
    .slice(0, 60);
}
const PACK_WORDS = new Set(['kasten', 'kiste', 'flasche', 'flaschen', 'packung', 'pack', 'dose', 'dosen', 'glas', 'netz',
  'beutel', 'tüte', 'becher', 'stück', 'großpackung', 'vorrat', 'neu', 'bio']);

// Passt ein Angebot zum Suchwort? „Butter“ passt zu „Butter“ und „Streichbutter“,
// aber nicht zu „Buttermilch“ oder „Butterkekse“.
function matches(offer, term) {
  const tokens = words(term).filter((w) => w.length >= 3);
  if (!tokens.length) return false;
  const hay = words(`${offer.brand?.name || ''} ${offer.product?.name || ''}`);
  return tokens.every((t) => hay.some((w) => w === t || (w.length > t.length && w.endsWith(t))));
}

// Wie gut passt das Angebot? 2 = Wort steht für sich („Frische Milch“), 1 = nur als Wortende („Buttermilch“)
function matchQuality(offer, term) {
  const tokens = words(term).filter((w) => w.length >= 3);
  const hay = words(`${offer.brand?.name || ''} ${offer.product?.name || ''}`);
  let exact = true;
  for (const t of tokens) {
    if (hay.includes(t)) continue;
    if (hay.some((w) => w.length > t.length && w.endsWith(t))) { exact = false; continue; }
    return 0;
  }
  return tokens.length ? (exact ? 2 : 1) : 0;
}

// Snacks, Süßes, Gewürze & Co. nur zeigen, wenn man danach sucht
// (sonst landen bei „Paprika“ Paprika-Chips und bei „Milch“ Milchschnitten in der Liste)
const OFF_WORDS = ['chips', 'crisps', 'flips', 'snack', 'snacks', 'cracker', 'kekse', 'keks', 'riegel', 'schokolade',
  'bonbons', 'gummi', 'fruchtgummi', 'aroma', 'geschmack', 'sauce', 'sosse', 'dip', 'gewuerz', 'gewuerzmischung',
  'pulver', 'wuerzer', 'fix', 'pudding', 'dessert', 'eis', 'praline', 'pralinen', 'drink', 'shake', 'schnitte'];
const OFF_CATEGORY = /chips|knabber|snack|suess|suessigkeit|schoko|keks|gebaeck|bonbon|fruchtgummi|gewuerz|wuerz|sauce|sosse|dessert|pudding|speiseeis|tiernahrung|tierbedarf/;
function offTopic(offer, term) {
  const t = words(term);
  const tNorm = norm(term);
  const hay = words(`${offer.brand?.name || ''} ${offer.product?.name || ''}`);
  if (hay.some((w) => OFF_WORDS.includes(w) && !t.includes(w))) return true;
  const cats = (offer.categories || []).map((c) => norm(typeof c === 'string' ? c : c?.name));
  return cats.some((c) => OFF_CATEGORY.test(c) && !OFF_CATEGORY.test(tNorm));
}

function retailerOf(offer, selected) {
  const names = (offer.advertisers || []).map((a) => a && a.name).filter(Boolean);
  for (const sel of selected) {
    const s = norm(sel);
    const hit = names.find((n) => { const x = norm(n); return x === s || x.startsWith(s) || s.startsWith(x); });
    if (hit) return sel;
  }
  return null;
}

function createOffers({ db, getMeta, setMeta, onItemsChanged }) {
  const q = {
    get: db.prepare('SELECT data FROM item_offers WHERE item_id = ?'),
    set: db.prepare(`INSERT INTO item_offers(item_id, term, data, checked) VALUES(?, ?, ?, ?)
                     ON CONFLICT(item_id) DO UPDATE SET term = excluded.term, data = excluded.data, checked = excluded.checked`),
    del: db.prepare('DELETE FROM item_offers WHERE item_id = ?'),
    item: db.prepare(`SELECT i.id, i.title, i.done, i.deleted, l.offers, l.deleted AS list_deleted
                      FROM items i JOIN lists l ON l.id = i.list_id WHERE i.id = ?`),
    openItems: db.prepare(`SELECT i.id FROM items i JOIN lists l ON l.id = i.list_id
                           WHERE l.offers = 1 AND l.deleted = 0 AND i.deleted = 0 AND i.done = 0`),
    itemsOfList: db.prepare('SELECT id FROM items WHERE list_id = ? AND deleted = 0 AND done = 0'),
  };

  const settings = () => ({
    zip: getMeta('offers_zip') || '',
    retailers: (() => { try { return JSON.parse(getMeta('offers_retailers') || '[]'); } catch { return []; } })(),
  });
  const status = () => {
    try { return JSON.parse(getMeta('offers_status') || 'null'); } catch { return null; }
  };
  const setStatus = (ok, message) => setMeta('offers_status', JSON.stringify({ ok, message, at: Date.now() }));

  // ---------- Zugangsschlüssel von der marktguru-Webseite lesen
  async function fetchText(url) {
    const res = await fetch(url, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(TIMEOUT) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }
  function candidatesFrom(text) {
    const found = [];
    const add = (apiKey, clientKey) => { if (apiKey && !found.some((c) => c.apiKey === apiKey)) found.push({ apiKey, clientKey: clientKey || '' }); };
    // 1) eingebettete Konfiguration <script type="application/json">{"config":{"apiKey":..,"clientKey":..}}
    const jsonRe = /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = jsonRe.exec(text))) {
      try {
        const cfg = JSON.parse(m[1]);
        const c = cfg?.config || cfg;
        if (c?.apiKey) add(c.apiKey, c.clientKey);
      } catch { /* kein JSON */ }
    }
    // 2) Schlüssel im Skript-Code
    const clientKey = (/clientKey\s*["']?\s*[:=]\s*["']([^"']{10,})["']/i.exec(text) || [])[1];
    for (const re of [/x-apikey\s*["']?\s*[:=]\s*["']([^"']{10,})["']/gi, /apiKey\s*["']?\s*[:=]\s*["']([^"']{10,})["']/gi]) {
      while ((m = re.exec(text))) add(m[1], clientKey);
    }
    return found;
  }
  async function validate(keys) {
    const url = `${API}/offers/search?as=web&q=milch&limit=1&zipCode=${settings().zip || '10115'}`;
    try {
      const res = await fetch(url, { headers: apiHeaders(keys), signal: AbortSignal.timeout(TIMEOUT) });
      return res.ok;
    } catch { return false; }
  }
  function apiHeaders(keys) {
    const h = { accept: 'application/json', 'user-agent': BROWSER_HEADERS['user-agent'], 'x-apikey': keys.apiKey };
    if (keys.clientKey) h['x-clientkey'] = keys.clientKey;
    return h;
  }
  async function refreshKeys() {
    const html = await fetchText(`${WEB}/`);
    const cands = candidatesFrom(html);
    const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((x) => {
      let s = x[1];
      if (s.startsWith('//')) s = `https:${s}`;
      else if (s.startsWith('/')) s = `${WEB}${s}`;
      return s;
    }).filter((s) => s.startsWith('http')).slice(0, 20);
    for (const c of cands) if (await validate(c)) return saveKeys(c);
    for (const s of scripts) {
      try {
        for (const c of candidatesFrom(await fetchText(s))) if (await validate(c)) return saveKeys(c);
      } catch { /* Skript nicht ladbar */ }
    }
    throw new Error('Zugang zu marktguru nicht gefunden – vielleicht hat sich die Seite geändert.');
  }
  function saveKeys(k) {
    setMeta('mg_keys', JSON.stringify(k));
    return k;
  }
  function savedKeys() {
    try { return JSON.parse(getMeta('mg_keys') || 'null'); } catch { return null; }
  }

  // ---------- Suche
  const cache = new Map(); // Suchwort -> { at, results }
  async function search(term, zip) {
    const key = `${zip}|${term.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 3 * 3600 * 1000) return hit.results;
    let keys = savedKeys() || await refreshKeys();
    const url = () => `${API}/offers/search?${new URLSearchParams({ as: 'web', q: term, limit: '60', offset: '0', zipCode: zip })}`;
    let res = await fetch(url(), { headers: apiHeaders(keys), signal: AbortSignal.timeout(TIMEOUT) });
    if (res.status === 401 || res.status === 403) {
      keys = await refreshKeys();
      res = await fetch(url(), { headers: apiHeaders(keys), signal: AbortSignal.timeout(TIMEOUT) });
    }
    if (!res.ok) throw new Error(`marktguru antwortet mit Fehler ${res.status}`);
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    cache.set(key, { at: Date.now(), results });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return results;
  }

  function pick(results, term, retailers) {
    const now = Date.now();
    const soon = now + 3 * 24 * 3600 * 1000;
    const out = [];
    for (const o of results) {
      if (typeof o?.price !== 'number') continue;
      const retailer = retailerOf(o, retailers);
      if (!retailer) continue;
      const quality = matchQuality(o, term);
      if (!quality) continue;
      if (offTopic(o, term)) continue;
      const d = (o.validityDates || [])[0] || {};
      const from = d.from ? Date.parse(d.from) : 0;
      const to = d.to ? Date.parse(d.to) : 0;
      if (to && to < now) continue; // abgelaufen
      if (from && from > soon) continue; // erst in vielen Tagen
      out.push({
        retailer,
        price: o.price,
        oldPrice: typeof o.oldPrice === 'number' && o.oldPrice > o.price ? o.oldPrice : null,
        name: [o.brand?.name, o.product?.name].filter(Boolean).join(' ').slice(0, 120),
        desc: String(o.description || '').replace(/\s+/g, ' ').trim().slice(0, 160),
        from: d.from || null,
        to: d.to || null,
        quality,
      });
    }
    // Gibt es Treffer, bei denen das Wort für sich steht, zählen nur diese
    const best = out.some((x) => x.quality === 2) ? 2 : 1;
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i].quality < best) out.splice(i, 1);
      else delete out[i].quality;
    }
    // pro Markt nur das günstigste Angebot, insgesamt höchstens 6
    out.sort((a, b) => a.price - b.price);
    const seen = new Set();
    return out.filter((x) => (seen.has(x.retailer) ? false : seen.add(x.retailer))).slice(0, 6);
  }

  // ---------- Warteschlange: ein Punkt nach dem anderen, freundlich langsam
  const queue = new Set();
  let running = false;
  function enqueue(ids) {
    for (const id of ids) queue.add(id);
    if (!running) run();
  }
  async function run() {
    running = true;
    const changed = new Set();
    try {
      while (queue.size) {
        const id = queue.values().next().value;
        queue.delete(id);
        const { zip, retailers } = settings();
        const it = q.item.get(id);
        if (!it) continue;
        const active = it.offers && !it.list_deleted && !it.deleted && !it.done && /^\d{5}$/.test(zip) && retailers.length;
        const term = active ? searchTerm(it.title) : '';
        if (!active || term.length < 3) {
          if (q.get.get(id)) { q.del.run(id); changed.add(id); }
          continue;
        }
        try {
          const found = pick(await search(term, zip), term, retailers);
          const before = q.get.get(id)?.data || '[]';
          const after = JSON.stringify(found);
          q.set.run(id, term, after, Date.now());
          if (before !== after) changed.add(id);
          setStatus(true, 'Verbindung zu marktguru klappt');
        } catch (e) {
          setStatus(false, e.message || 'Fehler bei marktguru');
          console.error('Angebote:', e.message);
          break; // später erneut versuchen
        }
        if (changed.size >= 10) { onItemsChanged([...changed]); changed.clear(); }
        await new Promise((r) => setTimeout(r, 800));
      }
    } finally {
      running = false;
      if (changed.size) onItemsChanged([...changed]);
    }
  }

  // Einmal am Tag ab 6 Uhr alle offenen Punkte neu prüfen (Prospekte wechseln)
  function dailyCheck() {
    const d = new Date();
    const today = d.toISOString().slice(0, 10);
    if (d.getHours() >= 6 && getMeta('offers_daily') !== today) {
      setMeta('offers_daily', today);
      cache.clear();
      enqueue(q.openItems.all().map((x) => x.id));
    }
  }
  setInterval(dailyCheck, 10 * 60 * 1000).unref();
  setTimeout(dailyCheck, 15000).unref();

  return {
    RETAILERS,
    settings,
    status,
    forItem: (id) => { try { return JSON.parse(q.get.get(id)?.data || '[]'); } catch { return []; } },
    checkItems: (ids) => enqueue(ids),
    checkList: (listId) => enqueue(q.itemsOfList.all(listId).map((x) => x.id)),
    checkAll: () => { cache.clear(); enqueue(q.openItems.all().map((x) => x.id)); },
    save(zip, retailers) {
      setMeta('offers_zip', zip);
      setMeta('offers_retailers', JSON.stringify(retailers));
    },
    async test() {
      const { zip } = settings();
      try {
        setMeta('mg_keys', 'null');
        cache.clear();
        const results = await search('Milch', /^\d{5}$/.test(zip) ? zip : '10115');
        setStatus(true, `Verbindung klappt – ${results.length} ${results.length === 1 ? "Angebot" : "Angebote"} für „Milch“ gefunden`);
      } catch (e) {
        setStatus(false, e.message || 'Fehler bei marktguru');
      }
      return status();
    },
    // für Tests
    _searchTerm: searchTerm,
    _matches: matches,
  };
}

module.exports = { createOffers, searchTerm, matches, matchQuality, offTopic, RETAILERS };
