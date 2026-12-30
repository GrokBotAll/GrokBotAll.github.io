(function () {
  "use strict";

  var TOKEN_KEY = "podarki.token.v1";
  var SOUND_KEY = "podarki.sound.v1";
  var POLL_MS = 3000;
  var FALLBACK_DELETE = "15 января 2027";
  var TONES = ["red", "blue", "green", "gold", "violet", "teal", "rose", "navy", "amber", "pine"];
  var MONTHS = [
    "января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря"
  ];

  var audioCtx = null;
  var busy = false;
  var game = null;
  var pollTimer = null;
  var els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function apiBase() {
    var config = window.PODARKI_CONFIG || {};
    return String(config.API_BASE || "").replace(/\/$/, "");
  }

  function reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function deviceToken() {
    var token = "";
    try {
      token = localStorage.getItem(TOKEN_KEY) || "";
    } catch (err) {}
    if (!token) {
      token = crypto.randomUUID();
      try {
        localStorage.setItem(TOKEN_KEY, token);
      } catch (err) {}
    }
    return token;
  }

  function soundEnabled() {
    try {
      return localStorage.getItem(SOUND_KEY) !== "0";
    } catch (err) {
      return true;
    }
  }

  function setSound(on) {
    try {
      localStorage.setItem(SOUND_KEY, on ? "1" : "0");
    } catch (err) {}
    syncSoundButton();
  }

  function syncSoundButton() {
    var on = soundEnabled();
    els.soundToggle.textContent = on ? "Звук" : "Без звука";
    els.soundToggle.setAttribute("aria-pressed", on ? "true" : "false");
    els.soundToggle.setAttribute("aria-label", on ? "Выключить звук" : "Включить звук");
  }

  function unlockAudio() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      return null;
    }
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function playOpenSound() {
    if (!soundEnabled()) {
      return;
    }
    var ctx = unlockAudio();
    if (!ctx) {
      return;
    }
    var now = ctx.currentTime;
    [659.25, 830.61, 987.77].forEach(function (freq, index) {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      var start = now + index * 0.08;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.05, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.32);
    });
  }

  function setStatus(text) {
    if (!text) {
      els.status.hidden = true;
      els.status.textContent = "";
      return;
    }
    els.status.hidden = false;
    els.status.textContent = text;
  }

  function moscowDateLabel(iso) {
    if (!iso) {
      return FALLBACK_DELETE;
    }
    var date = new Date(iso);
    if (isNaN(date.getTime())) {
      return FALLBACK_DELETE;
    }
    var parts = new Intl.DateTimeFormat("ru-RU", {
      timeZone: "Europe/Moscow",
      day: "numeric",
      month: "numeric",
      year: "numeric"
    }).formatToParts(date);
    var day = "";
    var month = "";
    var year = "";
    parts.forEach(function (part) {
      if (part.type === "day") day = part.value;
      if (part.type === "month") month = part.value;
      if (part.type === "year") year = part.value;
    });
    var monthName = MONTHS[Number(month) - 1];
    if (!day || !monthName || !year) {
      return FALLBACK_DELETE;
    }
    return day + " " + monthName + " " + year;
  }

  function privacyText(state) {
    return "Можно ввести имя или ник. Его и выпавший номер увидят другие участники игры. Данные хранятся на зарубежном сервисе и будут удалены " +
      moscowDateLabel(state && state.deleteAt) +
      ". Если хочешь, чтобы я удалил их раньше, просто напиши мне";
  }

  function playersOf(state) {
    return state && Array.isArray(state.players) ? state.players : [];
  }

  function claimedCount(state) {
    return playersOf(state).filter(function (player) {
      return player && player.n != null && player.box != null;
    }).length;
  }

  function playerOnBox(state, box) {
    var found = null;
    playersOf(state).forEach(function (player) {
      if (player && Number(player.box) === box && player.n != null) {
        found = player;
      }
    });
    return found;
  }

  function boxCount(state) {
    if (!state) {
      return 0;
    }
    if (state.phase === "play") {
      var count = Number(state.count);
      return count > 0 ? count : 0;
    }
    var max = Number(state.max);
    return max > 0 ? max : 10;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function fillNames(list, names) {
    clearNode(list);
    names.forEach(function (name) {
      var item = document.createElement("li");
      item.textContent = name;
      list.appendChild(item);
    });
  }

  function fillResults(list, state) {
    clearNode(list);
    playersOf(state)
      .filter(function (player) {
        return player && player.n != null;
      })
      .sort(function (a, b) {
        return Number(a.n) - Number(b.n);
      })
      .forEach(function (player) {
        var item = document.createElement("li");
        item.textContent = String(player.n) + " — " + String(player.name || "");
        list.appendChild(item);
      });
  }

  function makeGift(box) {
    var button = document.createElement("button");
    button.className = "gift tone-" + TONES[(box - 1) % TONES.length];
    button.type = "button";
    button.setAttribute("data-box", String(box));

    var shadow = document.createElement("span");
    shadow.className = "gift-shadow";
    shadow.setAttribute("aria-hidden", "true");

    var body = document.createElement("span");
    body.className = "gift-body";
    body.setAttribute("aria-hidden", "true");
    var ribV = document.createElement("span");
    ribV.className = "ribbon-v";
    var ribH = document.createElement("span");
    ribH.className = "ribbon-h";
    var number = document.createElement("span");
    number.className = "gift-number";
    number.hidden = true;
    var owner = document.createElement("span");
    owner.className = "gift-owner";
    owner.hidden = true;
    body.appendChild(ribV);
    body.appendChild(ribH);
    body.appendChild(number);
    body.appendChild(owner);

    var lid = document.createElement("span");
    lid.className = "gift-lid";
    lid.setAttribute("aria-hidden", "true");
    var lidRib = document.createElement("span");
    lidRib.className = "ribbon-v";
    var bow = document.createElement("span");
    bow.className = "bow";
    ["loop loop-l", "loop loop-r"].forEach(function (cls) {
      var loop = document.createElement("i");
      loop.className = cls;
      bow.appendChild(loop);
    });
    ["tail tail-l", "tail tail-r", "knot"].forEach(function (cls) {
      var bit = document.createElement("b");
      bit.className = cls;
      bow.appendChild(bit);
    });
    lid.appendChild(lidRib);
    lid.appendChild(bow);

    var tag = document.createElement("span");
    tag.className = "tag";
    var chip = document.createElement("span");
    chip.className = "tag-open";
    chip.textContent = "Открыть";
    tag.appendChild(chip);

    button.appendChild(shadow);
    button.appendChild(body);
    button.appendChild(lid);
    button.appendChild(tag);
    return button;
  }

  function renderGrid(count) {
    var current = els.grid.querySelectorAll(".gift").length;
    if (current === count && !els.grid.hidden) {
      return;
    }
    clearNode(els.grid);
    for (var box = 1; box <= count; box += 1) {
      els.grid.appendChild(makeGift(box));
    }
  }

  function paintBoxes(state) {
    var me = state && state.me;
    var play = state && state.phase === "play";
    Array.prototype.forEach.call(els.grid.querySelectorAll(".gift"), function (button) {
      var box = Number(button.getAttribute("data-box"));
      var owner = playerOnBox(state, box);
      var numberEl = button.querySelector(".gift-number");
      var ownerEl = button.querySelector(".gift-owner");
      var tag = button.querySelector(".tag");
      var open = !!(play && owner);
      button.classList.toggle("is-open", open);
      button.classList.toggle("is-locked", !play);
      button.disabled = busy || !play;
      if (open) {
        numberEl.hidden = false;
        numberEl.textContent = String(owner.n);
        ownerEl.hidden = false;
        ownerEl.textContent = String(owner.name || "");
        tag.hidden = true;
        button.setAttribute("aria-label", "Коробка открыта, номер " + owner.n);
      } else {
        numberEl.hidden = true;
        numberEl.textContent = "";
        ownerEl.hidden = true;
        ownerEl.textContent = "";
        tag.hidden = false;
        button.setAttribute("aria-label", play ? "Открыть коробку" : "Коробка закрыта");
      }
      if (me && me.box != null && Number(me.box) === box) {
        button.classList.add("is-mine");
      } else {
        button.classList.remove("is-mine");
      }
    });
  }

  function showModal(n) {
    els.modalBig.textContent = String(n);
    els.modal.hidden = false;
    els.modalClose.focus();
  }

  function hideModal() {
    els.modal.hidden = true;
  }

  function burstConfetti(button) {
    if (reducedMotion() || !button) {
      return;
    }
    var rect = button.getBoundingClientRect();
    var colors = ["#d7263d", "#f0c65a", "#2f9e6b", "#3d7ee0", "#ffffff"];
    for (var i = 0; i < 18; i += 1) {
      var bit = document.createElement("span");
      bit.className = "confetti";
      bit.style.left = rect.left + rect.width / 2 + "px";
      bit.style.top = rect.top + rect.height / 3 + "px";
      bit.style.background = colors[i % colors.length];
      bit.style.setProperty("--dx", Math.round((Math.random() - 0.5) * 180) + "px");
      bit.style.setProperty("--dy", Math.round(-40 - Math.random() * 120) + "px");
      document.body.appendChild(bit);
      window.setTimeout(function (node) {
        if (node.parentNode) {
          node.parentNode.removeChild(node);
        }
      }, 950, bit);
    }
  }

  function showScreen(state) {
    var phase = state && state.phase;
    var me = state && state.me;
    var registered = !!(me && me.name);
    els.privacyNote.textContent = privacyText(state);

    els.registerPanel.hidden = true;
    els.waitPanel.hidden = true;
    els.latePanel.hidden = true;
    els.playPanel.hidden = true;
    els.resultsPanel.hidden = true;
    els.grid.hidden = true;

    if (phase === "play" && !registered) {
      els.lead.textContent = "Игра уже началась";
      els.latePanel.hidden = false;
      els.resultsPanel.hidden = false;
      fillResults(els.resultsList, state);
      return;
    }

    if (phase === "play" && registered) {
      els.lead.textContent = "Выбери любую свободную коробку и узнай свой номер.";
      els.playPanel.hidden = false;
      els.playCount.textContent = "Разобрано " + claimedCount(state) + " из " + boxCount(state);
      els.grid.hidden = false;
      renderGrid(boxCount(state));
      paintBoxes(state);
      els.resultsPanel.hidden = false;
      fillResults(els.resultsList, state);
      return;
    }

    els.grid.hidden = false;
    renderGrid(boxCount(state) || 10);
    paintBoxes(state || { phase: "lobby", players: [] });

    if (registered) {
      els.lead.textContent = "Ждём, пока все запишутся.";
      els.waitPanel.hidden = false;
      els.waitTitle.textContent = "Ты в игре, " + me.name + "! Ждём, пока все запишутся";
      els.waitCount.textContent = "Записалось " + playersOf(state).length + " из " + (Number(state.max) || 10);
      fillNames(els.waitList, playersOf(state).map(function (player) {
        return String(player.name || "");
      }));
      return;
    }

    els.lead.textContent = "Запишись, дождись начала и выбери коробку.";
    els.registerPanel.hidden = false;
  }

  function applyState(state) {
    game = state;
    showScreen(state);
  }

  function readError(data) {
    return data && data.error ? String(data.error) : "";
  }

  function requestState() {
    var token = deviceToken();
    return fetch(apiBase() + "/state?token=" + encodeURIComponent(token), { method: "GET" })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("state");
        }
        return response.json();
      })
      .then(function (state) {
        applyState(state);
        return state;
      });
  }

  function registerName() {
    if (busy) {
      return;
    }
    var name = String(els.nameInput.value || "").trim();
    if (name.length < 1 || name.length > 20) {
      setStatus("Имя должно быть от 1 до 20 символов");
      return;
    }
    busy = true;
    els.registerButton.disabled = true;
    setStatus("");
    var token = deviceToken();
    fetch(apiBase() + "/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token, name: name })
    }).then(function (response) {
      return response.json().then(function (data) {
        return { ok: response.ok, data: data };
      });
    }).then(function (result) {
      busy = false;
      els.registerButton.disabled = false;
      if (result.ok && result.data && result.data.phase) {
        setStatus("");
        applyState(result.data);
        return;
      }
      var code = readError(result.data);
      if (code === "name_taken") {
        setStatus("Это имя уже занято");
      } else if (code === "full") {
        setStatus("Все места уже заняты");
      } else if (code === "started") {
        setStatus("Игра уже началась");
        requestState().catch(function () {});
      } else if (code === "bad_name") {
        setStatus("Имя должно быть от 1 до 20 символов");
      } else {
        setStatus("Не получилось, нажми ещё раз");
      }
    }).catch(function () {
      busy = false;
      els.registerButton.disabled = false;
      setStatus("Не получилось, нажми ещё раз");
    });
  }

  function claimBox(box) {
    if (busy || !game || game.phase !== "play") {
      return;
    }
    busy = true;
    setStatus("");
    paintBoxes(game);
    var token = deviceToken();
    fetch(apiBase() + "/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: token, box: box })
    }).then(function (response) {
      return response.json().then(function (data) {
        return { ok: response.ok, status: response.status, data: data };
      });
    }).then(function (result) {
      busy = false;
      var data = result.data || {};
      if (result.ok && data.state) {
        applyState(data.state);
        var button = els.grid.querySelector('[data-box="' + data.box + '"]');
        burstConfetti(button);
        playOpenSound();
        if (data.n != null) {
          showModal(data.n);
        }
        return;
      }
      var code = readError(data);
      if (code === "already_claimed") {
        setStatus("Твой номер уже " + data.n);
        requestState().catch(function () {});
      } else if (code === "box_taken") {
        setStatus("Эту коробку уже забрал(а) " + String(data.name || "") + ", номер " + data.n);
        requestState().catch(function () {});
      } else if (code === "not_started") {
        setStatus("Игра ещё не началась");
        requestState().catch(function () {});
      } else if (code === "not_registered") {
        setStatus("Сначала запишись");
        requestState().catch(function () {});
      } else {
        paintBoxes(game);
        setStatus("Не получилось, нажми ещё раз");
      }
    }).catch(function () {
      busy = false;
      if (game) {
        paintBoxes(game);
      }
      setStatus("Не получилось, нажми ещё раз");
    });
  }

  function onGridClick(event) {
    var button = event.target.closest(".gift");
    if (!button || busy || !game) {
      return;
    }
    var box = Number(button.getAttribute("data-box"));
    if (game.phase !== "play") {
      return;
    }
    var owner = playerOnBox(game, box);
    var me = game.me;
    if (owner) {
      if (me && Number(me.box) === box) {
        showModal(me.n);
      } else {
        setStatus("Эту коробку уже забрал(а) " + String(owner.name || "") + ", номер " + owner.n);
      }
      return;
    }
    if (me && me.n != null) {
      setStatus("Твой номер уже " + me.n);
      return;
    }
    claimBox(box);
  }

  function startSnow() {
    if (!els.snow || reducedMotion()) {
      return;
    }
    var html = "";
    for (var i = 0; i < 28; i += 1) {
      var left = Math.round(Math.random() * 100);
      var delay = (Math.random() * 8).toFixed(2);
      var duration = (7 + Math.random() * 8).toFixed(2);
      var size = (4 + Math.random() * 5).toFixed(1);
      html += '<span class="flake" style="left:' + left + "%;width:" + size + "px;height:" + size +
        "px;animation-delay:-" + delay + "s;animation-duration:" + duration + 's"></span>';
    }
    els.snow.innerHTML = html;
  }

  function startGarland() {
    var bulbs = document.querySelector(".bulbs");
    clearNode(bulbs);
    for (var i = 0; i < 18; i += 1) {
      bulbs.appendChild(document.createElement("i"));
    }
  }

  function schedulePoll() {
    window.clearTimeout(pollTimer);
    pollTimer = window.setTimeout(function () {
      if (document.visibilityState === "visible" && !busy) {
        requestState().catch(function () {});
      }
      schedulePoll();
    }, POLL_MS);
  }

  function cache() {
    els.lead = $("lead");
    els.status = $("status");
    els.registerPanel = $("register-panel");
    els.nameInput = $("name-input");
    els.registerButton = $("register-button");
    els.privacyNote = $("privacy-note");
    els.waitPanel = $("wait-panel");
    els.waitTitle = $("wait-title");
    els.waitCount = $("wait-count");
    els.waitList = $("wait-list");
    els.latePanel = $("late-panel");
    els.playPanel = $("play-panel");
    els.playCount = $("play-count");
    els.grid = $("grid");
    els.resultsPanel = $("results-panel");
    els.resultsList = $("results-list");
    els.soundToggle = $("sound-toggle");
    els.modal = $("modal");
    els.modalBig = $("modal-big");
    els.modalClose = $("modal-close");
  }

  function init() {
    cache();
    deviceToken();
    els.privacyNote.textContent = privacyText(null);
    syncSoundButton();
    startGarland();
    startSnow();
    requestState().catch(function () {
      setStatus("Не получилось, нажми ещё раз");
    });
    schedulePoll();

    els.registerButton.addEventListener("click", registerName);
    els.nameInput.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        registerName();
      }
    });
    els.grid.addEventListener("click", onGridClick);
    els.soundToggle.addEventListener("click", function () {
      setSound(!soundEnabled());
    });
    els.modalClose.addEventListener("click", hideModal);
    els.modal.addEventListener("click", function (event) {
      if (event.target === els.modal) {
        hideModal();
      }
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        requestState().catch(function () {});
      }
    });
  }

  init();
})();
