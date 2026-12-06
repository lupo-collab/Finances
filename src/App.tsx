import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom';
import type { Finance } from './data/schema';
import { buildModel } from './lib/model';
import { applyTracker, type TrackerIssue, type TrackerRaw } from './lib/tracker';
import { AuthError, cancelSignIn, clearLive, fetchTracker, googleClientId, loadLive, saveLive, signIn, trackerSheetId } from './live';
import type { Basis } from './lib/calc/networth';
import { setLocale, fmtDate } from './lib/format';
import { daysBetween, parseISODate } from './lib/calc/util';
import { Ctx, type AppState, type LiveState } from './state';
import { LockScreen } from './LockScreen';
import { IDLE_LOCK_MS, type Session } from './session';
import { Seg } from './components/ui';
import { Overview } from './pages/Overview';
import { Portfolio } from './pages/Portfolio';
import { Stakes } from './pages/Stakes';
import { Accounts } from './pages/Accounts';
import { History } from './pages/History';
import { HomePage } from './pages/Home';
import { Career } from './pages/Career';
import { Pension } from './pages/Pension';
import { Plan } from './pages/Plan';
import { Tax } from './pages/Tax';
import { Scenarios } from './pages/Scenarios';
import { DataPage } from './pages/Data';

const NAV = [
  ['/', 'Overview'],
  ['/portfolio', 'ETF Portfolio'],
  ['/stakes', 'Stakes & stocks'],
  ['/accounts', 'Accounts'],
  ['/history', 'History'],
  ['/home', 'Home'],
  ['/career', 'Career'],
  ['/pension', 'Pension'],
  ['/plan', 'Plan'],
  ['/tax', 'Tax'],
  ['/scenarios', 'Scenarios'],
  ['/data', 'Data'],
] as const;

export function App() {
  const [data, setData] = useState<Session | null>(null);
  const lock = useCallback(() => setData(null), []);
  const onUnlock = useCallback((s: Session) => {
    setLocale(s.d.meta.locale);
    document.title = s.d.meta.siteTitle;
    setData(s);
  }, []);

  // Auto-lock after 15 min idle
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!data) return;
    const reset = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(lock, IDLE_LOCK_MS);
    };
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      window.clearTimeout(timer.current);
      evs.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [data, lock]);

  useEffect(() => {
    if (!data) document.title = 'Finance';
  }, [data]);

  if (!data) return <LockScreen onUnlock={onUnlock} />;
  return <Unlocked s={data} lock={lock} />;
}

interface Live {
  raw: TrackerRaw;
  d: Finance;
  issues: TrackerIssue[];
}

/** The tracker read merged onto the data file; a read with errors keeps the file's figures. */
function merge(base: Finance, raw: TrackerRaw): Live {
  const r = applyTracker(base, raw);
  return { raw, d: r.d, issues: r.issues };
}

