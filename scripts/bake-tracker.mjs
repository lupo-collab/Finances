// npm run bake -- <tracker.json>: merges a Net Worth Tracker read into data/private/finance.json with the
// same code as the website's Refresh button, so the saved file matches what Refresh shows.
// <tracker.json> is a TrackerRaw: { sheetId, title, fetchedAt, tabs: { <tab>: rows of unformatted values } }
// (numbers as numbers, dates as serial days). It holds private figures: keep it outside the repo.
// Refuses when the read has errors or any check fails. Prints labels and counts only, never values.
import { readFileSync, writeFileSync } from 'node:fs';
import { PRIVATE_PATH, loadPrivate } from './verify.mjs';
import { applyTracker } from '../src/lib/tracker.ts';
import { runChecks, summarise } from '../src/lib/checks.ts';

const file = process.argv[2];
if (!file) {
  console.error('usage: npm run bake -- <tracker.json>');
  process.exit(2);
}
const raw = JSON.parse(readFileSync(file, 'utf8'));
const { d, issues } = applyTracker(loadPrivate(), raw);
for (const i of issues) console.log(`${i.level === 'error' ? '✘' : i.level === 'warn' ? '⚠' : '·'} ${i.level === 'info' ? i.text.replace(/[0-9][0-9.,]*/g, '#') : i.text}`);
if (issues.some((i) => i.level === 'error')) {
  console.error('\nbake: the tracker could not be read; nothing written.');
  process.exit(1);
}
const checks = runChecks(d);
const s = summarise(checks);
for (const c of checks.filter((c) => c.status === 'fail')) console.log(`✘ ${c.label}`);
console.log(`\nchecks: ${s.pass} pass, ${s.warn} warn, ${s.fail} fail, ${s.skip} skipped`);
if (s.fail) {
  console.error('bake: checks fail against the tracker’s own totals; nothing written.');
  process.exit(1);
}
writeFileSync(PRIVATE_PATH, JSON.stringify(d, null, 2) + '\n');
console.log(`bake: written (tracker as of ${d.meta.asOf}). Run npm run verify, then npm run encrypt.`);
