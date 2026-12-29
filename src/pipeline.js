/* Turns CRM rows into companies: matches the spellings of one company, reads the
   dates in the activity notes, and works out what each company owns and where it stands.
   Pure functions with no page code. The page and the tests run the same file. */
(function (global) {
  "use strict";

  // ---------------------------------------------------------------- CSV parse
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const rows = [];
    let row = [], field = "", i = 0, inq = false;
    const n = text.length;
    while (i < n) {
      const c = text[i];
      if (inq) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          inq = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"') { inq = true; i++; continue; }
      if (c === ",") { row.push(field); field = ""; i++; continue; }
      if (c === "\r") { i++; continue; }
      if (c === "\n") { row.push(field); field = ""; rows.push(row); row = []; i++; continue; }
      field += c; i++;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  // ---------------------------------------------------------------- helpers
  function S(v) {
    if (v == null) return "";
    v = String(v).trim();
    return /^(none|nan|null)$/i.test(v) ? "" : v;
  }
  function money(v) {
    if (v == null || v === "") return 0;
    const x = parseFloat(String(v).replace(/[,$£\s]/g, ""));
    return isNaN(x) ? 0 : x;
  }
  function pad(x) { return (x < 10 ? "0" : "") + x; }
  function mk(y, m, d) {                       // -> ISO or null (validates)
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + "-" + pad(m) + "-" + pad(d);
  }
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  // date CELL (Created Time, Last Followup Date, dated fields) -> ISO or null
  function DTcell(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    let m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return mk(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return mk(+m[3], +m[2], +m[1]); // DD/MM/YYYY first
    if ((m = s.match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{2,4})/))) return mk(+m[3], MON[m[1].toLowerCase()] || 0, +m[2]);
    if ((m = s.match(/^(\d{1,2})-([A-Za-z]{3})[a-z]*-(\d{2,4})/))) return mk(+m[3], MON[m[2].toLowerCase()] || 0, +m[1]);
    return null;
  }

  // ---------------------------------------------------------------- keying
  const UK_SLD = new Set(["co", "org", "ac", "sch", "gov", "nhs", "net", "plc", "ltd", "me", "mod", "police"]);
  const SHARED = new Set(["nhs.net", "gmail.com", "googlemail.com", "hotmail.com", "hotmail.co.uk",
    "outlook.com", "live.com", "live.co.uk", "yahoo.com", "yahoo.co.uk", "aol.com", "icloud.com",
    "me.com", "msn.com", "protonmail.com", "btinternet.com", "sky.com", "virginmedia.com",
    "talktalk.net", "ntlworld.com", "mail.com", "gmx.com", "yandex.com", "qq.com",
    // generic/shared business domains that merge unrelated orgs, key these by company name instead
    "onmicrosoft.com", "uk.com", "fs.co.uk"]);
  // Reseller email domains: their reps get logged as the contact, so these must
  // NOT key an account (the rows belong to the end customer), but we keep the
  // reseller link by deriving it from the domain.
  let RESELLER_DOMAINS = {}, RESELLERS = [];      // filled in by configure()
  function emailDomainRaw(email) {
    const m = /@([A-Za-z0-9.\-]+)/.exec(email || "");
    if (!m) return "";
    const parts = m[1].toLowerCase().replace(/^[.\s]+|[.\s]+$/g, "").split(".").filter(Boolean);
    if (parts.length < 2) return "";
    if (parts[parts.length - 1] === "uk" && parts.length >= 3 && UK_SLD.has(parts[parts.length - 2]))
      return parts.slice(-3).join(".");
    return parts.slice(-2).join(".");
  }
  function registrable(email) {
    const dom = emailDomainRaw(email);
    if (!dom) return null;
    return (SHARED.has(dom) || (dom in RESELLER_DOMAINS)) ? null : dom;
  }
  // Curated allowlist: only recognised resellers survive. Salesperson names and
  // junk values typed into the reseller field resolve to "".
  function canonReseller(s) {
    const t = String(s || "").trim().toLowerCase();
    if (!t) return "";
    for (const r of RESELLERS) if (t.includes(r.name.toLowerCase())) return r.name;
    return "";
  }
  const STOP = /\b(ltd|limited|plc|llp|llc|inc|incorporated|corp|corporation|company|holdings|holding|group|international|intl|uk|gb|services|solutions|the)\b/gi;
  function normName(nm) {
    if (!nm) return null;
    const base = nm.toLowerCase().replace(/[^a-z0-9 &]/g, " ").replace(/\s+/g, " ").trim();
    const stripped = base.replace(STOP, " ").replace(/\s+/g, " ").trim();
    return stripped.length >= 3 ? stripped : (base || null);
  }

  // ---------------------------------------------------------------- log parse
  const DATE_RX = [
    [/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, "slash"],
    [/\b(\d{1,2})[ \-]([A-Za-z]{3})[a-z]*[ \-,]{1,2}(\d{2,4})\b/g, "mon"],
    [/\b([A-Za-z]{3})[a-z]*[ \-](\d{1,2})[ \-,]{1,2}(\d{2,4})\b/g, "monfirst"],
    [/\b(\d{4})-(\d{2})-(\d{2})\b/g, "iso"],
  ];
  const ACTIONS = [
    ["demo", /\bdemo\b|\bpoc\b|\bpresentation\b|\bwalkthrough\b/i],
    ["call", /\bcall\b|\bdial\b|\bspoke\b|\bphone\b|\bvoicemail\b|\bvm\b|\btollfree\b/i],
    ["meeting", /\bmeet\b|\bteams\b|\bzoom\b|\bwebex\b|\bonsite\b|\bvisit\b/i],
    ["quote", /\bquote\b|\bpricing\b|\bproposal\b|\bpurchase order\b|\brenewal\b/i],
    ["email", /\bmail\b|\bemail\b|\bfup\b|\bfollow\s*up\b|\bnurtur\b|\bsent\b/i],
  ];
  function parseLog(t, today, stats) {
    if (!t) return [];
    t = String(t);
    const hits = [];
    for (const [rx, tag] of DATE_RX) {
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(t)) !== null) {
        hits.push([m.index, m.index + m[0].length, [m[1], m[2], m[3]], tag]);
        if (m[0].length === 0) rx.lastIndex++;
      }
    }
    hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const keep = []; let end = -1;
    for (const h of hits) if (h[0] >= end) { keep.push(h); end = h[1]; }
    const out = [];
    for (let j = 0; j < keep.length; j++) {
      const [s0, e0, g, tag] = keep[j];
      let iso = null;
      if (tag === "slash") {
        const a = +g[0], b = +g[1], c = +g[2];
        if (a > 12) stats.ddmm++;
        if (b > 12) stats.mmdd++;
        iso = mk(c, b, a);                       // DD/MM/YYYY
      } else if (tag === "mon") {
        iso = mk(+g[2], MON[g[1].toLowerCase()] || 0, +g[0]);
      } else if (tag === "monfirst") {
        iso = mk(+g[2], MON[g[0].toLowerCase()] || 0, +g[1]);
      } else {
        iso = mk(+g[0], +g[1], +g[2]);
      }
      if (!iso) continue;
      if (iso > today) { stats.future++; continue; }
      if (iso < "2005-01-01") continue;
      const seg = j + 1 < keep.length ? t.slice(e0, keep[j + 1][0]) : t.slice(e0);
      let kind = "other";
      for (const [k, rx] of ACTIONS) if (rx.test(seg)) { kind = k; break; }
      const snip = seg.replace(/[=#\-]{3,}/g, " ").replace(/\s+/g, " ").replace(/^[ \-:.]+|[ \-:.]+$/g, "").slice(0, 95);
      out.push([iso, kind, snip]);
    }
    out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return out;
  }

  // ---------------------------------------------------------------- products and verticals
  // All of this comes from config.json, through configure().
  //   PRODUCTS  code -> { name, family }          FAMILIES  id -> { name, group }
  //   GROUPS    id -> name                        VERTICALS name -> words that suggest it
  let PRODUCTS = {}, FAMILIES = {}, GROUPS = {}, VERTICALS = {};
  const familyOf = code => (PRODUCTS[code] || {}).family || "";
  const groupOf = family => (FAMILIES[family] || {}).group || "";

  // The vertical column wins. If it's empty, look for a telling word in the industry.
  function vertical(g, i) {
    g = S(g);
    if (g) return g in VERTICALS ? g : "Others";
    i = S(i).toLowerCase();
    if (i) for (const v in VERTICALS) if (VERTICALS[v].some(w => i.includes(w.toLowerCase()))) return v;
    return "Others";
  }

  // ---------------------------------------------------------------- model sets
  const WON = new Set(["Purchased"]);
  const DEAD = new Set(["UnQualified", "Lost"]);
  const LAPSED = /^inactive (.+) customer$/i;       // "Inactive Security Customer" -> Security
  function ownedTokens(active, purchased) {
    const out = [];
    for (const src of [active, purchased])
      for (const t of String(src || "").split(/[;,|]/)) {
        const tok = t.trim();
        if (tok) out.push(tok);
      }
    return out;
  }

  const ENGS = ["Demo completed, unpurchased", "Active", "Single touch", "Untouched"];

  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }

  // ---------------------------------------------------------------- build
  function build(rows, todayISO) {
    const today = todayISO;
    let hidx = 0;
    for (let i = 0; i < Math.min(15, rows.length); i++) {
      if (rows[i] && rows[i].some(c => c != null && String(c).trim() === "Record Id")) { hidx = i; break; }
    }
    const HDR = (rows[hidx] || []).map(c => (c == null ? "" : String(c).trim()));
    const idx = {};
    HDR.forEach((h, n) => { if (h && !(h in idx)) idx[h] = n; });
    const has = c => c in idx;
    const HAS_EMAIL = has("Email");
    const stats = { ddmm: 0, mmdd: 0, future: 0 };

    const RAW = [];
    for (let r = hidx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || !row.some(v => v != null && String(v).trim() !== "")) continue;
      RAW.push(row);
    }
    const get = (row, c) => { const n = idx[c]; return n == null ? "" : row[n]; };

    const tasks = [];
    let no_key = 0;
    for (const row of RAW) {
      const ev = parseLog(S(get(row, "Description1")), today, stats);
      const dom = HAS_EMAIL ? registrable(S(get(row, "Email"))) : null;
      const nm = S(get(row, "Company Name"));
      let key = dom || normName(nm);
      let keyBy = dom ? "domain" : (nm ? "name" : "none");
      if (!key) { no_key++; key = "(no company name) #" + no_key; }
      const lfu = DTcell(get(row, "Last Followup Date"));
      const owned = ownedTokens(get(row, "Active Products"), get(row, "Purchased Components"));
      const emailRaw = S(get(row, "Email"));
      const edom = emailDomainRaw(emailRaw);
      const rsl = (edom in RESELLER_DOMAINS) ? RESELLER_DOMAINS[edom] : canonReseller(S(get(row, "Sales/Reseller Name")));
      // which groups they already pay for: "Existing Security Revenue" and so on
      const paid = Object.keys(GROUPS).filter(g => money(get(row, "Existing " + GROUPS[g] + " Revenue")) > 0);
      const ls = S(get(row, "Lead Status"));
      const lostDate = DTcell(get(row, "Lost Date")), wonDate = DTcell(get(row, "Purchased Date"));
      const won = WON.has(ls) || !!wonDate;
      const dead = !won && (DEAD.has(ls) || !!lostDate);
      const prod = S(get(row, "Product"));
      tasks.push({
        key, keyBy, name: nm || dom || emailRaw || edom || S(get(row, "City")) || "Unknown",
        vert: vertical(get(row, "Group Industry Name"), get(row, "Industry Type")),
        city: S(get(row, "City")), prod, pg: familyOf(prod.toLowerCase()),
        status: ls, demo: S(get(row, "Demo Status")),
        src: S(get(row, "Lead Source")), user: S(get(row, "Type_of_user")),
        profile: S(get(row, "Lead Profile")), owner: S(get(row, "Task Owner")),
        created: DTcell(get(row, "Created Time")),
        lastLog: ev.length ? ev[ev.length - 1][0] : null,
        lfu,
        demoDate: DTcell(get(row, "Demo Date")), quoteDate: DTcell(get(row, "Quote Sent Date")),
        wonDate, lostDate,
        qv: Math.round(money(get(row, "Quote Value(USD)"))),
        rev: Math.round(money(get(row, "Total Revenue"))),
        fwd: S(get(row, "Fwd to Sales/Reseller")).toLowerCase() === "true" ? 1 : 0,
        reseller: rsl,
        email: emailRaw,
        owned, paid, won, dead,
        ev,
      });
    }

    // collapse to accounts
    const byk = new Map();
    for (const t of tasks) { if (!byk.has(t.key)) byk.set(t.key, []); byk.get(t.key).push(t); }
    const mode = vals => {
      const c = new Map();
      for (const v of vals) if (v) c.set(v, (c.get(v) || 0) + 1);
      let best = "", bn = 0;
      for (const [k, n] of c) if (n > bn) { best = k; bn = n; }
      return best;
    };

    let accounts = [];
    for (const [k, ts] of byk) {
      const evset = new Map();
      for (const t of ts) for (const e of t.ev) evset.set(e[0] + "|" + e[1] + "|" + e[2], e);
      const ev = [...evset.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)));
      const dates = ev.map(e => e[0]);
      const created = ts.map(t => t.created).filter(Boolean).sort();
      const lfus = ts.map(t => t.lfu).filter(Boolean).sort();
      // dominant vertical = the one with the most tasks (tie -> alphabetical).
      // A conflict is flagged only when a runner-up vertical has >=2 tasks; a lone
      // stray tag (e.g. one Finance contact at an Education account) is CRM noise.
      const gv = ts.map(t => t.vert).filter(v => v in VERTICALS);
      const vc = new Map();
      for (const v of gv) vc.set(v, (vc.get(v) || 0) + 1);
      const vsort = [...vc.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      const domVert = vsort.length ? vsort[0][0] : "Others";
      const domConflict = vsort.length > 1 && vsort[1][1] >= 2;
      const verts = vsort.map(e => e[0]);

      const prods = new Map();
      for (const t of ts) {
        const p = t.prod || "(no product)";
        let cur = prods.get(p);
        if (!cur) { cur = { p, g: t.pg, n: 0, status: [], demo: "", qv: 0, rev: 0, last: null }; prods.set(p, cur); }
        cur.n++;
        if (t.status) cur.status.push(t.status);
        if (t.demo === "Completed" || (t.demo === "Scheduled" && cur.demo !== "Completed")) cur.demo = t.demo;
        cur.qv += t.qv; cur.rev += t.rev;
        for (const c of [t.lastLog, t.lfu]) if (c && (cur.last === null || c > cur.last)) cur.last = c;
      }
      const plist = [...prods.values()].sort((a, b) => b.n - a.n)
        .map(v => [v.p, v.g, v.n, mode(v.status), v.demo, v.qv, v.rev, v.last]);

      const first = dates.length ? dates[0] : (created.length ? created[0] : null);
      const lc = [dates.length ? dates[dates.length - 1] : null, lfus.length ? lfus[lfus.length - 1] : null].filter(Boolean);
      const last = lc.length ? lc.reduce((a, b) => a > b ? a : b) : null;
      const months = new Map();
      for (const d of dates) { const m = d.slice(0, 7); months.set(m, (months.get(m) || 0) + 1); }

      const demoDone = ts.filter(t => t.demo === "Completed").length;
      const ownedSet = new Set();
      for (const t of ts) for (const o of t.owned) ownedSet.add(o.toLowerCase());
      const paid = new Set(ts.flatMap(t => t.paid));
      const families = new Set([...ownedSet].map(familyOf).filter(Boolean));
      const groups = new Set([...[...families].map(groupOf), ...paid].filter(Boolean));
      const hasHot = ts.some(t => t.status === "Hot" || t.status === "Warm");
      const demoScheduled = ts.some(t => t.demo === "Scheduled");
      // one contact object per distinct email: e email, n name, s sources,
      // un unsubscribed, c consent value, sup suppression reason
      const cmap = new Map();
      for (const t of ts) {
        if (!t.email) continue;
        const k = t.email.toLowerCase();
        if (!cmap.has(k)) cmap.set(k, { e: t.email, n: "", s: [], un: false, c: "", sup: "" });
      }
      const contacts = [...cmap.values()];
      const wonAny = ts.some(t => t.won), deadAny = ts.some(t => t.dead);
      const profiles = new Set(ts.map(t => t.profile).filter(Boolean));
      const touches = ev.length;

      // relationship = which groups they pay for. "lapsed" is a separate flag: the CRM
      // says they used to be a customer. With no revenue on record, the group comes
      // from that note, so a past customer doesn't look new.
      const past = [...profiles].map(p => (LAPSED.exec(p) || [])[1]).filter(Boolean).map(x => x.toLowerCase());
      const lapsed = past.length > 0;
      const sides = Object.keys(GROUPS).filter(g => paid.has(g) || past.includes(GROUPS[g].toLowerCase()));
      const rel = sides.length ? sides.map(g => GROUPS[g]).join(" and ") + " customer" : "New";

      // engagement, first match wins (recency is handled by the last-touch filter)
      let eng;
      if (demoDone > 0 && !wonAny && !deadAny) eng = "Demo completed, unpurchased";
      else if (touches >= 2) eng = "Active";
      else if (touches === 1) eng = "Single touch";
      else eng = "Untouched";

      const status = wonAny ? "Won" : (deadAny && ts.every(t => t.dead || t.won) ? "Dead" : "Live");

      accounts.push({
        k, name: mode(ts.map(t => t.name)) || k, keyBy: mode(ts.map(t => t.keyBy)),
        vert: domVert, vertConflict: domConflict ? 1 : 0, verts,
        city: mode(ts.map(t => t.city)), tasks: ts.length, prods: plist, touches,
        first, firstCreated: created.length ? created[0] : null, last,
        months: [...months.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1),
        demoDone,
        demoDates: ts.map(t => t.demoDate).filter(Boolean).sort(),
        wonDates: ts.map(t => t.wonDate).filter(Boolean).sort(),
        lostDates: ts.map(t => t.lostDate).filter(Boolean).sort(),
        quoteDates: ts.map(t => t.quoteDate).filter(Boolean).sort(),
        qv: ts.reduce((s, t) => s + t.qv, 0), rev: ts.reduce((s, t) => s + t.rev, 0),
        user: mode(ts.map(t => t.user)), profile: mode(ts.map(t => t.profile)),
        src: mode(ts.map(t => t.src)), owners: [...new Set(ts.map(t => t.owner).filter(Boolean))].sort(),
        fwd: ts.reduce((s, t) => s + t.fwd, 0), reseller: mode(ts.map(t => t.reseller)),
        rel, lapsed, eng, status, interests: [...new Set(plist.map(p => p[1]).filter(Boolean))], owned: [...ownedSet].sort(), hasRev: paid.size > 0,
        families: [...families], groups: [...groups],
        hasHot, demoScheduled, contacts,
        ev: ev.slice(-80).map(e => e.slice()), evCap: Math.max(0, ev.length - 80),
      });
    }

    // resellers are not end customers, drop reseller-own accounts (their own
    // company, or a rep row with no end-customer company). End-customer deals under
    // a reseller are kept and carry the reseller tag.
    accounts = accounts.filter(a => {
      const own = RESELLERS.find(r => r.name === canonReseller(a.name));
      if (own && own.domain) return false;                           // the reseller's own company
      return !(emailDomainRaw(a.name) in RESELLER_DOMAINS);          // a rep's row with no company name
    });

    accounts.sort((a, b) => {
      const al = a.last || "", bl = b.last || "";
      if (al !== bl) return al < bl ? 1 : -1;
      return b.touches - a.touches;
    });

    const verts = Object.keys(VERTICALS).concat("Others");
    const vcount = { All: accounts.length };
    for (const v of verts) vcount[v] = 0;
    for (const a of accounts) vcount[a.vert] = (vcount[a.vert] || 0) + 1;

    const meta = {
      built: today, tasks: tasks.length, accounts: accounts.length,
      hasEmail: HAS_EMAIL, noKey: no_key,
      keyedByDomain: accounts.filter(a => a.keyBy === "domain").length,
      keyedByName: accounts.filter(a => a.keyBy === "name").length,
      noLogDates: tasks.filter(t => !t.ev.length).length,
      ddmm: stats.ddmm, mmdd: stats.mmdd, future: stats.future,
      vcount, verts,
      rels: [...new Set(accounts.map(a => a.rel))].filter(r => r !== "New").sort((a, b) => a.length - b.length).concat("New"), engs: ENGS,
      resellers: [...new Set(accounts.map(a => a.reseller).filter(Boolean))].sort(),
    };
    return { meta, accounts };
  }

  // Settings from the data folder's config.json. Nothing about a company is written in the code.
  function configure(cfg) {
    cfg = cfg || {};
    PRODUCTS = {};
    for (const code in cfg.products || {}) PRODUCTS[code.toLowerCase()] = cfg.products[code];
    FAMILIES = cfg.families || {}; GROUPS = cfg.groups || {}; VERTICALS = cfg.verticals || {};
    RESELLERS = cfg.resellers || [];
    RESELLER_DOMAINS = {};
    for (const r of RESELLERS) if (r.domain) RESELLER_DOMAINS[r.domain.toLowerCase()] = r.name;
    for (const d of cfg.shared_mailboxes || []) SHARED.add(d.toLowerCase());
  }

  const API = { parseCSV, build, SHARED, configure, familyOf, groupOf };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  global.Pipeline = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
