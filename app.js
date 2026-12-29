(function () {
  "use strict";

  var STORAGE_TOKEN = "portal.token";
  var STORAGE_REPO = "portal.repo";
  var STORAGE_THEME = "portal.theme";
  var DEFAULT_REPO = "GrokBotAll/bot-portal-chats";
  var POLL_MS = 7000;
  var API_ROOT = "https://api.github.com";
  var BOT_RE = /^<!--\s*bot:([^>]+?)\s*-->\s*/;
  var COMMENT_RE = /<!--[\s\S]*?-->/g;
  var AGENT_ID_RE = /<!--\s*agent_id:\s*([0-9a-fA-F-]{36})\s*-->/;
  var REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  var avatarSeq = 0;

  var ASSISTANTS = {
    "66ad0ef0-7d3e-4734-9934-056153933fe1": { shape: "square", color: "black" },
    "59f8a25d-de5a-4522-a0a5-99c5ac64eb20": { shape: "house", color: "black" },
    "32b3d1c1-e838-4f38-83e4-3d8ee9669c9f": { shape: "blob", color: "green" },
    "23925fd7-9848-462f-a6ae-b0a2a8620bd7": { shape: "squircle", color: "gray" },
    "05f0ebea-b596-4f75-94d6-b2f68b6c53f6": { shape: "tablet", color: "cyan" },
    "bbdaed3d-500f-40f0-8e36-1dec3a7e742c": { shape: "square", color: "violet" },
    "43f2fb37-254f-4629-9f09-2ae6eb6b446e": { shape: "pebble", color: "blue" },
    "c1d99c43-2c0c-41ed-9a09-0221381441b5": { shape: "teardrop", color: "red" },
    "bd23db63-7bef-4cef-bd77-ce526e845faf": { shape: "squircle", color: "yellow" },
    "906d834b-e5d0-4b8a-8d91-942c4ec2bdf2": { shape: "cloud", color: "red" },
    "aaeab234-a814-47bb-93fa-7c1d2635c0a2": { shape: "star", color: "gray" },
    "fd49439d-54d3-4354-b399-751098e6464e": { shape: "wedge", color: "blue" },
    "72d80bbd-8215-4377-8119-aae378c6c4a2": { shape: "pebble", color: "blueDeep", eyeTilt: 8 },
    "69c7a229-a46e-4180-bdc4-f4790a466529": { shape: "blob", color: "black" }
  };

  var TITLE_TO_ID = {
    "системан": "66ad0ef0-7d3e-4734-9934-056153933fe1",
    "прораб": "59f8a25d-de5a-4522-a0a5-99c5ac64eb20",
    "снабженец": "32b3d1c1-e838-4f38-83e4-3d8ee9669c9f",
    "юрист": "23925fd7-9848-462f-a6ae-b0a2a8620bd7",
    "упаковщик telegram-канала": "05f0ebea-b596-4f75-94d6-b2f68b6c53f6",
    "комментатор": "bbdaed3d-500f-40f0-8e36-1dec3a7e742c",
    "vk smm: сообщество и канал": "43f2fb37-254f-4629-9f09-2ae6eb6b446e",
    "тренд-хантер": "c1d99c43-2c0c-41ed-9a09-0221381441b5",
    "закупщик посевов в telegram и max": "bd23db63-7bef-4cef-bd77-ce526e845faf",
    "кейсы из отзывов": "906d834b-e5d0-4b8a-8d91-942c4ec2bdf2",
    "рутина": "aaeab234-a814-47bb-93fa-7c1d2635c0a2",
    "ton трейдер": "fd49439d-54d3-4354-b399-751098e6464e",
    "российский прокси": "72d80bbd-8215-4377-8119-aae378c6c4a2",
    "grok bot": "69c7a229-a46e-4180-bdc4-f4790a466529"
  };

  var AVATAR_COLORS = {
    black: { from: "#3A3A3C", to: "#1C1C1E", eyes: "#F5F5F7" },
    green: { from: "#7CB389", to: "#4F8A62", eyes: "#161618" },
    gray: { from: "#B0B0B5", to: "#8E8E93", eyes: "#161618" },
    cyan: { from: "#7EC8D4", to: "#4FA8B8", eyes: "#161618" },
    violet: { from: "#A898C9", to: "#7D6BA8", eyes: "#161618" },
    blue: { from: "#7BA7CC", to: "#4E84B0", eyes: "#161618" },
    blueDeep: { from: "#6A93B8", to: "#3D6A8C", eyes: "#161618" },
    red: { from: "#E08A8A", to: "#C45C5C", eyes: "#161618" },
    yellow: { from: "#E2C56A", to: "#C9A43A", eyes: "#161618" }
  };

  var FALLBACK_COLORS = ["blue", "green", "violet", "cyan", "red", "yellow", "gray"];

  var ICONS = {
    themeDark:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 14.4A7.8 7.8 0 0 1 9.6 3.8 8.2 8.2 0 1 0 20.2 14.4z"/></svg>',
    themeLight:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.4"/><path d="M12 3.2v1.7M12 19.1v1.7M4.9 4.9l1.2 1.2M17.9 17.9l1.2 1.2M3.2 12h1.7M19.1 12h1.7M4.9 19.1l1.2-1.2M17.9 6.1l1.2-1.2"/></svg>',
    refresh:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.2-5.5"/><path d="M20 4.8V9h-4.2"/></svg>',
    back:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>',
    send:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 18.5V6.2"/><path d="M6.8 11.2 12 6l5.2 5.2"/></svg>',
    logout:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 5.5H7.2A1.7 1.7 0 0 0 5.5 7.2v9.6A1.7 1.7 0 0 0 7.2 18.5H10"/><path d="M13.2 12H20"/><path d="M17.2 8.8 20.4 12l-3.2 3.2"/></svg>'
  };

  var state = {
    token: "",
    repo: DEFAULT_REPO,
    issues: [],
    filter: "",
    activeIssue: null,
    comments: [],
    commentsEtag: "",
    issuesEtag: "",
    waitingForReply: false,
    waitingAfterId: 0,
    pollTimer: null,
    sending: false,
    loadingChat: false
  };

  var els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function cacheEls() {
    els.loginScreen = $("login-screen");
    els.portal = $("portal");
    els.loginForm = $("login-form");
    els.repoInput = $("repo-input");
    els.tokenInput = $("token-input");
    els.loginError = $("login-error");
    els.loginBtn = $("login-btn");
    els.themeBtn = $("theme-btn");
    els.themeBtnChat = $("theme-btn-chat");
    els.refreshBtn = $("refresh-btn");
    els.refreshBtnChat = $("refresh-btn-chat");
    els.logoutBtn = $("logout-btn");
    els.searchInput = $("search-input");
    els.chatList = $("chat-list");
    els.listStatus = $("list-status");
    els.chatEmpty = $("chat-empty");
    els.chatView = $("chat-view");
    els.backBtn = $("back-btn");
    els.chatAvatar = $("chat-avatar");
    els.chatTitle = $("chat-title");
    els.chatSubtitle = $("chat-subtitle");
    els.messages = $("messages");
    els.waiting = $("waiting-indicator");
    els.chatError = $("chat-error");
    els.composer = $("composer");
    els.composerInput = $("composer-input");
    els.sendBtn = $("send-btn");
    els.confirmModal = $("confirm-modal");
    els.confirmCancel = $("confirm-cancel");
    els.confirmOk = $("confirm-ok");
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isSafeHttpUrl(url) {
    return /^https?:\/\/[^\s<>"']+$/i.test(url);
  }

  function renderMarkdown(source) {
    var escaped = escapeHtml(source == null ? "" : String(source));
    var slots = [];

    function stash(html) {
      var key = "\u0000SLOT" + slots.length + "\u0000";
      slots.push(html);
      return key;
    }

    escaped = escaped.replace(/```([\s\S]*?)```/g, function (_, code) {
      var cleaned = code.replace(/^\n/, "").replace(/\n$/, "");
      return stash("<pre><code>" + cleaned + "</code></pre>");
    });

    escaped = escaped.replace(/`([^`\n]+)`/g, function (_, code) {
      return stash("<code>" + code + "</code>");
    });

    escaped = escaped.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      function (_, text, url) {
        var rawUrl = url
          .replace(/&amp;/g, "&")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'");
        if (!isSafeHttpUrl(rawUrl)) {
          return text;
        }
        return stash(
          '<a href="' +
            escapeHtml(rawUrl) +
            '" target="_blank" rel="noopener noreferrer">' +
            text +
            "</a>"
        );
      }
    );

    escaped = escaped.replace(
      /(^|[\s(>])((https?:\/\/)[^\s<]+)/g,
      function (match, prefix, url) {
        var trimmed = url.replace(/[),.;!?]+$/g, "");
        var trail = url.slice(trimmed.length);
        var rawUrl = trimmed
          .replace(/&amp;/g, "&")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'");
        if (!isSafeHttpUrl(rawUrl)) {
          return match;
        }
        return (
          prefix +
          stash(
            '<a href="' +
              escapeHtml(rawUrl) +
              '" target="_blank" rel="noopener noreferrer">' +
              trimmed +
              "</a>"
          ) +
          trail
        );
      }
    );

    escaped = escaped.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    escaped = escaped.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    escaped = escaped.replace(/\n/g, "<br>");

    for (var i = 0; i < slots.length; i += 1) {
      escaped = escaped.replace("\u0000SLOT" + i + "\u0000", slots[i]);
    }

    return escaped;
  }

  function stripComments(text) {
    return String(text || "").replace(COMMENT_RE, "");
  }

  function firstVisibleLine(body) {
    var cleaned = stripComments(body).replace(/\r/g, "");
    var lines = cleaned.split("\n");
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i].trim();
      if (line) {
        return line;
      }
    }
    return "Нет описания";
  }

  function parseBotComment(body) {
    var text = String(body || "");
    var match = text.match(BOT_RE);
    if (!match) {
      return { incoming: false, name: "", text: text };
    }
    return {
      incoming: true,
      name: match[1].trim(),
      text: text.slice(match[0].length)
    };
  }

  function hashString(value) {
    var hash = 0;
    var str = String(value || "");
    for (var i = 0; i < str.length; i += 1) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash);
  }

  function extractAgentId(body) {
    var match = String(body || "").match(AGENT_ID_RE);
    return match ? match[1].toLowerCase() : "";
  }

  function resolveAssistant(issue) {
    var source = issue || {};
    var id = extractAgentId(source.body);
    if (!id) {
      id = TITLE_TO_ID[String(source.title || "").trim().toLowerCase()] || "";
    }
    if (id && ASSISTANTS[id]) {
      return ASSISTANTS[id];
    }
    var name = String(source.title || source.name || "assistant");
    return {
      shape: "circle",
      color: FALLBACK_COLORS[hashString(name) % FALLBACK_COLORS.length]
    };
  }

  function shapeMarkup(shape) {
    if (shape === "square") {
      return '<rect x="8" y="8" width="48" height="48" rx="12"/>';
    }
    if (shape === "squircle") {
      return '<rect x="7" y="7" width="50" height="50" rx="18"/>';
    }
    if (shape === "blob") {
      return '<path d="M33 7.5c12.4-.4 23.2 7.6 24.4 19.6 1.3 12.6-6.2 24.8-18.6 27.2C26.2 56.8 13.8 50.6 9.6 39.2 5.2 27.2 12.4 13.8 24.2 9.4 27 8.3 30 7.6 33 7.5z"/>';
    }
    if (shape === "pebble") {
      return '<ellipse cx="32" cy="33.5" rx="25.5" ry="20.5"/>';
    }
    if (shape === "house") {
      return '<path d="M32 8.5 53.5 24.2c1.2.9 1.9 2.3 1.9 3.8V51c0 2.5-2 4.5-4.5 4.5h-37.8C10.6 55.5 8.6 53.5 8.6 51V28c0-1.5.7-2.9 1.9-3.8L32 8.5z"/>';
    }
    if (shape === "tablet") {
      return '<rect x="18" y="4.5" width="28" height="55" rx="12"/>';
    }
    if (shape === "teardrop") {
      return '<path d="M32 7.5c0 0 21 20.2 21 33.2 0 10.2-9.2 16.8-21 16.8S11 50.9 11 40.7C11 27.7 32 7.5 32 7.5z"/>';
    }
    if (shape === "cloud") {
      return '<path d="M20.5 44.5c-5.4 0-9.3-3.8-9.3-8.6 0-4.2 2.8-7.6 6.7-8.4.8-6.2 6.1-10.8 12.4-10.8 4.4 0 8.3 2.3 10.4 5.8 1.2-.5 2.5-.8 3.9-.8 5.4 0 9.8 4.2 9.8 9.4 0 .6-.1 1.2-.2 1.8 3.3 1.2 5.6 4.3 5.6 7.9 0 4.7-3.9 8.5-8.8 8.5H20.5z"/>';
    }
    if (shape === "star") {
      return '<path d="M32 8.2 37.6 22.4 53 23.2 41.4 33.2 45.2 48.4 32 40.2 18.8 48.4 22.6 33.2 11 23.2 26.4 22.4Z" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    if (shape === "wedge") {
      return '<path d="M32 9.2 54.2 48.6c1.3 2.3-.4 5.2-3.1 5.2H12.9c-2.7 0-4.4-2.9-3.1-5.2L32 9.2z" stroke-linejoin="round"/>';
    }
    return '<circle cx="32" cy="32" r="24"/>';
  }

  function eyeMarkup(tilt, eyeY) {
    var angle = typeof tilt === "number" ? tilt : 18;
    var y = eyeY || 24;
    return (
      '<g class="avatar-eyes">' +
      '<rect x="21.2" y="' +
      y +
      '" width="7.2" height="15.4" rx="3.6" transform="rotate(' +
      angle +
      " 24.8 " +
      (y + 7.7) +
      ')"/>' +
      '<rect x="35.4" y="' +
      (y - 1.6) +
      '" width="7.2" height="15.4" rx="3.6" transform="rotate(' +
      angle +
      " 39 " +
      (y + 6.1) +
      ')"/>' +
      "</g>"
    );
  }

  function eyesOffset(shape) {
    if (shape === "house") {
      return 28;
    }
    if (shape === "pebble") {
      return 25;
    }
    if (shape === "cloud") {
      return 27;
    }
    if (shape === "teardrop") {
      return 28;
    }
    if (shape === "wedge") {
      return 30;
    }
    if (shape === "star") {
      return 26;
    }
    return 24;
  }

  function renderAvatarSvg(spec) {
    avatarSeq += 1;
    var gid = "avg" + avatarSeq;
    var cid = "avc" + avatarSeq;
    var palette = AVATAR_COLORS[spec.color] || AVATAR_COLORS.gray;
    var shape = shapeMarkup(spec.shape);
    return (
      '<svg viewBox="0 0 64 64" aria-hidden="true">' +
      "<defs>" +
      '<radialGradient id="' +
      gid +
      '" cx="34%" cy="28%" r="78%">' +
      '<stop offset="0%" stop-color="' +
      palette.from +
      '"/>' +
      '<stop offset="100%" stop-color="' +
      palette.to +
      '"/>' +
      "</radialGradient>" +
      '<clipPath id="' +
      cid +
      '">' +
      shape +
      "</clipPath>" +
      "</defs>" +
      '<g fill="url(#' +
      gid +
      ')" stroke="url(#' +
      gid +
      ')" stroke-width="2.4">' +
      shape +
      "</g>" +
      '<ellipse clip-path="url(#' +
      cid +
      ')" cx="24" cy="20" rx="10" ry="6" fill="#FFFFFF" opacity="0.22"/>' +
      '<g fill="' +
      palette.eyes +
      '">' +
      eyeMarkup(spec.eyeTilt, eyesOffset(spec.shape)) +
      "</g>" +
      "</svg>"
    );
  }

  function formatTime(iso) {
    if (!iso) {
      return "";
    }
    var date = new Date(iso);
    if (isNaN(date.getTime())) {
      return "";
    }
    var now = new Date();
    var sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    if (sameDay) {
      return date.toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit"
      });
    }
    var sameYear = date.getFullYear() === now.getFullYear();
    return date.toLocaleString("ru-RU", {
      day: "numeric",
      month: "short",
      year: sameYear ? undefined : "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatListTime(iso) {
    if (!iso) {
      return "";
    }
    var date = new Date(iso);
    if (isNaN(date.getTime())) {
      return "";
    }
    var now = new Date();
    var sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    if (sameDay) {
      return date.toLocaleTimeString("ru-RU", {
        hour: "2-digit",
        minute: "2-digit"
      });
    }
    return date.toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short"
    });
  }

  function applyTheme(theme, persist) {
    var next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", next === "light" ? "#ffffff" : "#0b0b0d");
    }
    var icon = next === "light" ? ICONS.themeDark : ICONS.themeLight;
    els.themeBtn.innerHTML = icon;
    els.themeBtnChat.innerHTML = icon;
    if (persist === false) {
      return;
    }
    try {
      localStorage.setItem(STORAGE_THEME, next);
    } catch (err) {
      /* ignore quota / private mode */
    }
  }

  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "light"
      ? "light"
      : "dark";
  }

  function toggleTheme() {
    applyTheme(currentTheme() === "light" ? "dark" : "light", true);
  }

  function showLoginError(message) {
    els.loginError.hidden = !message;
    els.loginError.textContent = message || "";
  }

  function showChatError(message) {
    els.chatError.hidden = !message;
    els.chatError.textContent = message || "";
  }

  function showListStatus(message) {
    els.listStatus.hidden = !message;
    els.listStatus.textContent = message || "";
  }

  function setLoginVisible(visible) {
    els.loginScreen.hidden = !visible;
    els.portal.hidden = visible;
  }

  function githubErrorMessage(status) {
    if (status === 401) {
      return "Неверный токен. Проверьте GitHub Personal Access Token.";
    }
    if (status === 403) {
      return "Доступ запрещён. У токена недостаточно прав или превышен лимит запросов GitHub.";
    }
    if (status === 404) {
      return "Репозиторий не найден или токен не имеет к нему доступа.";
    }
    return "Не удалось выполнить запрос к GitHub (код " + status + ").";
  }

  function apiHeaders(extra) {
    var headers = {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + state.token,
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (extra) {
      Object.keys(extra).forEach(function (key) {
        headers[key] = extra[key];
      });
    }
    return headers;
  }

  function apiFetch(path, options) {
    var opts = options || {};
    return fetch(API_ROOT + path, {
      method: opts.method || "GET",
      headers: apiHeaders(opts.headers),
      body: opts.body,
      cache: "no-store"
    });
  }

  function parseRepo(value) {
    var repo = String(value || "").trim().replace(/^\/+|\/+$/g, "");
    if (!REPO_RE.test(repo)) {
      return "";
    }
    return repo;
  }

  function saveSession(token, repo) {
    localStorage.setItem(STORAGE_TOKEN, token);
    localStorage.setItem(STORAGE_REPO, repo);
  }

  function clearSession() {
    localStorage.clear();
  }

  function systemTheme() {
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    } catch (err) {
      return "light";
    }
  }

  function readStoredTheme() {
    try {
      var stored = localStorage.getItem(STORAGE_THEME);
      if (stored === "light" || stored === "dark") {
        return stored;
      }
    } catch (err) {
      /* ignore private mode */
    }
    return systemTheme();
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    if (!state.activeIssue) {
      return;
    }
    if (document.visibilityState !== "visible") {
      return;
    }
    state.pollTimer = setInterval(function () {
      if (document.visibilityState !== "visible" || !state.activeIssue) {
        stopPolling();
        return;
      }
      loadComments({ silent: true, useEtag: true });
    }, POLL_MS);
  }

  function paintAvatar(node, issue) {
    node.textContent = "";
    node.innerHTML = renderAvatarSvg(resolveAssistant(issue));
  }

  function paintWaitingAvatar() {
    var slot = els.waiting.querySelector(".waiting-avatar");
    if (slot && state.activeIssue) {
      paintAvatar(slot, state.activeIssue);
    }
  }

  function filteredIssues() {
    var q = state.filter.trim().toLowerCase();
    if (!q) {
      return state.issues;
    }
    return state.issues.filter(function (issue) {
      var title = String(issue.title || "").toLowerCase();
      var preview = firstVisibleLine(issue.body).toLowerCase();
      return title.indexOf(q) !== -1 || preview.indexOf(q) !== -1;
    });
  }

  function renderChatList() {
    var items = filteredIssues();
    els.chatList.textContent = "";

    if (!state.issues.length) {
      showListStatus("Открытых чатов пока нет.");
      return;
    }
    if (!items.length) {
      showListStatus("Ничего не найдено.");
      return;
    }
    showListStatus("");

    items.forEach(function (issue) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chat-item";
      btn.setAttribute("role", "listitem");
      if (state.activeIssue && state.activeIssue.number === issue.number) {
        btn.classList.add("is-active");
      }

      var avatar = document.createElement("div");
      avatar.className = "avatar";
      paintAvatar(avatar, issue);

      var body = document.createElement("div");
      body.className = "chat-item-body";

      var name = document.createElement("p");
      name.className = "chat-item-name";
      name.textContent = issue.title || "Без названия";

      var preview = document.createElement("p");
      preview.className = "chat-item-preview";
      preview.textContent = firstVisibleLine(issue.body);

      body.appendChild(name);
      body.appendChild(preview);

      var time = document.createElement("time");
      time.className = "chat-item-time";
      time.dateTime = issue.updated_at || "";
      time.textContent = formatListTime(issue.updated_at);

      btn.appendChild(avatar);
      btn.appendChild(body);
      btn.appendChild(time);
      btn.addEventListener("click", function () {
        openChat(issue);
      });
      els.chatList.appendChild(btn);
    });
  }

  function renderMessages(options) {
    var opts = options || {};
    var stickToBottom =
      opts.forceScroll ||
      els.messages.scrollHeight - els.messages.scrollTop - els.messages.clientHeight < 80;

    els.messages.textContent = "";

    if (!state.comments.length) {
      var empty = document.createElement("p");
      empty.className = "list-status";
      empty.textContent = "Сообщений пока нет. Напишите первым.";
      els.messages.appendChild(empty);
    }

    state.comments.forEach(function (comment) {
      var parsed = parseBotComment(comment.body);
      var row = document.createElement("article");
      row.className = "msg-row " + (parsed.incoming ? "in" : "out");

      var bubble = document.createElement("div");
      bubble.className = "bubble";

      var text = document.createElement("div");
      text.className = "bubble-text";
      text.innerHTML = renderMarkdown(parsed.text);

      var time = document.createElement("time");
      time.className = "msg-time";
      time.dateTime = comment.created_at || "";
      time.textContent = formatTime(comment.created_at);

      bubble.appendChild(text);
      bubble.appendChild(time);

      if (parsed.incoming) {
        var msgAvatar = document.createElement("div");
        msgAvatar.className = "avatar avatar-msg";
        paintAvatar(msgAvatar, state.activeIssue || { title: parsed.name });

        var stack = document.createElement("div");
        stack.className = "msg-in-stack";

        var sender = document.createElement("div");
        sender.className = "msg-sender";
        sender.textContent = parsed.name;

        stack.appendChild(sender);
        stack.appendChild(bubble);
        row.appendChild(msgAvatar);
        row.appendChild(stack);
      } else {
        row.appendChild(bubble);
      }
      els.messages.appendChild(row);
    });

    if (stickToBottom) {
      els.messages.scrollTop = els.messages.scrollHeight;
    }
  }

  function updateWaitingState() {
    if (!state.waitingForReply) {
      els.waiting.hidden = true;
      return;
    }
    var found = state.comments.some(function (comment) {
      return comment.id > state.waitingAfterId && parseBotComment(comment.body).incoming;
    });
    if (found) {
      state.waitingForReply = false;
      els.waiting.hidden = true;
    } else {
      paintWaitingAvatar();
      els.waiting.hidden = false;
    }
  }

  function setChatOpen(open) {
    els.portal.classList.toggle("is-chat-open", open);
    els.chatView.hidden = !open;
    if (window.matchMedia("(min-width: 768px)").matches) {
      els.chatEmpty.hidden = open;
    }
  }

  function closeChat() {
    stopPolling();
    state.activeIssue = null;
    state.comments = [];
    state.commentsEtag = "";
    state.waitingForReply = false;
    els.waiting.hidden = true;
    showChatError("");
    setChatOpen(false);
    renderChatList();
  }

  function openChat(issue) {
    state.activeIssue = issue;
    state.comments = [];
    state.commentsEtag = "";
    state.waitingForReply = false;
    els.waiting.hidden = true;
    showChatError("");
    paintAvatar(els.chatAvatar, issue);
    paintWaitingAvatar();
    els.chatTitle.textContent = issue.title || "Чат";
    els.chatSubtitle.textContent = firstVisibleLine(issue.body);
    setChatOpen(true);
    renderChatList();
    renderMessages({ forceScroll: true });
    loadComments({ silent: false, useEtag: false }).then(function () {
      startPolling();
    });
    if (window.matchMedia("(min-width: 768px)").matches) {
      els.composerInput.focus();
    }
  }

  function loadIssues(options) {
    var opts = options || {};
    if (!opts.silent) {
      showListStatus("Загрузка чатов…");
    }
    var headers = {};
    if (opts.useEtag && state.issuesEtag) {
      headers["If-None-Match"] = state.issuesEtag;
    }
    return apiFetch(
      "/repos/" +
        state.repo +
        "/issues?state=open&per_page=100&sort=updated&direction=desc",
      { headers: headers }
    )
      .then(function (res) {
        if (res.status === 304) {
          return null;
        }
        if (!res.ok) {
          throw { status: res.status };
        }
        var etag = res.headers.get("ETag");
        if (etag) {
          state.issuesEtag = etag;
        }
        return res.json();
      })
      .then(function (data) {
        if (!data) {
          return;
        }
        state.issues = (data || []).filter(function (item) {
          return !item.pull_request;
        });
        if (state.activeIssue) {
          var updated = state.issues.filter(function (item) {
            return item.number === state.activeIssue.number;
          })[0];
          if (updated) {
            state.activeIssue = updated;
            els.chatTitle.textContent = updated.title || "Чат";
            els.chatSubtitle.textContent = firstVisibleLine(updated.body);
          }
        }
        renderChatList();
      })
      .catch(function (err) {
        var status = err && err.status;
        if (status === 401 || status === 403) {
          showListStatus(githubErrorMessage(status));
        } else if (status) {
          showListStatus(githubErrorMessage(status));
        } else {
          showListStatus("Не удалось загрузить список чатов. Проверьте соединение.");
        }
      });
  }

  function loadComments(options) {
    var opts = options || {};
    if (!state.activeIssue) {
      return Promise.resolve();
    }
    var issueNumber = state.activeIssue.number;
    if (!opts.silent) {
      state.loadingChat = true;
    }
    var headers = {};
    if (opts.useEtag && state.commentsEtag) {
      headers["If-None-Match"] = state.commentsEtag;
    }
    return apiFetch(
      "/repos/" +
        state.repo +
        "/issues/" +
        issueNumber +
        "/comments?per_page=100",
      { headers: headers }
    )
      .then(function (res) {
        if (!state.activeIssue || state.activeIssue.number !== issueNumber) {
          return null;
        }
        if (res.status === 304) {
          return { notModified: true };
        }
        if (!res.ok) {
          throw { status: res.status };
        }
        var etag = res.headers.get("ETag");
        if (etag) {
          state.commentsEtag = etag;
        }
        return res.json();
      })
      .then(function (data) {
        if (!data || data.notModified) {
          return;
        }
        if (!state.activeIssue || state.activeIssue.number !== issueNumber) {
          return;
        }
        var next = Array.isArray(data) ? data : [];
        var changed =
          next.length !== state.comments.length ||
          (next.length &&
            state.comments.length &&
            next[next.length - 1].id !== state.comments[state.comments.length - 1].id);
        state.comments = next;
        if (changed || !opts.silent) {
          renderMessages({ forceScroll: !opts.silent });
        }
        updateWaitingState();
        showChatError("");
      })
      .catch(function (err) {
        if (!opts.silent) {
          var status = err && err.status;
          showChatError(
            status
              ? githubErrorMessage(status)
              : "Не удалось загрузить сообщения. Проверьте соединение."
          );
        }
      })
      .then(function () {
        state.loadingChat = false;
      });
  }

  function autoGrow() {
    els.composerInput.style.height = "auto";
    els.composerInput.style.height =
      Math.min(els.composerInput.scrollHeight, 140) + "px";
    els.sendBtn.disabled = !els.composerInput.value.trim() || state.sending;
  }

  function sendMessage(event) {
    event.preventDefault();
    if (!state.activeIssue || state.sending) {
      return;
    }
    var text = els.composerInput.value.trim();
    if (!text) {
      return;
    }
    state.sending = true;
    els.sendBtn.disabled = true;
    showChatError("");
    var lastId = state.comments.length
      ? state.comments[state.comments.length - 1].id
      : 0;

    apiFetch("/repos/" + state.repo + "/issues/" + state.activeIssue.number + "/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: text })
    })
      .then(function (res) {
        if (!res.ok) {
          throw { status: res.status };
        }
        return res.json();
      })
      .then(function (comment) {
        els.composerInput.value = "";
        autoGrow();
        state.comments = state.comments.concat([comment]);
        state.commentsEtag = "";
        state.waitingForReply = true;
        state.waitingAfterId = comment.id || lastId;
        renderMessages({ forceScroll: true });
        updateWaitingState();
        loadIssues({ silent: true });
      })
      .catch(function (err) {
        var status = err && err.status;
        showChatError(
          status
            ? githubErrorMessage(status)
            : "Не удалось отправить сообщение. Проверьте соединение."
        );
      })
      .then(function () {
        state.sending = false;
        autoGrow();
      });
  }

  function refreshAll() {
    var tasks = [loadIssues({ silent: false })];
    if (state.activeIssue) {
      tasks.push(loadComments({ silent: false, useEtag: false }));
    }
    return Promise.all(tasks);
  }

  function enterPortal() {
    setLoginVisible(false);
    showLoginError("");
    loadIssues({ silent: false });
  }

  function showLogin() {
    stopPolling();
    state.token = "";
    state.issues = [];
    state.activeIssue = null;
    state.comments = [];
    state.waitingForReply = false;
    els.tokenInput.value = "";
    els.repoInput.value = DEFAULT_REPO;
    setChatOpen(false);
    setLoginVisible(true);
    showLoginError("");
  }

  function verifyAndLogin(event) {
    event.preventDefault();
    var repo = parseRepo(els.repoInput.value);
    var token = els.tokenInput.value.trim();
    if (!repo) {
      showLoginError("Укажите репозиторий в формате owner/repo.");
      return;
    }
    if (!token) {
      showLoginError("Введите токен доступа GitHub.");
      return;
    }
    els.loginBtn.disabled = true;
    els.loginBtn.textContent = "Проверка…";
    showLoginError("");

    fetch(API_ROOT + "/repos/" + repo, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2022-11-28"
      },
      cache: "no-store"
    })
      .then(function (res) {
        if (!res.ok) {
          throw { status: res.status };
        }
        return res.json();
      })
      .then(function () {
        state.token = token;
        state.repo = repo;
        saveSession(token, repo);
        els.tokenInput.value = "";
        enterPortal();
      })
      .catch(function (err) {
        var status = err && err.status;
        showLoginError(
          status
            ? githubErrorMessage(status)
            : "Не удалось связаться с GitHub. Проверьте интернет-соединение."
        );
      })
      .then(function () {
        els.loginBtn.disabled = false;
        els.loginBtn.textContent = "Войти";
      });
  }

  function confirmLogout() {
    els.confirmModal.hidden = false;
    els.confirmOk.focus();
  }

  function hideConfirm() {
    els.confirmModal.hidden = true;
  }

  function logout() {
    hideConfirm();
    clearSession();
    applyTheme(systemTheme(), false);
    showLogin();
  }

  function restoreSession() {
    var token = "";
    var repo = DEFAULT_REPO;
    try {
      token = localStorage.getItem(STORAGE_TOKEN) || "";
      repo = localStorage.getItem(STORAGE_REPO) || DEFAULT_REPO;
    } catch (err) {
      token = "";
    }
    if (!token) {
      showLogin();
      return;
    }
    state.token = token;
    state.repo = parseRepo(repo) || DEFAULT_REPO;
    enterPortal();
  }

  function bindEvents() {
    els.loginForm.addEventListener("submit", verifyAndLogin);
    els.themeBtn.addEventListener("click", toggleTheme);
    els.themeBtnChat.addEventListener("click", toggleTheme);
    els.refreshBtn.addEventListener("click", refreshAll);
    els.refreshBtnChat.addEventListener("click", refreshAll);
    els.logoutBtn.addEventListener("click", confirmLogout);
    els.confirmCancel.addEventListener("click", hideConfirm);
    els.confirmOk.addEventListener("click", logout);
    els.confirmModal.addEventListener("click", function (event) {
      if (event.target && event.target.hasAttribute("data-close-modal")) {
        hideConfirm();
      }
    });
    els.searchInput.addEventListener("input", function () {
      state.filter = els.searchInput.value;
      renderChatList();
    });
    els.backBtn.addEventListener("click", closeChat);
    els.composer.addEventListener("submit", sendMessage);
    els.composerInput.addEventListener("input", autoGrow);
    els.composerInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        els.composer.requestSubmit();
      }
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        if (state.activeIssue) {
          loadComments({ silent: true, useEtag: true });
          startPolling();
        }
      } else {
        stopPolling();
      }
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !els.confirmModal.hidden) {
        hideConfirm();
      }
    });
    try {
      window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
        var stored = null;
        try {
          stored = localStorage.getItem(STORAGE_THEME);
        } catch (err) {
          stored = null;
        }
        if (stored !== "light" && stored !== "dark") {
          applyTheme(systemTheme(), false);
        }
      });
    } catch (err) {
      /* ignore older browsers */
    }
  }

  function initIcons() {
    els.refreshBtn.innerHTML = ICONS.refresh;
    els.refreshBtnChat.innerHTML = ICONS.refresh;
    els.backBtn.innerHTML = ICONS.back;
    els.sendBtn.innerHTML = ICONS.send;
    els.logoutBtn.innerHTML = ICONS.logout;
  }

  function init() {
    cacheEls();
    initIcons();
    applyTheme(readStoredTheme());
    bindEvents();
    autoGrow();
    restoreSession();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
