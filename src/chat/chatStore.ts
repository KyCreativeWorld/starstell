/**
 * Remembers the conversation with Stella across page reloads and app restarts.
 * Saved to localStorage on web and a JSON file in the app's documents folder on
 * iOS/Android (chats can be longer than the secure store allows). Clear deletes it, and so does removing a report.
 */
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { type MessageAction, PAGE_BUTTONS } from './stellaGuide';

const WEB_KEY = 'starstell.chat';
const NATIVE_FILE = 'starstell-chat.json';
/** Only the latest messages are kept, so a long chat can't fill the device's storage. */
const MAX_MESSAGES = 100;

export interface Message {
  role: 'user' | 'assistant' | 'error';
  text: string;
  actions?: MessageAction[];
}

export interface SavedChat {
  /** The provider and model it was held with ("" without a key). Never the key itself. */
  ai: string;
  messages: Message[];
}

const EMPTY: SavedChat = { ai: '', messages: [] };

function readMessage(v: any): Message | null {
  if (!v || typeof v.text !== 'string' || !['user', 'assistant', 'error'].includes(v.role)) return null;
  // Buttons are looked up again by label, so an old chat can't point at a page that no longer exists.
  const labels: unknown[] = Array.isArray(v.actions) ? v.actions.map((a: any) => a?.label) : [];
  const actions = Object.values(PAGE_BUTTONS).filter((a) => labels.includes(a.label));
  return { role: v.role, text: v.text, ...(actions.length ? { actions } : {}) };
}

export async function loadChat(): Promise<SavedChat> {
  try {
    let json: string | null = null;
    if (Platform.OS === 'web') json = globalThis.localStorage?.getItem(WEB_KEY) ?? null;
    else {
      const f = new File(Paths.document, NATIVE_FILE);
      if (f.exists) json = await f.text();
    }
    const saved = json ? JSON.parse(json) : null;
    if (typeof saved?.ai !== 'string' || !Array.isArray(saved.messages)) return EMPTY;
    const messages = (saved.messages as unknown[]).map(readMessage).filter((m): m is Message => !!m);
    if (messages.at(-1)?.role === 'user') {
      messages.push({ role: 'error', text: 'Starstell was closed or reloaded before this was answered. Please ask again.' });
    }
    return { ai: saved.ai, messages };
  } catch {
    return EMPTY;
  }
}

/** Saves the conversation, or deletes the saved copy when it is empty. */
export async function saveChat({ ai, messages }: SavedChat): Promise<void> {
  try {
    const json = messages.length ? JSON.stringify({ ai, messages: messages.slice(-MAX_MESSAGES) }) : null;
    if (Platform.OS === 'web') {
      if (json) globalThis.localStorage?.setItem(WEB_KEY, json);
      else globalThis.localStorage?.removeItem(WEB_KEY);
      return;
    }
    const f = new File(Paths.document, NATIVE_FILE);
    if (json) {
      if (!f.exists) f.create();
      f.writeSync(json); // Not the async write: it could finish after a later Clear and bring the chat back.
    } else if (f.exists) f.delete();
  } catch {
    // Not fatal: the conversation still works for this session.
  }
}

/** The answered questions, as turns for the AI. Failed ones are left out. */
export function turnsOf(messages: Message[]): { role: 'user' | 'assistant'; content: string }[] {
  return messages.flatMap((m, i) => {
    const reply = messages[i + 1];
    return m.role === 'user' && reply?.role === 'assistant'
      ? [
          { role: 'user' as const, content: m.text },
          { role: 'assistant' as const, content: reply.text },
        ]
      : [];
  });
}
