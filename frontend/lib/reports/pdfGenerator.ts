import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDisplayDate } from './dateUtils';
import type { ReportCellValue, ReportColumn, ReportKPI, ReportResult } from './types';

/**
 * jsPDF's built-in Helvetica font cannot encode the Unicode Rupee glyph (₹),
 * rendering garbled characters. Strip/replace ₹ with "Rs. " for crisp PDF output.
 */
function sanitizePdfText(input: string): string {
  return input.replace(/₹/g, 'Rs. ').replace(/→/g, '->').replace(/·/g, '|').replace(/••/g, '**');
}

function formatPdfCurrency(value: number, signed = false): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value < 0) return `-Rs. ${formatted}`;
  if (signed && value > 0) return `+Rs. ${formatted}`;
  return `Rs. ${formatted}`;
}

function formatPdfKpiValue(kpi: ReportKPI): string {
  if (typeof kpi.value === 'string') return sanitizePdfText(kpi.value);
  switch (kpi.format) {
    case 'currency':
      return formatPdfCurrency(kpi.value, false);
    case 'signed_currency':
      return formatPdfCurrency(kpi.value, true);
    case 'percent':
      return `${kpi.value.toFixed(1)}%`;
    case 'signed_percent':
      return `${kpi.value > 0 ? '+' : ''}${kpi.value.toFixed(1)}%`;
    case 'number':
      return kpi.value.toLocaleString('en-IN');
    default:
      return sanitizePdfText(String(kpi.value));
  }
}

function formatPdfCell(value: ReportCellValue, col: ReportColumn): string {
  if (value === null || value === undefined || value === '') return '-';
  if (col.type === 'date') return formatDisplayDate(String(value));
  if (typeof value === 'number') {
    if (col.type === 'currency') return formatPdfCurrency(value, false);
    if (col.type === 'signed_currency') return formatPdfCurrency(value, true);
    if (col.type === 'percent') return `${value.toFixed(1)}%`;
    if (col.type === 'signed_percent') return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
    return value.toLocaleString('en-IN');
  }
  return sanitizePdfText(String(value));
}

function toneColor(tone?: ReportKPI['tone']): [number, number, number] {
  switch (tone) {
    case 'positive':
      return [16, 185, 129];
    case 'negative':
      return [225, 29, 72];
    case 'warning':
      return [217, 119, 6];
    case 'purple':
      return [126, 34, 206];
    case 'info':
      return [37, 99, 235];
    default:
      return [15, 23, 42];
  }
}

function hexToRgb(hex?: string): [number, number, number] {
  if (!hex) return [59, 130, 246];
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [59, 130, 246];
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [59, 130, 246];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function ensureSpace(doc: jsPDF, currentY: number, needed: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + needed > pageHeight - 18) {
    doc.addPage();
    return 18;
  }
  return currentY;
}

/**
 * Generates a crisp, executive-grade PDF from a ReportResult.
 * Auto-switches to landscape when a table has many columns (8+).
 */
