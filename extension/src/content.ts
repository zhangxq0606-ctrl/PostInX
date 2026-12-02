import {
  cleanReplyContextLines,
  hasTranslatableText,
  isLikelyChinesePost,
  normalizeForCompare,
  stripZeroWidthForWrite,
} from './shared/prompt';
import { loadSettings } from './shared/storage';
import type {
  BridgeAckDetail,
  BridgeWriteDetail,
  BridgeWriteMode,
  TranslatePortEvent,
  TranslatePortRequest,
} from './shared/types';

document.documentElement.dataset.xtrContent = '1';

const EDITOR_SEL =
  'form textarea, [role="textbox"][contenteditable="true"], [role="textbox"][contenteditable="plaintext-only"], [data-testid^="tweetTextarea_"][contenteditable="true"], [data-testid^="tweetTextarea_"] [contenteditable="true"]';
const LEGACY_SEND_SEL = '[data-testid="tweetButton"],[data-testid="tweetButtonInline"]';
const SUBMIT_LABEL_RE = /^(发帖|发布|全部发帖|回复|回覆|發帖|發佈|全部發帖|post|post all|reply)$/i;
const REPLY_LABEL_RE = /^(回复|回覆|reply)$/i;

interface EditorSession {
  backupKey: string;
  state: 'idle' | 'streaming' | 'translated';
  originalText: string;
  translatedText: string;
  userEditedDuringStream: boolean;
  isProgrammaticWrite: boolean;
  activePort: chrome.runtime.Port | null;
  activeRequestId: string | null;
  bar: HTMLElement | null;
  lastStreamRenderAt: number;
  streamTimer: number | null;
  pendingStreamText: string | null;
}

const sessions = new WeakMap<HTMLElement, EditorSession>();
const mountedBars = new Set<HTMLElement>();
const barOwner = new WeakMap<HTMLElement, HTMLElement>();
const pendingBridgeAcks = new Map<string, (ack: BridgeAckDetail) => void>();

let seq = 0;
let shortcutEnabled = true;
let toastEl: HTMLElement | null = null;
let toastTimer: number | null = null;

