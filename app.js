{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v, d = 0) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : d; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const eur = v => v.toLocaleString("el-GR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "\u00a0€";
const dec = v => v.toLocaleString("el-GR", { maximumFractionDigits: v < 10 ? 1 : 0 });
const fold = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ς/g, "σ");
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pl = (n, a, b) => n + " " + (n === 1 ? a : b);

// ---------- ημερομηνίες (τοπικές, ως YYYY-MM-DD) ----------
const D = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const plus = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return ymd(d); };
const diff = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const today = () => ymd(new Date());
const WD = ["Κυρ", "Δευ", "Τρί", "Τετ", "Πέμ", "Παρ", "Σάβ"], WDL = ["Κυριακή", "Δευτέρα", "Τρίτη", "Τετάρτη", "Πέμπτη", "Παρασκευή", "Σάββατο"];
const MON = ["Ιαν", "Φεβ", "Μαρ", "Απρ", "Μαΐ", "Ιουν", "Ιουλ", "Αυγ", "Σεπ", "Οκτ", "Νοε", "Δεκ"];
const wd = s => D(s).getDay(), nice = s => D(s).getDate() + " " + MON[D(s).getMonth()];

// ---------- αποθήκευση: κοινή βάση, αλλιώς αυτή η συσκευή ----------
const COLS = ["recipes", "cooks", "ticks", "prices", "extras", "settings"];
const st = Object.fromEntries(COLS.map(c => [c, {}]));
let mode = "wait", db = null, sample = null, slow = false;
const KEY = "taper-v1", queue = {};
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const isObj = o => !!o && typeof o === "object" && !Array.isArray(o);
function load(s) { for (const c of COLS) { st[c] = {}; if (isObj(s?.[c])) for (const [id, v] of Object.entries(s[c])) if (isObj(v)) st[c][id] = tidy(c, v); } }
function put(col, id, val) { // val null = διαγραφή
  if (mode === "wait") { toast("Φορτώνει ακόμα. Δοκίμασε σε λίγο."); return false; }
  const old = st[col][id];
  if (val) st[col][id] = val; else delete st[col][id];
  if (mode === "local") { persist(); sync?.touch(col, id); return true; }
  const k = col + "/" + id;
  queue[k] = (queue[k] || Promise.resolve()).then(() => val ? db.doc(k).set(val) : db.doc(k).delete()).catch(() => {
    if (old) st[col][id] = old; else delete st[col][id];
    render(); toast("Δεν αποθηκεύτηκε. Έλεγξε τη σύνδεση ή αν έχεις δικαίωμα αλλαγών.");
  });
  return true;
}
const tidy = (c, v) => c === "cooks" ? { ...v, serv: clamp(num(v.serv, 2), 1, 20) } : v;
const sync = window.claude ? null : window.makeSync?.({
  cols: COLS, get: (c, id) => st[c][id], apply: (c, id, v) => { if (v) st[c][id] = tidy(c, v); else delete st[c][id]; },
  changed: () => { persist(); calm(); refreshSheet(); }, status: () => { const p = $("#syncline"); if (p) p.textContent = syncText(); }
}) || null;
// Αλλαγή από το άλλο κινητό: δεν ξαναζωγραφίζει όσο γράφεις.
let later = 0;
const calm = () => {
  clearTimeout(later);
  if (document.activeElement?.matches("#main input:not([type=checkbox]), #main textarea, #main select")) { later = setTimeout(calm, 700); return; }
  const y = scrollY, typed = $("#addx input")?.value; render(); if (typed && $("#addx input")) $("#addx input").value = typed; scrollTo(0, y);
};
const syncText = () => { const n = sync.left, w = n ? ` ${n === 1 ? "Μία αλλαγή περιμένει" : n + " αλλαγές περιμένουν"} να φύγει.`.replace("περιμένουν να φύγει", "περιμένουν να φύγουν") : ""; return sync.state === "on" ? n ? "Στέλνω τις αλλαγές…" : "Συνδεδεμένο. Ό,τι αλλάζει ο ένας το βλέπει και ο άλλος." : sync.state === "denied" ? "Η βάση δεν δέχεται τις αλλαγές. Έλεγξε τους κανόνες της στο Firebase." + w : "Ψάχνω σύνδεση." + (w || " Μπορείς να συνεχίσεις κανονικά."); };
async function connect() {
  const local = () => { mode = "local"; try { const raw = localStorage.getItem(KEY); if (raw) load(JSON.parse(raw)); else if (today() >= STARTER.from && today() <= STARTER.to) load({ cooks: STARTER.cooks }); } catch {} render(); sync?.start(); };
  if (!window.claude?.use) return local();
  const timer = setTimeout(() => { if (mode === "wait") { slow = true; render(); } }, 10000);
  claude.use("sample").then(s => { sample = s; if (tab === "recipes") render(); }).catch(() => {});
  try { db = await claude.use("db"); } catch { db = null; }
  if (!db) { clearTimeout(timer); return local(); }
  const got = new Set();
  for (const c of COLS) db.collection(c).onSnapshot(s => {
    st[c] = Object.fromEntries(s.docs.map(d => [d.id, c === "cooks" ? { ...d.data(), serv: clamp(num(d.data().serv, 2), 1, 20) } : d.data()]));
    got.add(c);
    if (got.size === COLS.length) { clearTimeout(timer); mode = "db"; render(); refreshSheet(); }
  }, () => { slow = true; render(); });
}

// ---------- μοντέλο ----------
const set = () => { const s = st.settings.main || {}; return { shopDay: clamp(num(s.shopDay, 4), 0, 6), cookDays: Array.isArray(s.cookDays) && s.cookDays.length ? s.cookDays : [4, 6, 1], people: clamp(num(s.people, 2), 1, 8) }; };
const clean = r => ({ ...r, prep: num(r.prep), cook: num(r.cook), diff: clamp(Math.round(num(r.diff, 1)), 1, 3), serv: clamp(num(r.serv, 2), 1, 20), keep: clamp(num(r.keep, 1), 1, 7), ing: Array.isArray(r.ing) ? r.ing.filter(i => i && typeof i === "object") : [], steps: Array.isArray(r.steps) ? r.steps : [] });
const LEG = ["lentils", "chickpea", "kidney", "beans", "redlentil", "blackeye"], SEA = ["tuna", "fish", "shrimp"], YOG = ["yogurt", "yogurt1k"];
const tagsOf = r => { // βγαίνουν από τα υλικά, ώστε να ισχύουν και όταν αλλάζει η συνταγή
  const has = (...k) => r.ing.some(i => k.includes(i.p)), q = (...k) => r.ing.reduce((a, i) => a + (k.includes(i.p) ? num(i.q) : 0), 0) / r.serv;
  return [[r.slot === "snack", r.kind || "Έξτρα"], [r.ing.some(i => PRODUCTS[i.p]?.ready), "Έτοιμα"], [has("chicken", "thigh"), "Κοτόπουλο"], [has("penne", "pennew", "spag", "orzo", "noodles"), "Ζυμαρικά"], [q("egg") >= .5, "Αυγά"], [has("cottage"), "Cottage"], [q(...YOG) >= 50, "Γιαούρτι"], [q("garlic") >= 1, "Σκόρδο"], [has(...LEG), "Όσπρια"], [has("mince", "beef"), "Κιμάς"], [has("pork"), "Χοιρινό"], [has(...SEA), "Ψάρι"], [r.art === "salad", "Σαλάτα"], [r.ing.length > 0 && r.ing.every(i => PRODUCTS[i.p] && PRODUCTS[i.p].aisle !== "meat" && !PRODUCTS[i.p].meat && i.p !== "stock" && !SEA.includes(i.p)), "Χωρίς κρέας"]].filter(x => x[0]).map(x => x[1]);
};
const family = r => ["Έτοιμα", "Κοτόπουλο", "Ψάρι", "Χοιρινό", "Κιμάς", "Όσπρια", "Cottage", "Αυγά"].find(t => r.tags.includes(t)) || "Λαχανικά";
const recipes = () => {
  const own = Object.fromEntries(Object.entries(st.recipes).map(([id, r]) => [id, clean(r)])), base = new Set(RECIPES.map(r => r.id));
  return [...RECIPES.map(r => own[r.id] ? { ...r, ...own[r.id], id: r.id, edited: true } : r), ...Object.entries(own).filter(([id]) => !base.has(id)).map(([id, r]) => ({ ...r, id, custom: true }))].map(r => ({ ...r, tags: tagsOf(r) }));
};
const rec = id => recipes().find(r => r.id === id);
const price = p => num(st.prices[p.id]?.price, p.price);
const searchUrl = n => "https://www.sklavenitis.gr/apotelesmata-anazitisis/?q=" + encodeURIComponent(n);
const line = (i, k) => { // ένα υλικό, για k φορές τη συνταγή
  const p = PRODUCTS[i.p], q = num(i.q) * k;
  return p ? { p, q, name: p.name, unit: p.unit, cost: p.flag === "have" ? 0 : q / p.pack * price(p), shelf: p.shelf, url: p.url } : { p: null, q, name: i.n || "Υλικό", unit: i.u || "", cost: i.c == null || i.c === "" ? null : num(i.c) * k, shelf: "Βρες το στον Σκλαβενίτη", url: searchUrl(i.n || "") };
};
const packs = (p, q) => p.flag === "kg" ? Math.ceil(q / 100 - 1e-6) / 10 : Math.ceil(q / p.pack - 1e-6);
function info(r, serv = r.serv) {
  const k = serv / r.serv, L = r.ing.map(i => line(i, k)), n = [0, 0, 0, 0];
  let cost = 0, till = 0, home = 0, unknown = [];
  for (const l of L) {
    if (l.cost == null) unknown.push(l.name); else cost += l.cost;
    if (l.p) { const f = l.unit === "g" || l.unit === "ml" ? l.q / 100 : l.q; l.p.nut.forEach((v, j) => n[j] += v * f); l.n = packs(l.p, l.q); l.pack = l.p.flag === "have" ? 0 : l.n * price(l.p); if (l.p.flag === "have") {} else if (l.p.flag === "pantry") home += l.pack; else till += l.pack; }
    else if (l.cost != null) { l.pack = l.cost; till += l.cost; }
  }
  return { L, cost, till, home, unknown, per: cost / serv, n: n.map(v => v / serv), noNut: L.filter(l => !l.p).map(l => l.name) };
}
const DIFF = ["", "Εύκολο", "Μέτριο", "Θέλει χρόνο"];
const qty = (q, u) => ((u === "g" || u === "ml") && q >= 1000 ? (q / 1000).toLocaleString("el-GR", { maximumFractionDigits: 2 }) + (u === "g" ? " kg" : " lt") : u === "τεμ" ? (q % 1 === .5 ? (q > 1 ? Math.floor(q) : "") + "½" : dec(q)) + " τεμ." : dec(q) + " " + u);
let off = 0;
const start = () => { const t = today(); return plus(t, -((wd(t) - set().shopDay + 7) % 7) + off * 7); };
const cooksOf = slot => Object.entries(st.cooks).map(([id, c]) => ({ ...c, id })).filter(c => c.slot === slot && /^\d{4}-\d\d-\d\d$/.test(c.date) && rec(c.r)).sort((a, b) => a.date < b.date ? -1 : 1);
function segs(slot, from) {
  const all = cooksOf(slot), ppl = set().people;
  return all.map((c, i) => {
    const r = rec(c.r), want = clamp(Math.floor(c.serv / ppl), 1, Math.max(1, r.keep)), nx = all[i + 1];
    const days = nx ? clamp(diff(c.date, nx.date), 1, want) : want, a = diff(from, c.date);
    return { c, r, days, row: Math.max(0, a), end: Math.min(7, a + days), cont: a < 0 };
  }).filter(s => s.row < 7 && s.end > 0);
}

