'use strict';
/* Notes – App-Logik. Alles läuft lokal zuerst (offline), Änderungen gehen über eine Warteschlange zum Server. */

// ---------------------------------------------------------------- Grundlagen
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};

const COLORS = {
  tomato: '#e0533d', orange: '#e8862a', green: '#2e9a6a', teal: '#18929e',
  blue: '#3d6fd6', violet: '#7b5bd6', pink: '#d24f7d', slate: '#5d6877',
};
const EMOJIS = ['🛒', '✅', '📝', '🎁', '🏝️', '🏠', '🧺', '💊', '🎄', '🎂', '📚', '🧸',
  '🔧', '🌱', '🍳', '✈️', '🚗', '💡', '🎉', '🐾', '💼', '🏃', '🎨', '❤️'];
const SORTS = {
  added: 'Wie hinzugefügt',
  newest: 'Neueste zuerst',
  alpha: 'Alphabetisch (A–Z)',
  due: 'Nach Fälligkeit',
  aisle: 'Nach Abteilungen (Supermarkt)',
};
const THEMES = { auto: 'Automatisch', light: 'Hell', dark: 'Dunkel' };

// Was ist neu? Neueste Version immer oben. Die oberste Versionsnummer muss zu package.json passen.
const CHANGELOG = [
  {
    version: '1.7.0',
    items: [
      ['🎙️', 'Per Sprache auf die Liste: Notes lässt sich mit Claude (und hoffentlich bald Gemini) verbinden. Dann reicht „Setz Milch und Butter auf die Einkaufsliste“.'],
      ['⚙️', 'Die Adresse zum Verbinden und alle verbundenen Assistenten findest du unter Einstellungen → Sprachassistent.'],
    ],
  },
  {
    version: '1.6.0',
    items: [
      ['🥦', 'Einkaufsliste nach Abteilungen: Drei-Punkte-Menü → Sortieren → „Nach Abteilungen“. Obst & Gemüse, Milchprodukte, Getränke usw. stehen dann zusammen – in der Reihenfolge, in der man meist durch den Laden geht.'],
      ['✏️', 'Landet etwas in der falschen Abteilung, tippe den Punkt an und ändere die Abteilung. Notes merkt sich das für die ganze Familie.'],
      ['🏷️', 'Angebote sind genauer: Bei „Milch“ kommt keine Buttermilch mehr, bei „Paprika“ keine Paprika-Chips.'],
    ],
  },
  {
    version: '1.5.0',
    items: [
      ['🏷️', 'Angebotscheck: Notes schaut bei deinen Supermärkten nach, ob etwas von deiner Liste gerade im Prospekt ist – z. B. „Kaufland 0,99 €“ direkt neben dem Punkt.'],
      ['⚙️', 'So geht’s: Unter Einstellungen → Angebote Postleitzahl und Märkte wählen, dann in der Liste im Drei-Punkte-Menü „Angebote prüfen“ einschalten.'],
    ],
  },
  {
    version: '1.4.0',
    items: [
      ['☑️', 'Unteraufgaben: Punkt antippen und direkt unter dem Titel einzelne Schritte hinzufügen und abhaken – wie bei To Do. In der Liste siehst du dann z. B. „1 von 3“.'],
      ['📅', 'Das Fälligkeitsdatum steht in der Detailansicht jetzt weiter unten.'],
    ],
  },
  {
    version: '1.3.2',
    items: [
      ['🎨', 'Die Leisten oben und unten am Handy passen sich jetzt der Farbe der App an – dunkel im Dunkel-Modus, hell im Hell-Modus. Falls sie noch nicht passen: App einmal neu installieren.'],
    ],
  },
  {
    version: '1.3.0',
    items: [
      ['✋', 'Du kannst deine Listen jetzt selbst sortieren: Liste in der Übersicht kurz gedrückt halten und an die gewünschte Stelle ziehen. Jede Person hat ihre eigene Reihenfolge.'],
      ['🎉', 'Nach einem Update siehst du hier kurz, was neu ist. Unter Einstellungen → „Was ist neu?“ kannst du es jederzeit wieder aufrufen.'],
    ],
  },
  {
    version: '1.2.0',
    items: [
      ['🔄', 'Neue Versionen kommen jetzt automatisch. Die App lädt sie selbst oder zeigt unten „Neue Version verfügbar“.'],
    ],
  },
  {
    version: '1.1.1',
    items: [
      ['🧈', 'Abhaken ohne Ruckeln: Erledigte Punkte gleiten jetzt sanft aus der Liste.'],
    ],
  },
  {
    version: '1.1.0',
    items: [
      ['🌗', 'Hell, Dunkel oder Automatisch – umschaltbar oben neben deinem Buchstaben oder in den Einstellungen.'],
      ['↕️', 'Punkte in einer Liste sortieren: wie hinzugefügt, neueste zuerst, alphabetisch oder nach Fälligkeit (Drei-Punkte-Menü).'],
      ['📷', 'Fotos an Punkten: Punkt antippen und ein Foto aufnehmen oder aus der Galerie wählen – klappt auch ohne Netz.'],
    ],
  },
];
function cmpVersion(a, b) {
  const pa = String(a || '0').split('.').map(Number);
  const pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
  return 0;
}
const SUGGESTIONS = [
  { name: 'Einkaufsliste', emoji: '🛒', color: 'green' },
  { name: 'Meine Aufgaben', emoji: '✅', color: 'blue' },
  { name: 'Geschenkideen', emoji: '🎁', color: 'pink' },
  { name: 'Urlaubsziele', emoji: '🏝️', color: 'teal' },
];

const I = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.9" fill="currentColor"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/><circle cx="19" cy="12" r="1.9" fill="currentColor"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  users: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.3" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M3 19c.6-3.2 3-5 6-5s5.4 1.8 6 5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M15.5 5.6a3.2 3.2 0 010 5.8M18 14.4c1.6.7 2.7 2.2 3 4.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M3.5 10h17M8 3v4M16 3v4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14M5 11h14M5 16h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 12.2c.1 1 .9 1.8 1.9 1.8h5.4c1 0 1.8-.8 1.9-1.8L17.5 7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  cloudOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 18.5h9.8a3.7 3.7 0 00.6-7.4A5.6 5.6 0 007.4 9.5 4.5 4.5 0 007.5 18.5z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M4 4l16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  auto: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 3.5a8.5 8.5 0 010 17z" fill="currentColor"/></svg>',
  camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5c0-1.1.9-2 2-2h1.8l1.5-2h5.4l1.5 2H18c1.1 0 2 .9 2 2V17c0 1.1-.9 2-2 2H6c-1.1 0-2-.9-2-2z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="12.7" r="3.3" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>',
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="9" cy="9.5" r="1.7" fill="currentColor"/><path d="M4 17l4.8-4.5 3.4 3 3-2.6L20 17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  sort: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  steps: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="7" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="5.5" cy="17" r="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 7h10M10 17h10" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// ---------------------------------------------------------------- Zustand
let me = null;           // { id, name, isAdmin }
let S = null;            // { rev, users, lists: {id: list}, items: {id: item} }
let outbox = [];         // noch nicht übertragene Änderungen
const inflight = new Set();
let online = navigator.onLine;
let authed = false;      // Server hat Anmeldung bestätigt (oder offline mit gespeicherten Daten)
let es = null;           // EventSource
const recentlyDone = new Map(); // id -> Zeitpunkt, damit abgehakte Punkte kurz sichtbar bleiben
const collapsing = new Set();    // abgehakte Punkte, die gerade zusammenklappen
const seenItems = new Set();     // schon angezeigte Punkte (nur neue bekommen die Einblend-Animation)
let seenView = '';
const LINGER_MS = 700;
let prefs = loadJSON('notes.prefs', { showDone: {} });
if (!prefs.showDone) prefs.showDone = {};
if (!THEMES[prefs.theme]) prefs.theme = 'auto';
const pendingPhotos = new Map(); // Foto-ID -> { itemId, blob } – noch nicht hochgeladen
const localUrls = new Map();     // Foto-ID -> lokale Vorschau-Adresse

// Kleiner Speicher für Fotos, die noch hochgeladen werden müssen (überlebt Neustart der App)
const photoStore = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open('notes', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'photoId' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction('photos', mode);
      const req = fn(t.objectStore('photos'));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
    });
  };
  return {
    put: (v) => run('readwrite', (st) => st.put(v)),
    del: (k) => run('readwrite', (st) => st.delete(k)),
    all: () => run('readonly', (st) => st.getAll()),
  };
})();

const photoSrc = (id) => localUrls.get(id) || `/api/photos/${id}`;

function loadJSON(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Speicher voll oder gesperrt */ }
}
const stateKey = () => `notes.state.${me.id}`;
const outboxKey = () => `notes.outbox.${me.id}`;
function saveState() { saveJSON(stateKey(), S); }
function saveOutbox() { saveJSON(outboxKey(), outbox); }
function savePrefs() { saveJSON('notes.prefs', prefs); }
function loadUserData() {
  S = loadJSON(stateKey(), null) || { rev: 0, users: [], lists: {}, items: {} };
  outbox = loadJSON(outboxKey(), []);
}

// ---------------------------------------------------------------- Server
async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    const err = new Error('Keine Verbindung');
    err.offline = true;
    throw err;
  }
  let data = {};
  try { data = await res.json(); } catch { /* leer */ }
  if (!res.ok) {
    const err = new Error(data.error || `Fehler ${res.status}`);
    err.status = res.status;
    if (res.status >= 502 && res.status <= 504) err.offline = true; // Proxy erreicht Server nicht
    throw err;
  }
  return data;
}

function setOnline(v) {
  if (online === v) return;
  online = v;
  renderStatus();
}

function handleError(e) {
  if (e.offline) { setOnline(false); return; }
  if (e.status === 401) { authed = false; showAuth('login'); return; }
  toast(e.message || 'Etwas ist schiefgelaufen');
}

// ---------------------------------------------------------------- Änderungen (lokal zuerst)
function applyLocal(op) {
  const t = op.ts || Date.now();
  switch (op.kind) {
    case 'list.put': {
      const l = S.lists[op.id];
      if (!l) {
        S.lists[op.id] = {
          id: op.id, ownerId: me.id, name: op.name || 'Neue Liste', emoji: op.emoji || '📝',
          color: op.color || 'blue', created: t, sharedWith: [],
        };
      } else if (l.ownerId === me.id) {
        if (op.name !== undefined && op.name.trim()) l.name = op.name.trim();
        if (op.emoji !== undefined && op.emoji) l.emoji = op.emoji;
        if (op.color !== undefined && COLORS[op.color]) l.color = op.color;
      }
      break;
    }
    case 'list.delete': {
      delete S.lists[op.id];
      for (const id in S.items) if (S.items[id].listId === op.id) delete S.items[id];
      break;
    }
    case 'list.share': {
      const l = S.lists[op.id];
      if (l && l.ownerId === me.id) l.sharedWith = op.userIds.slice();
      break;
    }
    case 'list.order': {
      op.ids.forEach((id, i) => { if (S.lists[id]) S.lists[id].order = i; });
      break;
    }
    case 'user.seen': {
      me.seenVersion = op.version;
      saveJSON('notes.me', me);
      break;
    }
    case 'aisle.set': {
      if (!S.aisleWords) S.aisleWords = {};
      S.aisleWords[op.word] = op.aisle;
      break;
    }
    case 'aisle.order': {
      S.aisleOrder = op.aisles.slice();
      break;
    }
    case 'list.offers': {
      if (S.lists[op.id]) S.lists[op.id].offers = !!op.on;
      break;
    }
    case 'list.sort': {
      if (S.lists[op.id] && SORTS[op.sort]) S.lists[op.id].sort = op.sort;
      break;
    }
    case 'item.restore': {
      if (!S.items[op.id] && op.snapshot && S.lists[op.snapshot.listId]) S.items[op.id] = { ...op.snapshot };
      break;
    }
    case 'photo.delete': {
      for (const id in S.items) {
        const it = S.items[id];
        if (it.photos && it.photos.includes(op.id)) it.photos = it.photos.filter((x) => x !== op.id);
      }
      if (pendingPhotos.has(op.id)) { pendingPhotos.delete(op.id); photoStore.del(op.id).catch(() => {}); }
      break;
    }
    case 'list.clearDone': {
      for (const id in S.items) if (S.items[id].listId === op.id && S.items[id].done) delete S.items[id];
      break;
    }
    case 'item.put': {
      const f = op.fields || {};
      const it = S.items[op.id];
      if (!it) {
        if (!S.lists[f.listId]) break;
        S.items[op.id] = {
          id: op.id, listId: f.listId, title: f.title || '', done: !!f.done, doneAt: f.done ? t : null,
          note: f.note || '', due: f.due || null, position: f.position || 0, createdBy: me.id, created: t, updated: t,
          photos: [],
          steps: [],
        };
      } else {
        if (f.title !== undefined && f.title.trim()) it.title = f.title.trim();
        if (f.note !== undefined) it.note = f.note;
        if (f.due !== undefined) it.due = f.due || null;
        if (f.position !== undefined) it.position = f.position;
        if (f.listId !== undefined && S.lists[f.listId]) it.listId = f.listId;
        if (f.done !== undefined) {
          if (f.done && !it.done) it.doneAt = t;
          if (!f.done) it.doneAt = null;
          it.done = !!f.done;
        }
        it.updated = t;
      }
      break;
    }
    case 'item.delete': {
      delete S.items[op.id];
      break;
    }
    case 'step.put': {
      const f = op.fields || {};
      let owner = null;
      let st = null;
      for (const id in S.items) {
        const s0 = (S.items[id].steps || []).find((x) => x.id === op.id);
        if (s0) { owner = S.items[id]; st = s0; break; }
      }
      if (!st) {
        owner = S.items[op.itemId];
        if (!owner || !(f.title || '').trim()) break;
        owner.steps = [...(owner.steps || []), { id: op.id, title: f.title.trim(), done: !!f.done, position: f.position || 0 }];
      } else {
        if (f.title !== undefined && f.title.trim()) st.title = f.title.trim();
        if (f.done !== undefined) st.done = !!f.done;
        if (f.position !== undefined) st.position = f.position;
      }
      break;
    }
    case 'step.delete': {
      for (const id in S.items) {
        const it = S.items[id];
        if (it.steps && it.steps.some((x) => x.id === op.id)) it.steps = it.steps.filter((x) => x.id !== op.id);
      }
      break;
    }
    default:
  }
}

