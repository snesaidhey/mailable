# The rules

The code is in [`src/rules.js`](src/rules.js), except where it says otherwise. Each rule has at least one test, unless it's marked.

## Who gets left out

The first rule that fits a company is the reason you see on the page.

| Rule | Why |
| --- | --- |
| Any deal already bought | The deal is done, and a sales email about it looks careless |
| Every deal closed as lost or not a fit | They've said no. If another deal is still open, the company stays in |
| A hot or warm lead | A colleague is already talking to them |
| A demo is booked | The same |
| Contacted in the last 2 months | Give them time to answer. You can change the 2 |
| Quiet for over 18 months | The contact has probably moved on. You can change the 18 |

Then each person at the companies that are left:

| Rule | Why |
| --- | --- |
| Bounced, do not mail, unsubscribed or a group address | They asked us not to, or it won't reach a person |
| Already on this list | Nobody gets the same email twice |

Three groups never make it into any campaign: invalid addresses, repeated rows, and people on personal or shared mailboxes. The page shows how many. (Not covered by the automated tests.)

## Which company is it?

These are in [`src/pipeline.js`](src/pipeline.js).

- **Match by email domain, not by name.** People type one company's name several ways. The domain stays the same.
- **Except on shared mailboxes.** Everyone on a public or shared domain would become one giant company, so those rows are matched by name.
- **A reseller isn't the customer.** Their staff often get logged as the contact on someone else's deal. The deal stays with the customer, and the reseller becomes a label on it.

## Which file wins?

These are in [`build.py`](build.py).

- **The later week wins** when a record is in two exports. Later means later by filename, so `week 10` beats `week 9`.
- **Do not mail beats every other reason** when someone is on two lists.
- **A "Source" column has to name a source.** In one export it said Download, Get Quote and Chat. That's how people arrived, not where the list came from, so it's ignored.

## Which pitch?

- **Pitches come from `pitches.json`.** The tool picks one and never writes its own.
- **A pitch shows up only when the whole group fits it.** The most specific one comes first.
- **Not owning one product isn't the same as not owning the whole family.** Someone without Log Suite may still have another log tool.

## Cases it doesn't handle

- A reseller's staff can reach the send list, if they were logged as the contact on a customer's deal.
- One past purchase takes a company out of every campaign, including ones meant for existing customers.
