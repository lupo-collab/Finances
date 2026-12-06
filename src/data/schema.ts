// Zod schema for data/private/finance.json: the single source of truth for types.
// Objects are "loose" so extra informational fields survive validation untouched.
import { z } from 'zod';

const num = z.number();
const numN = z.number().nullable();
const str = z.string();
const strN = z.string().nullable();

export const SRC_TAGS = [
  'statement',
  'sheet',
  'stated',
  'payslip',
  'offer',
  'sourced',
  'computed',
  'estimate',
  'judgment',
] as const;
export type SrcTag = (typeof SRC_TAGS)[number];

export const BUCKETS = ['realEstate', 'invested', 'stake', 'cash', 'pension', 'receivable'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const ASSET_CLASSES = ['equity', 'bonds', 'other', 'cash'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

const lookThrough = z.looseObject({
  equity: num,
  bonds: num,
  cash: num,
  note: str.optional(),
});

/** A private company stake, single stock or employer equity grant, with the terms behind it. */
export const stakeSchema = z.looseObject({
  id: str,
  name: str,
  type: str,
  status: str,
  holding: str.optional(),
  since: strN.optional(),
  /** what it counts for in net worth (EUR) */
  valueEUR: numN,
  valueBasis: str.optional(),
  /** what it would be worth if the deal or plan plays out (EUR), not in net worth */
  upsideEUR: numN.optional(),
  upsideBasis: str.optional(),
  costBasisEUR: numN.optional(),
  nextEvent: str.optional(),
  nextEventDate: strN.optional(),
  tax: str.optional(),
  liquidity: str.optional(),
  risks: str.optional(),
  provisional: z.boolean().optional(),
  src: str,
  terms: z.array(z.looseObject({ topic: str, detail: str, src: str.optional() })).optional(),
});
export type Stake = z.infer<typeof stakeSchema>;

export const positionSchema = z.looseObject({
  account: str,
  ticker: strN.optional(),
  name: str,
  isin: str.optional(),
  assetClass: z.enum(['equity', 'bonds', 'other', 'multi']),
  subClass: str.optional(),
  fundType: str.optional(),
  units: numN.optional(),
  price: numN.optional(),
  currency: str,
  valueEUR: num,
  avgCostEUR: numN.optional(),
  costBasisEUR: numN.optional(),
  unrealisedEUR: numN.optional(),
  terPct: numN.optional(),
  terRangePct: z.tuple([num, num]).optional(),
  terSrc: str.optional(),
  src: str,
  note: str.optional(),
  lookThrough: lookThrough.optional(),
});
export type Position = z.infer<typeof positionSchema>;

export const cashLineSchema = z.looseObject({
  account: str,
  label: str,
  valueEUR: num,
  ratePct: num.optional(),
  src: str,
  note: str.optional(),
  /** id of the realised sale whose proceeds this line holds (checked against the sale's net total) */
  fromSale: str.optional(),
});
export type CashLine = z.infer<typeof cashLineSchema>;

export const snapshotSchema = z.looseObject({
  date: str,
  src: str,
  values: z.record(str, num),
  expectedTotal: num.optional(),
  sheetRecordedTotal: num.optional(),
  note: str.optional(),
  /** money in and out since the previous snapshot (tracker 'flow' rows), e.g. netPay, pensionContrib */
  flows: z.record(str, num).optional(),
  /** unit prices on that date, in each asset's own currency (tracker 'price' rows) */
  prices: z.record(str, num).optional(),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

const lineCatalogEntry = z.looseObject({
  label: str,
  account: str,
  bucket: z.enum(BUCKETS),
});
export type LineCatalog = Record<string, z.infer<typeof lineCatalogEntry>>;

const returnAssumption = z.looseObject({ mean: num, vol: num, src: str });

const sleeve = z.looseObject({
  pct: num,
  split: z.record(str, num).optional(),
  candidates: z.array(str).optional(),
});

/** Class split used to count a pension fund in the allocation (percentages; normalised in code). */
const pensionSplit = z.looseObject({ equity: num, bonds: num, src: str, note: str.optional() });

/** One fund line of a realised sale. Profit = net + earlier − paid (computed). */
const saleLine = z.looseObject({
  name: str,
  since: str.optional(),
  /** all cash put in, buy fees included */
  paidEUR: num,
  grossEUR: num,
  taxEUR: num,
  /** fee on the sale order */
  feeEUR: num,
  /** credited after tax and fee (statement) */
  netEUR: num,
  /** dividends and earlier partial sales, net */
  earlierNetEUR: num,
});

export const realisedSaleSchema = z.looseObject({
  id: str,
  account: str,
  label: str,
  date: str,
  creditedDate: str.optional(),
  src: str,
  note: str.optional(),
  lines: z.array(saleLine).min(1),
  /** totals as stated by the source; the lines must add up to them */
  totals: z.looseObject({ paidEUR: num, grossEUR: num, taxEUR: num, netEUR: num, earlierNetEUR: num, profitEUR: num, feesAllOrdersEUR: num.optional() }),
  notes: z.array(str).optional(),
  /** the pre-sale estimates, for comparison */
  beforeSale: z
    .looseObject({
      date: str,
      valueEUR: num,
      winnersGainEUR: num.optional(),
      taxUpperBoundEUR: num.optional(),
      /** rough yearly cost range (EUR) */
      annualCostEUR: z.tuple([num, num]).optional(),
      /** yearly cost as % of value from a better source (e.g. the KIDs); preferred when given */
      costPct: num.optional(),
      costPctSrc: str.optional(),
      src: str,
    })
    .optional(),
});
export type RealisedSale = z.infer<typeof realisedSaleSchema>;

const action = z.looseObject({
  id: str,
  title: str,
  type: z.enum(['recommendation', 'decision', 'check', 'data']),
  owner: str,
  due: strN,
  status: str,
  why: str.optional(),
});
export type Action = z.infer<typeof action>;

const rsuEvent = z.looseObject({ date: str, fraction: num, usdAtGrant: num });
export type RsuEvent = z.infer<typeof rsuEvent>;

export const financeSchema = z.looseObject({
  schemaVersion: z.literal(1),
  meta: z.looseObject({
    siteTitle: str,
    owner: str,
    baseCurrency: str,
    locale: str,
    asOf: str,
    compiledOn: str,
    _canary: str.optional(),
    provenanceLegend: z.record(str, str),
    /** where the figures came from: the Net Worth Tracker (read on Refresh or baked in) */
    source: z
      .looseObject({ kind: z.enum(['tracker', 'file']), title: str.optional(), sheetDate: str.optional(), fetchedAt: str.optional(), issues: num.optional() })
      .optional(),
  }),
  settings: z.looseObject({
    cashBufferEUR: num,
    maxDepositPerBankEUR: num,
    googMaxShareOfLiquidPct: num,
    fxUsdPerEur: z.looseObject({ value: num, src: str, note: str.optional() }),
    /** default moves (%) of the Scenarios stress test */
    stress: z.looseObject({ equityPct: num, bondsPct: num, otherPct: num, src: str.optional() }).optional(),
    /** the Google Sheet the Refresh button reads; the OAuth client id is public by design */
    tracker: z.looseObject({ sheetId: str, title: str.optional(), googleClientId: str.optional() }).optional(),
  }),
  accounts: z.array(
    z.looseObject({
      id: str,
      name: str,
      institution: str,
      country: str,
      regime: str,
      regimeSrc: str,
      notes: str,
    }),
  ),
  netWorth: z.looseObject({
    note: str.optional(),
    lineCatalog: z.record(str, lineCatalogEntry),
    snapshots: z.array(snapshotSchema).min(1),
    historySheetTotalsOnly: z.array(
      z.looseObject({ date: str, total: num, src: str, note: str.optional() }),
    ),
    marketValueBasis: z.looseObject({
      homeValueEstimate: num,
      mortgageBalance: num,
      homeEquity: num,
      netWorth: num,
      src: str,
    }),
  }),
  liquidPortfolio: z.looseObject({
    asOf: str,
    scope: str,
    statementTotals: z.record(str, num),
    sheetVsStatement: z.array(
      z.looseObject({ account: str, sheet: num, statement: num, diff: num, note: str.optional() }),
    ),
    /** what the as-of date covers when accounts are at different dates */
    asOfNote: str.optional(),
    positions: z.array(positionSchema),
    cash: z.array(cashLineSchema),
    /** reconciliation anchors (a missing one is skipped) */
    expected: z.looseObject({
      note: str.optional(),
      total: num.optional(),
      equity: num.optional(),
      bonds: num.optional(),
      other: num.optional(),
      cash: num.optional(),
      ingLookThrough: z.looseObject({ equity: num, bonds: num, cash: num }).optional(),
    }),
  }),
  fundsOverlapNotes: z.looseObject({
    vwce: z.looseObject({ usPct: num, itSectorPct: num, src: str }),
    /** tech share per ticker (%) beyond the core ETF, whose share is `vwce.itSectorPct`; single stocks count in full.
     *  Missing means no other ETF is counted (the Portfolio page and the Data checks say so) rather than a failed unlock. */
    techApprox: z.looseObject({ techShareByTickerPct: z.record(str, num).optional(), src: str, note: str.optional() }),
    ingDedicatedTech: z.looseObject({ funds: z.array(str), src: str }).optional(),
  }),
  home: z.looseObject({
    description: str,
    sizeSqm: num,
    purchasePriceEUR: numN,
    renovationCostEUR: numN,
    src: str,
    valueEstimateEUR: num,
    valueEstimateSrc: str,
    marketRefs: z.array(z.looseObject({ label: str, eurPerSqm: num, src: str })),
    monthlyHouseExpensesEUR: numN.optional(),
    monthlyHouseExpensesSrc: str.optional(),
    mortgage: z.looseObject({
      balanceEUR: num,
      balanceDate: str,
      rateType: str,
      tanPct: num,
      remainingInstalments: z.number().int().positive(),
      instalmentEUR: num,
      src: str,
      nextInstalmentMonth: str,
      nextInstalmentMonthSrc: str.optional(),
      computedAnnuityEUR: num,
      instalmentGapEUR: num,
      instalmentGapNote: str.optional(),
      interestNext12mEUR: num,
      totalRemainingInterestEUR: num,
      detraction: z.looseObject({
        ratePct: num,
        capInterestEUR: num,
        nextYearEUR: num,
        effectiveRatePct: num,
        src: str,
      }),
      judgment: str.optional(),
      /** balance the stored anchors (annuity, interest…) were computed for; they are skipped once the balance moves */
      anchorsForBalanceEUR: num.optional(),
    }),
    saleTaxNote: str.optional(),
  }),
  // Employer entries are keyed by whatever the data uses; identified by shape (see incomeOf).
  income: z.record(str, z.unknown()),
  offPortfolio: z.array(
    z.looseObject({
      id: str,
      label: str,
      valueUSDAtGrant: num.optional(),
      valueEUR: num.optional(),
      contingentUpsideEUR: num.optional(),
      src: str,
      note: str.optional(),
    }),
  ),
  targets: z.looseObject({
    name: str,
    src: str,
    scopeOpenQuestion: str.optional(),
    scopeDecision: z.looseObject({ text: str, date: str, src: str, note: str.optional() }).optional(),
    cashBufferEUR: num,
    /** equity.pct is nominal (equity takes what bonds and other leave); bonds.pct of investable wealth; other.pct is a cap */
    sleeves: z.looseObject({ equity: sleeve, bonds: sleeve, other: sleeve }),
    /** how the rule is applied (buy-only orders etc.) */
    rules: z.looseObject({ minOrderEUR: num, text: str, src: str, /** drift (percentage points) that triggers a sale */ bandPp: num.optional() }).optional(),
    /** per pension account id: how its value splits into equity and bonds */
    pensionLookThrough: z.record(str, pensionSplit).optional(),
    /** sleeve ETFs not held yet: name, ISIN, TER */
    instruments: z.record(str, z.looseObject({ name: str, isin: str.optional(), terPct: num.optional(), src: str, note: str.optional() })).optional(),
    /** cash Luca chose to hold on top of the buffer (e.g. to buy in a crash); kept out of the buy list and of investable wealth */
    cashReserve: z.looseObject({ amountEUR: num, text: str, date: str, reviewBy: str.optional(), src: str }).optional(),
    googPolicy: z.looseObject({ decision: str, guardrails: str, guardrailsSrc: str }).optional(),
    /** target − actual on investable wealth (other = room under the cap); reconciliation anchors */
    expectedGaps: z.looseObject({ equity: num, bonds: num, other: num, cash: num }).optional(),
  }),
  costs: z.looseObject({
    etfTerAnnualEUR: num.optional(),
    /** yearly fee (%) per pension account */
    pensionFeesPct: z.record(str, num).optional(),
    /** managed funds' cost range; only while such funds are held */
    ingFundsCostRangeEUR: z.tuple([num, num]).optional(),
    ingFundsCostRangePct: z.tuple([num, num]).optional(),
    ingFundsCostSrc: str.optional(),
    ingServiceFeeAnnualEUR: num.optional(),
    etfEquivalentForIngEUR: num.optional(),
    etfEquivalentNote: str.optional(),
    bolloIvafeEstimateEUR: z.looseObject({ total: num.optional(), note: str.optional() }),
  }),
  tax: z.looseObject({
    rules: z.array(z.looseObject({ id: str, text: str, src: str })),
    /** deprecated: unrealised losses are read from the positions */
    unrealisedLosses: z.array(z.looseObject({ account: str, position: str, lossEUR: num, src: str })).optional(),
    /** capital losses already realised (minusvalenze), usable against redditi diversi for 4 tax years */
    realisedLosses: z.array(z.looseObject({ account: str, position: str, lossEUR: num, date: str, src: str, note: str.optional() })).optional(),
    /** tax estimate for selling the managed funds; only while they are held */
    ingSwitch: z
      .looseObject({
        winnersGainEUR: num,
        maxTaxAt26EUR: num,
        paybackYears: num.optional(),
        note: str.optional(),
        src: str,
      })
      .optional(),
    googBasisCheck: str.optional(),
    openItems: z.array(str),
  }),
  actions: z.array(action),
  milestones: z.array(z.looseObject({ date: str, label: str })),
  /** Private stakes, single stocks and employer equity, one entry each with its deal terms (tracker 'stake' and 'term' tables). */
  stakes: z.array(stakeSchema).optional(),
  dataQuality: z.array(z.looseObject({ id: str, text: str })),
  /** Statements for accounts tracked only through sheet snapshots (e.g. pension funds). */
  accountStatements: z
    .array(
      z.looseObject({
        account: str,
        date: str,
        valueEUR: num,
        units: num.optional(),
        unitPrice: num.optional(),
        line: str.optional(),
        contributions: z.array(z.looseObject({ label: str, asOf: str, valueEUR: num })).optional(),
        /** dated amounts credited to the account (e.g. quarterly pension contributions) */
        contributionEvents: z.array(z.looseObject({ date: str, valueEUR: num })).optional(),
        src: str,
        note: str.optional(),
      }),
    )
    .optional(),
  forecastAssumptions: z.looseObject({
    horizonYears: num,
    paths: num,
    note: str.optional(),
    returnsNominalEUR: z.looseObject({
      equity: returnAssumption,
      bonds: returnAssumption,
      cash: returnAssumption,
      other: returnAssumption,
      pension: returnAssumption,
      home: returnAssumption,
    }),
    inflationPct: num,
    inflationSrc: str.optional(),
    equityBondCorrelation: num,
    pensionEquityCorrelation: num.optional(),
    pensionEquityCorrelationSrc: str.optional(),
    correlationSrc: str.optional(),
    annualNetSavingsEUR: z.looseObject({
      low: numN,
      base: numN,
      high: numN,
      src: str,
      note: str.optional(),
    }),
    pensionContributionsEURperYear: z.looseObject({
      value: num,
      src: str,
      /** when present, contributions = pay × (tfr + employer + employee)% computed in code */
      basis: z
        .looseObject({
          pay: z.union([z.literal('nextOte'), num]),
          tfrPct: num,
          employerPct: num,
          employeePct: num,
          src: str,
        })
        .optional(),
    }),
    /** One-off cash inflows (e.g. closing pay). grossEUR null = not yet provided. */
    oneOffInflows: z
      .array(
        z.looseObject({
          date: str,
          label: str,
          grossEUR: numN,
          taxPct: num,
          src: str,
          taxSrc: str.optional(),
          note: str.optional(),
          /** Alternative to grossEUR: hours × (monthlyEUR / divisor), computed in code. */
          hours: num.optional(),
          hourlyBasis: z.looseObject({ monthlyEUR: num, divisor: num, src: str }).optional(),
        }),
      )
      .optional(),
    rebalancing: str.optional(),
  }),
  /** Positions sold in full: what went in, what came back, tax withheld. */
  realisedSales: z.array(realisedSaleSchema).optional(),
  /** Calendar-year returns (%) per ETF, after costs, for replaying past years. */
  historicalReturns: z
    .looseObject({
      src: str,
      note: str.optional(),
      rows: z.array(z.looseObject({ ticker: str, name: str.optional(), method: str.optional(), returnsPct: z.record(str, num) })),
    })
    .optional(),
  sources: z.array(z.looseObject({ id: str, title: str, url: strN })),
  updateLog: z.array(z.looseObject({ date: str, text: str })).optional(),
  verifyAnchors: z
    .looseObject({
      bucketTotals: z.record(str, num).optional(),
      ytd: z.looseObject({ baseDate: str, deltaEUR: num, deltaPct: num }).optional(),
      etfTotals: z.record(str, num).optional(),
      classPct: z.record(str, num).optional(),
      singleStock: z.looseObject({ combinedEUR: num.optional(), shareOfLiquidPct: num }).optional(),
      rsu: z.looseObject({ events: num, firstUSD: num, laterUSD: num }).optional(),
      /** investable wealth and the pension look-through */
      wholeWealth: z.looseObject({ investable: num, pensionEquity: num, pensionBonds: num }).optional(),
      /** default buy list (all cash above the buffer), per ticker */
      investPlan: z.looseObject({ amountEUR: num, buys: z.record(str, num) }).optional(),
      /** the tracker's own totals (pool, pension, otherAll, cashAbove, fundCosts…), checked against the site's sums */
      tracker: z.record(str, num).optional(),
    })
    .optional(),
});

export const prevEmployerSchema = z.looseObject({
  employer: str,
  start: str,
  end: str,
  years: z.array(
    z.looseObject({
      year: num,
      taxableIrpef: num,
      irpefWithheld: num,
      inpsTaxable: numN,
      partial: z.boolean().optional(),
      note: str.optional(),
    }),
  ),
  yearsSrc: str,
  pay2025: z.looseObject({ baseAnnual: num, commissionTargetPctOfBase: num, oteAnnual: num }).optional(),
  gsu: z.looseObject({ sellToCoverPct: num.optional(), note: str.optional() }).optional(),
  tfr: z.record(str, z.union([num, str])).optional(),
});

export const nextEmployerSchema = z.looseObject({
  employer: str,
  role: str,
  level: str,
  startDate: str,
  probationMonths: num,
  baseAnnual: num,
  instalments: num,
  commissionTargetAnnual: num,
  oteAnnual: num,
  commissionNote: str.optional(),
  salesPassExpectation: str.optional(),
  rsu: z.looseObject({
    issuer: str,
    grantValueUSD: num,
    vestingCommencement: str,
    schedule: z.array(rsuEvent),
    liquidity: str,
  }),
  donationMatching: z.looseObject({ rule: str, deadline: str }).optional(),
  stipendsUSD: z.record(str, num),
  benefits: z.array(str),
  covenants: str,
  src: str,
});

const cmpRow = z.looseObject({ base: num, targetCommission: num, ote: num });
const cmpMeta = z.looseObject({
  oteGapNetApprox: num.optional(),
  netNote: str.optional(),
  equity: str.optional(),
  planningRule: str.optional(),
});

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Splits `income` into the previous employer (has `years`), the next one (has `rsu`) and the comparison. */
export function incomeOf(income: Record<string, unknown>) {
  const entries = Object.entries(income);
  const prevE = entries.find(([, v]) => isObj(v) && 'years' in v);
  const nextE = entries.find(([, v]) => isObj(v) && 'rsu' in v);
  if (!prevE || !nextE) throw new Error('income needs one employer with `years` and one with `rsu`');
  const cmpE = entries.find(([, v]) => isObj(v) && isObj(v[prevE[0]]) && isObj(v[nextE[0]]));
  const cmpRaw = cmpE ? (cmpE[1] as Record<string, unknown>) : null;
  return {
    prev: prevEmployerSchema.parse(prevE[1]),
    next: nextEmployerSchema.parse(nextE[1]),
    cmp: cmpRaw ? { prev: cmpRow.parse(cmpRaw[prevE[0]]), next: cmpRow.parse(cmpRaw[nextE[0]]), ...cmpMeta.parse(cmpRaw) } : null,
  };
}
export type Income = ReturnType<typeof incomeOf>;

/** First numeric field whose key matches `re` (keeps provider-specific key names out of code). */
export function pickNum(o: Record<string, unknown> | undefined, re: RegExp): number | null {
  if (!o) return null;
  const k = Object.keys(o).find((x) => re.test(x) && typeof o[x] === 'number');
  return k ? (o[k] as number) : null;
}

export type Finance = z.infer<typeof financeSchema>;

export function parseFinance(input: unknown): Finance {
  const d = financeSchema.parse(input);
  incomeOf(d.income); // validates the employer entries
  return d;
}
