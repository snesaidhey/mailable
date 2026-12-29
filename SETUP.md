# Use your own data

1. Make a folder called `my_data`, with your files in it. Git ignores this folder, so your lists stay on your computer.

   ```
   my_data/
     crm/            your CRM exports, for example "week 1.csv", "week 2.csv"
     leads/          lead lists
     suppression/    people never to contact
     config.json     your products, resellers and industries
     pitches.json    your pitches
   ```

2. Copy the template, then replace everything in it that starts with "your".

   ```
   cp config.example.json my_data/config.json
   cp pitches.json my_data/pitches.json
   ```

3. Run `python3 build.py my_data` and open `out/mailable.html`.

**The page has your data inside it.** Anyone you send it to gets every contact.

## CRM exports

CSV, or Excel if you `pip install openpyxl`. Only `Record Id` is required, but each rule needs its own column.

| Column | Used for |
| --- | --- |
| `Record Id` | Spotting the same record in two exports |
| `Company Name`, `Email` | Working out which company it is |
| `Active Products` | What they own, using the codes in your config, split by `;` |
| `Lead Status` | `Hot`, `Warm`, `Purchased`, `Lost` and `UnQualified` have a meaning. Anything else is an open deal |
| `Demo Status` | `Scheduled` or `Completed` |
| `Last Followup Date` | The timing rules. Day first, or `2026-12-29` |
| `Description1` | Activity notes. Dates in the text count as contact too |
| `Group Industry Name` | The industry. It has to match a name under `verticals`, or it becomes Others |
| `Existing Security Revenue` | The relationship label. One column for each of your groups, using its name |
| `Sales/Reseller Name` | The reseller label |

The [sample export](sample_data/crm) has every column the page can read.

## Lead lists

Each file needs an `Email` column. Folder names say the rest: `leads/Data Team/Finance/list.csv` came from the Data Team and is for Finance. An `Unsubscribed` or `Opt-out` column is respected.

## Never contact

Any file with email addresses in it. Put the reason in the filename: `bounced`, `do not mail`, `unsubscribed`, `invalid` or `group`.

## config.json

| Setting | What goes in it |
| --- | --- |
| `groups` | The big areas you sell, such as Security and IT |
| `families` | Kinds of product, and which group each one is in |
| `products` | The code your CRM uses, the name to show, and its family |
| `verticals` | Industries, with words that give them away when the CRM column is empty |
| `lead_sources` | Where your lead lists come from |
| `resellers` | Names, and email domains if you know them |
| `shared_mailboxes` | Shared email domains that aren't one company. The common public ones are built in |
| `today` | Optional. The sample data fixes the date so the demo doesn't go stale |

The [sample config](sample_data/config.json) is a filled-in example. If you leave a blank or misspell a family, the build stops and tells you which one.

## pitches.json

Each pitch says when it applies:

```json
{ "title": "Get deleted accounts back in minutes", "priority": "High", "product": "Account Backup",
  "why": "They have no quick way back from a bad change.", "outcome": "A tested way to undo",
  "when": { "owns": ["user-management"], "lacks": ["account-backup"] } }
```

`owns` and `lacks` take a product code, `family:logs` for any product in a family, or `group:security` for any in a group. You can also use `vert` for the industry, `eng` for engagement and `rel` for the relationship, spelt the way the page shows them.