const snacks = from => cooksOf("snack").map(c => ({ c, r: rec(c.r) })).filter(x => x.c.date < plus(from, 7) && plus(x.c.date, x.r.keep) > from);

// ---------- εικόνες ----------
const PAL = { pasta: ["#ffb3cf", "#f0649a"], drum: ["#ffb03a", "#e0631b"], soup: ["#a9d977", "#4c9a3c"], bowl: ["#8fd0ff", "#2f86d8"], patty: ["#ff9a82", "#e2442a"], egg: ["#ffe15c", "#f2a516"], salad: ["#b9e6a0", "#5aa94a"], toast: ["#ffd0a0", "#e58a3c"], wrap: ["#d9c0ff", "#8d5fd6"],
  tray: ["#ffc08a", "#d9541e"], fish: ["#9fe0e6", "#1f8fa3"], pot: ["#f5d06a", "#b8801a"], pizza: ["#ffab94", "#cf3a22"], potato: ["#f1d3a2", "#a8703a"], jar: ["#c9d6ff", "#5b74d6"], pancake: ["#ffdf94", "#d98a1e"], muffin: ["#d3e88c", "#7f9f22"], cake: ["#ffc4d6", "#d94f7c"], cup: ["#e3c9f5", "#9256b8"], bar: ["#e6c5a8", "#8a5530"], garlic: ["#f3e3c0", "#c49a3a"], pie: ["#ffe7a3", "#c98a1e"] };
