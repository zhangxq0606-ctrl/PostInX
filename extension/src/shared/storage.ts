import { DEFAULT_SETTINGS, type Settings } from './types';

const STORAGE_KEY = 'postinx_settings_v1';
const LEGACY_STORAGE_KEY = 'x_translate_settings_v1';

export async function loadSettings(): Promise<Settings> {
  const result = await chrome.storage.local.get([STORAGE_KEY, LEGACY_STORAGE_KEY]);
  const raw = result[STORAGE_KEY] ?? result[LEGACY_STORAGE_KEY];
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...(raw as Partial<Settings>),
  };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await loadSettings();
  const next: Settings = {
    ...current,
    ...patch,
    apiBaseUrl: (patch.apiBaseUrl ?? current.apiBaseUrl).trim(),
    apiKey: (patch.apiKey ?? current.apiKey).trim(),
    apiModel: (patch.apiModel ?? current.apiModel).trim() || DEFAULT_SETTINGS.apiModel,
    nativeModel: (patch.nativeModel ?? current.nativeModel).trim(),
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

/**
 * Normalizes an OpenAI-compatible base URL into the exact `/chat/completions` endpoint.
 */
export function resolveChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('请先填写 API 接口地址');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('API 接口地址格式无效，请以 https:// 或 http:// 开头');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('API 接口地址只支持 http:// 或 https://');
  }
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }
  if (trimmed.endsWith('/v1')) {
    return `${trimmed}/chat/completions`;
  }
  return `${trimmed}/v1/chat/completions`;
}
