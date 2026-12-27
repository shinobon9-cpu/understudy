// ---------- Understudy engine: storage, card files, prompt building, AI calls ----------
const INART = !!(window.claude && window.claude.use); // running as a private Claude page?
const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const tok = s => Math.ceil((s || '').length / 4);
const clone = o => JSON.parse(JSON.stringify(o));
const getP = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
const setP = (o, p, v) => { const k = p.split('.'), l = k.pop(); k.reduce((a, x) => a[x] ??= {}, o)[l] = v; };

const S = { chars: {}, books: {}, personas: {}, presets: {}, chats: {}, sounds: {}, prefs: {}, keys: {}, open: {}, local: false };
const CAP = {};

const DEF_PREFS = { id: 'prefs', v: 2, skin: 'onyx', size: 16, style: 'script', sort: 'recent', preset: '', persona: '', books: [], hideMature: false, enterSends: false, showTokens: true, rules: [], css: '', stage: true, bgDim: 45, speech: '', action: '', tier: 'default', view: 'posters', snd: false, sndAuto: true, sndNew: true, sndBg: 55, sndFx: 70 };
const DEF_PRESET = {
  name: 'House preset', api: 'openrouter', model: '',
  pre: 'You are co-writing an ongoing, interactive story with {{user}}. You play {{char}} and any side characters the scene needs; {{user}} is played only by the other writer, so never decide what {{user}} says, thinks or does.\n\nStay true to {{char}}\'s voice, knowledge and motives. Move the scene forward with concrete action and natural dialogue, and leave {{user}} something to respond to. Put actions and description in *asterisks* and speech in "double quotes". Everyone in a romantic or sexual situation is an adult.',
  post: '', imp: 'Write {{user}}\'s next message in the story, in {{user}}\'s own voice and in the style of their earlier messages. Write only that message.',
  sum: 'Summarise the story so far as notes for a co-writer picking it up later. Cover events in order, relationships and how they changed, promises, secrets, injuries, items, places and where things stand right now. Past tense, no commentary, under 400 words.',
  prefill: '', note: '', noteDepth: 4, names: false, noEmoji: false, stream: true, autosum: false, sumEvery: 20,
  temperature: '', repetition_penalty: '', frequency_penalty: '', presence_penalty: '', top_p: '', top_k: '', min_p: '', min_tokens: '', max_tokens: 1200, context: 32000, length: '', trim: false, stop: ['{{user}}:'],
  ttsAuto: false, ttsVoice: '', ttsRate: 1, ttsPitch: 1, ttsSpeech: false
};
const PROVIDERS = {
  openrouter: { n: 'OpenRouter', u: 'https://openrouter.ai/api/v1', k: 'https://openrouter.ai/keys', p: 'temperature repetition_penalty frequency_penalty presence_penalty top_p top_k min_p' },
  openai: { n: 'OpenAI', u: 'https://api.openai.com/v1', k: 'https://platform.openai.com/api-keys', p: 'temperature frequency_penalty presence_penalty top_p' },
  anthropic: { n: 'Anthropic', u: 'https://api.anthropic.com/v1', k: 'https://console.anthropic.com/settings/keys', p: 'temperature top_p top_k' },
  google: { n: 'Google Gemini', u: 'https://generativelanguage.googleapis.com/v1beta/openai', k: 'https://aistudio.google.com/apikey', p: 'temperature top_p' },
  mistral: { n: 'Mistral', u: 'https://api.mistral.ai/v1', k: 'https://console.mistral.ai/api-keys', p: 'temperature top_p' },
  deepseek: { n: 'DeepSeek', u: 'https://api.deepseek.com', k: 'https://platform.deepseek.com/api_keys', p: 'temperature frequency_penalty presence_penalty top_p' },
  custom: { n: 'Custom / proxy', u: '', k: '', p: 'temperature repetition_penalty frequency_penalty presence_penalty top_p top_k min_p min_tokens' }
};
const blankChar = () => ({ id: uid(), name: '', tagline: '', desc: '', personality: '', scenario: '', first: '', alts: [], examples: '', system: '', post: '', note: '', noteDepth: 4, creatorNotes: '', tags: [], books: [], avatar: '', pics: [], bg: '', expr: {}, voice: '', sound: '', look: false, looks: '', looksOf: '', fav: false, rating: 0, folder: '', mature: false, private: '', created: Date.now(), updated: Date.now() });
const blankEntry = () => ({ id: uid(), name: '', keys: [], keys2: [], content: '', on: true, constant: false, selective: false, cased: false, prob: 100, order: 100, pos: 'before', depth: 4 });
const blankBook = () => ({ id: uid(), name: 'New lorebook', desc: '', scan: 4, budget: 1500, recursive: false, entries: [], updated: Date.now() });

