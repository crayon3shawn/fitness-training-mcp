/** 四捨五入到指定小數位，並消除 -0。 */
export function round(value: number, digits = 1): number {
  const f = 10 ** digits;
  const r = Math.round((value + Number.EPSILON) * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

/** 數字格式化：去除多餘的 .0。 */
export function fmt(value: number, digits = 1): string {
  return String(round(value, digits));
}

/** 帶正負號，例如 +0.5 / -1.2 / ±0。 */
export function fmtSigned(value: number, digits = 1): string {
  const r = round(value, digits);
  if (r === 0) return "±0";
  return r > 0 ? `+${r}` : String(r);
}
