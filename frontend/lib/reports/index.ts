import { fetchReportData, loadReportDataset } from './reportDataFetcher';
import { buildReport } from './reportEngine';
import { generatePDF } from './pdfGenerator';
import { generateExcel } from './excelGenerator';
import { generateCSV } from './csvGenerator';
import type { ReportFilters, ReportFormat, ReportResult, ReportType } from './types';

/**
 * Renders an already-computed ReportResult into a downloadable Blob.
 */
export async function generateReportBlob(
  report: ReportResult,
  format: ReportFormat,
  options?: { tableId?: string }
): Promise<Blob> {
  switch (format) {
    case 'PDF':
      return generatePDF(report);
    case 'EXCEL':
      return generateExcel(report);
    case 'CSV':
      return generateCSV(report, options?.tableId);
    default:
      throw new Error(`Unsupported export format: ${format}`);
  }
}

/**
 * Fetches fresh local PouchDB data, computes the report, and renders it to a Blob.
 */
export async function exportReport(
  type: ReportType,
  format: ReportFormat,
  filters: ReportFilters
): Promise<{ blob: Blob; report: ReportResult }> {
  const report = await fetchReportData(type, filters);
  const blob = await generateReportBlob(report, format);
  return { blob, report };
}

export {
  buildReport,
  fetchReportData,
  loadReportDataset,
  generatePDF,
  generateExcel,
  generateCSV,
};
export * from './types';
export * from './dateUtils';
