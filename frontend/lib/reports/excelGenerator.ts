import ExcelJS from 'exceljs';
import { formatDisplayDate } from './dateUtils';
import type { ReportCellValue, ReportColumn, ReportKPI, ReportResult, ReportTable } from './types';

function sanitizeSheetName(name: string, usedNames: Set<string>): string {
  // Excel forbids: \ / ? * [ ] : and max length is 31 chars
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
  let candidate = cleaned;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` ${counter}`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function getNumFmt(type: ReportColumn['type'] | ReportKPI['format']): string | undefined {
  switch (type) {
    case 'currency':
      return '#,##0.00';
    case 'signed_currency':
      return '+#,##0.00;-#,##0.00;0.00';
    case 'percent':
      return '0.00"%"';
    case 'signed_percent':
      return '+0.00"%";-0.00"%";0.00"%"';
    case 'number':
      return '#,##0';
    default:
      return undefined;
  }
}

function normalizeCellValue(val: ReportCellValue, type: ReportColumn['type']): string | number | null {
  if (val === null || val === undefined || val === '') return null;
  if (type === 'date') return formatDisplayDate(String(val));
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  return String(val);
}

function autoFitColumns(worksheet: ExcelJS.Worksheet) {
  worksheet.columns.forEach((column) => {
    let maxLen = 12;
    column.eachCell?.({ includeEmpty: false }, (cell) => {
      const val = cell.value;
      const text =
        val === null || val === undefined
          ? ''
          : typeof val === 'object' && 'richText' in val
          ? val.richText.map((r) => r.text).join('')
          : String(val);
      if (text.length > maxLen) maxLen = text.length;
    });
    column.width = Math.min(48, Math.max(12, maxLen + 4));
  });
}

function writeTableSheet(workbook: ExcelJS.Workbook, sheetName: string, table: ReportTable, report: ReportResult) {
  const ws = workbook.addWorksheet(sheetName);
  const colCount = Math.max(1, table.columns.length);

  // Title banner
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = table.title;
  titleCell.font = { size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;

  ws.mergeCells(2, 1, 2, colCount);
  const subCell = ws.getCell(2, 1);
  subCell.value = `${report.meta.title}  ·  ${report.meta.subtitle}`;
  subCell.font = { size: 10, italic: true, color: { argb: 'FF475569' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 20;

  const headerRowIdx = 4;
  const headerRow = ws.getRow(headerRowIdx);
  headerRow.values = table.columns.map((c) => c.label);
  headerRow.height = 24;
  table.columns.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: col.align || (col.type.includes('currency') || col.type.includes('percent') || col.type === 'number' ? 'right' : 'left'),
    };
  });

  // Freeze header & enable AutoFilter
  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  if (table.rows.length > 0) {
    ws.autoFilter = {
      from: { row: headerRowIdx, column: 1 },
      to: { row: headerRowIdx + table.rows.length, column: colCount },
    };
  }

  // Data rows
  let rowIdx = headerRowIdx + 1;
  table.rows.forEach((rowData, rIndex) => {
    const row = ws.getRow(rowIdx);
    const isAlt = rIndex % 2 === 1;
    table.columns.forEach((col, cIndex) => {
      const cell = row.getCell(cIndex + 1);
      const val = normalizeCellValue(rowData[col.key], col.type);
      cell.value = val;
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.align || (col.type.includes('currency') || col.type.includes('percent') || col.type === 'number' ? 'right' : 'left'),
      };
      const fmt = getNumFmt(col.type);
      if (fmt && typeof val === 'number') cell.numFmt = fmt;
      if (isAlt) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
      if ((col.type === 'signed_currency' || col.type === 'signed_percent') && typeof val === 'number') {
        cell.font = {
          color: { argb: val > 0 ? 'FF15803D' : val < 0 ? 'FFB91C1C' : 'FF334155' },
          bold: true,
        };
      } else {
        cell.font = { size: 10, color: { argb: 'FF1E293B' } };
      }
    });
    row.height = 19;
    rowIdx++;
  });

  // Totals row
  if (table.totals) {
    const tRow = ws.getRow(rowIdx);
    tRow.height = 22;
    table.columns.forEach((col, cIndex) => {
      const cell = tRow.getCell(cIndex + 1);
      const val = normalizeCellValue(table.totals![col.key], col.type);
      cell.value = val;
      cell.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF334155' } },
        bottom: { style: 'double', color: { argb: 'FF334155' } },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.align || (col.type.includes('currency') || col.type.includes('percent') || col.type === 'number' ? 'right' : 'left'),
      };
      const fmt = getNumFmt(col.type);
      if (fmt && typeof val === 'number') cell.numFmt = fmt;
    });
  }

  autoFitColumns(ws);
}

/**
 * Generates a multi-sheet styled Excel workbook from a ReportResult.
 * Sheet 1: Executive Summary (KPIs, Insights, Breakdowns)
 * Subsequent Sheets: Every table in report.tables with auto-filters & number formats.
 */