function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now()}_${seq}`;
}

function showToast(message: string, tone: 'info' | 'error' = 'info', durationMs = 3200): void {
  if (!toastEl || !toastEl.isConnected) {
    toastEl = document.createElement('div');
    toastEl.setAttribute('data-xtr', 'toast');
    toastEl.className = 'xtr-toast';
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = message;
  toastEl.dataset.tone = tone;
  toastEl.classList.add('xtr-toast--visible');
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    toastEl?.classList.remove('xtr-toast--visible');
  }, durationMs);
}

document.addEventListener('xtr:ack', (event) => {
  const customEvent = event as CustomEvent<string>;
  try {
    const ack = JSON.parse(customEvent.detail) as BridgeAckDetail;
    const resolver = pendingBridgeAcks.get(ack.rid);
    if (resolver) {
      pendingBridgeAcks.delete(ack.rid);
      resolver(ack);
    }
  } catch {
    // Ignore malformed ack
  }
});

function writeViaBridge(
  ed: HTMLElement,
  session: EditorSession,
  mode: BridgeWriteMode,
  text: string,
  backupIfMissing = false,
): Promise<BridgeAckDetail> {
  const rid = nextId('rid');
  ed.setAttribute('data-xtr-ed', rid);
  session.isProgrammaticWrite = true;

  return new Promise<BridgeAckDetail>((resolve) => {
    const timeout = window.setTimeout(() => {
      if (pendingBridgeAcks.delete(rid)) {
        ed.removeAttribute('data-xtr-ed');
        session.isProgrammaticWrite = false;
        resolve({ rid, ok: false, err: '页面编辑器响应超时' });
      }
    }, 2000);

    pendingBridgeAcks.set(rid, (ack) => {
      window.clearTimeout(timeout);
      session.isProgrammaticWrite = false;
      resolve(ack);
    });

    const detail: BridgeWriteDetail = {
      rid,
      backupKey: session.backupKey,
      mode,
      text,
      backupIfMissing,
    };
    document.dispatchEvent(new CustomEvent('xtr:write', { detail: JSON.stringify(detail) }));
  });
}

function clearBackup(backupKey: string): void {
  document.dispatchEvent(new CustomEvent('xtr:clear-backup', { detail: JSON.stringify({ backupKey }) }));
}

function readEditorText(ed: HTMLElement): string {
  if (ed instanceof HTMLTextAreaElement) {
    return stripZeroWidthForWrite(ed.value);
  }
  const blocks = ed.querySelectorAll('[data-block="true"]');
  if (blocks.length > 0) {
    const text = Array.from(blocks)
      .map((b) => b.textContent ?? '')
      .join('\n');
    return stripZeroWidthForWrite(text);
  }
  return stripZeroWidthForWrite(ed.textContent ?? '');
}

function findSubmitButton(container: ParentNode): HTMLButtonElement | null {
  const legacy = container.querySelector<HTMLButtonElement>(LEGACY_SEND_SEL);
  if (legacy) {
    return legacy;
  }
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter(
    (b) => !b.closest('[data-xtr]'),
  );
  for (let i = buttons.length - 1; i >= 0; i--) {
    const label = (buttons[i].textContent ?? '').trim();
    if (SUBMIT_LABEL_RE.test(label)) {
      return buttons[i];
    }
  }
  return null;
}

function isTweetEditor(el: HTMLElement): boolean {
  if (el instanceof HTMLTextAreaElement) {
    if (el.disabled || el.readOnly || el.closest('[role="search"]')) {
      return false;
    }
    const form = el.closest('form');
    return Boolean(form && findSubmitButton(form));
  }
  if (!el.isContentEditable) {
    return false;
  }
  if (el.closest('[data-testid="dmComposerTextInput"], [data-testid="SearchBox_Search_Input"]')) {
    return false;
  }
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.documentElement) {
    if (/^tweetTextarea_\d+$/.test(cur.dataset.testid ?? '')) {
      return true;
    }
    cur = cur.parentElement;
  }
  const comp = composerOf(el);
  return Boolean(comp && findSubmitButton(comp));
}

function editorsIn(container: ParentNode): HTMLElement[] {
  const candidates: HTMLElement[] = [];
  for (const el of container.querySelectorAll<HTMLElement>(EDITOR_SEL)) {
    if (!candidates.includes(el) && isTweetEditor(el)) {
      candidates.push(el);
    }
  }
  return candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
}

function composerOf(ed: HTMLElement): HTMLElement | null {
  const form = ed.closest<HTMLElement>('form');
  if (form && findSubmitButton(form)) {
    return form;
  }
  for (let cur: HTMLElement | null = ed.parentElement; cur && cur !== document.documentElement; cur = cur.parentElement) {
    if (cur.querySelector(LEGACY_SEND_SEL) || cur.querySelector('[data-testid="toolBar"]')) {
      return cur;
    }
  }
  return null;
}

function sendButtonOf(ed: HTMLElement): HTMLButtonElement | null {
  const comp = composerOf(ed);
  return comp ? findSubmitButton(comp) : null;
}

function extractReplyContextInfo(ed: HTMLElement): { context: string; isOriginalChinese: boolean } {
  const sendBtn = sendButtonOf(ed);
  if (!sendBtn || !REPLY_LABEL_RE.test((sendBtn.textContent ?? '').trim())) {
    return { context: '', isOriginalChinese: false };
  }

  const comp = composerOf(ed);
  if (!comp) {
    return { context: '', isOriginalChinese: false };
  }

  const dialog = comp.closest<HTMLElement>('[role="dialog"]');
  const scope = dialog ?? document.querySelector<HTMLElement>('main');
  if (!scope) {
    return { context: '', isOriginalChinese: false };
  }

  // Legacy Draft.js selector first
  const legacyTweets = Array.from(scope.querySelectorAll<HTMLElement>('[data-testid="tweetText"]')).filter(
    (el) => !comp.contains(el) && Boolean(el.compareDocumentPosition(comp) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
  if (legacyTweets.length > 0) {
    const target = legacyTweets[legacyTweets.length - 1];
    const text = stripZeroWidthForWrite(target.innerText || target.textContent || '').trim().slice(0, 800);
    return { context: text, isOriginalChinese: isLikelyChinesePost(text) };
  }

  // For inline reply outside a modal, restrict scope to the nearest preceding <article> to avoid scooping feed tweets
  let walkRoot: HTMLElement | null = dialog;
  if (!walkRoot) {
    const precedingArticles = Array.from(scope.querySelectorAll<HTMLElement>('article')).filter(
      (el) => !comp.contains(el) && Boolean(el.compareDocumentPosition(comp) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
    walkRoot = precedingArticles[precedingArticles.length - 1] ?? null;
  }
  if (!walkRoot) {
    return { context: '', isOriginalChinese: false };
  }

  // New XDS modal/inline reply layout: collect readable text nodes preceding `comp`
  const lines: string[] = [];
  const walker = document.createTreeWalker(walkRoot, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || comp.contains(parent)) {
        return NodeFilter.FILTER_REJECT;
      }
      if (parent.closest('[data-xtr], svg, script, style')) {
        return NodeFilter.FILTER_REJECT;
      }
      // Only keep text appearing before the composer form
      if (!(parent.compareDocumentPosition(comp) & Node.DOCUMENT_POSITION_FOLLOWING)) {
        return NodeFilter.FILTER_REJECT;
      }
      // Skip modal header close/draft button text
      if (parent.closest('button') && !parent.closest('article')) {
        const btnText = (parent.textContent ?? '').trim();
        if (btnText === '草稿' || btnText === 'Drafts' || btnText === '显示原文' || btnText === 'Show original') {
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_REJECT;
      }
      return (node.nodeValue ?? '').trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });

  let curNode: Node | null;
  while ((curNode = walker.nextNode())) {
    if (curNode.nodeValue) {
      lines.push(curNode.nodeValue);
    }
  }

  const { context, wasAutoTranslated } = cleanReplyContextLines(lines);
  return {
    context,
    isOriginalChinese: !wasAutoTranslated && Boolean(context) && isLikelyChinesePost(context),
  };
}

function isSendEnabled(btn: HTMLButtonElement | null): boolean {
  if (!btn) {
    return false;
  }
  return !btn.disabled && btn.getAttribute('aria-disabled') !== 'true';
}

async function waitForEditorMatch(ed: HTMLElement, expected: string, timeoutMs = 1500): Promise<boolean> {
  const target = normalizeForCompare(expected);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (normalizeForCompare(readEditorText(ed)) === target) {
      return true;
    }
    await new Promise((r) => window.setTimeout(r, 40));
  }
  return normalizeForCompare(readEditorText(ed)) === target;
}

async function copyFallback(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function getOrCreateSession(ed: HTMLElement): EditorSession {
  const existing = sessions.get(ed);
  if (existing) {
    return existing;
  }
  const session: EditorSession = {
    backupKey: nextId('bak'),
    state: 'idle',
    originalText: '',
    translatedText: '',
    userEditedDuringStream: false,
    isProgrammaticWrite: false,
    activePort: null,
    activeRequestId: null,
    bar: null,
    lastStreamRenderAt: 0,
    streamTimer: null,
    pendingStreamText: null,
  };
  sessions.set(ed, session);

  const handleUserEdit = () => {
    if (session.isProgrammaticWrite) {
      return;
    }
    if (session.state === 'streaming') {
      session.userEditedDuringStream = true;
      cancelStreaming(ed, session, '检测到手动输入，已中止转换');
    } else if (session.state === 'translated' && !hasTranslatableText(readEditorText(ed))) {
      session.state = 'idle';
      session.originalText = '';
      session.translatedText = '';
      clearBackup(session.backupKey);
      renderBar(ed, session);
    }
  };

  ed.addEventListener('beforeinput', handleUserEdit);
  ed.addEventListener('input', handleUserEdit);
  return session;
}

function cancelStreaming(ed: HTMLElement, session: EditorSession, notice?: string): void {
  if (session.streamTimer !== null) {
    window.clearTimeout(session.streamTimer);
    session.streamTimer = null;
  }
  session.pendingStreamText = null;
  if (session.activePort && session.activeRequestId) {
    const cancelMsg: TranslatePortRequest = {
      type: 'cancel',
      requestId: session.activeRequestId,
    };
    try {
      session.activePort.postMessage(cancelMsg);
      session.activePort.disconnect();
    } catch {
      // Port already disconnected
    }
  }
  session.activePort = null;
  session.activeRequestId = null;
  session.state = session.originalText ? 'translated' : 'idle';
  renderBar(ed, session);
  if (notice) {
    showToast(notice, 'info');
  }
}

function flushStreamWrite(ed: HTMLElement, session: EditorSession): void {
  if (session.state !== 'streaming' || session.userEditedDuringStream || !session.pendingStreamText) {
    return;
  }
  const textToWrite = session.pendingStreamText;
  session.pendingStreamText = null;
  session.lastStreamRenderAt = Date.now();
  void writeViaBridge(ed, session, 'stream', textToWrite, false);
}

function scheduleStreamWrite(ed: HTMLElement, session: EditorSession, text: string): void {
  session.pendingStreamText = text;
  const elapsed = Date.now() - session.lastStreamRenderAt;
  if (elapsed >= 70) {
    if (session.streamTimer !== null) {
      window.clearTimeout(session.streamTimer);
      session.streamTimer = null;
    }
    flushStreamWrite(ed, session);
    return;
  }
  if (session.streamTimer === null) {
    session.streamTimer = window.setTimeout(() => {
      session.streamTimer = null;
      flushStreamWrite(ed, session);
    }, 70 - elapsed);
  }
}

async function startTranslation(ed: HTMLElement, fromRegenerate = false): Promise<void> {
  const session = getOrCreateSession(ed);

  if (session.state === 'streaming') {
    cancelStreaming(ed, session, '已取消转换');
    return;
  }

  const currentText = readEditorText(ed);
  const sourceText = fromRegenerate && session.originalText ? session.originalText : currentText;

  if (!hasTranslatableText(sourceText)) {
    showToast('请先输入要转换的中文内容', 'info', 2200);
    return;
  }

  const replyInfo = extractReplyContextInfo(ed);
  if (!fromRegenerate && replyInfo.isOriginalChinese) {
    showToast('对方原帖为中文，已为你按需转为英文（可随时点还原）', 'info', 2800);
  }

  if (!fromRegenerate) {
    session.originalText = sourceText;
  }
  session.userEditedDuringStream = false;
  session.state = 'streaming';
  renderBar(ed, session);

  // Save Draft.js ContentState snapshot without mutating the editor until deltas arrive
  const backupAck = await writeViaBridge(ed, session, 'backup', sourceText, true);
  if (!backupAck.ok && !backupAck.usedFallback) {
    session.state = 'idle';
    renderBar(ed, session);
    showToast(backupAck.err ?? '无法读取编辑器状态', 'error');
    return;
  }

  let port: chrome.runtime.Port;
  const requestId = nextId('req');
  try {
    port = chrome.runtime.connect({ name: 'postinx-stream' });
  } catch (err) {
    session.state = 'idle';
    session.activePort = null;
    session.activeRequestId = null;
    renderBar(ed, session);
    const msg = err instanceof Error ? err.message : String(err);
    const friendly = msg.includes('Extension context invalidated')
      ? '扩展刚更新过，请按 F5 刷新当前 X 页面后再试'
      : `无法连接扩展后台：${msg}`;
    showToast(friendly, 'error', 4800);
    return;
  }

  session.activePort = port;
  session.activeRequestId = requestId;

  port.onMessage.addListener(async (msg: TranslatePortEvent) => {
    if (msg.requestId !== requestId || session.userEditedDuringStream) {
      return;
    }

    if (msg.type === 'delta') {
      scheduleStreamWrite(ed, session, msg.text);
      return;
    }

    if (msg.type === 'done') {
      if (session.streamTimer !== null) {
        window.clearTimeout(session.streamTimer);
        session.streamTimer = null;
      }
      session.pendingStreamText = null;
      session.activePort = null;
      session.activeRequestId = null;
      try {
        port.disconnect();
      } catch {
        // Ignore
      }

      const finalText = stripZeroWidthForWrite(msg.text);
      session.translatedText = finalText;

      const commitAck = await writeViaBridge(ed, session, 'commit', finalText, false);
      const matched = commitAck.ok && (await waitForEditorMatch(ed, finalText));

      if (!matched) {
        await copyFallback(finalText);
        // Try restoring original Chinese if partial stream stayed in editor
        await writeViaBridge(ed, session, 'restore', session.originalText, false);
        session.state = 'idle';
        renderBar(ed, session);
        showToast('未能自动填入输入框，已将英文译文复制到剪贴板', 'error', 4200);
        return;
      }

      session.state = 'translated';
      renderBar(ed, session);

      const sendBtn = sendButtonOf(ed);
      if (sendBtn && !isSendEnabled(sendBtn)) {
        const prefix = msg.notice ? `${msg.notice}；` : '';
        showToast(`${prefix}英文已填入，发送按钮当前不可用（可能超出字数限制），请检查后手动发送`, 'info', 4500);
      } else if (msg.notice) {
        showToast(msg.notice, 'info', 3800);
      }
      return;
    }

    if (msg.type === 'error') {
      if (session.streamTimer !== null) {
        window.clearTimeout(session.streamTimer);
        session.streamTimer = null;
      }
      session.pendingStreamText = null;
      session.activePort = null;
      session.activeRequestId = null;
      try {
        port.disconnect();
      } catch {
        // Ignore
      }
      // Restore original Chinese if stream errored partway
      if (session.originalText) {
        await writeViaBridge(ed, session, 'restore', session.originalText, false);
      }
      session.state = 'idle';
      renderBar(ed, session);
      showToast(msg.message || '转换失败，请稍后重试', 'error', 4500);
    }
  });

  port.onDisconnect.addListener(() => {
    if (session.activeRequestId === requestId && session.state === 'streaming') {
      session.activePort = null;
      session.activeRequestId = null;
      session.state = 'idle';
      renderBar(ed, session);
      showToast('后台连接意外断开，请重试', 'error');
    }
  });

  const req: TranslatePortRequest = {
    type: 'translate',
    requestId,
    text: sourceText,
    replyContext: replyInfo.context || undefined,
  };
  try {
    port.postMessage(req);
  } catch (err) {
    session.activePort = null;
    session.activeRequestId = null;
    session.state = 'idle';
    renderBar(ed, session);
    const msg = err instanceof Error ? err.message : String(err);
    const friendly = msg.includes('Extension context invalidated')
      ? '扩展刚更新过，请按 F5 刷新当前 X 页面后再试'
      : `发送翻译请求失败：${msg}`;
    showToast(friendly, 'error', 4800);
  }
}

async function restoreOriginal(ed: HTMLElement): Promise<void> {
  const session = getOrCreateSession(ed);
  if (!session.originalText) {
    return;
  }
  const ack = await writeViaBridge(ed, session, 'restore', session.originalText, false);
  if (!ack.ok) {
    await copyFallback(session.originalText);
    showToast('还原写入失败，已将原中文复制到剪贴板', 'error');
    return;
  }
  session.state = 'idle';
  session.translatedText = '';
  renderBar(ed, session);
}

function renderBar(ed: HTMLElement, session: EditorSession): void {
  const bar = session.bar;
  if (!bar) {
    return;
  }

  bar.replaceChildren();

  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'xtr-btn xtr-btn--primary';

  if (session.state === 'streaming') {
    primaryBtn.textContent = '生成中 · 取消';
    primaryBtn.dataset.loading = 'true';
    primaryBtn.title = '点击取消当前转换';
    primaryBtn.addEventListener('mousedown', (e) => e.preventDefault());
    primaryBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      cancelStreaming(ed, session, '已取消转换');
    });
    bar.appendChild(primaryBtn);
    return;
  }

  if (session.state === 'translated') {
    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'xtr-btn xtr-btn--secondary';
    restoreBtn.textContent = '还原中文';
    restoreBtn.title = '无损恢复原中文草稿';
    restoreBtn.addEventListener('mousedown', (e) => e.preventDefault());
    restoreBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void restoreOriginal(ed);
    });

    const regenBtn = document.createElement('button');
    regenBtn.type = 'button';
    regenBtn.className = 'xtr-btn xtr-btn--ghost';
    regenBtn.textContent = '重写';
    regenBtn.title = '按原中文重新生成一版英文';
    regenBtn.addEventListener('mousedown', (e) => e.preventDefault());
    regenBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void startTranslation(ed, true);
    });

    bar.append(restoreBtn, regenBtn);
    return;
  }

  primaryBtn.textContent = '译';
  primaryBtn.title = shortcutEnabled ? '转为地道英文 (Alt+T)' : '转为地道英文';
  primaryBtn.addEventListener('mousedown', (e) => e.preventDefault());
  primaryBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void startTranslation(ed, false);
  });
  bar.appendChild(primaryBtn);
}

function findToolbarInsertion(
  comp: HTMLElement,
  ed: HTMLElement,
  sendBtn: HTMLButtonElement | null,
): { container: HTMLElement; before: HTMLElement | null; isToolbar: boolean } | null {
  const legacyToolbar = comp.querySelector<HTMLElement>('[data-testid="toolBar"]');
  if (legacyToolbar && sendBtn && legacyToolbar.contains(sendBtn)) {
    let rightGroup: HTMLElement | null = sendBtn;
    while (rightGroup && rightGroup.parentElement !== legacyToolbar) {
      rightGroup = rightGroup.parentElement;
    }
    if (rightGroup) {
      return { container: legacyToolbar, before: rightGroup, isToolbar: true };
    }
  }

  if (sendBtn) {
    let outermostRow: HTMLElement | null = null;
    for (let cur = sendBtn.parentElement; cur && cur !== comp.parentElement; cur = cur.parentElement) {
      if (cur.contains(ed)) {
        break;
      }
      const style = window.getComputedStyle(cur);
      const isFlexRow =
        (style.display === 'flex' || style.display === 'inline-flex') && style.flexDirection === 'row';
      if (isFlexRow && cur.querySelectorAll('button').length >= 2) {
        outermostRow = cur;
      }
      if (cur === comp) {
        break;
      }
    }
    if (outermostRow) {
      let rightGroup: HTMLElement | null = sendBtn;
      while (rightGroup && rightGroup.parentElement !== outermostRow) {
        rightGroup = rightGroup.parentElement;
      }
      if (rightGroup) {
        const rightStyle = window.getComputedStyle(rightGroup);
        if (
          rightGroup !== sendBtn &&
          (rightStyle.display === 'flex' || rightStyle.display === 'inline-flex') &&
          rightStyle.flexDirection === 'row'
        ) {
          return { container: rightGroup, before: rightGroup.firstElementChild as HTMLElement | null, isToolbar: false };
        }
        return { container: outermostRow, before: rightGroup, isToolbar: true };
      }
    }
    if (sendBtn.parentElement) {
      return { container: sendBtn.parentElement, before: sendBtn, isToolbar: false };
    }
  }

  if (legacyToolbar) {
    return { container: legacyToolbar, before: null, isToolbar: true };
  }
  return null;
}

function mountBarForEditor(ed: HTMLElement): void {
  const session = getOrCreateSession(ed);
  if (session.bar && session.bar.isConnected) {
    return;
  }

  const comp = composerOf(ed);
  const allEditors = comp ? editorsIn(comp) : [ed];
  const sendBtn = comp ? findSubmitButton(comp) : null;

  const bar = document.createElement('div');
  bar.setAttribute('data-xtr', 'bar');
  bar.className = 'xtr-bar';
  session.bar = bar;
  mountedBars.add(bar);
  barOwner.set(bar, ed);
  renderBar(ed, session);

  if (comp && allEditors.length === 1) {
    const slot = findToolbarInsertion(comp, ed, sendBtn);
    if (slot) {
      if (slot.isToolbar) {
        bar.classList.add('xtr-bar--toolbar');
      }
      if (slot.before) {
        slot.container.insertBefore(bar, slot.before);
      } else {
        slot.container.appendChild(bar);
      }
      return;
    }
  }

  const draftRoot =
    ed.closest<HTMLElement>('.DraftEditor-root') ??
    ed.closest<HTMLElement>('[data-testid^="tweetTextarea_"]') ??
    ed.parentElement;
  const hostBlock = draftRoot?.parentElement ?? ed.parentElement;
  if (hostBlock) {
    bar.classList.add('xtr-bar--inline');
    hostBlock.appendChild(bar);
  }
}

function scanComposers(): void {
  for (const bar of mountedBars) {
    const owner = barOwner.get(bar);
    if (!owner || !owner.isConnected || !bar.isConnected) {
      bar.remove();
      mountedBars.delete(bar);
    }
  }

  const editors = editorsIn(document);
  for (const ed of editors) {
    mountBarForEditor(ed);
  }
}

let scanTimer: number | null = null;
function scheduleScan(): void {
  if (scanTimer !== null) {
    return;
  }
  scanTimer = window.setTimeout(() => {
    scanTimer = null;
    scanComposers();
  }, 50);
}

const observer = new MutationObserver((mutations) => {
  for (const m of mutations) {
    const target = m.target as HTMLElement | null;
    if (target && target.closest?.('[data-xtr]')) {
      continue;
    }
    scheduleScan();
    break;
  }
});

window.addEventListener(
  'keydown',
  (e) => {
    if (!shortcutEnabled || e.isComposing) {
      return;
    }
    if (!(e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyT')) {
      return;
    }
    const active = document.activeElement as HTMLElement | null;
    const ed = active?.closest<HTMLElement>(EDITOR_SEL);
    if (!ed || !isTweetEditor(ed)) {
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    const currentSession = getOrCreateSession(ed);
    void startTranslation(ed, currentSession.state === 'translated');
  },
  true,
);

void loadSettings().then((s) => {
  shortcutEnabled = s.shortcutEnabled;
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') {
    return;
  }
  const updated = (changes['postinx_settings_v1'] ?? changes['x_translate_settings_v1'])?.newValue as
    | { shortcutEnabled?: boolean }
    | undefined;
  if (updated && typeof updated.shortcutEnabled === 'boolean') {
    shortcutEnabled = updated.shortcutEnabled;
    scanComposers();
  }
});

function startObserving(): void {
  if (!document.body) {
    window.addEventListener('DOMContentLoaded', startObserving, { once: true });
    return;
  }
  observer.observe(document.body, { childList: true, subtree: true });
  scanComposers();
}

startObserving();
