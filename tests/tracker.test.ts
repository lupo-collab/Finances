// The tracker parser and merge, on a synthetic sheet (invented numbers only).
import { describe, expect, it } from 'vitest';
import { syntheticFinance } from './fixtures/synthetic';
import { applyTracker, readTracker, sheetDate, sheetNum, type Cell, type TrackerRaw } from '../src/lib/tracker';
import { runChecks } from '../src/lib/checks';
import { buildModel } from '../src/lib/model';

const serial = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000;
};
const D1 = '2030-06-30';
const D2 = '2030-07-31';
const row = (label: string, a: Cell, b: Cell): Cell[] => [label, '', '', '', a, b];

function syntheticRaw(): TrackerRaw {
  const map: Cell[][] = [
    ['How the site reads this sheet'],
    [],
    ['Section', 'Tab', 'Row label', 'Key', 'Account', 'Bucket or kind', 'Display name', 'Column', 'Note'],
    ['dates', 'Input', 'Snapshot date', 'dates', '', 'date', '', 'every dated column'],
    ['dates', 'Holdings', 'Snapshot date', 'dates', '', 'date', '', 'B'],
    ['line', 'Input', 'A total', 'a_inv', 'a', 'invested', 'A invested', 'every dated column'],
    ['line', 'Input', 'B cash', 'b_cash', 'b', 'cash', 'B cash', 'every dated column'],
    ['line', 'Input', 'Pension', 'pen', 'p', 'pension', 'Pension', 'every dated column'],
    ['line', 'Input', 'House equity', 'house', 'home', 'realEstate', 'House', 'every dated column'],
    ['line', 'Input', 'New thing', 'c_new', 'c', 'invested', 'New thing', 'every dated column'],
    ['value', 'Input', 'House value', 'homeValue', 'home', 'eur', '', 'every dated column'],
    ['value', 'Input', 'Mortgage', 'mortgageBalance', 'home', 'eur', '', 'every dated column'],
    ['value', 'Input', 'Reserve', 'cashReserve', '', 'eur', '', 'latest'],
    ['price', 'Input', 'EQ1 price', 'EQ1', '', 'EUR', '', 'every dated column'],
    ['flow', 'Input', 'Net pay', 'netPay', '', 'eur', '', 'every dated column'],
    ['flow', 'Input', 'Notes', 'note', '', 'text', '', 'every dated column'],
    ['check', 'Input', 'Net worth', 'nw', '', 'eur', '', 'every dated column'],
    ['check', 'Input', 'Liquid', 'liquid', '', 'eur', '', 'latest'],
    ['check', 'Input', 'A total', 'acct:a', 'a', 'eur', '', 'latest'],
    ['check', 'Input', 'Equity ETFs', 'etfEquity', '', 'eur', '', 'latest'],
    ['check', 'Input', 'Bond ETFs', 'etfBonds', '', 'eur', '', 'latest'],
    ['check', 'Input', 'Other', 'otherAll', '', 'eur', '', 'latest'],
    ['check', 'Input', 'Cash', 'cash', '', 'eur', '', 'latest'],
    ['check', 'Input', 'Cash above', 'cashAbove', '', 'eur', '', 'latest'],
    ['setting', 'Settings', 'Equity', 'target:equity', '', 'pct', '', 'B'],
    ['setting', 'Settings', 'Bonds', 'target:bonds', '', 'pct', '', 'B'],
    ['setting', 'Settings', 'Other cap', 'target:other', '', 'pct', '', 'B'],
    ['setting', 'Settings', 'Buffer', 'cashBuffer', '', 'eur', '', 'B'],
    ['setting', 'Settings', 'EQ1 weight', 'sleeve:equity:EQ1', '', 'pct', '', 'B'],
    ['setting', 'Settings', 'Min order', 'minOrder', '', 'eur', '', 'B'],
    ['setting', 'Settings', 'Savings base', 'savings:base', '', 'eur', '', 'B'],
    ['setting', 'Settings', 'Pension equity', 'pensionEquity:p', 'p', 'pct', '', 'B'],
    ['setting', 'Settings', 'Band', 'bandPp', '', 'pct', '', 'B'],
    ['account', 'Holdings', 'Broker A', 'a', '', '', 'Broker A', 'Account'],
    ['account', 'Holdings', 'Bank B', 'b', '', '', 'Bank B', 'Account'],
    ...['Account|account', 'Position|name', 'Ticker|ticker', 'ISIN|isin', 'Asset class|class', 'Units|units', 'Price|price', 'Value (€)|value', 'Avg cost|avgCost', 'Cost basis|costBasis', 'TER|ter'].map((x) => {
      const [l, k] = x.split('|');
      return ['column', 'Holdings', l, k];
    }),
    ['end', 'Holdings', 'Total liquid portfolio', 'end', '', '', '', 'Account'],
    ['column', 'Actions', 'ID', 'id'],
    ['column', 'Actions', 'Action', 'title'],
    ['column', 'Actions', 'Type', 'type'],
    ['column', 'Actions', 'Who', 'owner'],
    ['column', 'Actions', 'Due', 'due'],
    ['column', 'Actions', 'Status', 'status'],
    ['column', 'Milestones', 'Date', 'date'],
    ['column', 'Milestones', 'Milestone', 'label'],
  ];
  // 30 Jun restates the saved snapshot exactly; 31 Jul is new
  const input: Cell[][] = [
    ['Snapshot date', 'Unit', 'Live', 'Notes', serial(D1), serial(D2)],
    row('EQ1 price', 100, 110),
    row('A total', 22000, 18800),
    row('B cash', 6000, 7000),
    row('Pension', 3500, 3600),
    row('House value', 81000, 90000),
    row('Mortgage', 30000, 29000),
    row('House equity', 51000, 61000),
    row('New thing', 0, 500),
    row('Reserve', 0, 2000),
    row('Net pay', '', 3000),
    row('Notes', '', 'July'),
    row('Units of EQ1', 100, 100),
    row('Net worth', 82500, 90900),
    row('Liquid', 28000, 25800),
    row('Equity ETFs', 0, 11000),
    row('Bond ETFs', 0, 4100),
    row('Other', 0, 1200),
    row('Cash', 0, 9500),
    row('Cash above', 0, 6000),
  ];
  const holdings: Cell[][] = [
    ['Holdings'],
    ['Snapshot date', serial(D2)],
    ['Account', 'Position', 'Ticker', 'ISIN', 'Asset class', 'Units', 'Price', 'Value (€)', 'Avg cost', 'Cost basis', 'TER'],
    ['Broker A', 'Equity ETF', 'EQ1', '', 'Equity', 100, 110, 11000, 80, 8000, 0.002],
    ['Broker A', 'Bond ETF', 'BD1', '', 'Bonds', 40, 102.5, 4100, '', '', 0.001],
    ['Broker A', 'Single stock', 'XYZ', '', 'Other', 10, 150, 1200, '', '', ''],
    ['Broker A', 'Cash', '', '', 'Cash', '', '', 2500],
    ['Bank B', 'Cash', '', '', 'Cash', '', '', 7000],
    ['Broker A', 'Sold ETF', 'OLD', '', 'Equity', 0, 50, 0],
    ['Total liquid portfolio', '', '', '', '', '', '', 25800],
    ['Pension', 'Fund', '', '', 'Pension', '', '', 3600],
  ];
  const settings: Cell[][] = [
    ['Settings', 'Value'],
    ['Equity', 0.75],
    ['Bonds', 0.2],
    ['Other cap', 0.05],
    ['Buffer', 1500],
    ['EQ1 weight', 1],
    ['Min order', 100],
    ['Savings base', 2500],
    ['Pension equity', 0.6],
    ['Band', 0.05],
  ];
  return {
    sheetId: 'synthetic',
    title: 'Test tracker',
    fetchedAt: '2030-08-01T10:00:00Z',
    tabs: {
      Website: map,
      Input: input,
      Holdings: holdings,
      Settings: settings,
      Actions: [['Actions'], ['ID', 'Action', 'Type', 'Who', 'Due', 'Status'], ['X1', 'Do a thing', 'check', 'Me', serial('2030-09-30'), 'Open'], ['X2', 'Bad type', 'wish', 'Me', '', 'open']],
      Milestones: [['Date', 'Milestone'], [serial('2031-01-01'), 'New job']],
    },
  };
}