function Unlocked({ s, lock }: { s: Session; lock: () => void }) {
  const base = s.d;
  const [basis, setBasis] = useState<Basis>('sheet');
  const [live, setLive] = useState<Live | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0); // re-render (re-reading device settings) after the setup form changes them
  const d = live && !live.issues.some((i) => i.level === 'error') ? live.d : base;
  const m = useMemo(() => buildModel(d), [d]);
  const today = useMemo(() => new Date(), []);

  // the last read kept (encrypted) on this device
  useEffect(() => {
    let on = true;
    loadLive(s.key, s.salt).then((raw) => {
      if (on && raw) setLive(merge(base, raw));
    });
    return () => {
      on = false;
    };
  }, [base, s.key, s.salt]);

  const clientId = googleClientId(base.settings.tracker?.googleClientId);
  const sheetId = trackerSheetId(base.settings.tracker?.sheetId);
  const refresh = useCallback(async () => {
    setError(null);
    if (!clientId || !sheetId) {
      setError('Set up the Refresh button first (Data page → Live data from the tracker).');
      return false;
    }
    setBusy(true);
    try {
      let raw: TrackerRaw;
      try {
        raw = await fetchTracker(sheetId, await signIn(clientId));
      } catch (e) {
        if (!(e instanceof AuthError) || e.message.includes('cancel')) throw e;
        raw = await fetchTracker(sheetId, await signIn(clientId)); // token expired: sign in once more
      }
      const next = merge(base, raw);
      setLive(next);
      if (!next.issues.some((i) => i.level === 'error')) await saveLive(raw, s.key, s.salt);
      else setError('The tracker could not be read: see the Data page. The saved figures are shown.');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [base, clientId, sheetId, s.key, s.salt]);
  const useSaved = useCallback(async () => {
    await clearLive();
    setLive(null);
    setError(null);
  }, []);
  const liveState: LiveState = {
    active: d !== base,
    busy,
    error,
    issues: live?.issues ?? [],
    fetchedAt: live?.raw.fetchedAt ?? null,
    clientId,
    sheetId,
    refresh,
    useSaved,
    settingsChanged: () => setTick((t) => t + 1),
    dismiss: () => setError(null),
  };
  const state: AppState = { d, m, basis, setBasis, today, lock, live: liveState };
  const warnCount = liveState.issues.filter((i) => i.level !== 'info').length;
  const age = daysBetween(parseISODate(d.meta.asOf), today);
  const fresh = age > 90 ? 'red' : age > 45 ? 'amber' : 'ok';

  return (
    <Ctx.Provider value={state}>
      <HashRouter>
        <header className="top">
          <div className="top-row">
            <div className="brand">{d.meta.siteTitle}</div>
            <span
              className={`chip fresh-${fresh}`}
              title={`${age} days old${fresh !== 'ok' ? ': time to update' : ''}. ${liveState.active ? `Read from the tracker ${fmtStamp(liveState.fetchedAt)}` : 'From the saved data file'}`}
            >
              Data as of {fmtDate(d.meta.asOf)}
              <span className="chip-src">{liveState.active ? ' · tracker' : ' · saved'}</span>
            </span>
            {warnCount > 0 && (
              <NavLink to="/data" className="chip chip-warn" title="The tracker read has warnings: see the Data page">
                {warnCount} to check
              </NavLink>
            )}
            <div className="spacer" />
            {(basis === 'market' || Math.abs(m.nw.market - m.nw.sheet) >= 1) && (
            <Seg
              label="Net worth basis"
              value={basis}
              onChange={setBasis}
              options={[
                { v: 'sheet', label: 'Sheet basis' },
                { v: 'market', label: 'Market-value home' },
              ]}
            />
            )}
            <button
              className="btn"
              onClick={() => (busy ? cancelSignIn() : void refresh())}
              title={busy ? 'Stop waiting for Google sign-in' : 'Read the latest figures from the Net Worth Tracker (Google sign-in, read-only)'}
            >
              {busy ? 'Refreshing… (cancel)' : 'Refresh'}
            </button>
            <button className="btn lockbtn" onClick={lock} aria-label="Lock">
              Lock
            </button>
          </div>
          {error && (
            <div className="banner" role="alert">
              <span>{error}</span>
              <NavLink to="/data" onClick={() => setError(null)}>
                Data page
              </NavLink>
              <button className="btn" onClick={() => setError(null)} aria-label="Dismiss">
                ×
              </button>
            </div>
          )}
          <nav className="nav" aria-label="Pages">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === '/'}>
                {label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main className="page">
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/portfolio" element={<Portfolio />} />
            <Route path="/stakes" element={<Stakes />} />
            <Route path="/accounts" element={<Accounts />} />
            <Route path="/history" element={<History />} />
            <Route path="/home" element={<HomePage />} />
            <Route path="/career" element={<Career />} />
            <Route path="/pension" element={<Pension />} />
            <Route path="/plan" element={<Plan />} />
            <Route path="/tax" element={<Tax />} />
            <Route path="/scenarios" element={<Scenarios />} />
            <Route path="/data" element={<DataPage />} />
            <Route path="*" element={<Overview />} />
          </Routes>
        </main>
        <footer className="foot">
          {liveState.active
            ? `Figures from your Net Worth Tracker (read ${fmtStamp(liveState.fetchedAt)}) on top of your encrypted file`
            : d.meta.source?.kind === 'tracker'
              ? `Figures from your encrypted file, built from the Net Worth Tracker on ${fmtStamp(d.meta.source.fetchedAt ?? null)}; Refresh reads the latest`
              : 'Figures from your encrypted file'}
          ; estimates and judgments are dashed. Not financial or tax advice.
        </footer>
      </HashRouter>
    </Ctx.Provider>
  );
}

function fmtStamp(iso: string | null): string {
  if (!iso) return '';
  const t = new Date(iso);
  return `${fmtDate(iso.slice(0, 10))}, ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}
