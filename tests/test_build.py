"""Run with:  python3 -m unittest discover tests"""
import csv, json, os, re, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import build


class Build(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def write(self, rel, rows):
        path = os.path.join(self.tmp.name, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", newline="", encoding="utf-8") as fh:
            csv.writer(fh).writerows(rows)
        return path

    def test_later_week_wins_even_past_week_ten(self):
        files = [self.write(f"crm/week {n}.csv", [["Record Id", "Lead Status"], ["1", s]]) for n, s in ((10, "Hot"), (9, "Cold"))]
        self.assertEqual(build.merge_crm(files), [["Record Id", "Lead Status"], ["1", "Hot"]])

    def test_a_new_column_in_a_later_export_is_kept(self):
        files = [self.write("crm/1.csv", [["Record Id"], ["1"]]), self.write("crm/2.csv", [["Record Id", "Email"], ["2", "a@b.example"]])]
        self.assertEqual(build.merge_crm(files)[2], ["2", "a@b.example"])

    def test_filename_gives_the_reason_and_do_not_mail_wins(self):
        self.write("suppression/bounced.csv", [["Email"], ["A@x.example"], ["b@x.example"]])
        self.write("suppression/do-not-mail.csv", [["Email"], ["a@x.example"]])
        got = build.read_suppression(os.path.join(self.tmp.name, "suppression"))
        self.assertEqual(got, {"a@x.example": "do not mail", "b@x.example": "bounced"})

    def test_folders_set_vertical_and_source_in_any_order(self):
        self.write("leads/Finance/Data Team/l.csv", [["Email"], ["a@x.example"]])
        self.write("leads/Data Team/Finance/m.csv", [["Email"], ["b@x.example"]])
        for lead in build.read_leads(os.path.join(self.tmp.name, "leads"), {"verticals": {"Finance": []}, "lead_sources": ["Data Team"]}):
            self.assertEqual((lead["vert"], lead["src"]), ("Finance", "Data Team"))

    def test_source_column_only_counts_when_it_names_a_source(self):
        self.assertTrue(build.slim_leads([["Email", "Source"], ["a@x.example", "CRM + Data Team"]], {"crm", "data team"})[1])
        rows, own = build.slim_leads([["Email", "Source"], ["a@x.example", "Download"]])
        self.assertFalse(own)
        self.assertEqual(rows[0], ["Email"])

    def test_leads_without_an_email_are_dropped(self):
        self.assertEqual(len(build.slim_leads([["Email", "Name"], ["", "No Address"], ["a@x.example", "Ann"]])[0]), 2)

    def test_data_cannot_break_out_of_the_page(self):
        data = {"crm": "</script><!--<script>alert(1)</script>"}
        page = build.render(data)
        self.assertEqual(page.count("</script"), build.render({}).count("</script"))
        self.assertNotIn("<!--", page)
        body = re.search(r"const BAKED=(.*);\n", page).group(1)
        self.assertEqual(json.loads(body), data)

    def test_an_unfilled_template_is_refused(self):
        example = build.read_json(os.path.join(build.HERE, "config.example.json"), {})
        with self.assertRaises(SystemExit):
            build.check_config(example, [["Active Products"]])

    def test_a_misspelt_family_is_refused(self):
        with self.assertRaises(SystemExit):
            build.check_config({"products": {"tea": {"name": "Tea", "family": "hott"}}, "families": {"hot": {}}}, [["x"]])


if __name__ == "__main__":
    unittest.main()
