/**
 * One prompt to the AI provider saved in Settings, as a fresh conversation
 * (nothing carries over between calls). Works with every provider the app
 * supports:
 * - Anthropic: the Anthropic SDK, streamed, with up to 128K output tokens.
 * - OpenAI, Gemini, xAI, Groq, OpenRouter: their OpenAI-style Chat Completions
 *   endpoint, streamed where the platform allows.
 * Rate limits and server errors are retried with backoff. A request that goes
 * silent (no bytes for several minutes: a dead connection after the computer
 * slept, a stuck proxy) is given up and retried, instead of waiting forever.
 */
import Anthropic from '@anthropic-ai/sdk';
import { detectProvider, type ProviderInfo } from '../../aiProvider';
import { describeAnthropicError, FALLBACK_MODELS } from '../../chatClient';

export class AuditRunError extends Error {}

/**
 * A failure that should pass on its own: the connection dropped (the computer
 * slept, Wi-Fi went down) or the provider stayed busy through the client's own
 * retries. The audit waits and tries again instead of stopping.
 */
export class TemporaryError extends AuditRunError {
  constructor(
    message: string,
    readonly kind: 'connection' | 'busy',
  ) {
    super(message);
  }
}

/** Rough tokens from characters. Errs high, so size checks err safe. */
export const estimateTokens = (chars: number) => Math.ceil(chars / 3);

export interface ModelReply {
  text: string;
  /** The reply parsed as JSON, or null if it wasn't valid JSON or was cut off. */
  json: unknown | null;
  /** end_turn, max_tokens (cut off), or the provider's own reason. */
  stopReason: string | null;
  model: string;
  /** null where the provider didn't report usage. */
  usage: { inputTokens: number | null; outputTokens: number | null };
}

export interface CallArgs {
  system: string;
  blocks: string[];
  /**
   * json (default): the reply should be one JSON object; providers with a JSON
   * mode are asked to use it. text: free text, such as a Markdown report.
   */
  format?: 'json' | 'text';
  signal?: AbortSignal;
  onChars?: (chars: number) => void;
}

export interface ModelClient {
  provider: ProviderInfo;
  model: string;
  call(args: CallArgs): Promise<ModelReply>;
}

export function createModelClient(apiKey: string, model: string): ModelClient {
  const provider = detectProvider(apiKey);
  if (!provider) {
    throw new AuditRunError(
      "Couldn't tell which AI provider the saved key belongs to. Supported: Anthropic, OpenAI, Google Gemini, xAI, Groq, OpenRouter.",
    );
  }
  const chosen = model.trim() || provider.defaultModel;
  if (!chosen) throw new AuditRunError(`Enter a model name in Settings to run an audit with ${provider.label}.`);
  const key = apiKey.trim();

  if (provider.id === 'anthropic') {
    return { provider, model: chosen, call: (a) => callAnthropic(key, chosen, a) };
  }
  return { provider, model: chosen, call: (a) => callOpenAICompatible(provider, key, chosen, a) };
}

// ---------------------------------------------------------------------------
// Anthropic
// ---------------------------------------------------------------------------

async function callAnthropic(apiKey: string, model: string, { system, blocks, signal, onChars }: CallArgs): Promise<ModelReply> {
  // Anthropic sends a ping every few seconds while the model thinks, so a few silent minutes means a dead connection.
  const watch = watchedFetch(ANTHROPIC_IDLE_MS);
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 4, fetch: watch.fetch });
  const stream = client.beta.messages.stream(
    {
      model,
      max_tokens: 128_000,
      system,
      messages: [{ role: 'user', content: blocks.map((text) => ({ type: 'text' as const, text })) }],
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
      // On a safety decline, the API re-runs the request on a suitable fallback model.
      ...(FALLBACK_MODELS.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    },
    { signal },
  );
  stream.on('text', (_d, snapshot) => onChars?.(snapshot.length));

  let final: Anthropic.Beta.BetaMessage;
  try {
    final = await stream.finalMessage();
  } catch (e) {
    if (signal?.aborted) throw e;
    if (watch.timedOut) throw new TemporaryError(silentMessage('Anthropic', ANTHROPIC_IDLE_MS), 'connection');
    const message = describeAnthropicError(e, model);
    // A dropped connection, or a network error mid-stream (not an API error).
    if (e instanceof Anthropic.APIConnectionError || !(e instanceof Anthropic.APIError)) throw new TemporaryError(message, 'connection');
    if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError || e.status === 529) {
      throw new TemporaryError(message, 'busy');
    }
    throw new AuditRunError(message);
  }
  if (final.stop_reason === 'refusal') throw new AuditRunError('The model declined to process this data.');

  const text = final.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  return {
    text,
    json: final.stop_reason === 'max_tokens' ? null : parseJson(text),
    stopReason: final.stop_reason,
    model: final.model,
    usage: { inputTokens: final.usage.input_tokens, outputTokens: final.usage.output_tokens },
  };
}

