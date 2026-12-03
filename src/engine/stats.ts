/** Small numeric helpers for the engine: rounding, medians, quantiles, a rank test and seeded sampling. */

/**
 * Rounds to `digits` places using the exact binary value of x (so 2.675 → 2.67),
 * with a true tie (…5 and nothing after it) going to the even digit.
 */
export function roundTo(x: number, digits = 0): number {
  if (!Number.isFinite(x) || x === 0) return x;
  const neg = x < 0;
  // Enough digits to expose the double's exact value well past the rounding point.
  const [intPart, fracPart = ''] = Math.abs(x).toFixed(Math.min(100, digits + 30)).split('.');
  const keep = intPart + fracPart.slice(0, digits);
  const rest = fracPart.slice(digits);
  let roundUp = rest[0] > '5' || (rest[0] === '5' && /[1-9]/.test(rest.slice(1)));
  if (rest[0] === '5' && !/[1-9]/.test(rest.slice(1))) roundUp = Number(keep[keep.length - 1]) % 2 === 1;
  const out = Number(((Number(keep) + (roundUp ? 1 : 0)) / 10 ** digits).toFixed(digits));
  return neg ? -out : out;
}

/** The middle value, or the mean of the two middle values. */
export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Median rounded to 2 places, or null for no values. */
export function center(values: number[]): number | null {
  return values.length ? roundTo(median(values), 2) : null;
}

/** Share of true values, as a percentage to 1 place, or null for no values. */
export function pct(values: boolean[]): number | null {
  return values.length ? roundTo((100 * values.filter(Boolean).length) / values.length, 1) : null;
}

/** Quantile with linear interpolation between the closest ranks, on already sorted values. */
export function quantileSorted(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (!n) return NaN;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, n - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function quantile(values: number[], q: number): number {
  return quantileSorted([...values].sort((a, b) => a - b), q);
}

/** Complementary error function (Numerical Recipes erfcc, relative error < 1.2e-7). */
function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

/** Standard normal survival function P(Z > z). */
function normSf(z: number): number {
  return 0.5 * erfc(z / Math.SQRT2);
}

/** Number of ways to get each U value for group sizes m and n (no ties). */
function exactUCounts(m: number, n: number): number[] {
  // f(m, n, u) = f(m-1, n, u-n) + f(m, n-1, u): classic recurrence, small sizes only.
  const memo = new Map<string, number[]>();
  const rec = (a: number, b: number): number[] => {
    const key = `${a},${b}`;
    const hit = memo.get(key);
    if (hit) return hit;
    let out: number[];
    if (a === 0 || b === 0) out = [1];
    else {
      const left = rec(a - 1, b);
      const right = rec(a, b - 1);
      out = new Array(a * b + 1).fill(0);
      left.forEach((c, u) => (out[u + b] += c));
      right.forEach((c, u) => (out[u] += c));
    }
    memo.set(key, out);
    return out;
  };
  return rec(m, n);
}

/**
 * Two-sided Mann-Whitney U test: exact when either group has at most 8 values
 * and there are no ties, otherwise the normal approximation with tie and
 * continuity correction. Returns U for x.
 */
export function mannWhitneyU(x: number[], y: number[]): { statistic: number; pValue: number } {
  const n1 = x.length;
  const n2 = y.length;
  const all = [...x.map((v) => ({ v, g: 0 })), ...y.map((v) => ({ v, g: 1 }))].sort((a, b) => a.v - b.v);
  const n = all.length;
  const ranks = new Array<number>(n);
  const tieSizes: number[] = [];
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && all[j + 1].v === all[i].v) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[k] = avg;
    tieSizes.push(j - i + 1);
    i = j + 1;
  }
  let r1 = 0;
  all.forEach((item, i) => {
    if (item.g === 0) r1 += ranks[i];
  });
  const u1 = r1 - (n1 * (n1 + 1)) / 2;
  const u2 = n1 * n2 - u1;
  const u = Math.max(u1, u2);
  const hasTies = tieSizes.some((t) => t > 1);

  let p: number;
  // The size cap keeps the exact count fast.
  if (!(n1 > 8 && n2 > 8) && !hasTies && n1 * n2 <= 4000) {
    const counts = exactUCounts(Math.min(n1, n2), Math.max(n1, n2));
    const total = counts.reduce((s, c) => s + c, 0);
    let tail = 0;
    for (let k = Math.round(u); k < counts.length; k++) tail += counts[k];
    p = (2 * tail) / total;
  } else {
    const mu = (n1 * n2) / 2;
    const tieTerm = tieSizes.reduce((s, t) => s + (t ** 3 - t), 0);
    const s = Math.sqrt(((n1 * n2) / 12) * (n + 1 - tieTerm / (n * (n - 1))));
    const z = s > 0 ? (u - mu - 0.5) / s : 0;
    p = 2 * normSf(z);
  }
  return { statistic: u1, pValue: Math.min(1, Math.max(0, p)) };
}

/** Seeded pseudo-random numbers in [0, 1) (sfc32). Deterministic for a given seed. */
export function seededRandom(seed: number): () => number {
  let a = 0x9e3779b9;
  let b = 0x243f6a88;
  let c = 0xb7e15162;
  let d = seed >>> 0;
  const next = () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 15; i++) next();
  return next;
}

/** Fills `n` draws from a triangular(lo, mode, hi) distribution (inverse CDF). */
export function triangular(rand: () => number, lo: number, mode: number, hi: number, n: number): Float64Array {
  const out = new Float64Array(n);
  if (lo === hi) return out.fill(lo);
  const span = hi - lo;
  const cut = (mode - lo) / span;
  for (let i = 0; i < n; i++) {
    const u = rand();
    out[i] = u <= cut ? lo + Math.sqrt(u * span * (mode - lo)) : hi - Math.sqrt((1 - u) * span * (hi - mode));
  }
  return out;
}

/** Whole-dollar amount with thousands separators, e.g. 23460.47 → "23,460". */
export function thousands(x: number): string {
  const r = roundTo(Math.abs(x));
  const s = String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (x < 0 && r !== 0 ? '-' : '') + s;
}
