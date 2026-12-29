export interface ColumnStats {
  name: string;
  type: 'numeric' | 'categorical' | 'empty';
  count: number;
  missing: number;
  unique: number;
  mean?: number;
  median?: number;
  stdDev?: number;
  min?: number;
  max?: number;
  q1?: number;
  q3?: number;
  sum?: number;
  topValues?: Array<{ value: string; count: number }>;
  histogram?: Array<{ bin: string; count: number }>;
}

export interface DatasetStats {
  rowCount: number;
  columnCount: number;
  duplicateRowCount: number;
  totalMissingCells: number;
  columns: ColumnStats[];
  correlations: Array<{ a: string; b: string; r: number }>;
}

function round(n: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function toFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/,/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const vx = xs[i] - mx;
    const vy = ys[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  const denom = Math.sqrt(dx * dy);
  if (denom === 0) return null;
  return round(num / denom, 4);
}

export function computeDatasetStats(columns: string[], rows: Array<Record<string, unknown>>): DatasetStats {
  const seen = new Set<string>();
  let duplicateRowCount = 0;
  for (const r of rows) {
    const key = JSON.stringify(columns.map((c) => r[c] ?? ''));
    if (seen.has(key)) duplicateRowCount++;
    else seen.add(key);
  }

  let totalMissingCells = 0;
  const colStats: ColumnStats[] = [];
  const numericCols: Array<{ name: string; values: Array<number | null> }> = [];

  for (const col of columns) {
    let missing = 0;
    const nonEmptyStrings: string[] = [];
    const numericVals: number[] = [];
    const alignedNums: Array<number | null> = [];

    for (const r of rows) {
      const val = r[col];
      const str = val === null || val === undefined ? '' : String(val).trim();
      if (str === '') {
        missing++;
        alignedNums.push(null);
      } else {
        nonEmptyStrings.push(str);
        const num = toFiniteNumber(str);
        if (num !== null) numericVals.push(num);
        alignedNums.push(num);
      }
    }
    totalMissingCells += missing;
    const unique = new Set(nonEmptyStrings).size;

    if (nonEmptyStrings.length === 0) {
      colStats.push({ name: col, type: 'empty', count: 0, missing, unique: 0 });
      continue;
    }

    const numericRatio = numericVals.length / nonEmptyStrings.length;
    if (numericRatio >= 0.8 && numericVals.length >= 1) {
      const sorted = [...numericVals].sort((a, b) => a - b);
      const sum = numericVals.reduce((a, b) => a + b, 0);
      const mean = sum / numericVals.length;
      const variance = numericVals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / numericVals.length;
      const min = sorted[0];
      const max = sorted[sorted.length - 1];

      // Build 8-bin histogram
      const bins = 8;
      const histogram: Array<{ bin: string; count: number }> = [];
      if (max > min) {
        const step = (max - min) / bins;
        const counts = new Array<number>(bins).fill(0);
        for (const v of numericVals) {
          const idx = Math.min(bins - 1, Math.floor((v - min) / step));
          counts[idx]++;
        }
        for (let i = 0; i < bins; i++) {
          const lo = round(min + i * step, 1);
          const hi = round(min + (i + 1) * step, 1);
          histogram.push({ bin: `${lo}–${hi}`, count: counts[i] });
        }
      } else {
        histogram.push({ bin: `${round(min, 2)}`, count: numericVals.length });
      }

      colStats.push({
        name: col,
        type: 'numeric',
        count: numericVals.length,
        missing,
        unique,
        mean: round(mean),
        median: round(quantile(sorted, 0.5)),
        stdDev: round(Math.sqrt(variance)),
        min: round(min),
        max: round(max),
        q1: round(quantile(sorted, 0.25)),
        q3: round(quantile(sorted, 0.75)),
        sum: round(sum),
        histogram,
      });
      numericCols.push({ name: col, values: alignedNums });
    } else {
      const freq = new Map<string, number>();
      for (const s of nonEmptyStrings) {
        freq.set(s, (freq.get(s) || 0) + 1);
      }
      const topValues = [...freq.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([value, count]) => ({ value, count }));
      colStats.push({
        name: col,
        type: 'categorical',
        count: nonEmptyStrings.length,
        missing,
        unique,
        topValues,
      });
    }
  }

  const correlations: Array<{ a: string; b: string; r: number }> = [];
  for (let i = 0; i < numericCols.length; i++) {
    for (let j = i + 1; j < numericCols.length; j++) {
      const xs: number[] = [];
      const ys: number[] = [];
      const len = Math.min(numericCols[i].values.length, numericCols[j].values.length);
      for (let k = 0; k < len; k++) {
        const vx = numericCols[i].values[k];
        const vy = numericCols[j].values[k];
        if (vx !== null && vy !== null) {
          xs.push(vx);
          ys.push(vy);
        }
      }
      const r = pearsonCorrelation(xs, ys);
      if (r !== null) {
        correlations.push({ a: numericCols[i].name, b: numericCols[j].name, r });
      }
    }
  }
  correlations.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));

  return {
    rowCount: rows.length,
    columnCount: columns.length,
    duplicateRowCount,
    totalMissingCells,
    columns: colStats,
    correlations: correlations.slice(0, 20),
  };
}

