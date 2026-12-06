import { useApp } from '../state';
import { Card, PageTitle, Prov, Money, Assumptions } from '../components/ui';
import { EChart } from '../charts/EChart';
import { usePalette } from '../theme';
import { eur, eurCompact, pct, fmtDate } from '../lib/format';
import { daysBetween, parseISODate } from '../lib/calc/util';
import type { Finance, Stake } from '../data/schema';

/**
 * Private stakes, single stocks and employer equity. The holdings and their terms come from the tracker's
 * stakes tab; without it, a minimal list is built from the net-worth lines in the 'stake' bucket and the
 * single-stock positions, so the page is never empty.
 */
function fallbackStakes(d: Finance, latest: Record<string, number>): Stake[] {
  const cat = d.netWorth.lineCatalog;
  const fromLines: Stake[] = Object.entries(latest)
    .filter(([k]) => cat[k]?.bucket === 'stake')
    .map(([k, v]) => ({ id: k, name: cat[k].label, type: 'Private stake', status: '', valueEUR: v, src: 'sheet', terms: [] }));
  const fromPositions: Stake[] = d.liquidPortfolio.positions
    .filter((p) => p.subClass === 'singleStock')
    .map((p) => ({
      id: `${p.account}:${p.ticker ?? p.name}`,
      name: p.name,
      type: 'Single stock',
      status: '',
      holding: p.units != null ? `${p.units} units` : undefined,
      valueEUR: p.valueEUR,
      costBasisEUR: p.costBasisEUR ?? null,
      src: p.src,
      terms: [],
    }));
  return [...fromLines, ...fromPositions];
}

export function Stakes() {
  const { d, m, basis, today } = useApp();
  const pal = usePalette();
  const fromTracker = !!d.stakes?.length;
  const list = fromTracker ? d.stakes! : fallbackStakes(d, m.latest.values);
  const nw = basis === 'market' ? m.nw.market : m.nw.sheet;

  const inNw = list.reduce((a, s) => a + (s.valueEUR ?? 0), 0);
  const potential = list.reduce((a, s) => a + (s.upsideEUR ?? s.valueEUR ?? 0), 0);
  const anyProvisional = list.some((s) => s.provisional);
  const nextEvents = list
    .filter((s) => s.nextEventDate && daysBetween(today, parseISODate(s.nextEventDate)) >= 0)
    .sort((a, b) => a.nextEventDate!.localeCompare(b.nextEventDate!));
  const next = nextEvents[0];

  const names = [...list].reverse().map((s) => s.name);
  const chartOption = {
    grid: { left: 150, right: 24, top: 28, bottom: 24 },
    legend: { top: 0, data: ['In net worth', 'If it plays out'] },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (ps: { dataIndex: number }[]) => {
        const s = [...list].reverse()[ps[0].dataIndex];
        return `<b>${s.name}</b><br/>In net worth ${s.valueEUR != null ? eur(s.valueEUR) : 'not yet provided'}${s.upsideEUR != null ? `<br/>If it plays out ${eur(s.upsideEUR)}` : ''}`;
      },
    },
    xAxis: { type: 'value', axisLabel: { formatter: (v: number) => eurCompact(v) } },
    yAxis: { type: 'category', data: names },
    series: [
      { name: 'In net worth', type: 'bar', barGap: '10%', barWidth: 12, itemStyle: { color: pal.stake, borderRadius: 3 }, data: [...list].reverse().map((s) => s.valueEUR ?? 0) },
      {
        name: 'If it plays out',
        type: 'bar',
        barWidth: 12,
        itemStyle: { color: pal.off, borderRadius: 3 },
        data: [...list].reverse().map((s) => s.upsideEUR ?? null),
      },
    ],
  };

  return (
    <>
      <PageTitle sub="Private company stakes, single stocks and employer equity: what each counts for in net worth, what it could be worth, and the terms behind it.">Stakes & single stocks</PageTitle>
      <div className="grid">
        <Card className="span-4 kpi">
          <div className="kpi-label">In net worth</div>
          <div className="kpi-value">
            <Money v={inNw} src="computed" note="Sum of the values below" />
          </div>
          <div className="muted small">{nw > 0 ? `${pct((inNw / nw) * 100)} of net worth` : ''}</div>
        </Card>
        <Card className="span-4 kpi" soft>
          <div className="kpi-label">If every deal and plan plays out</div>
          <div className="kpi-value">
            <Money v={potential} src="estimate" note="Upside where one is given, otherwise the current value. Gross of tax; not in net worth." />
          </div>
          <div className="muted small">Gross of tax, not in net worth</div>
        </Card>
        <Card className="span-4 kpi">
          <div className="kpi-label">Next event</div>
          {next ? (
            <>
              <div className="kpi-value" style={{ fontSize: 22 }}>{fmtDate(next.nextEventDate!)}</div>
              <div className="muted small">
                {next.name}: {next.nextEvent} · in {daysBetween(today, parseISODate(next.nextEventDate!))} d
              </div>
            </>
          ) : (
            <div className="muted small">None dated</div>
          )}
        </Card>

        {list.length > 0 && (
          <Card className="span-12" title="Value today vs value if it plays out" sub="Gross of tax. Grey bars are not counted in net worth.">
            <EChart
              height={Math.max(140, 56 * list.length + 40)}
              option={chartOption}
              ariaLabel={list.map((s) => `${s.name}: ${s.valueEUR != null ? eurCompact(s.valueEUR) : 'n/a'} in net worth${s.upsideEUR != null ? `, ${eurCompact(s.upsideEUR)} if it plays out` : ''}`).join('; ')}
            />
            {anyProvisional && <Assumptions>Dashed cards are provisional: the figures will be refined once the details are known.</Assumptions>}
          </Card>
        )}

        {list.map((s) => (
          <StakeCard key={s.id} s={s} nw={nw} today={today} />
        ))}

        {!fromTracker && (
          <Card className="span-12">
            <p className="small muted" style={{ margin: 0 }}>
              Deal terms appear here once the tracker has a stakes tab mapped on its Website tab ('stake' and 'term' rows). Press Refresh after adding it.
            </p>
          </Card>
        )}
      </div>
    </>
  );
}