const artKey = r => Object.hasOwn(PAL, r.art) ? r.art : "bowl";
const col = r => { const [c, l] = PAL[artKey(r)]; return `--c:${c};--lid:${l}`; };
const bowl = c => `<path d="M8 50h84c0 24-18 38-42 38S8 74 8 50z" fill="${c}"/><path d="M8 50h84c0 4-.6 8-1.700 11H9.700C8.600 58 8 54 8 50z" fill="#fff" opacity=".3"/>`;
const ART = {
  pasta: `<g stroke="#e08a1e" stroke-width="2" fill="#ffd257"><path d="m18 40 22-18 7 8-22 18zM44 28l28-8 3 10-28 8zM50 40l26-6 3 10-26 6z"/></g><circle cx="34" cy="44" r="9" fill="#e2442a"/><circle cx="66" cy="46" r="7" fill="#e2442a"/><path d="M48 24c4-12 14-12 18-8-4 8-10 10-18 8z" fill="#3f9142"/>` + bowl("#fff"),
  drum: `<path d="M60 60 80 80" stroke="#fff" stroke-width="10" stroke-linecap="round"/><circle cx="84" cy="77" r="7" fill="#fff"/><circle cx="77" cy="85" r="7" fill="#fff"/><path d="M20 22c14-14 40-8 48 10 6 14 2 28-6 34s-24 6-36-4C12 50 8 34 20 22z" fill="#a8481a"/><path d="M26 28c8-8 20-8 27-2" stroke="#e08a4a" stroke-width="6" stroke-linecap="round" fill="none"/>`,
  soup: `<ellipse cx="50" cy="48" rx="42" ry="13" fill="#8a4a22"/><g fill="#5c2d12"><circle cx="30" cy="47" r="4"/><circle cx="44" cy="52" r="4"/><circle cx="62" cy="51" r="4"/><circle cx="72" cy="45" r="4"/></g><g fill="#fff"><path d="m42 36 14-2 2 11-13 2zM58 40l9-3 4 8-9 3z"/></g><path d="M36 26c-5-6 5-9 0-16M54 24c-5-6 5-9 0-16" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M8 50c8 14 76 14 84 0 0 24-18 38-42 38S8 74 8 50z" fill="#fff"/>`,
  bowl: `<path d="M12 50c0-20 16-28 30-26l8 26z" fill="#fff"/><path d="M40 50c0-22 10-30 22-28 8 8 6 20 2 28z" fill="#c8662a"/><path d="M62 50c0-16 8-22 16-18 8 4 10 12 10 18z" fill="#4c9a3c"/><g fill="#ffd53d"><circle cx="56" cy="44" r="4"/><circle cx="48" cy="46" r="4"/><circle cx="64" cy="47" r="4"/></g><g fill="#e2442a"><circle cx="26" cy="46" r="6"/><circle cx="78" cy="46" r="6"/></g>` + bowl("#2c1338"),
  patty: `<ellipse cx="50" cy="68" rx="46" ry="18" fill="#fff"/><path d="M16 58c0-10 12-16 24-16s22 6 22 16-10 14-22 14-24-4-24-14z" fill="#7d3716"/><path d="M42 50c0-9 10-14 21-14s21 5 21 14-10 13-21 13-21-4-21-13z" fill="#96451d"/><path d="M50 46c7-4 18-5 25-1M24 54c5-4 11-5 17-4" stroke="#c9794a" stroke-width="4" fill="none" stroke-linecap="round"/><path d="m62 70 20-8 4 7-19 8z" fill="#ffd257"/>`,
  egg: `<path d="M22 36c8-20 34-24 46-12 8 8 22 10 22 28S72 84 52 82 12 78 10 60c-1-10 8-14 12-24z" fill="#fff"/><circle cx="50" cy="52" r="17" fill="#ff9f1c"/><path d="M40 48c2-5 7-7 11-7" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  salad: `<path d="M10 50c0-18 14-26 24-18 4-16 24-18 30-2 14-6 26 6 26 20z" fill="#3f9142"/><path d="M24 50c2-10 10-14 18-10M60 48c0-8 6-12 14-10" stroke="#a9e07e" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="36" cy="42" r="9" fill="#e2442a"/><path d="M52 50c-2-12 4-18 10-18s12 6 10 18z" fill="#fff"/><circle cx="62" cy="44" r="6" fill="#ff9f1c"/>` + bowl("#ff6a4d"),
  toast: `<path d="M16 38c-8-14 8-24 34-24s42 10 34 24v40a8 8 0 0 1-8 8H24a8 8 0 0 1-8-8z" fill="#a85a22"/><path d="M24 38c-6-10 6-17 26-17s32 7 26 17v36a5 5 0 0 1-5 5H29a5 5 0 0 1-5-5z" fill="#fff"/><ellipse cx="50" cy="52" rx="19" ry="15" fill="#fff3c2"/><circle cx="50" cy="52" r="9" fill="#ff9f1c"/>`,
  wrap: `<path d="M30 24c10-10 32-10 42 0l-4 16H34z" fill="#3f9142"/><circle cx="44" cy="24" r="8" fill="#e2442a"/><path d="M52 14h16l2 18H52z" fill="#c8662a"/><path d="M26 30c14 8 36 8 50 0L62 86a6 6 0 0 1-6 4H46a6 6 0 0 1-6-4z" fill="#ffe3b0"/><path d="M76 30 48 90h8a6 6 0 0 0 6-4z" fill="#eebd74"/>`,
  tray: `<rect x="6" y="30" width="88" height="50" rx="12" fill="#2c1338"/><rect x="13" y="36" width="74" height="38" rx="7" fill="#e2442a"/><g stroke="#3f9142" stroke-width="3" fill="#d9f0a8"><circle cx="28" cy="48" r="8"/><circle cx="72" cy="61" r="8"/></g><g stroke="#5b2a78" stroke-width="3" fill="#f3e6d0"><circle cx="50" cy="46" r="8"/><circle cx="33" cy="64" r="7"/></g><path d="m62 41 15-2 2 11-14 2zM46 58l12-2 2 10-12 2z" fill="#fff"/>`,
  fish: `<ellipse cx="50" cy="70" rx="46" ry="16" fill="#fff"/><path d="M14 50c12-22 44-24 60-4l16-14c2 12 2 24 0 34L74 54c-16 20-48 18-60-4z" fill="#f08a3c"/><path d="M40 36c6 8 6 22 0 30M54 36c5 8 5 20 0 28" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="26" cy="46" r="4" fill="#2c1338"/><path d="M58 78a14 14 0 0 1 28 0z" fill="#ffe15c" stroke="#e0a81e" stroke-width="3"/>`,
  pot: `<path d="M18 42c4-16 18-18 26-10 6-14 26-12 28 2 8-2 12 4 12 10z" fill="#ffe08a"/><path d="M34 42c0-10 8-14 16-12s10 8 8 14z" fill="#a8582c"/><path d="M62 42c2-8 10-10 16-6l2 8z" fill="#ff9f1c"/><rect x="2" y="50" width="96" height="10" rx="5" fill="#8f2413"/><path d="M12 42h76v32a14 14 0 0 1-14 14H26a14 14 0 0 1-14-14z" fill="#e2442a"/><path d="M12 42h76v8H12z" fill="#fff" opacity=".35"/>`,
  pizza: `<circle cx="50" cy="52" r="40" fill="#c9792e"/><circle cx="50" cy="52" r="33" fill="#ffd257"/><g fill="#e2442a"><circle cx="38" cy="38" r="7"/><circle cx="66" cy="50" r="7"/><circle cx="42" cy="68" r="7"/></g><g fill="#fff"><path d="M54 32c0-8 14-8 14 0l-4 1v6h-6v-6zM24 54c0-8 14-8 14 0l-4 1v6h-6v-6z"/></g><path d="m56 66 10 4M50 48l6 6" stroke="#3f9142" stroke-width="5" stroke-linecap="round"/>`,
  potato: `<path d="M8 58c0-22 18-32 42-32s42 10 42 32-18 28-42 28S8 80 8 58z" fill="#a8703a"/><path d="M20 50c6-12 54-12 60 0 2 12-12 20-30 20s-32-8-30-20z" fill="#ffe9a8"/><path d="M34 44c4-10 28-10 32 0 2 8-8 12-16 12s-18-4-16-12z" fill="#fff"/><g fill="#a82a1a"><circle cx="30" cy="54" r="4"/><circle cx="68" cy="56" r="4"/><circle cx="54" cy="61" r="4"/></g><path d="m42 42 6 5M54 40l-3 6" stroke="#3f9142" stroke-width="4" stroke-linecap="round"/>`,
  jar: `<path d="M24 28h52v50a12 12 0 0 1-12 12H36a12 12 0 0 1-12-12z" fill="#fff"/><path d="M24 62h52v16a12 12 0 0 1-12 12H36a12 12 0 0 1-12-12z" fill="#e8c48e"/><path d="M24 50h52v12H24z" fill="#f0649a"/><g fill="#b98a4a"><circle cx="36" cy="72" r="3"/><circle cx="50" cy="78" r="3"/><circle cx="62" cy="70" r="3"/></g><circle cx="40" cy="26" r="11" fill="#ffe99a" stroke="#e6b93a" stroke-width="3"/><circle cx="60" cy="26" r="11" fill="#ffe99a" stroke="#e6b93a" stroke-width="3"/><path d="M20 32h60v9H20z" fill="#2c1338"/>`,
  pancake: `<ellipse cx="50" cy="78" rx="46" ry="12" fill="#fff"/><g stroke="#b5651d" stroke-width="3" fill="#f2b35a"><rect x="16" y="64" width="68" height="14" rx="7"/><rect x="18" y="51" width="64" height="14" rx="7"/><rect x="16" y="38" width="68" height="14" rx="7"/></g><path d="M30 38c2-10 38-10 40 0 0 6-6 4-8 10s-8 4-9-2-10 0-14-3-9 1-9-5z" fill="#fff"/><path d="M42 22c4-5 14-5 18 0 0 9-6 14-9 15-3-1-9-6-9-15z" fill="#e2442a"/><path d="M44 21c4 3 10 3 14 0l-7-6z" fill="#3f9142"/>`,
  muffin: `<path d="M22 50h56l-8 36a5 5 0 0 1-5 4H35a5 5 0 0 1-5-4z" fill="#fff"/><path d="m36 54 4 34M50 54v34M64 54l-4 34" stroke="#d9cfe0" stroke-width="4"/><path d="M14 46c0-10 8-12 12-14 4-14 44-14 48 0 4 2 12 4 12 14 0 8-8 10-14 10H28c-6 0-14-2-14-10z" fill="#f2b93a"/><path d="m34 36 9 4M56 30l8 6M50 46l9-2" stroke="#3f9142" stroke-width="5" stroke-linecap="round"/><path d="m26 44 9-1 1 7-9 1zM66 42l9 1-1 7-9-1z" fill="#fff"/>`,
  cake: `<path d="M8 46 78 24c10 4 14 12 14 22z" fill="#fff"/><path d="M8 46h84v28H8z" fill="#fff3d6"/><path d="M8 74h84v10H8z" fill="#b5723a"/><path d="M8 46 78 24c10 4 14 12 14 22 0 10-8 12-9 4-2-6-8-4-9 3-1 9-10 9-11 0-1-6-7-6-8 0-2 7-10 5-10-2s-8-4-10-1-8 2-9-2z" fill="#e0355f"/><path d="M50 18c5-6 16-6 20 0 0 10-6 15-10 17-4-2-10-7-10-17z" fill="#ff5a4a"/><path d="M52 17c5 4 11 4 16 0l-8-8z" fill="#3f9142"/>`,
  cup: `<path d="M24 36c-2-16 14-14 18-22 8 2 10 8 8 12 12-4 26 0 26 10z" fill="#fff"/><path d="M18 36h64l-10 36a8 8 0 0 1-8 6H36a8 8 0 0 1-8-6z" fill="#6b3a22"/><path d="M18 36h64l-3 11H21z" fill="#fff"/><path d="M46 78h8v8h-8zM32 85h36v6H32z" fill="#fff"/><circle cx="62" cy="26" r="6" fill="#e2442a"/>`,
  bar: `<g transform="rotate(-14 50 50)"><rect x="10" y="24" width="80" height="24" rx="6" fill="#c98a45"/><rect x="10" y="42" width="80" height="8" rx="4" fill="#4a2412"/><rect x="10" y="56" width="80" height="24" rx="6" fill="#c98a45"/><rect x="10" y="74" width="80" height="8" rx="4" fill="#4a2412"/><g fill="#ffe3b0"><circle cx="24" cy="33" r="4"/><circle cx="42" cy="36" r="4"/><circle cx="62" cy="31" r="4"/><circle cx="78" cy="37" r="4"/><circle cx="32" cy="65" r="4"/><circle cx="54" cy="68" r="4"/><circle cx="74" cy="64" r="4"/></g></g>`,
  pie: `<ellipse cx="50" cy="74" rx="46" ry="14" fill="#fff"/><path d="M14 66 52 24l36 42z" fill="#ffe59a"/><path d="M14 66h74v10H14z" fill="#e8a63a"/><path d="M52 24 88 66H74L50 36z" fill="#f5c45e"/><path d="M24 58h52M32 50h36M40 42h20" stroke="#e8a63a" stroke-width="3" stroke-linecap="round"/><path d="M14 66h74" stroke="#b5651d" stroke-width="3"/>`,
  garlic: `<g transform="rotate(-20 50 56)"><rect x="4" y="44" width="92" height="34" rx="17" fill="#b5651d"/><rect x="9" y="42" width="82" height="27" rx="13" fill="#ffe08a"/><path d="m24 50 7 4M44 60l7-4M62 50l7 5M78 58l-5 4" stroke="#3f9142" stroke-width="4" stroke-linecap="round"/></g><path d="M68 10c2 8 4 10 10 14 10 7 8 22-10 22s-20-15-10-22c6-4 8-6 10-14z" fill="#fff"/><path d="M68 22c-5 7-5 17 0 24M68 22c5 7 5 17 0 24" stroke="#c9b3d6" stroke-width="3" fill="none"/>`
};
const art = r => `<svg class="art" viewBox="0 0 100 100" aria-hidden="true">${ART[artKey(r)]}</svg>`;

// ---------- iPhone και κοινό πλάνο ----------
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
let hideInst = false;
const instNote = () => window.claude || installed || !ios || hideInst ? "" : `<div class="note inst"><b>Βάλε το Τάπερ στην οθόνη του iPhone</b><ol><li>Πάτα το κουμπί κοινοποίησης του Safari (τετράγωνο με βελάκι).</li><li>Διάλεξε «Προσθήκη στην οθόνη Αφετηρίας».</li><li>Άνοιξέ το από το νέο εικονίδιο.</li></ol><button data-a="noinst">Όχι τώρα</button></div>`;
const CODE = "TAPER1.";
const pack = () => { const b = new TextEncoder().encode(JSON.stringify(st)); let t = ""; b.forEach(x => t += String.fromCharCode(x)); return CODE + btoa(t); };
function unpack(t) { const m = String(t).replace(/\s+/g, "").match(/TAPER1\.([A-Za-z0-9+/=]+)/); if (!m) return null; try { const s = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1]), c => c.charCodeAt(0)))); return isObj(s) && isObj(s.cooks) ? s : null; } catch { return null; } }
function linkSheet() {
  view = { t: "link" };
  sheet(top("Κοινό πλάνο") + `<form class="body" id="lf"><p>Τα δύο κινητά βλέπουν το ίδιο πλάνο, τις ίδιες συνταγές και την ίδια λίστα.</p><label class="f">Κωδικός ή διεύθυνση βάσης<textarea name="t" rows="4" placeholder="Επικόλλησε εδώ" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label><p style="font-size:14px;color:var(--soft);margin-top:8px">Στο πρώτο κινητό βάλε τη διεύθυνση της βάσης από το Firebase. Στο δεύτερο βάλε το μήνυμα που θα στείλει το πρώτο: το πλάνο του θα πάρει τη θέση του δικού σου, και οι συνταγές που έγραψες εδώ θα μείνουν.</p><div class="acts"><button class="b p w">Σύνδεση</button></div></form>`, true);
}
async function doLink(f) {
  const l = sync.read(f.elements.t.value); if (!l) return toast("Δεν βρήκα κωδικό εκεί. Αντίγραψε ολόκληρο το μήνυμα.");
  const b = f.querySelector(".b.p"); if (b.disabled) return; b.disabled = true; b.textContent = "Συνδέω…";
  const old = structuredClone(st);
  try {
    await sync.link(l, () => { st.settings.main ??= set(); return COLS.flatMap(c => Object.keys(st[c]).map(id => c + "/" + id)); },
      () => { const own = { ...st.recipes }; load({ recipes: own }); return Object.keys(own).map(id => "recipes/" + id); });
    persist(); off = 0; render(); settings();
    l.fresh ? toast("Έτοιμο. Στείλε τώρα τον κωδικό στο άλλο κινητό.") : toast("Τα κινητά συνδέθηκαν.", () => { sync.stop(); load(old); persist(); sh.close(); render(); });
  } catch (e) { b.disabled = false; b.textContent = "Σύνδεση"; toast({ rules: "Η βάση δεν δίνει πρόσβαση. Έλεγξε τους κανόνες της στο Firebase.", empty: "Δεν υπάρχει κοινό πλάνο με αυτόν τον κωδικό." }[e.message] || "Δεν απάντησε η βάση. Έλεγξε τη σύνδεση και τη διεύθυνση."); }
}
const sendText = async text => { try { if (navigator.share) return await navigator.share({ text }); } catch (e) { if (e?.name === "AbortError") return; } try { await navigator.clipboard.writeText(text); toast("Αντιγράφηκε. Στείλ' το με μήνυμα."); } catch { toast("Δεν αντιγράφηκε. Δοκίμασε ξανά."); } };
function shareSheet() {
  view = { t: "share" };
  sheet(top("Στείλε το πλάνο") + `<form class="body" id="inf"><p>Στέλνει πλάνο, συνταγές που αλλάξατε, τιμές και λίστα. Ο άλλος αντιγράφει όλο το μήνυμα και το επικολλά εδώ.</p><div class="acts"><button type="button" class="b p w" data-a="send">Στείλε το δικό μου</button></div><label class="f">Πήρα μήνυμα<textarea name="t" rows="4" placeholder="Επικόλλησε εδώ το μήνυμα" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label><p style="font-size:14px;color:var(--soft);margin-top:8px">Αντικαθιστά ό,τι έχεις σε αυτό το κινητό.</p><div class="acts"><button class="b w">Βάλε το στο κινητό μου</button></div></form>`, true);
}

// ---------- οθόνες ----------
let tab = ["recipes", "shop"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "week";
let q = "", filt = "Όλες", sort = "def", idea = "", busy = false;
const modeNote = () => instNote() + (mode === "wait" ? `<p class="note">${slow ? "Αργεί η σύνδεση με τα αποθηκευμένα σας. Οι συνταγές διαβάζονται κανονικά." : "Φορτώνω το πλάνο σας…"}</p>` : mode === "local" && window.claude ? `<p class="note">Οι αλλαγές μένουν μόνο σε αυτή τη συσκευή. Για κοινό πλάνο, μπείτε και οι δύο με λογαριασμό Claude.</p>` : "");
function render() {
  document.querySelectorAll(".tabs button").forEach(b => b.dataset.v === tab ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  ({ week: drawWeek, recipes: drawRecipes, shop: drawShop })[tab]();
}
const weekNav = () => { const s = start(); return `<div class="weeknav"><button class="ib" data-a="wk" data-v="-1" aria-label="Προηγούμενη εβδομάδα"><svg viewBox="0 0 24 24"><path d="m14 6-6 6 6 6"/></svg></button><b>${nice(s)} έως ${nice(plus(s, 6))}</b><button class="ib" data-a="wk" data-v="1" aria-label="Επόμενη εβδομάδα"><svg viewBox="0 0 24 24"><path d="m10 6 6 6-6 6"/></svg></button></div>`; };
function drawWeek() {
  const s = start(), A = { main: segs("main", s), light: segs("light", s) }, n = A.main.filter(x => !x.cont), sn = snacks(s), meals = A.main.length + A.light.length, any = meals + sn.length;
  let pr = 0, dd = 0;
  for (let i = 0; i < 7; i++) { const m = ["main", "light"].map(k => A[k].find(x => x.row <= i && i < x.end)).filter(Boolean); if (m.length) { dd++; m.forEach(x => pr += info(x.r).n[1]); } }
  $("#head").innerHTML = weekNav() + (any ? `<h1>${n.length ? "Μαγειρεύετε " + pl(n.length, "φορά", "φορές") : meals ? "Μόνο γρήγορα γεύματα" : "Μόνο πρωινό και γλυκό"}</h1><p>${n.length ? n.map(x => WDL[wd(x.c.date)]).join(", ") + ". " : ""}${dd ? `Περίπου ${Math.round(pr / dd)} g πρωτεΐνη τη μέρα ο καθένας, από τα δύο γεύματα.` : ""}</p>` : `<h1>Τι θα φάμε;</h1>`);
  if (mode === "wait") { $("#main").innerHTML = modeNote(); return; }
  if (!any) { $("#main").innerHTML = modeNote() + `<div class="empty">${art({ art: "bowl" })}<h2>Άδειο ψυγείο</h2><p>Φτιάχνω πλάνο με βάση τις μέρες που μαγειρεύετε, και το αλλάζετε όπως θέλετε.</p><div class="acts"><button class="b p w" data-a="auto">Φτιάξε την εβδομάδα</button><button class="b w" data-a="pick" data-d="${off ? s : today()}" data-s="main">Διάλεξε ένα φαγητό</button></div></div>`; return; }
  let h = "";
  for (let i = 0; i < 7; i++) {
    const d = plus(s, i);
    h += `<div class="day${d === today() ? " now" : ""}" style="grid-row:${i + 1}">${WD[wd(d)]}<b>${D(d).getDate()}</b></div>`;
    for (const [k, cI] of [["main", 2], ["light", 3]]) if (!A[k].some(x => x.row <= i && i < x.end)) h += `<button class="add" style="grid-area:${i + 1}/${cI}" data-a="pick" data-d="${d}" data-s="${k}" aria-label="Πρόσθεσε ${k === "main" ? "κυρίως" : "ελαφρύ"}, ${WDL[wd(d)]}">+</button>`;
  }
  for (const [k, cI] of [["main", 2], ["light", 3]]) for (const x of A[k]) {
    const sp = x.end - x.row;
    h += `<button class="box s${sp}${x.cont ? " cont" : ""}" style="${col(x.r)};grid-area:${x.row + 1}/${cI}/span ${sp}" data-a="open" data-id="${esc(x.r.id)}" data-c="${esc(x.c.id)}"><strong>${esc(x.r.short || x.r.name)}</strong><span>${x.cont ? "Από " + WDL[wd(x.c.date)] : tot(x.r) + "', " + pl(x.c.serv, "μερίδα", "μερίδες")}</span>${sp > 1 ? `<span>Φτάνει για ${pl(x.days, "μέρα", "μέρες")}</span>` : ""}${art(x.r)}</button>`;
  }
  $("#main").innerHTML = modeNote() + `<div class="heads"><span></span><span>Κυρίως</span><span>Ελαφρύ</span></div><div class="week">${h}</div><section class="side"><h2>Πρωινό, γλυκό και έξτρα</h2>${sn.map(x => `<button class="row" data-a="open" data-id="${esc(x.r.id)}" data-c="${esc(x.c.id)}"><span class="tile" style="${col(x.r)}">${art(x.r)}</span><span><strong>${esc(x.r.name)}</strong><span class="meta"><span><b>${WDL[wd(x.c.date)]}</b></span><span>${pl(x.c.serv, "μερίδα", "μερίδες")}</span><span>${x.r.keep > 1 ? `τρώγεται ως ${WDL[wd(plus(x.c.date, x.r.keep - 1))]}` : "τρώγεται αμέσως"}</span></span></span></button>`).join("")}<button class="add wide" data-a="pick" data-d="${off || today() < s ? s : today()}" data-s="snack">+ Πρόσθεσε πρωινό, γλυκό ή έξτρα</button></section><div class="acts"><button class="b p" data-a="tab" data-v="shop">Λίστα για ψώνια</button><button class="b" data-a="auto">Άλλο πλάνο</button>${mode === "local" && !sync?.on ? `<button class="b" data-a="shareplan">Στείλε το πλάνο</button>` : ""}</div>`;
}
const FIL = ["Όλες", "Κυρίως", "Ελαφριά", "Πρωινό", "Γλυκό", "Έξτρα", "Έτοιμα", "Έως 20'", "Χωρίς κρέας", "Σκόρδο", "Γιαούρτι", "Όσπρια", "Ψάρι", "Ζυμαρικά", "Κιμάς", "Χοιρινό", "Κοτόπουλο", "Αυγά", "Σαλάτα", "Cottage", "Δικές μας"];
const SLOT = { main: "κυρίως", light: "ελαφρύ", snack: "πρωινό, γλυκό ή έξτρα" };
const tot = r => num(r.prep) + num(r.cook);
function listRows(L, attr) { return L.map(r => { const f = info(r); return `<button class="row" ${attr(r)}><span class="tile" style="${col(r)}">${art(r)}</span><span><strong>${esc(r.name)}</strong><span class="meta"><span><b>${tot(r)}'</b></span><span><b>${eur(f.per)}</b> η μερίδα</span><span><b>${Math.round(f.n[1])} g</b> πρωτεΐνη</span><span>${DIFF[r.diff] || ""}</span></span></span></button>`; }).join(""); }
function match() {
  const w = fold(q).split(/\s+/).filter(Boolean);
  const L = recipes().filter(r => (filt === "Όλες" || (filt === "Κυρίως" && r.slot === "main") || (filt === "Ελαφριά" && r.slot === "light") || (filt === "Έως 20'" && tot(r) <= 20) || (filt === "Δικές μας" && (r.custom || r.edited)) || r.tags.includes(filt)))
    .filter(r => { const t = fold(r.name + " " + r.tags.join(" ") + " " + r.ing.map(i => line(i, 1).name).join(" ")); return w.every(x => t.includes(x)); });
  const by = { time: r => tot(r), cost: r => info(r).per, prot: r => -info(r).n[1], fib: r => -info(r).n[3] }[sort];
  return by ? L.sort((a, b) => by(a) - by(b)) : L;
}
function drawRows() { const L = match(); $("#count").textContent = pl(L.length, "συνταγή", "συνταγές"); $("#rows").innerHTML = L.length ? listRows(L, r => `data-a="open" data-id="${esc(r.id)}"`) : `<p class="note">Καμία συνταγή με αυτά. Σβήσε ένα φίλτρο ή γράψε τη δική σας.</p>`; }
function drawRecipes() {
  const keepChips = $(".chips")?.scrollLeft || 0;
  $("#head").innerHTML = `<h1>Συνταγές</h1>`;
  $("#main").innerHTML = modeNote() + `<input class="search" id="q" type="search" placeholder="Ψάξε φαγητό ή υλικό" aria-label="Ψάξε φαγητό ή υλικό" value="${esc(q)}">
  <div class="chips">${FIL.map(f => `<button class="chip" data-a="fil" data-v="${f}" aria-pressed="${f === filt}">${f}</button>`).join("")}</div>
  <div class="sort"><span id="count"></span><select id="sort" aria-label="Ταξινόμηση">${[["def", "Προτεινόμενες"], ["time", "Πιο γρήγορες"], ["cost", "Πιο φθηνές"], ["prot", "Περισσότερη πρωτεΐνη"], ["fib", "Περισσότερες ίνες"]].map(([v, t]) => `<option value="${v}"${v === sort ? " selected" : ""}>${t}</option>`).join("")}</select></div>
  <div id="rows"></div>
  ${sample ? `<section class="ask"><h2>Ζήτα νέα συνταγή</h2><p>Γράψε τι έχετε όρεξη ή τι περισσεύει στο ψυγείο. Ο Claude τη γράφει και τη διορθώνεις πριν την κρατήσεις.</p><textarea id="idea" rows="2" aria-label="Τι έχετε όρεξη" placeholder="Κάτι με μανιτάρια και κοτόπουλο, έως 30 λεπτά">${esc(idea)}</textarea><button class="b p w" data-a="ask"${busy ? " disabled" : ""}>${busy ? "Γράφω τη συνταγή…" : "Γράψε συνταγή"}</button></section>` : ""}
  <div class="acts"><button class="b w" data-a="new">Γράψε δική σας συνταγή</button></div>`;
  $(".chips").scrollLeft = keepChips; drawRows();
}
function shopping() {
  const s = start(), e = plus(s, 7), P = {}, C = {}, L = [];
  for (const c of Object.values(st.cooks)) {
    const r = rec(c.r); if (!r || !(c.date >= s && c.date < e)) continue;
    for (const i of r.ing) { const l = line(i, c.serv / r.serv); if ((!l.q || l.p?.flag === "have") && l.p) continue;
      const o = l.p ? (P[l.p.id] ??= { p: l.p, q: 0, use: new Set() }) : (C[fold(l.name) + l.unit] ??= { n: l.name, unit: l.unit, q: 0, cost: 0, miss: false, use: new Set() });
      o.q += l.q; o.use.add(r.short || r.name); if (!l.p) l.cost == null ? o.miss = true : o.cost += l.cost; }
  }
  if (P.yogurt || P.yogurt1k) { // ίδιο γιαούρτι σε δύο συσκευασίες: κιλά για τα πολλά, μικρά για το υπόλοιπο
    const all = (P.yogurt?.q || 0) + (P.yogurt1k?.q || 0), use = new Set([...(P.yogurt?.use || []), ...(P.yogurt1k?.use || [])]);
    let best = null; for (let k = 0; k <= Math.ceil(all / 1000); k++) { const c = Math.ceil(Math.max(0, all - k * 1000) / 200 - 1e-6), cost = k * price(PRODUCTS.yogurt1k) + c * price(PRODUCTS.yogurt); if (!best || cost < best.cost) best = { k, c, cost }; }
    delete P.yogurt; delete P.yogurt1k;
    if (best.k) P.yogurt1k = { p: PRODUCTS.yogurt1k, q: best.c ? best.k * 1000 : all, use };
    if (best.c) P.yogurt = { p: PRODUCTS.yogurt, q: all - best.k * 1000, use };
  }
  for (const o of Object.values(P)) { const k = packs(o.p, o.q); L.push({ key: s + "_" + o.p.id, pid: o.p.id, aisle: o.p.flag === "pantry" ? "pantry" : o.p.aisle, title: o.p.name, count: o.p.flag === "kg" ? dec(k * 1000 >= 1000 ? k : k * 1000) + (k >= 1 ? " kg" : " g") : k + " ×", shelf: o.p.shelf, need: qty(o.q, o.p.unit), cost: k * price(o.p), url: o.p.url, use: [...o.use] }); }
  for (const [k, o] of Object.entries(C)) L.push({ key: s + "_x" + [...k].map(c => c.codePointAt(0).toString(36)).join("").slice(0, 80), aisle: "other", title: o.n, count: o.q ? qty(o.q, o.unit) : "", shelf: "Αναζήτηση στον Σκλαβενίτη", need: "", cost: o.miss && !o.cost ? null : o.cost, url: searchUrl(o.n), use: [...o.use] });
  return L.map(x => ({ ...x, done: !!st.ticks[x.key]?.done, buy: x.aisle !== "pantry" || !!st.ticks[x.key]?.buy }));
}
function drawShop() {
  const L = shopping(), buy = L.filter(x => x.buy), X = Object.entries(st.extras).map(([id, x]) => ({ ...x, id })), total = buy.reduce((a, x) => a + (x.cost || 0), 0), left = buy.filter(x => !x.done).reduce((a, x) => a + (x.cost || 0), 0), n = buy.length + X.length, dn = buy.filter(x => x.done).length + X.filter(x => x.done).length;
  $("#head").innerHTML = weekNav() + `<div class="sum"><h1>Ψώνια</h1><span class="big">${eur(total)}</span></div><p>${!n ? "Η λίστα βγαίνει από το πλάνο της εβδομάδας." : dn === n ? "Τα πήρατε όλα." : `${dn} από ${n} στο καλάθι, μένουν ${eur(left)}`}</p>${n ? `<div class="prog"><i style="width:${dn / n * 100}%"></i></div>` : ""}`;
  if (mode === "wait") { $("#main").innerHTML = modeNote(); return; }
  const s = start(), e = plus(s, 7), meat = Object.values(st.cooks).filter(c => c.date >= plus(s, 2) && c.date < e && rec(c.r)?.ing.some(i => PRODUCTS[i.p]?.aisle === "meat")).sort((a, b) => a.date < b.date ? -1 : 1);
  const item = x => `<div class="it${x.done ? " done" : ""}"><input type="checkbox" data-k="${esc(x.key)}" id="t-${esc(x.key)}"${x.done ? " checked" : ""}><label for="t-${esc(x.key)}"><strong>${esc(x.count)} ${esc(x.title)}</strong><small>${esc(x.use.join(", "))}${x.need ? `. Χρειάζεστε ${esc(x.need)}` : ""}</small></label>${x.pid ? `<button class="pr" data-a="price" data-id="${x.pid}" aria-label="Άλλαξε τιμή, ${esc(x.title)}">${eur(x.cost)}</button>` : `<span class="pr" style="text-decoration:none">${x.cost == null ? "Χωρίς τιμή" : eur(x.cost)}</span>`}<a style="grid-column:2/-1" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.shelf)}</a></div>`;
  const G = [...Object.entries(AISLES), ["other", "Άλλα υλικά"]].map(([k, t]) => { const I = buy.filter(x => x.aisle === k); return I.length ? `<h2 class="aisle">${t}</h2>` + I.map(item).join("") : ""; }).join("");
  const pan = L.filter(x => x.aisle === "pantry"), pb = pan.filter(x => x.buy), pn = pan.filter(x => !x.buy);
  $("#main").innerHTML = modeNote() + (L.length ? "" : `<div class="empty">${art({ art: "salad" })}<h2>Δεν έχει πλάνο ακόμα</h2><p>Βάλτε φαγητά στην εβδομάδα και η λίστα γεμίζει μόνη της.</p><div class="acts"><button class="b p w" data-a="tab" data-v="week">Πήγαινε στην εβδομάδα</button></div></div>`)
  + (meat.length ? `<p class="note">Για την κατάψυξη: ${esc(meat.map(c => `${rec(c.r).short || rec(c.r).name} (${WDL[wd(c.date)]})`).join(", "))}. Αν η ημερομηνία στο κρέας δεν φτάνει, κατάψυξέ το και βάλ' το στο ψυγείο το προηγούμενο βράδυ.</p>` : "")
  + G + (pb.length ? `<h2 class="aisle">Από το ντουλάπι, θέλουν αγορά</h2>` + pb.map(item).join("") : "")
  + `<h2 class="aisle">Δικά σας</h2>` + X.map(x => `<div class="it${x.done ? " done" : ""}"><input type="checkbox" data-x="${esc(x.id)}" id="x-${esc(x.id)}"${x.done ? " checked" : ""}><label for="x-${esc(x.id)}"><strong>${esc(x.n)}</strong></label><button class="ib" data-a="delx" data-id="${esc(x.id)}" aria-label="Σβήσε ${esc(x.n)}"><svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17"/></svg></button></div>`).join("")
  + `<form class="addx" id="addx"><input name="n" aria-label="Πρόσθεσε κάτι" placeholder="Γάλα, καφές, χαρτί κουζίνας" maxlength="80" autocomplete="off"><button class="b">Πρόσθεσε</button></form>`
  + (pn.length ? `<h2 class="aisle">Μάλλον τα έχετε ήδη</h2><p style="color:var(--soft);font-size:15px">Δεν μετράνε στο σύνολο. Πάτα όποιο τελείωσε.</p><div class="days">${pn.map(x => `<button class="chip" data-a="need" data-k="${esc(x.key)}">${esc(x.title)} ${eur(x.cost)}</button>`).join("")}</div>` : "")
  + (n ? `<div class="acts"><button class="b w" data-a="copy">Αντιγραφή λίστας</button></div>` : "") + `<p style="color:var(--soft);font-size:14px;padding-bottom:20px">Τιμές από το sklavenitis.gr στις ${PRICE_DATE}. Αν άλλαξε κάτι στο ράφι, πάτα την τιμή και διόρθωσέ την.</p>`;
}

// ---------- φύλλα ----------
const sh = $("#sheet"); let view = null;
function sheet(html, small) { sh.className = small ? "small" : ""; sh.innerHTML = html; if (!sh.open) sh.showModal(); }
const X = `<button class="ib" data-a="close" aria-label="Κλείσε"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>`;
const top = t => `<div class="top"><h2>${t}</h2>${X}</div>`;
sh.addEventListener("close", () => { view = null; draft = null; });
sh.addEventListener("click", e => { if (e.target === sh && !draft) sh.close(); });
function refreshSheet() { if (view?.t === "recipe" && sh.open) { const y = sh.scrollTop; showRecipe(); sh.scrollTop = y; } }
function openRecipe(id, cook) { const r = rec(id); if (!r) return; view = { t: "recipe", id, cook, serv: cook && st.cooks[cook] ? st.cooks[cook].serv : r.serv, done: new Set() }; showRecipe(); sh.scrollTop = 0; }
function showRecipe() {
  const v = view, r = rec(v.id), c = v.cook && st.cooks[v.cook]; if (!r || (v.cook && !c)) return sh.close();
  if (c) v.serv = c.serv;
  const f = info(r, v.serv), ppl = set().people, days = v.serv / ppl, keep = Math.max(1, r.keep);
  sheet(`<div class="hero" style="${col(r)}"><div class="bar"><button class="b" style="background:#fff;color:#2c1338" data-a="edit">Επεξεργασία</button>${X}</div>${art(r)}<h2>${esc(r.name)}</h2></div><div class="body">
  <div class="facts"><div><b>${num(r.prep)}'</b>προετοιμασία</div><div><b>${num(r.cook)}'</b>μαγείρεμα</div><div><b>${DIFF[r.diff] || ""}</b>δυσκολία</div><div><b>${eur(f.till + f.home)}</b>ψώνια, ολόκληρες συσκευασίες</div><div><b>${eur(f.per)}</b>η μερίδα, όσο μπαίνει</div><div><b>${pl(keep, "μέρα", "μέρες")}</b>${keep > 1 ? "στο ψυγείο" : "φάε το αμέσως"}</div></div>
  <div class="portion"><p><b>${pl(v.serv, "μερίδα", "μερίδες")}</b><br>${days < 1 ? `Δεν φτάνει για ${ppl} άτομα` : `Για ${pl(ppl, "άτομο", "άτομα")}, ${pl(Math.floor(days), "μέρα", "μέρες")}${days > keep ? `. Κρατάει ${keep}, κατάψυξε ό,τι μείνει` : ""}`}</p><div class="step"><button data-a="serv" data-v="-1" aria-label="Λιγότερες μερίδες">−</button><output>${v.serv}</output><button data-a="serv" data-v="1" aria-label="Περισσότερες μερίδες">+</button></div></div>
  ${c ? `<div class="acts"><button class="b" data-a="swap">Άλλαξε φαγητό</button><button class="b" data-a="plan">Άλλαξε μέρα</button><button class="b d" data-a="unplan">Βγάλ' το</button></div>` : `<div class="acts"><button class="b p w" data-a="plan">Βάλε το στο πλάνο</button></div>`}
  <h3>Κάθε μερίδα έχει περίπου</h3><div class="facts" style="grid-template-columns:repeat(4,minmax(0,1fr))"><div><b>${Math.round(f.n[1])} g</b>πρωτεΐνη</div><div><b>${Math.round(f.n[2])} g</b>υδατάνθρ.</div><div><b>${Math.round(f.n[3])} g</b>ίνες</div><div><b>${Math.round(f.n[0])}</b>kcal</div></div>${f.noNut.length ? `<p style="font-size:14px;color:var(--soft);margin-top:8px">Χωρίς να μετράνε: ${esc(f.noNut.join(", "))}.</p>` : ""}
  <h3>Υλικά</h3>${f.L.map(l => `<div class="ing"><span class="q">${l.q ? esc(qty(l.q, l.unit)) : ""}</span><span><strong>${esc(l.name)}</strong>${l.p?.flag === "have" ? `<small>Το έχετε ήδη, δεν μπαίνει στα ψώνια</small>` : l.p ? `<small>${l.p.flag === "kg" ? "Χύμα" : `${l.n > 1 ? l.n + " × " : ""}${esc(qty(l.p.pack, l.p.unit))}`}, μπαίνουν ${eur(l.cost)}${l.p.flag === "pantry" ? ". Συνήθως υπάρχει στο σπίτι" : ""}</small>` : ""}<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.shelf)}</a></span><span class="e">${l.p?.flag === "have" ? "" : l.pack == null ? "?" : eur(l.pack)}</span></div>`).join("")}
  <p style="font-size:14px;color:var(--soft);margin-top:10px">Δεξιά είναι η τιμή όσων συσκευασιών χρειάζεται να αγοράσεις. Όλες μαζί κάνουν ${eur(f.till + f.home)}${f.home ? `, από τα οποία ${eur(f.home)} είναι μπαχαρικά και άλλα που συνήθως υπάρχουν ήδη στο σπίτι` : ""}. Η μερίδα κοστίζει ${eur(f.per)}, αν μετρήσεις μόνο όσο μπαίνει στο φαγητό, γιατί ό,τι περισσεύει από τις συσκευασίες μένει για άλλη φορά. Αλάτι και πιπέρι δεν υπολογίζονται.${f.unknown.length ? " Χωρίς τιμή: " + esc(f.unknown.join(", ")) + "." : ""}</p>
  <h3>Πώς γίνεται</h3><ol class="steps">${r.steps.map((s, i) => `<li><button data-a="step" data-i="${i}" aria-pressed="${v.done.has(i)}">${esc(s)}</button></li>`).join("")}</ol>
  ${r.tip ? `<p class="note">${esc(r.tip)}</p>` : ""}</div>`);
}
function pickDay() {
  const v = view, c = v.cook && st.cooks[v.cook], s = start(), t = today();
  const from = c ? s : s > t ? s : t;
  view = { ...v, t: "plan" };
  sheet(top("Ποια μέρα θα το φτιάξετε;") + `<div class="body"><div class="acts" style="margin:0">${[...Array(c ? 7 : 10)].map((_, i) => { const d = plus(from, i); return `<button class="b${c?.date === d ? " p" : ""}" data-a="setday" data-d="${d}">${WDL[wd(d)]} ${D(d).getDate()}</button>`; }).join("")}</div></div>`, true);
}
// Ένα φαγητό ανά θέση και μέρα: το νέο παίρνει τη θέση του παλιού.
function place(id, val) {
  const clash = Object.entries(st.cooks).filter(([k, c]) => k !== id && val.slot !== "snack" && c.date === val.date && c.slot === val.slot);
  const before = [...clash, [id, st.cooks[id]]];
  if (!put("cooks", id, val)) return;
  clash.forEach(([k]) => put("cooks", k, null));
  render(); toast(clash.length ? "Αντικαταστάθηκε στο πλάνο." : "Μπήκε στο πλάνο.", () => { before.forEach(([k, o]) => put("cooks", k, o || null)); render(); });
}
function servFor(r, date, slot, skip) { // τόσες μερίδες ώστε να φτάσει ως το επόμενο μαγείρεμα
  if (slot === "snack") return r.serv;
  const nx = cooksOf(slot).find(c => c.date > date && c.id !== skip), gap = nx ? diff(date, nx.date) : 2;
  return set().people * clamp(gap, 1, Math.min(Math.max(1, r.keep), slot === "light" ? 2 : 4));
}
function picker(date, slot, cook) {
  view = { t: "pick", date, slot, cook };
  const L = recipes().filter(r => (r.slot === "snack") === (slot === "snack")).sort((a, b) => (b.slot === slot) - (a.slot === slot));
  sheet(top(`${WDL[wd(date)]}, ${SLOT[slot]}`) + `<div class="body">${listRows(L, r => `data-a="choose" data-id="${esc(r.id)}"`)}</div>`);
  sh.scrollTop = 0;
}
function auto() {
  const s = start(), e = plus(s, 7), from = off === 0 && today() > s ? today() : s, S = set(), R = recipes(), before = { ...st.cooks };
  if (mode === "wait") return toast("Φορτώνει ακόμα. Δοκίμασε σε λίγο.");
  if (e <= today()) return toast("Αυτή η εβδομάδα πέρασε.");
  const recent = new Set(Object.values(st.cooks).filter(c => c.date >= plus(s, -7) && c.date < e).map(c => c.r));
  for (const [id, c] of Object.entries(st.cooks)) if (c.date >= from && c.date < e) put("cooks", id, null);
  const used = new Set();
  const choose = (slot, min, kind) => {
    const all = R.filter(r => r.slot === slot && (!kind || r.tags.includes(kind))); let P = all.filter(r => !used.has(r.id)); if (!P.length) P = all; if (!P.length) return null;
    if (P.some(r => r.keep >= min)) P = P.filter(r => r.keep >= min);
    const U = [...used].map(id => R.find(r => r.id === id)); // ποικιλία: όχι ξανά το ίδιο βασικό υλικό ή το ίδιο είδος πιάτου
    const score = r => Math.random() * 2 + (recent.has(r.id) ? -3 : 0) - U.filter(u => family(u) === family(r)).length * 2 - U.filter(u => u.art === r.art).length;
    const r = P.map(r => [score(r), r]).sort((a, b) => b[0] - a[0])[0][1]; used.add(r.id); return r;
  };
  const free = slot => { const A = segs(slot, s); return [...Array(7)].map((_, i) => i).filter(i => plus(s, i) >= from && !A.some(x => x.row <= i && i < x.end)); };
  const f = free("main"), cook = f.filter((i, j) => j === 0 || S.cookDays.includes(wd(plus(s, i))));
  cook.forEach((i, j) => { const gap = (cook[j + 1] ?? 7) - i, r = choose("main", gap); if (r) put("cooks", uid(), { date: plus(s, i), slot: "main", r: r.id, serv: S.people * clamp(gap, 1, Math.max(1, r.keep)) }); });
  const l = free("light"); for (let j = 0; j < l.length;) { const r = choose("light", 1); if (!r) break; const n = clamp(Math.min(r.keep, 2), 1, l.length - j); put("cooks", uid(), { date: plus(s, l[j]), slot: "light", r: r.id, serv: S.people * n }); j += n; }
  const day = k => plus(s, cook[Math.min(k, cook.length - 1)] ?? diff(s, from));
  [["Πρωινό", 0], ["Γλυκό", 1]].forEach(([kind, k]) => { const r = choose("snack", 2, kind); if (r) put("cooks", uid(), { date: day(k), slot: "snack", r: r.id, serv: r.serv }); });
  render(); toast("Έτοιμο το νέο πλάνο.", () => { for (const id of Object.keys(st.cooks)) if (!before[id]) put("cooks", id, null); for (const [id, c] of Object.entries(before)) if (!st.cooks[id]) put("cooks", id, c); render(); });
}

// ---------- επεξεργασία ----------
let draft = null;
const optP = Object.entries({ ...AISLES }).map(([k, t]) => [t, Object.values(PRODUCTS).filter(p => p.aisle === k).sort((a, b) => a.name.localeCompare(b.name, "el"))]);
const prodSel = sel => `<select data-f="p" aria-label="Υλικό">${optP.map(([t, L]) => `<optgroup label="${t}">${L.map(p => `<option value="${p.id}"${p.id === sel ? " selected" : ""}>${p.name}</option>`).join("")}</optgroup>`).join("")}<option value=""${sel ? "" : " selected"}>Άλλο υλικό…</option></select>`;
const ingRow = i => { const p = PRODUCTS[i.p]; return `<div class="ei">${prodSel(p ? i.p : "")}<span class="qq"><input data-f="q" inputmode="decimal" aria-label="Ποσότητα" value="${esc(String(i.q ?? "").replace(".", ","))}"><span>${p ? p.unit : ""}</span></span><button type="button" class="ib" data-a="deli" aria-label="Βγάλε το υλικό"><svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17"/></svg></button>${p ? "" : `<span class="cu"><input data-f="n" aria-label="Όνομα υλικού" placeholder="Όνομα, π.χ. κολοκύθια" maxlength="80" value="${esc(i.n)}"><input data-f="u" aria-label="Μονάδα" placeholder="g" maxlength="12" value="${esc(i.u)}"><input data-f="c" inputmode="decimal" aria-label="Κόστος σε ευρώ" placeholder="Κόστος €" value="${esc(String(i.c ?? "").replace(".", ","))}"></span>`}</div>`; };
function edit(r, isNew, note) {
  draft = { id: isNew ? "r" + uid() : r.id, isNew, base: r, cook: view?.cook }; view = { t: "edit" };
  const n = (k, t, v, a = "") => `<label class="f">${t}<input name="${k}" inputmode="numeric" value="${esc(v)}" ${a}></label>`;
  sheet(top(isNew ? "Νέα συνταγή" : "Επεξεργασία") + `<form class="body" id="ef" novalidate>${note ? `<p class="note" style="margin-top:0">${note}</p>` : ""}
  <label class="f">Όνομα<input name="name" maxlength="90" value="${esc(r.name)}"></label>
  <div class="two"><label class="f">Είδος<select name="slot">${[["main", "Κυρίως"], ["light", "Ελαφρύ, γρήγορο"], ["Πρωινό", "Πρωινό"], ["Γλυκό", "Γλυκό"], ["Έξτρα", "Έξτρα, συνοδευτικό"]].map(([k, t]) => `<option value="${k}"${k === (r.slot === "snack" ? r.kind || "Έξτρα" : r.slot) ? " selected" : ""}>${t}</option>`).join("")}</select></label><label class="f">Δυσκολία<select name="diff">${[1, 2, 3].map(d => `<option value="${d}"${d === r.diff ? " selected" : ""}>${DIFF[d]}</option>`).join("")}</select></label>
  ${n("prep", "Προετοιμασία (λεπτά)", r.prep)}${n("cook", "Μαγείρεμα (λεπτά)", r.cook)}${n("serv", "Μερίδες", r.serv)}${n("keep", "Τρώγεται για (μέρες)", r.keep)}</div>
  <label class="f">Εικόνα<select name="art">${[["pasta", "Ζυμαρικά"], ["drum", "Κοτόπουλο"], ["soup", "Σούπα, όσπρια"], ["bowl", "Μπολ με ρύζι"], ["patty", "Κιμάς, μπιφτέκι"], ["egg", "Αυγά"], ["salad", "Σαλάτα"], ["toast", "Ψωμί, τοστ"], ["wrap", "Τορτίγια"], ["tray", "Ταψί με λαχανικά"], ["fish", "Ψάρι"], ["pot", "Κατσαρόλα"], ["pizza", "Πίτσα"], ["potato", "Πατάτα"], ["garlic", "Σκορδόψωμο"], ["jar", "Βαζάκι, βρώμη"], ["pancake", "Τηγανίτες"], ["muffin", "Μάφιν"], ["cake", "Κέικ, τούρτα"], ["cup", "Κρέμα, γιαούρτι"], ["bar", "Μπάρες"], ["pie", "Πίτα"]].map(([k, t]) => `<option value="${k}"${k === artKey(r) ? " selected" : ""}>${t}</option>`).join("")}</select></label>
  <h3>Υλικά για όλες τις μερίδες</h3><div id="ei">${r.ing.map(ingRow).join("")}</div><div class="acts"><button type="button" class="b" data-a="addi">Πρόσθεσε υλικό</button></div>
  <label class="f">Βήματα, ένα σε κάθε γραμμή<textarea name="steps" rows="10" maxlength="9000">${esc(r.steps.join("\n"))}</textarea></label>
  <label class="f">Σημείωση<textarea name="tip" rows="3" maxlength="2000">${esc(r.tip)}</textarea></label>
  <div class="save"><button class="b p">Αποθήκευση</button>${isNew ? "" : r.custom ? `<button type="button" class="b d" data-a="delr">Διαγραφή</button>` : r.edited ? `<button type="button" class="b" data-a="reset">Αρχική μορφή</button>` : ""}</div></form>`);
  sh.scrollTop = 0;
}
const readRow = el => { const g = k => el.querySelector(`[data-f=${k}]`)?.value.trim() ?? ""; return g("p") ? { p: g("p"), q: num(g("q")) } : { n: g("n"), q: num(g("q")), u: g("u"), c: g("c") === "" ? null : num(g("c")) }; };
function saveEdit(f) {
  const v = k => f.elements[k].value.trim(), ing = [...f.querySelectorAll(".ei")].map(readRow).filter(i => i.p ? i.q > 0 : i.n), steps = v("steps").split("\n").map(s => s.trim()).filter(Boolean);
  if (!v("name")) { f.elements.name.focus(); return toast("Γράψε ένα όνομα για τη συνταγή."); }
  if (!ing.length) return toast("Βάλε τουλάχιστον ένα υλικό με ποσότητα.");
  const b = draft.base, name = v("name"), kind = ["main", "light"].includes(v("slot")) ? "" : v("slot");
  const o = { name, short: name === b.name && b.short ? b.short : name, slot: kind ? "snack" : v("slot"), kind, art: v("art"), prep: Math.round(num(v("prep"))), cook: Math.round(num(v("cook"))), diff: num(v("diff"), 1), serv: clamp(Math.round(num(v("serv"), 2)), 1, 20), keep: clamp(Math.round(num(v("keep"), 1)), 1, 7), ing, steps, tip: v("tip") };
  const { id, cook } = draft; if (!put("recipes", id, o)) return;
  draft = null; render(); openRecipe(id, cook); toast("Αποθηκεύτηκε.");
}
async function ask() {
  idea = $("#idea").value.trim(); if (busy) return; busy = true; render();
  const cat = Object.values(PRODUCTS).map(p => `${p.id}=${p.name} (${p.unit})`).join("; ");
  try {
    const r = await sample.json(`Γράψε ΜΙΑ νέα συνταγή στα ελληνικά για ζευγάρι. Απλή, οικονομική, με αρκετή πρωτεΐνη, υδατάνθρακες και φυτικές ίνες. Θέλουν ποικιλία. Τους αρέσουν μεταξύ άλλων γιαούρτι, σκόρδο, μπριάμ, ζυμαρικά, αυγά.\nΤι ζητάνε: ${JSON.stringify(idea || "κάτι διαφορετικό από τα υπάρχοντα")}\nΥπάρχουν ήδη: ${recipes().map(x => x.name).join("; ")}\nΥλικά καταλόγου (id=όνομα (μονάδα)): ${cat}\nΠροτίμησε υλικά καταλόγου με το id τους. Για άλλο υλικό δώσε n (όνομα), q, u (μονάδα). Αλάτι και πιπέρι μόνο στα βήματα. Ποσότητες για όλες τις μερίδες. keep = πόσες μέρες τρώγεται με ασφάλεια από το ψυγείο, μαζί με τη μέρα που φτιάχτηκε (πουλερικά/κιμάς έως 3, ρύζι έως 2, σαλάτες με φύλλα 1).\nΑπάντησε μόνο με JSON: {"name":"","slot":"main|light|snack","kind":"Πρωινό|Γλυκό|Έξτρα (μόνο για snack)","art":"${Object.keys(PAL).join("|")}","prep":10,"cook":20,"diff":1,"serv":4,"keep":2,"ing":[{"p":"chicken","q":500},{"n":"κολοκύθια","q":300,"u":"g"}],"steps":["",""],"tip":""}`, { cache: false });
    if (!r || !Array.isArray(r.ing) || !Array.isArray(r.steps)) throw { code: "shape" };
    busy = false; render();
    if (sh.open) return toast("Η συνταγή ετοιμάστηκε, αλλά είχες άλλο φύλλο ανοιχτό. Ζήτα την ξανά.");
    edit({ name: String(r.name || ""), slot: ["light", "snack"].includes(r.slot) ? r.slot : "main", kind: ["Πρωινό", "Γλυκό"].includes(r.kind) ? r.kind : "Έξτρα", art: artKey(r), prep: num(r.prep, 10), cook: num(r.cook, 20), diff: clamp(Math.round(num(r.diff, 1)), 1, 3), serv: clamp(Math.round(num(r.serv, 4)), 1, 20), keep: clamp(Math.round(num(r.keep, 1)), 1, 4), ing: r.ing.filter(i => i && typeof i === "object").map(i => PRODUCTS[i.p] ? { p: i.p, q: num(i.q) } : { n: String(i.n || i.p || ""), q: num(i.q), u: String(i.u || ""), c: null }), steps: r.steps.map(String), tip: String(r.tip || "") }, true, "Ρίξε μια ματιά και διόρθωσε ό,τι θέλεις. Κρατιέται όταν πατήσεις Αποθήκευση.");
  } catch (e) { busy = false; if (e?.code === "not_granted") sample = null; render(); toast(e?.code === "rate_limited" ? "Πολλά αιτήματα μαζεμένα. Δοκίμασε σε λίγα λεπτά." : e?.code === "not_granted" ? "Δεν δόθηκε άδεια για τον Claude." : "Δεν βγήκε συνταγή. Δοκίμασε ξανά."); }
}
function settings() {
  const S = set(); view = { t: "settings" };
  const order = [1, 2, 3, 4, 5, 6, 0];
  sheet(top("Ρυθμίσεις") + `<div class="body"><h3 style="margin-top:0">Μέρα για ψώνια</h3><p>Από εδώ ξεκινάει η εβδομάδα σας.</p><div class="days seven">${order.map(d => `<button class="chip" data-a="sday" data-v="${d}" aria-pressed="${d === S.shopDay}">${WD[d]}</button>`).join("")}</div>
  <h3>Μέρες που μαγειρεύετε</h3><p>Το αυτόματο πλάνο βάζει κυρίως φαγητό μόνο σε αυτές.</p><div class="days seven">${order.map(d => `<button class="chip" data-a="cday" data-v="${d}" aria-pressed="${S.cookDays.includes(d)}">${WD[d]}</button>`).join("")}</div>
  <div class="portion"><p><b>Άτομα</b><br>Μία μερίδα ο καθένας σε κάθε γεύμα</p><div class="step"><button data-a="ppl" data-v="-1" aria-label="Λιγότερα άτομα">−</button><output>${S.people}</output><button data-a="ppl" data-v="1" aria-label="Περισσότερα άτομα">+</button></div></div>${mode !== "local" ? "" : sync?.on ? `<h3>Κοινό πλάνο ${esc(sync.tag)}</h3><p id="syncline" role="status">${syncText()}</p><p style="font-size:14px;color:var(--soft);margin-top:6px">Τα δύο κινητά πρέπει να γράφουν το ίδιο ${esc(sync.tag)} δίπλα στο «Κοινό πλάνο». Αν διαφέρει, πάτα «Αποσύνδεση» στο ένα και σύνδεσέ το με τον κωδικό του άλλου.</p><div class="acts"><button class="b p w" data-a="sendlink">Στείλε κωδικό στο άλλο κινητό</button><button class="b" data-a="syncnow">Συγχρόνισε τώρα</button><button class="b d" data-a="unlink">Αποσύνδεση</button></div><p style="font-size:14px;color:var(--soft)">Όποιος έχει τον κωδικό βλέπει και αλλάζει το πλάνο. Στείλ' τον μόνο μεταξύ σας.</p>` : `<h3>Κοινό πλάνο</h3><div class="acts" style="margin-top:8px">${sync ? `<button class="b p w" data-a="link">Σύνδεσε τα δύο κινητά</button>` : ""}<button class="b w" data-a="shareplan">Στείλε ή πάρε πλάνο μία φορά</button></div>`}</div>`, true);
}
const saveSet = o => { if (put("settings", "main", { ...set(), ...o })) { settings(); render(); } };
function priceSheet(id) {
  const p = PRODUCTS[id]; view = { t: "price", id };
  sheet(top(esc(p.name)) + `<form class="body" id="pf"><p>${esc(p.shelf)}</p><label class="f">Τιμή ${p.flag === "kg" ? "το κιλό" : "η συσκευασία"}, σε ευρώ<input name="v" inputmode="decimal" value="${price(p).toFixed(2).replace(".", ",")}"></label><div class="acts"><button class="b p">Αποθήκευση τιμής</button><a class="b" href="${esc(p.url)}" target="_blank" rel="noopener">Δες το στον Σκλαβενίτη</a></div></form>`, true);
}

// ---------- ειδοποίηση ----------
let tt, undo;
function toast(m, u) { const t = $("#toast"); undo = u; t.innerHTML = `<span>${esc(m)}</span>` + (u ? `<button data-a="undo">Αναίρεση</button>` : ""); t.hidden = false; try { if (t.matches(":popover-open")) t.hidePopover(); t.showPopover(); } catch {} clearTimeout(tt); tt = setTimeout(hideToast, u ? 7000 : 3500); }
function hideToast() { const t = $("#toast"); try { t.hidePopover(); } catch {} t.hidden = true; }

// ---------- γεγονότα ----------
let sure = 0;
const ACT = {
  tab: b => { tab = b.dataset.v; try { history.replaceState(null, "", "#" + tab); } catch {} render(); scrollTo(0, 0); },
  wk: b => { off += +b.dataset.v; render(); }, fil: b => { filt = b.dataset.v; render(); }, auto, ask, settings, close: () => sh.close(),
  open: b => openRecipe(b.dataset.id, b.dataset.c), pick: b => picker(b.dataset.d, b.dataset.s),
  serv: b => { const n = clamp(view.serv + +b.dataset.v, 1, 20), c = view.cook && st.cooks[view.cook]; if (c) { if (!put("cooks", view.cook, { ...c, serv: n })) return; render(); } else view.serv = n; refreshSheet(); },
  step: b => { const i = +b.dataset.i, d = view.done; d.has(i) ? d.delete(i) : d.add(i); b.setAttribute("aria-pressed", d.has(i)); },
  plan: pickDay, swap: () => { const c = st.cooks[view.cook]; picker(c.date, c.slot, view.cook); },
  setday: b => { const v = view, r = rec(v.id), c = v.cook && st.cooks[v.cook]; sh.close(); if (c) place(v.cook, { ...c, date: b.dataset.d }); else { place(uid(), { date: b.dataset.d, slot: r.slot, r: r.id, serv: v.serv }); off = Math.floor(diff(plus(start(), -off * 7), b.dataset.d) / 7); ACT.tab({ dataset: { v: "week" } }); } },
  choose: b => { const v = view, r = rec(b.dataset.id); sh.close(); place(v.cook || uid(), { date: v.date, slot: v.slot, r: r.id, serv: servFor(r, v.date, v.slot, v.cook) }); },
  unplan: () => { const id = view.cook, c = st.cooks[id]; sh.close(); if (put("cooks", id, null)) { render(); toast("Βγήκε από το πλάνο.", () => { put("cooks", id, c); render(); }); } },
  edit: () => edit(rec(view.id)), new: () => edit({ name: "", slot: "main", art: "bowl", prep: 10, cook: 20, diff: 1, serv: 4, keep: 2, ing: [{ p: "chicken", q: 500 }], steps: [], tip: "" }, true),
  addi: () => { $("#ei").insertAdjacentHTML("beforeend", ingRow({ p: "tomato", q: "" })); $("#ei").lastElementChild.querySelector("select").focus(); }, deli: b => b.closest(".ei").remove(),
  reset: () => { const { id, cook } = draft, o = st.recipes[id]; if (!put("recipes", id, null)) return; draft = null; render(); openRecipe(id, cook); toast("Γύρισε στην αρχική μορφή.", () => { put("recipes", id, o); render(); refreshSheet(); }); },
  delr: b => { if (Date.now() - sure > 4000) { sure = Date.now(); b.textContent = "Σίγουρα;"; setTimeout(() => b.isConnected && (b.textContent = "Διαγραφή"), 4000); return; } const id = draft.id, o = st.recipes[id]; if (!put("recipes", id, null)) return; sh.close(); render(); toast("Η συνταγή σβήστηκε.", () => { put("recipes", id, o); render(); }); },
  need: b => { put("ticks", b.dataset.k, { buy: true, done: false }); render(); }, delx: b => { const id = b.dataset.id, o = st.extras[id]; put("extras", id, null); render(); toast("Σβήστηκε.", () => { put("extras", id, o); render(); }); },
  price: b => priceSheet(b.dataset.id),
  copy: async () => { const L = shopping().filter(x => x.buy && !x.done).map(x => `${x.count} ${x.title} (${x.shelf})`).concat(Object.values(st.extras).filter(x => !x.done).map(x => x.n)); try { await navigator.clipboard.writeText(L.join("\n")); toast("Η λίστα αντιγράφηκε."); } catch { toast("Ο browser δεν επέτρεψε την αντιγραφή."); } },
  sday: b => { off = 0; saveSet({ shopDay: +b.dataset.v }); }, cday: b => { const d = +b.dataset.v, c = set().cookDays, n = c.includes(d) ? c.filter(x => x !== d) : [...c, d]; n.length ? saveSet({ cookDays: n }) : toast("Άφησε τουλάχιστον μία μέρα."); }, ppl: b => saveSet({ people: clamp(set().people + +b.dataset.v, 1, 8) }),
  noinst: () => { hideInst = true; render(); }, shareplan: shareSheet,
  send: () => sendText("Το πλάνο μας στο Τάπερ. Αντίγραψε όλο το μήνυμα και βάλ' το στο «Στείλε το πλάνο».\n" + pack()),
  link: linkSheet, syncnow: () => { sync.now(); toast("Ελέγχω για αλλαγές."); }, sendlink: () => sendText("Κοινό πλάνο στο Τάπερ. Αντίγραψε όλο το μήνυμα, άνοιξε το app, πήγαινε Ρυθμίσεις, «Σύνδεσε τα δύο κινητά», και επικόλλησέ το.\n" + sync.code()),
  unlink: b => { if (Date.now() - sure > 4000) { sure = Date.now(); b.textContent = "Σίγουρα;"; setTimeout(() => b.isConnected && (b.textContent = "Αποσύνδεση"), 4000); return; } sure = 0; sync.stop(); settings(); render(); toast("Αποσυνδέθηκε. Το πλάνο μένει και εδώ."); },
  undo: () => { const u = undo; hideToast(); u?.(); }
};
document.addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b) ACT[b.dataset.a]?.(b); });
document.addEventListener("input", e => { if (e.target.id === "q") { q = e.target.value; drawRows(); } if (e.target.id === "idea") idea = e.target.value; });
document.addEventListener("change", e => {
  const t = e.target;
  if (t.id === "sort") { sort = t.value; drawRows(); }
  if (t.dataset.k) { put("ticks", t.dataset.k, { ...st.ticks[t.dataset.k], done: t.checked }); render(); }
  if (t.dataset.x) { put("extras", t.dataset.x, { ...st.extras[t.dataset.x], done: t.checked }); render(); }
  if (t.dataset.f === "p") { const row = t.closest(".ei"), o = readRow(row); row.outerHTML = ingRow(o.p ? { p: o.p, q: PRODUCTS[o.p].unit === row.querySelector(".qq span").textContent ? o.q || "" : "" } : { q: o.q || "", n: "", u: "g" }); }
});
document.addEventListener("submit", e => {
  e.preventDefault(); const f = e.target;
  if (f.id === "ef") saveEdit(f);
  if (f.id === "addx") { const n = f.elements.n.value.trim(); if (n && put("extras", uid(), { n, done: false })) { render(); $("#addx input").focus(); } }
  if (f.id === "inf") { const s = unpack(f.elements.t.value); if (!s) return toast("Δεν βρήκα πλάνο εκεί. Αντίγραψε ολόκληρο το μήνυμα."); const old = structuredClone(st); load(s); persist(); off = 0; sh.close(); render(); toast("Το πλάνο μπήκε στο κινητό σου.", () => { load(old); persist(); render(); }); }
  if (f.id === "lf") doLink(f);
  if (f.id === "pf") { const v = num(f.elements.v.value, NaN); if (!(v > 0)) return toast("Γράψε μια τιμή, π.χ. 2,50."); if (put("prices", view.id, { price: v, at: today() })) { sh.close(); render(); toast("Η τιμή άλλαξε παντού."); } }
});
addEventListener("hashchange", () => { const h = location.hash.slice(1); if (["week", "recipes", "shop"].includes(h) && h !== tab) { tab = h; render(); } });
document.addEventListener("visibilitychange", () => { if (!document.hidden && !sh.open && !$("#addx input")?.value) render(); });
render(); connect();
if (!window.claude && "serviceWorker" in navigator && isSecureContext) {
  const had = !!navigator.serviceWorker.controller; let done = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !done && !sh.open && !document.activeElement?.matches("input, textarea")) { done = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
if (installed) navigator.storage?.persist?.().catch(() => {});
}
