import { parseNumber } from '../engine/import/parse';
export { formatMoney, formatPct } from '../engine/money';

export function parseFloatSafe(s: string): number | null {
  return parseNumber(s);
}