function enqueue(op) {
  const last = outbox[outbox.length - 1];
  if (op.kind === 'item.put' && last && last.kind === 'item.put' && last.id === op.id && !inflight.has(last.opId)) {
    Object.assign(last.fields, op.fields); // Tippen zusammenfassen
  } else {
    outbox.push(op);
  }
  saveOutbox();
}

function change(op) {
  op.opId = newId();
  op.ts = Date.now();
  applyLocal(op);
  enqueue(op);
  saveState();
  renderAll();
  flushSoon();
}

let flushTimer = null;
function flushSoon() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => flush(), 60);
}

let flushing = null;
function flush() {
  if (flushing) return flushing;
  if (!outbox.length || !authed) return Promise.resolve();
  flushing = (async () => {
    while (outbox.length) {
      const batch = outbox.slice(0, 200);
      batch.forEach((o) => inflight.add(o.opId));
      try {
        await api('POST', '/api/ops', { ops: batch.map(({ ts, snapshot, ...rest }) => rest) });
        const sent = new Set(batch.map((o) => o.opId));
        outbox = outbox.filter((o) => !sent.has(o.opId));
        saveOutbox();
        setOnline(true);
      } catch (e) {
        handleError(e);
        break;
      } finally {
        batch.forEach((o) => inflight.delete(o.opId));
      }
    }
  })();
  return flushing.finally(() => { flushing = null; renderStatus(); });
}

let syncing = false;
let syncAgain = false;
async function sync() {
  if (!authed) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    await flush();
    await uploadPhotos();
    const d = await api('GET', `/api/sync?since=${S.rev || 0}`);
    mergeSync(d);
    setOnline(true);
  } catch (e) {
    handleError(e);
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; sync(); }
  }
}

function mergeSync(d) {
  me = d.me;
  saveJSON('notes.me', me);
  S.users = d.users;
  S.aisleWords = d.aisleWords || {};
  S.aisleOrder = d.aisleOrder || null;
  const lists = {};
  for (const l of d.lists) lists[l.id] = l;
  S.lists = lists;
  if (d.full) S.items = {};
  for (const it of d.items) {
    if (it.deleted) delete S.items[it.id];
    else S.items[it.id] = it;
  }
  S.rev = d.rev;
  for (const op of outbox) applyLocal(op); // eigene, noch offene Änderungen bleiben sichtbar
  reapplyPendingPhotos();
  for (const id in S.items) if (!S.lists[S.items[id].listId]) delete S.items[id];
  saveState();
  renderAll();
  maybeShowChangelog();
  loadOfferSettings();
}

// ---------------------------------------------------------------- Was ist neu?
let changelogChecked = false;
function maybeShowChangelog() {
  if (changelogChecked) return;
  changelogChecked = true;
  if (cmpVersion(CHANGELOG[0].version, me.seenVersion) <= 0) return;
  setTimeout(() => {
    if (!$('#sheet').hidden) { changelogChecked = false; return; } // später nochmal versuchen
    showChangelog(false);
  }, 500);
}
function showChangelog(all) {
  const entries = all ? CHANGELOG : CHANGELOG.filter((e) => cmpVersion(e.version, me.seenVersion) > 0);
  if (!entries.length) return;
  openSheet(`
    <div class="cl-head"><span class="cl-emoji">✨</span><h2>Neu in Notes</h2></div>
    ${entries.map((e, i) => `
      <section class="cl-ver">
        ${entries.length > 1 || all ? `<div class="cl-label">${i === 0 ? 'Aktuell' : 'Davor'} · Version ${esc(e.version.replace(/\.0$/, ''))}</div>` : ''}
        <ul class="cl-list">${e.items.map(([icon, text]) => `<li><span class="cl-icon">${icon}</span><span>${esc(text)}</span></li>`).join('')}</ul>
      </section>`).join('')}
    <button class="btn primary wide" data-x="ok">Alles klar</button>`, (sheet) => {
    const done = () => {
      closeSheet();
      if (cmpVersion(CHANGELOG[0].version, me.seenVersion) > 0) change({ kind: 'user.seen', version: CHANGELOG[0].version });
    };
    sheet.querySelector('[data-x="ok"]').onclick = done;
    sheet.querySelector('.sheet-backdrop').onclick = done;
  });
}

function reapplyPendingPhotos() {
  for (const [pid, p] of pendingPhotos) {
    const it = S.items[p.itemId];
    if (!it) continue;
    if (!it.photos) it.photos = [];
    if (!it.photos.includes(pid)) it.photos.push(pid);
  }
}

async function loadPendingPhotos() {
  try {
    const all = await photoStore.all();
    for (const rec of all) {
      if (rec.userId !== me.id) continue;
      pendingPhotos.set(rec.photoId, { itemId: rec.itemId, blob: rec.blob });
      if (!localUrls.has(rec.photoId)) localUrls.set(rec.photoId, URL.createObjectURL(rec.blob));
    }
    reapplyPendingPhotos();
  } catch { /* kein IndexedDB verfügbar */ }
}

let uploading = null;
function uploadPhotos() {
  if (uploading) return uploading;
  if (!pendingPhotos.size || !authed) return Promise.resolve();
  uploading = (async () => {
    for (const [pid, p] of [...pendingPhotos]) {
      let res;
      try {
        res = await fetch(`/api/photos/${pid}?item=${encodeURIComponent(p.itemId)}`, {
          method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'image/jpeg' }, body: p.blob,
        });
      } catch { setOnline(false); break; }
      if (res.status === 401) { authed = false; showAuth('login'); break; }
      const pendingItemOp = outbox.some((o) => o.id === p.itemId);
      const drop = res.ok || res.status === 410 || res.status === 400 || res.status === 413
        || (res.status === 404 && !S.items[p.itemId] && !pendingItemOp);
      if (drop) {
        pendingPhotos.delete(pid);
        try { await photoStore.del(pid); } catch { /* egal */ }
        if (res.status === 413) toast('Ein Foto war zu groß und wurde nicht gespeichert');
      } else if (res.status >= 500) {
        if (res.status >= 502 && res.status <= 504) setOnline(false);
        break;
      }
    }
  })();
  return uploading.finally(() => { uploading = null; renderStatus(); });
}

async function shrinkImage(file) {
  let src;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Dieses Bild kann nicht gelesen werden'));
      img.src = URL.createObjectURL(file);
    });
  }
  const k = Math.min(1, 1600 / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * k);
  c.height = Math.round(src.height * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Foto konnte nicht verarbeitet werden'))), 'image/jpeg', 0.82));
}

async function addPhotos(itemId, files) {
  for (const file of files) {
    if (!S.items[itemId]) return;
    try {
      const blob = await shrinkImage(file);
      const pid = newId();
      pendingPhotos.set(pid, { itemId, blob });
      localUrls.set(pid, URL.createObjectURL(blob));
      try { await photoStore.put({ photoId: pid, itemId, userId: me.id, blob }); } catch { /* nur im Speicher */ }
      const it = S.items[itemId];
      if (it) { it.photos = [...(it.photos || []), pid]; }
      saveState();
      renderAll();
    } catch (e) {
      toast(e.message || 'Foto konnte nicht hinzugefügt werden');
    }
  }
  sync();
}

function connectEvents() {
  if (es) { es.close(); es = null; }
  if (!authed) return;
  es = new EventSource('/api/events');
  es.addEventListener('rev', (ev) => {
    setOnline(true);
    if (Number(ev.data) !== S.rev || outbox.length) sync();
  });
  es.onerror = () => {
    // Der Browser verbindet sich selbst neu. Kurz prüfen, ob wir wirklich offline sind.
    if (es.readyState === EventSource.CLOSED) setTimeout(connectEvents, 5000);
    api('GET', '/api/status').then((s) => {
      setOnline(true);
      if (!s.user) { authed = false; showAuth('login'); }
    }).catch(handleError);
  };
}

window.addEventListener('online', () => { setOnline(true); sync(); });
window.addEventListener('offline', () => setOnline(false));
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
setInterval(() => { if (outbox.length || pendingPhotos.size || !online) sync(); }, 15000);

// ---------------------------------------------------------------- Design (Hell/Dunkel)
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = prefs.theme;
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && darkQuery.matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#141619' : '#f5f3ee'));
  // Android färbt die Leisten oben/unten einer installierten App nach dem Manifest.
  // Der Server liefert das Manifest passend zu diesem Hinweis aus.
  try { document.cookie = `notes_theme=${dark ? 'dark' : 'light'}; Path=/; Max-Age=31536000; SameSite=Lax`; } catch { /* egal */ }
  const link = document.querySelector('link[rel="manifest"]');
  const href = `/manifest.webmanifest?theme=${dark ? 'dark' : 'light'}`;
  if (link && link.getAttribute('href') !== href) link.setAttribute('href', href);
}
function setTheme(t) {
  prefs.theme = THEMES[t] ? t : 'auto';
  savePrefs();
  applyTheme();
  renderAll();
}
const themeIcon = () => (prefs.theme === 'light' ? I.sun : prefs.theme === 'dark' ? I.moon : I.auto);
darkQuery.addEventListener('change', applyTheme);
applyTheme();

// ---------------------------------------------------------------- Hilfen für Anzeige
const listColor = (l) => COLORS[l?.color] || COLORS.blue;
const userName = (id) => (S.users.find((u) => u.id === id)?.name) || 'Unbekannt';
const initials = (name) => esc(String(name || '?').trim().slice(0, 1).toUpperCase());
const orderOf = (l) => (typeof l.order === 'number' ? l.order : 1e9);
const sortedLists = () => Object.values(S.lists).sort((a, b) => (orderOf(a) - orderOf(b)) || (a.created - b.created) || a.id.localeCompare(b.id));
const itemsOf = (listId) => Object.values(S.items).filter((i) => i.listId === listId);
const openCount = (listId) => itemsOf(listId).filter((i) => !i.done).length;

function todayStr(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseDay(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function dayDiff(s) { return Math.round((parseDay(s) - parseDay(todayStr())) / 86400000); }
function dueLabel(s) {
  const diff = dayDiff(s);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  if (diff === -1) return 'Gestern';
  const d = parseDay(s);
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('de-DE', opts);
}
function dueClass(s) { const d = dayDiff(s); return d < 0 ? 'overdue' : d === 0 ? 'today' : ''; }
function shortDate(ts) { return new Date(ts).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }); }

