import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChatClient } from '../chatClient';
import { loadChat, type Message, saveChat, type SavedChat, turnsOf } from '../chat/chatStore';
import { DATA_QUESTIONS, GUIDE, type MessageAction, NEEDS_KEY, OPEN_SETTINGS, readReply, WELCOME } from '../chat/stellaGuide';
import { stellaPrompt } from '../chat/stellaPrompt';
import { EvidenceText } from '../evidence/EvidenceChip';
import { useReport } from '../report/ReportContext';
import type { SearchTarget } from '../search/searchIndex';
import { useAiConfig } from '../settings/AiConfigContext';
import { useTheme } from '../theme/ThemeContext';
import { fonts, SQUARE } from '../theme/themes';
import { HEADER_HEIGHT } from './AppHeader';
import { GlassButton } from './Glass';
import { Icon } from './Icon';

const PANEL_WIDTH = 400;
/** Below this window width the panel fills the screen. */
const FULL_SCREEN_BELOW = 700;
const LAUNCHER_SIZE = 56;

interface Conversation {
  /** Goes up when a new conversation starts, so late replies to the old one are dropped. */
  id: number;
  messages: Message[];
  sending: boolean;
}

const nextConversation = (c: Conversation): Conversation => ({ id: c.id + 1, messages: [], sending: false });

/** The conversation with Stella, starting from the saved one. It lives above the panel, so closing the panel keeps it. */
function useStella(saved: SavedChat) {
  const { savedAi } = useAiConfig();
  const { report, removals } = useReport();
  const system = useMemo(() => stellaPrompt(report), [report]);

  const { client, setupError } = useMemo(() => {
    if (!savedAi.apiKey.trim()) return { client: null, setupError: null };
    try {
      return { client: new ChatClient(savedAi.apiKey, savedAi.model), setupError: null };
    } catch (e) {
      return { client: null, setupError: e instanceof Error ? e.message : String(e) };
    }
  }, [savedAi.apiKey, savedAi.model]);

  // What the conversation is held with. A chat saved with another provider or model isn't picked up.
  const ai = client ? `${client.provider.id}:${client.model}` : '';
  const [conversation, setConversation] = useState<Conversation>(() => ({
    id: 0,
    messages: saved.ai === ai ? saved.messages : [],
    sending: false,
  }));

  // New key or model, or a report was removed (the chat may quote it) → fresh conversation.
  // (Adjusting state during render, not in an effect.)
  const [prev, setPrev] = useState({ client, removals });
  if (client !== prev.client || removals !== prev.removals) {
    setPrev({ client, removals });
    setConversation(nextConversation);
  }
  useEffect(() => {
    client?.reset();
  }, [client, removals]);

  const { id, messages, sending } = conversation;
  useEffect(() => {
    saveChat({ ai, messages });
  }, [ai, messages]);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;
    const add = (done: boolean, ...added: Message[]) =>
      setConversation((c) => (c.id === id ? { ...c, sending: !done, messages: [...c.messages, ...added] } : c));
    const question: Message = { role: 'user', text };

    if (!client) {
      const guide = GUIDE.find((g) => g.question === text);
      add(
        true,
        question,
        guide
          ? { role: 'assistant', text: guide.answer, actions: guide.action && [guide.action] }
          : { role: 'assistant', text: setupError ?? NEEDS_KEY, actions: [OPEN_SETTINGS] },
      );
      return;
    }

    add(false, question);
    try {
      add(true, { role: 'assistant', ...readReply(await client.send(text, system, turnsOf(messages))) });
    } catch (e) {
      add(true, { role: 'error', text: e instanceof Error ? e.message : 'Something went wrong.' });
    }
  };

  const clear = () => {
    client?.reset();
    setConversation(nextConversation);
  };

  // With a key, suggestions are starters. Without one, they are all Stella can answer, so the rest stay on offer.
  const guideQuestions = GUIDE.map((g) => g.question);
  const suggestions = client
    ? messages.length
      ? []
      : [...(report ? DATA_QUESTIONS : []), ...guideQuestions]
    : guideQuestions.filter((q) => !messages.some((m) => m.role === 'user' && m.text === q));

  return { client, setupError, hasReport: !!report, messages, sending, suggestions, send, clear };
}

/** The button at the bottom right of every page, and the side panel it opens to chat with Stella. */
export function StellaChat({ onNavigate }: { onNavigate: (target: SearchTarget) => void }) {
  const { loaded } = useAiConfig();
  const [saved, setSaved] = useState<SavedChat | null>(null);
  useEffect(() => {
    loadChat().then(setSaved);
  }, []);
  // Wait for the saved key too: a key arriving later would look like a new one and clear the chat.
  return loaded && saved ? <Stella saved={saved} onNavigate={onNavigate} /> : null;
}

