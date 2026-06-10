/**
 * Heuristic token counting for cost attribution when the Ruflo server does
 * not report exact token usage on a tool result.
 *
 * Uses a hybrid estimator: ~4 chars/token for prose, with corrections for
 * JSON punctuation density and CJK/Cyrillic scripts (which tokenize closer
 * to 1–2 chars/token). Accuracy target is ±15% versus BPE tokenizers, which
 * is sufficient for budget tracking and anomaly baselines.
 */

const PROSE_CHARS_PER_TOKEN = 4.0;
const JSON_PUNCT_RE = /[{}[\]":,]/g;
const WIDE_SCRIPT_RE = /[Ѐ-ӿ　-鿿가-힯]/g;
const WHITESPACE_RE = /\s+/g;

export interface TokenEstimate {
  tokens: number;
  chars: number;
  method: 'empty' | 'heuristic';
}

/** Estimates token count for an arbitrary string. */
export function estimateTokens(text: string): number {
  return estimateTokensDetailed(text).tokens;
}

export function estimateTokensDetailed(text: string): TokenEstimate {
  if (text.length === 0) {
    return { tokens: 0, chars: 0, method: 'empty' };
  }

  const chars = text.length;
  const punctMatches = text.match(JSON_PUNCT_RE);
  const wideMatches = text.match(WIDE_SCRIPT_RE);
  const wsMatches = text.match(WHITESPACE_RE);

  const punctCount = punctMatches?.length ?? 0;
  const wideCount = wideMatches?.length ?? 0;
  const wsCount = wsMatches?.length ?? 0;

  // Base prose estimate over the "plain" portion.
  const plainChars = Math.max(0, chars - punctCount - wideCount);
  let tokens = plainChars / PROSE_CHARS_PER_TOKEN;

  // JSON punctuation tends to split into ~1 token per 1.5 chars.
  tokens += punctCount / 1.5;

  // Cyrillic/CJK: roughly 1 token per 2 chars.
  tokens += wideCount / 2.0;

  // Whitespace runs merge with adjacent tokens; subtract a small credit.
  tokens -= wsCount * 0.1;

  const rounded = Math.max(1, Math.round(tokens));
  return { tokens: rounded, chars, method: 'heuristic' };
}

/** Estimates tokens for a structured value by serialising it. */
export function estimateTokensForValue(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value === 'string') return estimateTokens(value);
  try {
    return estimateTokens(JSON.stringify(value));
  } catch {
    return estimateTokens(String(value));
  }
}

export interface UsageLike {
  inputTokens?: number;
  outputTokens?: number;
  input_tokens?: number;
  output_tokens?: number;
}

/**
 * Extracts token usage from a tool result if the server reported it,
 * otherwise falls back to heuristic estimation over args/result payloads.
 */
export function resolveTokenUsage(
  args: unknown,
  result: unknown,
  reported?: UsageLike | null,
): { inputTokens: number; outputTokens: number; estimated: boolean } {
  if (reported) {
    const input = reported.inputTokens ?? reported.input_tokens;
    const output = reported.outputTokens ?? reported.output_tokens;
    if (typeof input === 'number' && typeof output === 'number' && input >= 0 && output >= 0) {
      return { inputTokens: input, outputTokens: output, estimated: false };
    }
  }
  return {
    inputTokens: estimateTokensForValue(args),
    outputTokens: estimateTokensForValue(result),
    estimated: true,
  };
}
