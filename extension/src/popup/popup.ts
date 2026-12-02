import type {
  BackendMode,
  CliStatus,
  NativeModelInfo,
  NativeProvider,
  PopupRequest,
  PopupResponse,
  Settings,
} from '../shared/types';

function sendPopupMessage<T>(req: PopupRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(req, (res: PopupResponse<T> | undefined) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!res || !res.ok) {
        reject(new Error(res?.error || '操作失败'));
        return;
      }
      resolve(res.data as T);
    });
  });
}

const ALL_CLIS: NativeProvider[] = ['codex', 'antigravity', 'opencode'];

const modeNativeBtn = document.getElementById('mode-native') as HTMLButtonElement;
const modeApiBtn = document.getElementById('mode-api') as HTMLButtonElement;
const nativePanel = document.getElementById('native-panel') as HTMLElement;
const apiPanel = document.getElementById('api-panel') as HTMLElement;
const cliStatusList = document.getElementById('cli-status-list') as HTMLElement;
const detectCliBtn = document.getElementById('detect-cli-btn') as HTMLButtonElement;
const loadModelsBtn = document.getElementById('load-models-btn') as HTMLButtonElement;
const nativeModelInput = document.getElementById('native-model') as HTMLInputElement;
const nativeModelList = document.getElementById('native-model-list') as HTMLDataListElement;
const apiBaseUrlInput = document.getElementById('api-base-url') as HTMLInputElement;
const apiKeyInput = document.getElementById('api-key') as HTMLInputElement;
const apiModelInput = document.getElementById('api-model') as HTMLInputElement;
const presetDeepSeekBtn = document.getElementById('preset-deepseek') as HTMLButtonElement;
const toggleKeyBtn = document.getElementById('toggle-key') as HTMLButtonElement;
const fallbackApiInput = document.getElementById('fallback-api') as HTMLInputElement;
const fallbackDesc = document.getElementById('fallback-desc') as HTMLElement;
const isPremiumInput = document.getElementById('is-premium') as HTMLInputElement;
const accountDesc = document.getElementById('account-desc') as HTMLElement;
const shortcutInput = document.getElementById('shortcut-enabled') as HTMLInputElement;
const statusBanner = document.getElementById('status-banner') as HTMLElement;
const testBtn = document.getElementById('test-btn') as HTMLButtonElement;
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;

let currentMode: BackendMode = 'native';
let selectedCli: NativeProvider = 'codex';
let detectedMap = new Map<NativeProvider, CliStatus>();
let hasDetectedCli = false;

function cliDisplayName(kind: NativeProvider): string {
  if (kind === 'codex') return 'Codex';
  if (kind === 'antigravity') return 'Antigravity';
  return 'OpenCode';
}

function setBanner(text: string | null, tone: 'info' | 'ok' | 'warn' | 'error' = 'info'): void {
  if (!text) {
    statusBanner.classList.add('hidden');
    statusBanner.textContent = '';
    return;
  }
  statusBanner.textContent = text;
  statusBanner.dataset.tone = tone;
  statusBanner.classList.remove('hidden');
}

function formatActionableError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('free usage limit')) {
    return '当前免费模型额度已用完，请换一个可用模型、切到 Codex，或开启上方 API 兜底';
  }
  if (raw.includes('Authentication required') || raw.includes('未登录')) {
    return `${cliDisplayName(selectedCli)} 尚未登录，请在终端登录后重试，或先切换其他可用 CLI`;
  }
  return raw;
}

function updateToggleDescs(): void {
  const hasKey = apiKeyInput.value.trim().length > 0;
  fallbackDesc.textContent = hasKey
    ? '遇到额度耗尽或 CLI 未登录时无缝切 API Key'
    : '需先在「API Key 直连」填好密钥才可生效';
  accountDesc.textContent = isPremiumInput.checked
    ? '开启：不限制推文字符数'
    : '关闭：尽量精简至 280 字内（不吞核心意思）';
}

function collectDraftSettings(): Settings {
  return {
    mode: currentMode,
    apiBaseUrl: apiBaseUrlInput.value.trim(),
    apiKey: apiKeyInput.value.trim(),
    apiModel: apiModelInput.value.trim() || 'deepseek-flash',
    nativeProvider: selectedCli,
    nativeModel: nativeModelInput.value.trim(),
    fallbackToApi: fallbackApiInput.checked,
    isPremium: isPremiumInput.checked,
    shortcutEnabled: shortcutInput.checked,
  };
}

