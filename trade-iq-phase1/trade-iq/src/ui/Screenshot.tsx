import { useEffect, useRef, useState } from 'react';
import { compressImage, validateImage } from '../data/images';
import { useApp } from '../state/AppContext';
import { Icon } from './icons';
import { Button, Modal, Spinner } from './kit';

/** Resolves a stored screenshot reference to a viewable URL (signed URL for Supabase). */
export function useScreenshotUrl(ref: string | null) {
  const { screenshotUrl } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    setUrl(null);
    if (ref)
      screenshotUrl(ref).then((u) => {
        if (!alive) {
          if (u?.startsWith('blob:')) URL.revokeObjectURL(u);
          return;
        }
        created = u;
        setUrl(u);
      });
    return () => {
      alive = false;
      if (created?.startsWith('blob:')) URL.revokeObjectURL(created);
    };
  }, [ref, screenshotUrl]);
  return url;
}

export function ScreenshotView({ refId, label }: { refId: string | null; label: string }) {
  const url = useScreenshotUrl(refId);
  const [open, setOpen] = useState(false);
  if (!refId)
    return (
      <div className="grid h-28 place-items-center rounded-lg border border-dashed border-line text-xs text-dim">
        <span className="flex items-center gap-1.5">
          <Icon name="image" size={14} /> No {label.toLowerCase()} screenshot
        </span>
      </div>
    );
  return (
    <>
      <button onClick={() => url && setOpen(true)} className="group relative block h-28 w-full overflow-hidden rounded-lg border border-line bg-bg">
        {url ? <img src={url} alt={`${label} screenshot`} className="h-full w-full object-cover transition-opacity group-hover:opacity-80" /> : <div className="grid h-full place-items-center"><Spinner /></div>}
        <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-ink">{label}</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`${label} screenshot`} wide>
        {url && <img src={url} alt={`${label} screenshot`} className="mx-auto max-h-[75vh] rounded-lg" />}
      </Modal>
    </>
  );
}

/** Upload control used in the trade form. Validates type/size and compresses before upload. */
export function ScreenshotInput({ tradeId, kind, value, onChange }: { tradeId: string; kind: 'before' | 'after'; value: string | null; onChange: (ref: string | null, uploaded?: string) => void }) {
  const { uploadScreenshot, toast } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const label = kind === 'before' ? 'Before entry' : 'After exit';
  const pick = async (file: File | undefined) => {
    if (!file) return;
    const err = validateImage(file);
    if (err) return toast(err, 'error');
    setBusy(true);
    try {
      const blob = await compressImage(file);
      const ref = await uploadScreenshot(tradeId, kind, blob);
      onChange(ref, ref);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-muted">{label}</div>
      <ScreenshotView refId={value} label={label} />
      <div className="mt-1.5 flex gap-1.5">
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        <Button size="sm" icon="upload" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? 'Uploading…' : value ? 'Replace' : 'Upload'}
        </Button>
        {value && (
          <Button size="sm" variant="ghost" icon="trash" onClick={() => onChange(null)}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}
