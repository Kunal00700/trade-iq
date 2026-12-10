import { useEffect, useState } from 'react';

// Hash routing (#journal) works on any static host — Vercel, GitHub Pages or a preview — with no rewrites.
export type Route = 'dashboard' | 'journal' | 'analytics' | 'calendar' | 'edge' | 'accounts' | 'settings' | 'import';
const ROUTES: Route[] = ['dashboard', 'journal', 'analytics', 'calendar', 'edge', 'accounts', 'settings', 'import'];

// Hash names are plain words (#journal). "settings" is written as #app-settings because some hosts reserve #settings.
const toHash = (r: Route) => (r === 'settings' ? 'app-settings' : r);
const fromHash = (h: string) => (h === 'app-settings' ? 'settings' : h);

function parse(): { route: Route; query: URLSearchParams } {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const name = fromHash(path);
  const route = (ROUTES.includes(name as Route) ? name : 'dashboard') as Route;
  return { route, query: new URLSearchParams(qs ?? '') };
}

export function navigate(route: Route, query?: Record<string, string>) {
  const qs = query ? '?' + new URLSearchParams(query).toString() : '';
  window.location.hash = `#${toHash(route)}${qs}`;
}

export function useRoute() {
  const [state, setState] = useState(parse);
  useEffect(() => {
    const on = () => {
      setState(parse());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return state;
}
