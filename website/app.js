const PRESETS = {
  launch: {
    zh: '刚把 PostInX 打包上线了：留在 X 输入框里写中文，点一下流式转成地道英文，随时还能无损还原。支持本机 Codex / OpenCode 额度，也支持 DeepSeek Key。https://github.com/zhangxq0606-ctrl/PostInX #BuildInPublic',
    en: [
      'Just shipped PostInX: write in Chinese right inside X, stream it into natural English in one click, and restore your original draft anytime. Works with your local Codex / OpenCode quota or a DeepSeek API key. https://github.com/zhangxq0606-ctrl/PostInX #BuildInPublic',
      'Built PostInX for anyone who thinks faster in Chinese on X. Click once to stream a natural English draft right in the compose box, or snap back to your Chinese original. Local CLI quota + API key supported. https://github.com/zhangxq0606-ctrl/PostInX #BuildInPublic',
    ],
    replyTo: '',
  },
  reply: {
    zh: '深有同感，所以我干脆做了个本地可控的小工具——只替换当前草稿，绝不劫持发送按钮，不满意一秒退回中文继续改。',
    en: [
      'Totally agree — that is exactly why I built a lightweight extension that swaps the draft in place without ever hijacking the Post button, with one-click restore back to Chinese.',
      'Same frustration here. Ended up building a tiny local tool that translates right inside the box, keeps you in control of hitting Post, and restores your original Chinese draft in one click.',
    ],
    replyTo: 'I love posting in English to reach global builders, but auto-translate extensions that hijack the Post button always make me nervous.',
  },
  note: {
    zh: '深夜写代码的时候发现，把本地 CLI 的沙箱关紧、断连 2 秒内清干净子进程树，比加十个花哨功能更让人放心 @x_builders',
    en: [
      'Late-night lesson while shipping this: locking down the local CLI sandbox and cleaning up child processes within 2 seconds matters way more than ten flashy features @x_builders',
      'Funny how the real polish in local AI tools is invisible: a zero-tool sandbox and tearing down child processes in under 2 seconds when the browser closes @x_builders',
    ],
    replyTo: '',
  },
};

const ENGINE_DETAILS = {
  cli: {
    badge: 'Native Messaging 通道',
    meta: '仅限固定扩展 ID 访问',
    lead: '浏览器按需静默拉起 Rust 宿主，零黑窗、零常驻端口，关闭标签或浏览器即自动清场退出。',
    bullets: [
      '自动探测 Codex、Antigravity 与 OpenCode 就绪状态并读取可用模型',
      '在空临时目录以只读无工具模式启动，严禁读写本地文件或执行终端命令',
      '本机 CLI 临时报错或未就绪时，可自动切到备用 API Key 继续完成转换',
    ],
    midTitle: 'postinx-host.exe（MIT 净室 Rust 宿主）',
    midDesc: '标准长度帧通信 · 隐藏拉起无黑窗 · 会话池预热',
    endTitle: 'Codex / Antigravity / OpenCode',
    endDesc: '纯文本流式吐字 · 2 秒内递归回收全部子进程',
    showRoster: true,
  },
  api: {
    badge: 'HTTPS SSE 直连',
    meta: '零本地宿主独立运行',
    lead: '不装 Rust 宿主、不装本机 CLI 也能独立运行，填入 DeepSeek 或任意 OpenAI 兼容接口即可出字。',
    bullets: [
      'API Key 仅保存在扩展本地存储，绝不注入网页或上传仓库',
      '同样具备回复原帖只读语境提取、280 字符配额自适应与防竞态取消',
      '支持实时调整模型名与接口地址，适配各类中转与开源模型服务',
    ],
    midTitle: '扩展 Service Worker（chrome.storage.local）',
    midDesc: '组装精简地道口语提示词 · 独立持有本地密钥',
    endTitle: 'DeepSeek / OpenAI 兼容接口',
    endDesc: 'HTTPS SSE 流式直连 · 写入失败自动剪贴板兜底',
    showRoster: false,
  },
};

const input = document.getElementById('composerInput');
const translateBtn = document.getElementById('translateBtn');
const translateBtnLabel = document.getElementById('translateBtnLabel');
const restoreBtn = document.getElementById('restoreBtn');
const rewriteBtn = document.getElementById('rewriteBtn');
const postDemoBtn = document.getElementById('postDemoBtn');
const stageStatus = document.getElementById('stageStatus');
const replyContext = document.getElementById('replyContext');
const replySourceText = document.getElementById('replySourceText');
const premiumToggle = document.getElementById('premiumToggle');
const charMeter = document.getElementById('charMeter');
const charCount = document.getElementById('charCount');
const meterProgress = document.getElementById('meterProgress');
const topbar = document.getElementById('topbar');