export function cleanDatasetRows(
  columns: string[],
  rows: Array<Record<string, unknown>>,
  options: {
    removeDuplicates?: boolean;
    trimWhitespace?: boolean;
    dropMissingRows?: boolean;
    fillNumericStrategy?: 'none' | 'mean' | 'median' | 'zero';
    fillCategoricalValue?: string;
  }
): { rows: Array<Record<string, unknown>>; summary: string[] } {
  const summary: string[] = [];
  let current = rows.map((r) => ({ ...r }));

  if (options.trimWhitespace) {
    let trimmed = 0;
    for (const r of current) {
      for (const c of columns) {
        if (typeof r[c] === 'string') {
          const t = (r[c] as string).trim().replace(/\s+/g, ' ');
          if (t !== r[c]) {
            r[c] = t;
            trimmed++;
          }
        }
      }
    }
    summary.push(`Trimmed whitespace in ${trimmed} cells.`);
  }

  if (options.removeDuplicates) {
    const before = current.length;
    const seen = new Set<string>();
    current = current.filter((r) => {
      const key = JSON.stringify(columns.map((c) => r[c] ?? ''));
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    summary.push(`Removed ${before - current.length} duplicate rows.`);
  }

  if (options.dropMissingRows) {
    const before = current.length;
    current = current.filter((r) => columns.every((c) => String(r[c] ?? '').trim() !== ''));
    summary.push(`Dropped ${before - current.length} rows with missing values.`);
  } else {
    const stats = computeDatasetStats(columns, current);
    if (options.fillNumericStrategy && options.fillNumericStrategy !== 'none') {
      let filled = 0;
      for (const colStat of stats.columns) {
        if (colStat.type !== 'numeric') continue;
        const replacement =
          options.fillNumericStrategy === 'mean'
            ? colStat.mean ?? 0
            : options.fillNumericStrategy === 'median'
            ? colStat.median ?? 0
            : 0;
        for (const r of current) {
          if (String(r[colStat.name] ?? '').trim() === '') {
            r[colStat.name] = replacement;
            filled++;
          }
        }
      }
      summary.push(`Imputed ${filled} missing numeric cells using ${options.fillNumericStrategy}.`);
    }
    if (options.fillCategoricalValue !== undefined && options.fillCategoricalValue !== '') {
      let filled = 0;
      for (const colStat of stats.columns) {
        if (colStat.type !== 'categorical') continue;
        for (const r of current) {
          if (String(r[colStat.name] ?? '').trim() === '') {
            r[colStat.name] = options.fillCategoricalValue;
            filled++;
          }
        }
      }
      summary.push(`Filled ${filled} missing categorical cells with "${options.fillCategoricalValue}".`);
    }
  }

  return { rows: current, summary };
}