function renderCliOptions(): void {
  cliStatusList.replaceChildren();
  for (const kind of ALL_CLIS) {
    const status = detectedMap.get(kind);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cli-option';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(selectedCli === kind));

    const left = document.createElement('div');
    left.className = 'cli-left';

    const radio = document.createElement('span');
    radio.className = 'cli-radio';

    const nameEl = document.createElement('span');
    nameEl.className = 'cli-name';
    nameEl.textContent = cliDisplayName(kind);

    left.append(radio, nameEl);

    if (status?.version) {
      const verEl = document.createElement('span');
      verEl.className = 'cli-ver';
      verEl.textContent = status.version.replace(/^codex-cli\s+/i, '').slice(0, 14);
      left.appendChild(verEl);
    }

    const pill = document.createElement('span');
    pill.className = 'cli-pill';
    if (!status) {
      pill.textContent = hasDetectedCli ? '未知' : '待检测';
      pill.classList.add('cli-pill--muted');
    } else if (!status.installed) {
      pill.textContent = '未安装';
      pill.classList.add('cli-pill--muted');
    } else if (status.login === 'ready') {
      pill.textContent = '已就绪';
      pill.classList.add('cli-pill--ok');
    } else if (status.login === 'needsLogin') {
      pill.textContent = '需登录';
      pill.classList.add('cli-pill--err');
    } else {
      pill.textContent = '待调用验证';
      pill.classList.add('cli-pill--warn');
    }

    btn.append(left, pill);
    btn.addEventListener('click', () => {
      if (selectedCli === kind) {
        return;
      }
      selectedCli = kind;
      nativeModelInput.value = '';
      nativeModelList.replaceChildren();
      renderCliOptions();
      void savePatch({ nativeProvider: selectedCli, nativeModel: '' }, false);
    });

    cliStatusList.appendChild(btn);
  }
}

async function savePatch(patch: Partial<Settings>, announce = true): Promise<Settings> {
  const saved = await sendPopupMessage<Settings>({ type: 'save_settings', patch });
  if (announce) {
    setBanner('设置已保存', 'ok');
  }
  return saved;
}

function updateModeUi(mode: BackendMode): void {
  currentMode = mode;
  modeNativeBtn.setAttribute('aria-selected', String(mode === 'native'));
  modeApiBtn.setAttribute('aria-selected', String(mode === 'api'));
  nativePanel.classList.toggle('hidden', mode !== 'native');
  apiPanel.classList.toggle('hidden', mode !== 'api');
  testBtn.textContent = mode === 'native' ? '预热并测试' : '测试连接';

  if (mode === 'native' && !hasDetectedCli) {
    void runCliDetection();
  }
}

async function runCliDetection(): Promise<void> {
  detectCliBtn.disabled = true;
  detectCliBtn.textContent = '检测中...';
  try {
    const clis = await sendPopupMessage<CliStatus[]>({ type: 'detect_native' });
    hasDetectedCli = true;
    detectedMap = new Map(clis.map((c) => [c.kind, c]));
    renderCliOptions();
    const cur = detectedMap.get(selectedCli);
    if (cur && !cur.installed) {
      setBanner(`本机未检测到 ${cliDisplayName(selectedCli)}，请点选其他可用 CLI`, 'warn');
    } else {
      setBanner(null);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setBanner(formatActionableError(msg), 'error');
  } finally {
    detectCliBtn.disabled = false;
    detectCliBtn.textContent = '重检';
  }
}

modeNativeBtn.addEventListener('click', () => {
  updateModeUi('native');
  void savePatch({ mode: 'native' }, false);
});

modeApiBtn.addEventListener('click', () => {
  updateModeUi('api');
  setBanner(null);
  void savePatch({ mode: 'api' }, false);
});

detectCliBtn.addEventListener('click', () => void runCliDetection());

loadModelsBtn.addEventListener('click', async () => {
  loadModelsBtn.disabled = true;
  loadModelsBtn.textContent = '读取中...';
  setBanner(`正在读取 ${cliDisplayName(selectedCli)} 模型列表...`, 'info');
  try {
    const models = await sendPopupMessage<NativeModelInfo[]>({
      type: 'list_native_models',
      provider: selectedCli,
    });
    nativeModelList.replaceChildren();
    for (const m of models) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.label = m.label === m.id ? m.id : m.label;
      nativeModelList.appendChild(opt);
    }
    setBanner(`已加载 ${models.length} 个模型，点击上方输入框右侧箭头即可选择`, 'ok');
    nativeModelInput.focus();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setBanner(formatActionableError(msg), 'error');
  } finally {
    loadModelsBtn.disabled = false;
    loadModelsBtn.textContent = '读取列表';
  }
});