function avatars(ids, max = 4) {
  return `<span class="avatars">${ids.slice(0, max).map((id) => `<span class="avatar" title="${esc(userName(id))}">${initials(userName(id))}</span>`).join('')}</span>`;
}

// ---------------------------------------------------------------- Navigation
const navStack = [location.hash || '#/'];
function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const p = h.split('/').filter(Boolean);
  if (p[0] === 'l' && p[1]) return { view: 'list', listId: p[1], itemId: p[2] === 'i' ? p[3] : null, photoId: p[4] === 'f' ? p[5] : null };
  if (p[0] === 'geplant') return { view: 'planned', itemId: p[1] === 'i' ? p[2] : null, photoId: p[3] === 'f' ? p[4] : null };
  if (p[0] === 'einstellungen') return { view: 'settings' };
  return { view: 'home' };
}
function go(hash) { if (location.hash !== hash) location.hash = hash; }
function goBack(fallback) {
  if (navStack.length > 1) history.back();
  else location.replace(fallback);
}
window.addEventListener('hashchange', () => {
  const h = location.hash || '#/';
  if (navStack.length > 1 && navStack[navStack.length - 2] === h) navStack.pop();
  else navStack.push(h);
  if (navStack.length > 50) navStack.splice(0, navStack.length - 50);
  closeSheet();
  renderAll(true);
});

// ---------------------------------------------------------------- Rendern
function renderAll(routeChanged = false) {
  if (!me || !S || !authed) return;
  const r = route();
  if (r.view === 'list' && !S.lists[r.listId]) { location.replace('#/'); return; }
  document.body.classList.toggle('r-home', r.view === 'home');
  const color = r.view === 'list' ? listColor(S.lists[r.listId]) : COLORS.blue;
  document.documentElement.style.setProperty('--c', color);
  renderSide(r);
  renderMain(r);
  renderPanel(r, routeChanged);
  renderViewer(r);
}

function itemHash(r) {
  return r.view === 'planned' ? `#/geplant/i/${r.itemId}` : `#/l/${r.listId}/i/${r.itemId}`;
}

function renderViewer(r) {
  const v = $('#viewer');
  const it = r.itemId && S.items[r.itemId];
  if (!r.photoId || !it || !(it.photos || []).includes(r.photoId)) {
    if (!v.hidden) { v.hidden = true; v.innerHTML = ''; }
    if (r.photoId && it) location.replace(itemHash(r));
    return;
  }
  const photos = it.photos;
  const idx = photos.indexOf(r.photoId);
  const base = itemHash(r);
  v.innerHTML = `
    <header class="viewer-head">
      <button class="icon-btn" data-action="close-viewer" aria-label="Schließen">${I.close}</button>
      <span>${photos.length > 1 ? `${idx + 1} / ${photos.length}` : esc(it.title)}</span>
      <button class="icon-btn" data-action="delete-photo" data-id="${r.photoId}" aria-label="Foto löschen">${I.trash}</button>
    </header>
    <div class="viewer-img">
      <img src="${photoSrc(r.photoId)}" alt="Foto zu ${esc(it.title)}">
      ${idx > 0 ? `<a class="nav prev" href="${base}/f/${photos[idx - 1]}" aria-label="Vorheriges">${I.back}</a>` : ''}
      ${idx < photos.length - 1 ? `<a class="nav next" href="${base}/f/${photos[idx + 1]}" aria-label="Nächstes">${I.chevron}</a>` : ''}
    </div>`;
  v.hidden = false;
}

function photosHtml(it) {
  const photos = it.photos || [];
  const base = location.hash.replace(/\/f\/[^/]+$/, '');
  return photos.map((pid) => `<a class="photo-tile ${pendingPhotos.has(pid) ? 'pending' : ''}" href="${base}/f/${pid}"><img src="${photoSrc(pid)}" alt="" loading="lazy" decoding="async"></a>`).join('');
}

function keepFocus(fn) {
  const a = document.activeElement;
  const id = a && a.id;
  const val = a && 'value' in a ? a.value : null;
  const s = a && a.selectionStart;
  const e = a && a.selectionEnd;
  fn();
  if (id) {
    const el = document.getElementById(id);
    if (el && el !== a) {
      if (val !== null) el.value = val;
      el.focus({ preventScroll: true });
      try { el.setSelectionRange(s, e); } catch { /* nicht jedes Feld */ }
    }
  }
}

// „Wird übertragen“ erst zeigen, wenn es länger als 1,5 Sekunden dauert – normales Abhaken bleibt ruhig
let pendingSince = 0;
let statusTimer = null;
function pendingCount() { return outbox.length + pendingPhotos.size; }
function statusHtml(compact = false) {
  const pending = pendingCount();
  if (!pending) pendingSince = 0;
  else if (!pendingSince) pendingSince = Date.now();
  if (!online) {
    const title = `Offline${pending ? ' – Änderungen werden später übertragen' : ''}`;
    return compact
      ? `<span class="status-ico off" title="${title}" aria-label="${title}">${I.cloudOff}</span>`
      : `<span class="status off">${I.cloudOff}Offline${pending ? ' · wird später übertragen' : ''}</span>`;
  }
  if (pending) {
    const wait = 1500 - (Date.now() - pendingSince);
    if (wait > 0) {
      clearTimeout(statusTimer);
      statusTimer = setTimeout(renderStatus, wait + 50);
      return '';
    }
    return compact
      ? '<span class="status-ico sync" title="Wird übertragen" aria-label="Wird übertragen"><span class="dot"></span></span>'
      : '<span class="status sync"><span class="dot"></span>Wird übertragen …</span>';
  }
  return '';
}
function renderStatus() {
  document.querySelectorAll('[data-status]').forEach((el) => {
    const html = statusHtml(el.hasAttribute('data-compact'));
    if (el.innerHTML !== html) el.innerHTML = html;
  });
}

function renderSide(r) {
  if (drag || pendingDrag) { sideDirty = true; return; } // während des Verschiebens nicht dazwischenfunken
  const lists = sortedLists();
  const plannedCount = Object.values(S.items).filter((i) => !i.done && i.due).length;
  const html = `
    <header class="side-head">
      <div class="brand"><span class="logo">${I.check}</span>Notes</div>
      <div class="head-actions">
        <button class="icon-btn theme-btn" data-action="cycle-theme" aria-label="Design: ${THEMES[prefs.theme]}" title="Design: ${THEMES[prefs.theme]}">${themeIcon()}</button>
        <a class="icon-btn" href="#/einstellungen" aria-label="Einstellungen"><span class="avatar me">${initials(me.name)}</span></a>
      </div>
    </header>
    <div data-status class="status-wrap">${statusHtml()}</div>
    <nav class="lists">
      <a class="list-row smart ${r.view === 'planned' ? 'active' : ''}" href="#/geplant" style="--lc:${COLORS.tomato}">
        <span class="tile">${I.cal}</span><span class="name">Geplant</span>
        <span class="count">${plannedCount || ''}</span>
      </a>
      <div class="section-label">Listen</div>
      ${lists.map((l) => {
        const shared = l.ownerId !== me.id || l.sharedWith.length;
        return `<a class="list-row ${r.listId === l.id ? 'active' : ''}" href="#/l/${l.id}" data-list="${l.id}" draggable="false" style="--lc:${listColor(l)}">
          <span class="tile">${esc(l.emoji)}</span>
          <span class="name">${esc(l.name)}${shared ? `<span class="shared-ico" title="Geteilt">${I.users}</span>` : ''}</span>
          <span class="count">${openCount(l.id) || ''}</span>
        </a>`;
      }).join('')}
      ${lists.length ? '' : `<div class="empty-side">
        <p>Noch keine Listen. Leg mit einem Tipp los:</p>
        <div class="suggestions">${SUGGESTIONS.map((s, i) => `<button class="chip" data-action="suggest" data-i="${i}" style="--lc:${COLORS[s.color]}">${s.emoji} ${esc(s.name)}</button>`).join('')}</div>
      </div>`}
    </nav>
    <button class="new-list" data-action="new-list">${I.plus}<span>Neue Liste</span></button>`;
  $('#side').innerHTML = html;
}

function itemRow(it, opts = {}) {
  const l = S.lists[it.listId];
  const lingering = recentlyDone.has(it.id);
  const fresh = !seenItems.has(it.id) && seenView === location.hash;
  if (collapsing.has(it.id)) return '';
  const age = lingering ? Date.now() - recentlyDone.get(it.id) : 0;
  const href = opts.planned ? `#/geplant/i/${it.id}` : `#/l/${it.listId}/i/${it.id}`;
  const meta = [];
  if (opts.planned && l) meta.push(`<span class="meta-list" style="--lc:${listColor(l)}">${esc(l.emoji)} ${esc(l.name)}</span>`);
  if (it.due) meta.push(`<span class="due ${it.done ? '' : dueClass(it.due)}">${I.cal}${esc(dueLabel(it.due))}</span>`);
  if (it.note && it.note.trim()) meta.push(`<span class="has-note">${I.note}</span>`);
  const photos = it.photos || [];
  if (photos.length > 1) meta.push(`<span class="has-photo">${I.camera}${photos.length}</span>`);
  const offs = l && l.offers && !it.done ? (it.offers || []) : [];
  if (offs.length) {
    meta.unshift(`<span class="offer-chip">🏷 ${esc(offs[0].retailer)} ${esc(euro(offs[0].price))}${offs.length > 1 ? ` <span class="more">+${offs.length - 1}</span>` : ''}</span>`);
  }
  const steps = it.steps || [];
  if (steps.length) {
    const n = steps.filter((x) => x.done).length;
    meta.unshift(`<span class="has-steps ${n === steps.length ? 'all' : ''}">${n} von ${steps.length}</span>`);
  }
  if (l && (l.ownerId !== me.id || l.sharedWith.length) && it.createdBy && it.createdBy !== me.id) {
    meta.push(`<span class="by">${esc(userName(it.createdBy))}</span>`);
  }
  return `<div class="item ${it.done ? 'done' : ''} ${lingering ? 'lingering' : ''} ${fresh ? 'fresh' : ''}" data-id="${it.id}" style="--lc:${listColor(l)};--age:-${age}ms">
    <button class="check" data-action="toggle" data-id="${it.id}" aria-label="${it.done ? 'Wieder öffnen' : 'Abhaken'}">${I.check}</button>
    <a class="item-body" href="${href}">
      <span class="title">${esc(it.title)}</span>
      ${meta.length ? `<span class="meta">${meta.join('')}</span>` : ''}
    </a>
    ${photos.length ? `<a class="thumb" href="${href}/f/${photos[0]}" aria-label="Foto ansehen"><img src="${photoSrc(photos[0])}" alt="" loading="lazy" decoding="async"></a>` : ''}
  </div>`;
}

function renderMain(r) {
  const main = $('#main');
  keepFocus(() => {
    if (r.view === 'list') $('#main').innerHTML = listView(S.lists[r.listId]);
    else if (r.view === 'planned') $('#main').innerHTML = plannedView();
    else if (r.view === 'settings') { $('#main').innerHTML = settingsView(); loadOfferSettings(); loadConnections(); }
    else $('#main').innerHTML = welcomeView();
  });
  // Merken, welche Punkte schon zu sehen waren
  if (seenView !== location.hash) { seenItems.clear(); seenView = location.hash; }
  main.querySelectorAll('.item[data-id]').forEach((el) => seenItems.add(el.dataset.id));
}

