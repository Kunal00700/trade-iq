import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { generateDemo } from '../engine/demo';
import { EMPTY_FILTERS, type Filters } from '../engine/filters';
import { DEFAULT_SETTINGS, type Account, type CashFlow, type Dataset, type Instrument, type Settings, type Trade } from '../engine/types';
import { MemoryStore } from '../data/memoryStore';
import { newId, type DataStore, type StoreKind } from '../data/store';
import { getSupabase, supabaseConfigured } from '../data/supabaseClient';
import { SupabaseStore } from '../data/supabaseStore';

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error' | 'info';
}

export type TradeEditorState = { mode: 'new' | 'edit' | 'duplicate'; trade?: Trade } | null;

interface AppCtx {
  ready: boolean;
  loading: boolean;
  loadError: string | null;
  kind: StoreKind | null;
  demo: boolean;
  setDemo: (v: boolean) => void;
  resetDemo: () => void;
  needsAuth: boolean;
  session: Session | null;
  signOut: () => Promise<void>;
  ds: Dataset;
  filters: Filters;
  setFilters: (f: Filters) => void;
  // mutations
  saveTrades: (trades: Trade[], message?: string) => Promise<boolean>;
  deleteTrade: (id: string) => Promise<void>;
  saveAccount: (a: Account) => Promise<boolean>;
  deleteAccount: (id: string) => Promise<void>;
  saveCashFlow: (c: CashFlow) => Promise<boolean>;
  deleteCashFlow: (id: string) => Promise<void>;
  saveInstrument: (i: Instrument) => Promise<boolean>;
  deleteInstrument: (id: string) => Promise<void>;
  saveSettings: (s: Settings) => Promise<boolean>;
  replaceAll: (ds: Dataset) => Promise<boolean>;
  uploadScreenshot: (tradeId: string, kind: 'before' | 'after', blob: Blob) => Promise<string>;
  screenshotUrl: (ref: string) => Promise<string | null>;
  deleteScreenshot: (ref: string) => Promise<void>;
  // global UI
  toasts: Toast[];
  toast: (text: string, tone?: Toast['tone']) => void;
  detailId: string | null;
  openTrade: (id: string | null) => void;
  editor: TradeEditorState;
  setEditor: (s: TradeEditorState) => void;
  quickAdd: boolean;
  setQuickAdd: (v: boolean) => void;
}

const Ctx = createContext<AppCtx | null>(null);

const EMPTY_DS: Dataset = { accounts: [], cashFlows: [], instruments: [], trades: [], settings: { ...DEFAULT_SETTINGS } };
const DEMO_KEY = 'trade-iq-demo-mode';

function readDemoPref(): boolean {
  try {
    const v = localStorage.getItem(DEMO_KEY);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    /* ignore */
  }
  return !supabaseConfigured; // first visit without a database: show the demo
}

const replace = <T extends { id: string }>(list: T[], item: T) => {
  const i = list.findIndex((x) => x.id === item.id);
  return i === -1 ? [...list, item] : list.map((x) => (x.id === item.id ? item : x));
};

