(function () {
  'use strict';

  /* ================= 配置 ================= */
  const API_BASE = '/api';
  const THEME_KEY = 'xiaoan_theme';

  /* ================= 元素 ================= */
  const els = {
    history: document.getElementById('history'),
    chatBody: document.getElementById('chatBody'),
    messages: document.getElementById('messages'),
    title: document.getElementById('chatTitle'),
    input: document.getElementById('input'),
    sendBtn: document.getElementById('sendBtn'),
    newChatBtn: document.getElementById('newChatBtn'),
    themeBtn: document.getElementById('themeBtn'),
  };

  /* ================= 状态 ================= */
  let sessions = [];
  let currentSession = null;
  let messages = [];
  let sending = false;

  /* ================= API 层 ================= */
  // 后端返回 {code, message, data}，这里统一解包成 data
  async function fetchJSON(url, options) {
    const res = await fetch(url, options);
    if (res.status === 204) return null;

    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch (_) {
      body = null;
    }

    if (!res.ok) {
      throw new Error((body && body.message) || ('HTTP ' + res.status));
    }

    // 统一解包 {code, message, data}
    if (body && typeof body === 'object' && 'code' in body) {
      const code = Number(body.code);
      if (!isNaN(code) && code >= 400) {
        throw new Error(body.message || ('错误码 ' + body.code));
      }
      if ('data' in body) return body.data;
    }
    return body;
  }

  // 从各种可能的返回结构里掏出会话名字符串
  function extractSessionId(raw) {
    if (typeof raw === 'string' && raw) return raw;
    if (raw && typeof raw === 'object') {
      const candidate =
        raw.current_session || raw.session_id || raw.id || raw.name || raw.data;
      if (typeof candidate === 'string' && candidate) return candidate;
    }
    return null;
  }

  const api = {
    list: async () => {
      const raw = await fetchJSON(API_BASE + '/sessions');
      return Array.isArray(raw) ? raw : [];
    },

    create: async () => {
      const raw = await fetchJSON(API_BASE + '/sessions', { method: 'POST' });
      const sid = extractSessionId(raw);
      if (!sid) {
        throw new Error(
          '创建会话失败：后端返回 ' + JSON.stringify(raw) + '，无法取出会话名'
        );
      }
      return sid;
    },

    get: async (name) => {
      const raw = await fetchJSON(API_BASE + '/sessions/' + encodeURIComponent(name));
      if (raw && Array.isArray(raw.messages)) return raw;
      // 兼容：后端直接返回 messages 数组
      if (Array.isArray(raw)) {
        return { current_session: name, messages: raw };
      }
      return { current_session: name, messages: [] };
    },

    remove: (name) =>
      fetch(API_BASE + '/sessions/' + encodeURIComponent(name), {
        method: 'DELETE',
      }),

    sendMessage: async (name, message) => {
      const raw = await fetchJSON(
        API_BASE + '/sessions/' + encodeURIComponent(name) + '/messages',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message }),
        }
      );
      return raw;
    },
  };

  /* ================= Markdown 极简渲染 ================= */
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function inlineMarkdown(text) {
    let s = escapeHtml(text);
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\n/g, '<br>');
    return s;
  }

  function renderMarkdown(text) {
    const blocks = String(text).split('```');
    let html = '';
    blocks.forEach((block, i) => {
      if (i % 2 === 1) {
        const nl = block.indexOf('\n');
        const code = nl === -1 ? block : block.slice(nl + 1);
        html += '<pre><code>' + escapeHtml(code.replace(/\n$/, '')) + '</code></pre>';
      } else {
        html += inlineMarkdown(block);
      }
    });
    return html;
  }

  /* ================= 时间格式化 ================= */
  function groupLabel(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '更早';
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();
    const t = d.getTime();
    if (t >= startOfToday) return '今天';
    if (t >= startOfToday - 86400000) return '昨天';
    return '更早';
  }

  function formatSessionLabel(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();
    const t = d.getTime();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (t >= startOfToday) return hh + ':' + mm;
    if (t >= startOfToday - 86400000) return '昨天 ' + hh + ':' + mm;
    const MM = String(d.getMonth() + 1).padStart(2, '0');
    const DD = String(d.getDate()).padStart(2, '0');
    return MM + '-' + DD + ' ' + hh + ':' + mm;
  }

  /* ================= 渲染：侧栏历史 ================= */
  function renderHistory() {
    els.history.innerHTML = '';

    if (!sessions.length) {
      const tip = document.createElement('div');
      tip.className = 'history-group-title';
      tip.textContent = '暂无会话';
      els.history.appendChild(tip);
      return;
    }

    const sorted = [...sessions].sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );
    let lastLabel = '';

    sorted.forEach((s) => {
      const label = groupLabel(s.created_at);
      if (label !== lastLabel) {
        const t = document.createElement('div');
        t.className = 'history-group-title';
        t.textContent = label;
        els.history.appendChild(t);
        lastLabel = label;
      }

      const item = document.createElement('div');
      item.className =
        'history-item' +
        (s.current_session === currentSession ? ' active' : '');
      item.innerHTML =
        '<span class="hi-icon">💬</span>' +
        '<span class="hi-title"></span>' +
        '<button class="hi-del" title="删除对话">✕</button>';

      item.querySelector('.hi-title').textContent = formatSessionLabel(
        s.created_at
      );

      item.addEventListener('click', () => openSession(s.current_session));
      item.querySelector('.hi-del').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteSession(s.current_session);
      });

      els.history.appendChild(item);
    });
  }

  /* ================= 渲染：单条消息 ================= */
  function buildMessage(m) {
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + m.role;

    if (m.role === 'user') {
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = m.content;
      wrap.appendChild(bubble);
      return wrap;
    }

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = '✦';

    const content = document.createElement('div');
    content.className = 'content';

    const md = document.createElement('div');
    md.className = 'md';
    if (m.pending && !m.content) {
      md.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>';
    } else {
      md.innerHTML = renderMarkdown(m.content);
    }
    content.appendChild(md);

    if (!m.pending) {
      const copy = document.createElement('button');
      copy.className = 'copy-btn';
      copy.textContent = '⧉ 复制';
      copy.addEventListener('click', () => {
        navigator.clipboard.writeText(m.content).then(() => {
          copy.textContent = '✓ 已复制';
          setTimeout(() => (copy.textContent = '⧉ 复制'), 1500);
        });
      });
      content.appendChild(copy);
    }

    wrap.appendChild(avatar);
    wrap.appendChild(content);
    return wrap;
  }

  /* ================= 渲染：消息列表 / 空状态 ================= */
  function renderMessages() {
    els.messages.innerHTML = '';

    if (!messages.length) {
      els.chatBody.classList.add('is-empty');
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.innerHTML =
        '<div class="empty-logo">✦</div>' +
        '<div class="empty-title">你好，我是小安</div>' +
        '<div class="empty-sub">有什么可以帮你的吗？</div>';
      els.messages.appendChild(empty);
      return;
    }

    els.chatBody.classList.remove('is-empty');
    messages.forEach((m) => els.messages.appendChild(buildMessage(m)));
    scrollToBottom();
  }

  /* ================= 渲染：标题 ================= */
  function renderTitle() {
    if (!currentSession) {
      els.title.textContent = '新对话';
      return;
    }
    const s = sessions.find((x) => x.current_session === currentSession);
    if (s) {
      els.title.textContent = formatSessionLabel(s.created_at);
    } else {
      // 找不到就显示会话名本身（时间字符串）
      els.title.textContent = currentSession;
    }
  }

  function renderAll() {
    renderHistory();
    renderMessages();
    renderTitle();
  }

  function scrollToBottom() {
    els.messages.scrollTop = els.messages.scrollHeight;
  }

  /* ================= 行为：拉取会话列表 ================= */
  async function refreshSessions() {
    try {
      sessions = await api.list();
    } catch (e) {
      console.error('拉取会话列表失败：', e);
      sessions = [];
    }
  }

  /* ================= 行为：打开会话 ================= */
  async function openSession(name) {
    if (!name || name === currentSession) return;
    try {
      const data = await api.get(name);
      currentSession = data.current_session || name;
      messages = Array.isArray(data.messages) ? data.messages : [];
      renderAll();
      els.input.focus();
    } catch (e) {
      alert('打开会话失败：' + e.message);
    }
  }

  /* ================= 行为：新建会话（前端草稿态） ================= */
  function newChat() {
    currentSession = null;
    messages = [];
    renderAll();
    els.input.value = '';
    autoResize();
    updateSendBtn();
    els.input.focus();
  }

  /* ================= 行为：删除会话 ================= */
  async function deleteSession(name) {
    const s = sessions.find((x) => x.current_session === name);
    const label = s ? formatSessionLabel(s.created_at) : name;
    if (!confirm('确定删除对话「' + label + '」吗？')) return;

    try {
      await api.remove(name);
      await refreshSessions();

      if (currentSession === name) {
        currentSession = null;
        messages = [];
        if (sessions.length) {
          const latest = [...sessions].sort(
            (a, b) => new Date(b.created_at) - new Date(a.created_at)
          )[0];
          await openSession(latest.current_session);
        } else {
          renderAll();
        }
      } else {
        renderHistory();
      }
    } catch (e) {
      alert('删除失败：' + e.message);
    }
  }

  /* ================= 输入框 ================= */
  function autoResize() {
    els.input.style.height = 'auto';
    els.input.style.height = Math.min(els.input.scrollHeight, 160) + 'px';
  }

  function updateSendBtn() {
    els.sendBtn.disabled = !els.input.value.trim() || sending;
  }

  /* ================= 行为：发送消息 ================= */
  async function send() {
    const text = els.input.value.trim();
    if (!text || sending) return;

    sending = true;
    updateSendBtn();

    messages.push({ role: 'user', content: text });
    els.input.value = '';
    autoResize();
    renderMessages();

    const placeholder = { role: 'assistant', content: '', pending: true };
    messages.push(placeholder);
    renderMessages();

    try {
      // 没有当前会话，先创建一个
      if (!currentSession) {
        currentSession = await api.create(); // 保证是字符串
        await refreshSessions();
        renderHistory();
        renderTitle();
      }

      const data = await api.sendMessage(currentSession, text);

      if (data && Array.isArray(data.messages)) {
        messages = data.messages.map((m) => ({
          role: m.role,
          content: m.content,
        }));
      } else {
        const reply =
          (data && (data.reply || data.content || data.answer)) ||
          '（后端未返回内容）';
        messages[messages.length - 1] = { role: 'assistant', content: reply };
      }

      await refreshSessions();
      renderAll();
    } catch (e) {
      placeholder.content =
        '请求失败：' +
        e.message +
        '\n\n请确认后端已实现 POST /api/sessions/{name}/messages 接口。';
      delete placeholder.pending;
      renderMessages();
    } finally {
      sending = false;
      updateSendBtn();
    }
  }

  /* ================= 主题 ================= */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    els.themeBtn.textContent = theme === 'dark' ? '☀️' : '🌙';
    localStorage.setItem(THEME_KEY, theme);
  }

  function initTheme() {
    applyTheme(localStorage.getItem(THEME_KEY) || 'dark');
  }

  /* ================= 事件绑定 ================= */
  els.sendBtn.addEventListener('click', send);
  els.newChatBtn.addEventListener('click', newChat);

  els.input.addEventListener('input', () => {
    autoResize();
    updateSendBtn();
  });

  els.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  });

  els.themeBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  /* ================= 启动 ================= */
  async function init() {
    initTheme();
    await refreshSessions();

    if (sessions.length) {
      const latest = [...sessions].sort(
        (a, b) => new Date(b.created_at) - new Date(a.created_at)
      )[0];
      await openSession(latest.current_session);
    } else {
      renderAll();
    }
    updateSendBtn();
    autoResize();
    els.input.focus();
  }

  init();
})();