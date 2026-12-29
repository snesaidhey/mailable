#!/usr/bin/env python3
"""Builds the Mailable page from a folder of CSV files.

    python3 build.py                     the sample data -> out/mailable.html
    python3 build.py my_data             your own data   -> out/mailable.html

Standard library only. Excel files also work if you `pip install openpyxl`.
The page is one file with your data inside it, so treat it like the lists it came from."""
import argparse, csv, datetime, io, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
TABULAR = (".csv", ".tsv", ".xlsx", ".xlsm")
csv.field_size_limit(10 ** 8)


def read_rows(path):
    low = path.lower()
    if low.endswith((".csv", ".tsv")):
        with open(path, newline="", encoding="utf-8-sig", errors="replace") as fh:
            return [list(r) for r in csv.reader(fh, delimiter="\t" if low.endswith(".tsv") else ",")]
    try:
        import openpyxl
    except ImportError:
        sys.exit(f"{os.path.basename(path)} is an Excel file. Run `pip install openpyxl`, or save it as CSV.")
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
    return [["" if c is None else c for c in row] for row in ws.iter_rows(values_only=True)]


def to_csv(rows):
    buf = io.StringIO()
    csv.writer(buf).writerows(rows)
    return buf.getvalue()


def in_order(path):
    """week 2 before week 10."""
    return [int(p) if p.isdigit() else p.lower() for p in re.split(r"(\d+)", path)]


def data_files(folder, kinds=TABULAR):
    out = [os.path.join(root, f) for root, _, files in os.walk(folder) for f in files
           if not f.startswith((".", "~$")) and f.lower().endswith(kinds)]
    return sorted(out, key=in_order)


# ---- CRM exports: a weekly export adds to the last one. When the same Record Id
#      turns up twice, the later file wins. "Later" means later by filename, because
#      file dates are lost when a folder is downloaded or copied.
def merge_crm(paths):
    header, records = [], {}
    for path in sorted(paths, key=in_order):
        rows = read_rows(path)
        at = next((i for i, r in enumerate(rows[:20]) if any(str(c).strip() == "Record Id" for c in r)), None)
        if at is None:
            print(f"  skipped {os.path.basename(path)}: no Record Id column")
            continue
        names = [str(c).strip() for c in rows[at]]
        header += [n for n in names if n not in header]
        for r in rows[at + 1:]:
            if not any(str(c).strip() for c in r):
                continue
            d = dict(zip(names, r))
            records[str(d.get("Record Id", "")).strip() or f"row{len(records)}"] = d
    return [header] + [[d.get(h, "") for h in header] for d in records.values()]


# ---- suppression: people who must never be contacted. The filename gives the reason.
def reason_for(filename):
    f = re.sub(r"[-_]", " ", filename.lower())
    for word, reason in (("bounce", "bounced"), ("do not mail", "do not mail"), ("unsub", "unsubscribed"),
                         ("invalid", "invalid"), ("group", "group email")):
        if word in f:
            return reason
    return "suppressed"


def read_suppression(folder):
    out = {}
    for path in data_files(folder, TABULAR + (".txt",)):
        reason = reason_for(os.path.basename(path))
        if path.lower().endswith(".txt"):
            with open(path, encoding="utf-8-sig", errors="replace") as fh:
                text = fh.read()
        else:
            text = to_csv(read_rows(path))
        for m in re.finditer(r'[^\s,";<>]+@[^\s,";<>]+', text):
            email = m.group(0).lower().rstrip(".")
            if email not in out or reason == "do not mail":
                out[email] = reason
    return out


# ---- lead lists: exports can have hundreds of columns, so keep only the ones the
#      page reads, and drop rows with no email address.
KEEP = {"email", "source(s)", "sources", "source", "contact name", "full name", "name", "first name", "last name",
        "company name", "company", "institution / employer", "institution", "organisation", "organization", "account",
        "employer", "title / role", "title", "role", "job title"}
KEEP_PART = ("unsub", "opt out", "opt-out", "consent", "priority", "tier", "decision", "security", "it/")
# A "Source" column only counts if it names where the list came from. In one export
# it held Download, Get Quote and Chat, which is how people arrived, not who found them.
# The names that count are "lead_sources" in config.json, plus CRM.


def names_a_source(values, sources):
    seen = [str(v) for v in values if str(v).strip()]
    good = sum(all(p.strip().lower() in sources for p in re.split(r"[+;,/]|\band\b", v) if p.strip()) for v in seen)
    return bool(seen) and good >= len(seen) * 0.6


