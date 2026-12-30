(function () {
  "use strict";

  var STORAGE_KEY = "leto.claimed.v1";
  var OPENED_KEY = "leto.opened.v1";
  var SOUND_KEY = "leto.sound.v1";
  var DAY_COUNT = 6;
  var audioCtx = null;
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
    { day: 1, x: 89, y: 215, w: 52, h: 52 },
    { day: 2, x: 279, y: 215, w: 52, h: 52 },
    { day: 3, x: 110, y: 122, w: 58, h: 58 },
    { day: 4, x: 250, y: 122, w: 58, h: 58 },
    { day: 5, x: 2, y: 188, w: 54, h: 52 },
    { day: 6, x: 252, y: 366, w: 54, h: 52 }
  ];
  var VIEW_W = 420;
  var VIEW_H = 460;
  var BOT_RE = /^[A-Za-z0-9_]{3,64}$/;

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
    return window.LETO_CONFIG || {};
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
      return { y: 2027, m: 5, d: 1 };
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
          return day >= 1 && day <= DAY_COUNT;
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
    els.claimedCount.textContent = "Забрано " + n + " из 6";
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
          return day >= 1 && day <= DAY_COUNT;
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

  function playChime() {
    if (!soundEnabled()) {
      return;
    }
    var ctx = unlockAudio();
    if (!ctx) {
      return;
    }
    var now = ctx.currentTime;
    var chirps = [
      { start: 0, from: 1800, to: 2400 },
      { start: 0.16, from: 2100, to: 1650 },
      { start: 0.34, from: 1900, to: 2500 }
    ];
    chirps.forEach(function (chirp) {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      var start = now + chirp.start;
      osc.type = "sine";
      osc.frequency.setValueAtTime(chirp.from, start);
      osc.frequency.exponentialRampToValueAtTime(chirp.to, start + 0.09);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.03, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    });
  }

  function playKnock() {
    if (!soundEnabled()) {
      return;
    }
    var ctx = unlockAudio();
    if (!ctx) {
      return;
    }
    var now = ctx.currentTime;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(148, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.11);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    var length = Math.floor(ctx.sampleRate * 0.07);
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.4);
    }
    var noise = ctx.createBufferSource();
    var filter = ctx.createBiquadFilter();
    var noiseGain = ctx.createGain();
    noise.buffer = buffer;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(380, now);
    noiseGain.gain.setValueAtTime(0.045, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
  }

  function burstSparks(button) {
    if (prefersReducedMotion()) {
      return;
    }
    var burst = document.createElement("span");
    burst.className = "spark-burst";
    burst.setAttribute("aria-hidden", "true");
    var spots = [
      [-22, -24],
      [20, -26],
      [-28, -8],
      [26, -10],
      [-14, -32],
      [12, -34],
      [-24, 12],
      [22, 14],
      [0, -38],
      [6, 18]
    ];
    spots.forEach(function (spot, index) {
      var spark = document.createElement("span");
      spark.className = index % 3 === 0 ? "spark spark-snow" : "spark";
      spark.style.setProperty("--dx", spot[0] + "px");
      spark.style.setProperty("--dy", spot[1] + "px");
      spark.style.animationDelay = index * 0.02 + "s";
      burst.appendChild(spark);
    });
    button.appendChild(burst);
    setTimeout(function () {
      if (burst.parentNode) {
        burst.parentNode.removeChild(burst);
      }
    }, 860);
  }

  function lockSvg() {
    return (
      '<svg class="lock" viewBox="0 0 16 16" aria-hidden="true">' +
      '<rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/>' +
      '<path d="M5.1 7V5.2a2.9 2.9 0 0 1 5.8 0V7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
      "</svg>"
    );
  }

  function nextLockedDay() {
    for (var day = 1; day <= DAY_COUNT; day += 1) {
      if (!isDayOpen(day)) {
        return day;
      }
    }
    return 0;
  }

  function defaultHint() {
    if (isPreview()) {
      return "Предпросмотр: нажмите любое окошко";
    }
    var day = nextLockedDay();
    if (!day) {
      return "Все окошки уже открыты";
    }
    return "Окошко " + day + " откроется " + formatOpenDate(day);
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
          ? "Окошко " + slot.day + " мая, открыто"
          : "Окошко " + slot.day + ", откроется " + formatOpenDate(slot.day)
      );
      placeWindow(btn, slot);

      var glow = document.createElement("span");
      glow.className = "window-glow";
      var left = document.createElement("span");
      left.className = "shutter shutter-l";
      var right = document.createElement("span");
      right.className = "shutter shutter-r";
      var face = document.createElement("span");
      face.className = "window-face";
      face.innerHTML =
        (open ? "" : lockSvg()) +
        '<span class="day-num">' +
        slot.day +
        "</span>" +
        (open ? "" : '<span class="open-when">' + formatOpenDate(slot.day) + "</span>");

      btn.appendChild(glow);
      btn.appendChild(left);
      btn.appendChild(right);
      btn.appendChild(face);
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
    burstSparks(button);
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
    return bot ? "https://max.ru/" + bot + "?start=leto" + day : "";
  }

  function openGift(day) {
    var gift = giftByDay(day);
    activeDay = day;
    lastFocus = document.activeElement;
    els.giftDay.textContent = day + " мая";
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
        var next = !soundEnabled();
        setSoundEnabled(next);
        if (next) {
          unlockAudio();
        }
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
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        renderWindows();
        scheduleMidnightRefresh();
      }
    });
  }

  function init() {
    cacheEls();
    detectMiniApp();
    bindViewport();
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
    scheduleMidnightRefresh();
    notifyMessengerReady();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
