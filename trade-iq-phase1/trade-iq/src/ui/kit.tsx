// Shared UI primitives.
import { useEffect, useRef, type ReactNode } from 'react';
import type { ConfidenceLevel } from '../engine/groups';
import { formatMoney, formatR } from '../engine/money';
import { Icon, type IconName } from './icons';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Card({ title, subtitle, actions, children, className = '', pad = true }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx('rounded-xl border border-line bg-panel', className)}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-1">
          <div className="min-w-0">
            {title && <h3 className="text-[13px] font-medium text-ink">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-dim">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={pad ? 'px-4 pb-4 pt-2' : ''}>{children}</div>
    </section>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({
  children, onClick, variant = 'secondary', icon, type = 'button', disabled, className = '', size = 'md', title,
}: { children?: ReactNode; onClick?: () => void; variant?: BtnVariant; icon?: IconName; type?: 'button' | 'submit'; disabled?: boolean; className?: string; size?: 'sm' | 'md'; title?: string }) {
  const v = {
    primary: 'bg-accent text-white hover:bg-[#4a9af0] border-transparent',
    secondary: 'bg-panel2 text-ink border-line hover:bg-hover hover:border-line2',
    ghost: 'bg-transparent text-muted border-transparent hover:bg-hover hover:text-ink',
    danger: 'bg-neg/15 text-neg-text border-neg/40 hover:bg-neg/25',
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-[13px]',
        v,
        className,
      )}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 15} />}
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children, className = '' }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-neg-text">{error}</span> : hint ? <span className="mt-1 block text-[11px] text-dim">{hint}</span> : null}
    </label>
  );
}

export const inputCls =
  'h-9 w-full rounded-lg border border-line bg-bg px-3 text-[13px] text-ink placeholder:text-dim outline-none focus:border-accent focus:ring-1 focus:ring-accent/40 num';

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, props.className)} />;
}

export function Select({ value, onChange, options, className = '', placeholder, ariaLabel }: { value: string; onChange: (v: string) => void; options: (string | { value: string; label: string })[]; className?: string; placeholder?: string; ariaLabel?: string }) {
  return (
    <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} className={cx(/\bw-/.test(className) ? inputCls.replace('w-full', '') : inputCls, 'pr-7', className)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => {
        const opt = typeof o === 'string' ? { value: o, label: o } : o;
        return (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        );
      })}
    </select>
  );
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx('w-full rounded-lg border border-line bg-bg px-3 py-2 text-[13px] text-ink placeholder:text-dim outline-none focus:border-accent', props.className)} />;
}

export function Segmented<T extends string>({ value, onChange, options, className = '' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; tone?: 'pos' | 'neg' }[]; className?: string }) {
  return (
    <div className={cx('inline-flex rounded-lg border border-line bg-bg p-0.5', className)} role="radiogroup">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cx(
              'h-8 flex-1 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors',
              active ? (o.tone === 'pos' ? 'bg-pos/20 text-pos-text' : o.tone === 'neg' ? 'bg-neg/20 text-neg-text' : 'bg-hover text-ink') : 'text-muted hover:text-ink',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer select-none items-center gap-2 text-[13px] text-muted">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative h-5 w-9 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-line2')}
      >
        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
      {label}
    </label>
  );
}

export function Badge({ children, tone = 'neutral', className = '', title }: { children: ReactNode; tone?: 'neutral' | 'pos' | 'neg' | 'warn' | 'accent' | 'dim'; className?: string; title?: string }) {
  const t = {
    neutral: 'bg-hover text-muted border-line2',
    pos: 'bg-pos/12 text-pos-text border-pos/30',
    neg: 'bg-neg/12 text-neg-text border-neg/30',
    warn: 'bg-warn/12 text-warn border-warn/30',
    accent: 'bg-accent/12 text-[#7db7f5] border-accent/30',
    dim: 'bg-transparent text-dim border-line',
  }[tone];
  return (
    <span title={title} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none', t, className)}>
      {children}
    </span>
  );
}

export function Money({ value, ccy, compact, className = '', sign = true }: { value: number | null | undefined; ccy: string; compact?: boolean; className?: string; sign?: boolean }) {
  const tone = value == null || Math.abs(value) < 1e-9 ? 'text-muted' : value > 0 ? 'text-pos-text' : 'text-neg-text';
  return <span className={cx('num', tone, className)}>{formatMoney(value, ccy, { compact, sign })}</span>;
}

export function RVal({ value, className = '' }: { value: number | null | undefined; className?: string }) {
  const tone = value == null ? 'text-dim' : value > 0.0001 ? 'text-pos-text' : value < -0.0001 ? 'text-neg-text' : 'text-muted';
  return <span className={cx('num', tone, className)}>{formatR(value)}</span>;
}

export function Stat({ label, value, sub, hint }: { label: ReactNode; value: ReactNode; sub?: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-panel px-3.5 py-3" title={hint}>
      <div className="truncate text-[11px] font-medium uppercase tracking-wide text-dim">{label}</div>
      <div className="num mt-1 truncate text-lg font-semibold text-ink">{value}</div>
      {sub && <div className="num mt-0.5 truncate text-[11px] text-dim">{sub}</div>}
    </div>
  );
}

const CONF: Record<ConfidenceLevel, { label: string; tone: 'neg' | 'warn' | 'accent' | 'pos' }> = {
  insufficient: { label: 'n<10 · no conclusion', tone: 'neg' },
  low: { label: 'LOW CONFIDENCE', tone: 'warn' },
  moderate: { label: 'Moderate sample', tone: 'accent' },
  high: { label: 'Large sample', tone: 'pos' },
};
export function SampleBadge({ n, level }: { n: number; level: ConfidenceLevel }) {
  return (
    <Badge tone={CONF[level].tone} title="Sample size: under 10 trades no conclusion; under 30 low confidence; 30–99 moderate; 100+ large.">
      n={n} · {CONF[level].label}
    </Badge>
  );
}

export function Empty({ icon = 'journal', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line px-6 py-10 text-center">
      <div className="mb-3 grid h-10 w-10 place-items-center rounded-full bg-panel2 text-muted">
        <Icon name={icon} size={18} />
      </div>
      <h4 className="text-sm font-medium text-ink">{title}</h4>
      {children && <div className="mt-1 max-w-md text-xs leading-relaxed text-dim">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line2 border-t-accent" />
      {label}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        className={cx(
          'flex max-h-[100dvh] w-full flex-col border border-line bg-panel shadow-2xl sm:max-h-[92vh] sm:rounded-2xl',
          'rounded-t-2xl',
          wide ? 'sm:max-w-4xl' : 'sm:max-w-lg',
        )}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink" aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ open, title, message, confirmLabel = 'Delete', onConfirm, onClose }: { open: boolean; title: string; message: ReactNode; confirmLabel?: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-[13px] leading-relaxed text-muted">{message}</div>
    </Modal>
  );
}

export function Notice({ tone = 'info', children, className = '' }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode; className?: string }) {
  const t = {
    info: ['border-accent/30 bg-accent/8 text-[#a9cdf6]', 'info'],
    warn: ['border-warn/30 bg-warn/8 text-[#f5cf7a]', 'alert'],
    error: ['border-neg/40 bg-neg/10 text-neg-text', 'alert'],
    ok: ['border-pos/30 bg-pos/10 text-pos-text', 'check'],
  }[tone] as [string, IconName];
  return (
    <div className={cx('flex gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed', t[0], className)}>
      <Icon name={t[1]} size={14} className="mt-0.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-0.5 text-xs text-dim">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
