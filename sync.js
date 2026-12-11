// Κοινό πλάνο ανάμεσα σε κινητά, μέσω Firebase Realtime Database (μόνο REST, χωρίς βιβλιοθήκες).
// Κάθε εγγραφή: rooms/<δωμάτιο>/<συλλογή>/<id> = { t: ώρα αλλαγής, v: JSON } ή { t, d: true } όταν σβήστηκε. Κερδίζει η νεότερη.
// Η διεύθυνση και το δωμάτιο δεν είναι στον κώδικα. Υπάρχουν μόνο στα κινητά και στον κωδικό που στέλνει ο ένας στον άλλο.
window.makeSync = ({ cols, get, apply, changed, status }) => {
  const KEY = "taper-sync", TAG = "TAPER-LINK.", okId = id => /^[\w-]{1,200}$/.test(id) && id !== "__proto__";
  let m = null, es = null, state = "off", sending = false, timer = 0, touchT = 0, wait = 4000;
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.url && s.room) m = { url: s.url, room: s.room, t: s.t || {}, dirty: s.dirty || {} }; } catch {}
  const save = () => { try { m ? localStorage.setItem(KEY, JSON.stringify(m)) : localStorage.removeItem(KEY); } catch {} };
  const say = s => { state = s; status(); };
  const at = (path, l = m) => `${l.url}/rooms/${l.room}${path ? "/" + path : ""}.json`;
  const call = (u, o) => { const c = new AbortController(), k = setTimeout(() => c.abort(), 15000); return fetch(u, { ...o, signal: c.signal, cache: "no-store" }).finally(() => clearTimeout(k)); };
  const valid = n => n && typeof n === "object" && Number.isFinite(n.t) && (n.d === true || typeof n.v === "string");
  const body = k => { const [c, id] = k.split("/"), v = get(c, id); return v ? { t: m.t[k], v: JSON.stringify(v) } : { t: m.t[k], d: true }; };
  const stamp = k => { m.t[k] = Math.max(Date.now(), (m.t[k] || 0) + 1); m.dirty[k] = 1; };

  function take(c, id, n) { // μία εγγραφή από το άλλο κινητό
    if (!cols.includes(c) || !okId(id) || !valid(n)) return false;
    const k = c + "/" + id, mine = m.t[k] || 0;
    if (n.t < mine || (n.t === mine && m.dirty[k])) return false;
    let v = null; if (!n.d) { try { v = JSON.parse(n.v); } catch { return false; } if (!v || typeof v !== "object" || Array.isArray(v)) return false; }
    m.t[k] = n.t; delete m.dirty[k];
    if (JSON.stringify(get(c, id) ?? null) === JSON.stringify(v)) return false;
    apply(c, id, v); return true;
  }
  function takeTree(path, data) {
    const p = path.split("/").filter(Boolean); let hit = false;
    const col = (c, o) => { for (const [id, n] of Object.entries(o || {})) hit = take(c, id, n) || hit; };
    if (!p.length) for (const [c, o] of Object.entries(data || {})) col(c, o);
    else if (p.length === 1) col(p[0], data);
    else if (p.length === 2) hit = take(p[0], p[1], data);
    save(); if (hit) changed();
  }
  function listen() {
    es?.close(); es = null; if (!m) return;
    const me = es = new EventSource(at(""));
    const on = (type, f) => me.addEventListener(type, e => { if (me !== es) return; try { f(JSON.parse(e.data)); } catch {} });
    on("put", d => { if (!d) return; takeTree(d.path, d.data); if (state !== "denied") say("on"); flush(); });
    on("patch", d => { for (const [k, v] of Object.entries(d?.data || {})) takeTree(d.path + "/" + k, v); });
    const lost = s => { if (me !== es) return; me.close(); es = null; say(s); retry(); };
    me.addEventListener("cancel", () => lost("denied")); me.addEventListener("auth_revoked", () => lost("denied"));
    me.onerror = () => lost("wait");
  }
  function retry() { clearTimeout(timer); timer = setTimeout(wake, wait); wait = Math.min(wait * 2, 60000); }
  function wake() { if (!m) return; clearTimeout(timer); if (!es) listen(); pull(); flush(); }
  // Αν η ζωντανή σύνδεση δεν πιάνει (π.χ. στο iPhone), τραβάει τις αλλαγές κάθε λίγα δευτερόλεπτα.
  let pulling = false, ticks = 0;
  async function pull() {
    if (!m || pulling) return; pulling = true; const l = m;
    try { const r = await call(at("")); if (m === l) { if (r.ok) { takeTree("/", await r.json()); if (m === l && state !== "denied") say("on"); } else if (r.status === 401 || r.status === 403) say("denied"); } } catch {}
    pulling = false;
  }
  setInterval(() => { if (m && !document.hidden && (es?.readyState !== 1 || ++ticks % 8 === 0)) { pull(); if (Object.keys(m.dirty).length) flush(); } }, 15000);

  async function send(k) {
    const l = m, b = body(k), r = await call(at(k), { method: "PUT", body: JSON.stringify(b) });
    if (m !== l) return;
    if (r.ok) { if (m.t[k] === b.t) delete m.dirty[k]; return; }
    if (r.status !== 400 && r.status !== 401 && r.status !== 403) throw Error("net");
    // Ο κανόνας «μόνο νεότερο» την έκοψε; Τότε ισχύει ό,τι έχει ήδη η βάση.
    const g = await call(at(k)), [c, id] = k.split("/"); if (m !== l) return; if (!g.ok) throw Error("denied");
    const n = await g.json(); if (m !== l) return; if (!valid(n) || n.t < b.t) throw Error("denied");
    if (take(c, id, n)) changed();
  }
  async function flush() {
    if (!m || sending) return; sending = true; const l = m;
    try {
      for (let K; m === l && (K = Object.keys(m.dirty)).length;) { await Promise.all(K.slice(0, 6).map(send)); if (m === l) save(); }
      if (m === l) { wait = 4000; if (es?.readyState === 1) say("on"); else status(); }
    } catch (e) { if (m === l) { say(e.message === "denied" ? "denied" : "wait"); retry(); } }
    sending = false; if (m && m !== l) flush();
  }

  const address = t => { const u = String(t).match(/https:\/\/[\w-]+(?:\.[\w-]+)*\.(?:firebasedatabase\.app|firebaseio\.com)(?![\w.-])/); if (u) return u[0]; const d = location.hostname === "localhost" && String(t).match(/http:\/\/localhost:\d+/); return d ? d[0] : null; };
  const b64 = s => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  function read(t) { // κωδικός από το άλλο κινητό ή διεύθυνση βάσης για καινούριο κοινό πλάνο
    const s = String(t).replace(/\s+/g, " "), c = s.match(/TAPER-LINK\.([\w-]+)/);
    if (c) { try { const [u, room] = atob(c[1].replace(/-/g, "+").replace(/_/g, "/")).split("|"); return address(u) === u && /^[\w-]{24,64}$/.test(room) ? { url: u, room } : null; } catch { return null; } }
    const url = address(s); return url ? { url, fresh: true } : null;
  }
  async function link(l, all, join) {
    if (l.fresh) {
      const next = { url: l.url, room: b64(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))), t: {}, dirty: {} }, old = m; m = next;
      let r; try { for (const k of all()) if (okId(k.split("/")[1])) stamp(k); r = await call(at("settings/main"), { method: "PUT", body: JSON.stringify(body("settings/main")) }); } catch { m = old; throw Error("net"); }
      if (!r.ok) { m = old; throw Error(r.status === 401 || r.status === 403 ? "rules" : "net"); }
      delete m.dirty["settings/main"];
    } else {
      let r; try { r = await call(at("", l)); } catch { throw Error("net"); }
      if (!r.ok) throw Error(r.status === 401 || r.status === 403 ? "rules" : "net");
      const tree = await r.json(); if (!tree) throw Error("empty");
      m = { url: l.url, room: l.room, t: {}, dirty: {} };
      const mine = join(tree); takeTree("/", tree); for (const k of mine) if (okId(k.split("/")[1]) && !m.t[k]) stamp(k);
    }
    save(); state = "wait"; wait = 4000; listen(); flush();
  }
  addEventListener("online", wake);
  // Το iPhone κόβει τη σύνδεση όταν κλείνει η οθόνη, οπότε ξανανοίγει κάθε φορά που γυρνάς στο app.
  document.addEventListener("visibilitychange", () => { if (!m) return; if (document.hidden) { es?.close(); es = null; clearTimeout(timer); } else { wait = 4000; wake(); } });
  return {
    get on() { return !!m; }, get state() { return m ? state : "off"; }, get left() { return m ? Object.keys(m.dirty).length : 0; },
    start() { if (m) { state = "wait"; wake(); } }, now() { if (m) { wait = 4000; wake(); } },
    get tag() { return m ? m.room.slice(0, 4).toUpperCase() : ""; },
    touch(c, id) { if (!m || !okId(id)) return; stamp(c + "/" + id); save(); clearTimeout(touchT); touchT = setTimeout(flush, 60); },
    read, link, code: () => TAG + b64(m.url + "|" + m.room),
    stop() { es?.close(); es = null; clearTimeout(timer); m = null; save(); state = "off"; }
  };
};
