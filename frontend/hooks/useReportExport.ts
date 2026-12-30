'use client';

import { useState, useCallback } from 'react';
import {
  buildReportFilename,
  exportReport,
  generateReportBlob,
  type ReportFilters,
  type ReportFormat,
  type ReportResult,
  type ReportType,
} from '@/lib/reports';

interface UseReportExportReturn {
  exportReport: (type: ReportType, format: ReportFormat, filters: ReportFilters) => Promise<void>;
  exportPreparedReport: (
    report: ReportResult,
    format: ReportFormat,
    options?: { tableId?: string }
  ) => Promise<void>;
  sharePreparedReport: (
    report: ReportResult,
    format: ReportFormat,
    options?: { tableId?: string }
  ) => Promise<void>;
  shareReport: (blob: Blob, filename: string) => Promise<void>;
  isLoading: boolean;
  error: string | null;
  clearError: () => void;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 150);
}

export function useReportExport(): UseReportExportReturn {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const handleExport = useCallback(
    async (type: ReportType, format: ReportFormat, filters: ReportFilters): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        const { blob, report } = await exportReport(type, format, filters);
        const filename = buildReportFilename(
          type,
          format,
          report.meta.startDate,
          report.meta.endDate,
          report.meta.usesDateRange
        );
        downloadBlob(blob, filename);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to export report';
        console.error('Report export error:', err);
        setError(message);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const handleExportPrepared = useCallback(
    async (
      report: ReportResult,
      format: ReportFormat,
      options?: { tableId?: string }
    ): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        const blob = await generateReportBlob(report, format, options);
        const filename = buildReportFilename(
          report.meta.type,
          format,
          report.meta.startDate,
          report.meta.endDate,
          report.meta.usesDateRange
        );
        downloadBlob(blob, filename);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to export report';
        console.error('Report export error:', err);
        setError(message);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const shareReport = useCallback(async (blob: Blob, filename: string): Promise<void> => {
    try {
      const file = new File([blob], filename, { type: blob.type });
      if (
        typeof navigator !== 'undefined' &&
        navigator.share &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: 'PocketTogether Financial Report',
          text: filename,
        });
      } else {
        downloadBlob(blob, filename);
      }
    } catch (err: unknown) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        console.error('Report share error:', err);
        downloadBlob(blob, filename);
      }
    }
  }, []);

  const handleSharePrepared = useCallback(
    async (
      report: ReportResult,
      format: ReportFormat,
      options?: { tableId?: string }
    ): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        const blob = await generateReportBlob(report, format, options);
        const filename = buildReportFilename(
          report.meta.type,
          format,
          report.meta.startDate,
          report.meta.endDate,
          report.meta.usesDateRange
        );
        await shareReport(blob, filename);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to share report';
        console.error('Report share error:', err);
        setError(message);
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [shareReport]
  );

  return {
    exportReport: handleExport,
    exportPreparedReport: handleExportPrepared,
    sharePreparedReport: handleSharePrepared,
    shareReport,
    isLoading,
    error,
    clearError,
  };
}
