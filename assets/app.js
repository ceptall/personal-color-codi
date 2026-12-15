/* =========================================================
   ceptall · 퍼스널 컬러 & 코디 — app
   분석은 전부 브라우저 안에서만 (사진 업로드/저장 없음)
   ========================================================= */
(function () {
  "use strict";

  var I18N = window.CeptallI18N;
  var COLORS = window.PC_COLORS;
  var TONES = window.PC_TONES;
  var THEMES = window.PC_THEMES;
  var SEASONS = window.PC_SEASONS;
  var CP = window.PC_COUPANG;
  var TONE_IDS = ["spring_light", "spring_bright", "summer_light", "summer_mute", "autumn_mute", "autumn_deep", "winter_bright", "winter_deep"];
  var SEASON_SKIN = { spring: "#F2C6A3", summer: "#F0D3CB", autumn: "#DFB088", winter: "#EACFC4" };
  var SITE = "https://ceptall.co.kr/personal-color/";

  var LANG = "ko";
  function t(k, v) { return I18N.t(k, v); }
  function nm(obj) { return (obj.n && (obj.n[LANG] || obj.n.en)) || ""; }

  var state = {
    tone: null,
    photo: null,        /* dataURL */
    metrics: null,
    confidence: null,
    color: null,
    source: "sample"
  };

  /* ---------------- ceptall 분석: 앱 전환 이벤트 ---------------- */
  function caTrack(kind, label) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "ceptall-track",
          target_type: kind,
          target: "personal-color-codi",
          label: String(label || "").slice(0, 80)
        }, "https://ceptall.co.kr");
      }
    } catch (e) {}
  }

  /* ---------------- color maths ---------------- */
  function hexToRgb(hex) {
    var h = hex.replace("#", "");
    if (h.length === 3) { h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; }
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  function srgbToLinear(c) {
    c = c / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function rgbToLab(r, g, b) {
    var R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
    var X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
    var Y = (0.2126 * R + 0.7152 * G + 0.0722 * B) / 1.00000;
    var Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
    function f(v) { return v > 0.008856 ? Math.pow(v, 1 / 3) : (7.787 * v + 16 / 116); }
    var fx = f(X), fy = f(Y), fz = f(Z);
    return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
  }
  function hexToLab(hex) { var c = hexToRgb(hex); return rgbToLab(c.r, c.g, c.b); }
  function labDist(p, q) {
    var dL = p.L - q.L, da = p.a - q.a, db = p.b - q.b;
    return Math.sqrt(dL * dL + da * da + db * db);
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* ---------------- image analysis ---------------- */
  function isSkin(r, g, b) {
    var y = 0.299 * r + 0.587 * g + 0.114 * b;
    if (y < 40 || y > 248) { return false; }
    var cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    var cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    if (cb < 74 || cb > 132 || cr < 132 || cr > 178) { return false; }
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx - mn < 10) { return false; }
    if (r < 60) { return false; }
    return true;
  }

  function analyzePixels(data, w, h) {
    var pts = [];
    var step = Math.max(1, Math.floor(Math.min(w, h) / 220));
    var i, x, y;
    for (y = 0; y < h; y += step) {
      for (x = 0; x < w; x += step) {
        i = (y * w + x) * 4;
        if (data[i + 3] < 200) { continue; }
        if (!isSkin(data[i], data[i + 1], data[i + 2])) { continue; }
        pts.push({ x: x, y: y, r: data[i], g: data[i + 1], b: data[i + 2] });
      }
    }
    if (pts.length < 40) { return null; }

    /* find the densest skin cluster, weighted toward the upper-centre (face) */
    var cells = 12, cw = w / cells, ch = h / cells, grid = [], k;
    for (k = 0; k < cells * cells; k++) { grid[k] = 0; }
    for (k = 0; k < pts.length; k++) {
      var gx = clamp(Math.floor(pts[k].x / cw), 0, cells - 1);
      var gy = clamp(Math.floor(pts[k].y / ch), 0, cells - 1);
      grid[gy * cells + gx] += 1;
    }
    var bestI = 0, bestScore = -1;
    for (k = 0; k < grid.length; k++) {
      var cx = (k % cells) + 0.5, cy = Math.floor(k / cells) + 0.5;
      var dx = (cx - cells / 2) / (cells / 2);
      var dy = (cy - cells * 0.42) / (cells / 2);
      var bias = 1.15 - 0.55 * (dx * dx + dy * dy);
      var score = grid[k] * Math.max(0.25, bias);
      if (score > bestScore) { bestScore = score; bestI = k; }
    }
    var bx = ((bestI % cells) + 0.5) * cw;
    var by = (Math.floor(bestI / cells) + 0.5) * ch;
    var radius = Math.max(w, h) * 0.16;

    var inner = [];
    for (k = 0; k < pts.length; k++) {
      var ddx = pts[k].x - bx, ddy = pts[k].y - by;
      if (ddx * ddx + ddy * ddy <= radius * radius) { inner.push(pts[k]); }
    }
    if (inner.length < 25) { inner = pts; }

    /* trim to the middle 60% of luminance, then take the median channel value */
    var lums = inner.map(function (p) { return 0.299 * p.r + 0.587 * p.g + 0.114 * p.b; });
    var sorted = lums.slice().sort(function (a, b) { return a - b; });
    var lo = sorted[Math.floor(sorted.length * 0.2)];
    var hi = sorted[Math.floor(sorted.length * 0.8)];
    var keep = [];
    for (k = 0; k < inner.length; k++) {
      if (lums[k] >= lo && lums[k] <= hi) { keep.push(inner[k]); }
    }
    if (keep.length < 15) { keep = inner; }
    function median(arr, prop) {
      var s = arr.map(function (p) { return p[prop]; }).sort(function (a, b) { return a - b; });
      return s[Math.floor(s.length / 2)];
    }
    var rgb = { r: median(keep, "r"), g: median(keep, "g"), b: median(keep, "b") };

    /* how consistent the patch is -> rough confidence */
    var mean = (rgb.r + rgb.g + rgb.b) / 3;
    var dev = 0;
    for (k = 0; k < keep.length; k++) {
      dev += Math.abs((keep[k].r + keep[k].g + keep[k].b) / 3 - mean);
    }
    dev = dev / keep.length;

    return { rgb: rgb, count: keep.length, dev: dev };
  }

  function diagnose(rgb, count, dev) {
    var lab = rgbToLab(rgb.r, rgb.g, rgb.b);
    var chroma = Math.sqrt(lab.a * lab.a + lab.b * lab.b);
    var warmthRaw = lab.b - 0.55 * lab.a;

    /* thresholds calibrated against photo skin in Lab: warm skin sits at b* 22~31,
       cool skin at b* 5~13; L* 65 splits light from deep */
    var warm = warmthRaw >= 12;
    var light = lab.L >= 65;
    var season = warm ? (light ? "spring" : "autumn") : (light ? "summer" : "winter");
    var family;
    if (season === "spring") { family = chroma >= 24 ? "bright" : "light"; }
    else if (season === "summer") { family = lab.L >= 76 ? "light" : "mute"; }
    else if (season === "autumn") { family = lab.L <= 60 ? "deep" : "mute"; }
    else { family = chroma >= 20 ? "bright" : "deep"; }

    var id = season + "_" + family;
    if (!TONES[id]) { id = season + "_" + (TONES[season + "_light"] ? "light" : "bright"); }
    if (!TONES[id]) { id = "summer_mute"; }

    var conf = Math.round(clamp(58 + Math.min(count, 200) / 12 + (1 - Math.min(dev, 22) / 22) * 22, 55, 96));
    var warmIndex = Math.round(clamp(50 + (warmthRaw - 12) * 3.5, 2, 98));

    return {
      tone: id,
      season: season,
      lab: lab,
      chroma: chroma,
      warmthRaw: warmthRaw,
      warmIndex: warmIndex,
      lightScore: clamp((lab.L - 45) / 40, 0, 1),
      warmScore: warmIndex / 100,
      chromaScore: clamp((chroma - 10) / 20, 0, 1),
      confidence: conf
    };
  }

  function handleFile(file) {
    if (!file) { return; }
    if (file.size > 10 * 1024 * 1024) { toast(t("error_big")); return; }
    var reader = new FileReader();
    reader.onerror = function () { toast(t("error_photo")); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { toast(t("error_photo")); };
      img.onload = function () {
        show("#screen-loading");
        setTimeout(function () { runAnalysis(img); }, 60);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function runAnalysis(img) {
    var MAX = 460;
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    if (!w || !h) { toast(t("error_photo")); show("#screen-intro"); return; }
    var scale = Math.min(1, MAX / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * scale));
    var ch = Math.max(1, Math.round(h * scale));
    var cv = document.createElement("canvas");
    cv.width = cw; cv.height = ch;
    var ctx = cv.getContext("2d", { willReadFrequently: true });
    if (!ctx) { toast(t("error_photo")); show("#screen-intro"); return; }
    ctx.drawImage(img, 0, 0, cw, ch);
    var data;
    try { data = ctx.getImageData(0, 0, cw, ch).data; } catch (e) { toast(t("error_photo")); show("#screen-intro"); return; }
    var res = analyzePixels(data, cw, ch);
    if (!res) {
      show("#screen-intro");
      toast(t("error_no_skin"));
      return;
    }
    var diag = diagnose(res.rgb, res.count, res.dev);
    state.metrics = diag;
    state.confidence = diag.confidence;
    state.source = "photo";
    /* downscale the photo we keep for the drape */
    var PW = 420;
    var ps = Math.min(1, PW / Math.max(w, h));
    var pc = document.createElement("canvas");
    pc.width = Math.round(w * ps); pc.height = Math.round(h * ps);
    pc.getContext("2d").drawImage(img, 0, 0, pc.width, pc.height);
    try { state.photo = pc.toDataURL("image/jpeg", 0.86); } catch (e) { state.photo = null; }
    openTone(diag.tone, "photo");
  }

  /* ---------------- coupang ---------------- */
  function coupangUrl(keyword, toneId, idx) {
    return "https://link.coupang.com/re/AFFSRP?lptag=" + CP.lptag +
      "&subid=" + CP.subid + "_" + toneId + "_" + idx +
      "&pageKey=" + encodeURIComponent(keyword);
  }

  /* ---------------- rendering ---------------- */
  function show(sel) {
    ["#screen-intro", "#screen-loading", "#screen-result"].forEach(function (id) {
      var el = document.querySelector(id);
      if (el) { el.classList.toggle("hidden", id !== sel); }
    });
    if (window.ceptallSyncHeight) { window.ceptallSyncHeight(); }
    setTimeout(function () { if (window.ceptallSyncHeight) { window.ceptallSyncHeight(); } }, 120);
  }

  function avatarSvg(season) {
    var skin = SEASON_SKIN[season] || "#F0D3CB";
    var hair = season === "summer" ? "#4B4E5A" : season === "winter" ? "#2A2A32" : season === "autumn" ? "#4A3426" : "#5C4030";
    return '' +
      '<svg viewBox="0 0 200 200" role="img" aria-label="sample">' +
      '<rect width="200" height="200" fill="#F5F7FB"/>' +
      '<circle cx="100" cy="104" r="52" fill="' + skin + '"/>' +
      '<path d="M48 104c0-34 23-58 52-58s52 24 52 58c0 6-1 12-3 18-3-26-19-38-49-38s-46 12-49 38c-2-6-3-12-3-18z" fill="' + hair + '"/>' +
      '<circle cx="82" cy="104" r="4.4" fill="#2B2B33"/>' +
      '<circle cx="118" cy="104" r="4.4" fill="#2B2B33"/>' +
      '<path d="M88 126c7 6 17 6 24 0" stroke="#B4553F" stroke-width="3.4" stroke-linecap="round" fill="none"/>' +
      '</svg>';
  }

  function setDrape(colorId) {
    var toneId = state.tone;
    var color = COLORS[colorId] || COLORS["lightgrey"];
    var stage = document.getElementById("stage");
    var shirt = document.getElementById("shirt-path");
    var badge = document.getElementById("stage-badge");
    stage.style.setProperty("--drape", color.hex);
    if (shirt) { shirt.setAttribute("fill", color.hex); }
    if (badge) { badge.textContent = nm(color); }
    state.color = colorId;
    var i;
    var sw = document.querySelectorAll(".swatch");
    for (i = 0; i < sw.length; i++) { sw[i].classList.toggle("is-on", sw[i].getAttribute("data-color") === colorId); }
    renderVerdict();
    if (window.ceptallSyncHeight) { window.ceptallSyncHeight(); }
  }
  function colorScore(colorId, toneId) {
    var tone = TONES[toneId];
    var lab = hexToLab(COLORS[colorId].hex);
    var dmin = Infinity, i;
    for (i = 0; i < tone.best.length; i++) { dmin = Math.min(dmin, labDist(lab, hexToLab(COLORS[tone.best[i]].hex))); }
    var dworst = Infinity;
    for (i = 0; i < tone.worst.length; i++) { dworst = Math.min(dworst, labDist(lab, hexToLab(COLORS[tone.worst[i]].hex))); }
    var s = 95 - dmin * 1.85;
    if (dworst < dmin) { s = Math.min(s, 46); }
    return Math.round(clamp(s, 18, 97));
  }

  function renderVerdict() {
    var el = document.getElementById("verdict");
    if (!el || !state.color) { return; }
    var score = colorScore(state.color, state.tone);
    var kind = score >= 75 ? "best" : score >= 55 ? "ok" : "bad";
    var label = kind === "best" ? t("verdict_best") : kind === "ok" ? t("verdict_ok") : t("verdict_bad");
    el.className = "verdict is-" + kind;
    el.innerHTML = '<span class="dot"></span><span>' + esc(nm(COLORS[state.color])) + " · " + esc(label) +
      '</span><span class="score">' + score + esc(t("score_unit")) + "</span>";
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function renderSamples() {
    var host = document.getElementById("sample-grid");
    if (!host) { return; }
    var list = [
      { tone: "spring_light", key: "sample_spring" },
      { tone: "summer_light", key: "sample_summer" },
      { tone: "autumn_mute", key: "sample_autumn" },
      { tone: "winter_bright", key: "sample_winter" }
    ];
    host.innerHTML = list.map(function (it) {
      var season = TONES[it.tone].season;
      return '<button type="button" class="sample-btn" data-tone="' + it.tone + '">' +
        '<span class="sw" style="background:' + SEASONS[season].hex + '"></span>' +
        "<span>" + esc(t(it.key)) + "</span></button>";
    }).join("");
    var btns = host.querySelectorAll(".sample-btn");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function () {
        state.photo = null;
        state.metrics = null;
        state.confidence = null;
        openTone(this.getAttribute("data-tone"), "sample");
      });
    }
  }

  function openTone(toneId, source) {
    if (!TONES[toneId]) { return; }
    state.tone = toneId;
    state.source = source || state.source;
    state.color = TONES[toneId].best[1] || TONES[toneId].best[0];
    show("#screen-result");
    renderAll();
    if (!state.trackedComplete) {
      state.trackedComplete = true;
      caTrack("app_complete", toneId + "/" + (source || state.source || ""));
    }
    var tone = TONES[toneId];
    document.documentElement.style.setProperty("--tone", SEASONS[tone.season].hex);
    document.documentElement.style.setProperty("--tone-ink", SEASONS[tone.season].ink || SEASONS[tone.season].hex);
    setTimeout(function () { setDrape(state.color); }, 30);
    try {
      var p = new URLSearchParams(location.search);
      if (p.get("tone") !== toneId) {
        p.set("tone", toneId);
        history.replaceState(history.state, "", location.pathname + "?" + p.toString());
      }
    } catch (e) { /* ignore */ }
  }

  function renderAll() {
    renderHead();
    renderStage();
    renderSwatches();
    renderMetrics();
    renderToneChips();
    renderPalettes();
    renderWhy();
    renderTips();
    renderOutfits();
    var se = SEASONS[TONES[state.tone].season];
    document.documentElement.style.setProperty("--tone", se.hex);
    document.documentElement.style.setProperty("--tone-ink", se.ink || se.hex);
    if (state.color) { setDrape(state.color); }
    if (window.ceptallSyncHeight) { window.ceptallSyncHeight(); }
    setTimeout(function () { if (window.ceptallSyncHeight) { window.ceptallSyncHeight(); } }, 200);
  }

  function renderHead() {
    var tone = TONES[state.tone];
    document.getElementById("tone-name").textContent = nm(tone);
    document.getElementById("tone-tag").textContent = tone.tag[LANG] || tone.tag.en;
    var conf = document.getElementById("confidence");
    if (state.source === "photo" && state.confidence) {
      conf.classList.remove("hidden");
      conf.innerHTML = esc(t("res_confidence")) + " <b>" + state.confidence + "%</b>";
    } else {
      conf.classList.add("hidden");
      conf.innerHTML = "";
    }
  }

  function renderStage() {
    var host = document.getElementById("stage-photo");
    if (state.photo) {
      host.innerHTML = '<img alt="" src="' + state.photo + '">';
    } else {
      host.innerHTML = avatarSvg(TONES[state.tone].season);
    }
  }

  function renderSwatches() {
    var host = document.getElementById("swatches");
    var tone = TONES[state.tone];
    var ids = tone.best.concat(tone.worst);
    host.innerHTML = ids.map(function (id) {
      var bad = tone.worst.indexOf(id) !== -1;
      return '<button type="button" class="swatch' + (bad ? " is-bad" : "") + '" data-color="' + id +
        '" style="background:' + COLORS[id].hex + '" title="' + esc(nm(COLORS[id])) + '" aria-label="' + esc(nm(COLORS[id])) + '"></button>';
    }).join("");
    var btns = host.querySelectorAll(".swatch");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function () { setDrape(this.getAttribute("data-color")); });
    }
  }

  function renderMetrics() {
    var host = document.getElementById("metrics");
    if (!host) { return; }
    if (!state.metrics) { host.classList.add("hidden"); host.innerHTML = ""; return; }
    host.classList.remove("hidden");
    var m = state.metrics;
    var lightPct = Math.round(clamp((m.lab.L - 45) / 40, 0, 1) * 100);
    var warmPct = Math.round(m.warmIndex);
    var chromaPct = Math.round(clamp(m.chroma / 34, 0, 1) * 100);
    host.innerHTML =
      '<div class="metric"><span class="l">' + esc(t("res_lightness")) + '</span><div class="bar"><i style="width:' + lightPct + '%"></i></div><b>' + Math.round(m.lab.L) + "</b></div>" +
      '<div class="metric wc"><span class="l">' + esc(t("res_warmth")) + '</span><div class="bar"><i style="margin-left:' + warmPct + '%"></i></div><b>' + (m.warmIndex >= 50 ? esc(t("res_warm")) : esc(t("res_cool"))) + "</b></div>" +
      '<div class="metric"><span class="l">' + esc(t("res_clarity")) + '</span><div class="bar"><i style="width:' + chromaPct + '%"></i></div><b>' + Math.round(m.chroma) + "</b></div>";
  }

  function renderToneChips() {
    var host = document.getElementById("tone-chips");
    host.innerHTML = TONE_IDS.map(function (id) {
      var season = TONES[id].season;
      return '<button type="button" class="tone-chip' + (id === state.tone ? " is-on" : "") + '" data-tone="' + id + '">' +
        '<span class="sw" style="background:' + SEASONS[season].hex + '"></span><span>' + esc(nm(TONES[id])) + "</span></button>";
    }).join("");
    var btns = host.querySelectorAll(".tone-chip");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function () { openTone(this.getAttribute("data-tone"), state.source); });
    }
  }

  function renderPalettes() {
    function fill(hostId, ids) {
      var host = document.getElementById(hostId);
      host.innerHTML = ids.map(function (id) {
        var c = COLORS[id];
        return '<button type="button" class="pal" data-color="' + id + '">' +
          '<span class="fill" style="background:' + c.hex + '"></span>' +
          '<span class="nm">' + esc(nm(c)) + "</span></button>";
      }).join("");
      var btns = host.querySelectorAll(".pal");
      for (var i = 0; i < btns.length; i++) {
        btns[i].addEventListener("click", function () {
          var id = this.getAttribute("data-color");
          setDrape(id);
          var stage = document.getElementById("stage");
          if (stage && stage.scrollIntoView) { stage.scrollIntoView({ behavior: "smooth", block: "center" }); }
        });
      }
    }
    fill("pal-best", TONES[state.tone].best);
    fill("pal-worst", TONES[state.tone].worst);
  }

  function renderWhy() {
    var host = document.getElementById("why");
    var tone = TONES[state.tone];
    var m = state.metrics;
    var items = [];
    if (m) {
      items.push(t(m.lightScore >= 0.5 ? "why_light_hi" : "why_light_lo", { v: Math.round(m.lab.L) }));
      items.push(t(m.warmScore >= 0.5 ? "why_warm" : "why_cool", { v: m.warmIndex }));
      items.push(t(m.chromaScore >= 0.5 ? "why_chroma_hi" : "why_chroma_lo", { v: Math.round(m.chroma) }));
    } else {
      items.push(t("why_sample_1"));
    }
    items.push(t("season_note_" + tone.season));
    host.innerHTML = items.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("");
  }

  function renderTips() {
    var host = document.getElementById("tips");
    var season = TONES[state.tone].season;
    var rows = [
      ["tip_hair", "tip_" + season + "_hair"],
      ["tip_makeup", "tip_" + season + "_makeup"],
      ["tip_metal", "tip_" + season + "_metal"]
    ];
    host.innerHTML = rows.map(function (r) {
      return '<div class="tip"><b>' + esc(t(r[0])) + "</b><p>" + esc(t(r[1])) + "</p></div>";
    }).join("");
  }

  function renderOutfits() {
    var host = document.getElementById("outfits");
    var tone = TONES[state.tone];
    host.innerHTML = tone.sets.map(function (themeId, si) {
      var theme = THEMES[themeId];
      var items = theme.slots.map(function (slot, i) {
        var colorId = slot.c || tone.best[i % tone.best.length];
        var color = COLORS[colorId];
        var cat = nm(slot);
        var cname = nm(color);
        var kw = slot.c ? slot.kw : color.n.ko + " " + slot.kw;
        var itemName = slot.c ? cat : t("item_name", { c: cname, cat: cat });
        return '<div class="item">' +
          '<button type="button" class="chip" data-color="' + colorId + '" style="background:' + color.hex + '" aria-label="' + esc(nm(color)) + '"></button>' +
          '<span class="txt"><b>' + esc(itemName) + "</b></span>" +
          '<a class="buy" data-track="' + state.tone + "_s" + (si + 1) + "i" + (i + 1) + '" href="' + coupangUrl(kw, state.tone, si + "_" + i) + '" target="_blank" rel="noopener noreferrer sponsored">' +
          esc(t("buy_btn")) +
          '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg></a>' +
          "</div>";
      }).join("");
      return '<article class="set">' +
        '<div class="set-head"><span class="set-num">' + (si + 1 < 10 ? "0" : "") + (si + 1) + "</span>" +
        "<div><b>" + esc(nm(theme)) + "</b><p>" + esc(theme.d[LANG] || theme.d.en) + "</p></div></div>" +
        '<div class="items">' + items + "</div></article>";
    }).join("");
    var chips = host.querySelectorAll(".chip");
    var buys = host.querySelectorAll("a.buy");
    for (var b = 0; b < buys.length; b++) {
      buys[b].addEventListener("click", function () {
        caTrack("app_affiliate_click", this.getAttribute("data-track") || state.tone);
      });
    }
    for (var i = 0; i < chips.length; i++) {
      chips[i].addEventListener("click", function () {
        setDrape(this.getAttribute("data-color"));
        var stage = document.getElementById("stage");
        if (stage && stage.scrollIntoView) { stage.scrollIntoView({ behavior: "smooth", block: "center" }); }
      });
    }
  }

  /* ---------------- result card ---------------- */
  function drawCard() {
    var cv = document.getElementById("card-canvas");
    var ctx = cv.getContext("2d");
    var W = cv.width, H = cv.height;
    var tone = TONES[state.tone];
    var season = SEASONS[tone.season];

    var g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#f7f9fd");
    g.addColorStop(1, "#eef3fb");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.beginPath(); ctx.arc(W * 0.88, H * 0.1, 260, 0, Math.PI * 2); ctx.fillStyle = season.hex; ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.06, H * 0.92, 220, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    var FONT = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    ctx.textAlign = "left";
    ctx.fillStyle = "#8b93a3";
    ctx.font = "700 20px " + FONT;
    ctx.fillText("ceptall · COLOR & OOTD", 70, 92);

    ctx.fillStyle = "#17202e";
    ctx.font = "800 62px " + FONT;
    ctx.fillText(nm(tone), 70, 190);

    ctx.fillStyle = season.hex;
    ctx.font = "800 24px " + FONT;
    ctx.fillText(nm(season).toUpperCase(), 70, 230);

    ctx.fillStyle = "#46536b";
    ctx.font = "500 23px " + FONT;
    wrapText(ctx, tone.tag[LANG] || tone.tag.en, 70, 286, W - 140, 34);

    /* palette */
    var y = 400;
    ctx.fillStyle = "#8b93a3";
    ctx.font = "800 20px " + FONT;
    ctx.fillText(t("palette_best").toUpperCase(), 70, y);
    y += 26;
    var bw = (W - 140 - 5 * 14) / 6;
    for (var i = 0; i < tone.best.length; i++) {
      var c = COLORS[tone.best[i]];
      roundRect(ctx, 70 + i * (bw + 14), y, bw, bw, 22);
      ctx.fillStyle = c.hex; ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.08)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = "#46536b";
      ctx.font = "700 15px " + FONT;
      wrapText(ctx, nm(c), 70 + i * (bw + 14), y + bw + 30, bw + 6, 20);
    }
    y = y + bw + 96;

    ctx.fillStyle = "#8b93a3";
    ctx.font = "800 20px " + FONT;
    ctx.fillText(t("palette_worst").toUpperCase(), 70, y);
    y += 24;
    for (var j = 0; j < tone.worst.length; j++) {
      var w2 = COLORS[tone.worst[j]];
      roundRect(ctx, 70 + j * 120, y, 74, 74, 18);
      ctx.fillStyle = w2.hex; ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.08)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = "#46536b";
      ctx.font = "700 15px " + FONT;
      wrapText(ctx, nm(w2), 70 + j * 120, y + 100, 100, 19);
    }

    /* outfit keywords */
    var theme = THEMES[tone.sets[0]];
    ctx.fillStyle = "#17202e";
    ctx.font = "800 26px " + FONT;
    ctx.fillText(nm(theme), 70, H - 210);
    ctx.fillStyle = "#626b7d";
    ctx.font = "500 20px " + FONT;
    var line = theme.slots.map(function (sl, k) {
      var cid = sl.c || tone.best[k];
      return sl.c ? nm(sl) : t("item_name", { c: nm(COLORS[cid]), cat: nm(sl) });
    }).join(" · ");
    wrapText(ctx, line, 70, H - 176, W - 140, 30);

    ctx.fillStyle = "#17202e";
    ctx.font = "800 22px " + FONT;
    ctx.fillText("ceptall.co.kr/personal-color", 70, H - 74);
    ctx.fillStyle = "#8b93a3";
    ctx.font = "500 17px " + FONT;
    var d = new Date();
    var stamp = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    ctx.fillText((state.photo ? "photo stays on your device · " : "") + stamp, 70, H - 44);

    return cv;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapText(ctx, text, x, y, maxW, lh) {
    var words = String(text).split(" ");
    var line = "";
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + " " + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y);
        line = words[i];
        y += lh;
      } else {
        line = test;
      }
    }
    if (line) { ctx.fillText(line, x, y); }
    return y;
  }

  function saveCard() {
    var cv = drawCard();
    cv.toBlob(function (blob) {
      if (!blob) { toast(t("error_photo")); return; }
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "ceptall-personal-color-" + state.tone + ".png";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }, "image/png");
  }

  function shareResult() {
    var url = SITE + "?tone=" + encodeURIComponent(state.tone) + "&lang=" + LANG;
    var text = nm(TONES[state.tone]) + " · " + (TONES[state.tone].tag[LANG] || "");
    if (navigator.share) {
      navigator.share({ title: t("brand"), text: text, url: url }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast(t("share_copied")); }, function () { legacyCopy(url); });
    } else {
      legacyCopy(url);
    }
  }
  function legacyCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast(t("share_copied")); } catch (e) { toast(text); }
    document.body.removeChild(ta);
  }

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  /* ---------------- boot ---------------- */
  function boot() {
    LANG = I18N.init({ mount: "#lang-slot" }) || "ko";
    renderSamples();

    I18N.onChange(function (lang) {
      LANG = lang;
      renderSamples();
      if (state.tone && !document.getElementById("screen-result").classList.contains("hidden")) {
        renderAll();
      } else if (window.ceptallSyncHeight) {
        window.ceptallSyncHeight();
      }
    });

    var input = document.getElementById("file-input");
    if (input) {
      input.addEventListener("change", function () {
        if (this.files && this.files[0]) { handleFile(this.files[0]); }
        this.value = "";
      });
    }
    var zone = document.getElementById("drop-zone");
    if (zone) {
      zone.addEventListener("dragover", function (e) { e.preventDefault(); zone.classList.add("is-drag"); });
      zone.addEventListener("dragleave", function () { zone.classList.remove("is-drag"); });
      zone.addEventListener("drop", function (e) {
        e.preventDefault();
        zone.classList.remove("is-drag");
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) { handleFile(e.dataTransfer.files[0]); }
      });
    }
    document.getElementById("save-btn").addEventListener("click", saveCard);
    document.getElementById("share-btn").addEventListener("click", shareResult);
    document.getElementById("again-btn").addEventListener("click", function () {
      state.tone = null; state.photo = null; state.metrics = null; state.confidence = null; state.color = null;
      try {
        var q = new URLSearchParams(location.search);
        q.delete("tone");
        history.replaceState(history.state, "", location.pathname + (q.toString() ? "?" + q.toString() : ""));
      } catch (e) { /* ignore */ }
      show("#screen-intro");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    /* open a shared tone directly (?tone=spring_light) */
    var toneParam = null;
    try { toneParam = new URLSearchParams(location.search).get("tone"); } catch (e) { /* ignore */ }
    if (toneParam && TONES[toneParam]) {
      state.source = "sample";
      openTone(toneParam, "sample");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
