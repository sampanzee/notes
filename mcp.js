'use strict';
/*
 * Zugang für Sprachassistenten (Claude, Gemini, …) über das Model Context Protocol (MCP).
 * - Anmeldung nach OAuth 2.1 mit automatischer Registrierung (DCR) und PKCE,
 *   so wie Claude und andere MCP-Programme es erwarten.
 * - Werkzeuge: Listen anzeigen, Punkte hinzufügen, Liste vorlesen, Punkte abhaken.
 * Anmelden kann sich nur, wer ein Notes-Konto hat; jede Verbindung sieht nur die Listen dieser Person.
 */
const crypto = require('node:crypto');

const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const ACCESS_TTL = 30 * 24 * 3600 * 1000;   // 30 Tage
const REFRESH_TTL = 365 * 24 * 3600 * 1000; // 1 Jahr
const CODE_TTL = 5 * 60 * 1000;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rnd = (n = 32) => crypto.randomBytes(n).toString('base64url');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function createMcp(ctx) {
  const { db, version, checkPw, findUserByName, runOps, listsFor, itemsOf, newId, loginDelay } = ctx;

  db.exec(`
CREATE TABLE IF NOT EXISTS oauth_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_codes (code TEXT PRIMARY KEY, client_id TEXT NOT NULL, user_id INTEGER NOT NULL, redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_tokens (token TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL, expires INTEGER NOT NULL, created INTEGER NOT NULL, last_used INTEGER);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_user ON oauth_tokens(user_id);
`);
  const q = {
    client: db.prepare('SELECT * FROM oauth_clients WHERE id = ?'),
    addClient: db.prepare('INSERT INTO oauth_clients(id, name, redirect_uris, created) VALUES(?, ?, ?, ?)'),
    addCode: db.prepare('INSERT INTO oauth_codes(code, client_id, user_id, redirect_uri, challenge, expires) VALUES(?, ?, ?, ?, ?, ?)'),
    code: db.prepare('SELECT * FROM oauth_codes WHERE code = ?'),
    delCode: db.prepare('DELETE FROM oauth_codes WHERE code = ?'),
    oldCodes: db.prepare('DELETE FROM oauth_codes WHERE expires < ?'),
    addToken: db.prepare('INSERT INTO oauth_tokens(token, kind, user_id, client_id, expires, created) VALUES(?, ?, ?, ?, ?, ?)'),
    token: db.prepare('SELECT t.*, u.name AS user_name FROM oauth_tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?'),
    delToken: db.prepare('DELETE FROM oauth_tokens WHERE token = ?'),
    useToken: db.prepare('UPDATE oauth_tokens SET last_used = ? WHERE token = ?'),
    oldTokens: db.prepare('DELETE FROM oauth_tokens WHERE expires < ?'),
    connections: db.prepare(`SELECT c.id, c.name, MIN(t.created) AS since, MAX(t.last_used) AS last_used
      FROM oauth_tokens t JOIN oauth_clients c ON c.id = t.client_id WHERE t.user_id = ? GROUP BY c.id ORDER BY since`),
    revoke: db.prepare('DELETE FROM oauth_tokens WHERE user_id = ? AND client_id = ?'),
  };
  setInterval(() => { q.oldCodes.run(Date.now()); q.oldTokens.run(Date.now()); }, 3600 * 1000).unref();

  const base = (req) => {
    if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
    const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
    return `${proto}://${host}`;
  };

  // ---------- kleine Helfer für HTTP
  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...headers });
    res.end(JSON.stringify(body));
  };
  const oauthError = (res, status, error, description) => json(res, status, { error, error_description: description });
  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 256 * 1024) { reject(new Error('zu groß')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const type = String(req.headers['content-type'] || '');
      if (type.includes('application/json')) { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } return; }
      resolve(Object.fromEntries(new URLSearchParams(raw)));
    });
    req.on('error', reject);
  });
  const okRedirect = (u) => {
    try {
      const x = new URL(u);
      if (x.hash) return false;
      if (x.protocol === 'https:') return true;
      return x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname); // z. B. Claude Code am Computer
    } catch { return false; }
  };

  // ---------- Metadaten (damit Claude/Gemini wissen, wo die Anmeldung ist)
  function protectedResource(req, res) {
    const b = base(req);
    json(res, 200, { resource: `${b}/mcp`, authorization_servers: [b], bearer_methods_supported: ['header'], resource_name: 'Notes' });
  }
  function authServer(req, res) {
    const b = base(req);
    json(res, 200, {
      issuer: b,
      authorization_endpoint: `${b}/oauth/authorize`,
      token_endpoint: `${b}/oauth/token`,
      registration_endpoint: `${b}/oauth/register`,
      revocation_endpoint: `${b}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      scopes_supported: ['notes'],
      client_id_metadata_document_supported: false,
    });
  }

  // ---------- Automatische Registrierung (DCR)
  async function register(req, res) {
    const body = await readBody(req);
    const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
    if (!uris.length || !uris.every(okRedirect)) return oauthError(res, 400, 'invalid_redirect_uri', 'Ungültige Rücksprung-Adresse');
    const id = `notes_${rnd(18)}`;
    const name = String(body.client_name || 'Assistent').slice(0, 80);
    q.addClient.run(id, name, JSON.stringify(uris), Date.now());
    json(res, 201, {
      client_id: id, client_name: name, redirect_uris: uris, client_id_issued_at: Math.floor(Date.now() / 1000),
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
    });
  }

  // ---------- Anmeldeseite
  function authPage(res, p, error = '') {
    const client = q.client.get(p.client_id);
    const appName = client ? client.name : 'Assistent';
    const hidden = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource', 'response_type']
      .map((k) => `<input type="hidden" name="${k}" value="${esc(p[k] || '')}">`).join('');
    res.writeHead(error ? 401 : 200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http://localhost:* http://127.0.0.1:*",
    });
    res.end(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Notes verbinden</title><style>
:root{--bg:#f5f3ee;--card:#fff;--text:#1c2026;--muted:#6f7480;--line:#e6e2d9;--c:#2e9a6a}
@media (prefers-color-scheme:dark){:root{--bg:#141619;--card:#1e2125;--text:#eceef1;--muted:#9aa1ab;--line:#2d3137}}
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:16px}
.card{background:var(--card);border-radius:20px;padding:26px 22px;max-width:380px;width:100%;box-shadow:0 8px 30px rgba(0,0,0,.08)}
.logo{width:52px;height:52px;border-radius:16px;background:var(--text);color:var(--bg);display:grid;place-items:center;font-size:28px;font-weight:800;margin-bottom:14px}
h1{font-size:22px;margin:0 0 6px}p{margin:0 0 16px;color:var(--muted)}ul{margin:0 0 18px;padding-left:20px;color:var(--muted)}
input[type=text],input[type=password]{width:100%;height:50px;border-radius:12px;border:1.5px solid var(--line);background:var(--bg);color:var(--text);padding:0 14px;font:inherit;margin-bottom:10px}
button{width:100%;height:50px;border:0;border-radius:12px;background:var(--c);color:#fff;font:inherit;font-weight:700;cursor:pointer;margin-top:6px}
.err{color:#d4483b;font-weight:600}</style></head><body><main class="card">
<div class="logo">✓</div>
<h1>${esc(appName)} mit Notes verbinden</h1>
<p>${esc(appName)} darf danach mit deinem Konto:</p>
<ul><li>deine Listen sehen</li><li>Punkte hinzufügen und abhaken</li></ul>
${error ? `<p class="err">${esc(error)}</p>` : ''}
<form method="post" action="/oauth/authorize">${hidden}
<input type="text" name="name" placeholder="Name in Notes" autocomplete="username" autocapitalize="words" required>
<input type="password" name="password" placeholder="Passwort" autocomplete="current-password" required>
<button type="submit">Anmelden und erlauben</button></form>
</main></body></html>`);
  }

  function checkAuthParams(p) {
    const client = q.client.get(String(p.client_id || ''));
    if (!client) return 'Unbekannte App – bitte die Verbindung neu einrichten.';
    if (!JSON.parse(client.redirect_uris).includes(String(p.redirect_uri || ''))) return 'Rücksprung-Adresse passt nicht.';
    if (p.response_type !== 'code') return 'Nicht unterstützt.';
    if (p.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(String(p.code_challenge || ''))) return 'Sicherheitsprüfung (PKCE) fehlt.';
    return null;
  }

  async function authorize(req, res, url) {
    if (req.method === 'GET') {
      const p = Object.fromEntries(url.searchParams);
      const bad = checkAuthParams(p);
      if (bad) { res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(bad); }
      return authPage(res, p);
    }
    const p = await readBody(req);
    const bad = checkAuthParams(p);
    if (bad) { res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(bad); }
    const user = findUserByName(String(p.name || '').trim());
    if (!user || !checkPw(String(p.password || ''), user.pw)) {
      await loginDelay();
      return authPage(res, p, 'Name oder Passwort stimmt nicht.');
    }
    const code = rnd(32);
    q.addCode.run(sha(code), p.client_id, user.id, p.redirect_uri, p.code_challenge, Date.now() + CODE_TTL);
    const to = new URL(p.redirect_uri);
    to.searchParams.set('code', code);
    if (p.state) to.searchParams.set('state', p.state);
    to.searchParams.set('iss', base(req));
    res.writeHead(302, { Location: to.toString(), 'Cache-Control': 'no-store' });
    res.end();
  }

  function issueTokens(userId, clientId) {
    const access = rnd(32);
    const refresh = rnd(32);
    const now = Date.now();
    q.addToken.run(sha(access), 'access', userId, clientId, now + ACCESS_TTL, now);
    q.addToken.run(sha(refresh), 'refresh', userId, clientId, now + REFRESH_TTL, now);
    return { access_token: access, token_type: 'Bearer', expires_in: Math.floor(ACCESS_TTL / 1000), refresh_token: refresh, scope: 'notes' };
  }

  async function token(req, res) {
    const p = await readBody(req);
    let clientId = String(p.client_id || '');
    const basic = String(req.headers.authorization || '');
    if (!clientId && basic.startsWith('Basic ')) clientId = decodeURIComponent(Buffer.from(basic.slice(6), 'base64').toString().split(':')[0]);
    if (p.grant_type === 'authorization_code') {
      const row = q.code.get(sha(String(p.code || '')));
      if (row) q.delCode.run(row.code); // nur einmal verwendbar
      if (!row || row.expires < Date.now()) return oauthError(res, 400, 'invalid_grant', 'Code ungültig oder abgelaufen');
      if (row.client_id !== clientId || row.redirect_uri !== String(p.redirect_uri || '')) return oauthError(res, 400, 'invalid_grant', 'Code passt nicht zur App');
      const verifier = String(p.code_verifier || '');
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
      if (!verifier || challenge !== row.challenge) return oauthError(res, 400, 'invalid_grant', 'PKCE-Prüfung fehlgeschlagen');
      return json(res, 200, issueTokens(row.user_id, row.client_id));
    }
    if (p.grant_type === 'refresh_token') {
      const row = q.token.get(sha(String(p.refresh_token || '')));
      if (!row || row.kind !== 'refresh' || row.expires < Date.now()) return oauthError(res, 400, 'invalid_grant', 'Bitte neu verbinden');
      if (clientId && clientId !== row.client_id) return oauthError(res, 400, 'invalid_grant', 'Falsche App');
      q.delToken.run(row.token); // Erneuerungsschlüssel wird gewechselt
      return json(res, 200, issueTokens(row.user_id, row.client_id));
    }
    return oauthError(res, 400, 'unsupported_grant_type', 'Nicht unterstützt');
  }

  async function revokeToken(req, res) {
    const p = await readBody(req);
    if (p.token) q.delToken.run(sha(String(p.token)));
    res.writeHead(200); res.end();
  }

  // ---------- MCP-Werkzeuge
  const TOOLS = [
    {
      name: 'list_lists',
      title: 'Listen anzeigen',
      description: 'Zeigt alle Listen in Notes (z. B. Einkaufsliste, Aufgaben) mit der Zahl offener Punkte. Nutze das, wenn unklar ist, welche Liste gemeint ist.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'add_items',
      title: 'Punkte hinzufügen',
      description: 'Fügt einen oder mehrere Punkte zu einer Notes-Liste hinzu, z. B. „Milch“ und „Butter“ auf die Einkaufsliste. Jeder Artikel als eigener Eintrag in items. Ohne Angabe von list wird die Einkaufsliste genommen. Schon erledigte gleichnamige Punkte werden wieder geöffnet statt doppelt angelegt.',
      inputSchema: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 50, description: 'Die Punkte, z. B. ["Milch", "2x Butter"]' },
          list: { type: 'string', description: 'Name der Liste, z. B. „Einkaufsliste“. Optional; Standard ist die Einkaufsliste.' },
        },
        required: ['items'],
        additionalProperties: false,
      },
    },
    {
      name: 'get_list',
      title: 'Liste vorlesen',
      description: 'Liefert die offenen Punkte einer Notes-Liste (Standard: Einkaufsliste), inkl. Unteraufgaben, Fälligkeit und aktuellen Angeboten.',
      inputSchema: {
        type: 'object',
        properties: { list: { type: 'string', description: 'Name der Liste. Optional; Standard ist die Einkaufsliste.' } },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'check_off_items',
      title: 'Punkte abhaken',
      description: 'Hakt Punkte in einer Notes-Liste als erledigt ab, z. B. „Milch“. Der Name muss nicht exakt sein.',
      inputSchema: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 50 },
          list: { type: 'string', description: 'Name der Liste. Optional; Standard ist die Einkaufsliste.' },
        },
        required: ['items'],
        additionalProperties: false,
      },
    },
  ];

  const low = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

  function pickList(user, name) {
    const lists = listsFor(user.id);
    if (!lists.length) throw new Error('Es gibt noch keine Listen in Notes.');
    const n = low(name);
    if (n) {
      const exact = lists.find((l) => low(l.name) === n);
      if (exact) return exact;
      const part = lists.find((l) => low(l.name).includes(n) || n.includes(low(l.name)));
      if (part) return part;
      const word = lists.find((l) => n.split(' ').some((w) => w.length >= 4 && low(l.name).includes(w)));
      if (word) return word;
      throw new Error(`Keine Liste „${name}“ gefunden. Vorhanden: ${lists.map((l) => l.name).join(', ')}.`);
    }
    const shop = lists.find((l) => /einkauf|shopping|besorgen/.test(low(l.name)));
    if (shop) return shop;
    throw new Error(`Welche Liste? Vorhanden: ${lists.map((l) => l.name).join(', ')}.`);
  }

  const textResult = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });

  function callTool(user, name, args) {
    args = args && typeof args === 'object' ? args : {};
    try {
      if (name === 'list_lists') {
        const lists = listsFor(user.id);
        if (!lists.length) return textResult('Es gibt noch keine Listen.');
        return textResult(lists.map((l) => `${l.emoji} ${l.name}: ${itemsOf(l.id).filter((i) => !i.done).length} offen`).join('\n'));
      }
      if (name === 'add_items') {
        const list = pickList(user, args.list);
        const titles = (Array.isArray(args.items) ? args.items : [args.items])
          .flatMap((x) => String(x || '').split(/\n/)).map((x) => x.trim()).filter(Boolean).slice(0, 50);
        if (!titles.length) return textResult('Keine Punkte angegeben.', true);
        const items = itemsOf(list.id);
        let pos = items.reduce((m, i) => Math.max(m, i.position || 0), 0);
        const ops = [];
        const added = [];
        const reopened = [];
        const already = [];
        for (const title of titles) {
          const same = (i) => i.title.toLowerCase() === title.toLowerCase();
          if (items.some((i) => !i.done && same(i)) || added.some((t) => t.toLowerCase() === title.toLowerCase())) { already.push(title); continue; }
          const done = items.find((i) => i.done && same(i));
          pos += 1;
          if (done) { ops.push({ kind: 'item.put', id: done.id, fields: { done: false, position: pos } }); reopened.push(title); continue; }
          ops.push({ kind: 'item.put', id: newId(), fields: { listId: list.id, title: title.slice(0, 500), position: pos } });
          added.push(title);
        }
        if (ops.length) runOps(user, ops);
        const parts = [];
        if (added.length || reopened.length) parts.push(`Auf „${list.name}“ gesetzt: ${[...added, ...reopened].join(', ')}.`);
        if (already.length) parts.push(`Stand schon drauf: ${already.join(', ')}.`);
        return textResult(parts.join(' '));
      }
      if (name === 'get_list') {
        const list = pickList(user, args.list);
        const open = itemsOf(list.id).filter((i) => !i.done).sort((a, b) => (a.position - b.position) || (a.created - b.created));
        if (!open.length) return textResult(`„${list.name}“ ist leer – alles erledigt.`);
        const lines = open.map((i) => {
          const extra = [];
          if (i.due) extra.push(`fällig ${i.due}`);
          if (i.steps && i.steps.length) extra.push(`${i.steps.filter((s) => s.done).length} von ${i.steps.length} Schritten`);
          if (i.offers && i.offers.length) extra.push(`Angebot: ${i.offers[0].retailer} ${i.offers[0].price.toFixed(2).replace('.', ',')} €`);
          if (i.note) extra.push(`Notiz: ${i.note.slice(0, 120)}`);
          return `- ${i.title}${extra.length ? ` (${extra.join('; ')})` : ''}`;
        });
        return textResult(`${list.emoji} ${list.name} – ${open.length} offen:\n${lines.join('\n')}`);
      }
      if (name === 'check_off_items') {
        const list = pickList(user, args.list);
        const open = itemsOf(list.id).filter((i) => !i.done);
        const ops = [];
        const doneNames = [];
        const missing = [];
        for (const t of (Array.isArray(args.items) ? args.items : [args.items]).map((x) => String(x || '').trim()).filter(Boolean)) {
          const n = low(t);
          const hit = open.find((i) => low(i.title) === n) || open.find((i) => low(i.title).includes(n) || n.includes(low(i.title)));
          if (!hit || ops.some((o) => o.id === hit.id)) { missing.push(t); continue; }
          ops.push({ kind: 'item.put', id: hit.id, fields: { done: true } });
          doneNames.push(hit.title);
        }
        if (ops.length) runOps(user, ops);
        const parts = [];
        if (doneNames.length) parts.push(`Abgehakt auf „${list.name}“: ${doneNames.join(', ')}.`);
        if (missing.length) parts.push(`Nicht gefunden: ${missing.join(', ')}.`);
        return textResult(parts.join(' '), !doneNames.length);
      }
      return null;
    } catch (e) {
      return textResult(e.message || 'Fehler', true);
    }
  }

  // ---------- MCP über Streamable HTTP (eine JSON-Antwort pro Anfrage)
  function unauthorized(req, res) {
    res.writeHead(401, {
      'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer resource_metadata="${base(req)}/.well-known/oauth-protected-resource"`,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'WWW-Authenticate',
    });
    res.end(JSON.stringify({ error: 'unauthorized' }));
  }

  function handleMessage(user, msg) {
    const isRequest = msg && msg.id !== undefined && msg.id !== null && typeof msg.method === 'string';
    if (!msg || typeof msg.method !== 'string') return msg && msg.id !== undefined ? { jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32600, message: 'Invalid Request' } } : null;
    if (!isRequest) return null; // Benachrichtigung, z. B. notifications/initialized
    const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
    switch (msg.method) {
      case 'initialize': {
        const wanted = msg.params && msg.params.protocolVersion;
        return ok({
          protocolVersion: PROTOCOL_VERSIONS.includes(wanted) ? wanted : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'notes', title: 'Notes', version },
          instructions: 'Notes ist die Listen-App der Familie. Wenn jemand etwas „auf die Einkaufsliste“ oder „auf die Liste“ setzen will, nutze add_items (jeder Artikel einzeln). Zum Vorlesen get_list, zum Abhaken check_off_items.',
        });
      }
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: TOOLS });
      case 'tools/call': {
        const p = msg.params || {};
        const r = callTool(user, p.name, p.arguments);
        return r ? ok(r) : fail(-32602, `Unbekanntes Werkzeug: ${p.name}`);
      }
      case 'resources/list': return ok({ resources: [] });
      case 'prompts/list': return ok({ prompts: [] });
      default: return fail(-32601, `Methode nicht gefunden: ${msg.method}`);
    }
  }

  async function mcp(req, res) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version', 'Access-Control-Max-Age': '86400',
      });
      return res.end();
    }
    const auth = String(req.headers.authorization || '');
    const row = auth.startsWith('Bearer ') ? q.token.get(sha(auth.slice(7).trim())) : null;
    if (!row || row.kind !== 'access' || row.expires < Date.now()) return unauthorized(req, res);
    if (!row.last_used || Date.now() - row.last_used > 60000) q.useToken.run(Date.now(), row.token);
    const user = { id: row.user_id, name: row.user_name };
    if (req.method === 'GET') { res.writeHead(405, { Allow: 'POST, DELETE' }); return res.end(); } // kein Dauer-Stream nötig
    if (req.method === 'DELETE') { res.writeHead(204); return res.end(); }
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
    const body = await readBody(req);
    const batch = Array.isArray(body);
    const answers = (batch ? body : [body]).map((m) => handleMessage(user, m)).filter(Boolean);
    if (!answers.length) { res.writeHead(202, { 'Access-Control-Allow-Origin': '*' }); return res.end(); }
    json(res, 200, batch ? answers : answers[0], { 'Mcp-Session-Id': String(req.headers['mcp-session-id'] || rnd(12)) });
  }

  // ---------- Router: liefert true, wenn die Anfrage hierher gehörte
  async function route(req, res, url) {
    const p = url.pathname;
    try {
      if (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp') { protectedResource(req, res); return true; }
      if (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/oauth-authorization-server/mcp' || p === '/.well-known/openid-configuration') { authServer(req, res); return true; }
      if (p === '/oauth/register' && req.method === 'POST') { await register(req, res); return true; }
      if (p === '/oauth/register' && req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST' }); res.end(); return true; }
      if (p === '/oauth/authorize') { await authorize(req, res, url); return true; }
      if (p === '/oauth/token' && req.method === 'POST') { await token(req, res); return true; }
      if (p === '/oauth/token' && req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'POST' }); res.end(); return true; }
      if (p === '/oauth/revoke' && req.method === 'POST') { await revokeToken(req, res); return true; }
      if (p === '/mcp' || p === '/mcp/') { await mcp(req, res); return true; }
    } catch (e) {
      console.error('MCP/OAuth:', e);
      if (!res.headersSent) json(res, 500, { error: 'server_error' });
      return true;
    }
    return false;
  }

  return {
    route,
    connections: (userId) => q.connections.all(userId).map((c) => ({ id: c.id, name: c.name, since: c.since, lastUsed: c.last_used })),
    revoke: (userId, clientId) => q.revoke.run(userId, clientId),
  };
}

module.exports = { createMcp };
