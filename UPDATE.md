# Monthly update

## The usual way: the Net Worth Tracker (no code, no Claude Code)

1. **Update the tracker** (the Google Sheet "Lupo Net Worth Tracker"), by hand or from the Claude project:
   on the Input tab copy the last dated column to the next one, change the date in row 1, overwrite the
   yellow cells (prices, units after a buy, balances, pension values) and fill the flows (pay received,
   other income, pension contributions) and the note. After a buy, update the average cost on Holdings
   (column I). Keep the Actions and Milestones tabs current.
2. **Press Refresh** on the website. It signs in with Google (read-only), reads the tracker and rebuilds
   every figure, check, buy list and forecast from it. The read is kept on that device, encrypted.
3. **Look at the Data page.** "Live data from the Net Worth Tracker" lists anything the site could not read
   (a renamed row, a text where a number should be); the validation table compares the site's sums with
   the tracker's own totals. Fix the tracker, then Refresh again.

The tracker's **Website** tab is the map the site reads: which tab and row feeds which figure. Renaming,
adding or deleting a row the site reads means changing the map in the same edit (instructions are on that
tab). A new account or asset: add its Input row, its Holdings row (liquid assets only) and a `line` row on
the map with a new key, its account id and bucket.

Settings that change the plan (targets, buffer, minimum order, rebalance band, sleeve weights, TERs,
pension splits, savings cases, stress test, cash reserve) live on the tracker's Settings tab and the
Input row "Cash reserve held aside"; the site follows them on the next Refresh.

One-time set-up per device: Data page → "One-time set-up" (a Google OAuth client ID, steps on the page).

## What still needs Claude Code

Things the tracker does not hold: income and offer details, tax rules, forecast return assumptions,
realised sales, history replay data, account statements, the RSU schedule. Ask Claude Code to change
`data/private/finance.json`, then:

1. `npm run decrypt` if the plaintext is not on this machine.
2. Bake the latest tracker in first, so the saved file matches it: get a tracker read
   (`TrackerRaw` JSON, see `scripts/bake-tracker.mjs`) and run `npm run bake -- <file>` (keep that file
   outside the repo).
3. Edit `data/private/finance.json`; give every new number a `src`.
4. `npm run verify` and fix anything red; then `npm run encrypt` (passphrase from a hidden prompt).
5. Commit **only** `public/data.enc.json`, push to `main`; GitHub Actions deploys.

The pre-commit hook and CI refuse any commit that contains plaintext data. A new encryption uses a new salt,
so devices that used "Remember on this device" ask for the passphrase once, and the Refresh copy on each
device is dropped (press Refresh again).
