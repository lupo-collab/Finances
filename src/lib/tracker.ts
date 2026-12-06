// Reads the Net Worth Tracker (a Google Sheet) and merges it onto the decrypted base data.
// The sheet's own "Website" tab maps tab rows to the site's keys, so the tracker can change
// (new rows, new accounts, renamed labels) without code changes. Pure: no DOM, no I/O.
import { amortisation } from './calc/mortgage';
import { BUCKETS, parseFinance, type Bucket, type CashLine, type Finance, type Position, type Stake } from '../data/schema';

export type Cell = string | number | boolean | null | undefined;
/** One spreadsheet read: tab title → rows of unformatted cell values (dates as serial numbers). */
export interface TrackerRaw {
  sheetId: string;
  title?: string;
  fetchedAt: string;
  tabs: Record<string, Cell[][]>;
}

export interface TrackerIssue {
  level: 'error' | 'warn' | 'info';
  text: string;
}

export interface MapRow {
  section: string;
  tab: string;
  label: string;
  key: string;
  account: string;
  kind: string;
  display: string;
  column: string;
  note: string;
}

const MAP_TAB = 'Website';
const txt = (c: Cell) => (c == null ? '' : String(c).trim());
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Google Sheets serial day number (days since 30 Dec 1899) or an ISO string → YYYY-MM-DD. */
export function sheetDate(c: Cell): string | null {
  if (typeof c === 'number' && c > 20000 && c < 80000) {
    const t = new Date(Date.UTC(1899, 11, 30) + Math.round(c) * 86_400_000);
    return t.toISOString().slice(0, 10);
  }
  const s = txt(c);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/** A numeric cell; '' / '-' / text → null. */
export function sheetNum(c: Cell): number | null {
  if (typeof c === 'number' && Number.isFinite(c)) return c;
  if (typeof c === 'boolean') return null;
  const s = txt(c);
  if (s === '' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Value as the site stores it: percentages as 15 (not 0.15). */
const asKind = (v: number, kind: string) => (kind === 'pct' ? pct100(v) : v);
/** 0.15 → 15 without float noise (0.15 * 100 is 15.000000000000002) */
const pct100 = (v: number) => Math.round(v * 100 * 1e9) / 1e9;

export function readMap(raw: TrackerRaw, issues: TrackerIssue[]): MapRow[] {
  const rows = raw.tabs[MAP_TAB];
  if (!rows) {
    issues.push({ level: 'error', text: `The tracker has no "${MAP_TAB}" tab, so the site can't tell which rows to read.` });
    return [];
  }
  const h = rows.findIndex((r) => norm(txt(r?.[0])) === 'section');
  if (h < 0) {
    issues.push({ level: 'error', text: `The "${MAP_TAB}" tab has no header row starting with "Section".` });
    return [];
  }
  return rows
    .slice(h + 1)
    .map((r) => ({
      section: norm(txt(r?.[0])),
      tab: txt(r?.[1]),
      label: txt(r?.[2]),
      key: txt(r?.[3]),
      account: txt(r?.[4]),
      kind: norm(txt(r?.[5])),
      display: txt(r?.[6]),
      column: txt(r?.[7]),
      note: txt(r?.[8]),
    }))
    .filter((r) => r.section && r.tab && r.label && r.key);
}

/** Row index of `label` in column A of a tab (case- and space-insensitive). */
function findRow(rows: Cell[][] | undefined, label: string): number {
  if (!rows) return -1;
  const l = norm(label);
  return rows.findIndex((r) => norm(txt(r?.[0])) === l);
}

export interface Holding {
  row: number;
  account: string;
  accountName: string;
  name: string;
  ticker: string | null;
  isin: string | null;
  cls: string;
  units: number | null;
  price: number | null;
  value: number | null;
  avgCost: number | null;
  costBasis: number | null;
  ter: number | null;
  note: string;
}

export interface TrackerData {
  dates: string[];
  latest: string;
  lines: { key: string; account: string; bucket: Bucket; display: string; values: (number | null)[] }[];
  values: Record<string, (number | null)[]>;
  prices: Record<string, { currency: string; values: (number | null)[] }>;
  flows: Record<string, (Cell | null)[]>;
  checks: Record<string, { values: (number | null)[]; account: string }>;
  settings: Record<string, { value: number | string; account: string; note: string }>;
  holdings: Holding[] | null;
  holdingsDate: string | null;
  actions: Finance['actions'] | null;
  milestones: Finance['milestones'] | null;
  stakes: Stake[] | null;
  /** labels of numeric Input rows the map doesn't read */
  unread: string[];
}

/** Reads every mapped row; problems go to `issues` (nothing throws on a malformed sheet). */
export function readTracker(raw: TrackerRaw, issues: TrackerIssue[] = []): TrackerData | null {
  const map = readMap(raw, issues);
  if (!map.length) return null;
  const tab = (name: string) => {
    const t = raw.tabs[name];
    if (!t) issues.push({ level: 'warn', text: `Tab "${name}" (named on the ${MAP_TAB} tab) is missing.` });
    return t;
  };
  const by = (section: string) => map.filter((r) => r.section === section);

  // Snapshot dates: the dated cells of the Input 'dates' row
  const dm = by('dates').find((r) => r.column.toLowerCase().startsWith('every'));
  if (!dm) {
    issues.push({ level: 'error', text: `The ${MAP_TAB} tab has no 'dates' row for the snapshot dates.` });
    return null;
  }
  const inputName = dm.tab;
  const input = tab(inputName);
  const dr = findRow(input, dm.label);
  if (!input || dr < 0) {
    issues.push({ level: 'error', text: `Row "${dm.label}" not found on ${inputName}.` });
    return null;
  }
  const cols: number[] = [];
  const dates: string[] = [];
  (input[dr] ?? []).forEach((c, i) => {
    const iso = i > 0 ? sheetDate(c) : null;
    if (iso) {
      cols.push(i);
      dates.push(iso);
    }
  });
  if (!dates.length) {
    issues.push({ level: 'error', text: `No dates in row "${dm.label}" on ${inputName}.` });
    return null;
  }
  for (let i = 1; i < dates.length; i++)
    if (dates[i] <= dates[i - 1]) issues.push({ level: 'warn', text: `${inputName}: snapshot dates are not in order (${dates[i - 1]}, then ${dates[i]}).` });
  const latest = [...dates].sort().pop() as string;
  const latestCol = cols[dates.indexOf(latest)];

  const used = new Set<number>([dr]);
  const series = (r: MapRow): (number | null)[] | null => {
    const rows = r.tab === inputName ? input : tab(r.tab);
    const i = findRow(rows, r.label);
    if (i < 0) {
      issues.push({ level: 'warn', text: `Row "${r.label}" not found on ${r.tab} (${r.section} ${r.key}).` });
      return null;
    }
    if (r.tab === inputName) used.add(i);
    const row = rows![i] ?? [];
    if (r.tab === inputName) return cols.map((c) => sheetNum(row[c]));
    // other tabs: the column named by its header (searched above the row) or a letter
    const ci = colIndex(rows!, i, r.column);
    if (ci < 0) {
      issues.push({ level: 'warn', text: `Column "${r.column}" not found on ${r.tab} for "${r.label}".` });
      return null;
    }
    const v = sheetNum(row[ci]);
    return cols.map((c) => (c === latestCol ? v : null));
  };
  const at = (xs: (number | null)[], kind: string) => xs.map((x) => (x == null ? null : asKind(x, kind)));

  const lines: TrackerData['lines'] = [];
  for (const r of by('line')) {
    const s = series(r);
    if (!s) continue;
    const bucket = BUCKETS.find((b) => b.toLowerCase() === r.kind) ?? null;
    if (!bucket) {
      issues.push({ level: 'warn', text: `Line ${r.key}: bucket "${r.kind}" is not one of ${BUCKETS.join(', ')}.` });
      continue;
    }
    lines.push({ key: r.key, account: r.account || 'other', bucket, display: r.display, values: s });
  }
  const values: TrackerData['values'] = {};
  for (const r of by('value')) {
    const s = series(r);
    if (s) values[r.key] = at(s, r.kind);
  }
  const prices: TrackerData['prices'] = {};
  for (const r of by('price')) {
    const s = series(r);
    if (s) prices[r.key] = { currency: r.kind.toUpperCase() || 'EUR', values: s };
  }
  const flows: TrackerData['flows'] = {};
  for (const r of by('flow')) {
    const i = findRow(input, r.label);
    if (i < 0) {
      issues.push({ level: 'warn', text: `Row "${r.label}" not found on ${inputName} (flow ${r.key}).` });
      continue;
    }
    used.add(i);
    flows[r.key] = cols.map((c) => {
      const v = input[i]?.[c];
      return r.kind === 'text' ? txt(v) || null : sheetNum(v);
    });
  }
  const checks: TrackerData['checks'] = {};
  for (const r of by('check')) {
    const s = series(r);
    if (s) checks[r.key] = { values: at(s, r.kind), account: r.account };
  }

  // Settings: a single value next to the label (column B by default)
  const settings: TrackerData['settings'] = {};
  for (const r of by('setting')) {
    const rows = tab(r.tab);
    const i = findRow(rows, r.label);
    if (i < 0) {
      issues.push({ level: 'warn', text: `Setting "${r.label}" not found on ${r.tab}.` });
      continue;
    }
    const ci = /^[A-Z]$/.test(r.column) ? r.column.charCodeAt(0) - 65 : 1;
    const cell = rows![i]?.[ci];
    const noteCell = rows![i]?.[ci + 1];
    if (r.kind === 'date') {
      const iso = sheetDate(cell);
      if (iso) settings[r.key] = { value: iso, account: r.account, note: txt(noteCell) };
      else if (txt(cell)) issues.push({ level: 'warn', text: `Setting "${r.label}" is not a date.` });
      continue;
    }
    const v = sheetNum(cell);
    if (v == null) {
      if (txt(cell)) issues.push({ level: 'warn', text: `Setting "${r.label}" is not a number ("${txt(cell)}").` });
      continue;
    }
    settings[r.key] = { value: asKind(v, r.kind), account: r.account, note: txt(noteCell) };
  }

  const hold = readHoldings(raw, map, issues);
  const actions = readActions(raw, map, issues);
  const milestones = readMilestones(raw, map, issues);
  const stakes = readStakes(raw, map, issues);
  if (hold && hold.date && hold.date !== latest)
    issues.push({ level: 'warn', text: `Holdings is at ${hold.date} but the latest Input date is ${latest}: the liquid portfolio and the net worth are from different dates.` });

  // Numeric Input rows the map doesn't read (informational)
  const unread: string[] = [];
  input.forEach((r, i) => {
    if (used.has(i) || !txt(r?.[0])) return;
    if (sheetNum(r?.[latestCol]) != null) unread.push(txt(r?.[0]));
  });

  return { dates, latest, lines, values, prices, flows, checks, settings, holdings: hold?.rows ?? null, holdingsDate: hold?.date ?? null, actions, milestones, stakes, unread };
}

/** Column index from a letter ("B") or a header text found in a row above `row`. */
function colIndex(rows: Cell[][], row: number, column: string): number {
  if (/^[A-Z]$/.test(column)) return column.charCodeAt(0) - 65;
  const h = norm(column);
  for (let i = row - 1; i >= 0; i--) {
    const j = (rows[i] ?? []).findIndex((c) => norm(txt(c)) === h);
    if (j >= 0) return j;
  }
  return -1;
}

/** Header row of a table tab: the first row containing every mapped column header. Returns key → column index. */
function tableHeader(rows: Cell[][], cols: MapRow[]): { row: number; idx: Record<string, number> } | null {
  for (let i = 0; i < rows.length; i++) {
    const r = (rows[i] ?? []).map((c) => norm(txt(c)));
    const idx: Record<string, number> = {};
    for (const c of cols) {
      const j = r.indexOf(norm(c.label));
      if (j >= 0) idx[c.key] = j;
    }
    if (Object.keys(idx).length >= Math.min(cols.length, 2) && Object.keys(idx).length >= cols.length * 0.6) return { row: i, idx };
  }
  return null;
}

function readHoldings(raw: TrackerRaw, map: MapRow[], issues: TrackerIssue[]) {
  const cols = map.filter((r) => r.section === 'column' && r.tab === 'Holdings');
  if (!cols.length) return null;
  const rows = raw.tabs['Holdings'];
  if (!rows) {
    issues.push({ level: 'warn', text: 'Tab "Holdings" is missing: the liquid portfolio keeps the saved positions.' });
    return null;
  }
  const h = tableHeader(rows, cols);
  if (!h || h.idx.account == null || h.idx.value == null) {
    issues.push({ level: 'warn', text: 'Holdings: header row (Account … Value) not found.' });
    return null;
  }
  const dm = map.find((r) => r.section === 'dates' && r.tab === 'Holdings');
  const dRow = dm ? findRow(rows, dm.label) : -1;
  const date = dRow >= 0 ? sheetDate(rows[dRow]?.[/^[A-Z]$/.test(dm!.column) ? dm!.column.charCodeAt(0) - 65 : 1]) : null;
  const end = map.find((r) => r.section === 'end' && r.tab === 'Holdings');
  const acctMap = new Map(map.filter((r) => r.section === 'account' && r.tab === 'Holdings').map((r) => [norm(r.label), r]));
  const out: Holding[] = [];
  const get = (r: Cell[], k: string) => (h.idx[k] != null ? r[h.idx[k]] : undefined);
  for (let i = h.row + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const acct = txt(get(r, 'account'));
    if (end && norm(acct) === norm(end.label)) break;
    if (!acct) continue;
    const m = acctMap.get(norm(acct));
    if (!m) issues.push({ level: 'warn', text: `Holdings row ${i + 1}: account "${acct}" is not on the ${MAP_TAB} tab; add an 'account' row for it.` });
    const id = m?.key ?? slug(acct);
    out.push({
      row: i + 1,
      account: id,
      accountName: m?.display || acct,
      name: txt(get(r, 'name')),
      ticker: txt(get(r, 'ticker')) || null,
      isin: txt(get(r, 'isin')) || null,
      cls: norm(txt(get(r, 'class'))),
      units: sheetNum(get(r, 'units')),
      price: sheetNum(get(r, 'price')),
      value: sheetNum(get(r, 'value')),
      avgCost: sheetNum(get(r, 'avgCost')),
      costBasis: sheetNum(get(r, 'costBasis')),
      ter: ((v) => (v == null ? null : pct100(v)))(sheetNum(get(r, 'ter'))),
      note: txt(get(r, 'note')),
    });
  }
  return { rows: out, date };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'other';

function readActions(raw: TrackerRaw, map: MapRow[], issues: TrackerIssue[]): Finance['actions'] | null {
  const cols = map.filter((r) => r.section === 'column' && r.tab === 'Actions');
  const rows = cols.length ? raw.tabs['Actions'] : undefined;
  if (!rows) return null;
  const h = tableHeader(rows, cols);
  if (!h || h.idx.id == null || h.idx.title == null) {
    issues.push({ level: 'warn', text: 'Actions: header row (ID, Action …) not found; the saved actions are kept.' });
    return null;
  }
  const TYPES = ['recommendation', 'decision', 'check', 'data'] as const;
  const out: Finance['actions'] = [];
  for (let i = h.row + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const g = (k: string) => (h.idx[k] != null ? r[h.idx[k]] : undefined);
    const id = txt(g('id'));
    const title = txt(g('title'));
    if (!id || !title) continue;
    const type = norm(txt(g('type'))) as (typeof TYPES)[number];
    if (!TYPES.includes(type)) {
      issues.push({ level: 'warn', text: `Actions ${id}: type "${txt(g('type'))}" is not one of ${TYPES.join(', ')}; row skipped.` });
      continue;
    }
    const dueCell = g('due');
    const due = sheetDate(dueCell);
    if (!due && txt(dueCell)) issues.push({ level: 'warn', text: `Actions ${id}: due "${txt(dueCell)}" is not a date.` });
    const why = txt(g('why'));
    out.push({ id, title, type, owner: txt(g('owner')), due, status: norm(txt(g('status'))) || 'open', ...(why ? { why } : {}) });
  }
  return out;
}

function readMilestones(raw: TrackerRaw, map: MapRow[], issues: TrackerIssue[]): Finance['milestones'] | null {
  const cols = map.filter((r) => r.section === 'column' && r.tab === 'Milestones');
  const rows = cols.length ? raw.tabs['Milestones'] : undefined;
  if (!rows) return null;
  const h = tableHeader(rows, cols);
  if (!h || h.idx.date == null || h.idx.label == null) {
    issues.push({ level: 'warn', text: 'Milestones: header row (Date, Milestone) not found; the saved milestones are kept.' });
    return null;
  }
  const out: Finance['milestones'] = [];
  for (let i = h.row + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const label = txt(r[h.idx.label]);
    if (!label) continue;
    const date = sheetDate(r[h.idx.date]);
    if (!date) {
      issues.push({ level: 'warn', text: `Milestones row ${i + 1}: "${txt(r[h.idx.date])}" is not a date.` });
      continue;
    }
    out.push({ date, label });
  }
  return out;
}

/**
 * Private stakes, single stocks and employer equity: one row per holding on the tab named by the map's 'stake'
 * rows (column headers), plus its deal terms on the tab named by the 'term' rows (one row per term, linked by key).
 * New holdings are new rows: no code or map change.
 */
export function readStakes(raw: TrackerRaw, map: MapRow[], issues: TrackerIssue[]): Stake[] | null {
  const cols = map.filter((r) => r.section === 'stake');
  if (!cols.length) return null;
  const tabName = cols[0].tab;
  const rows = raw.tabs[tabName];
  if (!rows) {
    issues.push({ level: 'warn', text: `Tab "${tabName}" (stakes and single stocks) is missing.` });
    return null;
  }
  const h = tableHeader(rows, cols);
  if (!h || h.idx.id == null || h.idx.name == null) {
    issues.push({ level: 'warn', text: `${tabName}: header row (Key, Name …) not found.` });
    return null;
  }
  const out: Stake[] = [];
  const seen = new Set<string>();
  for (let i = h.row + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const g = (k: string) => (h.idx[k] != null ? r[h.idx[k]] : undefined);
    const id = txt(g('id'));
    const name = txt(g('name'));
    if (!id || !name) continue;
    if (seen.has(id)) {
      issues.push({ level: 'warn', text: `${tabName} row ${i + 1}: key "${id}" is used twice; row skipped.` });
      continue;
    }
    seen.add(id);
    const opt = (k: string) => txt(g(k)) || undefined;
    const money = (k: string) => {
      const c = g(k);
      const v = sheetNum(c);
      if (v == null && txt(c) && txt(c) !== '-') issues.push({ level: 'warn', text: `${tabName} ${id}: "${txt(c)}" is not a number.` });
      return v;
    };
    const nextCell = g('nextDate');
    const nextEventDate = sheetDate(nextCell);
    if (!nextEventDate && txt(nextCell)) issues.push({ level: 'warn', text: `${tabName} ${id}: next event date "${txt(nextCell)}" is not a date.` });
    const prov = norm(txt(g('provisional')));
    out.push({
      id,
      name,
      type: txt(g('type')) || 'Other',
      status: txt(g('status')),
      ...(opt('holding') ? { holding: opt('holding') } : {}),
      since: sheetDate(g('since')) ?? (txt(g('since')) || null),
      valueEUR: money('value'),
      ...(opt('valueBasis') ? { valueBasis: opt('valueBasis') } : {}),
      upsideEUR: money('upside'),
      ...(opt('upsideBasis') ? { upsideBasis: opt('upsideBasis') } : {}),
      costBasisEUR: money('costBasis'),
      ...(opt('nextEvent') ? { nextEvent: opt('nextEvent') } : {}),
      nextEventDate,
      ...(opt('tax') ? { tax: opt('tax') } : {}),
      ...(opt('liquidity') ? { liquidity: opt('liquidity') } : {}),
      ...(opt('risks') ? { risks: opt('risks') } : {}),
      provisional: prov === 'yes' || prov === 'true' || prov === 'y',
      src: txt(g('src')) || `sheet: ${tabName}`,
      terms: [],
    });
  }

  const tcols = map.filter((r) => r.section === 'term');
  const trows = tcols.length ? raw.tabs[tcols[0].tab] : undefined;
  if (tcols.length && !trows) issues.push({ level: 'warn', text: `Tab "${tcols[0].tab}" (deal terms) is missing.` });
  if (trows) {
    const th = tableHeader(trows, tcols);
    if (!th || th.idx.stake == null || th.idx.detail == null) issues.push({ level: 'warn', text: `${tcols[0].tab}: header row (Key, Topic, Detail) not found.` });
    else
      for (let i = th.row + 1; i < trows.length; i++) {
        const r = trows[i] ?? [];
        const g = (k: string) => (th.idx[k] != null ? txt(r[th.idx[k]]) : '');
        const key = g('stake');
        const detail = g('detail');
        if (!key || !detail) continue;
        const s = out.find((x) => x.id === key);
        if (!s) {
          issues.push({ level: 'warn', text: `${tcols[0].tab} row ${i + 1}: key "${key}" is not on ${tabName}.` });
          continue;
        }
        s.terms!.push({ topic: g('topic'), detail, ...(g('src') ? { src: g('src') } : {}) });
      }
  }
  return out;
}

const same = (a: number | undefined | null, b: number) => a != null && Math.abs(a - b) < 1e-9;

/**
 * Overlays the tracker on the base data. Snapshots, the liquid portfolio, settings, actions and milestones
 * come from the tracker; everything it doesn't hold (income, tax, forecast assumptions, realised sales…) stays.
 * The tracker's own totals become the reconciliation anchors, so the Data page checks its formulas against
 * the site's sums. Settings keep their stored provenance when the tracker's value is unchanged.
 */
export function applyTracker(base: Finance, raw: TrackerRaw): { d: Finance; issues: TrackerIssue[]; t: TrackerData | null } {
  const issues: TrackerIssue[] = [];
  const t = readTracker(raw, issues);
  if (!t || issues.some((i) => i.level === 'error')) return { d: base, issues, t };
  const d = structuredClone(base) as Finance;
  const title = raw.title ?? d.settings.tracker?.title ?? 'Net Worth Tracker';
  const srcAt = (date: string) => `sheet: ${title}, ${date}`;
  const L = t.dates.indexOf(t.latest);
  const latestOf = (xs: (number | null)[] | undefined) => (xs ? xs[L] : null);

  // Net-worth snapshots: every dated column; earlier saved snapshots stay
  const cat = d.netWorth.lineCatalog;
  for (const l of t.lines) {
    if (!cat[l.key]) {
      if (!l.values.some((v) => v)) continue; // an all-zero new line adds nothing
      cat[l.key] = { label: l.display || l.key, account: l.account, bucket: l.bucket };
    } else if (l.display) cat[l.key] = { ...cat[l.key], label: l.display, account: l.account, bucket: l.bucket };
  }
  const first = [...t.dates].sort()[0];
  const kept = d.netWorth.snapshots.filter((s) => s.date < first);
  const snaps = t.dates.map((date, i) => {
    const values: Record<string, number> = {};
    for (const l of t.lines) {
      const v = l.values[i];
      if (v != null && cat[l.key]) values[l.key] = v;
    }
    const flows: Record<string, number> = {};
    for (const [k, xs] of Object.entries(t.flows)) if (typeof xs[i] === 'number') flows[k] = xs[i] as number;
    const prices: Record<string, number> = {};
    for (const [k, p] of Object.entries(t.prices)) if (p.values[i] != null) prices[k] = p.values[i] as number;
    const note = t.flows.note?.[i];
    const nw = t.checks.nw?.values[i];
    return {
      date,
      src: srcAt(date),
      values,
      ...(nw != null ? { expectedTotal: nw } : {}),
      ...(typeof note === 'string' && note ? { note } : {}),
      ...(Object.keys(flows).length ? { flows } : {}),
      ...(Object.keys(prices).length ? { prices } : {}),
    };
  });
  // a saved snapshot the tracker restates: say by how much, line by line
  for (const s of snaps) {
    const old = base.netWorth.snapshots.find((x) => x.date === s.date);
    if (!old) continue;
    const tot = (v: Record<string, number>) => Object.values(v).reduce((a, b) => a + b, 0);
    const diff = tot(s.values) - tot(old.values);
    if (Math.abs(diff) < 1) continue;
    const lines = [...new Set([...Object.keys(old.values), ...Object.keys(s.values)])]
      .map((k) => [k, (s.values[k] ?? 0) - (old.values[k] ?? 0)] as const)
      .filter(([, x]) => Math.abs(x) >= 1)
      .map(([k, x]) => `${cat[k]?.label ?? k} ${x > 0 ? '+' : ''}${Math.round(x)}`);
    issues.push({ level: 'info', text: `${s.date}: the tracker restates the saved snapshot by ${diff > 0 ? '+' : ''}${Math.round(diff)} EUR (${lines.join('; ')}). The tracker's figures are used.` });
  }
  d.netWorth.snapshots = [...kept, ...snaps];
  d.meta.asOf = t.latest;

  // Liquid portfolio from Holdings
  if (t.holdings) {
    const oldPos = base.liquidPortfolio.positions;
    const oldCash = base.liquidPortfolio.cash;
    const usedCash = new Set<number>();
    const positions: Position[] = [];
    const cash: CashLine[] = [];
    const accts = new Set(d.accounts.map((a) => a.id));
    for (const h of t.holdings) {
      if (!accts.has(h.account)) {
        d.accounts.push({ id: h.account, name: h.accountName, institution: h.accountName, country: '', regime: '', regimeSrc: 'sheet', notes: 'Added from the tracker' });
        accts.add(h.account);
      }
      const value = h.value ?? 0;
      if (h.cls === 'cash') {
        if (!value) continue;
        const pos = h.name.toLowerCase();
        let j = oldCash.findIndex((c, k) => !usedCash.has(k) && c.account === h.account && c.label.toLowerCase().includes(pos));
        if (j < 0) {
          const same = oldCash.map((c, k) => (c.account === h.account && !usedCash.has(k) ? k : -1)).filter((k) => k >= 0);
          if (same.length === 1) j = same[0];
        }
        if (j >= 0) usedCash.add(j);
        const old = j >= 0 ? oldCash[j] : undefined;
        const rate = t.settings[`cashRate:${h.account}`]?.value;
        cash.push({
          account: h.account,
          label: old?.label ?? (pos === 'cash' ? `${h.accountName} cash` : `${h.accountName} ${h.name}`),
          valueEUR: value,
          ...(typeof rate === 'number' ? { ratePct: rate } : old?.ratePct != null ? { ratePct: old.ratePct } : {}),
          src: srcAt(t.holdingsDate ?? t.latest),
          ...(h.note || old?.note ? { note: h.note || old?.note } : {}),
        });
        continue;
      }
      if (!value && !h.units) continue;
      const match =
        oldPos.find((p) => p.account === h.account && h.isin && p.isin === h.isin) ??
        oldPos.find((p) => p.account === h.account && h.ticker && p.ticker === h.ticker) ??
        oldPos.find((p) => (h.isin && p.isin === h.isin) || (h.ticker && p.ticker === h.ticker));
      const cls = h.cls === 'equity' || h.cls === 'bonds' || h.cls === 'other' ? h.cls : null;
      if (!cls && match?.assetClass !== 'multi') issues.push({ level: 'warn', text: `Holdings row ${h.row}: asset class "${h.cls}" should be Equity, Bonds, Other or Cash.` });
      const priceCcy = h.ticker ? t.prices[h.ticker]?.currency : undefined;
      const p: Position = {
        ...(match ? stripPositionFigures(match) : {}),
        account: h.account,
        ticker: match ? (match.ticker ?? null) : h.ticker,
        name: match?.name ?? h.name,
        ...(h.isin ? { isin: h.isin } : {}),
        assetClass: match?.assetClass === 'multi' ? 'multi' : (cls ?? 'other'),
        units: h.units,
        price: h.price,
        currency: match?.currency ?? priceCcy ?? 'EUR',
        valueEUR: value,
        avgCostEUR: h.avgCost,
        costBasisEUR: h.costBasis,
        terPct: h.ter ?? match?.terPct ?? null,
        src: srcAt(t.holdingsDate ?? t.latest),
        ...(h.note ? { note: h.note } : {}),
      };
      positions.push(p);
    }
    d.liquidPortfolio.positions = positions;
    d.liquidPortfolio.cash = cash;
    d.liquidPortfolio.asOf = t.holdingsDate ?? t.latest;
    delete d.liquidPortfolio.asOfNote;
  }

  // Settings (only overwritten when the value differs, so unchanged ones keep their provenance)
  const S = t.settings;
  const num = (k: string) => (typeof S[k]?.value === 'number' ? (S[k].value as number) : null);
  const sheetSrc = `sheet: ${title}`;
  const sl = d.targets.sleeves;
  for (const c of ['equity', 'bonds', 'other'] as const) {
    const v = num(`target:${c}`);
    if (v != null) sl[c].pct = v;
  }
  for (const c of ['equity', 'bonds'] as const) {
    const ks = Object.keys(S).filter((k) => k.startsWith(`sleeve:${c}:`));
    if (ks.length) sl[c].split = Object.fromEntries(ks.map((k) => [k.split(':')[2], S[k].value as number]));
  }
  const buf = num('cashBuffer');
  if (buf != null) d.targets.cashBufferEUR = d.settings.cashBufferEUR = buf;
  const rules = d.targets.rules ?? { minOrderEUR: 0, text: '', src: sheetSrc };
  const mo = num('minOrder');
  if (mo != null) rules.minOrderEUR = mo;
  const band = num('bandPp');
  if (band != null) rules.bandPp = band;
  d.targets.rules = rules;
  const ss = num('singleStockMaxPct');
  if (ss != null) d.settings.googMaxShareOfLiquidPct = ss;
  const dep = num('depositCap');
  if (dep != null) d.settings.maxDepositPerBankEUR = dep;
  for (const [k, s] of Object.entries(S)) {
    const [kind, id] = k.split(':');
    if (kind === 'ter' && typeof s.value === 'number') {
      for (const p of d.liquidPortfolio.positions) if (p.ticker === id && !t.holdings) p.terPct = s.value;
      const ins = d.targets.instruments?.[id];
      if (ins && !same(ins.terPct, s.value)) d.targets.instruments![id] = { ...ins, terPct: s.value, src: sheetSrc };
    }
    if (kind === 'pensionFee' && typeof s.value === 'number') d.costs.pensionFeesPct = { ...d.costs.pensionFeesPct, [id]: s.value };
    if (kind === 'pensionEquity' && typeof s.value === 'number') {
      const old = d.targets.pensionLookThrough?.[id];
      const t0 = old ? old.equity + old.bonds : 0;
      if (!old || !same((old.equity / t0) * 100, s.value))
        d.targets.pensionLookThrough = { ...d.targets.pensionLookThrough, [id]: { equity: s.value, bonds: 100 - s.value, src: sheetSrc, ...(s.note ? { note: s.note } : {}) } };
    }
  }
  const st = { equityPct: num('stress:equity'), bondsPct: num('stress:bonds'), otherPct: num('stress:other') };
  if (st.equityPct != null && st.bondsPct != null && st.otherPct != null) d.settings.stress = { ...(st as { equityPct: number; bondsPct: number; otherPct: number }), src: sheetSrc };
  const sv = d.forecastAssumptions.annualNetSavingsEUR;
  for (const c of ['low', 'base', 'high'] as const) {
    const v = num(`savings:${c}`);
    if (v != null && !same(sv[c], v)) {
      sv[c] = v;
      sv.src = `${sheetSrc} (Settings)`;
    }
  }
  const M = d.home.mortgage;
  const rate = num('mortgageRate');
  if (rate != null && !same(M.tanPct, rate)) M.tanPct = rate;
  const inst = num('mortgageInstalment');
  if (inst != null && !same(M.instalmentEUR, inst)) M.instalmentEUR = inst;

  // Values at the latest date: reserve, FX, home value, mortgage balance
  const reserve = latestOf(t.values.cashReserve);
  if (t.values.cashReserve) {
    if (reserve && reserve > 0) {
      const old = d.targets.cashReserve;
      const review = S.cashReserveReviewBy?.value;
      d.targets.cashReserve = {
        ...(old ?? { text: 'Cash held aside on top of the buffer (tracker).', date: t.latest, src: sheetSrc }),
        amountEUR: reserve,
        ...(typeof review === 'string' ? { reviewBy: review } : {}),
      };
    } else delete d.targets.cashReserve;
  }
  const fx = latestOf(t.values.usdPerEur);
  if (fx != null && !same(d.settings.fxUsdPerEur.value, fx)) d.settings.fxUsdPerEur = { value: fx, src: `sourced: ${title}, ${t.latest}`, note: 'USD per EUR' };
  const hv = latestOf(t.values.homeValue);
  if (hv != null && !same(d.home.valueEstimateEUR, hv)) {
    d.home.valueEstimateEUR = hv;
    d.home.valueEstimateSrc = `${sheetSrc}, ${t.latest}`;
  }
  const mb = latestOf(t.values.mortgageBalance);
  if (mb != null && !same(M.balanceEUR, mb)) {
    // instalments left: the point of the stored schedule closest to the new balance
    const rows = amortisation(M.balanceEUR, M.tanPct, M.remainingInstalments);
    let k = 0;
    rows.forEach((r, i) => {
      if (Math.abs(r.balance - mb) < Math.abs(rows[k].balance - mb)) k = i;
    });
    const paid = mb < M.balanceEUR ? k + 1 : 0;
    M.anchorsForBalanceEUR ??= M.balanceEUR;
    M.balanceEUR = mb;
    if (paid > 0 && paid < M.remainingInstalments) {
      M.remainingInstalments -= paid;
      M.nextInstalmentMonth = addMonths(M.nextInstalmentMonth, paid);
    }
    M.balanceDate = t.latest.slice(0, 7);
    M.src = `${sheetSrc}, ${t.latest}`;
  }

  // Anchors: the tracker's own totals
  const c = (k: string) => latestOf(t.checks[k]?.values);
  const snap = snaps[L];
  const recv = Object.entries(snap.values).filter(([k]) => cat[k]?.bucket === 'receivable').reduce((a, [, v]) => a + v, 0);
  const houseLine = Object.entries(snap.values).filter(([k]) => cat[k]?.bucket === 'realEstate').reduce((a, [, v]) => a + v, 0);
  const E = d.liquidPortfolio.expected;
  d.liquidPortfolio.expected = {
    note: `${title}, ${t.latest}: the tracker's own totals`,
    total: c('liquid') ?? undefined,
    equity: c('etfEquity') ?? undefined,
    bonds: c('etfBonds') ?? undefined,
    other: c('otherAll') != null ? (c('otherAll') as number) - recv : undefined,
    cash: c('cash') ?? undefined,
    ...(E.ingLookThrough ? { ingLookThrough: E.ingLookThrough } : {}),
  };
  const ST: Record<string, number> = Object.fromEntries(Object.entries(base.liquidPortfolio.statementTotals).filter(([k]) => k.endsWith('_mmc')));
  for (const [k, ch] of Object.entries(t.checks)) if (k.startsWith('acct:') && ch.values[L] != null) ST[k.slice(5)] = ch.values[L] as number;
  d.liquidPortfolio.statementTotals = ST;
  d.liquidPortfolio.sheetVsStatement = [];
  const gaps = { equity: c('gap:equity'), bonds: c('gap:bonds'), other: c('gap:other'), cash: c('gap:cash') };
  if (Object.values(gaps).every((v) => v != null)) d.targets.expectedGaps = gaps as { equity: number; bonds: number; other: number; cash: number };
  else delete d.targets.expectedGaps;
  if (hv != null && mb != null && c('nw') != null)
    d.netWorth.marketValueBasis = { homeValueEstimate: hv, mortgageBalance: mb, homeEquity: houseLine, netWorth: c('nw') as number, src: `${sheetSrc}, ${t.latest}` };
  const tr: Record<string, number> = {};
  for (const k of ['pool', 'pension', 'otherAll', 'cashAbove', 'fundCosts']) if (c(k) != null) tr[k] = c(k) as number;
  const inv = c('investable');
  const pe = c('penEquity');
  const pb = c('penBonds');
  const ssPct = c('singleStockPct');
  d.verifyAnchors = {
    src: `${title}, ${t.latest}: the tracker's own totals`,
    ...(base.verifyAnchors?.rsu ? { rsu: base.verifyAnchors.rsu } : {}),
    ...(inv != null && pe != null && pb != null ? { wholeWealth: { investable: inv, pensionEquity: pe, pensionBonds: pb } } : {}),
    ...(ssPct != null ? { singleStock: { shareOfLiquidPct: ssPct } } : {}),
    tracker: tr,
  };
  delete d.costs.etfTerAnnualEUR;
  delete d.costs.bolloIvafeEstimateEUR.total;

  if (t.actions?.length) d.actions = t.actions;
  if (t.milestones?.length) d.milestones = t.milestones;
  if (t.stakes?.length) d.stakes = t.stakes;
  d.settings.tracker = { ...d.settings.tracker, sheetId: raw.sheetId, title };
  if (t.unread.length) issues.push({ level: 'info', text: `Input rows not read by the site (calculated or informational): ${t.unread.join('; ')}.` });
  d.meta.source = { kind: 'tracker', title, sheetDate: t.latest, fetchedAt: raw.fetchedAt, issues: issues.filter((i) => i.level !== 'info').length };

  try {
    return { d: parseFinance(d), issues, t };
  } catch (e) {
    issues.push({ level: 'error', text: `The merged data doesn't fit the site's schema: ${(e as Error).message.slice(0, 400)}` });
    return { d: base, issues, t };
  }
}

/** A matched saved position without its date-specific figures (they come from the tracker). */
function stripPositionFigures(p: Position): Partial<Position> {
  const { units: _u, price: _p, valueEUR: _v, avgCostEUR: _a, costBasisEUR: _c, unrealisedEUR: _r, src: _s, note: _n, ...rest } = p;
  return rest;
}

function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