// ---------------------------------------------------------------------------
// OpenAI-style Chat Completions (OpenAI, Gemini, xAI, Groq, OpenRouter)
// ---------------------------------------------------------------------------

const RETRYABLE = new Set([408, 409, 429, 500, 502, 503, 504, 529]);

async function callOpenAICompatible(
  provider: ProviderInfo,
  apiKey: string,
  model: string,
  { system, blocks, format = 'json', signal, onChars }: CallArgs,
): Promise<ModelReply> {
  // OpenAI's JSON mode requires the word "JSON" somewhere in the messages.
  const systemText = format === 'json' && !/json/i.test(system + blocks.join(' ')) ? `${system}\n\nReply with a JSON object.` : system;
  // These endpoints send nothing while a reasoning model thinks, so the silence allowed is longer.
  const watch = watchedFetch(CHAT_IDLE_MS);
  const send = (jsonMode: boolean) =>
    watch.fetch(provider.endpoint!, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        stream: true,
        messages: [
          { role: 'system', content: systemText },
          { role: 'user', content: blocks.join('\n\n') },
        ],
        // Asks for valid JSON where the model supports it. No max-token setting:
        // limits differ per model, and too high a value is an error on some.
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

  // Free-text replies (a Markdown report) must not be forced into JSON.
  let jsonMode = format === 'json';
  let res: Response | null = null;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await send(jsonMode);
    } catch (e) {
      if (signal?.aborted) throw e;
      // A silent request already waited minutes; the audit's own retry takes it from here.
      if (watch.timedOut) throw new TemporaryError(silentMessage(provider.label, CHAT_IDLE_MS), 'connection');
      if (attempt < 3) {
        await sleep(2000 * 2 ** attempt, signal);
        continue;
      }
      throw new TemporaryError(
        `Couldn't reach ${provider.label}. Check your connection; some providers also block requests made directly from a web page.`,
        'connection',
      );
    }
    if (res.ok) break;
    const detail = await errorDetail(res);
    // Some models (or OpenRouter routes) don't support JSON mode, and each words the error
    // differently. The prompt already asks for JSON, so any 400 retries once without it.
    if (res.status === 400 && jsonMode) {
      jsonMode = false;
      continue;
    }
    if (RETRYABLE.has(res.status) && attempt < 4) {
      const after = Number(res.headers.get('retry-after'));
      await sleep(after > 0 ? after * 1000 : 2000 * 2 ** attempt, signal);
      continue;
    }
    const message = describeHttpError(provider, res.status, detail);
    throw RETRYABLE.has(res.status) ? new TemporaryError(message, 'busy') : new AuditRunError(message);
  }

  let reply: ChatReply;
  try {
    reply = await readChatStream(res!, (n) => onChars?.(n));
  } catch (e) {
    if (signal?.aborted || e instanceof AuditRunError) throw e;
    if (watch.timedOut) throw new TemporaryError(silentMessage(provider.label, CHAT_IDLE_MS), 'connection');
    throw new TemporaryError(
      `The connection to ${provider.label} closed partway through the reply, from its server or from the network in between.`,
      'connection',
    );
  }
  const text = reply.text.trim();
  if (!text && reply.refusal) throw new AuditRunError(`The model declined to process this data: ${reply.refusal}`);
  if (reply.finishReason === 'content_filter') throw new AuditRunError(`${provider.label} stopped the reply with its content filter.`);
  const cutOff = reply.finishReason === 'length';
  return {
    text,
    json: cutOff ? null : parseJson(text),
    // Reported in Anthropic's terms so logs read the same for every provider.
    stopReason: cutOff ? 'max_tokens' : reply.finishReason === 'stop' ? 'end_turn' : reply.finishReason,
    model: reply.model ?? model,
    usage: { inputTokens: reply.usage?.prompt_tokens ?? null, outputTokens: reply.usage?.completion_tokens ?? null },
  };
}

