/**
 * What Stella says without the AI: the welcome bubble and the pre-written
 * answers to the suggested questions. The same answers go into the AI's
 * instructions (stellaPrompt.ts), so both give the same facts.
 *
 * Keep these in step with the app: they name its pages, buttons and audit steps.
 */
import type { SearchTarget } from '../search/searchIndex';

/** Shown as Stella's first message. It isn't sent to the AI as part of the conversation. */
export const WELCOME =
  "Hello, and welcome to Starstell! I'm Stella. I can answer any questions you have, clarify data for you, " +
  'show you how to use the website, or explain how the audits work.';

export interface MessageAction {
  label: string;
  target: SearchTarget;
}

export interface GuideAnswer {
  question: string;
  answer: string;
  action?: MessageAction;
}

export const OPEN_SETTINGS: MessageAction = { label: 'Open Settings', target: { tab: 'settings' } };

/** Pages the AI can offer a button for, by the name it uses in a marker such as [[open:solutions]]. */
export const PAGE_BUTTONS: Record<string, MessageAction> = {
  dashboard: { label: 'Open Dashboard', target: { tab: 'home' } },
  report: { label: 'Open Report', target: { tab: 'report' } },
  bottlenecks: { label: 'Open Bottlenecks', target: { tab: 'bottlenecks' } },
  skills: { label: 'Open Skills', target: { tab: 'skills' } },
  timelines: { label: 'Open Timelines', target: { tab: 'timelines' } },
  solutions: { label: 'Open Solutions', target: { tab: 'solutions' } },
  'new-audit': { label: 'Open New audit', target: { tab: 'audit', auditPage: 'new' } },
  history: { label: 'Open Audit history', target: { tab: 'audit', auditPage: 'history' } },
  evidence: { label: 'Open Evidence', target: { tab: 'audit', auditPage: 'evidence' } },
  evaluation: { label: 'Open Evaluation', target: { tab: 'audit', auditPage: 'evaluation' } },
  settings: OPEN_SETTINGS,
};

const MAX_BUTTONS = 2;

/** Splits an AI reply into its text and the page buttons it asked for. Markers for unknown pages are dropped. */
export function readReply(reply: string): { text: string; actions: MessageAction[] } {
  const pages = new Set<string>();
  const text = reply
    .replace(/[ \t]*\[\[\s*open\s*:\s*([^\]]*?)\s*\]\]/gi, (_marker, page: string) => {
      const key = page.toLowerCase();
      if (Object.hasOwn(PAGE_BUTTONS, key)) pages.add(key);
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const actions = [...pages].slice(0, MAX_BUTTONS).map((p) => PAGE_BUTTONS[p]);
  return { text: text || (actions.length ? 'You can open it here:' : '(No text in the response.)'), actions };
}

export const NEEDS_KEY =
  'I need an AI API key to answer that. Add one in Settings under AI Model, press Save connections, then ask me again. ' +
  'The suggested questions work without a key.';

/** Suggested questions with a pre-written answer, used when no API key is saved. */
export const GUIDE: GuideAnswer[] = [
  {
    question: 'How do audits work?',
    answer:
      'An audit turns workplace files, such as calendars, timesheets, bookings, chat and CRM exports, into a report. ' +
      'A full AI audit has five phases:\n\n' +
      '1. Rebuild how the work happened from your files, and group it into tasks.\n' +
      "2. Measure where each team's time goes, and compare the teams.\n" +
      '3. Find the bottlenecks, and work out what each one costs.\n' +
      '4. Suggest fixes, with their costs and savings.\n' +
      '5. Write the report and a scorecard for each team.\n\n' +
      'To see the records behind the findings, open Audit, then Evidence.',
    action: { label: 'Open Evidence', target: { tab: 'audit', auditPage: 'evidence' } },
  },
  {
    question: 'How do I run an audit?',
    answer:
      '1. Open Audit in the sidebar, then New audit.\n' +
      '2. Choose Full audit, or Demo for a quick look at a small sample.\n' +
      '3. Name the report and choose the folder with your data.\n' +
      '4. Press Start audit (or Run demo audit).\n\n' +
      'A demo usually takes 3 to 8 minutes. A full audit is designed to take 30 to 60 minutes, and you can pause and resume it. ' +
      'Both need an AI API key saved in Settings. The Starstell engine option in a full audit needs no key, ' +
      'but it only reads a specially prepared export.',
    action: { label: 'Open New audit', target: { tab: 'audit', auditPage: 'new' } },
  },
  {
    question: 'What does each page show?',
    answer:
      '- Dashboard: the key numbers from your report. Press Edit dashboard to change the cards.\n' +
      '- Report: your teams as a map of stars, plus the full report. You can also upload a PDF or Markdown report here.\n' +
      '- Bottlenecks: where time and money are lost, ranked.\n' +
      '- Skills: your teams and where reskilling could help.\n' +
      "- Timelines: when meetings happen and where each team's hours go (after a full audit).\n" +
      '- Solutions: every suggested fix, which you can approve or defer.\n' +
      '- Audit: run a new audit, and see past audits, evidence and quality checks.\n' +
      '- Settings: your profile, theme, AI key and data folder.',
  },
  {
    question: 'Where does my data go?',
    answer:
      'Starstell has no server of its own. Your files are read on this device, and your reports are saved here.\n\n' +
      '- AI audits send data from your files to the AI provider whose key you saved. The first step of a full audit sees real names, ' +
      'to work out who is who. Later steps use person IDs instead. A demo sends its sample as it is.\n' +
      '- When you chat with me using an API key, your messages and the loaded report go to that provider, including any names in the report. ' +
      'Our conversation is saved on this device until you press Clear or remove a report.\n' +
      '- Audits with the Starstell engine use no AI.\n' +
      '- Results are saved to Google Drive only if you set a Drive folder in Settings.',
  },
];

/** Suggested when a report is loaded and there is an API key to answer with. */
export const DATA_QUESTIONS = ['Which bottleneck costs the most?', 'Which fix pays for itself fastest?'];
