#!/usr/bin/env python3
"""Writes the invented CRM, lead and suppression files. Every company, person,
address, deal, reseller and date is made up. Same seed, same files each time.
Run:  python3 sample_data/generate.py"""
import csv, os, random, re, datetime as dt

R = random.Random(29)
HERE = os.path.dirname(os.path.abspath(__file__))
TODAY = dt.date(2026, 12, 29)               # keep in step with "today" in config.json

PREFIX = """Northmere Eldercombe Wrenhollow Thistlemoor Cindervale Marrowby Quillhurst Aldenmere Brackwater
Stonewyke Larkmoor Pemberwyck Dunmarrow Ivoryhithe Saltmarrow Foxglade Ravensmead Millhaven Copperfold Hazelwyke
Windlemere Greyfallow Orchardby Silverbeck Tillinghurst Mosswater Kestrelby Amberwyke Briarholt Yarrowfield
Lanternby Hollowmere Penhallick Skylarkby Emberleigh Frostwick Goldenhythe Juniperholt Netherwyke Umberfield""".split()
KIND = {
 "Education": ["University", "College", "Academy Trust", "Grammar School", "Sixth Form", "Institute"],
 "Finance": ["Bank", "Building Society", "Insurance", "Wealth", "Pensions", "Credit Union"],
 "Healthcare": ["Hospital Group", "Health Trust", "Clinics", "Care Homes", "Pharmacy", "Dental"],
 "Others": ["Logistics", "Borough Council", "Engineering", "Foods", "Legal", "Media"]}
INDUSTRY = {"Education": ("Education", "Higher Education"), "Finance": ("Finance", "Financial Services"),
            "Healthcare": ("Healthcare", "Hospitals & Healthcare")}
FIRST = """Aisha Tom Priya Corin Megan Owen Fatima Rowan Grace Idris Nadia Rhys Chloe Kofi Elena Marcus
Bronwen Yusuf Hannah Declan Zara Euan Leila Fergus Imogen Dev Rosa Alistair Naomi Kieran""".split()
LAST = """Tarrowby Pellwick Quenbury Marchbrook Oddsworthy Silverthwaite Wexcombe Brindlow Carrowmere Dapplewood
Fallowgate Grimboldby Hollinshade Inglemoor Jessamy-Pike Kettlewold Lintwhistle Mossgrave Nettlebeck Osmothwaite
Pinderfold Ravenshaugh Sallowfield Thornquist Umberslade Vellacombe Whinfold Yaxbury Zellwood Amblethorpe""".split()
TITLES = ["IT Manager", "Head of Infrastructure", "Information Security Manager", "IT Director", "Systems Administrator",
          "Service Desk Lead", "Network Engineer", "Chief Information Officer", "Compliance Officer"]
REPS = ["Juno Farrowdale", "Milo Underbeck", "Tess Hawkmoor"]
RESELLERS = [("Hartwick IT", "hartwick-it.example"), ("Brackenfold Systems", "brackenfold.example"),
             ("Tarnmoor", "tarnmoor.example"), ("Oakenshade Networks", "oakenshade.example"),
             ("Copperlane", ""), ("Fennick & Vale", "")]
CITY = ["Leeds", "Bristol", "Cardiff", "Glasgow", "Manchester", "Belfast", "Norwich", "Exeter", "Derby", "York"]
OWN = [("user-management", .30), ("change-auditing", .27), ("password-reset", .13), ("service-desk", .20), ("device-management", .17), ("network-monitoring", .11), ("password-vault", .09),
       ("admin-access", .07), ("log-suite", .08), ("identity-suite", .07), ("account-backup", .08), ("cloud-admin", .09), ("email-reports", .06), ("file-sharing-admin", .06),
       ("log-collector", .09), ("file-security", .06)]
SECURITY = {"user-management", "change-auditing", "password-reset", "log-suite", "identity-suite", "account-backup", "cloud-admin", "email-reports", "file-sharing-admin", "log-collector", "file-security"}
NOTES = ["Spoke on a call, asked for a comparison sheet", "Sent follow up email", "Left voicemail",
         "Teams meeting with their infrastructure lead", "Sent pricing and quote", "Demo completed, good questions on reporting",
         "Email bounced from old contact, updated record", "No answer on the phone", "Asked to be contacted next quarter",
         "Mail sent with the audit checklist", "Budget review under way, follow up later"]
HDR = ["Record Id", "Company Name", "Country", "City", "Industry Type", "Group Industry Name", "Lead Profile", "Type_of_user",
       "Product", "Active Products", "Purchased Components", "Lead Status", "Demo Status", "Quote Sent Date", "Purchased Date",
       "Lost Date", "Last Followup Date", "Fwd to Sales/Reseller", "Sales/Reseller Name", "Created Time", "Demo Date",
       "Quote Value(USD)", "Total Revenue", "Existing Security Revenue", "Existing IT Revenue", "Lead Source",
       "Task Owner", "Description1", "Email"]