function Stella({ saved, onNavigate }: { saved: SavedChat; onNavigate: (target: SearchTarget) => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const fullScreen = width < FULL_SCREEN_BELOW;
  const stella = useStella(saved);

  const [open, setOpen] = useState(false);
  // Stays true while the panel slides out.
  const [shown, setShown] = useState(false);
  const [draft, setDraft] = useState('');
  const [slide] = useState(() => new Animated.Value(0));
  const panelRef = useRef<ViewInstance>(null);
  const launcherRef = useRef<ViewInstance>(null);

  const show = () => {
    setOpen(true);
    setShown(true);
    Animated.timing(slide, { toValue: 1, duration: 200, useNativeDriver: true }).start();
  };
  const close = () => {
    setOpen(false);
    Animated.timing(slide, { toValue: 0, duration: 160, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setShown(false);
    });
    // Keyboard users land back on the button that opened the panel.
    if (Platform.OS === 'web') setTimeout(() => launcherRef.current?.focus(), 0);
  };

  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!open) return;
    if (Platform.OS !== 'web') {
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        closeRef.current();
        return true;
      });
      return () => back.remove();
    }
    // Escape closes the panel, unless it is meant for something else (the search box, a pop-up).
    // Caught on the way down, because text inputs keep their key events from bubbling up.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[aria-modal="true"]')) return;
      const panel = panelRef.current as unknown as HTMLElement | null;
      const at = e.target as HTMLElement | null;
      if (at === document.body || panel?.contains(at)) closeRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);

  const followAction = (action: MessageAction) => {
    // On a phone the panel hides the page it just opened.
    if (fullScreen) close();
    onNavigate(action.target);
  };

  const submit = () => {
    if (!draft.trim() || stella.sending) return;
    stella.send(draft);
    setDraft('');
  };

  const panelWidth = fullScreen ? width : PANEL_WIDTH + insets.right;

  return (
    <>
      {!open ? (
        <Pressable
          ref={launcherRef}
          onPress={show}
          accessibilityRole="button"
          accessibilityLabel="Chat with Stella"
          style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [
            styles.launcher,
            {
              right: insets.right + 20,
              bottom: insets.bottom + 20,
              backgroundColor: c.buttonBg,
              borderColor: c.glassBorder,
              shadowColor: c.shadow,
              transform: [{ scale: pressed ? 0.96 : hovered ? 1.05 : 1 }],
            },
          ]}
        >
          <Icon name="stella" size={28} color={c.buttonText} />
        </Pressable>
      ) : null}

      {shown ? (
        <Animated.View
          ref={panelRef}
          role="dialog"
          accessibilityLabel="Chat with Stella"
          style={[
            styles.panel,
            {
              top: fullScreen ? 0 : HEADER_HEIGHT + insets.top,
              width: panelWidth,
              paddingTop: fullScreen ? insets.top : 0,
              paddingLeft: fullScreen ? insets.left : 0,
              paddingRight: insets.right,
              backgroundColor: c.menu,
              borderLeftColor: c.glassBorder,
              borderLeftWidth: fullScreen ? 0 : 1,
              shadowColor: c.shadow,
              transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [panelWidth, 0] }) }],
            },
          ]}
        >
          <KeyboardAvoidingView behavior="padding" style={styles.flex}>
            <ChatPanel
              stella={stella}
              draft={draft}
              onDraft={setDraft}
              onSubmit={submit}
              onAction={followAction}
              onClose={close}
              bottomInset={insets.bottom}
            />
          </KeyboardAvoidingView>
        </Animated.View>
      ) : null}
    </>
  );
}

