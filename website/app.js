const PRESETS = {
  launch: {
    zh: '刚把 PostInX 装好：留在 X 里写中文，点一下流式转成地道英文，随时还能无损还原。#BuildInPublic',
    en: [
      'Just set up PostInX: write in Chinese right inside X, stream it into natural English in one click, and restore your original draft anytime. #BuildInPublic',
      'Built PostInX for thinking faster in Chinese on X — one click streams an idiomatic English draft right in the compose box, with instant restore back. #BuildInPublic',
    ],
    replyTo: '',
  },
  reply: {
    zh: '深有同感，所以我做了个本地可控的小工具——只替换草稿，绝不代点发送，随时一键退回中文。',
    en: [
      'Totally agree — that is why I built a lightweight local tool that swaps the draft in place without hijacking the Post button, with one-click Chinese restore.',
      'Same frustration here. Ended up building a tiny tool that translates right inside the box, keeps you in control of hitting Post, and restores Chinese in one click.',
    ],
    replyTo: 'I love posting in English to reach global builders, but extensions that hijack the Post button always make me nervous.',
  },
  note: {
    zh: '把本地沙箱关紧、断连 2 秒清干净进程，比加十个花哨功能更让人放心 @x_builders',
    en: [
      'Locking down the local sandbox and tearing down background processes within 2 seconds matters way more than ten flashy features @x_builders',
      'Funny how the real polish in local AI tools is invisible: zero-tool isolation and cleaning up child processes in 2 seconds @x_builders',
    ],
    replyTo: '',
  },
};

const ENGINE_DETAILS = {
  cli: {
    title2: '本机沙箱静默转写',
    desc2: '浏览器按需静默拉起，在空目录只读运行，绝不碰本地文件或黑窗闪烁。',
    showCliList: true,
  },
  api: {
    title2: '本地密钥直接请求',
    desc2: 'API Key 仅保存在浏览器本地，支持 DeepSeek 与任意 OpenAI 兼容接口。',
    showCliList: false,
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
  input.style.height = `${Math.max(64, input.scrollHeight)}px`;
}

function updateCharMeter() {
  const len = input.value.length;
  charCount.textContent = isPremium ? `${len}` : `${len} / 280`;
  const ratio = Math.min(len / 280, 1);
  meterProgress.style.strokeDashoffset = `${CIRCUMFERENCE * (1 - ratio)}`;
  charMeter.classList.toggle('is-over', !isPremium && len > 280);
  autoGrowInput();
}

function setStatus(text) {
  if (!text) {
    stageStatus.hidden = true;
    stageStatus.textContent = '';
    return;
  }
  stageStatus.hidden = false;
  stageStatus.textContent = text;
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

  setStatus('');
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
  setStatus('正在原地流式写入英文…');

  streamTimer = setInterval(() => {
    idx += 1;
    input.value = tokens.slice(0, idx).join(' ');
    updateCharMeter();
    if (idx >= tokens.length) {
      stopStream();
      setButtonState(true);
      setStatus(statusDone);
    }
  }, 40);
}

translateBtn.addEventListener('click', () => {
  if (!isTranslated) {
    backupZh = input.value;
    rewriteIndex = 0;
  } else {
    rewriteIndex += 1;
  }
  const target = buildDemoTranslation(backupZh, rewriteIndex);
  const doneText = backupZh.trim() === PRESETS[activePreset].zh.trim()
    ? '转换完成，可点「还原中文」退回原稿或点「重写」。'
    : '离线演示模式已模拟转换；正式插件将直连你的模型。';
  runStream(target, doneText);
});

rewriteBtn.addEventListener('click', () => {
  rewriteIndex += 1;
  runStream(buildDemoTranslation(backupZh, rewriteIndex), '已生成新版本表达，仍可随时一键还原中文。');
});

restoreBtn.addEventListener('click', () => {
  stopStream();
  input.value = backupZh;
  setButtonState(false);
  updateCharMeter();
  setStatus('已无损还原中文原稿。');
});

input.addEventListener('input', () => {
  if (streamTimer !== null) {
    stopStream();
    setStatus('检测到手动编辑，已停止流式覆盖。');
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
  setStatus('演示提示：正式插件同样由你手动确认才发布，绝不代点发送。');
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

// Dual-engine toggle
const flowTitle2 = document.getElementById('flowTitle2');
const flowDesc2 = document.getElementById('flowDesc2');
const supportStrip = document.getElementById('supportStrip');

document.querySelectorAll('.engine-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const key = tab.dataset.engine;
    const cfg = ENGINE_DETAILS[key];
    document.querySelectorAll('.engine-tab').forEach((t) => {
      const active = t.dataset.engine === key;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    flowTitle2.textContent = cfg.title2;
    flowDesc2.textContent = cfg.desc2;
    supportStrip.hidden = !cfg.showCliList;
  });
});

function syncTopbar() {
  topbar.classList.toggle('is-scrolled', window.scrollY > 18);
}
window.addEventListener('scroll', syncTopbar, { passive: true });
syncTopbar();

// Desktop inertia-assisted smooth wheel scroll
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
    if (e.target && e.target.closest('textarea, [data-native-scroll]')) return;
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
      targetY = Math.max(0, Math.min(maxScroll(), el.getBoundingClientRect().top + window.scrollY - 76));
      if (rafId === null) {
        lastTime = 0;
        rafId = requestAnimationFrame(step);
      }
    });
  });
})();

window.addEventListener('resize', autoGrowInput, { passive: true });
loadPreset('launch');