export async function generatePDF(report: ReportResult): Promise<Blob> {
  const maxCols = report.tables.reduce((m, t) => Math.max(m, t.columns.length), 0);
  const orientation = maxCols >= 8 ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  // ── Header Banner ──────────────────────────────────────────────────────────
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 32, 'F');
  // Subtle accent bar
  doc.setFillColor(59, 130, 246);
  doc.rect(0, 32, pageWidth / 2, 1.5, 'F');
  doc.setFillColor(147, 51, 234);
  doc.rect(pageWidth / 2, 32, pageWidth / 2, 1.5, 'F');

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('POCKETTOGETHER  |  FINANCIAL STATEMENT', margin, 10);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text(sanitizePdfText(report.meta.title), margin, 19);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(sanitizePdfText(report.meta.subtitle), margin, 26);

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Generated ${new Date(report.meta.generatedAt).toLocaleString('en-IN')}`,
    pageWidth - margin,
    26,
    { align: 'right' }
  );

  let y = 40;

  // Filter chips line
  if (report.meta.filterSummary.length > 0) {
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizePdfText(`Filters: ${report.meta.filterSummary.join('  |  ')}`),
      margin,
      y
    );
    y += 6;
  }

  // ── KPI Summary Cards ──────────────────────────────────────────────────────
  if (report.kpis.length > 0) {
    const gap = 3;
    const cols = Math.min(4, report.kpis.length);
    const cardW = (contentWidth - gap * (cols - 1)) / cols;
    const cardH = 20;

    y = ensureSpace(doc, y, cardH + 6);
    report.kpis.slice(0, 4).forEach((kpi, idx) => {
      const x = margin + idx * (cardW + gap);
      const [r, g, b] = toneColor(kpi.tone);

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

      // Left accent stripe
      doc.setFillColor(r, g, b);
      doc.rect(x, y + 3, 1.2, cardH - 6, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(sanitizePdfText(kpi.label.toUpperCase()), x + 4, y + 6.5);

      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      const valueText = formatPdfKpiValue(kpi);
      doc.text(valueText, x + 4, y + 13.5, { maxWidth: cardW - 6 });

      if (kpi.subtext) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text(sanitizePdfText(kpi.subtext), x + 4, y + 17.8, { maxWidth: cardW - 6 });
      }
    });

    y += cardH + 8;
  }

  // ── Smart Insights Box ─────────────────────────────────────────────────────
  if (report.insights.length > 0) {
    const boxH = 8 + report.insights.length * 6;
    y = ensureSpace(doc, y, boxH + 6);

    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(191, 219, 254);
    doc.roundedRect(margin, y, contentWidth, boxH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 64, 175);
    doc.text('KEY TAKEAWAYS', margin + 4, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    report.insights.forEach((ins, idx) => {
      const line = sanitizePdfText(`- ${ins.title}: ${ins.detail}`);
      doc.text(line, margin + 4, y + 10.5 + idx * 5.8, { maxWidth: contentWidth - 8 });
    });

    y += boxH + 8;
  }

  // ── Horizontal Bar Breakdown Chart (exact, overlap-free) ───────────────────
  const primaryBreakdown = report.breakdowns[0];
  if (primaryBreakdown && primaryBreakdown.items.length > 0 && primaryBreakdown.total > 0) {
    const topItems = primaryBreakdown.items.slice(0, 7);
    const needed = 12 + topItems.length * 7;
    y = ensureSpace(doc, y, needed + 4);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(primaryBreakdown.title), margin, y);
    y += 5;

    const labelW = 48;
    const valueW = 44;
    const barMaxW = Math.max(30, contentWidth - labelW - valueW - 4);
    const maxVal = Math.max(...topItems.map((i) => i.amount), 1);

    topItems.forEach((item) => {
      const [r, g, b] = hexToRgb(item.color);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      const label = sanitizePdfText(item.label).slice(0, 26);
      doc.text(label, margin, y + 3.5);

      // Background track
      const barX = margin + labelW;
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(barX, y, barMaxW, 4.2, 1, 1, 'F');

      // Value bar
      const fillW = Math.max(1, (item.amount / maxVal) * barMaxW);
      doc.setFillColor(r, g, b);
      doc.roundedRect(barX, y, fillW, 4.2, 1, 1, 'F');

      // Right label
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(30, 41, 59);
      doc.text(
        `${formatPdfCurrency(item.amount)} (${item.percentage.toFixed(1)}%)`,
        pageWidth - margin,
        y + 3.3,
        { align: 'right' }
      );
      y += 6.6;
    });

    y += 5;
  }

  // ── Data Tables ────────────────────────────────────────────────────────────
  for (const table of report.tables) {
    y = ensureSpace(doc, y, 22);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(table.title), margin, y);
    y += 3.5;

    if (table.rows.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(sanitizePdfText(table.emptyMessage || 'No records available.'), margin, y + 4);
      y += 10;
      continue;
    }

    const head = [table.columns.map((c) => sanitizePdfText(c.label))];
    const body = table.rows.map((row) =>
      table.columns.map((col) => formatPdfCell(row[col.key], col))
    );
    const foot = table.totals
      ? [table.columns.map((col) => formatPdfCell(table.totals![col.key], col))]
      : undefined;

    const columnStyles: Record<number, { halign: 'left' | 'center' | 'right' }> = {};
    table.columns.forEach((col, i) => {
      const halign =
        col.align ||
        (col.type.includes('currency') || col.type.includes('percent') || col.type === 'number'
          ? 'right'
          : 'left');
      columnStyles[i] = { halign };
    });

    autoTable(doc, {
      startY: y,
      head,
      body,
      foot,
      showFoot: 'lastPage',
      margin: { left: margin, right: margin, bottom: 16 },
      styles: {
        fontSize: orientation === 'landscape' ? 7.5 : 8,
        cellPadding: 2.2,
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.1,
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: [226, 232, 240],
        textColor: [15, 23, 42],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles,
      didParseCell: (data) => {
        if (data.section === 'body') {
          const col = table.columns[data.column.index];
          const raw = table.rows[data.row.index]?.[col?.key];
          if ((col?.type === 'signed_currency' || col?.type === 'signed_percent') && typeof raw === 'number') {
            if (raw > 0) data.cell.styles.textColor = [21, 128, 61];
            else if (raw < 0) data.cell.styles.textColor = [185, 28, 28];
          }
          if (col?.type === 'badge' && typeof raw === 'string') {
            const up = raw.toUpperCase();
            if (up === 'OVER' || up === 'BREACH') data.cell.styles.textColor = [185, 28, 28];
            else if (up === 'NEAR LIMIT' || up === 'WARNING') data.cell.styles.textColor = [180, 83, 9];
            else if (up === 'ON TRACK' || up === 'SAFE' || up === 'INCOME') data.cell.styles.textColor = [21, 128, 61];
          }
        }
      },
    });

    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    y = (lastY ?? y + 20) + 9;
  }

  // ── Running Page Footers ───────────────────────────────────────────────────
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('PocketTogether · Generated locally on your device', margin, pageHeight - 6.5);
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - margin, pageHeight - 6.5, { align: 'right' });
  }

  return doc.output('blob');
}