export function AppProvider({ children }: { children: ReactNode }) {
  const [demo, setDemoState] = useState(readDemoPref);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabaseConfigured);
  const [ds, setDs] = useState<Dataset>(EMPTY_DS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editor, setEditor] = useState<TradeEditorState>(null);
  const [quickAdd, setQuickAdd] = useState(false);
  const [demoNonce, setDemoNonce] = useState(0);
  const demoStore = useRef<MemoryStore | null>(null);
  const localStore = useRef<MemoryStore | null>(null);
  const toastSeq = useRef(0);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 3500);
  }, []);

  // Supabase auth session
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const store: DataStore | null = useMemo(() => {
    if (demo) {
      if (!demoStore.current) demoStore.current = new MemoryStore('demo', generateDemo(new Date()));
      return demoStore.current;
    }
    if (supabaseConfigured) {
      const sb = getSupabase();
      return sb && session ? new SupabaseStore(sb, session.user.id) : null;
    }
    if (!localStore.current) localStore.current = new MemoryStore('local');
    return localStore.current;
    // demoNonce forces a fresh demo store after reset
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, session?.user.id, demoNonce]);

  useEffect(() => {
    if (!store) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    store
      .load()
      .then((d) => {
        if (!cancelled) {
          setDs(d);
          setFilters(EMPTY_FILTERS);
        }
      })
      .catch((e: Error) => !cancelled && setLoadError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [store]);

  const setDemo = useCallback((v: boolean) => {
    try {
      localStorage.setItem(DEMO_KEY, v ? '1' : '0');
    } catch {
      /* ignore */
    }
    setDemoState(v);
    setDetailId(null);
  }, []);

  const resetDemo = useCallback(() => {
    demoStore.current = null;
    setDemoNonce((n) => n + 1);
    toast('Demo data reset');
  }, [toast]);

  const run = useCallback(
    async (fn: (s: DataStore) => Promise<void>, apply: () => void, message?: string): Promise<boolean> => {
      if (!store) return false;
      try {
        await fn(store);
        apply();
        if (message) toast(message);
        return true;
      } catch (e) {
        toast((e as Error).message || 'Something went wrong', 'error');
        return false;
      }
    },
    [store, toast],
  );

  const api = useMemo(
    () => ({
      saveTrades: (trades: Trade[], message?: string) => {
        const now = new Date().toISOString();
        const stamped = trades.map((t) => ({ ...t, updatedAt: now, executions: t.executions.map((e) => ({ ...e, id: e.id || newId() })) }));
        return run((s) => s.upsertTrades(stamped), () => setDs((d) => ({ ...d, trades: stamped.reduce((acc, t) => replace(acc, t), d.trades) })), message);
      },
      deleteTrade: async (id: string) => {
        const t = ds.trades.find((x) => x.id === id);
        await run(
          async (s) => {
            await s.deleteTrade(id);
            for (const ref of [t?.screenshotBefore, t?.screenshotAfter]) if (ref) await s.deleteScreenshot(ref).catch(() => undefined);
          },
          () => setDs((d) => ({ ...d, trades: d.trades.filter((x) => x.id !== id) })),
          'Trade deleted',
        );
      },
      saveAccount: (a: Account) => run((s) => s.upsertAccount(a), () => setDs((d) => ({ ...d, accounts: replace(d.accounts, a) })), 'Account saved'),
      deleteAccount: async (id: string) => {
        await run((s) => s.deleteAccount(id), () => setDs((d) => ({ ...d, accounts: d.accounts.filter((a) => a.id !== id), cashFlows: d.cashFlows.filter((c) => c.accountId !== id) })), 'Account deleted');
      },
      saveCashFlow: (c: CashFlow) => run((s) => s.upsertCashFlow(c), () => setDs((d) => ({ ...d, cashFlows: replace(d.cashFlows, c) })), 'Saved'),
      deleteCashFlow: async (id: string) => {
        await run((s) => s.deleteCashFlow(id), () => setDs((d) => ({ ...d, cashFlows: d.cashFlows.filter((c) => c.id !== id) })), 'Deleted');
      },
      saveInstrument: (i: Instrument) => run((s) => s.upsertInstrument(i), () => setDs((d) => ({ ...d, instruments: replace(d.instruments, i) })), `${i.symbol} saved`),
      deleteInstrument: async (id: string) => {
        await run((s) => s.deleteInstrument(id), () => setDs((d) => ({ ...d, instruments: d.instruments.filter((i) => i.id !== id) })), 'Instrument deleted');
      },
      saveSettings: (st: Settings) => run((s) => s.saveSettings(st), () => setDs((d) => ({ ...d, settings: st })), 'Settings saved'),
      replaceAll: (next: Dataset) => run((s) => s.replaceAll(next), () => setDs(next), 'Backup restored'),
      uploadScreenshot: async (tradeId: string, kind: 'before' | 'after', blob: Blob) => {
        if (!store) throw new Error('Not connected');
        return store.uploadScreenshot(tradeId, kind, blob);
      },
      screenshotUrl: async (ref: string) => (store ? store.screenshotUrl(ref) : null),
      deleteScreenshot: async (ref: string) => {
        if (store) await store.deleteScreenshot(ref).catch(() => undefined);
      },
    }),
    [run, store, ds.trades],
  );

  const signOut = useCallback(async () => {
    await getSupabase()?.auth.signOut();
    setDs(EMPTY_DS);
  }, []);

  const value: AppCtx = {
    ready: authReady && !loading,
    loading,
    loadError,
    kind: store?.kind ?? null,
    demo,
    setDemo,
    resetDemo,
    needsAuth: supabaseConfigured && !demo && authReady && !session,
    session,
    signOut,
    ds,
    filters,
    setFilters,
    ...api,
    toasts,
    toast,
    detailId,
    openTrade: setDetailId,
    editor,
    setEditor,
    quickAdd,
    setQuickAdd,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside AppProvider');
  return c;
}
