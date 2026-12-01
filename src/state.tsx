import { createContext, useContext } from 'react';
import type { Finance } from './data/schema';
import type { Model } from './lib/model';
import type { Basis } from './lib/calc/networth';
import type { TrackerIssue } from './lib/tracker';

export interface AppState {
  d: Finance;
  m: Model;
  basis: Basis;
  setBasis: (b: Basis) => void;
  today: Date;
  lock: () => void;
  live: LiveState;
}

/** The Refresh button's state: figures read from the Net Worth Tracker on top of the data file. */
export interface LiveState {
  /** figures come from a tracker read (not just the saved file) */
  active: boolean;
  busy: boolean;
  error: string | null;
  issues: TrackerIssue[];
  fetchedAt: string | null;
  clientId: string;
  sheetId: string;
  refresh: () => Promise<boolean>;
  /** forget the read on this device and show the saved file */
  useSaved: () => Promise<void>;
  settingsChanged: () => void;
  dismiss: () => void;
}

export const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}
