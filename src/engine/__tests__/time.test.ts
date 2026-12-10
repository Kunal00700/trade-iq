import { describe, expect, it } from 'vitest';
import { classifySession, fromLocalInput, toLocalInput, tzOffsetMinutes, zonedParts } from '../time';
import { DEFAULT_SETTINGS } from '../types';

describe('session classification (UTC windows)', () => {
  const s = DEFAULT_SETTINGS.sessions;
  it('assigns Asia, London, New York and Off-hours', () => {
    expect(classifySession('2026-03-02T03:00:00Z', s)).toBe('Asia');
    expect(classifySession('2026-03-02T07:00:00Z', s)).toBe('London'); // start is inclusive
    expect(classifySession('2026-03-02T11:59:00Z', s)).toBe('London');
    expect(classifySession('2026-03-02T12:00:00Z', s)).toBe('New York');
    expect(classifySession('2026-03-02T22:30:00Z', s)).toBe('Off-hours');
  });
  it('supports windows that wrap past midnight and fractional hours', () => {
    const w = [{ name: 'Sydney', startUtc: 21.5, endUtc: 6 }];
    expect(classifySession('2026-03-02T21:45:00Z', w)).toBe('Sydney');
    expect(classifySession('2026-03-02T05:00:00Z', w)).toBe('Sydney');
    expect(classifySession('2026-03-02T21:15:00Z', w)).toBe('Off-hours');
  });
});

describe('timezone conversion', () => {
  it('IST shifts the calendar day and weekday', () => {
    const p = zonedParts('2026-03-01T20:00:00Z', 'Asia/Kolkata');
    expect(p.dateKey).toBe('2026-03-02');
    expect(p.hour).toBe(1);
    expect(p.minute).toBe(30);
    expect(p.weekday).toBe(0); // Monday 2 Mar 2026
    expect(tzOffsetMinutes(Date.parse('2026-03-01T20:00:00Z'), 'Asia/Kolkata')).toBe(330);
  });
  it('datetime-local round trip in IST', () => {
    const iso = fromLocalInput('2026-03-02T14:05', 'Asia/Kolkata');
    expect(iso).toBe('2026-03-02T08:35:00.000Z');
    expect(toLocalInput(iso, 'Asia/Kolkata')).toBe('2026-03-02T14:05');
  });
  it('handles daylight saving time (New York)', () => {
    expect(fromLocalInput('2026-03-06T09:30', 'America/New_York')).toBe('2026-03-06T14:30:00.000Z'); // EST −5
    expect(fromLocalInput('2026-03-10T09:30', 'America/New_York')).toBe('2026-03-10T13:30:00.000Z'); // EDT −4
  });
  it('rejects malformed input', () => {
    expect(fromLocalInput('2026/03/02 10:00', 'UTC')).toBeNull();
  });
});
