// Run with:  node --test
const test = require("node:test"), assert = require("node:assert/strict");
const P = require("../src/pipeline.js"), D = require("../src/rules.js");
const pitches = require("../pitches.json");
const TODAY = "2026-12-29", LIMITS = { recent: 2, quiet: 18 };
const CONFIG = require("../sample_data/config.json");
P.configure({ ...CONFIG, resellers: [{ name: "Hartwick IT", domain: "hartwick-it.example" }], shared_mailboxes: ["nhsmail.example"] });

const HEAD = ["Record Id", "Company Name", "Group Industry Name", "Active Products", "Lead Status", "Demo Status",
  "Last Followup Date", "Email", "Sales/Reseller Name", "Purchased Date"];
let id = 0;
const task = o => HEAD.map(h => ({ "Record Id": "t" + ++id, "Lead Status": "Cold", "Active Products": "User-Management",
  "Last Followup Date": "01/06/2026", ...o })[h] || "");
const build = (...tasks) => P.build([HEAD, ...tasks.map(task)], TODAY).accounts;
const at = (name, o) => ({ "Company Name": name, Email: "it@" + name.toLowerCase() + ".example", ...o });
const campaign = o => ({ owns: [], lacks: [], vert: "", rel: "", eng: "", focus: "", reseller: "", adn: "", ...o });
const plan = (accounts, c, never) => D.plan(accounts, campaign(c), LIMITS, TODAY, new Set(never || []));
const why = o => D.whyNotCompany(build(at("Acme", o))[0], LIMITS, TODAY);

test("a company with old but not stale contact can be emailed", () => assert.equal(why({}), null));
test("a company nobody has contacted can be emailed", () => assert.equal(why({ "Last Followup Date": "" }), null));
test("hot and warm leads are left out", () => { assert.equal(why({ "Lead Status": "Hot" }), "hot"); assert.equal(why({ "Lead Status": "Warm" }), "hot"); });
test("a booked demo is left out", () => assert.equal(why({ "Demo Status": "Scheduled" }), "demo"));
test("recent contact is left out", () => assert.equal(why({ "Last Followup Date": "10/12/2026" }), "recent"));
test("long silence is left out", () => assert.equal(why({ "Last Followup Date": "01/01/2025" }), "quiet"));
test("won and lost deals are left out, and counted", () => {
  assert.equal(why({ "Lead Status": "Purchased" }), "won");
  assert.equal(why({ "Lead Status": "Lost" }), "closed");
  const p = plan(build(at("Won", { "Lead Status": "Purchased" }), at("Lost", { "Lead Status": "Lost" }), at("Open")), {});
  assert.equal(p.matched.length, p.companies.length + p.outCompanies.length);
  assert.equal(p.outCompanies.length, 2);
});
test("one lost deal doesn't rule out a company with another deal open", () => {
  const a = build(at("Acme", { "Lead Status": "Lost" }), at("Acme"));
  assert.equal(D.whyNotCompany(a[0], LIMITS, TODAY), null);
});

test("owns and does not own", () => {
  const a = build(at("One"), at("Two", { "Active Products": "user-management;change-auditing" }), at("Three", { "Active Products": "network-monitoring" }));
  assert.deepEqual(plan(a, { owns: ["user-management"], lacks: ["change-auditing"] }).companies.map(x => x.name), ["One"]);
  assert.deepEqual(plan(a, { lacks: ["group:security"] }).companies.map(x => x.name), ["Three"]);
});
test("do-not-contact addresses never reach the send list, whatever the capitals", () => {
  const p = plan(build(at("Acme", { Email: "Ann@Acme.example" }), at("Acme", { Email: "bob@acme.example" })), {}, ["ann@acme.example"]);
  assert.deepEqual(p.people.map(x => x.c.e), ["bob@acme.example"]);
  assert.equal(p.outPeople.length, 1);
});
test("one person gets one row", () => {
  const p = plan(build(at("Acme"), at("Acme", { Email: "IT@ACME.example" })), {});
  assert.equal(p.people.length, 1);
});
test("a company with nobody left to email is flagged", () => {
  const p = plan(build(at("Acme")), {}, ["it@acme.example"]);
  assert.equal(p.nobody.length, 1); assert.equal(p.people.length, 0);
});
test("the left-out list has every person, with a reason", () => {
  const p = plan(build(at("Acme"), at("Hot", { "Lead Status": "Hot" })), {}, ["it@acme.example"]);
  const rows = D.leftOutRows(p);
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => r[3] && r[4]));
});