describe('tracker cells', () => {
  it('reads serial dates, ISO dates and numbers', () => {
    expect(sheetDate(serial('2030-07-31'))).toBe('2030-07-31');
    expect(sheetDate('2030-07-31')).toBe('2030-07-31');
    expect(sheetDate('31/07/2030')).toBeNull();
    expect(sheetNum('')).toBeNull();
    expect(sheetNum('-')).toBeNull();
    expect(sheetNum(12.5)).toBe(12.5);
    expect(sheetNum('12.5')).toBe(12.5);
  });
});

describe('applyTracker', () => {
  it('reads dates, lines, holdings and settings from the map', () => {
    const issues: { level: string; text: string }[] = [];
    const t = readTracker(syntheticRaw(), issues as never)!;
    expect(t.dates).toEqual([D1, D2]);
    expect(t.latest).toBe(D2);
    expect(t.holdings?.length).toBe(6);
    expect(t.settings['target:bonds'].value).toBe(20); // no float noise from 0.2 × 100
    expect(t.unread).toEqual(['Units of EQ1']);
    expect(issues.filter((i) => i.level !== 'info').map((i) => i.text)).toEqual([expect.stringContaining('Actions X2')]);
  });

  it('merges onto the base: snapshots, liquid portfolio, targets, reserve, mortgage', () => {
    const base = syntheticFinance();
    const { d, issues } = applyTracker(base, syntheticRaw());
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    // earlier saved snapshots stay, tracker dates replace or add
    expect(d.netWorth.snapshots.map((s) => s.date)).toEqual(['2030-01-02', D1, D2]);
    const last = d.netWorth.snapshots[2];
    expect(last.values).toEqual({ a_inv: 18800, b_cash: 7000, pen: 3600, house: 61000, c_new: 500 });
    expect(last.flows).toEqual({ netPay: 3000 });
    expect(last.note).toBe('July');
    expect(last.prices).toEqual({ EQ1: 110 });
    expect(d.netWorth.lineCatalog.c_new).toEqual({ label: 'New thing', account: 'c', bucket: 'invested' });
    expect(d.meta.asOf).toBe(D2);
    // positions keep their saved metadata; a zero row and the sold multi fund drop out
    const P = d.liquidPortfolio.positions;
    expect(P.map((p) => p.ticker)).toEqual(['EQ1', 'BD1', 'XYZ']);
    expect(P[0]).toMatchObject({ valueEUR: 11000, units: 100, price: 110, avgCostEUR: 80, costBasisEUR: 8000, terPct: 0.2 });
    expect(P[0].unrealisedEUR).toBeUndefined();
    expect(P[2]).toMatchObject({ assetClass: 'other', currency: 'USD', valueEUR: 1200 });
    expect(d.liquidPortfolio.cash.map((c) => [c.label, c.valueEUR])).toEqual([
      ['A cash', 2500],
      ['B cash', 7000],
    ]);
    // settings: bonds 20, equity nominal 75, buffer, min order, band; an unchanged split keeps its provenance
    expect(d.targets.sleeves.bonds.pct).toBe(20);
    expect(d.targets.cashBufferEUR).toBe(1500);
    expect(d.targets.rules?.minOrderEUR).toBe(100);
    expect(d.targets.rules?.bandPp).toBe(5);
    expect(d.targets.pensionLookThrough?.p.src).toBe('statement');
    expect(d.forecastAssumptions.annualNetSavingsEUR.base).toBe(2500);
    expect(d.targets.cashReserve?.amountEUR).toBe(2000);
    // mortgage: 4 instalments paid since the stored balance; the old anchors are skipped
    expect(d.home.mortgage.balanceEUR).toBe(29000);
    expect(d.home.mortgage.remainingInstalments).toBe(116);
    expect(d.home.mortgage.nextInstalmentMonth).toBe('2030-11');
    expect(d.home.mortgage.anchorsForBalanceEUR).toBe(30000);
    // actions: the row with an unknown type is skipped and reported
    expect(d.actions.map((a) => a.id)).toEqual(['X1']);
    expect(d.actions[0]).toMatchObject({ due: '2030-09-30', status: 'open' });
    expect(issues.some((i) => i.text.includes('X2'))).toBe(true);
    expect(d.milestones).toEqual([{ date: '2031-01-01', label: 'New job' }]);
    expect(d.meta.source).toMatchObject({ kind: 'tracker', sheetDate: D2, title: 'Test tracker' });
  });

  it("checks the site's sums against the tracker's own totals", () => {
    const { d } = applyTracker(syntheticFinance(), syntheticRaw());
    const cs = runChecks(d);
    expect(cs.filter((c) => c.status === 'fail')).toEqual([]);
    const by = (id: string) => cs.find((c) => c.id === id)?.status;
    expect(by(`nw-${D2}`)).toBe('pass');
    expect(by('liq-total')).toBe('pass');
    expect(by('stmt-a')).toBe('pass');
    expect(by('tracker-cashAbove')).toBe('pass');
    expect(by('mort-anchors')).toBe('skip');
    const m = buildModel(d);
    expect(m.cashAboveBuffer).toBe(6000);
    expect(m.reserveEUR).toBe(2000);
  });

  it('flags a broken tracker total instead of hiding it', () => {
    const raw = syntheticRaw();
    const nw = raw.tabs.Input.find((r) => r[0] === 'Net worth')!;
    nw[5] = 90000; // the sheet's formula misses a line
    const cs = runChecks(applyTracker(syntheticFinance(), raw).d);
    expect(cs.find((c) => c.id === `nw-${D2}`)?.status).toBe('fail');
  });

  it('reports a restated snapshot and keeps the base when the map is missing', () => {
    const raw = syntheticRaw();
    raw.tabs.Input.find((r) => r[0] === 'B cash')![4] = 6100;
    expect(applyTracker(syntheticFinance(), raw).issues.some((i) => i.level === 'info' && i.text.startsWith(`${D1}: the tracker restates`))).toBe(true);
    delete raw.tabs.Website;
    const base = syntheticFinance();
    const r = applyTracker(base, raw);
    expect(r.d).toBe(base);
    expect(r.issues[0].level).toBe('error');
  });
});