function ChatPanel({
  stella,
  draft,
  onDraft,
  onSubmit,
  onAction,
  onClose,
  bottomInset,
}: {
  stella: ReturnType<typeof useStella>;
  draft: string;
  onDraft: (text: string) => void;
  onSubmit: () => void;
  onAction: (action: MessageAction) => void;
  onClose: () => void;
  bottomInset: number;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { client, setupError, hasReport, messages, sending, suggestions, send, clear } = stella;
  const scrollRef = useRef<ScrollViewInstance>(null);
  const canSend = !!draft.trim() && !sending;

  return (
    <>
      <View style={[styles.header, { borderBottomColor: c.glassBorder }]}>
        <Icon name="stella" size={26} color={c.primary} />
        <View style={styles.flex}>
          <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>
            Stella
          </Text>
          <Text numberOfLines={1} style={[styles.status, { color: setupError ? c.danger : c.mutedText }]}>
            {client
              ? `${client.provider.label} · ${client.model}`
              : setupError
                ? 'Check the AI model in Settings'
                : 'Built-in answers · no API key saved'}
          </Text>
        </View>
        {messages.length ? (
          <Pressable onPress={clear} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear chat">
            <Text style={[styles.clear, { color: c.primary }]}>Clear</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close chat">
          <Icon name="close" size={20} color={c.mutedText} />
        </Pressable>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={styles.messages}
        keyboardShouldPersistTaps="handled"
        accessibilityLiveRegion="polite"
        onContentSizeChange={() => {
          if (messages.length) scrollRef.current?.scrollToEnd({ animated: true });
        }}
      >
        <Bubble message={{ role: 'assistant', text: WELCOME }} onAction={onAction} />
        {messages.map((m, i) => (
          <Bubble key={i} message={m} onAction={onAction} />
        ))}
        {sending ? (
          <View
            accessibilityLabel="Stella is replying"
            style={[styles.bubble, styles.theirs, { backgroundColor: c.inputBg, borderColor: c.inputBorder }]}
          >
            <ActivityIndicator size="small" color={c.primary} />
          </View>
        ) : null}
        {suggestions.length ? (
          <View style={styles.suggestions}>
            <Text style={[styles.suggestionsLabel, { color: c.mutedText }]}>You can ask</Text>
            {suggestions.map((q) => (
              <Pressable
                key={q}
                onPress={() => send(q)}
                accessibilityRole="button"
                style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [
                  styles.suggestion,
                  theme.signature && SQUARE,
                  { borderColor: c.inputBorder, backgroundColor: hovered || pressed ? c.inputBg : 'transparent' },
                ]}
              >
                <Text style={[styles.suggestionText, { color: c.primary }]}>{q}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: c.glassBorder, paddingBottom: bottomInset + 12 }]}>
        <View style={styles.inputRow}>
          <TextInput
            value={draft}
            onChangeText={onDraft}
            onSubmitEditing={onSubmit}
            submitBehavior="submit"
            autoFocus={Platform.OS === 'web'}
            placeholder="Ask Stella…"
            placeholderTextColor={c.placeholder}
            accessibilityLabel="Message to Stella"
            returnKeyType="send"
            style={[
              styles.input,
              { color: c.text, backgroundColor: c.inputBg, borderColor: c.inputBorder, borderRadius: theme.radius.input },
            ]}
          />
          <GlassButton label="Send" size="sm" onPress={onSubmit} disabled={!canSend} accessibilityLabel="Send message" />
        </View>
        {client ? (
          <Text style={[styles.privacy, { color: c.mutedText }]}>
            {hasReport ? 'Your messages and the full loaded report go to' : 'Your messages go to'} {client.provider.label}. AI answers can
            be wrong.
          </Text>
        ) : null}
      </View>
    </>
  );
}

function Bubble({ message, onAction }: { message: Message; onAction: (action: MessageAction) => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { role, text, actions } = message;
  const mine = role === 'user';
  return (
    <View
      style={[
        styles.bubble,
        mine ? styles.mine : styles.theirs,
        {
          backgroundColor: mine ? c.buttonBg : c.inputBg,
          borderColor: role === 'error' ? c.danger : mine ? 'transparent' : c.inputBorder,
        },
      ]}
    >
      {role === 'assistant' ? (
        // Evidence IDs open the evidence pop-up. Some models use **bold** despite the instructions.
        <EvidenceText text={text.replace(/\*\*(.+?)\*\*/g, '$1')} style={[styles.bubbleText, { color: c.text }]} />
      ) : (
        <Text selectable style={[styles.bubbleText, { color: role === 'error' ? c.danger : c.buttonText }]}>
          {text}
        </Text>
      )}
      {actions?.length ? (
        <View style={styles.actions}>
          {actions.map((a) => (
            <GlassButton key={a.label} label={a.label} size="sm" variant="ghost" onPress={() => onAction(a)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  launcher: {
    position: 'absolute',
    zIndex: 50,
    width: LAUNCHER_SIZE,
    height: LAUNCHER_SIZE,
    borderRadius: LAUNCHER_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 8,
  },
  panel: {
    position: 'absolute',
    zIndex: 60,
    right: 0,
    bottom: 0,
    shadowOffset: { width: -6, height: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 16,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  title: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  status: { fontFamily: fonts.body, fontSize: 12, marginTop: 1 },
  clear: { fontFamily: fonts.body, fontSize: 13, fontWeight: '600' },
  messages: { gap: 10, padding: 16 },
  bubble: { maxWidth: '88%', borderRadius: 14, borderWidth: 1, paddingVertical: 9, paddingHorizontal: 13 },
  mine: { alignSelf: 'flex-end', borderBottomRightRadius: 4 },
  theirs: { alignSelf: 'flex-start', borderBottomLeftRadius: 4 },
  bubbleText: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  suggestions: { gap: 8, marginTop: 6, alignItems: 'flex-start' },
  suggestionsLabel: { fontFamily: fonts.body, fontSize: 12 },
  suggestion: { borderWidth: 1, borderRadius: 18, paddingVertical: 8, paddingHorizontal: 13 },
  suggestionText: { fontFamily: fonts.body, fontSize: 13, fontWeight: '600' },
  footer: { borderTopWidth: 1, paddingTop: 12, paddingHorizontal: 16 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    outlineStyle: 'none' as any,
  },
  privacy: { fontFamily: fonts.body, fontSize: 11, lineHeight: 15, marginTop: 8 },
});