test("spellings of one company are joined by email domain", () =>
  assert.equal(build(at("Acme"), { "Company Name": "ACME (UK) Ltd", Email: "sam@acme.example" }).length, 1));
test("a shared mailbox doesn't join two companies", () =>
  assert.equal(build({ "Company Name": "North Clinic", Email: "a@nhsmail.example" }, { "Company Name": "South Clinic", Email: "b@nhsmail.example" }).length, 2));
test("a reseller's rep doesn't turn the customer into the reseller", () => {
  const a = build({ "Company Name": "Acme", Email: "rep@hartwick-it.example" });
  assert.equal(a[0].name, "Acme"); assert.equal(a[0].reseller, "Hartwick IT");
});
test("the reseller's own company is dropped", () =>
  assert.equal(build({ "Company Name": "Hartwick IT", Email: "rep@hartwick-it.example" }).length, 0));

test("pitches: the most specific match comes first", () => {
  const hits = D.matchPitches(pitches, campaign({ owns: ["user-management"], lacks: ["change-auditing"], vert: "Healthcare" }));
  assert.equal(pitches[hits[0].i].when.owns[0], "user-management");
  assert.ok(hits.some(h => pitches[h.i].when.vert === "Healthcare"));
});
test("pitches: not owning one product isn't the same as not owning the family", () => {
  const sample = [{ title: "x", when: { lacks: ["family:logs"] } }];
  assert.equal(D.matchPitches(sample, campaign({ lacks: ["log-suite"] })).length, 0);
  assert.equal(D.matchPitches(sample, campaign({ lacks: ["family:logs"] })).length, 1);
});
test("every pitch in pitches.json can be reached by its own campaign", () => {
  pitches.forEach((p, i) => assert.ok(D.matchPitches(pitches, campaign(p.when)).some(h => h.i === i), p.title));
});
test("small files still get product menus and suggestions", () => {
  const a = build(at("One"), at("Two", { "Active Products": "user-management;change-auditing" }));
  const products = D.productCounts(a);
  assert.deepEqual(products, [["user-management", 2], ["change-auditing", 1]]);
  assert.equal(D.gaps(a, campaign({ owns: ["user-management"] }), products, pitches).rows[0].t, "change-auditing");
});

test("a group is owned through its families, and through revenue on record", () => {
  assert.ok(D.owns(build(at("Acme"))[0], "group:security"));
  const head = [...HEAD, "Existing IT Revenue"];
  const a = P.build([head, ["r1", "Paid", "", "", "Cold", "", "01/06/2026", "it@paid.example", "", "", "500"]], TODAY).accounts[0];
  assert.ok(D.owns(a, "group:it")); assert.equal(a.rel, "IT customer");
});
test("it works for a company with completely different products", () => {
  P.configure({ groups: { drinks: "Drinks" }, families: { hot: { name: "Hot", group: "drinks" } },
    products: { tea: { name: "Tea", family: "hot" }, coffee: { name: "Coffee", family: "hot" } }, verticals: { Cafes: ["cafe"] } });
  const a = build(at("Cafe", { "Active Products": "tea", "Group Industry Name": "Cafes" }));
  assert.equal(plan(a, { owns: ["family:hot"], lacks: ["coffee"], vert: "Cafes" }).people.length, 1);
  P.configure(CONFIG);
});
