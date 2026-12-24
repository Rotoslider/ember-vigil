/** Number/time formatting shared by HUD and menus. */

/** 12480 → "12,480". */
export function fmtInt(n: number): string {
  const v = Math.round(n);
  const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return v < 0 ? `−${s}` : s;
}
/** 12480 → "12.5K", 3_200_000 → "3.2M"; small numbers stay exact. */
export function fmtCompact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
  return fmtInt(n);
}
/** Seconds → "04:32" (or "1:04:32" past an hour). */
export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(r).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
/** Countdown seconds with one decimal under 10 s: 12.34 → "12", 4.26 → "4.3". */
export function fmtCountdown(sec: number): string {
  const s = Math.max(0, sec);
  return s < 10 ? s.toFixed(1) : String(Math.ceil(s));
}
/** 0.756 → "76%". */
export const fmtPct = (f: number, digits = 0): string => `${(f * 100).toFixed(digits)}%`;
/** +12 / −5 with a real minus sign. */
export const fmtSigned = (n: number): string => (n > 0 ? `+${fmtInt(n)}` : n < 0 ? fmtInt(n) : '0');
/** 0-based tower level → "Mk I" | "Mk II" | "Mk III". */
export const fmtMark = (level: number): string => `Mk ${['I', 'II', 'III', 'IV', 'V'][Math.max(0, Math.min(4, level))]}`;
/** 3 → "III". */
export function fmtRoman(n: number): string {
  const map: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  let v = Math.max(0, Math.floor(n));
  for (const [k, s] of map) while (v >= k) { out += s; v -= k; }
  return out || '0';
}