function listView(l) {
  const items = itemsOf(l.id);
  const open = sortItems(items.filter((i) => !i.done || recentlyDone.has(i.id)), l.sort);
  const done = items.filter((i) => i.done && !recentlyDone.has(i.id)).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const showDone = !!prefs.showDone[l.id];
  const isOwner = l.ownerId === me.id;
  const people = isOwner ? l.sharedWith : [l.ownerId, ...l.sharedWith.filter((id) => id !== me.id)];
  return `
    <header class="list-head">
      <button class="icon-btn back" data-action="back" aria-label="Zurück">${I.back}</button>
      <div class="list-title"><span class="big-emoji">${esc(l.emoji)}</span><h1>${esc(l.name)}</h1></div>
      ${people.length ? `<button class="people" data-action="${isOwner ? 'share' : 'list-menu'}" aria-label="Geteilt mit">${avatars(people)}</button>` : ''}
      <span data-status data-compact class="status-slot">${statusHtml(true)}</span>
      <button class="icon-btn" data-action="list-menu" aria-label="Listenmenü">${I.more}</button>
    </header>
    <section class="items">
      ${l.sort === 'aisle' ? aisleGroupsHtml(open) : open.map((i) => itemRow(i)).join('')}
      ${!open.length && !done.length ? `<div class="empty"><span class="empty-emoji">${esc(l.emoji)}</span><p>Noch leer. Schreib unten den ersten Punkt hinein.</p></div>` : ''}
      ${!open.length && done.length ? '<div class="empty small"><p>Alles erledigt. 🎉</p></div>' : ''}
    </section>
    ${done.length ? `
      <button class="done-toggle ${showDone ? 'open' : ''}" data-action="toggle-done" data-id="${l.id}">${I.chevron}Erledigt <span class="n">${done.length}</span></button>
      ${showDone ? `<section class="items done-list">${done.map((i) => itemRow(i)).join('')}</section>` : ''}` : ''}
    <div class="spacer"></div>
    <form class="addbar" data-form="add" data-list="${l.id}" autocomplete="off">
      <span class="add-plus">${I.plus}</span>
      <input id="add-input" name="title" placeholder="Punkt hinzufügen" enterkeyhint="enter" autocomplete="off" autocapitalize="sentences" maxlength="500">
      <button class="add-btn" type="submit" aria-label="Hinzufügen">${I.plus}</button>
    </form>`;
}

// ---------------------------------------------------------------- Abteilungen im Supermarkt
const AISLES = {
  obst: ['🥦', 'Obst & Gemüse'],
  brot: ['🥖', 'Brot & Backwaren'],
  milch: ['🥛', 'Milchprodukte & Eier'],
  kaese: ['🧀', 'Käse'],
  fleisch: ['🥩', 'Fleisch, Wurst & Fisch'],
  tk: ['🧊', 'Tiefkühl'],
  vorrat: ['🥫', 'Nudeln, Reis & Konserven'],
  backen: ['🧂', 'Backen, Öl & Gewürze'],
  fruehstueck: ['☕', 'Frühstück, Kaffee & Tee'],
  suess: ['🍫', 'Süßes & Snacks'],
  getraenke: ['🧃', 'Getränke'],
  drogerie: ['🧴', 'Drogerie & Haushalt'],
  sonstiges: ['🛒', 'Sonstiges'],
};
const AISLE_KEYS = Object.keys(AISLES);
// So läuft man in den meisten Supermärkten: vorne Obst & Gemüse und Brot, hinten Getränke, Drogerie, Tiefkühl
const DEFAULT_AISLE_ORDER = ['obst', 'brot', 'milch', 'kaese', 'fleisch', 'vorrat', 'backen', 'fruehstueck', 'suess', 'getraenke', 'drogerie', 'tk', 'sonstiges'];
const AISLE_WORDS = {
  obst: 'obst gemuese apfel aepfel birne birnen banane bananen orange orangen mandarine mandarinen clementine clementinen zitrone zitronen limette limetten traube trauben weintrauben beeren erdbeeren himbeeren heidelbeeren blaubeeren johannisbeeren kiwi kiwis mango mangos ananas melone wassermelone pfirsich pfirsiche nektarine nektarinen pflaume pflaumen kirschen avocado avocados granatapfel tomate tomaten cherrytomaten gurke gurken salatgurke paprika zucchini aubergine karotte karotten moehre moehren kartoffel kartoffeln suesskartoffel suesskartoffeln zwiebel zwiebeln fruehlingszwiebeln knoblauch lauch porree salat eisbergsalat feldsalat rucola spinat brokkoli broccoli blumenkohl kohl rotkohl weisskohl wirsing rosenkohl kohlrabi sellerie fenchel pilze champignons radieschen rettich ingwer kraeuter petersilie schnittlauch basilikum minze dill koriander kuerbis spargel mais maiskolben bohnen datteln feigen rhabarber',
  brot: 'brot broetchen brotchen baguette toast toastbrot brezel brezeln laugenbrezel croissant croissants kuchen semmel semmeln wraps tortilla tortillas fladenbrot knaeckebrot zwieback berliner muffins donuts hefezopf',
  milch: 'milch vollmilch frischmilch hmilch joghurt jogurt quark skyr sahne schlagsahne schmand fraiche butter margarine eier ei kefir buttermilch pudding milchreis tofu dickmilch',
  kaese: 'kaese gouda emmentaler mozzarella parmesan feta halloumi camembert brie frischkaese reibekaese bergkaese mascarpone ricotta hirtenkaese cheddar raclette',
  fleisch: 'fleisch hack hackfleisch rinderhack haehnchen haehnchenbrust huhn haehnchenschenkel pute putenbrust schnitzel steak steaks wurst wuerstchen salami schinken aufschnitt bratwurst leberwurst speck bacon lachs fisch garnelen gyros frikadellen mett chorizo kassler geschnetzeltes gulasch rind schwein filet forelle',
  tk: 'tk tiefkuehl pizza pommes eiswuerfel fischstaebchen rahmspinat kroketten gemuesepfanne erbsen tiefkuehlpizza eiscreme speiseeis eis',
  vorrat: 'nudeln spaghetti penne fusilli tagliatelle lasagne reis basmatireis couscous bulgur quinoa linsen kichererbsen kidneybohnen dose dosen konserve konserven tomatenmark passata ketchup senf mayo mayonnaise bruehe gemuesebruehe suppe thunfisch oliven essiggurken gurkenglas pesto sosse sauce tomatensosse kokosmilch',
  backen: 'mehl zucker salz pfeffer gewuerz gewuerze oel olivenoel rapsoel sonnenblumenoel essig balsamico backpulver hefe vanillezucker puderzucker speisestaerke paniermehl zimt paprikapulver curry oregano kakaopulver backpapier',
  fruehstueck: 'kaffee kaffeebohnen espresso tee kakao muesli haferflocken cornflakes marmelade konfituere honig nutella aufstrich erdnussbutter kaffeepads kapseln',
  suess: 'schokolade chips kekse keks gummibaerchen suessigkeiten nuesse erdnuesse knabberzeug snacks riegel bonbons popcorn salzstangen kaugummi pralinen',
  getraenke: 'wasser mineralwasser sprudel saft apfelsaft orangensaft cola fanta sprite limo limonade bier pils jever radler wein rotwein weisswein rose sekt prosecco schorle apfelschorle eistee energy hafermilch sojamilch mandelmilch hafer drink',
  drogerie: 'zahnpasta zahnbuerste shampoo spuelung duschgel seife deo deodorant klopapier toilettenpapier kuechenrolle kuechenpapier taschentuecher spuelmittel spuelmaschinentabs tabs waschmittel weichspueler muellbeutel muelltueten alufolie frischhaltefolie gefrierbeutel windeln feuchttuecher creme sonnencreme rasierer schwamm schwaemme batterien putzmittel reiniger glasreiniger katzenfutter hundefutter tierfutter',
};
const AISLE_DICT = new Map();
for (const [k, list] of Object.entries(AISLE_WORDS)) for (const w of list.split(' ')) AISLE_DICT.set(w, k);
const normWord = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
// „2x Butter 250 g“ → „butter“ (so merkt sich Notes eine Abteilung)
function aisleKey(title) {
  return String(title || '').toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\b\d+([.,]\d+)?\s*(x|stk|stück|g|gr|kg|ml|l|liter|pck|packung)?\b\.?/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function aisleOf(title) {
  const key = aisleKey(title);
  const learned = S.aisleWords && S.aisleWords[key];
  if (learned && AISLES[learned]) return learned;
  const ws = normWord(key).split(/[^a-z0-9]+/).filter(Boolean);
  // Gelerntes gilt auch für Varianten: „Geschenkpapier“ → auch „Geschenkpapier rot“
  let bestLearned = null;
  for (const [k, a] of Object.entries(S.aisleWords || {})) {
    const kw = normWord(k).split(/[^a-z0-9]+/).filter(Boolean);
    if (kw.length && AISLES[a] && kw.every((w) => ws.includes(w)) && (!bestLearned || k.length > bestLearned[0].length)) bestLearned = [k, a];
  }
  if (bestLearned) return bestLearned[1];
  // „TK-Erbsen“, „gehackte Tomaten“, „Dose Mais“: das Beiwort entscheidet
  if (ws.some((w) => ['tk', 'tiefkuehl', 'gefroren', 'gefrorene', 'gefrorener'].includes(w))) return 'tk';
  if (ws.length > 1 && ws.some((w) => ['passierte', 'gehackte', 'dose', 'dosen', 'konserve', 'getrocknete', 'eingelegte'].includes(w))) return 'vorrat';
  // Hinten im Namen steht meist das Wichtige („Kasten Jever“, „Vollkornbrot“)
  for (let i = ws.length - 1; i >= 0; i--) {
    const w = ws[i];
    if (AISLE_DICT.has(w)) return AISLE_DICT.get(w);
    let best = null;
    for (const [k, a] of AISLE_DICT) if (k.length >= 4 && w.length > k.length && w.endsWith(k) && (!best || k.length > best[0].length)) best = [k, a];
    if (best) return best[1];
  }
  return 'sonstiges';
}
const aisleOrder = () => {
  const o = (S.aisleOrder || DEFAULT_AISLE_ORDER).filter((k) => AISLES[k]);
  for (const k of AISLE_KEYS) if (!o.includes(k)) o.push(k);
  return o;
};
function aisleGroupsHtml(items) {
  const groups = new Map();
  for (const it of items) {
    const a = aisleOf(it.title);
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(it);
  }
  return aisleOrder().filter((a) => groups.has(a)).map((a) => `
    <div class="aisle-head"><span>${AISLES[a][0]}</span>${esc(AISLES[a][1])}<span class="n">${groups.get(a).length}</span></div>
    ${groups.get(a).map((i) => itemRow(i)).join('')}`).join('');
}
function aisleOrderSheet() {
  let order = aisleOrder();
  const draw = (sheet) => {
    sheet.querySelector('.aisle-order').innerHTML = order.map((k, i) => `
      <li><span class="ao-name">${AISLES[k][0]} ${esc(AISLES[k][1])}</span>
        <button class="icon-btn" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Nach oben">▲</button>
        <button class="icon-btn" data-down="${i}" ${i === order.length - 1 ? 'disabled' : ''} aria-label="Nach unten">▼</button></li>`).join('');
  };
  openSheet(`<h2>Reihenfolge der Abteilungen</h2>
    <p class="muted small" style="margin:-6px 0 10px">So, wie du durch den Laden gehst. Gilt für alle Listen und die ganze Familie.</p>
    <ul class="aisle-order"></ul>
    <div class="sheet-actions"><button class="btn" data-x="reset">Standard</button><button class="btn primary" data-x="save">Speichern</button></div>`, (sheet) => {
    draw(sheet);
    sheet.querySelector('.aisle-order').addEventListener('click', (e) => {
      const up = e.target.closest('[data-up]');
      const down = e.target.closest('[data-down]');
      if (up) { const i = +up.dataset.up; [order[i - 1], order[i]] = [order[i], order[i - 1]]; draw(sheet); }
      if (down) { const i = +down.dataset.down; [order[i + 1], order[i]] = [order[i], order[i + 1]]; draw(sheet); }
    });
    sheet.querySelector('[data-x="reset"]').onclick = () => { order = DEFAULT_AISLE_ORDER.slice(); draw(sheet); };
    sheet.querySelector('[data-x="save"]').onclick = () => { closeSheet(); change({ kind: 'aisle.order', aisles: order }); };
  });
}

function sortItems(items, sort) {
  const byAdded = (a, b) => (a.position - b.position) || (a.created - b.created);
  const cmp = {
    added: byAdded,
    newest: (a, b) => byAdded(b, a),
    alpha: (a, b) => a.title.localeCompare(b.title, 'de', { sensitivity: 'base', numeric: true }) || byAdded(a, b),
    due: (a, b) => {
      if (a.due && b.due) return a.due.localeCompare(b.due) || byAdded(a, b);
      if (a.due) return -1;
      if (b.due) return 1;
      return byAdded(a, b);
    },
  }[sort] || byAdded;
  return items.slice().sort(cmp);
}

function sortSheet(list) {
  const cur = SORTS[list.sort] ? list.sort : 'added';
  openSheet(`<h2>Sortieren</h2>
    <p class="muted small" style="margin:-6px 0 12px">Gilt für alle, mit denen „${esc(list.name)}“ geteilt ist.</p>
    <div class="menu radio-menu">${Object.entries(SORTS).map(([k, v]) => `
      <button data-sort="${k}" class="${k === cur ? 'sel' : ''}"><span>${v}</span>${k === cur ? I.check : ''}</button>`).join('')}</div>
    ${cur === 'aisle' ? '<button class="btn wide soft-card" data-x="order" style="margin-top:14px">Reihenfolge der Abteilungen anpassen</button>' : ''}`, (sheet) => {
    sheet.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
      closeSheet();
      if (b.dataset.sort !== cur) change({ kind: 'list.sort', id: list.id, sort: b.dataset.sort });
    }));
    const ob = sheet.querySelector('[data-x="order"]');
    if (ob) ob.onclick = () => { closeSheet(); aisleOrderSheet(); };
  });
}