ago = lambda n: TODAY - dt.timedelta(days=n)
dmy = lambda d: d.strftime("%d/%m/%Y")
def slug(s): return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
def logdate(d): return R.choice([d.strftime("%d %b %Y"), d.strftime("%d/%m/%Y"), d.strftime("%b %d %Y")])
used = set()
def person(dom):
    while True:
        f, l = R.choice(FIRST), R.choice(LAST)
        e = f"{f}.{l}@{dom}".lower()
        if e not in used:
            used.add(e); return f + " " + l, e

def write(rel, rows):
    p = os.path.join(HERE, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", newline="", encoding="utf-8") as fh: csv.writer(fh).writerows(rows)

# ------------------------------------------------------------------ accounts
accts = []
for v, kinds in KIND.items():
    names = [f"{p} {k}" for p in PREFIX for k in kinds]; R.shuffle(names)
    for n in names[:65]: accts.append({"v": v, "n": n, "d": slug(n) + ".example"})
SCEN = [("sweet", 40), ("demo_done", 9), ("recent", 11), ("hotlead", 8), ("demo_booked", 4), ("quiet", 11),
        ("closed", 8), ("won", 7), ("never", 2)]
recs, week2, rid, cid = [], [], 0, 0
for a in accts:
    a["s"] = R.choices([s for s, _ in SCEN], [w for _, w in SCEN])[0]
    a["own"] = [t for t, p in OWN if R.random() < p]
    a["people"] = [person(a["d"]) for _ in range(R.randint(1, 3))]
    s = a["s"]
    last = {"recent": R.randint(4, 50), "quiet": R.randint(570, 1300), "hotlead": R.randint(20, 160),
            "demo_booked": R.randint(15, 120)}.get(s, R.randint(75, 500))
    rs = R.choice(RESELLERS) if R.random() < .22 else ("", "")
    sec = [t for t in a["own"] if t in SECURITY]; rest = [t for t in a["own"] if t not in SECURITY]
    profile = ("Inactive Security Customer" if R.random() < .5 else "Inactive IT Customer") if R.random() < .09 else ""
    for i in range(R.randint(1, 3)):
        rid += 1
        end = last + i * R.randint(20, 90)
        days = [] if s == "never" else sorted({end + R.randint(10, 260) for _ in range(R.randint(0, 5))} | {end}, reverse=True)
        st = {"hotlead": R.choice(["Hot", "Warm"]), "closed": R.choice(["Lost", "UnQualified"]), "won": "Purchased"}.get(s, "Cold")
        if s == "won" and i: st = "Cold"
        q = round(R.uniform(900, 9000), 2) if R.random() < .3 and days else ""
        name = a["n"] if R.random() > .18 else R.choice([a["n"].upper(), a["n"] + " Ltd", a["n"] + " (UK)"])
        who, em = R.choice(a["people"])
        g, ind = INDUSTRY.get(a["v"], ("Others", "Others"))
        r = dict.fromkeys(HDR, "")
        r.update({"Record Id": f"demo_{rid:06d}", "Company Name": name, "Country": "United Kingdom", "City": R.choice(CITY) if i else a.setdefault("c", R.choice(CITY)),
            "Industry Type": ind, "Group Industry Name": g if R.random() > .3 or a["v"] == "Others" else "", "Lead Profile": profile,
            "Type_of_user": "Cross Sell" if a["own"] else "New", "Product": R.choice(["user-management", "change-auditing", "log-collector", "password-reset", "log-suite", "identity-suite", "account-backup"]),
            "Active Products": ";".join(a["own"]), "Lead Status": st,
            "Demo Status": "Completed" if s == "demo_done" and i == 0 else "Scheduled" if s == "demo_booked" and i == 0 else "Not Requested",
            "Last Followup Date": dmy(ago(days[-1])) if days else "", "Fwd to Sales/Reseller": "true" if rs[0] else "false",
            "Sales/Reseller Name": rs[0] or ("Juno" if R.random() < .1 else ""),
            "Created Time": dmy(ago((days[0] if days else 300) + 5)) + " 10:15 AM", "Quote Value(USD)": q,
            "Quote Sent Date": dmy(ago(days[-1])) if q else "", "Existing Security Revenue": round(R.uniform(800, 12000), 2) if sec and not profile else "",
            "Existing IT Revenue": round(R.uniform(800, 12000), 2) if rest and not profile else "",
            "Lead Source": R.choice(["Download", "Get Quote", "Email", "Chat", "Demo Request", "Webinar"]), "Task Owner": R.choice(REPS),
            "Description1": "\n".join(f"{logdate(ago(d))} - {R.choice(NOTES)}" for d in days), "Email": em})
        if s == "demo_done" and i == 0: r["Demo Date"] = dmy(ago(days[-1])) + " 11:00 AM"
        if st == "Purchased": r["Purchased Date"] = dmy(ago(days[-1])); r["Total Revenue"] = round(R.uniform(1200, 15000), 2)
        if st == "Lost": r["Lost Date"] = dmy(ago(days[-1]))
        # mess: some rows have no email, some use a shared health mailbox, some log the reseller's rep as the contact
        x = R.random()
        if x < .05: r["Email"] = ""
        elif x < .10 and a["v"] == "Healthcare": r["Email"] = em.split("@")[0] + "@nhsmail.example"
        elif rs[1] and x < .22: r["Email"] = person(rs[1])[1]
        recs.append(r)
for n, d in RESELLERS[:3]:                  # the reseller's own company, which the page drops
    rid += 1; r = dict.fromkeys(HDR, ""); r.update({"Record Id": f"demo_{rid:06d}", "Company Name": n, "Lead Status": "Cold",
        "Product": "user-management", "Created Time": dmy(ago(200)) + " 09:00 AM", "Email": person(d)[1]}); recs.append(r)
for r in R.sample([r for r in recs if r["Lead Status"] == "Cold" and r["Description1"]], 14):   # same tasks again, a week later
    u = dict(r); u["Lead Status"] = "Warm"; u["Last Followup Date"] = dmy(ago(3))
    u["Description1"] = r["Description1"] + f"\n{ago(3).strftime('%d %b %Y')} - Replied to the last mail, wants a call"; week2.append(u)
write("crm/CRM export week 1.csv", [HDR] + [[r[h] for h in HDR] for r in recs])
write("crm/CRM export week 2.csv", [HDR] + [[r[h] for h in HDR] for r in week2])

# ------------------------------------------------------------------ lead lists
pool, seen_emails = {"Education": [], "Finance": [], "Healthcare": []}, []
for v in pool:
    base = [a for a in accts if a["v"] == v]
    fresh = [f"{p} {k}" for p in PREFIX for k in KIND[v] if f"{p} {k}" not in {a["n"] for a in base}]
    for a in base:
        for who, em in a["people"]:
            if R.random() < .5: pool[v].append([em, who, a["n"]])
        for _ in range(R.randint(0, 2)):
            who, em = person(a["d"]); pool[v].append([em, who, a["n"]])
        if R.random() < .12: pool[v].append(["info@" + a["d"], "", a["n"]])
    for n in R.sample(fresh, 22):
        for _ in range(R.randint(1, 2)):
            who, em = person(slug(n) + ".example"); pool[v].append([em, who, n])
    for _ in range(7):
        who, em = person("freemail.example"); pool[v].append([em, who, "Unknown"])
    for _ in range(5):                      # typos that will be on the invalid list
        who, em = person(R.choice(base)["d"]); pool[v].append([em.replace(".", "..", 1), who, "Unknown"])
    dup = [[x[0].upper() if R.random() < .5 else x[0], x[1], x[2]] for x in R.sample(pool[v], 16)]
    pool[v] += dup; R.shuffle(pool[v])
yes = lambda p: "Yes" if R.random() < p else "No"
write("leads/Education/education contacts.csv",
      [["Email", "Source(s)", "Contact Name", "Title / Role", "Institution / Employer", "Lead-gen Priority", "Decision Maker", "IT/Security", "Unsubscribed", "Consent"]] +
      [[e, R.choice(["Data Team", "CRM + Data Team", "Contact database", "Data Team"]), n, R.choice(TITLES), o, R.choice(["High", "Medium", "Low", ""]),
        R.choice(["Y", ""]), R.choice(["Y", ""]), yes(.07), R.choice(["Opt in", "", ""])] for e, n, o in pool["Education"]] +
      [["", "Data Team", "No Address Given", "", "", "", "", "", "", ""]] * 6)
write("leads/Data Team/Finance/finance contacts.csv",
      [["Email", "Contact Name", "Job Title", "Company", "Unsubscribed - Yes/No", "Source", "Region", "Campaign Id"]] +
      [[e, n, R.choice(TITLES), o, yes(.09), R.choice(["Download", "Get Quote", "Chat"]), "UKI", R.randint(100, 999)] for e, n, o in pool["Finance"]])
write("leads/Contact database/Healthcare/healthcare contacts.csv",
      [["First Name", "Last Name", "Email", "Role", "Organisation", "Opt-out"]] +
      [[(n.split(" ", 1) + [""])[0], (n.split(" ", 1) + [""])[1] if n else "", e, R.choice(TITLES), o, yes(.06)] for e, n, o in pool["Healthcare"]])

# ------------------------------------------------------------------ suppression
every = sorted({x[0].lower() for v in pool.values() for x in v} | {e for a in accts for _, e in a["people"]})
invalid = [e for e in every if ".." in e]
group = [e for e in every if e.startswith("info@")]
live = [e for e in every if e not in invalid and e not in group and "freemail" not in e]
pick = R.sample(live, 105)
write("suppression/bounced.csv", [["Email"]] + [[e] for e in pick[:70]])
write("suppression/do not mail.csv", [["Email"]] + [[e] for e in pick[66:]])   # 4 people are on both lists
write("suppression/invalid.csv", [["Email"]] + [[e] for e in invalid])
write("suppression/group addresses.csv", [["Email"]] + [[e] for e in group])
print(f"{len(accts)} accounts, {len(recs)} CRM tasks (+{len(week2)} repeats), {sum(map(len, pool.values()))} lead rows, "
      f"{len(pick)} bounced or do-not-mail, {len(invalid)} invalid, {len(group)} group addresses")
