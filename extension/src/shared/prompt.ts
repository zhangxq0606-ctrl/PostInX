/**
 * Builds a concise, high-signal system prompt for natural Chinese-to-English X posts.
 */
export function buildSystemPrompt(isPremium: boolean): string {
  const lengthRule = isPremium
    ? '- Keep roughly the same length and punch as the draft.'
    : '- Aim to stay concise within 280 characters, but never drop core meaning just to force a shorter count.';

  return [
    'Convert Chinese drafts into natural, idiomatic English X (Twitter) posts.',
    'Rules:',
    '- Match exact meaning, stance, humor, and brevity. Never sound formal, polite, or corporate, and avoid em-dash (—) overuse.',
    '- Never add filler like "Great point!" or explanations. Keep @mentions, #hashtags, URLs, numbers, emojis, and code intact.',
    '- Examples: "太真实了" -> "Too real." | "这波属实离谱" -> "This is actually wild." | "顺便说下，刚把这功能上线了" -> "Quick update: just shipped this."',
    lengthRule,
    'Output ONLY the final English post.',
  ].join('\n');
}

/**
 * Formats the user payload with optional read-only reply context without polluting the system prompt cache.
 */
export function buildUserPrompt(draft: string, replyContext?: string): string {
  const cleanDraft = stripZeroWidthForWrite(draft);
  const cleanCtx = replyContext ? stripZeroWidthForWrite(replyContext).trim().slice(0, 800) : '';
  if (!cleanCtx) {
    return cleanDraft;
  }
  return [
    `[Replying to this post — context ONLY, do NOT translate, quote, or answer it:]`,
    cleanCtx,
    '',
    `[Draft to convert:]`,
    cleanDraft,
  ].join('\n');
}

/**
 * Strips Draft.js zero-width artifacts before writing back, while keeping ZWJ (\u200D) for compound emojis.
 */
export function stripZeroWidthForWrite(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[\u200B\uFEFF]/g, '');
}

/**
 * Normalizes editor text for post-write verification comparisons.
 */
export function normalizeForCompare(text: string): string {
  return stripZeroWidthForWrite(text).replace(/\n+$/g, '').trim();
}

/**
 * Removes accidental outer Markdown code fences if a model wraps the response.
 */
export function cleanModelOutput(text: string): string {
  let cleaned = stripZeroWidthForWrite(text).trim();
  const fenceMatch = cleaned.match(/^```(?:[a-zA-Z0-9_-]+)?\n([\s\S]*?)\n```$/);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  return cleaned;
}

export function hasTranslatableText(text: string): boolean {
  return stripZeroWidthForWrite(text).trim().length > 0;
}

export function isLikelyChinesePost(text: string): boolean {
  const stripped = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[@#$][\w\u4e00-\u9fff]+/g, ' ');
  const han = (stripped.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latinWords = (stripped.match(/[A-Za-z]{2,}/g) ?? []).length;
  return han >= 3 && han >= latinWords;
}

const UI_NOISE_LINE_RE =
  /^(草稿|Drafts?|显示原文|Show original|显示更多|Show more|翻译自\s*\S*|Translated from\s*\S*|回复\s*@\S+.*|Replying to\s*@\S+.*|·|\d+[秒分钟小时天smhd])$/i;

/**
 * Cleans extracted parent-tweet text from a reply modal, separating auto-translation state from tweet body.
 */
export function cleanReplyContextLines(lines: string[]): {
  context: string;
  wasAutoTranslated: boolean;
} {
  let wasAutoTranslated = false;
  const kept: string[] = [];

  for (const raw of lines) {
    const line = stripZeroWidthForWrite(raw).trim();
    if (!line) {
      continue;
    }
    if (/^(翻译自|Translated from)\b/i.test(line) || line === '显示原文' || line === 'Show original') {
      wasAutoTranslated = true;
      continue;
    }
    if (UI_NOISE_LINE_RE.test(line)) {
      continue;
    }
    kept.push(line);
  }

  return {
    context: kept.join('\n').slice(0, 800),
    wasAutoTranslated,
  };
}