function plannedView() {
  const items = Object.values(S.items).filter((i) => i.due && (!i.done || recentlyDone.has(i.id)))
    .sort((a, b) => a.due.localeCompare(b.due) || (a.created - b.created));
  const groups = [
    { label: 'Überfällig', test: (d) => d < 0 },
    { label: 'Heute', test: (d) => d === 0 },
    { label: 'Morgen', test: (d) => d === 1 },
    { label: 'Diese Woche', test: (d) => d > 1 && d <= 7 },
    { label: 'Später', test: (d) => d > 7 },
  ];
  const body = groups.map((g) => {
    const list = items.filter((i) => g.test(dayDiff(i.due)));
    if (!list.length) return '';
    return `<div class="group-label ${g.label === 'Überfällig' ? 'overdue' : ''}">${g.label}</div>
      <section class="items">${list.map((i) => itemRow(i, { planned: true })).join('')}</section>`;
  }).join('');
  return `
    <header class="list-head" style="--c:${COLORS.tomato}">
      <button class="icon-btn back" data-action="back" aria-label="Zurück">${I.back}</button>
      <div class="list-title"><span class="big-emoji">📅</span><h1>Geplant</h1></div>
      <span data-status data-compact class="status-slot">${statusHtml(true)}</span>
    </header>
    ${body || '<div class="empty"><span class="empty-emoji">📅</span><p>Nichts geplant. Punkte mit Fälligkeitsdatum erscheinen hier – aus allen Listen.</p></div>'}`;
}

function welcomeView() {
  return `<div class="welcome"><span class="logo big">${I.check}</span><p>Wähle links eine Liste.</p></div>`;
}

function settingsView() {
  const others = S.users.filter((u) => u.id !== me.id);
  return `
    <header class="list-head">
      <button class="icon-btn back" data-action="back" aria-label="Zurück">${I.back}</button>
      <div class="list-title"><h1>Einstellungen</h1></div>
    </header>
    <div class="settings">
      <section class="card">
        <div class="me-row"><span class="avatar me big">${initials(me.name)}</span>
          <div><strong>${esc(me.name)}</strong><div class="muted">${me.isAdmin ? 'Verwalter' : 'Familienmitglied'}</div></div></div>
      </section>

      <section class="card">
        <h2>Darstellung</h2>
        <div class="segmented" role="radiogroup" aria-label="Design">
          ${Object.entries(THEMES).map(([k, v]) => `<button role="radio" aria-checked="${prefs.theme === k}" class="${prefs.theme === k ? 'sel' : ''}" data-action="set-theme" data-theme="${k}">${k === 'auto' ? I.auto : k === 'light' ? I.sun : I.moon}<span>${v}</span></button>`).join('')}
        </div>
        <p class="muted small" style="margin:10px 0 0">„Automatisch“ folgt der Einstellung deines Handys bzw. Computers. Gilt für dieses Gerät.</p>
      </section>

      ${offersSettingsCard()}

      ${voiceCard()}

      <section class="card">
        <h2>Passwort ändern</h2>
        <form data-form="password" class="stack">
          <input type="password" name="old" placeholder="Bisheriges Passwort" autocomplete="current-password" required>
          <input type="password" name="password" placeholder="Neues Passwort (mind. 6 Zeichen)" autocomplete="new-password" minlength="6" required>
          <button class="btn primary" type="submit">Speichern</button>
        </form>
      </section>

      ${me.isAdmin ? `
      <section class="card">
        <h2>Familie</h2>
        <p class="muted">Jede Person hat eigene Listen und kann sie mit anderen teilen.</p>
        <ul class="people-list">
          <li><span class="avatar">${initials(me.name)}</span><span>${esc(me.name)} <span class="muted">(du)</span></span></li>
          ${others.map((u) => `<li><span class="avatar">${initials(u.name)}</span><span>${esc(u.name)}</span>
            <button class="btn small" data-action="reset-pw" data-id="${u.id}">Passwort setzen</button></li>`).join('')}
        </ul>
        <form data-form="add-user" class="stack">
          <input name="name" placeholder="Name" autocomplete="off" maxlength="40" required>
          <input type="password" name="password" placeholder="Passwort (mind. 6 Zeichen)" autocomplete="new-password" minlength="6" required>
          <button class="btn primary" type="submit">Person hinzufügen</button>
        </form>
      </section>` : ''}

      <section class="card">
        <h2>Auf dem Handy installieren</h2>
        <p class="muted">Im Browser-Menü <strong>„Zum Startbildschirm hinzufügen“</strong> bzw. <strong>„App installieren“</strong> wählen. Dann startet Notes wie eine eigene App und funktioniert auch ohne Netz.</p>
      </section>

      <button class="btn wide soft-card" data-action="changelog">✨ Was ist neu?</button>
      <button class="btn danger wide" data-action="logout">Abmelden</button>
      <p class="muted small" style="text-align:center;margin:4px 0 0">Notes ${esc(appVersion || '')}</p>
    </div>`;
}

// ---------------------------------------------------------------- Detailansicht eines Punkts
let panelItemId = null;
function renderPanel(r, routeChanged) {
  const panel = $('#panel');
  const id = r.itemId;
  const it = id && S.items[id];
  if (!it) {
    if (!panel.hidden) { panel.hidden = true; panel.innerHTML = ''; document.body.classList.remove('panel-open'); }
    panelItemId = null;
    if (id) { // Punkt wurde gelöscht (z. B. von jemand anderem)
      const base = r.view === 'planned' ? '#/geplant' : `#/l/${r.listId}`;
      location.replace(base);
    }
    return;
  }
  const focused = panel.contains(document.activeElement) && document.activeElement !== document.body;
  if (!routeChanged && panelItemId === id && focused) {
    // Während getippt wird nur die Abhaken-Schaltfläche aktualisieren
    const c = panel.querySelector('.detail-check');
    if (c) c.closest('.detail').classList.toggle('done', it.done);
    const g = $('#d-photos');
    if (g) g.innerHTML = photosHtml(it);
    const sl = $('#d-steps');
    if (sl && !sl.contains(document.activeElement)) sl.innerHTML = stepsHtml(it);
    const of = $('#d-offers');
    if (of) of.outerHTML = offersHtml(it);
    return;
  }
  panelItemId = id;
  const l = S.lists[it.listId];
  const lists = sortedLists();
  panel.style.setProperty('--lc', listColor(l));
  panel.innerHTML = `
    <div class="panel-backdrop" data-action="close-panel"></div>
    <div class="panel-card detail ${it.done ? 'done' : ''}" role="dialog" aria-label="Details">
      <header class="panel-head">
        <button class="icon-btn" data-action="close-panel" aria-label="Schließen">${I.close}</button>
        <span class="panel-list">${esc(l.emoji)} ${esc(l.name)}</span>
        <button class="icon-btn danger" data-action="delete-item" data-id="${it.id}" aria-label="Löschen">${I.trash}</button>
      </header>
      <div class="detail-title">
        <button class="check detail-check" data-action="toggle" data-id="${it.id}" aria-label="Abhaken">${I.check}</button>
        <textarea id="d-title" rows="1" maxlength="500" placeholder="Titel">${esc(it.title)}</textarea>
      </div>

      ${offersHtml(it)}

      <div class="field steps-field">
        <div class="steps" id="d-steps">${stepsHtml(it)}</div>
        <form class="step-add" data-form="step" autocomplete="off">
          <span class="step-plus">${I.plus}</span>
          <input id="d-step-new" placeholder="Nächster Schritt" maxlength="300" enterkeyhint="enter" autocomplete="off" autocapitalize="sentences">
        </form>
      </div>

      <div class="field">
        <div class="field-label">${I.note}Notiz</div>
        <textarea id="d-note" rows="4" placeholder="Notiz, Link, Menge …">${esc(it.note || '')}</textarea>
      </div>

      <div class="field">
        <div class="field-label">${I.camera}Fotos</div>
        <div class="photo-grid" id="d-photos">${photosHtml(it)}</div>
        <div class="photo-btns">
          <label class="btn small soft">${I.camera}<span>Foto aufnehmen</span><input type="file" accept="image/*" capture="environment" data-photo-input hidden></label>
          <label class="btn small soft">${I.image}<span>Aus Galerie</span><input type="file" accept="image/*" multiple data-photo-input hidden></label>
        </div>
      </div>

      <div class="field">
        <div class="field-label">${I.cal}Fällig</div>
        <div class="due-row">
          <input type="date" id="d-due" value="${esc(it.due || '')}">
          ${it.due ? `<button class="btn small ghost" data-action="set-due" data-due="">Entfernen</button>` : ''}
        </div>
        <div class="quick">
          <button class="chip" data-action="set-due" data-due="${todayStr()}">Heute</button>
          <button class="chip" data-action="set-due" data-due="${todayStr(1)}">Morgen</button>
          <button class="chip" data-action="set-due" data-due="${todayStr(7)}">In einer Woche</button>
        </div>
      </div>

      ${l.sort === 'aisle' ? `<div class="field">
        <div class="field-label">Abteilung</div>
        <select id="d-aisle">${AISLE_KEYS.map((k) => `<option value="${k}" ${k === aisleOf(it.title) ? 'selected' : ''}>${AISLES[k][0]} ${esc(AISLES[k][1])}</option>`).join('')}</select>
      </div>` : ''}

      ${lists.length > 1 ? `<div class="field">
        <div class="field-label">Liste</div>
        <select id="d-list">${lists.map((x) => `<option value="${x.id}" ${x.id === it.listId ? 'selected' : ''}>${esc(x.emoji)} ${esc(x.name)}</option>`).join('')}</select>
      </div>` : ''}

      <p class="muted small">Hinzugefügt von ${esc(it.createdBy === me.id ? 'dir' : userName(it.createdBy))} am ${shortDate(it.created)}</p>
    </div>`;
  panel.hidden = false;
  document.body.classList.add('panel-open');
  autosize($('#d-title'));
  autosize($('#d-note'));
}

// ---------------------------------------------------------------- Sprachassistent (MCP)
let connections = null;
let connectionsAt = 0;
function loadConnections(force = false) {
  if (!force && Date.now() - connectionsAt < 30000) return;
  connectionsAt = Date.now();
  api('GET', '/api/connections').then((d) => {
    connections = d.connections || [];
    if (route().view === 'settings') renderAll();
  }).catch(() => {});
}
function voiceCard() {
  const url = `${location.origin}/mcp`;
  const list = connections || [];
  const when = (t) => (t ? new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : '–');
  return `<section class="card voice-card">
    <h2>🎙️ Sprachassistent</h2>
    <p class="muted small">Damit Claude (oder Gemini) Punkte auf deine Listen setzen kann, füge dort einen eigenen Connector mit dieser Adresse hinzu. Beim Verbinden meldest du dich einmal mit deinem Notes-Namen und Passwort an.</p>
    <div class="copy-row"><code id="mcp-url">${esc(url)}</code><button class="btn small" data-action="copy-mcp">Kopieren</button></div>
    <p class="muted small" style="margin:10px 0 0">Claude: Einstellungen → Connectors → „Custom Connector hinzufügen“ (im Browser). Danach z. B.: „Setz Milch auf die Einkaufsliste.“</p>
    ${list.length ? `<div class="field-label" style="margin-top:14px">Verbunden</div>
    <ul class="people-list conn-list">${list.map((c) => `<li><span class="avatar">🤖</span><span>${esc(c.name)}<span class="muted small"> · zuletzt ${esc(when(c.lastUsed || c.since))}</span></span>
      <button class="btn small" data-action="revoke-conn" data-id="${esc(c.id)}">Trennen</button></li>`).join('')}</ul>` : ''}
  </section>`;
}