interface ChatReply {
  text: string;
  refusal: string;
  finishReason: string | null;
  model?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * Reads a server-sent-events Chat Completions stream. Where the platform can't
 * stream a response body (React Native's fetch), reads it all at the end instead.
 */
async function readChatStream(res: Response, onChars: (chars: number) => void): Promise<ChatReply> {
  const reply: ChatReply = { text: '', refusal: '', finishReason: null };
  const handleLine = (line: string) => {
    const data = line.trim();
    if (!data.startsWith('data:')) return;
    const payload = data.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let chunk: any;
    try {
      chunk = JSON.parse(payload);
    } catch {
      return;
    }
    if (chunk.error) throw new AuditRunError(`The provider reported an error mid-reply: ${chunk.error.message ?? 'unknown error'}`);
    if (chunk.model) reply.model = chunk.model;
    if (chunk.usage) reply.usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (choice?.delta?.content) reply.text += choice.delta.content;
    if (choice?.delta?.refusal) reply.refusal += choice.delta.refusal;
    if (choice?.finish_reason) reply.finishReason = choice.finish_reason;
  };

  const reader = res.body?.getReader?.();
  if (!reader) {
    (await res.text()).split('\n').forEach(handleLine);
    onChars(reply.text.length);
    return reply;
  }
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    lines.forEach(handleLine);
    onChars(reply.text.length);
  }
  if (buffer) handleLine(buffer);
  return reply;
}

async function errorDetail(res: Response): Promise<string> {
  const body: any = await res.json().catch(() => null);
  return body?.error?.message ?? body?.[0]?.error?.message ?? res.statusText ?? '';
}

function describeHttpError(provider: ProviderInfo, status: number, detail: string): string {
  if (status === 401 || status === 403) return `${provider.label} rejected the API key. ${detail}`.trim();
  if (status === 429) return `Rate limited by ${provider.label}, even after waiting and retrying. Try again later. ${detail}`.trim();
  if (status === 413 || /context|too long|too many tokens|maximum.*tokens|token limit/i.test(detail)) {
    return `A prompt was too large for the model chosen in Settings (${provider.label}: ${detail}). Use a model with a larger context window.`;
  }
  return `${provider.label} error ${status}: ${detail}`;
}

// ---------------------------------------------------------------------------
// Silent-request watchdog
// ---------------------------------------------------------------------------

const ANTHROPIC_IDLE_MS = 3 * 60_000;
const CHAT_IDLE_MS = 8 * 60_000;

const silentMessage = (label: string, ms: number) =>
  `${label} sent nothing for ${Math.round(ms / 60_000)} minutes, so the app gave up on the request ` +
  '(the model may have been thinking for too long, or the request stalled on its side).';

/**
 * A fetch for one model call that gives up when no bytes arrive for `idleMs`:
 * while waiting for the response, and between chunks of the streamed reply.
 * `timedOut` tells a give-up apart from the user pausing the audit. Where the
 * platform can't stream a response body, only the wait for the response is watched.
 */
function watchedFetch(idleMs: number): { fetch: typeof fetch; readonly timedOut: boolean } {
  let timedOut = false;
  const watched = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const controller = new AbortController();
    const outer = init?.signal;
    let fail: ((e: Error) => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      clearTimeout(timer);
      controller.abort(outer?.reason);
    };
    if (outer?.aborted) onAbort();
    else outer?.addEventListener('abort', onAbort);
    const stop = () => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onAbort);
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        // Fails the reply with a plain error (not an abort, which reads as the user pausing), then frees the connection.
        fail?.(new Error('The request went silent.'));
        controller.abort();
      }, idleMs);
    };

    arm();
    let res: Response;
    try {
      res = await fetch(input, { ...init, signal: controller.signal });
    } catch (e) {
      stop();
      throw e;
    }
    if (!res.body || typeof TransformStream === 'undefined') {
      stop();
      return res;
    }
    arm();
    const body = res.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        start(c) {
          fail = (e) => c.error(e);
        },
        transform(chunk, c) {
          arm();
          c.enqueue(chunk);
        },
        flush() {
          stop();
        },
      }),
    );
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
  return {
    fetch: watched as typeof fetch,
    get timedOut() {
      return timedOut;
    },
  };
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

/**
 * Parses a reply as JSON, tolerating a ```json fence or stray text around the object,
 * and the slips models make in long replies: trailing commas, NaN or Infinity,
 * comments, and raw line breaks inside strings.
 */
export function parseJson(text: string): unknown | null {
  const unfenced = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const start = unfenced.indexOf('{');
  const candidates = [unfenced, unfenced.slice(start, unfenced.lastIndexOf('}') + 1)];
  for (const candidate of [...candidates, ...candidates.map(repairJson)]) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next candidate
    }
  }
  return null;
}

/** Fixes common JSON slips outside and inside strings, leaving string contents otherwise untouched. */
export function repairJson(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') {
        out += c + (text[i + 1] ?? '');
        i++;
      } else if (c === '"') {
        inString = false;
        out += c;
      } else if (c === '\n') out += '\\n';
      else if (c === '\r') out += '\\r';
      else if (c === '\t') out += '\\t';
      else if (c < ' ') out += `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
      else out += c;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (c === ',') {
      // Dropped when only whitespace stands before the closing bracket.
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] !== '}' && text[j] !== ']') out += c;
    } else {
      const word = /^-?(NaN|Infinity|undefined)\b/.exec(text.slice(i, i + 10));
      if (word && !/[\w.]/.test(text[i - 1] ?? '')) {
        out += 'null';
        i += word[0].length - 1;
      } else out += c;
    }
  }
  return out;
}
