/**
 * Report export: as a PDF (the default) or as Markdown. Both use the report
 * layout the Report tab reads, so an exported file can be uploaded back in.
 */
import { canDownload, downloadFiles } from '../audit/download';
import type { DriveFile } from '../audit/googleDrive.types';
import { markdownToPdf } from './pdf/writePdf';
import { savePdf } from './pdfStore';
import { reportToMarkdown } from './reportMarkdown';
import type { Report } from './types';

export type ReportFormat = 'pdf' | 'md';

export { canDownload as canExportReport };

/** A short name for files, e.g. "Sample Co report". */
export const reportBaseName = (report: Report) =>
  `${report.client ?? report.title ?? report.fileName.replace(/\.(pdf|md|markdown)$/i, '')} report`;

/** A Markdown document as export files: the PDF (first) and the Markdown. */
export function markdownFiles(md: string, title: string, name = 'report'): DriveFile[] {
  return [
    { name: `${name}.pdf`, mimeType: 'application/pdf', content: markdownToPdf(md, { title }) },
    { name: `${name}.md`, mimeType: 'text/markdown', content: md },
  ];
}

/** Downloads a Markdown document as a PDF (default) or as Markdown. */
export function downloadMarkdown(md: string, title: string, format: ReportFormat = 'pdf', name?: string) {
  // "Acme demo report" downloads as Acme_demo_report.pdf, not Acme_demo_report_report.pdf.
  const [pdf, markdown] = markdownFiles(md, title, name ?? (/\breport\s*$/i.test(title) ? '' : 'report'));
  downloadFiles([format === 'pdf' ? pdf : markdown], title);
}

/** Downloads a loaded report as a PDF (default) or as Markdown. */
export function downloadReport(report: Report, format: ReportFormat = 'pdf') {
  downloadMarkdown(reportToMarkdown(report), reportBaseName(report), format);
}

/** Keeps a PDF made from the report for the Report tab's PDF view (for reports that didn't come from a file). */
export async function rememberReportPdf(report: Report): Promise<void> {
  await savePdf(markdownToPdf(reportToMarkdown(report), { title: reportBaseName(report) }));
}