// ---------------------------------------------------------------- Angebote
const euro = (n) => Number(n).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
function offerDate(s) {
  if (!s) return '';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
}
function offersHtml(it) {
  const l = S.lists[it.listId];
  const offs = l && l.offers && !it.done ? (it.offers || []) : [];
  if (!offs.length) return '<div id="d-offers" hidden></div>';
  const now = Date.now();
  return `<div class="field offers-field" id="d-offers">
    <div class="field-label">🏷️ Im Angebot</div>
    <ul class="offer-list">${offs.map((o) => {
      const future = o.from && Date.parse(o.from) > now;
      const when = future ? `ab ${offerDate(o.from)}` : (o.to ? `bis ${offerDate(o.to)}` : '');
      return `<li>
        <div class="offer-top"><strong>${esc(o.retailer)}</strong><span class="offer-price">${esc(euro(o.price))}${o.oldPrice ? ` <s>${esc(euro(o.oldPrice))}</s>` : ''}</span></div>
        <div class="offer-name">${esc(o.name)}</div>
        <div class="muted small">${esc([o.desc, when].filter(Boolean).join(' · '))}</div>
      </li>`;
    }).join('')}</ul>
    <p class="muted small" style="margin:0">Quelle: Prospekte über marktguru. Angaben ohne Gewähr.</p>
  </div>`;
}

let offerSettings = loadJSON('notes.offerSettings', null);
let offerDraft = null;
let offerLoadedAt = 0;
let offerBusy = '';
function loadOfferSettings(force = false) {
  if (!force && Date.now() - offerLoadedAt < 30000) return;
  offerLoadedAt = Date.now();
  api('GET', '/api/offers/settings').then((d) => {
    offerSettings = d;
    saveJSON('notes.offerSettings', d);
    if (route().view === 'settings') renderAll();
  }).catch(() => {});
}
function offersSettingsCard() {
  const base = offerSettings || { zip: '', retailers: [], available: [], status: null };
  const cur = offerDraft || base;
  const available = base.available && base.available.length ? base.available : ['Aldi Nord', 'Aldi Süd', 'Edeka', 'Kaufland', 'Lidl', 'Netto Marken-Discount', 'Penny', 'Rewe'];
  const st = base.status;
  return `<section class="card offers-card">
    <h2>🏷️ Angebote</h2>
    <p class="muted small">Gilt für die ganze Familie. In einer Liste unter „⋯“ → „Angebote prüfen“ einschalten.</p>
    <input id="of-zip" inputmode="numeric" maxlength="5" placeholder="Postleitzahl" value="${esc(cur.zip || '')}">
    <div class="retailer-chips">${available.map((r) => `<button type="button" class="chip ${cur.retailers.includes(r) ? 'sel' : ''}" data-action="of-retailer" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>
    <div class="offer-actions">
      <button class="btn primary" data-action="of-save" ${offerBusy ? 'disabled' : ''}>${offerBusy === 'save' ? 'Speichert …' : 'Speichern'}</button>
      <button class="btn" data-action="of-test" ${offerBusy ? 'disabled' : ''}>${offerBusy === 'test' ? 'Teste …' : 'Verbindung testen'}</button>
    </div>
    ${st ? `<p class="offer-status ${st.ok ? 'ok' : 'bad'}">${st.ok ? '✓' : '⚠️'} ${esc(st.message)}<span class="muted"> · ${esc(new Date(st.at).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span></p>` : ''}
  </section>`;
}
async function offerRequest(kind) {
  offerBusy = kind;
  renderAll();
  try {
    const body = offerDraft || offerSettings || { zip: '', retailers: [] };
    const d = kind === 'save'
      ? await api('POST', '/api/offers/settings', { zip: body.zip, retailers: body.retailers })
      : await api('POST', '/api/offers/test', {});
    offerSettings = d;
    saveJSON('notes.offerSettings', d);
    if (kind === 'save') { offerDraft = null; toast('Gespeichert – Angebote werden geprüft'); }
  } catch (e) {
    toast(e.offline ? 'Dafür brauchst du eine Verbindung' : e.message);
  } finally {
    offerBusy = '';
    renderAll();
  }
}
function toggleOffers(list) {
  const on = !list.offers;
  change({ kind: 'list.offers', id: list.id, on });
  if (!on) { toast('Angebotsprüfung aus'); return; }
  const s = offerSettings;
  if (!s || !s.zip || !s.retailers || !s.retailers.length) {
    openSheet(`<h2>Fast geschafft</h2>
      <p class="sheet-text">Damit Notes Angebote findet, wähle einmal deine Postleitzahl und deine Märkte.</p>
      <div class="sheet-actions"><button class="btn" data-action="close-sheet">Später</button>
      <a class="btn primary" href="#/einstellungen">Zu den Einstellungen</a></div>`);
  } else {
    toast('Angebote werden geprüft …');
  }
}

function stepsHtml(it) {
  const steps = (it.steps || []).slice().sort((a, b) => (a.position - b.position) || a.id.localeCompare(b.id));
  return steps.map((st) => `
    <div class="step ${st.done ? 'done' : ''}" data-step="${st.id}">
      <button class="check step-check" data-action="toggle-step" data-id="${st.id}" aria-label="${st.done ? 'Wieder öffnen' : 'Abhaken'}">${I.check}</button>
      <input class="step-title" data-step-title="${st.id}" value="${esc(st.title)}" maxlength="300" enterkeyhint="done" aria-label="Unteraufgabe">
      <button class="icon-btn step-del" data-action="delete-step" data-id="${st.id}" aria-label="Unteraufgabe löschen">${I.close}</button>
    </div>`).join('');
}
function findStep(id) {
  for (const k in S.items) {
    const st = (S.items[k].steps || []).find((x) => x.id === id);
    if (st) return st;
  }
  return null;
}
function refreshSteps() {
  const it = panelItemId && S.items[panelItemId];
  const sl = $('#d-steps');
  if (it && sl) sl.innerHTML = stepsHtml(it);
}

function autosize(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}

const typingTimers = {};
function debounced(key, fn, ms = 400) {
  clearTimeout(typingTimers[key]);
  typingTimers[key] = setTimeout(fn, ms);
}
function flushTyping() {
  for (const k in typingTimers) { clearTimeout(typingTimers[k]); }
  const t = $('#d-title');
  const n = $('#d-note');
  if (panelItemId && S.items[panelItemId]) {
    const it = S.items[panelItemId];
    const f = {};
    if (t && t.value.trim() && t.value.trim() !== it.title) f.title = t.value.trim();
    if (n && n.value !== it.note) f.note = n.value;
    if (Object.keys(f).length) change({ kind: 'item.put', id: panelItemId, fields: f });
  }
}

function closePanel() {
  flushTyping();
  const r = route();
  goBack(r.view === 'planned' ? '#/geplant' : `#/l/${r.listId}`);
}

// ---------------------------------------------------------------- Aktionen
function toggleItem(id) {
  const it = S.items[id];
  if (!it) return;
  const done = !it.done;
  if (done) {
    recentlyDone.set(id, Date.now());
    setTimeout(() => collapseDone(id), LINGER_MS);
    if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* egal */ }
  } else {
    recentlyDone.delete(id);
  }
  const fields = { done };
  if (!done) fields.position = nextPosition(it.listId);
  change({ kind: 'item.put', id, fields });
}

// Abgehakten Punkt weich zusammenklappen, damit die Liste nicht springt
function collapseDone(id) {
  if (!recentlyDone.has(id)) return;
  const el = document.querySelector(`#main .item[data-id="${id}"]`);
  const finish = () => {
    recentlyDone.delete(id);
    collapsing.delete(id);
    renderAll();
  };
  if (!el || !el.closest('.items:not(.done-list)') || matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
  collapsing.add(id);
  el.style.height = `${el.offsetHeight}px`;
  el.classList.add('collapsing');
  el.getBoundingClientRect(); // Startzustand festhalten
  el.style.height = '0px';
  setTimeout(finish, 260);
}

function nextPosition(listId) {
  const items = itemsOf(listId);
  return items.length ? Math.max(...items.map((i) => i.position || 0)) + 1 : 1;
}

function addItems(listId, raw) {
  const titles = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (const title of titles) {
    // Gibt es den Punkt schon als erledigt? Dann einfach wieder öffnen (z. B. „Milch“ auf der Einkaufsliste)
    const existing = itemsOf(listId).find((i) => i.done && i.title.toLowerCase() === title.toLowerCase());
    if (existing) {
      change({ kind: 'item.put', id: existing.id, fields: { done: false, position: nextPosition(listId) } });
      continue;
    }
    const already = itemsOf(listId).find((i) => !i.done && i.title.toLowerCase() === title.toLowerCase());
    if (already) { toast(`„${title}“ steht schon drauf`); continue; }
    change({ kind: 'item.put', id: newId(), fields: { listId, title, position: nextPosition(listId) } });
  }
  const box = $('.items');
  if (box) requestAnimationFrame(() => { const last = box.querySelector('.item:last-of-type'); if (last) last.scrollIntoView({ block: 'nearest' }); });
}

function createList({ name, emoji, color }) {
  const id = newId();
  change({ kind: 'list.put', id, name, emoji, color });
  go(`#/l/${id}`);
}

// ---------------------------------------------------------------- Dialoge (Sheets)
function openSheet(html, onMount) {
  const sheet = $('#sheet');
  sheet.innerHTML = `<div class="sheet-backdrop" data-action="close-sheet"></div><div class="sheet-card" role="dialog">${html}</div>`;
  sheet.hidden = false;
  requestAnimationFrame(() => sheet.classList.add('show'));
  if (onMount) onMount(sheet);
}
function closeSheet() {
  const sheet = $('#sheet');
  if (sheet.hidden) return;
  sheet.classList.remove('show');
  sheet.hidden = true;
  sheet.innerHTML = '';
}

function confirmSheet(text, okLabel, danger = true) {
  return new Promise((resolve) => {
    openSheet(`<p class="sheet-text">${text}</p>
      <div class="sheet-actions">
        <button class="btn" data-x="no">Abbrechen</button>
        <button class="btn ${danger ? 'danger-fill' : 'primary'}" data-x="yes">${esc(okLabel)}</button>
      </div>`, (sheet) => {
      sheet.querySelector('[data-x="no"]').onclick = () => { closeSheet(); resolve(false); };
      sheet.querySelector('[data-x="yes"]').onclick = () => { closeSheet(); resolve(true); };
      sheet.querySelector('.sheet-backdrop').onclick = () => { closeSheet(); resolve(false); };
    });
  });
}

function listEditSheet(list) {
  const cur = list ? { ...list } : { name: '', emoji: '📝', color: 'blue' };
  const html = `
    <h2>${list ? 'Liste bearbeiten' : 'Neue Liste'}</h2>
    <form data-form="list" class="stack">
      <div class="name-row"><span class="tile big" id="le-preview" style="--lc:${COLORS[cur.color]}">${esc(cur.emoji)}</span>
        <input name="name" id="le-name" value="${esc(cur.name)}" placeholder="Name der Liste" maxlength="100" required autocomplete="off"></div>
      <div class="emoji-grid">${EMOJIS.map((e) => `<button type="button" class="emoji-btn ${e === cur.emoji ? 'sel' : ''}" data-emoji="${e}">${e}</button>`).join('')}</div>
      <div class="color-row">${Object.entries(COLORS).map(([k, v]) => `<button type="button" class="swatch ${k === cur.color ? 'sel' : ''}" data-color="${k}" style="--sw:${v}" aria-label="${k}"></button>`).join('')}</div>
      <div class="sheet-actions">
        <button type="button" class="btn" data-action="close-sheet">Abbrechen</button>
        <button type="submit" class="btn primary">${list ? 'Speichern' : 'Erstellen'}</button>
      </div>
    </form>`;
  openSheet(html, (sheet) => {
    const form = sheet.querySelector('form');
    const preview = sheet.querySelector('#le-preview');
    sheet.querySelectorAll('[data-emoji]').forEach((b) => b.addEventListener('click', () => {
      cur.emoji = b.dataset.emoji;
      sheet.querySelectorAll('[data-emoji]').forEach((x) => x.classList.toggle('sel', x === b));
      preview.textContent = cur.emoji;
    }));
    sheet.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => {
      cur.color = b.dataset.color;
      sheet.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('sel', x === b));
      preview.style.setProperty('--lc', COLORS[cur.color]);
    }));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const name = form.name.value.trim();
      if (!name) return;
      closeSheet();
      if (list) change({ kind: 'list.put', id: list.id, name, emoji: cur.emoji, color: cur.color });
      else createList({ name, emoji: cur.emoji, color: cur.color });
    });
    if (!list) setTimeout(() => sheet.querySelector('#le-name').focus(), 50);
  });
}

