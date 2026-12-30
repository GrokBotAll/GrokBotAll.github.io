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
    lid.appendChild(lidRib);
    lid.appendChild(makeSnow("lid-snow"));
    lid.appendChild(makeTwigs());
    var bow = makeBow(box);
    lid.appendChild(bow);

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

  function fitBow(wrap) {
    var svg = wrap && wrap.querySelector("svg");
    if (!svg || !svg.getBBox) {
      return;
    }
    var bb = svg.getBBox();
    if (!bb.width || !bb.height) {
      return;
    }
    var pad = 1.2;
    var vbW = bb.width + pad * 2;
    var vbH = bb.height + pad * 2;
    svg.setAttribute("viewBox", (bb.x - pad) + " " + (bb.y - pad) + " " + vbW + " " + vbH);
    var drawW = 105;
    wrap.style.width = drawW + "px";
    wrap.style.height = Math.round(drawW * vbH / vbW) + "px";
  }

  function ornamentPair(box) {
    var tone = TONES[(box - 1) % TONES.length];
    var pairs = {
      red: ["stocking-green", "bauble-blue"],
      blue: ["bauble-red", "stocking-green"],
      green: ["stocking-red", "star-gold"],
      gold: ["bauble-blue", "stocking-red"],
      violet: ["stocking-green", "star-silver"],
      teal: ["bauble-red", "stocking-red"],
      rose: ["stocking-green", "star-gold"],
      navy: ["bauble-gold", "stocking-red"],
      amber: ["stocking-green", "bauble-blue"],
      pine: ["star-gold", "stocking-red"]
    };
    return pairs[tone] || ["stocking-red", "bauble-blue"];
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
      '<ellipse cx="100" cy="42" rx="98" ry="7" fill="#9eb6d4" opacity="0.45"/>' +
      '<path d="M0 24 C3 12 12 7 24 12 C30 2 46 0 58 10 C66 1 84 0 96 10 C106 1 124 2 134 12 C144 3 160 4 170 14 C180 6 192 10 200 22 L200 30 C194 34 188 31 182 36 C174 42 166 35 156 39 C148 45 138 37 128 41 C118 47 108 39 98 43 C88 48 78 40 68 44 C58 48 48 40 38 43 C28 47 18 40 10 42 C4 40 0 34 0 28 Z" fill="#fff" stroke="#c5d7ea" stroke-width="1.6"/>' +
      '<path d="M8 20 C18 10 30 10 40 16 C50 6 66 6 76 14 C86 6 102 6 112 14 C122 7 138 8 148 16 C158 10 172 12 184 18" fill="none" stroke="#f7fbff" stroke-width="3.6" stroke-linecap="round"/>' +
      '<path d="M18 38 C18 44 17 48 18 52 M42 40 C43 46 42 50 43 54 M70 39 C70 45 71 49 70 53 M100 41 C101 47 100 51 101 54 M130 39 C130 45 129 49 130 52 M158 38 C159 44 158 48 159 51 M182 34 C182 39 183 43 182 46" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>' +
      '<circle cx="18" cy="53" r="2.4" fill="#fff"/><circle cx="43" cy="55" r="2.6" fill="#f7fbff"/><circle cx="70" cy="54" r="2.3" fill="#fff"/><circle cx="101" cy="55" r="2.5" fill="#f7fbff"/><circle cx="130" cy="53" r="2.3" fill="#fff"/><circle cx="159" cy="52" r="2.2" fill="#fff"/><circle cx="182" cy="47" r="2.1" fill="#f7fbff"/>',
      "0 0 200 58"
    ));
    return wrap;
  }

  function makeBow(box) {
    var wrap = document.createElement("span");
    wrap.className = "bow";
    wrap.setAttribute("aria-hidden", "true");
    var tone = TONES[(box - 1) % TONES.length];
    var rim = (tone === "red" || tone === "rose") ? "#f3d27a" : "none";
    var stroke = rim === "none" ? "none" : rim;
    var sw = rim === "none" ? "0" : "2.4";
    var id = "bow" + box;
    wrap.appendChild(svgEl(
      "<defs>" +
        '<linearGradient id="' + id + 'L" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0" stop-color="#ff7a88"/>' +
          '<stop offset="0.42" stop-color="#e1263c"/>' +
          '<stop offset="1" stop-color="#9d1428"/>' +
        "</linearGradient>" +
        '<linearGradient id="' + id + 'R" x1="1" y1="0" x2="0" y2="1">' +
          '<stop offset="0" stop-color="#ff6d7c"/>' +
          '<stop offset="0.4" stop-color="#d61f36"/>' +
          '<stop offset="1" stop-color="#8f1224"/>' +
        "</linearGradient>" +
        '<linearGradient id="' + id + 'T" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0" stop-color="#e1263c"/>' +
          '<stop offset="1" stop-color="#8e1224"/>' +
        "</linearGradient>" +
        '<radialGradient id="' + id + 'K" cx="38%" cy="32%" r="70%">' +
          '<stop offset="0" stop-color="#ff8b96"/>' +
          '<stop offset="0.55" stop-color="#d61f36"/>' +
          '<stop offset="1" stop-color="#8a1022"/>' +
        "</radialGradient>" +
      "</defs>" +
      '<path d="M78 58 C42 18 8 28 16 58 C8 90 50 98 82 68 Z" fill="url(#' + id + 'L)" stroke="' + stroke + '" stroke-width="' + sw + '" stroke-linejoin="round"/>' +
      '<path d="M102 58 C138 18 172 28 164 58 C172 90 130 98 98 68 Z" fill="url(#' + id + 'R)" stroke="' + stroke + '" stroke-width="' + sw + '" stroke-linejoin="round"/>' +
      '<path d="M34 52 C48 40 64 42 74 54 C62 50 48 52 38 62 Z" fill="#fff" opacity="0.28"/>' +
      '<path d="M146 52 C132 40 116 42 106 54 C118 50 132 52 142 62 Z" fill="#fff" opacity="0.22"/>' +
      '<path d="M28 64 C40 78 58 82 74 70 C60 78 42 76 30 66 Z" fill="#7a1020" opacity="0.22"/>' +
      '<path d="M152 64 C140 78 122 82 106 70 C120 78 138 76 150 66 Z" fill="#7a1020" opacity="0.22"/>' +
      '<path d="M78 70 L58 122 L74 112 L80 128 L90 74 Z" fill="url(#' + id + 'T)" stroke="' + stroke + '" stroke-width="' + sw + '" stroke-linejoin="round"/>' +
      '<path d="M102 70 L122 122 L106 112 L100 128 L90 74 Z" fill="url(#' + id + 'T)" stroke="' + stroke + '" stroke-width="' + sw + '" stroke-linejoin="round"/>' +
      '<path d="M70 86 L64 112" stroke="#fff" stroke-opacity="0.28" stroke-width="2.2" stroke-linecap="round"/>' +
      '<path d="M110 86 L116 112" stroke="#7a1020" stroke-opacity="0.28" stroke-width="2.2" stroke-linecap="round"/>' +
      '<ellipse cx="90" cy="66" rx="16" ry="13" fill="url(#' + id + 'K)" stroke="' + stroke + '" stroke-width="' + sw + '"/>' +
      '<ellipse cx="85" cy="61" rx="6" ry="3.4" fill="#fff" opacity="0.38"/>',
      "0 0 180 132"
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
      "stocking-red": "#d7263d",
      "stocking-green": "#1f8a58"
    };
    var fill = fills[kind] || "#d7263d";
    var body = "";
    if (kind.indexOf("stocking") === 0) {
      wrap.className += " ornament-stocking";
      var heel = kind === "stocking-red" ? "#f7f1e4" : "#d7263d";
      var mark = kind === "stocking-red"
        ? '<path d="M12.4 22.4 H23.6 M12.4 26 H23.6" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>'
        : '<path d="M18.1 22.6 L19 24.6 L21.2 24.8 L19.6 26.3 L20.1 28.5 L18.1 27.4 L16.1 28.5 L16.6 26.3 L15 24.8 L17.2 24.6 Z" fill="#f7f1e4"/>';
      wrap.appendChild(svgEl(
        '<path d="M18.2 1.2 V5.6" stroke="#f4efe4" stroke-width="1.25" stroke-linecap="round"/>' +
        '<circle cx="18.2" cy="7.5" r="2.05" fill="none" stroke="#f0c65a" stroke-width="1.3"/>' +
        '<path d="M10.4 18.6 H25.8 V30.2 C28.6 29.2 32.2 28.6 35.4 29.6 C39.2 30.8 40.2 34.4 37.8 37.2 C35.4 40 30.6 40.6 27.2 38.8 C24.6 37.4 23.2 35.2 22.6 32.8 C20.6 37.2 16.8 39.8 12.8 39.4 C9.4 39 8.2 35.8 8.4 32.2 V18.6 Z" fill="' + fill + '"/>' +
        '<path d="M8.4 31.4 C8.2 35.6 9.6 38.6 13.2 39.2 C11.2 37.2 10.4 34.6 10.6 31.6 Z" fill="' + heel + '"/>' +
        '<path d="M33.6 31.2 C37.2 30.8 39.6 33.2 38.8 36.2 C38.2 38.6 35.4 39.6 33.2 38.4 C34.8 36.6 35 33.6 33.6 31.2 Z" fill="' + heel + '"/>' +
        mark +
        '<path d="M6.6 14.8 C7.8 10.6 12.2 8.8 18.4 8.8 C24.6 8.8 29.2 10.6 30.4 14.8 C31 17 29.4 18.8 27 19 H10 C7.6 18.8 6 17 6.6 14.8 Z" fill="#f7fbff" stroke="#d5e4f2" stroke-width="0.7"/>' +
        '<circle cx="9.6" cy="13.8" r="2.45" fill="#fff"/><circle cx="14.2" cy="12.2" r="2.85" fill="#fff"/><circle cx="19.2" cy="11.8" r="3" fill="#fff"/><circle cx="24.2" cy="12.3" r="2.75" fill="#fff"/><circle cx="28.2" cy="14" r="2.35" fill="#fff"/>' +
        '<path d="M9.4 16.2 C12 17.6 15.2 17.4 18.4 16 C21.4 17.4 25 17.6 28.2 16.2" fill="none" stroke="#c9dced" stroke-width="1" stroke-linecap="round"/>',
        "0 0 44 44"
      ));
      return wrap;
    }
    if (kind.indexOf("star") === 0) {
      body = '<path d="M18 17.4 20.8 23.8 h6.6 l-5.4 4 2.1 6.4 L18 30.4 l-6.1 3.8 2.1-6.4-5.4-4 h6.6 z" fill="' + fill + '" stroke="#fff" stroke-opacity=".5" stroke-width="1.1"/>';
    } else {
      body = '<circle cx="18" cy="26.4" r="10" fill="' + fill + '" stroke="#fff" stroke-opacity=".32" stroke-width="1.1"/><path d="M12.2 21.8 c2.2-2.6 6.6-2.8 9.2-.4" stroke="#fff" stroke-opacity=".68" stroke-width="2" fill="none"/>';
    }
    wrap.appendChild(svgEl(
      '<path d="M18 1.2 v6.6" stroke="#f4efe4" stroke-width="1.4"/>' +
      '<circle cx="18" cy="8.8" r="2.4" fill="none" stroke="#f0c65a" stroke-width="1.5"/>' +
      '<rect x="14.6" y="11" width="6.8" height="3.8" rx="1.2" fill="#d9c27a"/>' +
      body,
      "0 0 36 44"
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
    Array.prototype.forEach.call(els.grid.querySelectorAll(".bow"), fitBow);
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