function StakeCard({ s, nw, today }: { s: Stake; nw: number; today: Date }) {
  const dd = s.nextEventDate ? daysBetween(today, parseISODate(s.nextEventDate)) : null;
  const gain = s.valueEUR != null && s.costBasisEUR != null ? s.valueEUR - s.costBasisEUR : null;
  return (
    <Card
      className="span-6"
      soft={s.provisional}
      title={
        <span className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {s.name}
          <span className="chip">{s.type}</span>
          {s.provisional && <span className="pill warn">provisional</span>}
        </span>
      }
      sub={[s.status, s.holding].filter(Boolean).join(' · ') || undefined}
    >
      <div className="stat">
        <span>In net worth</span>
        <span className="num">
          {s.valueEUR != null ? <Money v={s.valueEUR} src={s.src} note={s.valueBasis} /> : <span className="notprov">not yet provided</span>}
          {s.valueEUR != null && nw > 0 && <span className="muted small"> ({pct((s.valueEUR / nw) * 100)})</span>}
        </span>
      </div>
      {s.valueBasis && <div className="muted small">{s.valueBasis}</div>}
      {s.upsideEUR != null && (
        <>
          <div className="stat">
            <span>If it plays out</span>
            <span className="num">
              <Money v={s.upsideEUR} src={s.src} note={s.upsideBasis} />
            </span>
          </div>
          {s.upsideBasis && <div className="muted small">{s.upsideBasis}</div>}
        </>
      )}
      {s.costBasisEUR != null && (
        <div className="stat small">
          <span>Cost basis</span>
          <span className="num">
            {eur(s.costBasisEUR)}
            {gain != null && s.costBasisEUR > 0 && (
              <span className="muted">
                {' '}
                ({gain >= 0 ? '+' : '−'}
                {eur(Math.abs(gain))}, <Prov src="computed" />)
              </span>
            )}
          </span>
        </div>
      )}
      {s.since && (
        <div className="stat small">
          <span>Since</span>
          <span className="num">{/^\d{4}-\d{2}-\d{2}$/.test(s.since) ? fmtDate(s.since) : s.since}</span>
        </div>
      )}
      {s.nextEvent && (
        <div className="stat small">
          <span>Next</span>
          <span className="num" style={{ whiteSpace: 'normal', textAlign: 'right' }}>
            {s.nextEvent}
            {s.nextEventDate && (
              <span className="muted">
                {' '}
                · {fmtDate(s.nextEventDate)}
                {dd != null && dd >= 0 ? ` (in ${dd} d)` : ''}
              </span>
            )}
          </span>
        </div>
      )}
      <dl className="small" style={{ margin: '10px 0 0' }}>
        {s.liquidity && (
          <>
            <dt className="muted">Liquidity</dt>
            <dd style={{ margin: '0 0 6px' }}>{s.liquidity}</dd>
          </>
        )}
        {s.tax && (
          <>
            <dt className="muted">Tax</dt>
            <dd style={{ margin: '0 0 6px' }}>{s.tax}</dd>
          </>
        )}
        {s.risks && (
          <>
            <dt className="muted">Risks</dt>
            <dd style={{ margin: '0 0 6px' }}>{s.risks}</dd>
          </>
        )}
      </dl>
      {s.terms && s.terms.length > 0 && (
        <details style={{ marginTop: 8 }} open={s.terms.length <= 12}>
          <summary className="small">Terms and details ({s.terms.length})</summary>
          <div className="tablewrap">
            <table>
              <tbody>
                {s.terms.map((t, i) => (
                  <tr key={i}>
                    <td className="muted" style={{ whiteSpace: 'normal', verticalAlign: 'top', width: '28%' }}>{t.topic}</td>
                    <td style={{ whiteSpace: 'normal' }}>
                      {t.detail} {t.src && <Prov src={t.src} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </Card>
  );
}
