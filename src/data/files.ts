// Browser file helpers: reading CSV / XLSX tables and downloading generated files.
import Papa from 'papaparse';

export async function readTable(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    const XLSX = await import('xlsx'); // loaded only when needed
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    // MT5 reports have one sheet; otherwise pick the sheet with the most rows.
    let best: string[][] = [];
    for (const sheetName of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: true, defval: '' });
      const asText = rows.map((r) => r.map((c) => (c == null ? '' : String(c))));
      if (asText.length > best.length) best = asText;
    }
    return best;
  }
  if (name.endsWith('.htm') || name.endsWith('.html')) {
    throw new Error('HTML reports are not supported. In MT5 choose Report → Open XML (Excel) or save the table as CSV.');
  }
  const text = await file.text();
  const res = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: false, delimiter: '' });
  if (res.errors.length && !res.data.length) throw new Error(res.errors[0].message);
  return res.data.map((r) => r.map((c) => String(c ?? '')));
}

type ArtifactDownloads = { save(r: { filename: string; data: string | Blob }): Promise<{ status: string }> };
let dlPromise: Promise<ArtifactDownloads | null> | null = null;

/** Inside a Claude artifact, downloads go through the platform's downloads capability; elsewhere a normal link. */
function artifactDownloads(): Promise<ArtifactDownloads | null> {
  const c = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  if (!c?.use) return Promise.resolve(null);
  if (!dlPromise) {
    dlPromise = Promise.race([
      c.use('downloads') as Promise<ArtifactDownloads | null>,
      new Promise<null>((r) => setTimeout(() => r(null), 4000)),
    ]).catch(() => null);
  }
  return dlPromise;
}

export function downloadText(filename: string, text: string, mime = 'text/plain'): Promise<void> {
  return downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));
}

export async function downloadBlob(filename: string, blob: Blob): Promise<void> {
  const dl = await artifactDownloads();
  if (dl) {
    try {
      await dl.save({ filename, data: blob });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'declined') return;
      throw new Error(code === 'host_unavailable' ? 'This app cannot save files — open the page in a browser to download.' : `Download unavailable here (${code ?? 'error'}).`);
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function readJsonFile(file: File): Promise<unknown> {
  return file.text().then((t) => JSON.parse(t));
}
