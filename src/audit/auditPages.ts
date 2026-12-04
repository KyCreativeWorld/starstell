/** The pages inside the Audit section, shared by the sidebar dropdown and the Audit screen. */
export type AuditPage = 'new' | 'history' | 'evidence' | 'evaluation';

export const AUDIT_PAGES: { key: AuditPage; title: string; short: string; description: string }[] = [
  { key: 'new', title: 'New audit', short: 'New audit', description: 'Run a full audit of a data folder, or a quick demo of a small sample.' },
  { key: 'history', title: 'Audit history', short: 'History', description: 'Past audits and their results.' },
  { key: 'evidence', title: 'Evidence', short: 'Evidence', description: 'Every source file an audit used, and the excerpts behind each finding.' },
  { key: 'evaluation', title: 'Evaluation', short: 'Evaluation', description: 'How well each audit run went, and the built-in checks it passed.' },
];
