<a href="https://snesaidhey.github.io/mailable/"><picture>
<source media="(prefers-color-scheme: light)" srcset="docs/banner-light.svg">
<img src="docs/banner-dark.svg" alt="Mailable. Who you can email for a campaign, and who you can't. Addressed envelopes move along a sorting line and each one is stamped. The ones you can email are postmarked and go up. The rest carry on below, stamped with the reason.">
</picture></a>

Mailable works out who you can email for a campaign. Give it your CRM exports, lead lists and do-not-contact lists, and say who the campaign is for. You get a send list, and a second list of everyone it left out, with the reason.

It's for running several campaigns at once to the same people. Each one needs the same check for who has unsubscribed, who just bought and who a colleague is already talking to, and doing that by hand is slow.

**[Open the demo](https://snesaidhey.github.io/mailable/)**. The companies, people, products and deals in it are made up.

<a href="https://snesaidhey.github.io/mailable/"><picture>
<source media="(prefers-reduced-motion: reduce)" srcset="docs/demo.png">
<img src="docs/demo.gif" alt="Narrowing a campaign to healthcare. The number of people to email drops from 43 to 12, and opening two of the reasons shows who was left out.">
</picture></a>

## Who gets left out

It leaves out a whole company if they've already bought, said no, have a demo booked, or are already talking to a colleague. It also skips anyone contacted in the last 2 months, or not for 18. You can change both numbers.

Then it checks the people who are left, and takes out anyone who unsubscribed, bounced or asked not to be emailed.

[RULES.md](RULES.md) has every rule and why it's there.

## How it works

Python reads the files and builds the page. JavaScript does the matching and the rules, in the browser.

| Step | What happens | Where |
| --- | --- | --- |
| Read | Finds the header row, keeps the columns it needs, and merges weekly exports by record ID. The latest file wins | [`build.py`](build.py) |
| Match | Joins CRM rows into companies by email domain. `Acme Ltd` and `ACME (UK)` become one | [`src/pipeline.js`](src/pipeline.js) |
| Date | Pulls contact dates out of free-text notes, in four formats, day first | [`src/pipeline.js`](src/pipeline.js) |
| Decide | Checks each company against the campaign, then each person | [`src/rules.js`](src/rules.js) |
| Pitch | Picks the most specific pitch that fits everyone on the list | [`src/rules.js`](src/rules.js) |

**Built with** Python 3.9+ (standard library only) and plain JavaScript. No framework, database or server.

With 50,000 made-up CRM rows (12,500 companies), it built in under a second, opened in about 2.5 seconds, and recalculated a campaign in 6 milliseconds.

## Why it's built this way

- **One HTML file instead of a web app.** These are real people's contact details, so nothing gets uploaded and the page makes no network requests. The catch is that the file has the data inside it, and 50,000 rows makes a 20 MB page.
- **Rules return a reason, not yes or no.** They run in a fixed order and the first match wins. That's what makes the left-out list possible.
- **Email domain instead of fuzzy name matching.** Similar names can be different companies, and a wrong match could email someone who said no. Shared domains like `gmail.com` would merge strangers, so those fall back to the name.
- **"Doesn't own" is strict.** Someone without Log Suite may still have another log product, so they don't get the pitch for people who have none.
- **The rules know nothing about the page.** The tests run the same files the browser does.
- **Spreadsheet cells can't run as code.** Everything is escaped before it goes into the page, and there's a test for it.

## Run it

```
git clone https://github.com/snesaidhey/mailable
cd mailable
python3 build.py
```

Then open `out/mailable.html`.

To use your own data, copy [`config.example.json`](config.example.json) and fill in your products, industries and resellers. [SETUP.md](SETUP.md) lists the columns it reads.

There are 32 tests. The JavaScript ones need Node 20 or newer.

```
python3 -m unittest discover tests
node --test
```

## Limits

- It can't tell whether someone gave consent. Check that before you send.
- A reseller's staff can end up on the send list if they were logged as the contact on a customer's deal.
- One past purchase takes a company out of every campaign, including ones meant for existing customers.
- Domains are read with a short list of UK endings such as `.co.uk` and `.nhs.uk`. Other two-part endings, such as `.com.au`, would be grouped wrongly.

---

[![By Sneha, with AI](docs/sign.svg)](https://github.com/snesaidhey)
