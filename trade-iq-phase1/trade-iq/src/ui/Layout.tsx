import { useState, type ReactNode } from 'react';
import { useApp } from '../state/AppContext';
import { navigate, type Route } from '../state/router';
import { Icon, type IconName } from './icons';
import { Badge, Button, cx, Toggle } from './kit';

interface NavItem {
  label: string;
  icon: IconName;
  route?: Route;
  phase?: 2 | 3 | 4;
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Workspace',
    items: [
      { label: 'Dashboard', icon: 'dashboard', route: 'dashboard' },
      { label: 'Trade Journal', icon: 'journal', route: 'journal' },
      { label: 'Analytics', icon: 'analytics', route: 'analytics' },
      { label: 'Trading Calendar', icon: 'calendar', route: 'calendar' },
      { label: 'AI Performance Coach', icon: 'coach', phase: 3 },
    ],
  },
  {
    group: 'Performance',
    items: [
      { label: 'Trading Edge Finder', icon: 'target', route: 'edge' },
      { label: 'Risk & Rules', icon: 'shield', phase: 2 },
      { label: 'Psychology Tracker', icon: 'brain', phase: 3 },
      { label: 'What-if Simulator', icon: 'branch', phase: 2 },
      { label: 'My Development', icon: 'trend', phase: 3 },
    ],
  },
  {
    group: 'Management',
    items: [
      { label: 'Accounts', icon: 'wallet', route: 'accounts' },
      { label: 'Reports', icon: 'report', phase: 3 },
      { label: 'Settings & Data', icon: 'settings', route: 'settings' },
    ],
  },
];

function SidebarContent({ current, onNavigate }: { current: Route; onNavigate: () => void }) {
  const { kind, demo, setDemo, resetDemo, session, signOut } = useApp();
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-4 pb-4 pt-5">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-accent/15 text-accent">
          <Icon name="bolt" size={17} />
        </div>
        <div className="leading-tight">
          <div className="text-[13px] font-semibold tracking-wide text-ink">TRADE IQ</div>
          <div className="text-[10px] text-dim">Performance Intelligence</div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-2.5">
        {NAV.map((g) => (
          <div key={g.group} className="mb-4">
            <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim">{g.group}</div>
            {g.items.map((it) => {
              const active = it.route === current || (current === 'import' && it.route === 'journal');
              if (!it.route)
                return (
                  <div key={it.label} className="flex h-8 cursor-not-allowed items-center gap-2.5 rounded-lg px-2 text-[13px] text-dim/70" title={`Arrives in Phase ${it.phase}`}>
                    <Icon name={it.icon} size={15} />
                    <span className="flex-1 truncate">{it.label}</span>
                    <span className="rounded border border-line px-1 text-[9px] font-medium text-dim">P{it.phase}</span>
                  </div>
                );
              return (
                <button
                  key={it.label}
                  onClick={() => {
                    navigate(it.route!);
                    onNavigate();
                  }}
                  className={cx(
                    'flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] transition-colors',
                    active ? 'bg-hover text-ink' : 'text-muted hover:bg-hover/60 hover:text-ink',
                  )}
                >
                  <Icon name={it.icon} size={15} className={active ? 'text-accent' : ''} />
                  <span className="truncate">{it.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="space-y-2.5 border-t border-line px-4 py-3">
        <Toggle checked={demo} onChange={setDemo} label={<span className="text-xs">Demo mode</span>} />
        <div className="flex items-center justify-between gap-2">
          <Badge tone={kind === 'supabase' ? 'pos' : kind === 'demo' ? 'warn' : 'neutral'}>
            {kind === 'supabase' ? 'Cloud · Supabase' : kind === 'demo' ? 'Demo data (not saved)' : kind === 'local' ? 'This browser only' : 'Not connected'}
          </Badge>
          {demo && (
            <button onClick={resetDemo} className="text-[11px] text-dim hover:text-ink" title="Regenerate the demo trades">
              Reset
            </button>
          )}
        </div>
        {session && !demo && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-dim">
            <span className="truncate">{session.user.email}</span>
            <button onClick={signOut} className="inline-flex items-center gap-1 hover:text-ink">
              <Icon name="logout" size={13} /> Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const MOBILE_TABS: { route: Route; icon: IconName; label: string }[] = [
  { route: 'dashboard', icon: 'dashboard', label: 'Home' },
  { route: 'journal', icon: 'journal', label: 'Journal' },
  { route: 'analytics', icon: 'analytics', label: 'Analytics' },
  { route: 'edge', icon: 'target', label: 'Edge' },
];

export function Layout({ current, children }: { current: Route; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { setQuickAdd, ds, demo } = useApp();
  const canAdd = ds.accounts.length > 0;
  return (
    <div className="min-h-full">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-line bg-[#0d1014] lg:block">
        <SidebarContent current={current} onNavigate={() => undefined} />
      </aside>
      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-64 border-r border-line bg-[#0d1014]" onClick={(e) => e.stopPropagation()}>
            <SidebarContent current={current} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/90 px-4 backdrop-blur lg:px-6">
          <button className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-hover lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Icon name="menu" size={18} />
          </button>
          <div className="flex items-center gap-2 lg:hidden">
            <Icon name="bolt" size={16} className="text-accent" />
            <span className="whitespace-nowrap text-[13px] font-semibold tracking-wide">TRADE IQ</span>
          </div>
          {demo && (
            <span className="hidden min-w-0 sm:block">
              <Badge tone="warn">Demo mode — sample trades, changes are not saved</Badge>
            </span>
          )}
          {demo && (
            <span className="sm:hidden">
              <Badge tone="warn">Demo</Badge>
            </span>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button variant="primary" icon="plus" onClick={() => setQuickAdd(true)} disabled={!canAdd} title={canAdd ? 'Quick-add a trade' : 'Create an account first'}>
              <span className="hidden sm:inline">Log trade</span>
            </Button>
          </div>
        </header>
        <main className="mx-auto max-w-[1400px] px-4 pb-28 pt-5 lg:px-6 lg:pb-10">{children}</main>
      </div>
      {/* Mobile tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-[#0d1014]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {MOBILE_TABS.slice(0, 2).map((t) => (
          <TabBtn key={t.route} t={t} active={current === t.route} />
        ))}
        <div className="grid place-items-center">
          <button
            onClick={() => setQuickAdd(true)}
            disabled={!canAdd}
            className="-mt-5 grid h-12 w-12 place-items-center rounded-full bg-accent text-white shadow-lg shadow-accent/30 disabled:opacity-40"
            aria-label="Quick-add trade"
          >
            <Icon name="plus" size={22} strokeWidth={2.2} />
          </button>
        </div>
        {MOBILE_TABS.slice(2).map((t) => (
          <TabBtn key={t.route} t={t} active={current === t.route} />
        ))}
      </nav>
    </div>
  );
}

function TabBtn({ t, active }: { t: { route: Route; icon: IconName; label: string }; active: boolean }) {
  return (
    <button onClick={() => navigate(t.route)} className={cx('flex h-14 flex-col items-center justify-center gap-0.5 text-[10px]', active ? 'text-ink' : 'text-dim')}>
      <Icon name={t.icon} size={18} className={active ? 'text-accent' : ''} />
      {t.label}
    </button>
  );
}