describe('stakes table', () => {
  const withStakes = () => {
    const raw = syntheticRaw();
    const cols = ['Key|id', 'Name|name', 'Type|type', 'Status|status', 'What I hold|holding', 'Value in net worth (€)|value', 'If it plays out (€)|upside', 'Next event date|nextDate', 'Provisional|provisional', 'Source|src'];
    raw.tabs.Website.push(
      ...cols.map((x) => ['stake', 'Stakes', ...x.split('|')]),
      ['term', 'Stake terms', 'Key', 'stake'],
      ['term', 'Stake terms', 'Topic', 'topic'],
      ['term', 'Stake terms', 'Detail', 'detail'],
    );
    raw.tabs.Stakes = [
      ['Stakes'],
      cols.map((x) => x.split('|')[0]),
      ['s1', 'Startup One', 'Private stake', 'Held', '2% of founder shares', 1000, 9000, serial('2031-03-31'), 'no', 'estimate: test'],
      ['s2', 'Employer grant', 'Employer equity', 'Granted', '', 0, 5000, '', 'Yes', 'offer'],
      ['s3', 'Bad date', 'Private stake', '', '', 'n/a', '', 'soon', '', ''],
      ['', 'No key', 'Private stake'],
    ];
    raw.tabs['Stake terms'] = [
      ['Key', 'Topic', 'Detail'],
      ['s1', 'Exit', 'Buyer must buy at a fixed price'],
      ['s1', 'Leaver', 'Call at fair value'],
      ['zz', 'Orphan', 'Not linked'],
    ];
    return raw;
  };

  it('reads holdings and their terms, flags bad cells, and merges them', () => {
    const { d, issues } = applyTracker(syntheticFinance(), withStakes());
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    const S = d.stakes!;
    expect(S.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    expect(S[0]).toMatchObject({ valueEUR: 1000, upsideEUR: 9000, nextEventDate: '2031-03-31', provisional: false, src: 'estimate: test' });
    expect(S[0].terms?.map((t) => t.topic)).toEqual(['Exit', 'Leaver']);
    expect(S[1]).toMatchObject({ provisional: true, valueEUR: 0, nextEventDate: null });
    expect(S[2]).toMatchObject({ valueEUR: null, src: 'sheet: Stakes' });
    const warns = issues.filter((i) => i.level === 'warn').map((i) => i.text);
    expect(warns.some((t) => t.includes('"n/a" is not a number'))).toBe(true);
    expect(warns.some((t) => t.includes('"soon" is not a date'))).toBe(true);
    expect(warns.some((t) => t.includes('"zz"'))).toBe(true);
  });

  it('leaves stakes untouched when the map has no stake rows', () => {
    const { d } = applyTracker(syntheticFinance(), syntheticRaw());
    expect(d.stakes).toBeUndefined();
  });
});