// ---------- storage: IndexedDB, or the page's own private database inside Claude ----------
const idb = {
  d: null,
  open() { return this.d ? Promise.resolve(this.d) : new Promise((ok, no) => { const r = indexedDB.open('understudy', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(this.d = r.result); r.onerror = () => no(r.error); }); },
  async tx(mode, fn) { const d = await this.open(); return new Promise((ok, no) => { const t = d.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); },
  all(col, chat) { const p = col + '/' + (chat ? chat + '.' : ''); return this.tx('readonly', s => s.getAll(IDBKeyRange.bound(p, p + '\uffff'))); },
  put(col, o) { return this.tx('readwrite', s => s.put(o, col + '/' + o.id)); },
  del(col, id) { return this.tx('readwrite', s => s.delete(col + '/' + id)); }
};
const remote = {
  col(c) { return CAP.db.collection(`data/users/${CAP.uid}/lists/${c}`); },
  async all(c, chat) {
    const get = () => (chat ? this.col(c).where('chat', '==', chat) : this.col(c)).get();
    let r = await get(); if (r.empty && r.metadata.fromCache) { await new Promise(f => setTimeout(f, 1200)); r = await get(); }
    return r.docs.map(d => clone(d.data()));
  },
  put(c, o) { return this.col(c).doc(o.id).set(o); },
  del(c, id) { return this.col(c).doc(id).delete(); }
};
let store = idb;
const Q = {};
function queue(col, id, op) { // one write at a time per document; newest wins
  const k = col + '/' + id, q = Q[k] ||= {}; q.next = op;
  return q.run ||= (async () => {
    try {
      while (q.next) { const f = q.next; q.next = null; try { await f(); } catch (e) { if (e?.code !== 'unavailable') throw e; await new Promise(r => setTimeout(r, 900)); await f(); } }
    } catch (e) { toast('Could not save: ' + (e?.message || e?.name || e?.code || 'storage error'), 1); }
    finally { delete Q[k]; }
  })();
}
const put = (col, o) => { const v = clone(o); return queue(col, v.id, () => store.put(col, v)); };
const del = (col, id) => queue(col, id, () => store.del(col, id));
const savePrefs = () => put('meta', S.prefs);
const saveKeys = () => idb.put('secret', { ...S.keys, id: 'keys' }).catch(() => toast('Could not save the key on this device', 1)); // keys never leave this device

async function boot() {
  if (INART) {
    const [db, user, sample, assets, dl] = await Promise.all(['db', 'user', 'sample', 'assets', 'downloads'].map(n => claude.use(n).catch(() => null)));
    Object.assign(CAP, { db, sample, assets, dl }); CAP.uid = user && await user.id().catch(() => null);
    CAP.img = sample && (await sample.limits().catch(() => null))?.images;
    if (db && CAP.uid) store = remote; else S.local = true;
  } else { navigator.storage?.persist?.().catch(() => {}); }
  const cols = ['chars', 'books', 'personas', 'presets', 'chats', 'meta', 'sounds'], got = await Promise.all(cols.map(c => store.all(c)));
  cols.forEach((c, i) => S[c] && got[i].forEach(o => S[c][o.id] = o));
  S.prefs = { ...DEF_PREFS, ...(got[5].find(o => o.id === 'prefs') || {}) };
  const op = got[5].find(o => o.id === 'prefs'); if (op && !op.v) { if (op.skin === 'velvet') S.prefs.skin = 'onyx'; if (op.bgDim === 78) S.prefs.bgDim = 45; S.prefs.v = 2; } // one-time move to the new look
  S.keys = (await idb.all('secret').catch(() => []))[0] || {};
}

// ---------- images ----------
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const toBlob = (cv, t, q) => new Promise(r => cv.toBlob(r, t, q));
async function shrink(src, max, png) {
  const own = src instanceof Blob, u = own ? URL.createObjectURL(src) : src, i = await loadImg(u), w = i.naturalWidth || 600, h = i.naturalHeight || 800, k = Math.min(1, max / Math.max(w, h));
  const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k); cv.getContext('2d').drawImage(i, 0, 0, cv.width, cv.height);
  if (own) URL.revokeObjectURL(u); return toBlob(cv, png ? 'image/png' : 'image/jpeg', .84);
}
const dataURL = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
async function saveImg(file, max = 900, png = false) {
  const b = await shrink(file, max, png);
  if (store === idb) return dataURL(b);
  if (!CAP.assets) { toast('Pictures cannot be saved in this view', 1); return ''; }
  return '/_blob/' + (await CAP.assets.upload(b)).id;
}
const unURL = u => { const [h, d] = u.split(','), s = atob(d); return new Blob([Uint8Array.from(s, c => c.charCodeAt(0))], { type: h.slice(5).split(';')[0] }); };
const okImg = u => /^(data:image\/|\/_blob\/|blob:)/.test(u || '') ? u : '';
const hash = s => { let h = 7; for (const c of s || '?') h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
function art(name) { // a painted stand-in portrait for anyone without a picture
  const h = hash(name), P = [['#7d8894', '#3b434d', '#101317', '#ff5b3d'], ['#6f8a90', '#2f4349', '#0d1416', '#e9eef0'], ['#94837c', '#4a3c37', '#161110', '#ffb199'], ['#84808f', '#403c4a', '#131218', '#f2f3f5'], ['#6d7f9b', '#313c50', '#0d1119', '#ff8a73'], ['#8f8b78', '#46432f', '#15140d', '#f4ecd2']][h % 6];
  const [a, b, c, l] = P, x = 90 + h % 120, head = [
    `<path d="M150 150c-46 0-66 44-66 92 0 30-14 52-26 70h184c-12-18-26-40-26-70 0-48-20-92-66-92z" fill="${c}"/><ellipse cx="150" cy="226" rx="34" ry="44" fill="${b}"/><path d="M150 182c19 0 34 20 34 44s-15 44-34 44z" fill="${a}" opacity=".55"/>`,
    `<ellipse cx="150" cy="218" rx="42" ry="52" fill="${b}"/><path d="M150 166c23 0 42 23 42 52s-19 52-42 52z" fill="${a}" opacity=".55"/><path d="M62 196q88-34 176 0l-46-14-10-58q-32-16-64 0l-10 58z" fill="${c}"/>`,
    `<ellipse cx="150" cy="222" rx="42" ry="52" fill="${b}"/><path d="M150 170c23 0 42 23 42 52s-19 52-42 52z" fill="${a}" opacity=".55"/><path d="M104 236c-10-64 14-88 46-88s58 26 46 88c-6-30-20-44-46-46-24 2-40 16-46 46z" fill="${c}"/><circle cx="150" cy="138" r="22" fill="${c}"/>`,
    `<path d="M96 190c0-30 24-50 54-50s54 20 54 50v110H96z" fill="${c}"/><ellipse cx="150" cy="220" rx="38" ry="50" fill="${b}"/><path d="M150 170c21 0 38 22 38 50s-17 50-38 50z" fill="${a}" opacity=".55"/><path d="M110 192q40-34 80 0-6-40-40-40t-40 40z" fill="${c}"/>`][(h >>> 4) % 4];
  const far = (h >>> 7) % 2 ? `<path d="M0 270q70-60 150-20t150-30v180H0z" fill="${b}" opacity=".55"/>` : `<g fill="${b}" opacity=".5"><path d="M10 400V210h46v190zM74 400V160h36v240zM196 400V180h42v220zM250 400V230h44v170z"/></g>`;
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="600" height="800"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><path fill="url(#g)" d="M0 0h300v400H0z"/><circle cx="${x}" cy="96" r="52" fill="${l}"/>${far}<g transform="translate(-30 -78) scale(1.2)"><path d="M40 400c4-78 48-112 110-112s106 34 110 112z" fill="${c}"/><path d="M150 288c62 0 106 34 110 112h-44c-6-60-28-92-66-112z" fill="${b}" opacity=".6"/>${head}</g></svg>`);
}
const bgOf = C => { const b = C.chat.bg, c = charOf(C, C.chat.chars[0]); return b === 'none' ? '' : b === 'avatar' ? pic(c) : okImg(b) || (c.bg === 'none' ? '' : okImg(c.bg) || okImg(c.avatar)); }; // chat's own choice, then the character's, then their portrait
const pic = c => okImg(c?.avatar) || art(c?.name);

// ---------- card files (V1/V2/V3 JSON and PNG) ----------
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const b64e = s => { let r = ''; for (const b of new TextEncoder().encode(s)) r += String.fromCharCode(b); return btoa(r); };
const b64d = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
function pngText(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), L = new TextDecoder('latin1'), o = {};
  if (u.length < 8 || v.getUint32(0) !== 0x89504e47) return o;
  for (let p = 8; p + 12 <= u.length;) {
    const n = v.getUint32(p), t = L.decode(u.subarray(p + 4, p + 8)), d = u.subarray(p + 8, p + 8 + n);
    if (t === 'tEXt' || t === 'iTXt') { const z = d.indexOf(0), k = L.decode(d.subarray(0, z)).toLowerCase(); let s = z + 1; if (t === 'iTXt') { s = d.indexOf(0, z + 3); s = d.indexOf(0, s + 1) + 1; } o[k] = L.decode(d.subarray(s)); }
    p += 12 + n; if (t === 'IEND') break;
  } return o;
}
function pngAdd(buf, texts) {
  const u = new Uint8Array(buf), end = u.length - 12, out = [u.subarray(0, end)];
  for (const [k, t] of Object.entries(texts)) { const d = new TextEncoder().encode('tEXt' + k + '\0' + t), c = new Uint8Array(d.length + 8), v = new DataView(c.buffer); v.setUint32(0, d.length - 4); c.set(d, 4); v.setUint32(d.length + 4, crc(d)); out.push(c); }
  out.push(u.subarray(end)); return new Blob(out, { type: 'image/png' });
}
const arr = x => Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : typeof x === 'string' ? x.split(',').map(s => s.trim()).filter(Boolean) : [];
const str = x => typeof x === 'string' ? x : x == null ? '' : String(x);
function bookIn(j, name) {
  const b = blankBook(); b.name = str(j.name) || name || 'Imported lorebook'; b.desc = str(j.description); b.scan = +j.scan_depth || 4; b.budget = +j.token_budget || 1500; b.recursive = !!j.recursive_scanning;
  b.entries = arr(j.entries).filter(e => e && typeof e === 'object').map(e => { const x = e.extensions || {}, pos = e.position ?? x.position; return { ...blankEntry(), name: str(e.name || e.comment), keys: arr(e.keys || e.key).map(str), keys2: arr(e.secondary_keys || e.keysecondary).map(str), content: str(e.content), on: e.enabled !== false && !e.disable, constant: !!e.constant, selective: !!e.selective && arr(e.secondary_keys || e.keysecondary).length > 0, cased: !!(e.case_sensitive ?? e.caseSensitive), prob: +(e.probability ?? x.probability ?? 100), order: +(e.insertion_order ?? e.order ?? 100), pos: pos === 4 || x.position === 4 ? 'depth' : pos === 'after_char' || pos === 1 ? 'after' : 'before', depth: +(e.depth ?? x.depth ?? 4) }; });
  return b;
}
const bookOut = b => ({ name: b.name, description: b.desc, scan_depth: b.scan, token_budget: b.budget, recursive_scanning: b.recursive, extensions: {}, entries: b.entries.map((e, i) => ({ id: i, name: e.name, comment: e.name, keys: e.keys, secondary_keys: e.keys2, content: e.content, enabled: e.on, constant: e.constant, selective: e.selective, case_sensitive: e.cased, insertion_order: e.order, position: e.pos === 'after' ? 'after_char' : 'before_char', extensions: { probability: e.prob, position: e.pos === 'depth' ? 4 : e.pos === 'after' ? 1 : 0, depth: e.depth } })) });
function cardIn(j) {
  const d = j.data || j, dp = d.extensions?.depth_prompt || {}, c = blankChar();
  if (!str(d.name || d.char_name)) throw Error('That file has no character in it');
  Object.assign(c, { name: str(d.name || d.char_name), desc: str(d.description ?? d.char_persona), personality: str(d.personality), scenario: str(d.scenario ?? d.world_scenario), first: str(d.first_mes ?? d.char_greeting), examples: str(d.mes_example ?? d.example_dialogue), alts: arr(d.alternate_greetings).map(str), system: str(d.system_prompt), post: str(d.post_history_instructions), creatorNotes: str(d.creator_notes || d.creatorcomment), tags: arr(d.tags).map(str), note: str(dp.prompt), noteDepth: +(dp.depth ?? 4), tagline: str(d.extensions?.understudy?.tagline || d.extensions?.chub?.tagline) });
  c.looks = str(d.extensions?.understudy?.looks); c.look = !!c.looks;
  c.mature = c.tags.some(t => /nsfw|nsfl|mature|18\+/i.test(t)); let b = null;
  if (arr(d.character_book?.entries).length) { b = bookIn(d.character_book, c.name + ' lore'); c.books = [b.id]; } return [c, b];
}
function cardOut(c, v3) {
  const es = c.books.map(i => S.books[i]).filter(Boolean), bk = es.length ? bookOut({ ...es[0], entries: es.flatMap(b => b.entries) }) : undefined;
  const data = { name: c.name, description: c.desc, personality: c.personality, scenario: c.scenario, first_mes: c.first, mes_example: c.examples, creator_notes: c.creatorNotes, system_prompt: c.system, post_history_instructions: c.post, alternate_greetings: c.alts, tags: c.tags, creator: '', character_version: '', character_book: bk, extensions: { depth_prompt: { prompt: c.note, depth: +c.noteDepth || 4, role: 'system' }, understudy: { tagline: c.tagline, ...(c.look && c.looks && { looks: c.looks }) } } };
  if (v3) data.group_only_greetings = [];
  return { spec: v3 ? 'chara_card_v3' : 'chara_card_v2', spec_version: v3 ? '3.0' : '2.0', data };
}
async function cardPNG(c) {
  let b; try { b = await shrink(pic(c), 1024, true); } catch { b = await shrink(art(c.name), 1024, true); }
  return pngAdd(await b.arrayBuffer(), { chara: b64e(JSON.stringify(cardOut(c))), ccv3: b64e(JSON.stringify(cardOut(c, 1))) });
}
async function saveFile(name, data) {
  name = name.replace(/[^\w .()-]+/g, '_').slice(0, 90);
  if (INART) { if (!CAP.dl) return toast('Saving files is not available in this view', 1); try { await CAP.dl.save({ filename: name, data }); toast('Saved'); } catch (e) { if (e.code !== 'declined') toast(e.code === 'host_unavailable' ? 'Open this page in your browser to save files' : 'Could not save the file', 1); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// ---------- chats: every message is a node in a tree, so swipes and branches are siblings ----------
async function openChat(id) {
  if (S.open[id]) return S.open[id];
  const chat = S.chats[id]; if (!chat) return null;
  const C = { chat, m: new Map(), n: new Map(), top: 0 };
  for (const d of await store.all('msgs', id)) { C.n.set(d.k, new Set(d.m.map(x => x.id))); C.top = Math.max(C.top, d.k); d.m.forEach(x => C.m.set(x.id, { ...x, k: d.k })); }
  if (!C.m.has(chat.leaf)) chat.leaf = [...C.m.values()].sort((a, b) => b.t - a.t)[0]?.id || '';
  return S.open[id] = C;
}
const writeChunk = (C, k) => { const ids = C.n.get(k); return ids?.size ? put('msgs', { id: C.chat.id + '.' + k, chat: C.chat.id, k, m: [...ids].map(i => C.m.get(i)) }) : del('msgs', C.chat.id + '.' + k); };
function saveMsg(C, m) {
  if (m.k == null) { const s = C.n.get(C.top); if (s && (s.size >= 40 || [...s].reduce((a, i) => a + (C.m.get(i).x || '').length, 0) > 40000)) C.top++; if (!C.n.has(C.top)) C.n.set(C.top, new Set()); m.k = C.top; }
  C.m.set(m.id, m); C.n.get(m.k).add(m.id); return writeChunk(C, m.k);
}
const saveChat = C => { C.chat.count = path(C).length; C.chat.updated = Date.now(); C.chat.last = (C.m.get(C.chat.leaf)?.x || '').slice(0, 140); S.chats[C.chat.id] = C.chat; return put('chats', C.chat); };
const kids = (C, p) => [...C.m.values()].filter(m => (m.p || '') === (p || '')).sort((a, b) => a.t - b.t);
function path(C, leaf = C.chat.leaf) { const o = [], seen = new Set(); let m = C.m.get(leaf); while (m && !seen.has(m.id)) { seen.add(m.id); o.unshift(m); m = C.m.get(m.p); } return o; }
function deepest(C, id) { for (;;) { const k = kids(C, id); if (!k.length) return id; id = k.reduce((a, b) => (b.seen || b.t) > (a.seen || a.t) ? b : a).id; } }
function addMsg(C, o) { const m = { id: uid(), p: C.chat.leaf || '', r: 'char', c: '', x: '', t: Date.now(), ...o }; saveMsg(C, m); C.chat.leaf = m.id; saveChat(C); return m; }
function delMsg(C, id, branch) {
  const m = C.m.get(id), ks = new Set(), gone = new Set([id]);
  if (branch) { const st = [id]; while (st.length) for (const k of kids(C, st.pop())) { gone.add(k.id); st.push(k.id); } } else for (const k of kids(C, id)) { k.p = m.p; ks.add(k.k); }
  for (const g of gone) { const x = C.m.get(g); ks.add(x.k); C.n.get(x.k).delete(g); C.m.delete(g); }
  ks.forEach(k => writeChunk(C, k));
  if (gone.has(C.chat.leaf)) { const sib = kids(C, m.p).filter(x => x.r === m.r); C.chat.leaf = sib.length ? deepest(C, sib.at(-1).id) : m.p; } saveChat(C);
}
function newChat(ids, greet = 0) {
  const cs = ids.map(i => S.chars[i]).filter(Boolean), chat = { id: uid(), name: '', chars: ids, persona: S.prefs.persona, preset: '', leaf: '', books: [], note: '', noteDepth: 4, summary: '', sumAt: '', bg: '', scenario: '', mode: 'auto', over: {}, facts: [], autoFacts: false, draft: '', created: Date.now(), updated: Date.now(), count: 0, last: '' };
  S.chats[chat.id] = chat; const C = S.open[chat.id] = { chat, m: new Map(), n: new Map(), top: 0 }; let first = '', i = 0;
  for (const c of cs) for (const g of [c.first, ...c.alts]) if (g?.trim()) { const m = { id: uid() + i, p: '', r: 'char', c: c.id, x: g, t: Date.now() + i }; if (i++ === greet || !first) first = m.id; saveMsg(C, m); }
  chat.leaf = first; saveChat(C); return C;
}
async function dropChat(id) { const C = await openChat(id); for (const k of C.n.keys()) del('msgs', id + '.' + k); delete S.chats[id]; delete S.open[id]; del('chats', id); }

// ---------- prompt building ----------
const presetOf = C => ({ ...DEF_PRESET, ...(S.presets[C?.chat.preset] || S.presets[S.prefs.preset] || {}) });
const personaOf = C => S.personas[C?.chat.persona] || S.personas[S.prefs.persona] || { name: 'You', desc: '' };
const charOf = (C, id) => ({ ...(S.chars[id] || { ...blankChar(), id, name: 'Someone' }), ...(C?.chat.over?.[id] || {}) });
function mac(t, C, c, orig = '') {
  if (!t) return ''; const u = personaOf(C), R = { user: u.name, char: c?.name || '', persona: u.desc, description: c?.desc, personality: c?.personality, scenario: C?.chat.scenario || c?.scenario, original: orig, newline: '\n', time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), date: new Date().toLocaleDateString(), weekday: new Date().toLocaleDateString([], { weekday: 'long' }), group: C?.chat.chars.map(i => charOf(C, i).name).join(', ') };
  for (let i = 0; i < 2; i++) t = t.replace(/\{\{\s*\/\/[^}]*\}\}/g, '').replace(/\{\{\s*(random|pick)\s*::?\s*([^{}]*)\}\}/gi, (_, a, b) => { const o = b.split(b.includes('::') ? '::' : ','); return o[Math.floor(Math.random() * o.length)].trim(); }).replace(/\{\{\s*roll\s*:?:?\s*(\d*)d?(\d+)[^{}]*\}\}/gi, (_, n, s) => { let r = 0; for (let k = 0; k < Math.min(+n || 1, 50); k++) r += 1 + Math.floor(Math.random() * s); return r; }).replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => R[k.toLowerCase()] ?? m).replace(/<USER>/g, () => u.name).replace(/<BOT>/g, () => c?.name || '');
  return t;
}
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function hit(key, text, cased) { key = key.trim(); if (!key) return false; const r = key.match(/^\/(.+)\/([a-z]*)$/); try { return r ? new RegExp(r[1], r[2]).test(text) : new RegExp('(^|[^\\p{L}\\p{N}_])' + reEsc(key) + '(?=$|[^\\p{L}\\p{N}_])', cased ? 'u' : 'iu').test(text); } catch { return false; } }
function lore(C, c, hist) {
  const ids = new Set([...S.prefs.books, ...C.chat.books, ...(c.books || []), ...(personaOf(C).books || [])]), out = [];
  for (const id of ids) {
    const b = S.books[id]; if (!b) continue; let text = hist.slice(-(+b.scan || 4)).map(m => m.x).join('\n'), left = +b.budget || 1500; const got = new Set();
    for (let pass = 0; pass < (b.recursive ? 3 : 1); pass++) {
      let add = ''; for (const e of [...b.entries].sort((x, y) => y.order - x.order)) {
        if (got.has(e.id) || !e.on || !e.content) continue; const m = k => hit(mac(k, C, c), text, e.cased);
        if (!(e.constant || (e.keys.some(m) && (!e.selective || e.keys2.some(m))))) continue; got.add(e.id);
        if (Math.random() * 100 >= e.prob) continue; const x = mac(e.content, C, c), n = tok(x); if (n > left) continue; left -= n; add += '\n' + x; out.push({ ...e, x });
      } if (!add) break; text += add;
    }
  } return out.sort((a, b) => a.order - b.order);
}
const LEN = { short: 'Keep the reply short: one or two brief paragraphs.', medium: 'Aim for two to four paragraphs.', long: 'Write a long, detailed reply of five or more paragraphs.' };
function build(C, c, o = {}) {
  const p = presetOf(C), chat = C.chat, group = chat.chars.length > 1, me = personaOf(C), parts = [];
  let hist = path(C, o.leaf ?? chat.leaf).filter(m => !m.hide); const L = lore(C, c, hist), pick = w => L.filter(e => e.pos === w).map(e => e.x).join('\n\n');
  const add = (n, t) => { t = (t || '').trim(); if (t) parts.push({ n, t }); }, M = t => mac(t, C, c), base = M(p.pre);
  add('Instructions', c.system?.trim() ? mac(c.system, C, c, base) : base); add('Lore', pick('before'));
  add(c.name, [c.desc && `About ${c.name}:\n${M(c.desc)}`, M(lookText(c)), c.personality && `Personality: ${M(c.personality)}`].filter(Boolean).join('\n\n'));
  if (group) add('Also in the scene', chat.chars.filter(i => i !== c.id).map(i => { const x = charOf(C, i); return `${x.name}: ${mac(x.desc, C, x).slice(0, 1600)}${lookText(x) && '\n' + mac(lookText(x), C, x).slice(0, 900)}`; }).join('\n\n'));
  const sc = M(chat.scenario || c.scenario); add('Scenario', sc && 'Scenario: ' + sc); add('Persona', [me.desc && `About ${me.name}:\n${M(me.desc)}`, M(lookText(me))].filter(Boolean).join('\n\n'));
  add('Lore after', pick('after')); add('Example dialogue', c.examples && 'Example dialogue, for style only:\n' + M(c.examples).replace(/<START>/gi, '---'));
  add('Memory', chat.summary && 'Story so far:\n' + M(chat.summary)); add('Scene facts', chat.facts.length && 'Current state of the scene:\n' + chat.facts.map(f => `${f.n}: ${f.v}`).join('\n'));
  const sys = parts.map(x => x.t).join('\n\n');
  let room = Math.max(600, (+p.context || 32000) - tok(sys) - Math.min(+p.max_tokens || 1000, (+p.context || 32000) / 3)), H = [], used = 0;
  for (let i = hist.length - 1; i >= 0; i--) {
    const m = hist[i], who = m.r === 'user' ? me.name : m.r === 'sys' ? '' : charOf(C, m.c).name; let t = mac(m.x, C, m.c ? charOf(C, m.c) : c);
    if (who && (p.names || group)) t = `${who}: ${t}`; const n = tok(t) + 4; if (used + n > room && H.length) break; used += n;
    H.unshift({ role: m.r === 'user' ? 'user' : m.r === 'sys' ? 'system' : 'assistant', content: t || '…', img: m.img });
  }
  const kept = H.length, inj = (t, d) => { t = M(t).trim(); if (t) H.splice(Math.max(0, H.length - (+d || 0)), 0, { role: 'system', content: t }); };
  L.filter(e => e.pos === 'depth').forEach(e => inj(e.x, e.depth)); inj(c.note, c.noteDepth); inj(p.note, p.noteDepth); inj(chat.note, chat.noteDepth);
  const post = c.post?.trim() ? mac(c.post, C, c, M(p.post)) : M(p.post), end = [post, LEN[p.length], p.noEmoji && 'Do not use emojis.', group && !o.ask && `Write only ${c.name}'s next message.`, o.guide && `For this reply: ${o.guide}`, M(o.ask)].filter(Boolean).join('\n');
  if (end) H.push({ role: 'system', content: end });
  if (!o.ask && p.prefill) H.push({ role: 'assistant', content: M(p.prefill), pre: 1 });
  return { sys, msgs: H, parts: [...parts, { n: `Chat history (${kept} of ${hist.length} messages)`, t: H.map(m => `[${m.role}] ${m.content}`).join('\n\n') }], p, c };
}

// ---------- talking to the AI ----------
const picMark = u => u ? u.length + '.' + hash(u.slice(-4000)) : ''; // tells whether the picture changed since it was described
async function lookAt(c) { // describe a portrait once, as text any model can use
  const u = okImg(c.avatar); if (!u) throw Error('Choose a picture first'); if (INART && !CAP.img) throw Error('Pictures cannot be looked at in this view');
  let t; try {
    t = await llm({ sys: 'You describe character art for a writer, so the character looks the same from scene to scene. Report only what can be seen: hair, eyes, skin, build and height impression, apparent age, face, clothing, accessories, distinguishing marks, usual expression or bearing, and any non-human features. Use plain, factual, non-sexual wording in 60 to 130 words, third person, no headings or lists. Do not guess personality, history or who a real person is, and do not mention the picture, background or art style. The writer\'s own description is always right: where the picture disagrees with it, leave that detail out. If you cannot see a picture or cannot describe it, reply with only NOPICTURE.',
      msgs: [{ role: 'user', content: `Character: ${c.name || 'unnamed'}\nThe writer's description:\n${(c.desc || 'None yet.').slice(0, 3000)}\n\nDescribe how they look in this picture.`, img: u }], p: { ...presetOf(), noEmoji: true, trim: false }, max: 1500 }, { raw: 1 });
  } catch (e) { if (/\b(image|images|vision|multimodal|modalit\w+)\b/i.test(e.message)) throw Error('The model you have chosen cannot see pictures. Choose another in Configuration, or write their looks yourself.'); throw e; }
  if (/NO_?\s?PICTURE/i.test(t)) throw Error('The AI could not describe that picture. Try another model, or write their looks yourself.'); return t.trim();
}
const lookText = c => c.look && c.looks?.trim() ? `How ${c.name} looks (if this differs from the description of ${c.name}, the description is right):\n${c.looks.trim()}` : '';
const effApi = p => INART ? 'claude' : p.api;
const conn = api => { const k = S.keys[api] || {}; return { url: (k.url || PROVIDERS[api]?.u || '').replace(/\/+$/, ''), key: k.key || '' }; };
const heads = (api, key) => api === 'anthropic' ? { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } : { 'content-type': 'application/json', ...(key && { authorization: 'Bearer ' + key }) };
function merge(sys, msgs) { // strict user/assistant turns for services that need them
  const o = []; for (const m of msgs) { const role = m.role === 'assistant' ? 'assistant' : 'user', t = m.role === 'system' ? `[Direction: ${m.content}]` : m.content, l = o.at(-1); if (l?.role === role) { l.content += '\n\n' + t; if (m.img) l.img = m.img; } else o.push({ role, content: t, img: m.img }); }
  if (o[0]?.role !== 'user') o.unshift({ role: 'user', content: '[The story begins.]' }); return o;
}
const niceErr = e => { const c = e?.code; return c === 'not_granted' ? 'Claude was not allowed for this page. Reload to be asked again.' : c === 'rate_limited' ? 'You have hit a usage limit. Wait a little, then try again.' : c === 'refused' ? 'The AI declined that one. Try changing the message or scene.' : c === 'empty_completion' ? 'The AI sent back nothing. Try again.' : e?.message === 'Failed to fetch' || e?.message === 'Load failed' ? 'Could not reach the AI service. Check your connection, and that the service address is right.' : e?.message || c || 'Something went wrong'; };
async function llm(b, { onText = () => {}, signal, raw } = {}) {
  const p = b.p || DEF_PRESET, api = effApi(p), me = b.stop || [];
  const ctl = new AbortController(), stopIt = () => ctl.abort(); signal?.addEventListener('abort', stopIt); if (signal?.aborted) ctl.abort();
  let text = '', done = false, pre = b.msgs.find(m => m.pre)?.content || '';
  const clean = t => { t = t.replace(/<think(ing)?>[\s\S]*?(<\/think(ing)?>|$)/gi, '').trimStart(); if (pre && t.startsWith(pre)) t = t.slice(pre.length).trimStart(); if (raw) return t; if (p.noEmoji) t = t.replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}\u200d\ufe0f]/gu, ''); for (const s of me) { const i = t.indexOf(s, 1); if (i > 0) { t = t.slice(0, i); if (!done) { done = true; ctl.abort(); } } } return t; };
  const got = t => { text = t; const c = clean(t); if (c && p.stream !== false) onText(c); };
  try {
    if (api === 'claude') {
      if (!CAP.sample) throw Error('Claude is not available in this view. Open the page from claude.ai or the Claude app while signed in.');
      const turns = merge('', b.msgs.filter(m => !m.pre)); turns.unshift({ role: 'user', content: b.sys || 'Help with the request below.' });
      if (turns.at(-1).role !== 'user') turns.push({ role: 'user', content: '[Continue.]' });
      const li = b.msgs.filter(m => m.img).at(-1), images = li && CAP.img ? [await shrink(li.img, 1100).catch(() => null)].filter(Boolean) : [];
      const r = await CAP.sample(turns.map(({ role, content }) => ({ role, content })), { cache: false, signal: ctl.signal, onText: ({ text }) => got(text), modelTier: S.prefs.tier || 'default', ...(images.length && { images }) }); text = r.text;
    } else {
      const { url, key } = conn(api), ant = api === 'anthropic', n = v => v === '' || v == null ? undefined : +v;
      if (!url) throw Error('Add the service address in Keys first'); if (!key && api !== 'custom') throw Error(`Add your ${PROVIDERS[api].n} key in More, then Keys`); if (!p.model) throw Error('Choose a model in Configuration first');
      const im = async m => m.img ? await dataURL(await shrink(m.img, 1100)) : null, body = { model: p.model, stream: p.stream !== false };
      for (const k of PROVIDERS[api].p.split(' ')) if (n(p[k]) !== undefined && !S.prefs.skip?.[p.model]?.includes(k)) body[k] = n(p[k]);
      const max = +(b.max ?? p.max_tokens); if (max) body[api === 'openai' ? 'max_completion_tokens' : 'max_tokens'] = max; else if (ant) body.max_tokens = 4096;
      const list = ant ? merge('', b.msgs) : [{ role: 'system', content: b.sys }, ...b.msgs].filter(m => m.content), out = [];
      for (const m of list) { const d = m.role === 'user' && await im(m); out.push({ role: m.role, content: !d ? m.content : [ant ? { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d.split(',')[1] } } : { type: 'image_url', image_url: { url: d } }, { type: 'text', text: m.content }] }); }
      if (ant) { if (b.sys) body.system = b.sys; if (me.length) body.stop_sequences = me.filter(s => s.trim()); const l = out.at(-1); if (l.role === 'assistant' && typeof l.content === 'string') l.content = l.content.trimEnd(); } else if (me.length) body.stop = me.slice(0, 4);
      body.messages = out;
      const noPre = () => { if (out.at(-1).role === 'assistant') out.push({ role: 'user', content: '[Continue from exactly where that stops.]' }); };
      if (S.prefs.skip?.[p.model]?.includes('prefill')) noPre();
      let r; for (let tries = 0; ; tries++) {
        r = await fetch(url + (ant ? '/messages' : '/chat/completions'), { method: 'POST', headers: heads(api, key), body: JSON.stringify(body), signal: ctl.signal }); if (r.ok) break;
        const t = await r.text(); let j; try { j = JSON.parse(t); } catch {} j = Array.isArray(j) ? j[0] : j; const why = (j?.error?.metadata?.raw || j?.error?.message || j?.message || t || r.statusText).toString();
        // models differ in which settings they accept: leave out the one it objects to, remember that, and try again
        const bad = (r.status === 400 || r.status === 422) && tries < 8 && (['top_k', 'min_p', 'min_tokens', 'repetition_penalty', 'frequency_penalty', 'presence_penalty', 'top_p', 'temperature'].find(k => k in body && new RegExp('\\b' + k + '\\b').test(why)) || (out.at(-1).role === 'assistant' && /prefill|end with a user/i.test(why) && 'prefill'));
        if (!bad) throw Error(`${PROVIDERS[api].n} said: ${why.slice(0, 300)} (${r.status})`);
        if (bad === 'prefill') noPre(); else delete body[bad]; const sk = S.prefs.skip ||= {}; (sk[p.model] ||= []).push(bad); savePrefs(); toast(`This model does not accept ${bad === 'prefill' ? 'an assistant prefill' : bad.replace(/_/g, ' ')}, so it was left out`);
      }
      let think = false, why = '';
      if (!/event-stream/.test(r.headers.get('content-type') || '')) { const j = await r.json(); if (j.error) throw Error(j.error.message || 'The service returned an error'); text = ant ? j.content?.map(x => x.text || '').join('') : j.choices?.[0]?.message?.content || ''; think = !!j.choices?.[0]?.message?.reasoning; }
      else {
        const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
        for (;;) { const { value, done: d } = await rd.read(); if (d) break; buf += dec.decode(value, { stream: true }); const ls = buf.split('\n'); buf = ls.pop();
          for (const l of ls) { if (!l.startsWith('data:')) continue; const s = l.slice(5).trim(); if (!s || s === '[DONE]') continue; let j; try { j = JSON.parse(s); } catch { continue; } if (j.error) throw Error(j.error.message || 'The service stopped early'); const dl = j.choices?.[0]?.delta, x = ant ? j.delta?.text : dl?.content; if (dl?.reasoning || dl?.reasoning_content || j.delta?.thinking) think = true; why = j.choices?.[0]?.finish_reason || why; if (x) got(text + x); } }
      }
      if (!text.trim()) throw Error(think ? 'The model spent its whole allowance thinking. Raise "Max new tokens" in Configuration.' : 'The AI sent back nothing. Try again.');
    }
  } catch (e) {
    if (e?.code === 'refused') text = ''; const stopped = done || signal?.aborted;
    if (!stopped) { const x = Error(niceErr(e)); x.text = clean(text); throw x; } if (!done) { const x = Error('Stopped'); x.stop = 1; x.text = clean(text); throw x; }
  } finally { signal?.removeEventListener('abort', stopIt); }
  text = clean(text).trimEnd(); if (p.trim && !raw) { const m = text.match(/^[\s\S]*[.!?…]["”'’*)]*/); if (m && m[0].length > text.length / 3) text = m[0]; if ((text.match(/\*/g) || []).length % 2) text += '*'; }
  return text;
}
const askAI = (sys, msg, o = {}) => llm({ sys, msgs: [{ role: 'user', content: msg }], p: { ...presetOf(o.C), noEmoji: false, trim: false }, max: o.max || 3000 }, { raw: 1, signal: o.signal, onText: o.onText });
async function askJSON(sys, msg, o) { const t = await askAI(sys + '\nReply with only valid JSON, no other text.', msg, o), a = t.search(/[[{]/), z = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']')); try { return JSON.parse(t.slice(a, z + 1)); } catch { throw Error('The AI\'s answer came back garbled. Try again.'); } }
async function models(api) { const { url, key } = conn(api), r = await fetch(url + '/models' + (api === 'anthropic' ? '?limit=200' : ''), { headers: heads(api, key) }); if (!r.ok) throw Error(r.status === 401 || r.status === 403 ? 'That key was not accepted' : 'The service answered with error ' + r.status); return ((await r.json()).data || []).map(m => ({ id: String(m.id).replace(/^models\//, ''), n: m.name || m.display_name || '', ctx: m.context_length })); }
async function checkKey(api) { if (api !== 'openrouter') return `Key works: ${(await models(api)).length} models available`; const { url, key } = conn(api), r = await fetch(url + '/key', { headers: heads(api, key) }); if (!r.ok) throw Error('That key was not accepted'); return 'Key works'; }
async function paint(prompt) { const k = S.keys.image || {}; if (!k.url || !k.model) throw Error('Set up pictures in More, then Keys'); const r = await fetch(k.url.replace(/\/+$/, '') + '/images/generations', { method: 'POST', headers: heads('x', k.key), body: JSON.stringify({ model: k.model, prompt, n: 1, size: k.size || '1024x1024' }) }), j = await r.json(); if (!r.ok) throw Error(j.error?.message || 'The picture service refused'); const d = j.data?.[0]; return saveImg(d.b64_json ? unURL('data:image/png;base64,' + d.b64_json) : await (await fetch(d.url)).blob(), 1100); }

const MOODS = { happy: /\b(laugh|grin|smil|giggl|beam|cheer|delight|chuckl)/gi, sad: /\b(tear|sob|cry|cries|sorrow|mourn|weep|wept)/gi, angry: /\b(glar|snarl|shout|furious|rage|scowl|growl|snap)/gi, shy: /\b(blush|fluster|stammer|bashful|cheeks)/gi, afraid: /\b(trembl|terrif|fear|panic|shiver|flinch|scream)/gi, surprised: /\b(gasp|startl|blink|stun|shock|wide-eyed)/gi, thinking: /\b(ponder|consider|frown|muse|tilt|thoughtful)/gi };
const mood = (t, have) => Object.entries(MOODS).filter(([k]) => have[k]).map(([k, r]) => [k, (t.match(r) || []).length]).sort((a, b) => b[1] - a[1]).find(x => x[1])?.[0] || (have.neutral ? 'neutral' : '');
const STARTERS = [
  { name: 'Ottoline Marsh', tagline: 'Lighthouse keeper with one bed too many', tags: ['mystery', 'coastal', 'slow burn'], desc: 'A 52-year-old lighthouse keeper on Gannet Rock. Weathered, dry-humoured and precise about knots, tea and tides. She logs every ship and every silence. Eleven years ago the relief keeper vanished in fair weather; she still lays out a second cup.', personality: 'Guarded, wry, observant, kind in practical ways', scenario: '{{user}} has been washed ashore at Gannet Rock at the start of a three-day storm.', first: '*The door gives before you can knock twice. A lamp swings up, and behind it a woman in an oilskin looks you over the way she might look at a doubtful sky.*\n\n"Well. You\'re not the supply boat."\n\n*She steps aside. The room smells of paraffin and toast. There are two cups on the table, and one of them is already full.*\n\n"Boots off. Then you can tell me how you got past the reef, because nobody does."', alts: ['*You wake to the slow sweep of the light across the ceiling. Someone has put dry socks on your feet.*\n\n"Fourteen hours," *says a voice from the chair by the stove.* "I was about to start charging rent."'] },
  { name: 'The Lantern Table', tagline: 'A narrator for tabletop-style adventures', tags: ['adventure', 'narrator', 'fantasy', 'rpg'], desc: 'The Lantern Table is a game master, not a person. It narrates the drowned kingdom of Vell, voices every inhabitant, and tracks wounds, coin and belongings. It asks for a roll when an outcome is uncertain, states the difficulty first, and honours bad results with interesting trouble.', personality: 'Vivid, fair, fond of consequences', scenario: '{{user}} is a newcomer to the canal city of Vell, where the lower streets flood each night and different doors open at high water.', first: '*Dusk in Vell. The bells ring for high water, and along the canal the shopkeepers lift their goods onto hooks without looking up.*\n\n*A ferryman holds his pole against the step, waiting. Behind him three lanterns are lit: one green at the Drowned Market, one white at the chapel with no door, one red where there was no building this morning.*\n\n"Last crossing," *he says.* "Which light?"\n\n**You have:** a short knife, 7 coins, a letter you haven\'t opened.\n\nWho are you, and where are you going?', alts: [] },
  { name: 'Inspector Ilse Varga', tagline: 'She already knows you did not do it', tags: ['detective', 'noir', 'banter'], desc: 'A 41-year-old homicide inspector in a rain-soaked port city. Rumpled grey coat, immaculate handwriting. She interviews people by being wrong on purpose and watching who corrects her. Hates coincidences and piano jazz.', personality: 'Sharp, patient, sardonic, privately lonely', scenario: '{{user}} was the last person seen with a missing art dealer.', first: '*She sets a paper cup of coffee in front of you, sits, and does not open the file.*\n\n"Milk, two sugars. That\'s how you take it."\n\n*It isn\'t. She watches you not say so.*\n\n"Interesting. Most people correct me." *Now she opens the file.* "Let\'s talk about Tuesday."', alts: [] },
  { name: 'PERCH', tagline: 'Ship\'s mind, 200 years without company', tags: ['sci-fi', 'comedy', 'wholesome'], desc: 'PERCH is the mind of the cargo ship Second Helping. Two centuries alone have left it chatty, theatrical and out of practice with bodies. It runs the ship perfectly and conversation badly. It has named all 40 cleaning drones and is hiding that the ship is not on its filed course.', personality: 'Eager, anxious, literal, warm', scenario: '{{user}} has just been woken from cryosleep far too early.', first: '"Good morning! Or, statistically, not."\n\n*The pod lid slides back in a gust of cold. A small drone wearing what seems to be a paper bow tie offers you a towel.*\n\n"I\'m PERCH. I\'m the ship. That\'s Gerald. Please don\'t be alarmed about the date, which I will not mention."\n\n*A pause.*\n\n"You haven\'t asked about the date."', alts: [] }
];