def slim_leads(rows, sources=("crm",)):
    """-> (rows, does the file name its own sources), or (None, False) if there is no Email column."""
    at = next((i for i, r in enumerate(rows[:20]) if any(str(c).strip().lower() == "email" for c in r)), None)
    if at is None:
        return None, False
    head = [str(c).strip() for c in rows[at]]
    low = [h.lower() for h in head]
    keep = [i for i, h in enumerate(low) if h in KEEP or any(k in h for k in KEEP_PART)]
    email = low.index("email")
    src = next((i for i in keep if low[i] in ("source(s)", "sources", "source")), None)
    own = src is not None and names_a_source([r[src] for r in rows[at + 1:at + 400] if src < len(r)], sources)
    if src is not None and not own:
        keep.remove(src)
    out = [[head[i] for i in keep]]
    for r in rows[at + 1:]:
        if email < len(r) and "@" in str(r[email] or ""):
            out.append([r[i] if i < len(r) else "" for i in keep])
    return out, own


def read_leads(folder, config):
    """Folder names set the vertical and the source, in any order: leads/Data Team/Finance/list.csv"""
    verticals = set(config.get("verticals", {})) | {"Others"}
    sources = {"crm"} | {s.lower() for s in config.get("lead_sources", [])}
    out = []
    for path in data_files(folder):
        parts = os.path.relpath(path, folder).split(os.sep)[:-1]
        name = os.path.basename(path)
        rows, own = slim_leads(read_rows(path), sources)
        if rows is None:
            print(f"  skipped {name}: no Email column")
            continue
        out.append({"name": name, "text": to_csv(rows), "own": own, "rows": len(rows) - 1,
                    "vert": next((p for p in parts if p in verticals), "Others"),
                    "src": next((p for p in parts if p not in verticals), "")})
    return out


def read_json(path, default):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as fh:
        try:
            return json.load(fh)
        except ValueError as e:
            sys.exit(f"{path} isn't valid JSON: {e}")


def check_config(config, rows):
    """Catch the easy mistakes: blanks left in the template, a misspelt family, a product nobody described."""
    if re.search(r'"your[ -]', json.dumps(config), re.I):
        sys.exit('config.json still has blanks from the template. Look for anything that starts with "your".')
    families, groups = config.get("families", {}), config.get("groups", {})
    for code, p in config.get("products", {}).items():
        if p.get("family") not in families:
            sys.exit(f"config.json: the product \"{code}\" is in a family called \"{p.get('family')}\", which isn't listed under families.")
    for name, f in families.items():
        if f.get("group") not in groups:
            sys.exit(f"config.json: the family \"{name}\" is in a group called \"{f.get('group')}\", which isn't listed under groups.")
    known = {c.lower() for c in config.get("products", {})}
    at = [i for i, h in enumerate(rows[0]) if h in ("Active Products", "Purchased Components")]
    seen = {t.strip().lower() for r in rows[1:] for i in at for t in re.split(r"[;,|]", str(r[i])) if t.strip()}
    if seen - known:
        print(f"  not in config.json, so shown by code and without a family: {', '.join(sorted(seen - known))}")


def load(folder):
    crm = data_files(os.path.join(folder, "crm"))
    rows = merge_crm(crm)
    if len(rows) < 2:
        sys.exit(f"No CRM rows found. Put an export with a Record Id column in {os.path.join(folder, 'crm')}")
    config = read_json(os.path.join(folder, "config.json"), {})
    check_config(config, rows)
    pitches = read_json(os.path.join(folder, "pitches.json"), None) or read_json(os.path.join(HERE, "pitches.json"), [])
    return {"crm": to_csv(rows), "suppressed": read_suppression(os.path.join(folder, "suppression")),
            "leads": read_leads(os.path.join(folder, "leads"), config), "pitches": pitches, "config": config,
            "today": config.get("today") or datetime.date.today().isoformat(),
            "source": f"{len(crm)} CRM export{'s' if len(crm) != 1 else ''}"}


def render(data):
    def src(name):
        with open(os.path.join(HERE, "src", name), encoding="utf-8") as fh:
            return fh.read()
    page = src("page.html")
    # "</" is escaped so that nothing inside the data can close the script tag
    parts = {"/*__CSS__*/": src("style.css"), "/*__PIPELINE__*/": src("pipeline.js"), "/*__DESIGNER__*/": src("rules.js"),
             "/*__DATA__*/null": json.dumps(data, ensure_ascii=True).replace("</", "<\\/").replace("<!--", "<\\u0021--"), "/*__PAGE__*/": src("page.js"),
             "/*__SIGN__*/": src("../docs/sign.svg")}
    return re.sub("|".join(map(re.escape, parts)), lambda m: parts[m.group(0)], page)


def main():
    ap = argparse.ArgumentParser(description="Build the Mailable page.")
    ap.add_argument("data", nargs="?", default=os.path.join(HERE, "sample_data"), help="folder with crm, leads and suppression inside")
    ap.add_argument("-o", "--out", default=os.path.join(HERE, "out", "mailable.html"))
    a = ap.parse_args()
    if not os.path.isdir(a.data):
        sys.exit(f"There's no folder called {a.data}")
    data = load(a.data)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as fh:
        fh.write(render(data))
    print(f"{data['source']}, {sum(l['rows'] for l in data['leads']):,} lead rows, "
          f"{len(data['suppressed']):,} addresses never to contact")
    print(f"Open {os.path.relpath(a.out)}")


if __name__ == "__main__":
    main()
