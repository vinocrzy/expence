import { formatDisplayDate } from './dateUtils';
import type { ReportCellValue, ReportColumn, ReportResult, ReportTable } from './types';

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatCsvValue(value: ReportCellValue, col: ReportColumn): string {
  if (value === null || value === undefined || value === '') return '';
  if (col.type === 'date') {
    return formatDisplayDate(String(value));
  }
  if (typeof value === 'number') {
    if (col.type === 'percent' || col.type === 'signed_percent') {
      return `${value.toFixed(2)}%`;
    }
    if (col.type === 'currency' || col.type === 'signed_currency') {
      return value.toFixed(2);
    }
    return String(value);
  }
  return String(value);
}

/**
 * Serializes a ReportResult (primary table, or a specific tableId) into RFC-4180 CSV text.
 * Includes a UTF-8 BOM when generating the Blob so Excel/Sheets preserve Unicode characters.
 */
export function buildCsvString(report: ReportResult, tableId?: string): string {
  const table: ReportTable | undefined = tableId
    ? report.tables.find((t) => t.id === tableId)
    : report.tables[0];

  const lines: string[] = [];
  lines.push(escapeCsvCell(`${report.meta.title} - ${report.meta.subtitle}`));
  if (report.meta.filterSummary.length > 0) {
    lines.push(escapeCsvCell(`Filters: ${report.meta.filterSummary.join(' | ')}`));
  }
  lines.push(escapeCsvCell(`Generated: ${new Date(report.meta.generatedAt).toLocaleString('en-IN')}`));
  lines.push('');

  if (!table) {
    lines.push('No data available');
    return lines.join('\r\n');
  }

  // Header row
  lines.push(table.columns.map((c) => escapeCsvCell(c.label)).join(','));

  // Data rows
  for (const row of table.rows) {
    lines.push(table.columns.map((c) => escapeCsvCell(formatCsvValue(row[c.key], c))).join(','));
  }

  // Totals row
  if (table.totals) {
    lines.push(
      table.columns.map((c) => escapeCsvCell(formatCsvValue(table.totals![c.key], c))).join(',')
    );
  }

  return lines.join('\r\n');
}

export async function generateCSV(report: ReportResult, tableId?: string): Promise<Blob> {
  const csv = buildCsvString(report, tableId);
  // Prepend UTF-8 BOM for Microsoft Excel compatibility
  return new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
}
