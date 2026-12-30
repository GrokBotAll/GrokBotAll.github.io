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
  var masterGain = null;
  var activeNodes = [];
  var melodyTimer = null;
  var melodyPlaying = false;
  var introPlayed = false;
  var audioUnlocked = false;
  var busy = false;
  var game = null;
  var pollTimer = null;
  var els = {};

  var NOTE = {
    G4: 392.0,
    A4: 440.0,
    B4: 493.88,
    C5: 523.25,
    D5: 587.33,
    E5: 659.25,
    F5: 698.46
  };

  var MELODY = [
    ["G4", 1],
    ["C5", 0.5], ["C5", 0.5], ["D5", 1], ["C5", 1], ["B4", 1],
    ["A4", 1], ["A4", 1], ["A4", 1],
    ["D5", 1], ["D5", 0.5], ["E5", 0.5], ["D5", 1], ["C5", 1],
    ["B4", 1], ["G4", 1], ["G4", 1],
    ["E5", 1], ["E5", 0.5], ["F5", 0.5], ["E5", 1], ["D5", 1],
    ["C5", 1], ["A4", 1], ["G4", 1],
    ["A4", 1], ["D5", 1], ["B4", 1],
    ["C5", 2]
  ];
  var BEAT = 0.29;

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
    if (!on) {
      stopAllSound();
      if (masterGain) {
        masterGain.gain.value = 0;
      }
    } else if (audioUnlocked) {
      unlockAudio();
      if (masterGain) {
        masterGain.gain.value = 1;
      }
    }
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
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 1;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    audioUnlocked = true;
    return audioCtx;
  }

  function trackNode(node) {
    activeNodes.push(node);
    return node;
  }

  function stopAllSound() {
    window.clearTimeout(melodyTimer);
    melodyTimer = null;
    melodyPlaying = false;
    activeNodes.forEach(function (node) {
      try {
        node.stop();
      } catch (err) {}
      try {
        node.disconnect();
      } catch (err) {}
    });
    activeNodes = [];
  }

  function playBell(ctx, dest, freq, start, duration, volume) {
    var partials = [
      { ratio: 1, gain: 1 },
      { ratio: 2.01, gain: 0.28 },
      { ratio: 3.02, gain: 0.08 }
    ];
    partials.forEach(function (partial) {
      var osc = trackNode(ctx.createOscillator());
      var gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * partial.ratio, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * partial.gain), start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    });
  }

  function scheduleMelody(ctx, dest, startAt) {
    var time = startAt;
    MELODY.forEach(function (item) {
      var duration = item[1] * BEAT;
      playBell(ctx, dest, NOTE[item[0]], time, Math.max(0.42, duration * 0.92), 0.045);
      time += duration;
    });
    return time - startAt;
  }

  function playMelody() {
    if (!soundEnabled() || melodyPlaying || document.visibilityState !== "visible") {
      return;
    }
    var ctx = unlockAudio();
    if (!ctx || !masterGain) {
      return;
    }
    melodyPlaying = true;
    var length = scheduleMelody(ctx, masterGain, ctx.currentTime + 0.02);
    window.clearTimeout(melodyTimer);
    melodyTimer = window.setTimeout(function () {
      melodyPlaying = false;
    }, Math.ceil(length * 1000) + 80);
  }

  function onFirstGesture() {
    unlockAudio();
    if (!introPlayed && soundEnabled()) {
      introPlayed = true;
      playMelody();
    }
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
    ornamentPair(box).forEach(function (kind, index) {
      body.appendChild(makeOrnament(kind, index));
    });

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
    lid.appendChild(makeTwigs());
    lid.appendChild(makeSnow("lid-snow"));

    var openSnow = makeSnow("open-snow");

    var tag = document.createElement("span");
    tag.className = "tag";
    var chip = document.createElement("span");
    chip.className = "tag-open";
    chip.textContent = "Открыть";
    tag.appendChild(chip);

    button.appendChild(shadow);
    button.appendChild(body);
    button.appendChild(lid);
    button.appendChild(openSnow);
    button.appendChild(tag);
    return button;
  }

  function ornamentPair(box) {
    var tone = TONES[(box - 1) % TONES.length];
    var pairs = {
      red: ["bauble-blue", "star-silver"],
      blue: ["bauble-red", "bell-red"],
      green: ["bauble-red", "star-blue"],
      gold: ["bauble-red", "bauble-blue"],
      violet: ["bauble-gold", "bell-red"],
      teal: ["bauble-red", "star-gold"],
      rose: ["bauble-blue", "cone"],
      navy: ["bauble-gold", "bell-red"],
      amber: ["bauble-blue", "star-silver"],
      pine: ["bauble-red", "bell-gold"]
    };
    return pairs[tone] || ["bauble-red", "star-silver"];
  }

  function svgEl(markup, viewBox) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = markup;
    return svg;
  }

  function makeSnow(className) {
    var wrap = document.createElement("span");
    wrap.className = className;
    wrap.setAttribute("aria-hidden", "true");
    wrap.appendChild(svgEl(
      '<ellipse cx="60" cy="30" rx="52" ry="5" fill="#9eb6d4" opacity="0.45"/>' +
      '<path d="M6 16c4-10 14-14 24-10 6-8 18-9 26-3 8-7 20-6 27 1 8-4 18-1 22 7 3 6 1 12-4 15-3 6-8 4-12 8-6-3-10 2-16-1-6 4-12-1-18 2-7-4-12 1-18-2-6 3-12-2-16 1-6-4-12-6-15-12z" fill="#fff" stroke="#c5d7ea" stroke-width="1.4"/>' +
      '<path d="M10 18c8-6 16-5 22-1 8-6 18-5 24 0 7-5 16-4 22 1 6-3 14-2 18 3" fill="none" stroke="#f4f8fc" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M28 28c0 5 1 8 0 11M52 27c1 6 0 9 1 12M78 28c0 5 1 8 0 11M98 26c1 5 0 8 1 10" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>' +
      '<circle cx="28" cy="40" r="2.1" fill="#fff"/><circle cx="53" cy="40" r="2.3" fill="#f7fbff"/><circle cx="78" cy="40" r="2" fill="#fff"/>',
      "0 0 120 44"
    ));
    return wrap;
  }

  function makeTwigs() {
    var wrap = document.createElement("span");
    wrap.className = "fir-twigs";
    wrap.setAttribute("aria-hidden", "true");
    wrap.appendChild(svgEl(
      '<path d="M8 22c8-2 14-8 18-16" stroke="#2f6b45" stroke-width="1.6" fill="none"/>' +
      '<path d="M14 16l-5-1M16 13l4-3M19 10l-4-2M22 8l3-3" stroke="#3f8a5b" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M52 22c-8-2-14-8-18-16" stroke="#2f6b45" stroke-width="1.6" fill="none"/>' +
      '<path d="M46 16l5-1M44 13l-4-3M41 10l4-2M38 8l-3-3" stroke="#3f8a5b" stroke-width="1.5" stroke-linecap="round"/>',
      "0 0 60 26"
    ));
    return wrap;
  }

  function makeOrnament(kind, index) {
    var wrap = document.createElement("span");
    wrap.className = "ornament " + (index ? "ornament-b" : "ornament-a");
    wrap.setAttribute("aria-hidden", "true");
    var fills = {
      "bauble-blue": "#2f6fce",
      "bauble-red": "#d7263d",
      "bauble-gold": "#e0b03a",
      "star-silver": "#e8eef6",
      "star-blue": "#3d7ee0",
      "star-gold": "#f0c65a",
      "bell-red": "#d7263d",
      "bell-gold": "#e0b03a",
      cone: "#8d5a32"
    };
    var fill = fills[kind] || "#d7263d";
    var body = "";
    if (kind.indexOf("star") === 0) {
      body = '<path d="M16 16.5 18.2 22h5.6l-4.5 3.3 1.7 5.4L16 27.6l-5 3.1 1.7-5.4L8.2 22h5.6z" fill="' + fill + '" stroke="#fff" stroke-opacity=".35"/>';
    } else if (kind.indexOf("bell") === 0) {
      body = '<path d="M10 24c0-5 2.4-8.5 6-8.5s6 3.5 6 8.5v2H10z" fill="' + fill + '"/><rect x="9" y="25.5" width="14" height="2.2" rx="1" fill="#8d6840"/><circle cx="16" cy="30" r="1.5" fill="#5c4030"/>';
    } else if (kind === "cone") {
      body = '<path d="M16 15c3.4 2.4 4.8 6.6 3.6 10.6-.8 2.4-2.2 4-3.6 4.6-1.4-.6-2.8-2.2-3.6-4.6-1.2-4 0.2-8.2 3.6-10.6z" fill="#8d5a32"/><path d="M13 20h6M12.6 23.2h6.8M13.4 26.2h5.2" stroke="#6d4324" stroke-width="1"/>';
    } else {
      body = '<circle cx="16" cy="23" r="8.2" fill="' + fill + '"/><path d="M11.5 19.5c1.8-2 5.4-2.2 7.4-.4" stroke="#fff" stroke-opacity=".55" stroke-width="1.6" fill="none"/>';
    }
    wrap.appendChild(svgEl(
      '<path d="M16 1.5v6" stroke="#f4efe4" stroke-width="1.2"/>' +
      '<circle cx="16" cy="8.2" r="2.1" fill="none" stroke="#f0c65a" stroke-width="1.3"/>' +
      '<rect x="13.2" y="10.2" width="5.6" height="3.2" rx="1" fill="#d9c27a"/>' +
      body,
      "0 0 32 36"
    ));
    return wrap;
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
        playMelody();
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
    document.addEventListener("pointerdown", onFirstGesture, { once: true });
    document.addEventListener("keydown", onFirstGesture, { once: true });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        requestState().catch(function () {});
      } else {
        stopAllSound();
        if (audioCtx && audioCtx.state === "running") {
          audioCtx.suspend();
        }
      }
    });
  }

  init();
})();
