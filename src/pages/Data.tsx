import { useMemo, useState } from 'react';
import { useApp } from '../state';
import { cleanClientId, redirectUri, setGoogleClientId, setTrackerSheetId } from '../live';
import { Card, PageTitle } from '../components/ui';
import { runChecks, summarise } from '../lib/checks';
import { TAG_SHORT, isSoft } from '../lib/provenance';
import { SRC_TAGS } from '../data/schema';
import { fmtDate } from '../lib/format';

export function DataPage() {
  const { d } = useApp();
  const checks = useMemo(() => runChecks(d), [d]);
  const s = summarise(checks);
  return (
    <>
      <PageTitle sub={`Schema v${d.schemaVersion} · compiled ${fmtDate(d.meta.compiledOn)} · figures as of ${fmtDate(d.meta.asOf)}`}>Data & sources</PageTitle>
      <div className="grid">
        <LiveCard />
        <Card className="span-12" title={`Live validation: ${s.pass} pass, ${s.warn} warn, ${s.fail} fail`} sub="The same reconciliation checks as npm run verify, run in your browser on the decrypted data.">
          <div className="tablewrap">
            <table>
              <thead><tr><th>Status</th><th>Check</th><th className="r">Expected</th><th className="r">Computed</th></tr></thead>
              <tbody>
                {[...checks].sort((a, b) => ['fail', 'warn', 'skip', 'pass'].indexOf(a.status) - ['fail', 'warn', 'skip', 'pass'].indexOf(b.status)).map((c) => (
                  <tr key={c.id}>
                    <td><span className={`pill ${c.status}`}>{c.status}</span></td>
                    <td style={{ whiteSpace: 'normal' }}>{c.label}</td>
                    <td className="r">{c.expected}</td>
                    <td className="r">{c.actual}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card className="span-6" title="Provenance legend">
          <ul className="list">
            {SRC_TAGS.map((t) => (
              <li key={t}>
                <span className={`prov${isSoft(t) ? ' soft' : ''}`}>{TAG_SHORT[t]}</span>
                <b>{t}</b>
                <span className="muted">{d.meta.provenanceLegend[t] ?? ''}</span>
              </li>
            ))}
          </ul>
          <p className="hint">Dashed, italic badges and cards are estimates or judgments, not facts.</p>
        </Card>
        <Card className="span-6" title="Sources">
          <ul className="list">
            {d.sources.map((x) => (
              <li key={x.id}>
                {x.url ? (
                  <a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}</a>
                ) : (
                  <span>{x.title} <span className="muted small">(no link)</span></span>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="span-8" title="Data-quality issues">
          <ul className="list">
            {d.dataQuality.map((q) => (
              <li key={q.id}><span className="pill neutral">{q.id}</span> <span style={{ flex: 1 }}>{q.text}</span></li>
            ))}
          </ul>
        </Card>
        <Card className="span-4" title="Update log">
          <ul className="list">
            <li><span className="when muted">{fmtDate(d.meta.compiledOn)}</span> Seed compiled and reconciled</li>
            {(d.updateLog ?? []).map((u, i) => (
              <li key={i}><span className="when muted">{fmtDate(u.date)}</span> {u.text}</li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

function stamp(iso: string | null) {
  if (!iso) return '';
  const t = new Date(iso);
  return `${fmtDate(iso.slice(0, 10))} at ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}

/** Where the figures come from, what the last tracker read flagged, and the one-time Google set-up. */
function LiveCard() {
  const { d, live } = useApp();
  const ready = !!live.clientId && !!live.sheetId;
  const [cid, setCid] = useState(live.clientId);
  const [sid, setSid] = useState(live.sheetId);
  const [saved, setSaved] = useState(false);
  const errs = live.issues.filter((i) => i.level !== 'info');
  const infos = live.issues.filter((i) => i.level === 'info');
  const src = d.meta.source;
  const dataClient = cleanClientId(d.settings.tracker?.googleClientId);
  const clientOverride = !!live.clientId && !!dataClient && live.clientId !== dataClient;
  return (
    <Card
      className="span-12"
      title="Live data from the Net Worth Tracker"
      sub={
        live.active
          ? `Showing the tracker as read ${stamp(live.fetchedAt)} (its latest column: ${fmtDate(d.meta.asOf)}). Income, tax, forecast assumptions and past sales come from the saved file.`
          : src?.kind === 'tracker'
            ? `Showing the saved file, built from the tracker on ${stamp(src.fetchedAt ?? null)}. Press Refresh for the tracker's latest figures.`
            : 'Showing the saved file. Press Refresh for the tracker’s latest figures.'
      }
    >
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button className="btn primary" disabled={live.busy || !ready} onClick={() => void live.refresh()}>
          {live.busy ? 'Reading the tracker…' : 'Refresh from the tracker'}
        </button>
        {live.active && (
          <button className="btn" onClick={() => void live.useSaved()}>
            Show the saved file instead
          </button>
        )}
      </div>
      {live.clientId && (
        <p className="small muted">
          Google client in use: <code style={{ wordBreak: 'break-all' }}>{live.clientId}</code> ({clientOverride ? 'saved on this device; it overrides the data file' : 'from the data file'}). Sign-in returns to <code>{redirectUri()}</code>.{' '}
          {clientOverride && (
            <button
              className="btn"
              onClick={() => {
                setGoogleClientId('');
                setCid(dataClient);
                live.settingsChanged();
              }}
            >
              Use the data file’s client
            </button>
          )}
        </p>
      )}
      {live.error && <p className="bad small">{live.error}</p>}
      {errs.length > 0 ? (
        <>
          <p className="small">The last read flagged {errs.length} item{errs.length > 1 ? 's' : ''} (fix them in the tracker, then Refresh):</p>
          <ul className="issues">
            {errs.map((i, k) => (
              <li key={k} className={`lvl-${i.level}`}>{i.text}</li>
            ))}
          </ul>
        </>
      ) : (
        live.active && <p className="small good">The last read had no problems; every check below compares the site’s sums with the tracker’s own totals.</p>
      )}
      {infos.length > 0 && (
        <details>
          <summary className="small muted">Notes from the read ({infos.length})</summary>
          <ul className="issues">
            {infos.map((i, k) => (
              <li key={k}>{i.text}</li>
            ))}
          </ul>
        </details>
      )}
      <details open={!ready} style={{ marginTop: 10 }}>
        <summary className="small">{ready ? 'Google set-up (done on this device)' : 'One-time set-up: connect the Refresh button to Google'}</summary>
        <ol className="setup-steps small">
          <li>
            Open <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener noreferrer">Google Cloud console</a> with the Google account that owns the tracker and create a project (any name, e.g. “Lupo Finance”).
          </li>
          <li>
            Enable the <a href="https://console.cloud.google.com/apis/library/sheets.googleapis.com" target="_blank" rel="noopener noreferrer">Google Sheets API</a> for that project.
          </li>
          <li>
            Open <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noopener noreferrer">Google Auth Platform</a>: app type External, your e-mail as support and contact address. Under Audience keep it in Testing and add your own Google account as a test user.
          </li>
          <li>
            Under Clients, create an OAuth client of type <b>Web application</b>. Authorised JavaScript origin: <code>{location.origin}</code>. Authorised redirect URI: <code>{redirectUri()}</code>.
          </li>
          <li>Copy the client ID (it ends in .apps.googleusercontent.com; it is not a secret) and paste it below with the tracker’s link.</li>
        </ol>
        <p className="hint">
          Refresh asks Google for read-only access to your spreadsheets. The sheet goes from Google straight into this tab; the access token lives in memory for an hour. Google shows an “unverified app” notice the first time
          because the app is in Testing: continue. The last read is kept on this device, encrypted with your data key, until you lock and the file changes or you press “Show the saved file”.
        </p>
        <form
          className="setup-form"
          onSubmit={(e) => {
            e.preventDefault();
            setGoogleClientId(cid);
            setTrackerSheetId(sid);
            live.settingsChanged();
            setSaved(true);
          }}
        >
          <label className="small">
            Google OAuth client ID
            <input value={cid} onChange={(e) => setCid(e.target.value)} placeholder="1234…apps.googleusercontent.com" autoComplete="off" spellCheck={false} />
          </label>
          <label className="small">
            Tracker link or spreadsheet ID
            <input value={sid} onChange={(e) => setSid(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" autoComplete="off" spellCheck={false} />
          </label>
          <div>
            <button className="btn" type="submit">
              Save on this device
            </button>{' '}
            {saved && <span className="small good">Saved. Press Refresh.</span>}
          </div>
        </form>
      </details>
    </Card>
  );
}