export async function generateExcel(report: ReportResult): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'PocketTogether';
  workbook.created = new Date(report.meta.generatedAt);

  const usedNames = new Set<string>();

  // ── Sheet 1: Summary ───────────────────────────────────────────────────────
  const summaryWs = workbook.addWorksheet(sanitizeSheetName('Summary', usedNames));
  const summaryCols = 4;

  summaryWs.mergeCells(1, 1, 1, summaryCols);
  const title = summaryWs.getCell(1, 1);
  title.value = report.meta.title.toUpperCase();
  title.font = { size: 18, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summaryWs.getRow(1).height = 36;

  summaryWs.mergeCells(2, 1, 2, summaryCols);
  const sub = summaryWs.getCell(2, 1);
  sub.value = `${report.meta.subtitle}  ·  Generated ${new Date(report.meta.generatedAt).toLocaleString('en-IN')}`;
  sub.font = { size: 10, italic: true, color: { argb: 'FF475569' } };
  sub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  sub.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summaryWs.getRow(2).height = 22;

  let curRow = 4;

  if (report.meta.filterSummary.length > 0) {
    summaryWs.mergeCells(curRow, 1, curRow, summaryCols);
    const fCell = summaryWs.getCell(curRow, 1);
    fCell.value = `Filters: ${report.meta.filterSummary.join('  |  ')}`;
    fCell.font = { size: 9, color: { argb: 'FF64748B' } };
    curRow += 2;
  }

  // KPI Section
  if (report.kpis.length > 0) {
    summaryWs.mergeCells(curRow, 1, curRow, summaryCols);
    const kHeader = summaryWs.getCell(curRow, 1);
    kHeader.value = 'KEY METRICS';
    kHeader.font = { bold: true, size: 11, color: { argb: 'FF0F172A' } };
    kHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    summaryWs.getRow(curRow).height = 22;
    curRow++;

    for (const kpi of report.kpis) {
      const r = summaryWs.getRow(curRow);
      r.getCell(1).value = kpi.label;
      r.getCell(1).font = { bold: true, color: { argb: 'FF334155' } };

      const valCell = r.getCell(2);
      valCell.value = kpi.value;
      valCell.font = { bold: true, size: 11, color: { argb: 'FF0F172A' } };
      valCell.alignment = { horizontal: 'right' };
      const fmt = getNumFmt(kpi.format);
      if (fmt && typeof kpi.value === 'number') valCell.numFmt = fmt;

      if (kpi.subtext) {
        summaryWs.mergeCells(curRow, 3, curRow, 4);
        r.getCell(3).value = kpi.subtext;
        r.getCell(3).font = { size: 9, italic: true, color: { argb: 'FF64748B' } };
      }

      r.height = 20;
      for (let c = 1; c <= 4; c++) {
        r.getCell(c).border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } };
      }
      curRow++;
    }
    curRow++;
  }

  // Insights Section
  if (report.insights.length > 0) {
    summaryWs.mergeCells(curRow, 1, curRow, summaryCols);
    const iHeader = summaryWs.getCell(curRow, 1);
    iHeader.value = 'SMART INSIGHTS';
    iHeader.font = { bold: true, size: 11, color: { argb: 'FF0F172A' } };
    iHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    summaryWs.getRow(curRow).height = 22;
    curRow++;

    for (const ins of report.insights) {
      summaryWs.mergeCells(curRow, 1, curRow, summaryCols);
      const cell = summaryWs.getCell(curRow, 1);
      cell.value = `• ${ins.title} — ${ins.detail}`;
      cell.font = { size: 10, color: { argb: 'FF334155' } };
      cell.alignment = { wrapText: true, vertical: 'middle' };
      summaryWs.getRow(curRow).height = 20;
      curRow++;
    }
    curRow++;
  }

  // Breakdowns
  for (const section of report.breakdowns) {
    if (section.items.length === 0) continue;
    summaryWs.mergeCells(curRow, 1, curRow, summaryCols);
    const bTitle = summaryWs.getCell(curRow, 1);
    bTitle.value = section.title.toUpperCase();
    bTitle.font = { bold: true, size: 11, color: { argb: 'FF0F172A' } };
    bTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    summaryWs.getRow(curRow).height = 22;
    curRow++;

    const hRow = summaryWs.getRow(curRow);
    hRow.values = ['Name', 'Count', 'Amount', 'Share %'];
    hRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    hRow.height = 20;
    for (let c = 1; c <= 4; c++) {
      hRow.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
      hRow.getCell(c).alignment = { horizontal: c === 1 ? 'left' : 'right', vertical: 'middle' };
    }
    curRow++;

    for (const item of section.items) {
      const r = summaryWs.getRow(curRow);
      r.getCell(1).value = item.label;
      r.getCell(2).value = item.count;
      r.getCell(2).numFmt = '#,##0';
      r.getCell(2).alignment = { horizontal: 'right' };
      r.getCell(3).value = item.amount;
      r.getCell(3).numFmt = '#,##0.00';
      r.getCell(3).alignment = { horizontal: 'right' };
      r.getCell(4).value = item.percentage;
      r.getCell(4).numFmt = '0.00"%"';
      r.getCell(4).alignment = { horizontal: 'right' };
      r.height = 18;
      curRow++;
    }

    const totalRow = summaryWs.getRow(curRow);
    totalRow.getCell(1).value = 'Total';
    totalRow.getCell(2).value = section.items.reduce((s, i) => s + i.count, 0);
    totalRow.getCell(2).numFmt = '#,##0';
    totalRow.getCell(3).value = section.total;
    totalRow.getCell(3).numFmt = '#,##0.00';
    totalRow.getCell(4).value = section.total > 0 ? 100 : 0;
    totalRow.getCell(4).numFmt = '0.00"%"';
    totalRow.font = { bold: true };
    for (let c = 1; c <= 4; c++) {
      totalRow.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      totalRow.getCell(c).alignment = { horizontal: c === 1 ? 'left' : 'right' };
    }
    curRow += 2;
  }

  autoFitColumns(summaryWs);

  // ── Data Sheets: One clean worksheet per table ─────────────────────────────
  for (const table of report.tables) {
    const sName = sanitizeSheetName(table.title, usedNames);
    writeTableSheet(workbook, sName, table, report);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
