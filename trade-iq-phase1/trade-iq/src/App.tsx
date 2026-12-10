import { lazy, Suspense } from 'react';
import { AppProvider, useApp } from './state/AppContext';
import { useRoute } from './state/router';
import { Icon } from './ui/icons';
import { Button, cx, Spinner } from './ui/kit';
import { Layout } from './ui/Layout';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { QuickAdd } from './pages/QuickAdd';
import { TradeDetail } from './pages/TradeDetail';
import { TradeEditor } from './pages/TradeEditor';

// Secondary pages load on demand so the dashboard opens fast.
const Journal = lazy(() => import('./pages/Journal').then((m) => ({ default: m.Journal })));
const Analytics = lazy(() => import('./pages/Analytics').then((m) => ({ default: m.Analytics })));
const CalendarPage = lazy(() => import('./pages/Calendar').then((m) => ({ default: m.CalendarPage })));
const EdgeFinder = lazy(() => import('./pages/EdgeFinder').then((m) => ({ default: m.EdgeFinder })));
const Accounts = lazy(() => import('./pages/Accounts').then((m) => ({ default: m.Accounts })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const ImportPage = lazy(() => import('./pages/Import').then((m) => ({ default: m.ImportPage })));

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="skeleton mb-4 h-7 w-48" />
      <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="skeleton h-[74px]" />
        ))}
      </div>
      <div className="skeleton h-72" />
    </div>
  );
}

function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cx(
            'pointer-events-auto flex max-w-md items-start gap-2 rounded-lg border px-3 py-2 text-xs shadow-xl',
            t.tone === 'error' ? 'border-neg/50 bg-[#2a1214] text-neg-text' : t.tone === 'info' ? 'border-line2 bg-panel2 text-ink' : 'border-pos/40 bg-[#0f2117] text-pos-text',
          )}
        >
          <Icon name={t.tone === 'error' ? 'alert' : 'check'} size={14} className="mt-0.5 shrink-0" />
          {t.text}
        </div>
      ))}
    </div>
  );
}

function Shell() {
  const { route } = useRoute();
  const { ready, needsAuth, loadError, loading } = useApp();
  if (needsAuth) return <Login />;
  return (
    <Layout current={route}>
      {loadError ? (
        <div className="mx-auto max-w-lg py-16 text-center">
          <p className="text-sm text-neg-text">Could not load your data: {loadError}</p>
          <Button className="mt-4" onClick={() => window.location.reload()}>Retry</Button>
        </div>
      ) : !ready || loading ? (
        <Skeleton />
      ) : (
        <Suspense fallback={<Spinner label="Loading…" />}>
          {route === 'dashboard' && <Dashboard />}
          {route === 'journal' && <Journal />}
          {route === 'analytics' && <Analytics />}
          {route === 'calendar' && <CalendarPage />}
          {route === 'edge' && <EdgeFinder />}
          {route === 'accounts' && <Accounts />}
          {route === 'settings' && <SettingsPage />}
          {route === 'import' && <ImportPage />}
        </Suspense>
      )}
      <TradeDetail />
      <TradeEditor />
      <QuickAdd />
    </Layout>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
      <Toasts />
    </AppProvider>
  );
}
