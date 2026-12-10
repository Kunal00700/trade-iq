import { useMemo, useState } from 'react';
import { computeMetrics } from '../engine/index';
import { formatMoney, formatPct, parseFloatSafe } from './util';
import { accountSummary } from '../engine/stats';
import { formatDateTime, fromLocalInput, toLocalInput } from '../engine/time';
import type { Account, CashFlow, Currency } from '../engine/types';
import { newId } from '../data/store';
import { useApp } from '../state/AppContext';
import { Badge, Button, Card, Confirm, Empty, Field, Input, Modal, Money, PageHeader, Segmented, Toggle } from '../ui/kit';
import { nowLocal } from './tradeDraft';

export function Accounts() {
  const { ds, saveAccount, deleteAccount, deleteCashFlow } = useApp();
  const tz = ds.settings.timezone;
  const [edit, setEdit] = useState<Account | null>(null);
  const [cash, setCash] = useState<{ accountId: string } | null>(null);
  const [del, setDel] = useState<Account | null>(null);
  const [delCash, setDelCash] = useState<CashFlow | null>(null);

  const summaries = useMemo(() => {
    const out = new Map<string, ReturnType<typeof accountSummary>>();
    for (const ccy of ['USD', 'INR'] as Currency[]) {
      const ms = computeMetrics(ds, ccy);
      for (const a of ds.accounts.filter((x) => x.currency === ccy)) out.set(a.id, accountSummary([a], ds.cashFlows, ms, ds.settings, ccy));
    }
    return out;
  }, [ds]);

  const blank = (): Account => ({ id: newId(), name: '', type: 'personal', currency: 'USD', broker: '', startingBalance: 0, startedAt: new Date().toISOString(), archived: false });

  return (
    <div>
      <PageHeader title="Accounts" subtitle="Balances, deposits and withdrawals are tracked separately from trading profit" actions={<Button variant="primary" icon="plus" onClick={() => setEdit(blank())}>Add account</Button>} />
      {!ds.accounts.length ? (
        <Empty icon="wallet" title="No accounts yet" action={<Button variant="primary" icon="plus" onClick={() => setEdit(blank())}>Add account</Button>}>
          Add each trading account with its currency and starting balance. USD and INR accounts are both supported.
        </Empty>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {ds.accounts.map((a) => {
            const s = summaries.get(a.id)!;
            const flows = ds.cashFlows.filter((c) => c.accountId === a.id).sort((x, y) => (x.occurredAt < y.occurredAt ? 1 : -1));
            const trades = ds.trades.filter((t) => t.accountId === a.id).length;
            return (
              <Card
                key={a.id}
                title={
                  <span className="flex items-center gap-2">
                    {a.name}
                    <Badge tone="dim">{a.currency}</Badge>
                    {a.archived && <Badge tone="warn">Archived</Badge>}
                  </span>
                }
                subtitle={`${a.broker || 'No broker set'} · ${trades} trades · since ${formatDateTime(a.startedAt, tz).split(',')[0]}`}
                actions={
                  <>
                    <Button size="sm" variant="ghost" icon="edit" onClick={() => setEdit(a)}>Edit</Button>
                    <Button size="sm" variant="ghost" icon="trash" onClick={() => setDel(a)} title={trades ? 'Has trades — archive instead' : 'Delete account'} disabled={trades > 0}>Delete</Button>
                  </>
                }
              >
                <div className="num grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <Mini k="Balance" v={formatMoney(s.currentBalance, a.currency)} />
                  <Mini k="Net trading P&L" v={<Money value={s.realizedNet} ccy={a.currency} />} />
                  <Mini k="Return" v={formatPct(s.returnPct, 2, { sign: true })} />
                  <Mini k="Max drawdown" v={formatPct(-s.maxDrawdownPct, 2)} />
                  <Mini k="Starting balance" v={formatMoney(s.startingBalance, a.currency)} />
                  <Mini k="Deposits" v={formatMoney(s.deposits, a.currency)} />
                  <Mini k="Withdrawals" v={formatMoney(s.withdrawals, a.currency)} />
                  <Mini k="Open trades" v={String(s.openTrades)} />
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-dim">Deposits & withdrawals</span>
                  <Button size="sm" icon="plus" onClick={() => setCash({ accountId: a.id })}>Add</Button>
                </div>
                {flows.length ? (
                  <div className="mt-1 divide-y divide-line/60">
                    {flows.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                        <span className="text-muted">
                          {formatDateTime(c.occurredAt, tz)} · <span className={c.type === 'deposit' ? 'text-pos-text' : 'text-neg-text'}>{c.type}</span>
                          {c.note && <span className="text-dim"> · {c.note}</span>}
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="num">{formatMoney(c.type === 'deposit' ? c.amount : -c.amount, a.currency, { sign: true })}</span>
                          <button className="text-dim hover:text-neg-text" onClick={() => setDelCash(c)} aria-label="Delete">✕</button>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-dim">None recorded.</p>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-[11px] text-dim">Prop-firm accounts (evaluation phases, drawdown rules) arrive with Prop Firm Mode in Phase 4.</p>
      {edit && <AccountForm account={edit} onClose={() => setEdit(null)} onSave={async (a) => (await saveAccount(a)) && setEdit(null)} />}
      {cash && <CashForm accountId={cash.accountId} onClose={() => setCash(null)} />}
      <Confirm open={!!del} onClose={() => setDel(null)} title="Delete account?" message={`${del?.name} and its deposits/withdrawals will be deleted.`} onConfirm={() => del && deleteAccount(del.id)} />
      <Confirm open={!!delCash} onClose={() => setDelCash(null)} title={`Delete ${delCash?.type}?`} message="Balances and drawdown will be recalculated." onConfirm={() => delCash && deleteCashFlow(delCash.id)} />
    </div>
  );
}

function Mini({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-panel2 px-2.5 py-2">
      <div className="text-[10px] text-dim">{k}</div>
      <div className="truncate text-ink">{v}</div>
    </div>
  );
}

function AccountForm({ account, onClose, onSave }: { account: Account; onClose: () => void; onSave: (a: Account) => void }) {
  const { ds } = useApp();
  const tz = ds.settings.timezone;
  const [a, setA] = useState(account);
  const [bal, setBal] = useState(account.startingBalance ? String(account.startingBalance) : '');
  const [start, setStart] = useState(toLocalInput(account.startedAt, tz));
  const [err, setErr] = useState<Record<string, string>>({});
  const hasTrades = ds.trades.some((t) => t.accountId === account.id);
  const submit = () => {
    const e: Record<string, string> = {};
    const b = parseFloatSafe(bal);
    if (!a.name.trim()) e.name = 'Name is required.';
    if (b == null || b < 0) e.bal = 'Enter a balance of 0 or more.';
    const iso = fromLocalInput(start, tz);
    if (!iso) e.start = 'Invalid date.';
    setErr(e);
    if (Object.keys(e).length) return;
    onSave({ ...a, name: a.name.trim(), startingBalance: b as number, startedAt: iso as string });
  };
  return (
    <Modal open onClose={onClose} title={ds.accounts.some((x) => x.id === account.id) ? 'Edit account' : 'New account'} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={submit}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Account name" error={err.name} className="col-span-2">
          <Input value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} placeholder="e.g. Personal — Exness USD" autoFocus />
        </Field>
        <Field label="Currency" hint={hasTrades ? 'Locked: account has trades' : undefined}>
          <Segmented value={a.currency} onChange={(v) => !hasTrades && setA({ ...a, currency: v })} className="w-full" options={[{ value: 'USD', label: 'USD $' }, { value: 'INR', label: 'INR ₹' }]} />
        </Field>
        <Field label="Broker">
          <Input value={a.broker} onChange={(e) => setA({ ...a, broker: e.target.value })} placeholder="Optional" />
        </Field>
        <Field label="Starting balance" error={err.bal}>
          <Input inputMode="decimal" value={bal} onChange={(e) => setBal(e.target.value)} />
        </Field>
        <Field label="Start date" error={err.start}>
          <Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <div className="col-span-2">
          <Toggle checked={a.archived} onChange={(v) => setA({ ...a, archived: v })} label="Archived (hidden from 'All accounts' totals)" />
        </div>
      </div>
      <p className="mt-3 text-[11px] text-dim">Never store broker passwords or login credentials here.</p>
    </Modal>
  );
}

function CashForm({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const { ds, saveCashFlow } = useApp();
  const tz = ds.settings.timezone;
  const acc = ds.accounts.find((a) => a.id === accountId)!;
  const [type, setType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [amount, setAmount] = useState('');
  const [when, setWhen] = useState(nowLocal(tz));
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    const n = parseFloatSafe(amount);
    const iso = fromLocalInput(when, tz);
    if (n == null || n <= 0) return setErr('Amount must be greater than 0.');
    if (!iso) return setErr('Invalid date.');
    if (await saveCashFlow({ id: newId(), accountId, type, amount: n, occurredAt: iso, note: note.trim() })) onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Deposit / withdrawal · ${acc.name}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={submit}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type" className="col-span-2">
          <Segmented value={type} onChange={setType} className="w-full" options={[{ value: 'deposit', label: 'Deposit', tone: 'pos' }, { value: 'withdrawal', label: 'Withdrawal', tone: 'neg' }]} />
        </Field>
        <Field label={`Amount (${acc.currency})`} error={err}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </Field>
        <Field label="Date">
          <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </Field>
        <Field label="Note" className="col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
        </Field>
      </div>
    </Modal>
  );
}