function shareSheet(list) {
  const others = S.users.filter((u) => u.id !== me.id);
  const sel = new Set(list.sharedWith);
  const html = `
    <h2>„${esc(list.name)}“ teilen</h2>
    ${others.length ? `<p class="muted">Wer soll die Liste sehen und bearbeiten können?</p>
    <div class="share-list">${others.map((u) => `
      <label class="share-row"><span class="avatar">${initials(u.name)}</span><span class="grow">${esc(u.name)}</span>
        <input type="checkbox" value="${u.id}" ${sel.has(u.id) ? 'checked' : ''}><span class="switch"></span></label>`).join('')}</div>
    <div class="sheet-actions">
      <button class="btn" data-action="close-sheet">Abbrechen</button>
      <button class="btn primary" data-x="save">Speichern</button>
    </div>` : `<p class="muted">Es gibt noch keine weiteren Personen. ${me.isAdmin ? 'In den Einstellungen kannst du Familienmitglieder hinzufügen.' : 'Bitte den Verwalter, Personen hinzuzufügen.'}</p>
    <div class="sheet-actions">${me.isAdmin ? '<a class="btn primary" href="#/einstellungen">Zu den Einstellungen</a>' : '<button class="btn" data-action="close-sheet">OK</button>'}</div>`}`;
  openSheet(html, (sheet) => {
    const save = sheet.querySelector('[data-x="save"]');
    if (save) save.onclick = () => {
      const ids = [...sheet.querySelectorAll('input[type=checkbox]:checked')].map((c) => Number(c.value));
      closeSheet();
      change({ kind: 'list.share', id: list.id, userIds: ids });
      toast(ids.length ? 'Geteilt' : 'Nicht mehr geteilt');
    };
  });
}

function listMenu(list) {
  const isOwner = list.ownerId === me.id;
  const doneCount = itemsOf(list.id).filter((i) => i.done).length;
  const html = `
    <div class="menu-head"><span class="tile" style="--lc:${listColor(list)}">${esc(list.emoji)}</span><strong>${esc(list.name)}</strong></div>
    ${isOwner ? '' : `<p class="muted small">Geteilt von ${esc(userName(list.ownerId))}</p>`}
    <div class="menu">
      ${isOwner ? `<button data-m="edit">✏️ Name, Symbol & Farbe</button>
      <button data-m="share">👥 Teilen${list.sharedWith.length ? ` <span class="muted">(${list.sharedWith.length})</span>` : ''}</button>` : ''}
      <button data-m="offers">🏷️ Angebote prüfen <span class="muted">(${list.offers ? 'an' : 'aus'})</span></button>
      <button data-m="sort">↕️ Sortieren <span class="muted">(${SORTS[list.sort] || SORTS.added})</span></button>
      ${doneCount ? `<button data-m="clear">🧹 Erledigte löschen <span class="muted">(${doneCount})</span></button>` : ''}
      ${isOwner ? '<button data-m="delete" class="danger">🗑️ Liste löschen</button>' : '<button data-m="leave" class="danger">🚪 Liste verlassen</button>'}
    </div>`;
  openSheet(html, (sheet) => {
    sheet.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', async () => {
      const m = b.dataset.m;
      closeSheet();
      if (m === 'edit') listEditSheet(list);
      if (m === 'share') shareSheet(list);
      if (m === 'sort') sortSheet(list);
      if (m === 'offers') toggleOffers(list);
      if (m === 'clear') {
        if (await confirmSheet(`${doneCount} erledigte ${doneCount === 1 ? 'Punkt' : 'Punkte'} endgültig löschen?`, 'Löschen')) {
          change({ kind: 'list.clearDone', id: list.id });
        }
      }
      if (m === 'delete') {
        if (await confirmSheet(`„${esc(list.name)}“ mit allen Punkten löschen?${list.sharedWith.length ? ' Sie verschwindet auch bei allen, mit denen sie geteilt ist.' : ''}`, 'Liste löschen')) {
          location.replace('#/');
          change({ kind: 'list.delete', id: list.id });
        }
      }
      if (m === 'leave') {
        if (await confirmSheet(`„${esc(list.name)}“ verlassen? Die Liste bleibt bei ${esc(userName(list.ownerId))} erhalten.`, 'Verlassen')) {
          location.replace('#/');
          change({ kind: 'list.delete', id: list.id });
        }
      }
    }));
  });
}

function resetPwSheet(user) {
  openSheet(`<h2>Passwort für ${esc(user.name)}</h2>
    <form class="stack" data-x="form">
      <input type="password" name="password" placeholder="Neues Passwort (mind. 6 Zeichen)" minlength="6" required autocomplete="new-password">
      <div class="sheet-actions"><button type="button" class="btn" data-action="close-sheet">Abbrechen</button>
      <button class="btn primary" type="submit">Speichern</button></div>
    </form>`, (sheet) => {
    const form = sheet.querySelector('form');
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await api('POST', '/api/users/password', { id: user.id, password: form.password.value });
        closeSheet();
        toast('Passwort gesetzt');
      } catch (e) { toast(e.offline ? 'Dafür brauchst du eine Verbindung' : e.message); }
    });
  });
}

// ---------------------------------------------------------------- Ereignisse
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const r = route();
  const list = r.view === 'list' ? S.lists[r.listId] : null;
  switch (a) {
    case 'toggle': ev.preventDefault(); toggleItem(el.dataset.id); break;
    case 'back': goBack('#/'); break;
    case 'new-list': listEditSheet(null); break;
    case 'suggest': createList(SUGGESTIONS[Number(el.dataset.i)]); break;
    case 'list-menu': if (list) listMenu(list); break;
    case 'share': if (list) shareSheet(list); break;
    case 'toggle-done':
      prefs.showDone[el.dataset.id] = !prefs.showDone[el.dataset.id];
      savePrefs();
      renderAll();
      break;
    case 'close-panel': closePanel(); break;
    case 'close-sheet': closeSheet(); break;
    case 'delete-item': {
      const id = el.dataset.id;
      const it = S.items[id];
      if (!it) break;
      for (const k in typingTimers) clearTimeout(typingTimers[k]);
      panelItemId = null;
      closePanel();
      change({ kind: 'item.delete', id });
      const snapshot = { ...it, photos: (it.photos || []).slice(), steps: (it.steps || []).map((x) => ({ ...x })) };
      toastUndo(`„${it.title}“ gelöscht`, () => {
        change({ kind: 'item.restore', id, snapshot });
      });
      break;
    }
    case 'set-due': {
      if (!panelItemId) break;
      change({ kind: 'item.put', id: panelItemId, fields: { due: el.dataset.due || null } });
      renderAll(true);
      break;
    }
    case 'reset-pw': {
      const u = S.users.find((x) => x.id === Number(el.dataset.id));
      if (u) resetPwSheet(u);
      break;
    }
    case 'logout': logout(); break;
    case 'of-retailer': {
      const base = offerDraft || offerSettings || { zip: '', retailers: [] };
      const rName = el.dataset.r;
      const set = new Set(base.retailers || []);
      if (set.has(rName)) set.delete(rName); else set.add(rName);
      offerDraft = { ...base, zip: ($('#of-zip') || {}).value ?? base.zip, retailers: [...set] };
      renderAll();
      break;
    }
    case 'of-save': offerRequest('save'); break;
    case 'copy-mcp': {
      const url = `${location.origin}/mcp`;
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Adresse kopiert'))
        .catch(() => { const r = document.createRange(); r.selectNodeContents($('#mcp-url')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); toast('Adresse markiert – jetzt kopieren'); });
      break;
    }
    case 'revoke-conn': {
      const id = el.dataset.id;
      confirmSheet('Diesen Assistenten trennen? Er kann dann nichts mehr auf deine Listen schreiben.', 'Trennen').then((ok) => {
        if (!ok) return;
        api('POST', '/api/connections/revoke', { id }).then((d) => { connections = d.connections || []; renderAll(); toast('Getrennt'); })
          .catch((e) => toast(e.offline ? 'Dafür brauchst du eine Verbindung' : e.message));
      });
      break;
    }
    case 'of-test': offerRequest('test'); break;
    case 'toggle-step': {
      ev.preventDefault();
      const st = findStep(el.dataset.id);
      if (!st) break;
      change({ kind: 'step.put', id: st.id, fields: { done: !st.done } });
      refreshSteps();
      if (!st.done === false && navigator.vibrate) try { navigator.vibrate(10); } catch { /* egal */ }
      break;
    }
    case 'delete-step': {
      change({ kind: 'step.delete', id: el.dataset.id });
      refreshSteps();
      break;
    }
    case 'changelog': showChangelog(true); break;
    case 'cycle-theme': {
      const order = ['auto', 'light', 'dark'];
      setTheme(order[(order.indexOf(prefs.theme) + 1) % order.length]);
      toast(`Design: ${THEMES[prefs.theme]}`);
      break;
    }
    case 'set-theme': setTheme(el.dataset.theme); break;
    case 'close-viewer': goBack(itemHash(r)); break;
    case 'delete-photo': {
      const pid = el.dataset.id;
      confirmSheet('Dieses Foto löschen?', 'Löschen').then((ok) => {
        if (!ok) return;
        location.replace(itemHash(route()));
        change({ kind: 'photo.delete', id: pid });
      });
      break;
    }
    default:
  }
});

document.addEventListener('submit', async (ev) => {
  const form = ev.target.closest('form[data-form]');
  if (!form) return;
  const kind = form.dataset.form;
  if (kind === 'list') return; // eigener Handler im Sheet
  ev.preventDefault();
  if (kind === 'step') {
    const input = form.querySelector('input');
    const title = input.value.trim();
    const it = panelItemId && S.items[panelItemId];
    if (!title || !it) return;
    input.value = '';
    const steps = it.steps || [];
    const position = steps.length ? Math.max(...steps.map((x) => x.position || 0)) + 1 : 1;
    change({ kind: 'step.put', id: newId(), itemId: it.id, fields: { title, position } });
    refreshSteps();
    input.focus();
    return;
  }
  if (kind === 'add') {
    const input = form.querySelector('input');
    const v = input.value;
    if (!v.trim()) return;
    input.value = '';
    addItems(form.dataset.list, v);
    input.focus();
  }
  if (kind === 'password') {
    try {
      await api('POST', '/api/password', { old: form.old.value, password: form.password.value });
      form.reset();
      toast('Passwort geändert');
    } catch (e) { toast(e.offline ? 'Dafür brauchst du eine Verbindung' : e.message); }
  }
  if (kind === 'add-user') {
    try {
      await api('POST', '/api/users', { name: form.name.value, password: form.password.value });
      toast(`${form.name.value.trim()} hinzugefügt`);
      form.reset();
      sync();
    } catch (e) { toast(e.offline ? 'Dafür brauchst du eine Verbindung' : e.message); }
  }
});

document.addEventListener('paste', (ev) => {
  // Mehrere Zeilen einfügen = mehrere Punkte
  const input = ev.target;
  if (input.id !== 'add-input') return;
  const t = (ev.clipboardData || window.clipboardData).getData('text');
  if (t && /\n/.test(t.trim())) {
    ev.preventDefault();
    addItems(input.form.dataset.list, t);
  }
});

document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.id === 'of-zip') {
    const base = offerDraft || offerSettings || { zip: '', retailers: [] };
    offerDraft = { ...base, zip: el.value.replace(/\D/g, '').slice(0, 5) };
    return;
  }
  if (!panelItemId) return;
  if (el.dataset && el.dataset.stepTitle) {
    const id = el.dataset.stepTitle;
    debounced(`step-${id}`, () => {
      const st = findStep(id);
      const v = el.value.trim();
      if (st && v && v !== st.title) change({ kind: 'step.put', id, fields: { title: v } });
    });
  }
  if (el.id === 'd-title') {
    autosize(el);
    debounced('title', () => {
      const v = el.value.replace(/\n/g, ' ').trim();
      if (v && S.items[panelItemId] && v !== S.items[panelItemId].title) change({ kind: 'item.put', id: panelItemId, fields: { title: v } });
    });
  }
  if (el.id === 'd-note') {
    autosize(el);
    debounced('note', () => {
      if (S.items[panelItemId] && el.value !== S.items[panelItemId].note) change({ kind: 'item.put', id: panelItemId, fields: { note: el.value } });
    }, 600);
  }
});

