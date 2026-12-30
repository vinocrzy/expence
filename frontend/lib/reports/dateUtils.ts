import type { DatePreset, ReportFormat, ReportType } from './types';

/**
 * Formats a Date as a local calendar date key `YYYY-MM-DD`.
 * Never uses `toISOString()` so IST (+05:30) / non-UTC users never shift back a day.
 */
export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parses either a `YYYY-MM-DD` string or a full ISO string into a local Date.
 * Returns null if invalid.
 */
export function parseSafeDate(value?: string | Date | null): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const str = String(value).trim();
  if (!str) return null;

  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    const parsed = new Date(Number(y), Number(m) - 1, Number(d));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Converts a stored transaction date (ISO or YYYY-MM-DD) into a local `YYYY-MM-DD` key.
 * Returns '' if invalid.
 */
export function normalizeDateKey(value?: string | Date | null): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const d = parseSafeDate(value);
  return d ? toLocalDateKey(d) : '';
}

/**
 * Local start-of-day Date for a `YYYY-MM-DD` key.
 */
export function startOfLocalDay(dateKey: string): Date {
  const d = parseSafeDate(dateKey) ?? new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

/**
 * Local end-of-day Date for a `YYYY-MM-DD` key.
 */
export function endOfLocalDay(dateKey: string): Date {
  const d = parseSafeDate(dateKey) ?? new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

/**
 * Inclusive calendar-day range check on date strings (timezone-safe).
 */
export function isDateKeyInRange(dateValue: string, startKey: string, endKey: string): boolean {
  const key = normalizeDateKey(dateValue);
  if (!key) return false;
  if (startKey && key < startKey) return false;
  if (endKey && key > endKey) return false;
  return true;
}

/**
 * Human-readable date display (e.g. `01 Dec 2026`).
 */
export function formatDisplayDate(value?: string | Date | null): string {
  const d = parseSafeDate(value);
  if (!d) return '-';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Short period label for headers (e.g. `Dec 2026`, `01 Dec 2026 – 31 Dec 2026`).
 */
export function formatPeriodLabel(startKey: string, endKey: string): string {
  const s = parseSafeDate(startKey);
  const e = parseSafeDate(endKey);
  if (!s && !e) return 'All Time';
  if (s && e) {
    // Full calendar month check
    const isFullMonth =
      s.getFullYear() === e.getFullYear() &&
      s.getMonth() === e.getMonth() &&
      s.getDate() === 1 &&
      e.getDate() === new Date(s.getFullYear(), s.getMonth() + 1, 0).getDate();
    if (isFullMonth) {
      return s.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    }
    // Full calendar year check
    const isFullYear =
      s.getFullYear() === e.getFullYear() &&
      s.getMonth() === 0 &&
      s.getDate() === 1 &&
      e.getMonth() === 11 &&
      e.getDate() === 31;
    if (isFullYear) {
      return `${s.getFullYear()}`;
    }
    // Full Indian FY check (Apr 1 -> Mar 31)
    const isFullFY =
      e.getFullYear() === s.getFullYear() + 1 &&
      s.getMonth() === 3 &&
      s.getDate() === 1 &&
      e.getMonth() === 2 &&
      e.getDate() === 31;
    if (isFullFY) {
      return `FY ${s.getFullYear()}-${String(e.getFullYear()).slice(-2)}`;
    }
    return `${formatDisplayDate(s)} - ${formatDisplayDate(e)}`;
  }
  return s ? `From ${formatDisplayDate(s)}` : `Until ${formatDisplayDate(e)}`;
}

/**
 * Computes timezone-safe `{ startDate, endDate, label }` for any preset.
 */
export function getPresetDateRange(
  preset: DatePreset,
  referenceDate: Date = new Date(),
  earliestTxDate?: string
): { startDate: string; endDate: string; label: string } {
  const y = referenceDate.getFullYear();
  const m = referenceDate.getMonth();

  let start: Date;
  let end: Date;

  switch (preset) {
    case 'THIS_MONTH':
      start = new Date(y, m, 1);
      end = new Date(y, m + 1, 0);
      break;
    case 'LAST_MONTH':
      start = new Date(y, m - 1, 1);
      end = new Date(y, m, 0);
      break;
    case 'THIS_QUARTER': {
      const qStart = Math.floor(m / 3) * 3;
      start = new Date(y, qStart, 1);
      end = new Date(y, qStart + 3, 0);
      break;
    }
    case 'LAST_3_MONTHS':
      start = new Date(y, m - 2, 1);
      end = new Date(y, m + 1, 0);
      break;
    case 'LAST_6_MONTHS':
      start = new Date(y, m - 5, 1);
      end = new Date(y, m + 1, 0);
      break;
    case 'THIS_YEAR':
      start = new Date(y, 0, 1);
      end = new Date(y, 11, 31);
      break;
    case 'LAST_YEAR':
      start = new Date(y - 1, 0, 1);
      end = new Date(y - 1, 11, 31);
      break;
    case 'THIS_FY': {
      // Indian Financial Year: Apr 1 → Mar 31
      const fyStartYear = m >= 3 ? y : y - 1;
      start = new Date(fyStartYear, 3, 1);
      end = new Date(fyStartYear + 1, 2, 31);
      break;
    }
    case 'ALL_TIME': {
      const earliest = parseSafeDate(earliestTxDate);
      start = earliest ? new Date(earliest.getFullYear(), earliest.getMonth(), earliest.getDate()) : new Date(y - 2, 0, 1);
      end = new Date(y, m, referenceDate.getDate());
      break;
    }
    case 'CUSTOM':
    default:
      start = new Date(y, m, 1);
      end = new Date(y, m + 1, 0);
      break;
  }

  const startDate = toLocalDateKey(start);
  const endDate = toLocalDateKey(end);
  return {
    startDate,
    endDate,
    label: preset === 'ALL_TIME' ? 'All Time' : formatPeriodLabel(startDate, endDate),
  };
}

/**
 * Ensures startDate <= endDate (swaps if user picked reversed range).
 */
export function normalizeDateRange(startDate?: string, endDate?: string): { startDate: string; endDate: string } {
  const fallback = getPresetDateRange('THIS_MONTH');
  const s = normalizeDateKey(startDate) || fallback.startDate;
  const e = normalizeDateKey(endDate) || fallback.endDate;
  return s <= e ? { startDate: s, endDate: e } : { startDate: e, endDate: s };
}

/**
 * Builds a clean, collision-free download filename including period.
 */
export function buildReportFilename(
  type: ReportType,
  format: ReportFormat,
  startDate?: string,
  endDate?: string,
  usesDateRange: boolean = true
): string {
  const ext = format === 'EXCEL' ? 'xlsx' : format === 'PDF' ? 'pdf' : 'csv';
  const slug = type.toLowerCase().replace(/_/g, '-');
  if (usesDateRange && startDate && endDate) {
    return `pockettogether-${slug}-${startDate}_to_${endDate}.${ext}`;
  }
  return `pockettogether-${slug}-${toLocalDateKey(new Date())}.${ext}`;
}
