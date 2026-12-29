/* The campaign rules: who fits, who is left out and why, and which pitch suits them.
   Pure functions with no page code, so the tests can run them directly. */
(function (global) {
  "use strict";
  const P = typeof module !== "undefined" && module.exports ? require("./pipeline.js") : global.Pipeline;
  const MONTH = 2629800000;                       // average month in milliseconds

  // `token` is a product code ("backup"), a whole family ("family:logs") or a whole
  // group ("group:security").
  const split = t => { const i = t.indexOf(":"); return i < 0 ? ["product", t] : [t.slice(0, i), t.slice(i + 1)]; };
  function owns(a, token) {
    const [kind, id] = split(token);
    return (kind === "family" ? a.families : kind === "group" ? a.groups : a.owned).includes(id);
  }
  // Everything a token belongs to: backup -> family:identity -> group:security
  function within(token) {
    const [kind, id] = split(token);
    const family = kind === "product" ? P.familyOf(id) : kind === "family" ? id : "";
    const group = kind === "group" ? "" : P.groupOf(family);
    return [family && kind === "product" ? "family:" + family : "", group ? "group:" + group : ""].filter(Boolean);
  }

  // Does the company fit the campaign, before anyone is ruled out?
  function fits(a, c) {
    if (c.vert && a.vert !== c.vert) return false;
    for (const t of c.owns) if (!owns(a, t)) return false;
    for (const t of c.lacks) if (owns(a, t)) return false;
    if (c.rel && (c.rel === "Lapsed" ? !a.lapsed : a.rel !== c.rel)) return false;
    if (c.eng && a.eng !== c.eng) return false;
    if (c.interest && !(a.interests || []).includes(c.interest)) return false;
    if (c.reseller && a.reseller !== c.reseller) return false;
    if (c.count) { const n = a.owned.length; if (c.count === "3" ? n < 3 : n !== +c.count) return false; }
    return true;
  }

  // Why a company is left out, or null if it can be contacted. First match wins.
  const COMPANY_REASONS = [
    ["won", "Already bought"],
    ["closed", "Closed as lost or not a fit"],
    ["hot", "A colleague is working a hot or warm lead"],
    ["demo", "Demo booked"],
    ["recent", "Contacted too recently"],
    ["quiet", "Quiet for too long"],
  ];
  function whyNotCompany(a, limits, today) {
    if (a.status === "Won") return "won";
    if (a.status === "Dead") return "closed";
    if (a.hasHot) return "hot";
    if (a.demoScheduled) return "demo";
    if (a.last) {
      const months = (new Date(today) - new Date(a.last)) / MONTH;
      if (months < limits.recent) return "recent";
      if (months > limits.quiet) return "quiet";
    }
    return null;
  }

  // The whole answer for one campaign: who to contact, and everyone who was left out.
  function plan(accounts, campaign, limits, today, suppressed) {
    const matched = accounts.filter(a => fits(a, campaign));
    const companies = [], people = [], outCompanies = [], outPeople = [], nobody = [];
    const seen = new Set();
    for (const a of matched) {
      const why = whyNotCompany(a, limits, today);
      if (why) { outCompanies.push({ a, why }); continue; }
      companies.push(a);
      let kept = 0;
      for (const c of a.contacts) {
        const email = c.e.toLowerCase();
        if (c.sup || suppressed.has(email)) { outPeople.push({ a, c, why: c.sup || "suppressed" }); continue; }
        if (seen.has(email)) { outPeople.push({ a, c, why: "already on this list" }); continue; }
        seen.add(email); people.push({ a, c }); kept++;
      }
      if (!kept) nobody.push(a);
    }
    return { matched, companies, people, outCompanies, outPeople, nobody };
  }

  // Rows for left_out.csv. A company that is left out takes all its people with it.
  function leftOutRows(p) {
    const label = Object.fromEntries(COMPANY_REASONS), rows = [];
    for (const { a, why } of p.outCompanies) {
      const people = a.contacts.length ? a.contacts : [{ e: "", n: "" }];
      for (const c of people) rows.push([a.name, a.k, "company", label[why], c.e, c.n || "", a.last || ""]);
    }
    for (const { a, c, why } of p.outPeople) rows.push([a.name, a.k, "person", why, c.e, c.n || "", a.last || ""]);
    return rows;
  }

  // ---- pitches
  // Owning one product guarantees owning its family. Lacking works the other way round:
  // no log product at all guarantees no Log Suite, but not having Log Suite doesn't
  // guarantee that they have no other log product.
  const ownsForSure = (chosen, need) => chosen.some(t => t === need || within(t).includes(need));
  const lacksForSure = (chosen, need) => chosen.includes(need) || within(need).some(t => chosen.includes(t));
  const RANK = { Critical: 0, High: 1, "Medium-High": 2, Medium: 3 };
  // A pitch applies only when the campaign guarantees everything the pitch asks for.
  // The most specific match comes first, then the highest priority.
  function matchPitches(pitches, c, label) {
    const name = label || (t => t), out = [];
    pitches.forEach((p, i) => {
      const w = p.when, on = [];
      for (const [key, value] of [["vert", w.vert], ["rel", w.rel], ["eng", w.eng]]) {
        if (!value) continue;
        if (c[key] !== value) return;
        on.push(value);
      }
      for (const t of w.owns || []) { if (!ownsForSure(c.owns, t)) return; on.push("owns " + name(t)); }
      for (const t of w.lacks || []) { if (!lacksForSure(c.lacks, t)) return; on.push("no " + name(t)); }
      if (on.length) out.push({ i, on: on.join(", "), score: on.length });
    });
    return out.sort((a, b) => b.score - a.score || (RANK[pitches[a.i].priority] ?? 9) - (RANK[pitches[b.i].priority] ?? 9));
  }
  // The pitch that would open up if the campaign also said "does not own `t`".
  function pitchForGap(pitches, c, t) {
    for (const h of matchPitches(pitches, Object.assign({}, c, { lacks: c.lacks.concat([t]) }))) {
      const L = pitches[h.i].when.lacks || [];
      if (L.includes(t)) return pitches[h.i];
    }
    return null;
  }
  // What the companies in this selection don't own yet, best opening first.
  function gaps(accounts, c, products, pitches) {
    if (!c.owns.length || c.lacks.length >= 3) return { base: 0, rows: [] };
    const base = accounts.filter(a => a.owned.length && fits(a, c));
    const missing = new Map();
    for (const a of base) for (const [t] of products) if (!a.owned.includes(t)) missing.set(t, (missing.get(t) || 0) + 1);
    const rows = [...missing.entries()]
      .filter(([t]) => !c.owns.includes(t) && !lacksForSure(c.lacks, t))
      .map(([t, n]) => ({ t, n, p: pitchForGap(pitches, c, t) }))
      .sort((x, y) => (x.p ? 0 : 1) - (y.p ? 0 : 1) || (RANK[x.p && x.p.priority] ?? 9) - (RANK[y.p && y.p.priority] ?? 9) || y.n - x.n)
      .slice(0, 6);
    return { base: base.length, rows };
  }
  // Every product somebody owns, most common first.
  function productCounts(accounts) {
    const n = new Map();
    for (const a of accounts) for (const t of a.owned) n.set(t, (n.get(t) || 0) + 1);
    return [...n.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
  }

  const API = { COMPANY_REASONS, owns, fits, whyNotCompany, plan, leftOutRows, matchPitches, gaps, productCounts };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  global.Designer = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