document.addEventListener('keydown', (ev) => {
  if (ev.target.id === 'd-title' && ev.key === 'Enter') { ev.preventDefault(); ev.target.blur(); }
  if (ev.target.dataset && ev.target.dataset.stepTitle && ev.key === 'Enter') { ev.preventDefault(); ev.target.blur(); }
  if (ev.key === 'Escape') {
    if (!$('#sheet').hidden) closeSheet();
    else if (!$('#viewer').hidden) goBack(itemHash(route()));
    else if (panelItemId) closePanel();
  }
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (!panelItemId) return;
  if (el.matches('[data-photo-input]')) {
    const files = [...(el.files || [])];
    el.value = '';
    if (files.length) addPhotos(panelItemId, files);
    return;
  }
  if (el.id === 'd-due') {
    change({ kind: 'item.put', id: panelItemId, fields: { due: el.value || null } });
    renderAll(true);
  }
  if (el.id === 'd-aisle') {
    const it = S.items[panelItemId];
    if (it) {
      change({ kind: 'aisle.set', word: aisleKey(it.title), aisle: el.value });
      toast(`„${aisleKey(it.title)}“ steht ab jetzt unter ${AISLES[el.value][1]}`);
    }
  }
  if (el.id === 'd-list') {
    const id = panelItemId;
    change({ kind: 'item.put', id, fields: { listId: el.value, position: nextPosition(el.value) } });
    const r = route();
    if (r.view === 'list') location.replace(`#/l/${el.value}/i/${id}`);
    toast(`Verschoben nach „${S.lists[el.value].name}“`);
  }
});

window.addEventListener('pagehide', flushTyping);
document.addEventListener('focusout', (ev) => {
  const el = ev.target;
  if (!(el.dataset && el.dataset.stepTitle)) return;
  const id = el.dataset.stepTitle;
  clearTimeout(typingTimers[`step-${id}`]);
  const st = findStep(id);
  if (!st) return;
  const v = el.value.trim();
  if (!v) change({ kind: 'step.delete', id });
  else if (v !== st.title) change({ kind: 'step.put', id, fields: { title: v } });
  setTimeout(() => { const sl = $('#d-steps'); if (sl && !sl.contains(document.activeElement)) refreshSteps(); }, 0);
});

// ---------------------------------------------------------------- Listen per Ziehen sortieren
// Handy: Liste kurz gedrückt halten, dann ziehen. Computer: mit gedrückter Maustaste ziehen.
let drag = null;
let pendingDrag = null;
let suppressClick = false;
let sideDirty = false;

function cancelPendingDrag() {
  if (pendingDrag) clearTimeout(pendingDrag.timer);
  pendingDrag = null;
}

function startDrag(p) {
  clearTimeout(p.timer);
  pendingDrag = null;
  if (!p.row.isConnected) p.row = document.querySelector(`#side a.list-row[data-list="${p.row.dataset.list}"]`);
  if (!p.row) return;
  const rows = [...document.querySelectorAll('#side a.list-row[data-list]')].map((el) => {
    const rect = el.getBoundingClientRect();
    return { el, id: el.dataset.list, top: rect.top, h: rect.height };
  });
  const index = rows.findIndex((x) => x.el === p.row);
  if (index < 0 || rows.length < 2) return;
  const step = rows.length > 1 ? Math.abs(rows[1].top - rows[0].top) : rows[0].h + 4;
  drag = { rows, index, target: index, step, startY: p.y, pointerId: p.pointerId };
  p.row.classList.add('dragging');
  document.body.classList.add('is-dragging');
  rows.forEach((x) => { if (x.el !== p.row) x.el.classList.add('shifting'); });
  if (navigator.vibrate) try { navigator.vibrate(15); } catch { /* egal */ }
}

function moveDrag(y) {
  const d = drag;
  const me0 = d.rows[d.index];
  const minDy = d.rows[0].top - me0.top;
  const maxDy = d.rows[d.rows.length - 1].top - me0.top;
  const dy = Math.max(minDy - 12, Math.min(maxDy + 12, y - d.startY));
  me0.el.style.transform = `translateY(${dy}px) scale(1.02)`;
  const center = me0.top + me0.h / 2 + dy;
  let target = 0;
  d.rows.forEach((x, i) => { if (i !== d.index && x.top + x.h / 2 < center) target++; });
  d.target = target;
  d.rows.forEach((x, i) => {
    if (i === d.index) return;
    let shift = 0;
    if (d.index < target && i > d.index && i <= target) shift = -d.step;
    if (d.index > target && i >= target && i < d.index) shift = d.step;
    x.el.style.transform = shift ? `translateY(${shift}px)` : '';
  });
}

function endDrag() {
  const d = drag;
  drag = null;
  document.body.classList.remove('is-dragging');
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 400);
  const ids = d.rows.map((x) => x.id);
  const [moved] = ids.splice(d.index, 1);
  ids.splice(d.target, 0, moved);
  const me0 = d.rows[d.index].el;
  // Sanft an den neuen Platz gleiten lassen, dann neu zeichnen
  me0.style.transform = `translateY(${(d.target - d.index) * d.step}px)`;
  me0.classList.remove('dragging');
  me0.classList.add('dropping');
  setTimeout(() => {
    if (d.target !== d.index) change({ kind: 'list.order', ids });
    else renderAll();
  }, 180);
}

document.addEventListener('pointerdown', (e) => {
  const row = e.target.closest('#side a.list-row[data-list]');
  if (!row || e.button > 0 || drag) return;
  const p = { row, x: e.clientX, y: e.clientY, pointerId: e.pointerId, type: e.pointerType, timer: null };
  pendingDrag = p;
  if (e.pointerType !== 'mouse') p.timer = setTimeout(() => startDrag(p), 350);
});
document.addEventListener('pointermove', (e) => {
  if (pendingDrag && e.pointerId === pendingDrag.pointerId) {
    const dx = Math.abs(e.clientX - pendingDrag.x);
    const dy = Math.abs(e.clientY - pendingDrag.y);
    if (pendingDrag.type === 'mouse') { if (dy > 6) startDrag(pendingDrag); } else if (dx > 8 || dy > 8) cancelPendingDrag();
  }
  if (drag && e.pointerId === drag.pointerId) { e.preventDefault(); moveDrag(e.clientY); }
});
const pointerEnd = (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag();
  else if (pendingDrag && e.pointerId === pendingDrag.pointerId) {
    cancelPendingDrag();
    // Aufgeschobenes Neuzeichnen erst nach dem Antippen, sonst geht der Tipp verloren
    if (sideDirty) setTimeout(() => { if (!drag && !pendingDrag && sideDirty) { sideDirty = false; renderSide(route()); } }, 60);
  }
};
document.addEventListener('pointerup', pointerEnd);
document.addEventListener('pointercancel', pointerEnd);
document.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if (drag || pendingDrag) e.preventDefault(); });
document.addEventListener('click', (e) => {
  if (suppressClick && e.target.closest('#side')) { e.preventDefault(); e.stopPropagation(); suppressClick = false; }
}, true);

// ---------------------------------------------------------------- Hinweise
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  if (t.classList.contains('sticky')) return; // Update-Hinweis nicht überdecken
  t.innerHTML = `<span>${esc(msg)}</span>`;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
function toastUndo(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span><button>Rückgängig</button>`;
  t.classList.add('show');
  t.querySelector('button').onclick = () => { undo(); t.classList.remove('show'); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 5000);
}

// ---------------------------------------------------------------- Anmeldung
function showAuth(mode, offlineNote = false) {
  if (es) { es.close(); es = null; }
  document.body.className = 'auth';
  $('#panel').hidden = true;
  const setup = mode === 'setup';
  $('#side').innerHTML = '';
  $('#main').innerHTML = `
    <div class="auth-box">
      <span class="logo big">${I.check}</span>
      <h1>${setup ? 'Willkommen bei Notes' : 'Notes'}</h1>
      <p class="muted">${setup ? 'Lege dein Konto an. Du wirst Verwalter und kannst danach die Familie hinzufügen.' : 'Bitte anmelden.'}</p>
      ${offlineNote ? '<p class="note">Keine Verbindung zum Server. Bitte später erneut versuchen.</p>' : ''}
      <form id="auth-form" class="stack">
        <input name="name" placeholder="Name" autocomplete="username" autocapitalize="words" maxlength="40" required>
        <input type="password" name="password" placeholder="Passwort${setup ? ' (mind. 6 Zeichen)' : ''}" autocomplete="${setup ? 'new-password' : 'current-password'}" required>
        ${setup ? '<input type="password" name="password2" placeholder="Passwort wiederholen" autocomplete="new-password" required>' : ''}
        <button class="btn primary wide" type="submit">${setup ? 'Konto anlegen' : 'Anmelden'}</button>
        <p class="auth-error" id="auth-error"></p>
      </form>
    </div>`;
  const form = $('#auth-form');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('#auth-error');
    err.textContent = '';
    if (setup && form.password.value !== form.password2.value) { err.textContent = 'Die Passwörter stimmen nicht überein.'; return; }
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const d = await api('POST', setup ? '/api/setup' : '/api/login', { name: form.name.value, password: form.password.value });
      startApp(d.user);
    } catch (e) {
      err.textContent = e.offline ? 'Keine Verbindung zum Server.' : e.message;
    } finally { btn.disabled = false; }
  });
}

function startApp(user) {
  me = user;
  saveJSON('notes.me', me);
  loadUserData();
  authed = true;
  document.body.className = '';
  renderAll(true);
  connectEvents();
  loadPendingPhotos().then(() => { renderAll(); sync(); });
}

async function logout() {
  if (outbox.length && !(await confirmSheet('Es gibt noch nicht übertragene Änderungen. Trotzdem abmelden? Sie gehen dann verloren.', 'Abmelden'))) return;
  try { await api('POST', '/api/logout'); } catch { /* auch offline lokal abmelden */ }
  try {
    localStorage.removeItem(stateKey());
    localStorage.removeItem(outboxKey());
    localStorage.removeItem('notes.me');
  } catch { /* egal */ }
  me = null; S = null; outbox = []; authed = false;
  pendingPhotos.clear();
  location.replace('#/');
  showAuth('login');
}

// ---------------------------------------------------------------- Updates der App
const bootedAt = Date.now();
let appVersion = '';
function setupUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return; // allererste Installation: nichts zu tun
    const busy = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (Date.now() - bootedAt < 5000 && !busy && !outbox.length) {
      // Gerade erst geöffnet: still neu laden, man merkt nur ein kurzes Blinzeln
      reloading = true;
      location.reload();
      return;
    }
    showUpdateToast();
  });
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => {});
}
function showUpdateToast() {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.innerHTML = '<span>Neue Version verfügbar</span><button>Jetzt laden</button>';
  t.classList.add('show', 'sticky');
  t.querySelector('button').onclick = () => { flushTyping(); location.reload(); };
}

async function boot() {
  setupUpdates();
  const saved = loadJSON('notes.me', null);
  if (saved) {
    // Sofort mit den gespeicherten Daten starten – auch ohne Netz
    me = saved;
    loadUserData();
    authed = true;
    await loadPendingPhotos();
    renderAll(true);
    try {
      const s = await api('GET', '/api/status');
      appVersion = s.version ? `${s.version} · ${s.build}` : '';
      if (!s.user) { authed = false; showAuth(s.setup ? 'setup' : 'login'); return; }
      if (s.user.id !== me.id) { startApp(s.user); return; }
      me = s.user;
      setOnline(true);
    } catch (e) {
      setOnline(false);
    }
    connectEvents();
    sync();
    return;
  }
  try {
    const s = await api('GET', '/api/status');
    appVersion = s.version ? `${s.version} · ${s.build}` : '';
    if (s.user) startApp(s.user);
    else showAuth(s.setup ? 'setup' : 'login');
  } catch {
    showAuth('login', true);
  }
}

boot();