let activePreset = 'launch';
let isPremium = false;
let isTranslated = false;
let rewriteIndex = 0;
let backupZh = PRESETS.launch.zh;
let streamTimer = null;

const RADIUS = 9;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
meterProgress.style.strokeDasharray = `${CIRCUMFERENCE}`;

function autoGrowInput() {
  input.style.height = 'auto';
  input.style.height = `${Math.max(96, input.scrollHeight)}px`;
}

function updateCharMeter() {
  const len = input.value.length;
  charCount.textContent = isPremium ? `${len}` : `${len} / 280`;
  const ratio = Math.min(len / 280, 1);
  meterProgress.style.strokeDashoffset = `${CIRCUMFERENCE * (1 - ratio)}`;
  charMeter.classList.toggle('is-over', !isPremium && len > 280);
  autoGrowInput();
}

function stopStream() {
  if (streamTimer !== null) {
    clearInterval(streamTimer);
    streamTimer = null;
  }
}

function setButtonState(translated) {
  isTranslated = translated;
  translateBtnLabel.textContent = translated ? '已转英文' : '译';
  restoreBtn.hidden = !translated;
  rewriteBtn.hidden = !translated;
}

function loadPreset(name) {
  stopStream();
  activePreset = name;
  rewriteIndex = 0;
  const preset = PRESETS[name];
  backupZh = preset.zh;
  input.value = preset.zh;
  setButtonState(false);

  if (preset.replyTo) {
    replyContext.hidden = false;
    replySourceText.textContent = preset.replyTo;
  } else {
    replyContext.hidden = true;
    replySourceText.textContent = '';
  }

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    const selected = btn.dataset.preset === name;
    btn.classList.toggle('is-active', selected);
    btn.setAttribute('aria-selected', selected ? 'true' : 'false');
  });

  stageStatus.textContent = preset.replyTo
    ? '已提取被回复原帖语境。点击「译」体验回复口吻转换。'
    : '点击「译」体验原地流式替换与还原，也可以直接在框内改字试译。';
  updateCharMeter();
}

function buildDemoTranslation(sourceText, variantIdx) {
  const preset = PRESETS[activePreset];
  if (sourceText.trim() === preset.zh.trim()) {
    return preset.en[variantIdx % preset.en.length];
  }
  const handles = sourceText.match(/@[A-Za-z0-9_]+/g) || [];
  const tags = sourceText.match(/#[A-Za-z0-9_]+/g) || [];
  const urls = sourceText.match(/https?:\/\/\S+/g) || [];
  const preserved = [...handles, ...tags, ...urls].join(' ');
  const base = variantIdx % 2 === 0
    ? 'Writing in Chinese, shipping on X in natural English — one click to stream, one click to restore.'
    : 'Think in Chinese, post on X in clean idiomatic English without losing your original draft.';
  return preserved ? `${base} ${preserved}`.trim() : base;
}

function runStream(targetText, statusDone) {
  stopStream();
  const tokens = targetText.split(' ');
  let idx = 0;
  input.value = '';
  stageStatus.textContent = '正在原地流式写入地道英文…（输入框随时手动编辑会自动停止覆盖）';

  streamTimer = setInterval(() => {
    idx += 1;
    input.value = tokens.slice(0, idx).join(' ');
    updateCharMeter();
    if (idx >= tokens.length) {
      stopStream();
      setButtonState(true);
      stageStatus.textContent = statusDone;
    }
  }, 42);
}

translateBtn.addEventListener('click', () => {
  if (!isTranslated) {
    backupZh = input.value;
    rewriteIndex = 0;
  } else {
    rewriteIndex += 1;
  }
  const target = buildDemoTranslation(backupZh, rewriteIndex);
  const customNote = backupZh.trim() === PRESETS[activePreset].zh.trim()
    ? '转换完成：可点「还原中文」无损退回原稿，或点「重写」换一版表达。'
    : '离线演示模式已模拟流式写回并保留 @/#/链接；实际扩展将直连你的模型生成完整译文。';
  runStream(target, customNote);
});

rewriteBtn.addEventListener('click', () => {
  rewriteIndex += 1;
  const target = buildDemoTranslation(backupZh, rewriteIndex);
  runStream(target, '已为你生成另一版自然表达，仍可随时一键还原中文。');
});

restoreBtn.addEventListener('click', () => {
  stopStream();
  input.value = backupZh;
  setButtonState(false);
  updateCharMeter();
  stageStatus.textContent = '已无损还原中文原稿，原有格式与符号完整保留。';
});

input.addEventListener('input', () => {
  if (streamTimer !== null) {
    stopStream();
    stageStatus.textContent = '检测到你手动编辑了内容，已停止流式覆盖把控制权交还给你。';
  }
  if (!isTranslated) {
    backupZh = input.value;
  }
  updateCharMeter();
});

input.addEventListener('keydown', (e) => {
  if (e.altKey && (e.key === 't' || e.key === 'T')) {
    e.preventDefault();
    translateBtn.click();
  }
});

postDemoBtn.addEventListener('click', () => {
  stageStatus.textContent = '演示提示：真实插件同样只把译文写进输入框，Post 按钮永远留给你亲自点击确认。';
});

premiumToggle.addEventListener('click', () => {
  isPremium = !isPremium;
  premiumToggle.classList.toggle('is-on', isPremium);
  premiumToggle.setAttribute('aria-pressed', isPremium ? 'true' : 'false');
  updateCharMeter();
});

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => loadPreset(btn.dataset.preset));
});

