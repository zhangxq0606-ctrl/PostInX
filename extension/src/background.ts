import {
  detectNativeClis,
  listNativeModels,
  streamNativeTranslation,
  warmNativeCli,
} from './providers/native';
import { streamOpenAiTranslation, testOpenAiConnection } from './providers/openai';
import { loadSettings, saveSettings } from './shared/storage';
import type { PopupRequest, PopupResponse, TranslatePortEvent, TranslatePortRequest } from './shared/types';

function providerDisplayName(provider: string): string {
  if (provider === 'codex') return 'Codex';
  if (provider === 'antigravity') return 'Antigravity';
  return 'OpenCode';
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'postinx-stream') {
    return;
  }

  const activeControllers = new Map<string, AbortController>();

  const safePost = (event: TranslatePortEvent): void => {
    try {
      port.postMessage(event);
    } catch {
      // Port already disconnected
    }
  };

  port.onDisconnect.addListener(() => {
    for (const controller of activeControllers.values()) {
      controller.abort();
    }
    activeControllers.clear();
  });

  port.onMessage.addListener(async (msg: TranslatePortRequest) => {
    if (msg.type === 'cancel') {
      const controller = activeControllers.get(msg.requestId);
      if (controller) {
        controller.abort();
        activeControllers.delete(msg.requestId);
      }
      return;
    }

    if (msg.type !== 'translate') {
      return;
    }

    const controller = new AbortController();
    activeControllers.set(msg.requestId, controller);
    safePost({ type: 'started', requestId: msg.requestId });

    try {
      const settings = await loadSettings();
      const onDelta = (accumulated: string) => {
        if (!controller.signal.aborted) {
          safePost({ type: 'delta', requestId: msg.requestId, text: accumulated });
        }
      };

      let finalText: string;
      let notice: string | undefined;

      if (settings.mode === 'native') {
        try {
          finalText = await streamNativeTranslation({
            settings,
            text: msg.text,
            replyContext: msg.replyContext,
            signal: controller.signal,
            onDelta,
          });
        } catch (nativeErr) {
          if (controller.signal.aborted) {
            return;
          }
          const canFallback = settings.fallbackToApi && Boolean(settings.apiKey.trim());
          if (!canFallback) {
            throw nativeErr;
          }
          finalText = await streamOpenAiTranslation({
            settings,
            text: msg.text,
            replyContext: msg.replyContext,
            signal: controller.signal,
            onDelta,
          });
          notice = `${providerDisplayName(settings.nativeProvider)} 暂不可用，本次已自动切用 API Key 转换`;
        }
      } else {
        finalText = await streamOpenAiTranslation({
          settings,
          text: msg.text,
          replyContext: msg.replyContext,
          signal: controller.signal,
          onDelta,
        });
      }

      if (!controller.signal.aborted) {
        safePost({ type: 'done', requestId: msg.requestId, text: finalText, notice });
      }
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      safePost({ type: 'error', requestId: msg.requestId, message });
    } finally {
      activeControllers.delete(msg.requestId);
    }
  });
});

chrome.runtime.onMessage.addListener((req: PopupRequest, _sender, sendResponse: (res: PopupResponse) => void) => {
  (async () => {
    if (req.type === 'get_settings') {
      const data = await loadSettings();
      sendResponse({ ok: true, data });
      return;
    }
    if (req.type === 'save_settings') {
      const data = await saveSettings(req.patch);
      sendResponse({ ok: true, data });
      return;
    }
    if (req.type === 'test_api') {
      const settings = req.settings ?? (await loadSettings());
      const result = await testOpenAiConnection(settings);
      sendResponse({ ok: true, data: result });
      return;
    }
    if (req.type === 'detect_native') {
      const clis = await detectNativeClis();
      sendResponse({ ok: true, data: clis });
      return;
    }
    if (req.type === 'list_native_models') {
      const models = await listNativeModels(req.provider);
      sendResponse({ ok: true, data: models });
      return;
    }
    if (req.type === 'warm_native') {
      const ok = await warmNativeCli(req.provider, req.model);
      sendResponse({ ok: true, data: { ok } });
      return;
    }
    sendResponse({ ok: false, error: '未知请求类型' });
  })().catch((err) => {
    sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  });

  return true;
});
