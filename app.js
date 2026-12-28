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
  var REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

  var ICONS = {
    themeDark:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 14.3A8.5 8.5 0 0 1 9.7 3 7 7 0 1 0 21 14.3z"/></svg>',
    themeLight:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5a1 1 0 0 1 1 1V7a1 1 0 1 1-2 0V5.5a1 1 0 0 1 1-1zm0 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm7.5-4.5a1 1 0 0 1-1 1H17a1 1 0 1 1 0-2h1.5a1 1 0 0 1 1 1zM12 17a1 1 0 0 1 1 1v1.5a1 1 0 1 1-2 0V18a1 1 0 0 1 1-1zM6 12a1 1 0 0 1-1 1H3.5a1 1 0 1 1 0-2H5a1 1 0 0 1 1 1zm11.07-5.66a1 1 0 0 1 0 1.41l-1.06 1.06a1 1 0 1 1-1.41-1.41l1.06-1.06a1 1 0 0 1 1.41 0zM8.4 15.6a1 1 0 0 1 0 1.41L7.34 18.07a1 1 0 1 1-1.41-1.41L7 15.6a1 1 0 0 1 1.4 0zm8.67 1.06a1 1 0 0 1-1.41 0L14.6 15.6a1 1 0 1 1 1.41-1.41l1.06 1.06a1 1 0 0 1 0 1.41zM8.4 8.4A1 1 0 0 1 7 8.4L5.93 7.34A1 1 0 0 1 7.34 5.93L8.4 7a1 1 0 0 1 0 1.4z"/></svg>',
    refresh:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.65 6.35A8 8 0 1 0 19.73 14h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>',
    back:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>',
    send:
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 20.6 21 12 3.4 3.4 3 10.2 15 12 3 13.8z"/></svg>'
  };

  var AVATAR_COLORS = [
    "#e17076",
    "#faa774",
    "#a695e7",
    "#7bc862",
    "#6ec9cb",
    "#65aadd",
    "#ee7aae",
    "#e5ca77"
  ];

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

  function avatarColor(name) {
    return AVATAR_COLORS[hashString(name) % AVATAR_COLORS.length];
  }

  function avatarLetter(name) {
    var trimmed = String(name || "").trim();
    return trimmed ? trimmed.charAt(0).toUpperCase() : "?";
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
      meta.setAttribute("content", next === "light" ? "#ffffff" : "#0e1621");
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

  function readStoredTheme() {
    try {
      return localStorage.getItem(STORAGE_THEME) || "dark";
    } catch (err) {
      return "dark";
    }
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

  function paintAvatar(node, name) {
    node.textContent = avatarLetter(name);
    node.style.background = avatarColor(name);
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
      paintAvatar(avatar, issue.title);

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

      if (parsed.incoming) {
        var sender = document.createElement("div");
        sender.className = "msg-sender";
        sender.textContent = parsed.name;
        row.appendChild(sender);
      }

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
      row.appendChild(bubble);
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
    paintAvatar(els.chatAvatar, issue.title);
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
    applyTheme("dark", false);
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
  }

  function initIcons() {
    els.refreshBtn.innerHTML = ICONS.refresh;
    els.refreshBtnChat.innerHTML = ICONS.refresh;
    els.backBtn.innerHTML = ICONS.back;
    els.sendBtn.innerHTML = ICONS.send;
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
