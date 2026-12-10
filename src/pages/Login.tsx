import { useState } from 'react';
import { getSupabase } from '../data/supabaseClient';
import { useApp } from '../state/AppContext';
import { Icon } from '../ui/icons';
import { Button, Field, Input, Notice, Segmented } from '../ui/kit';

export function Login() {
  const { setDemo } = useApp();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    if (!/^\S+@\S+\.\S+$/.test(email)) return setMsg({ tone: 'error', text: 'Enter a valid email address.' });
    if (password.length < 8) return setMsg({ tone: 'error', text: 'Password must be at least 8 characters.' });
    setBusy(true);
    setMsg(null);
    const res = mode === 'signin' ? await sb.auth.signInWithPassword({ email, password }) : await sb.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
    setBusy(false);
    if (res.error) setMsg({ tone: 'error', text: res.error.message });
    else if (mode === 'signup' && !res.data.session) setMsg({ tone: 'ok', text: 'Check your email to confirm your account, then sign in.' });
  };

  return (
    <div className="grid min-h-full place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-accent/15 text-accent">
            <Icon name="bolt" size={18} />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-wide">TRADE IQ</div>
            <div className="text-[11px] text-dim">Trading Journal & Performance Intelligence</div>
          </div>
        </div>
        <form onSubmit={submit} className="rounded-2xl border border-line bg-panel p-5">
          <Segmented value={mode} onChange={setMode} className="mb-4 w-full" options={[{ value: 'signin', label: 'Sign in' }, { value: 'signup', label: 'Create account' }]} />
          <div className="space-y-3">
            <Field label="Email">
              <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password" hint={mode === 'signup' ? 'At least 8 characters' : undefined}>
              <Input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          </div>
          {msg && <Notice tone={msg.tone === 'error' ? 'error' : 'ok'} className="mt-3">{msg.text}</Notice>}
          <Button type="submit" variant="primary" className="mt-4 w-full" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </Button>
        </form>
        <button onClick={() => setDemo(true)} className="mt-4 w-full text-center text-xs text-muted hover:text-ink">
          Explore with demo data instead →
        </button>
        <p className="mt-6 text-center text-[11px] text-dim">Your data is private to your login (row-level security). TRADE IQ analyses your own records — it never gives buy/sell signals.</p>
      </div>
    </div>
  );
}
