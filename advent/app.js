(function () {
  "use strict";

  var STORAGE_KEY = "advent.claimed.v1";
  var OPENED_KEY = "advent.opened.v1";
  var SOUND_KEY = "advent.sound.v1";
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
  var NOTE = {
    G4: 392.0,
    C5: 523.25,
    D5: 587.33,
    E5: 659.25,
    F5: 698.46,
    G5: 783.99,
    A5: 880.0,
    C6: 1046.5
  };
  // «В лесу родилась ёлочка», Л. Бекман, 1905. До мажор, на октаву выше, 2/4.
  // Затакт G4 ниже E5; долгое G5 в конце второй строки выше E5.
  // Третья строка сразу переходит в четвёртую: C5 и G4 восьмыми.
  var MELODY = [
    ["G4", 0.5],
    ["E5", 0.5], ["E5", 0.5], ["D5", 0.5], ["E5", 0.5],
    ["C5", 0.5], ["G4", 0.5], ["G4", 0.5], ["G4", 0.5],
    ["E5", 0.5], ["E5", 0.5], ["F5", 0.5], ["D5", 0.5],
    ["G5", 1.5], ["G5", 0.5],
    ["C6", 0.5], ["C6", 0.5], ["A5", 0.5], ["A5", 0.5],
    ["F5", 0.5], ["F5", 0.5], ["E5", 0.5], ["D5", 0.5],
    ["C5", 0.5], ["G4", 0.5],
    ["E5", 0.5], ["E5", 0.5], ["D5", 0.5], ["E5", 0.5],
    ["C5", 2]
  ];
  var BEAT = 0.6;
  var MONTHS = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря"
  ];
  var SLOTS = [
    { day: 1, x: 90, y: 216, w: 50, h: 50 },
    { day: 2, x: 280, y: 216, w: 50, h: 50 },
    { day: 3, x: 112, y: 126, w: 56, h: 52 },
    { day: 4, x: 252, y: 126, w: 56, h: 52 },
    { day: 5, x: 10, y: 351, w: 50, h: 50 },
    { day: 6, x: 64, y: 351, w: 50, h: 50 },
    { day: 7, x: 4, y: 190, w: 52, h: 50 },
    { day: 8, x: 254, y: 368, w: 50, h: 50 }
  ];
  var VIEW_W = 420;
  var VIEW_H = 460;
  var BOT_RE = /^[A-Za-z0-9_]{3,64}$/;
  var GIFT_TONES = ["red", "blue", "green", "gold", "violet", "teal", "rose", "navy"];

  var messengerKind = "";
  var messengerApp = null;
  var midnightTimer = null;
  var hintTimer = null;
  var activeDay = 0;
  var lastFocus = null;

  var els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function cacheEls() {
    els.windows = $("windows");
    els.previewBanner = $("preview-banner");
    els.lockHint = $("lock-hint");
    els.claimedCount = $("claimed-count");
    els.modal = $("gift-modal");
    els.giftDay = $("gift-day");
    els.giftTitle = $("gift-title");
    els.giftDesc = $("gift-desc");
    els.giftTg = $("gift-tg");
    els.giftTgSoon = $("gift-tg-soon");
    els.giftMax = $("gift-max");
    els.giftMaxSoon = $("gift-max-soon");
    els.giftClose = $("gift-close");
    els.snow = $("snow");
    els.soundToggle = $("sound-toggle");
  }

  function config() {
    return window.ADVENT_CONFIG || {};
  }

  function gifts() {
    var list = config().gifts;
    return Array.isArray(list) ? list : [];
  }

  function giftByDay(day) {
    var list = gifts();
    for (var i = 0; i < list.length; i += 1) {
      if (Number(list[i].day) === day) {
        return list[i];
      }
    }
    return {
      day: day,
      title: "Подарок дня " + day,
      description: "Автор проекта — студия «Каркас Инфо»"
    };
  }

  function isPreview() {
    try {
      return /(?:^|[?&])preview=1(?:&|$)/.test(String(location.search || ""));
    } catch (err) {
      return false;
    }
  }

  function cleanBotName(value) {
    var name = String(value || "")
      .trim()
      .replace(/^@/, "")
      .replace(/^https?:\/\/(t\.me|max\.ru)\//i, "")
      .replace(/\/.*$/, "");
    return BOT_RE.test(name) ? name : "";
  }

  function telegramBot() {
    return cleanBotName(config().telegramBot);
  }

  function maxBot() {
    return cleanBotName(config().maxBot);
  }

  function parseStartDate(value) {
    var match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) {
      return { y: 2027, m: 1, d: 1 };
    }
    return {
      y: Number(match[1]),
      m: Number(match[2]),
      d: Number(match[3])
    };
  }

  function moscowParts(date) {
    var fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Moscow",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    });
    var parts = fmt.formatToParts(date || new Date());
    var map = {};
    for (var i = 0; i < parts.length; i += 1) {
      map[parts[i].type] = parts[i].value;
    }
    return {
      y: Number(map.year),
      m: Number(map.month),
      d: Number(map.day),
      hh: Number(map.hour),
      mm: Number(map.minute),
      ss: Number(map.second)
    };
  }

  function ymdNumber(parts) {
    return parts.y * 10000 + parts.m * 100 + parts.d;
  }

  function addDays(start, offset) {
    var utc = Date.UTC(start.y, start.m - 1, start.d + offset);
    var date = new Date(utc);
    return {
      y: date.getUTCFullYear(),
      m: date.getUTCMonth() + 1,
      d: date.getUTCDate()
    };
  }

  function openDateForDay(day) {
    return addDays(parseStartDate(config().startDate), day - 1);
  }

  function formatOpenDate(day) {
    var date = openDateForDay(day);
    return date.d + " " + MONTHS[date.m - 1];
  }

  function shortOpenDate(day) {
    var date = openDateForDay(day);
    return date.d + " " + MONTHS[date.m - 1].slice(0, 3);
  }

  function isDayOpen(day) {
    if (isPreview()) {
      return true;
    }
    var today = moscowParts();
    return ymdNumber(today) >= ymdNumber(openDateForDay(day));
  }

  function msUntilNextMoscowMidnight() {
    var now = moscowParts();
    var passed = ((now.hh * 60 + now.mm) * 60 + now.ss) * 1000;
    var left = 24 * 60 * 60 * 1000 - passed + 400;
    return Math.max(1000, left);
  }

  function readClaimed() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .map(function (item) {
          return Number(item);
        })
        .filter(function (day) {
          return day >= 1 && day <= 8;
        });
    } catch (err) {
      return [];
    }
  }

  function writeClaimed(days) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(days));
    } catch (err) {
      /* ignore quota / private mode */
    }
  }

  function markClaimed(day) {
    var days = readClaimed();
    if (days.indexOf(day) === -1) {
      days.push(day);
      days.sort(function (a, b) {
        return a - b;
      });
      writeClaimed(days);
    }
    renderCount();
  }

  function renderCount() {
    var n = readClaimed().length;
    els.claimedCount.textContent = "Забрано " + n + " из 8";
  }

  function readOpened() {
    try {
      var raw = localStorage.getItem(OPENED_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .map(function (item) {
          return Number(item);
        })
        .filter(function (day) {
          return day >= 1 && day <= 8;
        });
    } catch (err) {
      return [];
    }
  }

  function wasOpened(day) {
    return readOpened().indexOf(day) !== -1;
  }

  function markOpened(day) {
    var days = readOpened();
    if (days.indexOf(day) === -1) {
      days.push(day);
      days.sort(function (a, b) {
        return a - b;
      });
      try {
        localStorage.setItem(OPENED_KEY, JSON.stringify(days));
      } catch (err) {
        /* ignore quota / private mode */
      }
    }
  }

  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function buzz(pattern) {
    try {
      if (typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch (err) {
      /* ignore unsupported vibration */
    }
  }

  function soundEnabled() {
    try {
      var raw = localStorage.getItem(SOUND_KEY);
      return raw !== "0";
    } catch (err) {
      return true;
    }
  }

  function setSoundEnabled(on) {
    try {
      localStorage.setItem(SOUND_KEY, on ? "1" : "0");
    } catch (err) {
      /* ignore quota / private mode */
    }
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
    if (!els.soundToggle) {
      return;
    }
    var on = soundEnabled();
    els.soundToggle.textContent = on ? "🔊" : "🔇";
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

  function playChime() {
    if (!soundEnabled()) {
      return;
    }
    var ctx = unlockFromGesture();
    if (!ctx || !masterGain) {
      return;
    }
    var now = ctx.currentTime;
    var notes = [784, 988, 1174.7];
    notes.forEach(function (freq, index) {
      var osc = trackNode(ctx.createOscillator());
      var gain = ctx.createGain();
      var start = now + index * 0.14;
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.038, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.52);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.onended = function () {
        releaseNode(osc);
        try {
          gain.disconnect();
        } catch (err) {}
      };
      osc.start(start);
      osc.stop(start + 0.56);
    });
  }

  function playKnock() {
    if (!soundEnabled()) {
      return;
    }
    var ctx = unlockFromGesture();
    if (!ctx || !masterGain) {
      return;
    }
    var now = ctx.currentTime;
    var osc = trackNode(ctx.createOscillator());
    var gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(148, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.11);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.onended = function () {
      releaseNode(osc);
      try {
        gain.disconnect();
      } catch (err) {}
    };
    osc.start(now);
    osc.stop(now + 0.16);

    var length = Math.floor(ctx.sampleRate * 0.07);
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.4);
    }
    var noise = trackNode(ctx.createBufferSource());
    var filter = ctx.createBiquadFilter();
    var noiseGain = ctx.createGain();
    noise.buffer = buffer;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(380, now);
    noiseGain.gain.setValueAtTime(0.045, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(masterGain);
    noise.onended = function () {
      releaseNode(noise);
      try {
        filter.disconnect();
        noiseGain.disconnect();
      } catch (err) {}
    };
    noise.start(now);
  }

  function burstConfetti(button) {
    if (prefersReducedMotion() || !button) {
      return;
    }
    var rect = button.getBoundingClientRect();
    var colors = ["#d7263d", "#f0c65a", "#2f9e6b", "#3d7ee0", "#ffffff"];
    for (var i = 0; i < 16; i += 1) {
      var bit = document.createElement("span");
      bit.className = "confetti";
      bit.style.left = rect.left + rect.width / 2 + "px";
      bit.style.top = rect.top + rect.height / 3 + "px";
      bit.style.background = colors[i % colors.length];
      bit.style.setProperty("--dx", Math.round((Math.random() - 0.5) * 120) + "px");
      bit.style.setProperty("--dy", Math.round(-30 - Math.random() * 90) + "px");
      document.body.appendChild(bit);
      window.setTimeout(function (node) {
        if (node.parentNode) {
          node.parentNode.removeChild(node);
        }
      }, 900, bit);
    }
  }

  function lockSvg() {
    return (
      '<svg class="lock" viewBox="0 0 16 16" aria-hidden="true">' +
      '<path d="M4.6 7.1V5.3a3.4 3.4 0 0 1 6.8 0v1.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '<rect x="3.1" y="7" width="9.8" height="7.2" rx="1.5" fill="currentColor"/>' +
      '<circle cx="8" cy="10.1" r="1.05" fill="#1b2838"/>' +
      '<rect x="7.45" y="10.4" width="1.1" height="2.1" rx="0.4" fill="#1b2838"/>' +
      "</svg>"
    );
  }

  function makeBow(day) {
    var wrap = document.createElement("span");
    wrap.className = "bow";
    wrap.setAttribute("aria-hidden", "true");
    var tone = GIFT_TONES[(day - 1) % GIFT_TONES.length];
    var gold = tone === "red" || tone === "rose";
    var id = "adventBow" + day;
    var stroke = gold ? "#7a5410" : "#6a1020";
    var leftHi = gold ? "#fff6d2" : "#ff7a88";
    var leftMid = gold ? "#f0c65a" : "#e1263c";
    var leftLo = gold ? "#c4921d" : "#9d1428";
    var rightHi = gold ? "#ffe9a0" : "#ff6d7c";
    var rightMid = gold ? "#e0b03a" : "#d61f36";
    var rightLo = gold ? "#a87812" : "#8f1224";
    var tailHi = gold ? "#f0c65a" : "#e1263c";
    var tailLo = gold ? "#a87812" : "#8e1224";
    var knotHi = gold ? "#fff4c4" : "#ff8b96";
    var knotMid = gold ? "#e0b03a" : "#d61f36";
    var knotLo = gold ? "#8d6410" : "#8a1022";
    var shade = gold ? "#8a6414" : "#7a1020";
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 180 118");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML =
      "<defs>" +
        '<linearGradient id="' + id + 'L" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0" stop-color="' + leftHi + '"/>' +
          '<stop offset="0.42" stop-color="' + leftMid + '"/>' +
          '<stop offset="1" stop-color="' + leftLo + '"/>' +
        "</linearGradient>" +
        '<linearGradient id="' + id + 'R" x1="1" y1="0" x2="0" y2="1">' +
          '<stop offset="0" stop-color="' + rightHi + '"/>' +
          '<stop offset="0.4" stop-color="' + rightMid + '"/>' +
          '<stop offset="1" stop-color="' + rightLo + '"/>' +
        "</linearGradient>" +
        '<linearGradient id="' + id + 'T" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0" stop-color="' + tailHi + '"/>' +
          '<stop offset="1" stop-color="' + tailLo + '"/>' +
        "</linearGradient>" +
        '<radialGradient id="' + id + 'K" cx="38%" cy="32%" r="70%">' +
          '<stop offset="0" stop-color="' + knotHi + '"/>' +
          '<stop offset="0.55" stop-color="' + knotMid + '"/>' +
          '<stop offset="1" stop-color="' + knotLo + '"/>' +
        "</radialGradient>" +
      "</defs>" +
      '<path d="M78 58 C42 18 8 28 16 58 C8 90 50 98 82 68 Z" fill="url(#' + id + 'L)" stroke="' + stroke + '" stroke-width="7" stroke-linejoin="round"/>' +
      '<path d="M102 58 C138 18 172 28 164 58 C172 90 130 98 98 68 Z" fill="url(#' + id + 'R)" stroke="' + stroke + '" stroke-width="7" stroke-linejoin="round"/>' +
      '<path d="M34 52 C48 40 64 42 74 54 C62 50 48 52 38 62 Z" fill="#fff" opacity="0.34"/>' +
      '<path d="M146 52 C132 40 116 42 106 54 C118 50 132 52 142 62 Z" fill="#fff" opacity="0.28"/>' +
      '<path d="M28 64 C40 78 58 82 74 70 C60 78 42 76 30 66 Z" fill="' + shade + '" opacity="0.28"/>' +
      '<path d="M152 64 C140 78 122 82 106 70 C120 78 138 76 150 66 Z" fill="' + shade + '" opacity="0.28"/>' +
      '<path d="M78 70 L66 90 L76 86 L80 96 L90 74 Z" fill="url(#' + id + 'T)" stroke="' + stroke + '" stroke-width="7" stroke-linejoin="round"/>' +
      '<path d="M102 70 L114 90 L104 86 L100 96 L90 74 Z" fill="url(#' + id + 'T)" stroke="' + stroke + '" stroke-width="7" stroke-linejoin="round"/>' +
      '<ellipse cx="90" cy="66" rx="16" ry="13" fill="url(#' + id + 'K)" stroke="' + stroke + '" stroke-width="7"/>' +
      '<ellipse cx="85" cy="61" rx="6" ry="3.4" fill="#fff" opacity="0.42"/>';
    wrap.appendChild(svg);
    return wrap;
  }

  function nextLockedDay() {
    for (var day = 1; day <= 8; day += 1) {
      if (!isDayOpen(day)) {
        return day;
      }
    }
    return 0;
  }

  function defaultHint() {
    if (isPreview()) {
      return "Предпросмотр: нажмите любую коробку";
    }
    var day = nextLockedDay();
    if (!day) {
      return "Все подарки уже открыты";
    }
    return "Подарок " + day + " откроется " + formatOpenDate(day);
  }

  function placeWindow(button, slot) {
    button.style.left = (slot.x / VIEW_W) * 100 + "%";
    button.style.top = (slot.y / VIEW_H) * 100 + "%";
    button.style.width = (slot.w / VIEW_W) * 100 + "%";
    button.style.height = (slot.h / VIEW_H) * 100 + "%";
  }

  function renderWindows() {
    els.windows.textContent = "";
    SLOTS.forEach(function (slot) {
      var open = isDayOpen(slot.day);
      var revealed = open && wasOpened(slot.day);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "window " +
        (open ? "is-available" : "is-locked") +
        (revealed ? " is-open is-settled" : "") +
        (slot.day === 3 || slot.day === 4 ? " window-roof" : "");
      btn.setAttribute("data-day", String(slot.day));
      btn.setAttribute(
        "aria-label",
        open
          ? "Подарок " + slot.day + " января, открыт"
          : "Подарок " + slot.day + ", откроется " + formatOpenDate(slot.day)
      );
      placeWindow(btn, slot);
      btn.classList.add("tone-" + GIFT_TONES[(slot.day - 1) % GIFT_TONES.length]);

      var body = document.createElement("span");
      body.className = "gift-body";
      body.innerHTML =
        '<span class="ribbon-v"></span>' +
        '<span class="ribbon-h"></span>';

      var lid = document.createElement("span");
      lid.className = "gift-lid";
      lid.innerHTML =
        '<span class="ribbon-v"></span>' +
        '<span class="lid-snow" aria-hidden="true"></span>';
      lid.appendChild(makeBow(slot.day));

      btn.appendChild(body);
      btn.appendChild(lid);
      if (!open) {
        btn.insertAdjacentHTML("beforeend", lockSvg());
      }
      btn.insertAdjacentHTML(
        "beforeend",
        '<span class="day-num">' + slot.day + "</span>" +
        '<span class="open-when">' + shortOpenDate(slot.day) + "</span>"
      );
      btn.addEventListener("click", function () {
        onWindowClick(slot.day, btn);
      });
      els.windows.appendChild(btn);
    });
  }

  function showHint(text) {
    els.lockHint.hidden = false;
    els.lockHint.textContent = text || defaultHint();
    if (hintTimer) {
      clearTimeout(hintTimer);
    }
    if (text) {
      hintTimer = setTimeout(function () {
        els.lockHint.textContent = defaultHint();
      }, 2600);
    }
  }

  function onWindowClick(day, button) {
    if (button.classList.contains("is-opening") || button.classList.contains("is-denied")) {
      return;
    }

    if (!isDayOpen(day)) {
      button.classList.add("is-denied");
      buzz([12, 36, 12]);
      playKnock();
      var denyDelay = prefersReducedMotion() ? 80 : 460;
      setTimeout(function () {
        button.classList.remove("is-denied");
        showHint("Откроется " + formatOpenDate(day));
      }, denyDelay);
      return;
    }

    showHint(defaultHint());
    if (button.classList.contains("is-open") || wasOpened(day)) {
      button.classList.add("is-open", "is-settled");
      buzz(10);
      playChime();
      openGift(day);
      return;
    }

    button.classList.add("is-opening");
    markOpened(day);
    burstConfetti(button);
    buzz(16);
    playChime();
    var delay = prefersReducedMotion() ? 180 : 780;
    setTimeout(function () {
      button.classList.remove("is-opening");
      button.classList.add("is-open", "is-settled");
      openGift(day);
    }, delay);
  }

  function telegramUrl(day) {
    var bot = telegramBot();
    return bot ? "https://t.me/" + bot + "?start=day" + day : "";
  }

  function maxUrl(day) {
    var bot = maxBot();
    return bot ? "https://max.ru/" + bot + "?start=day" + day : "";
  }

  function openGift(day) {
    var gift = giftByDay(day);
    activeDay = day;
    lastFocus = document.activeElement;
    els.giftDay.textContent = day + " января";
    els.giftTitle.textContent = gift.title || "Подарок дня " + day;
    els.giftDesc.textContent = gift.description || "Автор проекта — студия «Каркас Инфо»";

    var tg = telegramUrl(day);
    var mx = maxUrl(day);
    if (tg) {
      els.giftTg.hidden = false;
      els.giftTg.href = tg;
      els.giftTgSoon.hidden = true;
    } else {
      els.giftTg.hidden = true;
      els.giftTgSoon.hidden = true;
    }

    if (mx) {
      els.giftMax.hidden = false;
      els.giftMax.href = mx;
      els.giftMaxSoon.hidden = true;
    } else if (!maxBot() && config().maxBot === "") {
      els.giftMax.hidden = true;
      els.giftMaxSoon.hidden = false;
    } else {
      els.giftMax.hidden = true;
      els.giftMaxSoon.hidden = true;
    }

    els.modal.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(function () {
      els.modal.classList.add("is-shown");
      els.giftClose.focus();
    });
  }

  function closeGift() {
    els.modal.classList.remove("is-shown");
    document.body.style.overflow = "";
    activeDay = 0;
    var hideDelay = prefersReducedMotion() ? 0 : 320;
    setTimeout(function () {
      if (!els.modal.classList.contains("is-shown")) {
        els.modal.hidden = true;
      }
    }, hideDelay);
    if (lastFocus && typeof lastFocus.focus === "function") {
      lastFocus.focus();
    }
  }

  function isSafeHttpUrl(url) {
    return /^https?:\/\/[^\s<>"']+$/i.test(url);
  }

  function openExternalUrl(url) {
    if (!isSafeHttpUrl(url)) {
      return;
    }
    if (messengerKind === "telegram" && messengerApp) {
      try {
        if (/^https:\/\/t\.me\//i.test(url) && typeof messengerApp.openTelegramLink === "function") {
          messengerApp.openTelegramLink(url);
          return;
        }
      } catch (err) {
        /* fall through */
      }
    }
    if (messengerKind === "max" && messengerApp) {
      try {
        if (/^https:\/\/max\.ru\//i.test(url) && typeof messengerApp.openMaxLink === "function") {
          messengerApp.openMaxLink(url);
          return;
        }
      } catch (err) {
        /* fall through */
      }
    }
    if (messengerApp && typeof messengerApp.openLink === "function") {
      try {
        messengerApp.openLink(url);
        return;
      } catch (err) {
        /* fall through */
      }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function onClaimClick(event, day) {
    var link = event.currentTarget;
    var href = link.getAttribute("href") || "";
    if (!href || href === "#") {
      event.preventDefault();
      return;
    }
    markClaimed(day);
    if (messengerKind) {
      event.preventDefault();
      openExternalUrl(href);
    }
  }

  function launchParamBlob() {
    return (
      String(location.href || "") +
      " " +
      String(location.hash || "") +
      " " +
      String(location.search || "")
    );
  }

  function hasLaunchParam(name) {
    var re = new RegExp("(?:^|[?#&\\s])" + name + "=");
    return re.test(launchParamBlob());
  }

  function looksLikeMessengerApp(app) {
    return Boolean(
      app &&
        typeof app === "object" &&
        (typeof app.ready === "function" ||
          typeof app.expand === "function" ||
          typeof app.openLink === "function" ||
          typeof app.initData === "string" ||
          typeof app.platform === "string" ||
          app.initDataUnsafe)
    );
  }

  function detectMiniApp() {
    var telegramApp =
      window.Telegram && looksLikeMessengerApp(window.Telegram.WebApp)
        ? window.Telegram.WebApp
        : null;
    var maxApp = looksLikeMessengerApp(window.WebApp) ? window.WebApp : null;
    var telegramLaunch =
      hasLaunchParam("tgWebAppData") ||
      hasLaunchParam("tgWebAppPlatform") ||
      hasLaunchParam("tgWebAppVersion");
    var maxLaunch =
      hasLaunchParam("WebAppData") ||
      hasLaunchParam("WebAppPlatform") ||
      hasLaunchParam("WebAppVersion");

    if (telegramApp || telegramLaunch) {
      messengerKind = "telegram";
      messengerApp = telegramApp;
    } else if (maxApp || maxLaunch) {
      messengerKind = "max";
      messengerApp = maxApp;
    } else {
      messengerKind = "";
      messengerApp = null;
    }

    document.documentElement.classList.toggle("is-miniapp", Boolean(messengerKind));
    applyMessengerSafeArea();
  }

  function applyMessengerSafeArea() {
    if (!messengerApp) {
      return;
    }
    var inset = messengerApp.contentSafeAreaInset || messengerApp.safeAreaInset;
    if (!inset || typeof inset !== "object") {
      return;
    }
    ["top", "right", "bottom", "left"].forEach(function (side) {
      var value = Number(inset[side]);
      if (!isFinite(value) || value < 0) {
        return;
      }
      document.documentElement.style.setProperty("--safe-" + side, value + "px");
    });
  }

  function notifyMessengerReady() {
    if (!messengerApp) {
      return;
    }
    try {
      if (typeof messengerApp.ready === "function") {
        messengerApp.ready();
      }
    } catch (err) {}
    try {
      if (typeof messengerApp.expand === "function") {
        messengerApp.expand();
      }
    } catch (err) {}
    try {
      if (typeof messengerApp.setHeaderColor === "function") {
        messengerApp.setHeaderColor("#1b2838");
      }
    } catch (err) {}
    try {
      if (typeof messengerApp.setBackgroundColor === "function") {
        messengerApp.setBackgroundColor("#141c27");
      }
    } catch (err) {}
    try {
      if (typeof messengerApp.onEvent === "function") {
        messengerApp.onEvent("viewportChanged", syncVisualViewport);
        messengerApp.onEvent("safeAreaChanged", applyMessengerSafeArea);
        messengerApp.onEvent("contentSafeAreaChanged", applyMessengerSafeArea);
      }
    } catch (err) {}
  }

  function syncVisualViewport() {
    var vv = window.visualViewport;
    var height = window.innerHeight || document.documentElement.clientHeight || 0;
    if (vv) {
      height = vv.height || height;
    }
    if (messengerApp && typeof messengerApp.viewportStableHeight === "number") {
      var stable = messengerApp.viewportStableHeight;
      if (stable > 0) {
        height = Math.min(height, stable);
      }
    }
    document.documentElement.style.setProperty("--app-height", Math.round(height) + "px");
  }

  function bindViewport() {
    syncVisualViewport();
    window.addEventListener("resize", syncVisualViewport);
    window.addEventListener("orientationchange", function () {
      setTimeout(syncVisualViewport, 50);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", syncVisualViewport);
    }
  }

  function bindLinks() {
    document.addEventListener("click", function (event) {
      var link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
      if (!link) {
        return;
      }
      var href = link.getAttribute("href") || "";
      if (!isSafeHttpUrl(href)) {
        return;
      }
      if (link.id === "gift-tg" || link.id === "gift-max") {
        onClaimClick(
          {
            currentTarget: link,
            preventDefault: function () {
              event.preventDefault();
            }
          },
          activeDay
        );
        return;
      }
      if (!messengerKind) {
        return;
      }
      event.preventDefault();
      openExternalUrl(href);
    });
  }

  function scheduleMidnightRefresh() {
    if (midnightTimer) {
      clearTimeout(midnightTimer);
    }
    midnightTimer = setTimeout(function () {
      renderWindows();
      showHint("");
      scheduleMidnightRefresh();
    }, msUntilNextMoscowMidnight());
  }

  function paintSnow() {
    if (!els.snow || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    var html = "";
    for (var i = 0; i < 22; i += 1) {
      var left = ((i * 47) % 100) + (i % 5);
      var size = 3 + (i % 4);
      var delay = (i * 0.37) % 6;
      var duration = 8 + (i % 7);
      html +=
        '<span class="flake" style="left:' +
        left +
        "%;width:" +
        size +
        "px;height:" +
        size +
        "px;animation-delay:-" +
        delay +
        "s;animation-duration:" +
        duration +
        's"></span>';
    }
    els.snow.innerHTML = html;
  }

  function bindEvents() {
    if (els.soundToggle) {
      els.soundToggle.addEventListener("click", function () {
        setSoundEnabled(!soundEnabled());
      });
    }
    els.giftClose.addEventListener("click", closeGift);
    els.modal.addEventListener("click", function (event) {
      if (event.target && event.target.hasAttribute("data-close-modal")) {
        closeGift();
      }
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !els.modal.hidden) {
        closeGift();
      }
    });
    document.addEventListener("touchend", onAudioGesture, true);
    document.addEventListener("click", onAudioGesture, true);
    document.addEventListener("keydown", onAudioGesture, true);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        renderWindows();
        scheduleMidnightRefresh();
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

  function init() {
    cacheEls();
    detectMiniApp();
    bindViewport();
    paintSnow();
    if (isPreview()) {
      els.previewBanner.hidden = false;
      document.documentElement.classList.add("is-preview");
    }
    renderWindows();
    renderCount();
    syncSoundButton();
    showHint("");
    bindEvents();
    bindLinks();
    tryStartOnLoad();
    scheduleMidnightRefresh();
    notifyMessengerReady();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