presetDeepSeekBtn.addEventListener('click', () => {
  apiBaseUrlInput.value = 'https://api.deepseek.com';
  apiModelInput.value = 'deepseek-flash';
  setBanner('已填入 DeepSeek 默认接口与模型，填入密钥后点「测试连接」', 'info');
});

toggleKeyBtn.addEventListener('click', () => {
  const show = apiKeyInput.type === 'password';
  apiKeyInput.type = show ? 'text' : 'password';
  toggleKeyBtn.textContent = show ? '隐藏' : '显示';
});

apiKeyInput.addEventListener('input', updateToggleDescs);

for (const el of [fallbackApiInput, isPremiumInput, shortcutInput]) {
  el.addEventListener('change', () => {
    updateToggleDescs();
    void savePatch(
      {
        fallbackToApi: fallbackApiInput.checked,
        isPremium: isPremiumInput.checked,
        shortcutEnabled: shortcutInput.checked,
      },
      false,
    );
  });
}

saveBtn.addEventListener('click', async () => {
  saveBtn.disabled = true;
  try {
    const saved = await savePatch(collectDraftSettings(), true);
    if (saved.mode === 'native') {
      void sendPopupMessage({
        type: 'warm_native',
        provider: saved.nativeProvider,
        model: saved.nativeModel || undefined,
      }).catch(() => {});
    }
  } catch (err) {
    setBanner(formatActionableError(err instanceof Error ? err.message : String(err)), 'error');
  } finally {
    saveBtn.disabled = false;
  }
});

testBtn.addEventListener('click', async () => {
  testBtn.disabled = true;
  const draft = collectDraftSettings();
  try {
    if (draft.mode === 'native') {
      testBtn.textContent = '预热中...';
      setBanner(`正在预热 ${cliDisplayName(draft.nativeProvider)}...`, 'info');
      const res = await sendPopupMessage<{ ok: boolean }>({
        type: 'warm_native',
        provider: draft.nativeProvider,
        model: draft.nativeModel || undefined,
      });
      if (!res.ok) {
        throw new Error(`${cliDisplayName(draft.nativeProvider)} 预热失败，请确认本机已安装并登录`);
      }
      await savePatch(draft, false);
      setBanner(`${cliDisplayName(draft.nativeProvider)} 已预热就绪，配置已保存`, 'ok');
      return;
    }

    testBtn.textContent = '测试中...';
    setBanner('正在测试 API 连通性...', 'info');
    const res = await sendPopupMessage<{ model: string; latencyMs: number }>({
      type: 'test_api',
      settings: draft,
    });
    await savePatch(draft, false);
    setBanner(`连接成功（${res.model} · ${res.latencyMs}ms），配置已自动保存`, 'ok');
  } catch (err) {
    setBanner(formatActionableError(err instanceof Error ? err.message : String(err)), 'error');
  } finally {
    testBtn.disabled = false;
    testBtn.textContent = currentMode === 'native' ? '预热并测试' : '测试连接';
  }
});

renderCliOptions();

void sendPopupMessage<Settings>({ type: 'get_settings' })
  .then((s) => {
    selectedCli = s.nativeProvider;
    apiBaseUrlInput.value = s.apiBaseUrl;
    apiKeyInput.value = s.apiKey;
    apiModelInput.value = s.apiModel;
    nativeModelInput.value = s.nativeModel;
    fallbackApiInput.checked = s.fallbackToApi;
    isPremiumInput.checked = s.isPremium;
    shortcutInput.checked = s.shortcutEnabled;
    updateToggleDescs();
    renderCliOptions();
    updateModeUi(s.mode);
  })
  .catch((err) => {
    setBanner(formatActionableError(err instanceof Error ? err.message : String(err)), 'error');
  });