// Section 2: dual-engine switcher
const traceBadge = document.getElementById('traceModeBadge');
const traceMeta = document.getElementById('traceModeMeta');
const engineLead = document.getElementById('engineLead');
const engineBullets = document.getElementById('engineBullets');
const traceMidTitle = document.getElementById('traceMidTitle');
const traceMidDesc = document.getElementById('traceMidDesc');
const traceEndTitle = document.getElementById('traceEndTitle');
const traceEndDesc = document.getElementById('traceEndDesc');
const cliRoster = document.getElementById('cliRoster');

document.querySelectorAll('.engine-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const key = tab.dataset.engine;
    const cfg = ENGINE_DETAILS[key];
    document.querySelectorAll('.engine-tab').forEach((t) => {
      const active = t.dataset.engine === key;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    traceBadge.textContent = cfg.badge;
    traceMeta.textContent = cfg.meta;
    engineLead.textContent = cfg.lead;
    engineBullets.innerHTML = cfg.bullets.map((b) => `<li>${b}</li>`).join('');
    traceMidTitle.textContent = cfg.midTitle;
    traceMidDesc.textContent = cfg.midDesc;
    traceEndTitle.textContent = cfg.endTitle;
    traceEndDesc.textContent = cfg.endDesc;
    cliRoster.hidden = !cfg.showRoster;
  });
});

// Copy install command
const copyCmdBtn = document.getElementById('copyCmdBtn');
const installCmd = document.getElementById('installCmd');
copyCmdBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(installCmd.textContent.trim());
    copyCmdBtn.textContent = '已复制';
    setTimeout(() => {
      copyCmdBtn.textContent = '复制命令';
    }, 1800);
  } catch {
    copyCmdBtn.textContent = '请手动复制';
  }
});

// Topbar subtle separation on scroll
function syncTopbar() {
  topbar.classList.toggle('is-scrolled', window.scrollY > 18);
}
window.addEventListener('scroll', syncTopbar, { passive: true });
syncTopbar();

// Desktop inertia-assisted smooth wheel scrolling (yields immediately to user controls)
(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(pointer: fine)');
  if (reduced.matches || !finePointer.matches) return;

  let currentY = window.scrollY;
  let targetY = window.scrollY;
  let rafId = null;
  let lastTime = 0;

  function maxScroll() {
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }

  function step(now) {
    if (!lastTime) lastTime = now;
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    const diff = targetY - currentY;
    if (Math.abs(diff) < 0.4) {
      window.scrollTo(0, targetY);
      rafId = null;
      lastTime = 0;
      return;
    }

    const alpha = 1 - Math.exp(-14 * dt);
    currentY += diff * alpha;
    window.scrollTo(0, currentY);
    rafId = requestAnimationFrame(step);
  }

  function cancelInertia() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
      lastTime = 0;
    }
    currentY = window.scrollY;
    targetY = window.scrollY;
  }

  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) return;
    if (e.target && e.target.closest('textarea, code, [data-native-scroll]')) return;
    e.preventDefault();
    if (rafId === null) {
      currentY = window.scrollY;
      targetY = window.scrollY;
    }
    targetY = Math.max(0, Math.min(maxScroll(), targetY + e.deltaY * 1.05));
    if (rafId === null) {
      lastTime = 0;
      rafId = requestAnimationFrame(step);
    }
  }, { passive: false });

  window.addEventListener('pointerdown', cancelInertia, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) {
      cancelInertia();
    }
  }, { passive: true });

  document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener('click', (e) => {
      const id = anchor.getAttribute('href').slice(1);
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      e.preventDefault();
      currentY = window.scrollY;
      targetY = Math.max(0, Math.min(maxScroll(), el.getBoundingClientRect().top + window.scrollY));
      if (rafId === null) {
        lastTime = 0;
        rafId = requestAnimationFrame(step);
      }
    });
  });
})();

window.addEventListener('resize', autoGrowInput, { passive: true });
loadPreset('launch');
