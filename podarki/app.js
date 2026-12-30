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
  var compressor = null;
  var silentAudio = null;
  var activeNodes = [];
  var melodyTimer = null;
  var loopTimer = null;
  var melodyPlaying = false;
  var introPlayed = false;
  var melodyVolume = 0.15;
  var loopPauseMs = 1000;
  var busy = false;
  var game = null;
  var pollTimer = null;
  var clockTimer = null;
  var clockOffset = 0;
  var lockWasActive = false;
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
      stopSilentAudio();
      if (masterGain) {
        masterGain.gain.value = 0;
      }
    } else {
      unlockFromGesture();
      if (masterGain) {
        masterGain.gain.value = 1;
      }
      startMelodyLoop();
    }
    syncSoundButton();
  }

  function syncSoundButton() {
    var on = soundEnabled();
    els.soundToggle.textContent = on ? "🔊 Звук вкл" : "🔇 Звук выкл";
    els.soundToggle.setAttribute("aria-pressed", on ? "true" : "false");
    els.soundToggle.setAttribute("aria-label", on ? "Выключить звук" : "Включить звук");
  }

  function silentWavUri() {
    var samples = 800;
    var buffer = new ArrayBuffer(44 + samples);
    var view = new DataView(buffer);
    function write(offset, text) {
      for (var i = 0; i < text.length; i += 1) {
        view.setUint8(offset + i, text.charCodeAt(i));
      }
    }
    write(0, "RIFF");
    view.setUint32(4, 36 + samples, true);
    write(8, "WAVE");
    write(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 8000, true);
    view.setUint32(28, 8000, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    write(36, "data");
    view.setUint32(40, samples, true);
    for (var s = 0; s < samples; s += 1) {
      view.setUint8(44 + s, 128);
    }
    var bytes = new Uint8Array(buffer);
    var binary = "";
    for (var b = 0; b < bytes.length; b += 1) {
      binary += String.fromCharCode(bytes[b]);
    }
    return "data:audio/wav;base64," + btoa(binary);
  }

  function ensureSilentAudio() {
    if (silentAudio) {
      return silentAudio;
    }
    silentAudio = document.createElement("audio");
    silentAudio.setAttribute("playsinline", "");
    silentAudio.setAttribute("webkit-playsinline", "");
    silentAudio.loop = true;
    silentAudio.preload = "auto";
    silentAudio.src = silentWavUri();
    silentAudio.setAttribute("aria-hidden", "true");
    return silentAudio;
  }

  function playSilentAudio() {
    var audio = ensureSilentAudio();
    var playPromise = audio.play();
    if (playPromise && playPromise.catch) {
      playPromise.catch(function () {});
    }
  }

  function stopSilentAudio() {
    if (!silentAudio) {
      return;
    }
    try {
      silentAudio.pause();
    } catch (err) {}
  }

  function contextNeedsUnlock() {
    return !audioCtx || audioCtx.state === "suspended" || audioCtx.state === "interrupted";
  }

  function playSilentBuffer(ctx) {
    var buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
    var source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  }

  function ensureAudioGraph() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      return null;
    }
    if (navigator.audioSession) {
      navigator.audioSession.type = "playback";
    }
    if (!audioCtx) {
      audioCtx = new Ctx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = soundEnabled() ? 1 : 0;
      compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 12;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.18;
      masterGain.connect(compressor);
      compressor.connect(audioCtx.destination);
      audioCtx.addEventListener("statechange", function () {
        if (audioCtx.state === "running" && soundEnabled() && document.visibilityState === "visible") {
          startMelodyLoop();
        }
      });
    }
    return audioCtx;
  }

  function unlockFromGesture() {
    var ctx = ensureAudioGraph();
    if (!ctx) {
      return null;
    }
    if (ctx.state === "suspended" || ctx.state === "interrupted") {
      ctx.resume();
    }
    try {
      playSilentBuffer(ctx);
    } catch (err) {}
    playSilentAudio();
    return ctx;
  }

  function trackNode(node) {
    activeNodes.push(node);
    return node;
  }

  function releaseNode(node) {
    var index = activeNodes.indexOf(node);
    if (index !== -1) {
      activeNodes.splice(index, 1);
    }
    try {
      node.disconnect();
    } catch (err) {}
  }

  function stopAllSound() {
    window.clearTimeout(melodyTimer);
    window.clearTimeout(loopTimer);
    melodyTimer = null;
    loopTimer = null;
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
      osc.onended = function () {
        releaseNode(osc);
        try {
          gain.disconnect();
        } catch (err) {}
      };
      osc.start(start);
      osc.stop(start + duration + 0.02);
    });
  }

  function scheduleMelody(ctx, dest, startAt) {
    var time = startAt;
    MELODY.forEach(function (item) {
      var duration = item[1] * BEAT;
      playBell(ctx, dest, NOTE[item[0]], time, Math.max(0.42, duration * 0.92), melodyVolume);
      time += duration;
    });
    return time - startAt;
  }

  function playMelody() {
    if (!soundEnabled() || melodyPlaying || document.visibilityState !== "visible") {
      return false;
    }
    var ctx = audioCtx;
    if (!ctx || !masterGain || ctx.state !== "running") {
      return false;
    }
    melodyPlaying = true;
    var length = scheduleMelody(ctx, masterGain, ctx.currentTime + 0.02);
    window.clearTimeout(melodyTimer);
    melodyTimer = window.setTimeout(function () {
      melodyPlaying = false;
      melodyTimer = null;
      if (!soundEnabled() || document.visibilityState !== "visible") {
        return;
      }
      window.clearTimeout(loopTimer);
      loopTimer = window.setTimeout(function () {
        loopTimer = null;
        startMelodyLoop();
      }, loopPauseMs);
    }, Math.ceil(length * 1000) + 80);
    return true;
  }

  function startMelodyLoop() {
    if (!soundEnabled() || document.visibilityState !== "visible") {
      return;
    }
    if (!audioCtx || audioCtx.state !== "running") {
      return;
    }
    if (melodyPlaying || loopTimer) {
      return;
    }
    if (playMelody()) {
      introPlayed = true;
    }
  }

  function onAudioGesture(event) {
    if (!contextNeedsUnlock() && introPlayed && melodyPlaying) {
      return;
    }
    unlockFromGesture();
    var target = event.target;
    if (target && target.closest && target.closest("#sound-toggle")) {
      return;
    }
    if (audioCtx && audioCtx.state === "running") {
      startMelodyLoop();
    } else if (audioCtx && audioCtx.resume) {
      audioCtx.resume().then(function () {
        startMelodyLoop();
      }).catch(function () {});
    }
  }

  function tryStartOnLoad() {
    var ctx = ensureAudioGraph();
    if (ctx && ctx.state === "running") {
      startMelodyLoop();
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
    ornamentRow(box).forEach(function (kind, index) {
      body.appendChild(makeOrnament(kind, index, box));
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

  function ornamentRow(box) {
    var tone = TONES[(box - 1) % TONES.length];
    var rows = {
      red: ["stocking-green", "bauble-blue", "stocking-green", "star-gold", "stocking-green"],
      blue: ["stocking-red", "bauble-gold", "stocking-green", "bell-gold", "stocking-red"],
      green: ["stocking-red", "bauble-blue", "stocking-red", "star-gold", "stocking-red"],
      gold: ["stocking-red", "bauble-blue", "stocking-green", "bell-red", "stocking-red"],
      violet: ["stocking-green", "bauble-gold", "stocking-red", "star-silver", "stocking-green"],
      teal: ["stocking-red", "bauble-gold", "stocking-red", "bell-gold", "stocking-green"],
      rose: ["stocking-green", "bauble-blue", "stocking-green", "star-gold", "stocking-red"],
      navy: ["stocking-red", "bauble-gold", "stocking-green", "bell-red", "stocking-red"],
      amber: ["stocking-green", "bauble-blue", "stocking-red", "star-silver", "stocking-green"],
      pine: ["stocking-red", "bauble-gold", "stocking-red", "bell-gold", "stocking-green"]
    };
    var row = rows[tone] || ["stocking-red", "bauble-blue", "stocking-green", "star-gold", "stocking-red"];
    if (box % 2 === 0) {
      return [row[0], row[1], row[4], row[3], row[2]];
    }
    return row;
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

  function makeOrnament(kind, index, box) {
    var wrap = document.createElement("span");
    wrap.className = "ornament ornament-" + (index + 1);
    wrap.setAttribute("aria-hidden", "true");
    var fills = {
      "bauble-blue": "#2f6fce",
      "bauble-red": "#d7263d",
      "bauble-gold": "#e0b03a",
      "star-silver": "#e8eef6",
      "star-blue": "#3d7ee0",
      "star-gold": "#f0c65a",
      "bell-gold": "#e0b03a",
      "bell-red": "#d7263d",
      "stocking-red": "#d7263d",
      "stocking-green": "#1f8a58"
    };
    var fill = fills[kind] || "#d7263d";
    var body = "";
    if (kind.indexOf("stocking") === 0) {
      wrap.className += " ornament-stocking";
      var green = kind === "stocking-green";
      var cloth = green ? "#1E8E4E" : "#D7263D";
      var edge = green ? "#0f4d2a" : "#7a0f1f";
      var clip = "st" + box + "-" + index;
      wrap.appendChild(svgEl(
        '<defs><clipPath id="' + clip + '"><path d="M10 10H26V27L33 32C38 35 37 43 31 44C28 44.5 25 43 22 41L14 36C11 34 10 32 10 28Z"/></clipPath></defs>' +
        '<path d="M12 6C10 0 16 0 15 6" fill="none" stroke="#c9a227" stroke-width="1.5"/>' +
        '<g clip-path="url(#' + clip + ')">' +
          '<rect width="40" height="48" fill="' + cloth + '"/>' +
          '<rect x="8" y="16" width="20" height="3" fill="#fff"/>' +
          '<rect x="8" y="22" width="20" height="3" fill="#fff"/>' +
          '<circle cx="11" cy="34" r="6" fill="#fff"/>' +
          '<circle cx="35" cy="41" r="6" fill="#fff"/>' +
        "</g>" +
        '<path d="M10 10H26V27L33 32C38 35 37 43 31 44C28 44.5 25 43 22 41L14 36C11 34 10 32 10 28Z" fill="none" stroke="' + edge + '" stroke-width="1"/>' +
        '<rect x="7" y="4" width="22" height="9" rx="4" fill="#fff" stroke="#d5dde8" stroke-width="1"/>',
        "0 0 40 48"
      ));
      return wrap;
    }
    if (kind.indexOf("star") === 0) {
      body = '<path d="M18 17.4 20.8 23.8 h6.6 l-5.4 4 2.1 6.4 L18 30.4 l-6.1 3.8 2.1-6.4-5.4-4 h6.6 z" fill="' + fill + '" stroke="#fff" stroke-opacity=".5" stroke-width="1.1"/>';
    } else if (kind.indexOf("bell") === 0) {
      body = '<path d="M11 25.5c0-5.2 2.8-8.6 7-8.6s7 3.4 7 8.6v2.2H11z" fill="' + fill + '" stroke="#fff" stroke-opacity=".35"/><rect x="10" y="27.2" width="16" height="2.4" rx="1" fill="#8d6840"/><circle cx="18" cy="32.2" r="1.7" fill="#5c4030"/>';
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

  function configOpensAt() {
    var config = window.PODARKI_CONFIG || {};
    return String(config.OPENS_AT || "2026-12-31T21:01:00Z");
  }

  function opensAtMs(state) {
    var raw = state && state.opensAt ? String(state.opensAt) : configOpensAt();
    var parsed = Date.parse(raw);
    if (isNaN(parsed)) {
      parsed = Date.parse(configOpensAt());
    }
    return parsed;
  }

  function serverNow() {
    return Date.now() + clockOffset;
  }

  function syncClock(state) {
    if (!state || !state.now) {
      return;
    }
    var parsed = Date.parse(state.now);
    if (!isNaN(parsed)) {
      clockOffset = parsed - Date.now();
    }
  }

  function registrationLocked(state) {
    if (state && state.locked === true) {
      return true;
    }
    return serverNow() < opensAtMs(state);
  }

  function pad2(value) {
    return (value < 10 ? "0" : "") + value;
  }

  function renderCountdown() {
    var left = Math.max(0, opensAtMs(game) - serverNow());
    var total = Math.floor(left / 1000);
    var days = Math.floor(total / 86400);
    var hours = Math.floor((total % 86400) / 3600);
    var mins = Math.floor((total % 3600) / 60);
    var secs = total % 60;
    els.cdDays.textContent = pad2(days);
    els.cdHours.textContent = pad2(hours);
    els.cdMins.textContent = pad2(mins);
    els.cdSecs.textContent = pad2(secs);
    return left;
  }

  function setLinkStatus(kind) {
    if (!els.linkStatus) {
      return;
    }
    els.linkStatus.classList.remove("is-ok", "is-bad");
    if (kind === "ok") {
      els.linkStatus.textContent = "✅ Связь с игрой есть, у тебя всё заработает";
      els.linkStatus.classList.add("is-ok");
      els.linkRetry.hidden = true;
      return;
    }
    if (kind === "bad") {
      els.linkStatus.textContent = "⚠️ Нет связи с сервером игры. Попробуй другую сеть";
      els.linkStatus.classList.add("is-bad");
      els.linkRetry.hidden = false;
      return;
    }
    els.linkStatus.textContent = "Проверяем связь с игрой…";
    els.linkRetry.hidden = true;
  }

  function showLockScreen() {
    lockWasActive = true;
    document.body.classList.add("is-locked");
    els.lead.hidden = true;
    els.lockPanel.hidden = false;
    els.offlinePanel.hidden = true;
    els.registerPanel.hidden = true;
    els.waitPanel.hidden = true;
    els.latePanel.hidden = true;
    els.playPanel.hidden = true;
    els.resultsPanel.hidden = true;
    els.grid.hidden = false;
    renderCountdown();
    renderGrid(6);
    paintBoxes({ phase: "lobby", players: [] });
  }

  function showOffline() {
    els.lead.hidden = false;
    els.lead.textContent = "Не удаётся связаться с игрой.";
    els.lockPanel.hidden = true;
    els.offlinePanel.hidden = false;
    els.registerPanel.hidden = true;
    els.waitPanel.hidden = true;
    els.latePanel.hidden = true;
    els.playPanel.hidden = true;
    els.resultsPanel.hidden = true;
    els.grid.hidden = true;
  }

  function tickLock() {
    if (!registrationLocked(game)) {
      if (lockWasActive) {
        lockWasActive = false;
        requestState().catch(function () {
          showOffline();
        });
      }
      return;
    }
    if (!els.lockPanel.hidden) {
      renderCountdown();
    }
  }

  function showScreen(state) {
    var phase = state && state.phase;
    var me = state && state.me;
    var registered = !!(me && me.name);
    els.privacyNote.textContent = privacyText(state);
    document.body.classList.remove("is-locked");
    els.lead.hidden = false;
    els.lockPanel.hidden = true;
    els.offlinePanel.hidden = true;

    els.registerPanel.hidden = true;
    els.waitPanel.hidden = true;
    els.latePanel.hidden = true;
    els.playPanel.hidden = true;
    els.resultsPanel.hidden = true;
    els.grid.hidden = true;

    if (registrationLocked(state)) {
      showLockScreen();
      return;
    }
    lockWasActive = false;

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
    syncClock(state);
    game = state;
    showScreen(state);
  }

  function readError(data) {
    return data && data.error ? String(data.error) : "";
  }

  function fetchWithTimeout(url, options) {
    var controller = new AbortController();
    var timer = window.setTimeout(function () {
      controller.abort();
    }, 8000);
    var opts = options || {};
    opts.signal = controller.signal;
    return fetch(url, opts).then(function (response) {
      window.clearTimeout(timer);
      return response;
    }, function (error) {
      window.clearTimeout(timer);
      throw error;
    });
  }

  function requestState() {
    if (registrationLocked(game) && els.linkStatus && els.linkRetry.hidden && els.linkStatus.textContent !== "✅ Связь с игрой есть, у тебя всё заработает") {
      setLinkStatus("check");
    }
    var token = deviceToken();
    return fetchWithTimeout(apiBase() + "/state?token=" + encodeURIComponent(token), { method: "GET" })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("state");
        }
        return response.json();
      })
      .then(function (state) {
        applyState(state);
        setLinkStatus("ok");
        return state;
      });
  }

  function handleStateFailure() {
    if (registrationLocked(game)) {
      showLockScreen();
      setLinkStatus("bad");
      return;
    }
    if (!game) {
      showOffline();
    }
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
    fetchWithTimeout(apiBase() + "/register", {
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
      } else if (code === "too_early") {
        showLockScreen();
      } else {
        setStatus("Не получилось, нажми ещё раз");
      }
    }).catch(function () {
      busy = false;
      els.registerButton.disabled = false;
      setStatus("Не удаётся связаться с игрой. Проверь интернет и попробуй ещё раз");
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
    fetchWithTimeout(apiBase() + "/claim", {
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
    unlockFromGesture();
    if (audioCtx && audioCtx.state === "running") {
      startMelodyLoop();
    }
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
        requestState().catch(function () {
          handleStateFailure();
        });
      }
      schedulePoll();
    }, POLL_MS);
  }

  function cache() {
    els.lead = $("lead");
    els.status = $("status");
    els.lockPanel = $("lock-panel");
    els.linkStatus = $("link-status");
    els.linkRetry = $("link-retry");
    els.offlinePanel = $("offline-panel");
    els.retryButton = $("retry-button");
    els.cdDays = $("cd-days");
    els.cdHours = $("cd-hours");
    els.cdMins = $("cd-mins");
    els.cdSecs = $("cd-secs");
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
    if (registrationLocked(null)) {
      showLockScreen();
      setLinkStatus("check");
    }
    requestState().catch(function () {
      handleStateFailure();
    });
    schedulePoll();
    clockTimer = window.setInterval(tickLock, 250);

    els.retryButton.addEventListener("click", function () {
      requestState().catch(function () {
        handleStateFailure();
      });
    });
    els.linkRetry.addEventListener("click", function () {
      setLinkStatus("check");
      requestState().catch(function () {
        handleStateFailure();
      });
    });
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
    tryStartOnLoad();
    els.modalClose.addEventListener("click", hideModal);
    els.modal.addEventListener("click", function (event) {
      if (event.target === els.modal) {
        hideModal();
      }
    });
    document.addEventListener("touchend", onAudioGesture, true);
    document.addEventListener("click", onAudioGesture, true);
    document.addEventListener("keydown", onAudioGesture, true);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        requestState().catch(function () {
          handleStateFailure();
        });
        if (audioCtx && (audioCtx.state === "suspended" || audioCtx.state === "interrupted")) {
          introPlayed = false;
        } else if (soundEnabled()) {
          startMelodyLoop();
        }
      } else {
        stopAllSound();
        stopSilentAudio();
        if (audioCtx && audioCtx.state === "running") {
          audioCtx.suspend();
        }
      }
    });
  }

  init();
})();
