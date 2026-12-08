(() => {
  "use strict";

  const PALETTE = [
    [56, 189, 248],   // sky
    [34, 197, 94],    // emerald
    [244, 114, 182],  // pink
    [168, 85, 247],   // purple
    [251, 146, 60],   // orange
    [45, 212, 191],   // teal
    [250, 204, 21],   // yellow
    [248, 113, 113],  // red
  ];

  const SYNONYMS = {
    person: ["person", "man", "woman", "boy", "girl", "child", "people", "human", "pedestrian", "driver", "worker"],
    man: ["man", "person", "guy", "male"],
    woman: ["woman", "person", "lady", "female"],
    dog: ["dog", "puppy", "hound", "canine"],
    cat: ["cat", "kitten", "feline"],
    bicycle: ["bicycle", "bike", "cycle"],
    bike: ["bicycle", "bike", "motorcycle"],
    car: ["car", "sedan", "suv", "vehicle", "automobile", "hatchback"],
    truck: ["truck", "pickup", "van", "lorry"],
    phone: ["phone", "smartphone", "cellphone", "mobile"],
    mug: ["mug", "cup", "coffee"],
    package: ["package", "box", "parcel", "cardboard"],
    "stop sign": ["stop sign", "stop"],
  };

  const els = {
    stage: document.getElementById("stage"),
    video: document.getElementById("videoEl"),
    photo: document.getElementById("photoEl"),
    canvas: document.getElementById("overlayCanvas"),
    emptyState: document.getElementById("emptyState"),
    toast: document.getElementById("toast"),

    statusDot: document.getElementById("statusDot"),
    statusText: document.getElementById("statusText"),
    hudBackendSelect: document.getElementById("hudBackendSelect"),
    presetButtons: document.getElementById("presetButtons"),
    streamFps: document.getElementById("streamFps"),
    rttMs: document.getElementById("rttMs"),
    objCount: document.getElementById("objCount"),
    relCount: document.getElementById("relCount"),
    txtCount: document.getElementById("txtCount"),

    heroStartBtn: document.getElementById("heroStartBtn"),
    heroPhotoBtn: document.getElementById("heroPhotoBtn"),
    heroSettingsBtn: document.getElementById("heroSettingsBtn"),
    toggleCamBtn: document.getElementById("toggleCamBtn"),
    flipCamBtn: document.getElementById("flipCamBtn"),
    quickWatchBtn: document.getElementById("quickWatchBtn"),
    quickRelatedBtn: document.getElementById("quickRelatedBtn"),
    quickFastWatchBtn: document.getElementById("quickFastWatchBtn"),
    watchBar: document.getElementById("watchBar"),
    quickWatchInput: document.getElementById("quickWatchInput"),
    quickSceneBtn: document.getElementById("quickSceneBtn"),
    quickReasonBtn: document.getElementById("quickReasonBtn"),
    quickRelsBtn: document.getElementById("quickRelsBtn"),
    quickMasksBtn: document.getElementById("quickMasksBtn"),
    quickOcrBtn: document.getElementById("quickOcrBtn"),
    freezeBtn: document.getElementById("freezeBtn"),
    photoBtn: document.getElementById("photoBtn"),
    fileInput: document.getElementById("fileInput"),
    sceneBar: document.getElementById("sceneBar"),

    drawer: document.getElementById("drawer"),
    openDrawerBtn: document.getElementById("openDrawerBtn"),
    closeDrawerBtn: document.getElementById("closeDrawerBtn"),

    backendInput: document.getElementById("backendInput"),
    testBackendBtn: document.getElementById("testBackendBtn"),
    backendDetail: document.getElementById("backendDetail"),

    optScene: document.getElementById("optScene"),
    optReasoning: document.getElementById("optReasoning"),
    optDrawRels: document.getElementById("optDrawRels"),
    optShowAttrs: document.getElementById("optShowAttrs"),
    maxTokRange: document.getElementById("maxTokRange"),
    maxTokVal: document.getElementById("maxTokVal"),
    langSelect: document.getElementById("langSelect"),

    watchPresets: document.getElementById("watchPresets"),
    labelsInput: document.getElementById("labelsInput"),
    optLabels: document.getElementById("optLabels"),
    optFilterLabels: document.getElementById("optFilterLabels"),
    optIncludeRelated: document.getElementById("optIncludeRelated"),
    cameraSelect: document.getElementById("cameraSelect"),
    maxSideRange: document.getElementById("maxSideRange"),
    maxSideVal: document.getElementById("maxSideVal"),
    qualityRange: document.getElementById("qualityRange"),
    qualityVal: document.getElementById("qualityVal"),
    inFlightRange: document.getElementById("inFlightRange"),
    inFlightVal: document.getElementById("inFlightVal"),
    confRange: document.getElementById("confRange"),
    confVal: document.getElementById("confVal"),
    textConfRange: document.getElementById("textConfRange"),
    textConfVal: document.getElementById("textConfVal"),

    optMasks: document.getElementById("optMasks"),
    optOcr: document.getElementById("optOcr"),
    optDrawBoxes: document.getElementById("optDrawBoxes"),
    optDrawMasks: document.getElementById("optDrawMasks"),
    optMirror: document.getElementById("optMirror"),
    optCover: document.getElementById("optCover"),

    tDet: document.getElementById("tDet"),
    tMask: document.getElementById("tMask"),
    tScene: document.getElementById("tScene"),
    tTokSec: document.getElementById("tTokSec"),
    tOcr: document.getElementById("tOcr"),
    tServerFps: document.getElementById("tServerFps"),
    detList: document.getElementById("detList"),
  };

  const ctx = els.canvas.getContext("2d");
  const captureCanvas = document.createElement("canvas");
  const captureCtx = captureCanvas.getContext("2d", { willReadFrequently: false });
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = 16;
  maskCanvas.height = 16;
  const maskCtx = maskCanvas.getContext("2d");

  const state = {
    stream: null,
    streaming: false,
    photoMode: false,
    frozen: false,
    facingMode: "environment",
    selectedDeviceId: "",
    backendUrl: "",
    allowCustomBackend: true,
    presets: [],
    classifierEnabled: false,

    includeScene: true,
    includeReasoning: true,
    drawRelations: true,
    showAttributes: true,
    maxSceneTokens: 360,
    language: "en",

    maxSide: 512,
    jpegQuality: 0.80,
    maxInFlight: 1,
    includeMasks: true,
    includeOcr: false,
    includeLabels: true,
    filterLabelsOnly: false,
    includeRelated: true,
    watchLabels: "person, dog, car, bicycle, stop sign",
    drawBoxes: true,
    drawMasks: true,
    mirror: false,
    cover: false,
    conf: 0.25,
    textConf: 0.30,

    inFlight: 0,
    seq: 0,
    lastAppliedSeq: 0,
    latestVision: null,
    latestRttMs: 0,
    fpsTimestamps: [],
    lastPhotoBlob: null,
    toastTimer: null,
    cameraId: "device-" + Math.random().toString(36).slice(2, 6),
  };

  function escHtml(s) {
    return String(s ?? "").replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[ch]));
  }

  function showToast(msg, ms = 4200) {
    els.toast.textContent = msg;
    els.toast.classList.add("show");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => els.toast.classList.remove("show"), ms);
  }

  function parseWatchTerms() {
    return (state.watchLabels || "")
      .replace(/\n/g, ",")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  function normalizeWord(w) {
    w = w.trim().toLowerCase();
    if (w.length > 3 && w.endsWith("ies")) return w.slice(0, -3) + "y";
    if (w.length > 3 && w.endsWith("es") && !w.endsWith("ses")) return w.slice(0, -2);
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
    return w;
  }

  function matchWatchTerm(obj, terms) {
    if (!terms.length) return null;
    const parts = [obj.name || "", obj.label || "", obj.position || ""];
    if (obj.description && typeof obj.description === "object") {
      for (const [k, v] of Object.entries(obj.description)) {
        parts.push(String(k), String(v));
      }
    }
    const hay = parts.join(" ").toLowerCase();
    for (const term of terms) {
      // Direct phrase or synonym hit
      const alts = SYNONYMS[term] || [term];
      for (const alt of alts) {
        if (hay.includes(alt)) return term;
      }
      // Multi-word attribute+noun match (e.g. "red bicycle", "beige jacket")
      const words = term.split(/\s+/).filter(Boolean);
      if (words.length >= 1) {
        const allOk = words.every((w) => {
          const nw = normalizeWord(w);
          const wAlts = SYNONYMS[w] || SYNONYMS[nw] || [w, nw];
          return wAlts.some((a) => hay.includes(a));
        });
        if (allOk) return term;
      }
    }
    return null;
  }

  // Returns { watchActive, matchedIds, relatedIds, visibleObjs, visibleRels }
  function computeWatchFilter(vision) {
    const objects = Array.isArray(vision?.objects) ? vision.objects : [];
    const relations = Array.isArray(vision?.relations) ? vision.relations : [];
    const watchTerms = parseWatchTerms();
    const watchActive = state.filterLabelsOnly;

    const matchedIds = new Set();
    for (const o of objects) {
      if (watchTerms.length > 0 && matchWatchTerm(o, watchTerms)) {
        matchedIds.add(o.id);
      }
    }

    if (!watchActive) {
      return { watchActive: false, matchedIds, relatedIds: new Set(), visibleObjs: objects, visibleRels: relations };
    }

    // In fast SigLIP2 fallback mode (Scene OFF), server already filtered objects to the watch list
    if (!state.includeScene) {
      const ids = new Set(objects.map((o) => o.id));
      return { watchActive: true, matchedIds: ids, relatedIds: new Set(), visibleObjs: objects, visibleRels: [] };
    }

    const relatedIds = new Set();
    const visibleRels = [];
    for (const r of relations) {
      const sHit = matchedIds.has(r.subject);
      const oHit = matchedIds.has(r.object);
      if (sHit && oHit) {
        visibleRels.push(r);
      } else if (state.includeRelated && (sHit || oHit)) {
        visibleRels.push(r);
        if (!sHit) relatedIds.add(r.subject);
        if (!oHit) relatedIds.add(r.object);
      }
    }

    const visibleObjs = objects.filter((o) => matchedIds.has(o.id) || relatedIds.has(o.id));
    return { watchActive: true, matchedIds, relatedIds, visibleObjs, visibleRels };
  }

  function loadSavedSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem("mirage_viewer_v3") || "{}");
      if (saved.backendUrl) state.backendUrl = saved.backendUrl;
      if (typeof saved.includeScene === "boolean") state.includeScene = saved.includeScene;
      if (typeof saved.includeReasoning === "boolean") state.includeReasoning = saved.includeReasoning;
      if (typeof saved.drawRelations === "boolean") state.drawRelations = saved.drawRelations;
      if (typeof saved.showAttributes === "boolean") state.showAttributes = saved.showAttributes;
      if (typeof saved.maxSceneTokens === "number") state.maxSceneTokens = saved.maxSceneTokens;
      if (typeof saved.language === "string") state.language = saved.language;
      if (typeof saved.maxSide === "number") state.maxSide = saved.maxSide;
      if (typeof saved.jpegQuality === "number") state.jpegQuality = saved.jpegQuality;
      if (typeof saved.maxInFlight === "number") state.maxInFlight = saved.maxInFlight;
      if (typeof saved.includeMasks === "boolean") state.includeMasks = saved.includeMasks;
      if (typeof saved.includeOcr === "boolean") state.includeOcr = saved.includeOcr;
      if (typeof saved.includeLabels === "boolean") state.includeLabels = saved.includeLabels;
      if (typeof saved.filterLabelsOnly === "boolean") state.filterLabelsOnly = saved.filterLabelsOnly;
      if (typeof saved.includeRelated === "boolean") state.includeRelated = saved.includeRelated;
      if (typeof saved.watchLabels === "string") state.watchLabels = saved.watchLabels;
      if (typeof saved.conf === "number") state.conf = saved.conf;
      if (typeof saved.textConf === "number") state.textConf = saved.textConf;
    } catch (_) {}
  }

  function saveSettings() {
    try {
      localStorage.setItem("mirage_viewer_v3", JSON.stringify({
        backendUrl: state.backendUrl,
        includeScene: state.includeScene,
        includeReasoning: state.includeReasoning,
        drawRelations: state.drawRelations,
        showAttributes: state.showAttributes,
        maxSceneTokens: state.maxSceneTokens,
        language: state.language,
        maxSide: state.maxSide,
        jpegQuality: state.jpegQuality,
        maxInFlight: state.maxInFlight,
        includeMasks: state.includeMasks,
        includeOcr: state.includeOcr,
        includeLabels: state.includeLabels,
        filterLabelsOnly: state.filterLabelsOnly,
        includeRelated: state.includeRelated,
        watchLabels: state.watchLabels,
        conf: state.conf,
        textConf: state.textConf,
      }));
    } catch (_) {}
  }

  function syncControlsFromState() {
    els.backendInput.value = state.backendUrl;
    els.backendInput.disabled = !state.allowCustomBackend;

    els.optScene.checked = state.includeScene;
    els.optReasoning.checked = state.includeReasoning;
    els.optDrawRels.checked = state.drawRelations;
    els.optShowAttrs.checked = state.showAttributes;
    els.maxTokRange.value = String(state.maxSceneTokens);
    els.maxTokVal.textContent = String(state.maxSceneTokens);
    els.langSelect.value = state.language;

    els.maxSideRange.value = String(state.maxSide);
    els.maxSideVal.textContent = `${state.maxSide} px`;
    els.qualityRange.value = state.jpegQuality.toFixed(2);
    els.qualityVal.textContent = state.jpegQuality.toFixed(2);
    els.inFlightRange.value = String(state.maxInFlight);
    els.inFlightVal.textContent = String(state.maxInFlight);
    els.confRange.value = state.conf.toFixed(2);
    els.confVal.textContent = state.conf.toFixed(2);
    els.textConfRange.value = state.textConf.toFixed(2);
    els.textConfVal.textContent = state.textConf.toFixed(2);

    els.optMasks.checked = state.includeMasks;
    els.optOcr.checked = state.includeOcr;
    els.optLabels.checked = state.includeLabels;
    els.optFilterLabels.checked = state.filterLabelsOnly;
    els.optIncludeRelated.checked = state.includeRelated;
    if (document.activeElement !== els.labelsInput) els.labelsInput.value = state.watchLabels;
    if (document.activeElement !== els.quickWatchInput) els.quickWatchInput.value = state.watchLabels;
    els.optDrawBoxes.checked = state.drawBoxes;
    els.optDrawMasks.checked = state.drawMasks;
    els.optMirror.checked = state.mirror;
    els.optCover.checked = state.cover;

    els.watchBar.style.display = state.filterLabelsOnly ? "flex" : "none";
    els.quickWatchBtn.classList.toggle("watch-active", state.filterLabelsOnly);
    els.quickWatchBtn.textContent = state.filterLabelsOnly ? "Watch: ON" : "Watch List";
    els.quickRelatedBtn.classList.toggle("active", state.includeRelated && state.includeScene);
    els.quickRelatedBtn.disabled = !state.includeScene;
    els.quickFastWatchBtn.classList.toggle("active", !state.includeScene);
    els.quickFastWatchBtn.disabled = false;

    els.quickSceneBtn.classList.toggle("active", state.includeScene);
    els.quickReasonBtn.classList.toggle("active", state.includeScene && state.includeReasoning);
    els.quickReasonBtn.disabled = !state.includeScene;
    els.quickRelsBtn.classList.toggle("active", state.drawRelations);
    els.quickMasksBtn.classList.toggle("active", state.includeMasks);
    els.quickOcrBtn.classList.toggle("active", state.includeOcr);
    els.freezeBtn.classList.toggle("active", state.frozen);
    els.freezeBtn.textContent = state.frozen ? "Resume" : "Freeze";

    els.video.classList.toggle("mirror", state.mirror);
    els.photo.classList.toggle("mirror", state.mirror);
    const fit = state.cover ? "cover" : "contain";
    els.video.style.objectFit = fit;
    els.photo.style.objectFit = fit;
  }

  function renderBackendPresets() {
    const presets = state.presets || [];
    els.hudBackendSelect.innerHTML = "";
    let matched = false;
    presets.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.url;
      opt.textContent = p.name;
      if (p.url === state.backendUrl) {
        opt.selected = true;
        matched = true;
      }
      els.hudBackendSelect.appendChild(opt);
    });
    if (!matched && state.backendUrl) {
      const opt = document.createElement("option");
      opt.value = state.backendUrl;
      opt.textContent = "Custom";
      opt.selected = true;
      els.hudBackendSelect.appendChild(opt);
    }
    els.hudBackendSelect.disabled = !state.allowCustomBackend;

    els.presetButtons.innerHTML = "";
    presets.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn small" + (p.url === state.backendUrl ? " active" : "");
      btn.textContent = p.name;
      btn.addEventListener("click", () => selectBackendUrl(p.url));
      els.presetButtons.appendChild(btn);
    });
  }

  async function selectBackendUrl(url) {
    state.backendUrl = (url || "").trim().replace(/\/+$/, "");
    state.fpsTimestamps = [];
    saveSettings();
    syncControlsFromState();
    renderBackendPresets();
    await checkBackendHealth();
    reRunPhotoIfActive();
  }

  async function initConfig() {
    loadSavedSettings();
    try {
      const resp = await fetch("/api/config", { cache: "no-store" });
      if (resp.ok) {
        const cfg = await resp.json();
        state.allowCustomBackend = cfg.allow_custom_backend !== false;
        state.presets = Array.isArray(cfg.presets) ? cfg.presets : [];
        state.classifierEnabled = Boolean(cfg.classifier_enabled);
        if (!state.backendUrl || !state.allowCustomBackend) {
          state.backendUrl = cfg.default_backend || "";
        }
      }
    } catch (_) {}
    syncControlsFromState();
    renderBackendPresets();
    await checkBackendHealth();
  }

  function backendHeaders() {
    const h = {};
    if (state.allowCustomBackend && state.backendUrl.trim()) {
      h["X-Mirage-Backend"] = state.backendUrl.trim();
    }
    return h;
  }

  async function checkBackendHealth() {
    els.statusDot.className = "dot busy";
    els.statusText.textContent = "Connecting…";
    try {
      const resp = await fetch("/api/health", { headers: backendHeaders(), cache: "no-store" });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && (data.status === "ok" || data.mirage?.enabled)) {
        els.statusDot.className = "dot ok";
        els.statusText.textContent = "Helios Mirage";
        els.backendDetail.textContent = "Connected (GPU Scene Graph)";
        return true;
      }
      els.statusDot.className = "dot err";
      els.statusText.textContent = "Backend Error";
      els.backendDetail.textContent = data.error || `HTTP ${resp.status}`;
      return false;
    } catch (err) {
      els.statusDot.className = "dot err";
      els.statusText.textContent = "Offline";
      els.backendDetail.textContent = String(err.message || err);
      return false;
    }
  }

  async function populateCameraList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === "videoinput");
      const current = state.selectedDeviceId;
      els.cameraSelect.innerHTML = '<option value="">Default (Auto)</option>';
      cams.forEach((cam, idx) => {
        const opt = document.createElement("option");
        opt.value = cam.deviceId;
        opt.textContent = cam.label || `Camera ${idx + 1}`;
        if (cam.deviceId === current) opt.selected = true;
        els.cameraSelect.appendChild(opt);
      });
    } catch (_) {}
  }

  function stopCamera() {
    state.streaming = false;
    state.frozen = false;
    if (state.stream) {
      state.stream.getTracks().forEach((t) => t.stop());
      state.stream = null;
    }
    els.video.srcObject = null;
    els.toggleCamBtn.textContent = "Start Camera";
    els.toggleCamBtn.classList.remove("danger");
    els.toggleCamBtn.classList.add("primary");
    if (!state.photoMode) {
      els.emptyState.classList.remove("hidden");
    }
    syncControlsFromState();
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Camera API unavailable. Open over HTTPS (https://<host>:8443).");
      return;
    }

    stopCamera();
    state.photoMode = false;
    els.photo.style.display = "none";
    els.video.style.display = "block";

    const videoConstraints = {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    };
    if (state.selectedDeviceId) {
      videoConstraints.deviceId = { exact: state.selectedDeviceId };
    } else {
      videoConstraints.facingMode = { ideal: state.facingMode };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      state.stream = stream;
      els.video.srcObject = stream;
      await els.video.play();

      const track = stream.getVideoTracks()[0];
      const settings = track && track.getSettings ? track.getSettings() : {};
      if (settings.facingMode === "user") state.mirror = true;
      else if (settings.facingMode === "environment") state.mirror = false;

      state.streaming = true;
      state.latestVision = null;
      state.fpsTimestamps = [];
      els.emptyState.classList.add("hidden");
      els.toggleCamBtn.textContent = "Stop Camera";
      els.toggleCamBtn.classList.remove("primary");
      els.toggleCamBtn.classList.add("danger");
      syncControlsFromState();
      await populateCameraList();
      pumpInference();
    } catch (err) {
      showToast(`Camera error: ${err.name || ""} ${err.message || err}`);
      stopCamera();
    }
  }

  function resizeOverlayCanvas() {
    const rect = els.stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (els.canvas.width !== w || els.canvas.height !== h) {
      els.canvas.width = w;
      els.canvas.height = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { viewW: rect.width, viewH: rect.height };
  }

  function getRenderedMediaRect(viewW, viewH) {
    let mediaW = 0, mediaH = 0;
    if (state.photoMode) {
      mediaW = els.photo.naturalWidth || 0;
      mediaH = els.photo.naturalHeight || 0;
    } else {
      mediaW = els.video.videoWidth || 0;
      mediaH = els.video.videoHeight || 0;
    }
    if (!mediaW || !mediaH) return null;

    const scale = state.cover
      ? Math.max(viewW / mediaW, viewH / mediaH)
      : Math.min(viewW / mediaW, viewH / mediaH);
    const drawW = mediaW * scale;
    const drawH = mediaH * scale;
    return { x: (viewW - drawW) * 0.5, y: (viewH - drawH) * 0.5, w: drawW, h: drawH, mediaW, mediaH };
  }

  function flattenMask16x16(mask) {
    if (!mask) return null;
    if (Array.isArray(mask) && mask.length === 256 && typeof mask[0] === "number") return mask;
    if (Array.isArray(mask) && mask.length === 16 && Array.isArray(mask[0])) {
      const flat = new Array(256);
      for (let r = 0; r < 16; r++) {
        for (let c = 0; c < 16; c++) flat[r * 16 + c] = mask[r][c] ? 1 : 0;
      }
      return flat;
    }
    return null;
  }

  function drawMaskOverlay(flatMask, rgb, bx, by, bw, bh) {
    if (!flatMask || bw < 2 || bh < 2) return;
    const imgData = maskCtx.createImageData(16, 16);
    const d = imgData.data;
    for (let i = 0; i < 256; i++) {
      const on = flatMask[i] > 0;
      const p = i * 4;
      d[p] = rgb[0];
      d[p + 1] = rgb[1];
      d[p + 2] = rgb[2];
      d[p + 3] = on ? 84 : 0;
    }
    maskCtx.putImageData(imgData, 0, 0);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if (state.mirror) {
      ctx.translate(bx + bw, by);
      ctx.scale(-1, 1);
      ctx.drawImage(maskCanvas, 0, 0, bw, bh);
    } else {
      ctx.drawImage(maskCanvas, bx, by, bw, bh);
    }
    ctx.restore();
  }

  function formatShortAttrs(desc) {
    if (!desc || typeof desc !== "object") return "";
    const priority = ["color", "clothing", "shape", "posture", "state", "text", "material"];
    const picked = [];
    for (const key of priority) {
      if (desc[key] && picked.length < 2) picked.push(String(desc[key]));
    }
    if (!picked.length) {
      for (const v of Object.values(desc)) {
        if (v && picked.length < 2) picked.push(String(v));
      }
    }
    return picked.join(", ");
  }

  function drawPill(x, y, text, bgColor, textColor = "#020617", placedPills = null, viewW = 9999) {
    ctx.font = "600 12px ui-sans-serif, system-ui, -apple-system, sans-serif";
    const padX = 7;
    const h = 20;
    const w = ctx.measureText(text).width + padX * 2;
    let py = y - h - 3 < 6 ? y + 4 : y - h - 3;
    let px = Math.max(4, Math.min(x, viewW - w - 4));

    if (placedPills) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const hit = placedPills.some(
          (p) => px < p.x + p.w + 2 && px + w + 2 > p.x && py < p.y + p.h + 2 && py + h + 2 > p.y
        );
        if (!hit) break;
        py += h + 3;
      }
      placedPills.push({ x: px, y: py, w, h });
    }

    ctx.fillStyle = bgColor;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(px, py, w, h, 5);
    else ctx.rect(px, py, w, h);
    ctx.fill();

    ctx.fillStyle = textColor;
    ctx.textBaseline = "middle";
    ctx.fillText(text, px + padX, py + h * 0.5 + 0.5);
  }

  function drawRelationArrow(p1, p2, predicate, curveSign, viewW) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 14) return;

    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    const bend = Math.min(34, dist * 0.16) * curveSign;
    const nx = -dy / dist;
    const ny = dx / dist;
    const cx = mx + nx * bend;
    const cy = my + ny * bend;

    // Trim endpoints slightly so arrows don't crowd anchor dots
    const sx = p1.x + (dx / dist) * 6;
    const sy = p1.y + (dy / dist) * 6;
    const ex = p2.x - (dx / dist) * 8;
    const ey = p2.y - (dy / dist) * 8;

    ctx.save();
    ctx.strokeStyle = "rgba(192, 132, 252, 0.92)";
    ctx.lineWidth = 2.2;
    ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();

    // Arrowhead tangent at end point
    const ang = Math.atan2(ey - cy, ex - cx);
    const hl = 9;
    ctx.fillStyle = "rgba(216, 180, 254, 0.96)";
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - hl * Math.cos(ang - 0.42), ey - hl * Math.sin(ang - 0.42));
    ctx.lineTo(ex - hl * Math.cos(ang + 0.42), ey - hl * Math.sin(ang + 0.42));
    ctx.closePath();
    ctx.fill();

    // Subject anchor dot
    ctx.fillStyle = "#e879f9";
    ctx.beginPath();
    ctx.arc(p1.x, p1.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Midpoint on quadratic Bézier at t=0.5
    const lx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
    const ly = 0.25 * sy + 0.5 * cy + 0.25 * ey;
    ctx.font = "600 11px ui-sans-serif, system-ui, -apple-system, sans-serif";
    const text = predicate.replace(/_/g, " ");
    const padX = 6;
    const h = 18;
    const w = ctx.measureText(text).width + padX * 2;
    const px = Math.max(4, Math.min(lx - w * 0.5, viewW - w - 4));
    const py = Math.max(4, ly - h * 0.5);

    ctx.fillStyle = "rgba(30, 16, 56, 0.88)";
    ctx.strokeStyle = "rgba(192, 132, 252, 0.85)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(px, py, w, h, 9);
    else ctx.rect(px, py, w, h);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f3e8ff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, px + padX, py + h * 0.5 + 0.5);
  }

  function colorForObj(obj, i) {
    const key = obj.name || obj.label || "";
    if (key) {
      let h = 0;
      for (let k = 0; k < key.length; k++) h = (h * 31 + key.charCodeAt(k)) | 0;
      return PALETTE[Math.abs(h) % PALETTE.length];
    }
    return PALETTE[(obj.id ?? i) % PALETTE.length];
  }

  function renderOverlay() {
    const { viewW, viewH } = resizeOverlayCanvas();
    ctx.clearRect(0, 0, viewW, viewH);

    const vision = state.latestVision;
    const rect = getRenderedMediaRect(viewW, viewH);
    if (!vision || !rect) return;

    const mapBox = (bbox) => {
      let x0 = rect.x + (bbox[0] / 1000) * rect.w;
      let y0 = rect.y + (bbox[1] / 1000) * rect.h;
      let x1 = rect.x + (bbox[2] / 1000) * rect.w;
      let y1 = rect.y + (bbox[3] / 1000) * rect.h;
      if (state.mirror) {
        const mx0 = rect.x + rect.w - (x1 - rect.x);
        const mx1 = rect.x + rect.w - (x0 - rect.x);
        x0 = mx0;
        x1 = mx1;
      }
      return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
    };

    const wf = computeWatchFilter(vision);
    const objects = wf.visibleObjs;
    const relations = wf.visibleRels;

    const entityAnchor = new Map(); // id -> {x, y, score}
    const placedPills = [];

    for (let i = 0; i < objects.length; i++) {
      const obj = objects[i];
      if (!obj || !Array.isArray(obj.bbox) || obj.bbox.length < 4) continue;

      const b = mapBox(obj.bbox);
      const prevA = entityAnchor.get(obj.id);
      if (!prevA || (obj.score || 0) > prevA.score) {
        entityAnchor.set(obj.id, { x: b.x + b.w * 0.5, y: b.y + b.h * 0.5, score: obj.score || 0 });
      }

      const isWatchHit = wf.matchedIds.has(obj.id);
      const isRelatedOnly = wf.watchActive && !isWatchHit && wf.relatedIds.has(obj.id);
      const rgb = isWatchHit ? [34, 197, 94] : (isRelatedOnly ? [192, 132, 252] : colorForObj(obj, i));
      const stroke = isRelatedOnly
        ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.85)`
        : `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;

      if (state.drawMasks) {
        const flat = flattenMask16x16(obj.mask_16x16);
        if (flat) drawMaskOverlay(flat, rgb, b.x, b.y, b.w, b.h);
      }

      if (state.drawBoxes) {
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = isWatchHit ? 3.4 : (isRelatedOnly ? 2.0 : 2.3);
        if (isRelatedOnly) {
          ctx.setLineDash([7, 4]);
        } else if (isWatchHit) {
          ctx.shadowColor = "rgba(34, 197, 94, 0.85)";
          ctx.shadowBlur = 10;
        }
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(b.x, b.y, b.w, b.h, 6);
        else ctx.rect(b.x, b.y, b.w, b.h);
        ctx.stroke();
        ctx.restore();

        const semanticName = (obj.name && obj.name.trim()) || (obj.label && obj.label.trim()) || "";
        let pillText;
        if (semanticName) {
          const attrs = state.showAttributes ? formatShortAttrs(obj.description) : "";
          const prefix = isWatchHit ? `★ E${obj.id} ` : (isRelatedOnly ? `↳ E${obj.id} ` : `E${obj.id} `);
          pillText = attrs ? `${prefix}${semanticName} · ${attrs}` : `${prefix}${semanticName}`;
        } else {
          const detPct = Math.round((obj.score || 0) * 100);
          pillText = `#${obj.id ?? i} ${detPct}%`;
        }
        drawPill(b.x, b.y, pillText, stroke, "#020617", placedPills, viewW);
      }
    }

    // 2. Directional Relationship Arrows between visible entities
    if ((state.drawRelations || (wf.watchActive && state.includeRelated)) && relations.length > 0) {
      for (let i = 0; i < relations.length; i++) {
        const rel = relations[i];
        const p1 = entityAnchor.get(rel.subject);
        const p2 = entityAnchor.get(rel.object);
        if (!p1 || !p2 || rel.subject === rel.object) continue;
        drawRelationArrow(p1, p2, rel.predicate, (i % 2 === 0) ? 1 : -1, viewW);
      }
    }

    // 3. Text / OCR boxes
    const texts = Array.isArray(vision.text) ? vision.text : [];
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      if (!t || !Array.isArray(t.bbox) || t.bbox.length < 4) continue;
      const b = mapBox(t.bbox);
      if (state.drawBoxes) {
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 3]);
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.setLineDash([]);
        const pct = Math.round((t.score || 0) * 100);
        const label = (t.text && t.text.trim()) ? `"${t.text.trim()}" ${pct}%` : `TEXT ${pct}%`;
        drawPill(b.x, b.y + b.h + 24, label, "#f59e0b", "#090d16", placedPills, viewW);
      }
    }
  }

  function animationLoop() {
    renderOverlay();
    requestAnimationFrame(animationLoop);
  }

  function updateTelemetryUI(vision, rttMs) {
    const now = performance.now();
    state.fpsTimestamps.push(now);
    while (state.fpsTimestamps.length > 0 && now - state.fpsTimestamps[0] > 3000) {
      state.fpsTimestamps.shift();
    }
    const fps = state.fpsTimestamps.length >= 2
      ? ((state.fpsTimestamps.length - 1) * 1000) / Math.max(1, now - state.fpsTimestamps[0])
      : (rttMs > 0 ? 1000 / rttMs : 0);

    els.streamFps.textContent = fps.toFixed(1);
    els.rttMs.textContent = rttMs.toFixed(0);

    const wf = computeWatchFilter(vision);
    const objs = wf.visibleObjs;
    const rels = wf.visibleRels;
    const evs  = (Array.isArray(vision?.events) ? vision.events : []).filter(
      (ev) => !wf.watchActive || wf.matchedIds.has(ev.actor) || wf.relatedIds.has(ev.actor)
    );
    const txts = Array.isArray(vision?.text) ? vision.text : [];
    els.objCount.textContent = String(objs.length);
    els.relCount.textContent = String(rels.length);
    els.txtCount.textContent = String(txts.length);

    // Build compact Scene + Watch-Hit + Event Banner above bottom controls
    const chips = [];
    const watchTerms = parseWatchTerms();
    if (wf.watchActive) {
      if (watchTerms.length === 0) {
        chips.push(`<span class="scene-chip">Type items in Watch box below</span>`);
      } else if (wf.matchedIds.size === 0) {
        chips.push(`<span class="scene-chip">No watch-list items found</span>`);
      } else {
        const hitNames = new Set();
        objs.forEach((o) => { if (wf.matchedIds.has(o.id)) hitNames.add(o.name || o.label || `E${o.id}`); });
        hitNames.forEach((h) => chips.push(`<span class="scene-chip watch">★ ${escHtml(h)}</span>`));
      }
    } else if (watchTerms.length > 0) {
      const hitNames = new Set();
      objs.forEach((o) => { if (wf.matchedIds.has(o.id)) hitNames.add(o.name || o.label || `E${o.id}`); });
      hitNames.forEach((h) => chips.push(`<span class="scene-chip watch">★ ${escHtml(h)}</span>`));
    }
    if (!wf.watchActive && vision?.scene && typeof vision.scene === "object") {
      const order = ["setting", "location", "surface", "lighting", "weather", "time_of_day", "background"];
      let added = 0;
      for (const k of order) {
        if (vision.scene[k] && added < 4) {
          chips.push(`<span class="scene-chip">${escHtml(k.replace(/_/g, " "))}: ${escHtml(vision.scene[k])}</span>`);
          added++;
        }
      }
    } else if (!wf.watchActive && Array.isArray(vision?.scene_labels)) {
      vision.scene_labels.slice(0, 3).forEach((s) => {
        chips.push(`<span class="scene-chip">${escHtml(s.label)} ${Math.round(s.score * 100)}%</span>`);
      });
    }
    const idName = new Map();
    objs.forEach((o) => { if (!idName.has(o.id)) idName.set(o.id, o.name || o.label || `E${o.id}`); });
    evs.slice(0, 2).forEach((ev) => {
      const actorName = idName.get(ev.actor) || `E${ev.actor}`;
      chips.push(`<span class="scene-chip event">⚡ ${escHtml(actorName)} ${escHtml(ev.action)}</span>`);
    });
    if (rels.length > 0 && chips.length < 6) {
      rels.slice(0, wf.watchActive ? 2 : 1).forEach((r0) => {
        const sn = idName.get(r0.subject) || `E${r0.subject}`;
        const on = idName.get(r0.object) || `E${r0.object}`;
        chips.push(`<span class="scene-chip rel">${escHtml(sn)} ${escHtml(r0.predicate.replace(/_/g, " "))} ${escHtml(on)}</span>`);
      });
    }

    if (chips.length > 0) {
      els.sceneBar.style.display = "flex";
      els.sceneBar.innerHTML = chips.join("");
    } else {
      els.sceneBar.style.display = "none";
      els.sceneBar.innerHTML = "";
    }

    const tm = vision?.timing;
    if (tm) {
      els.tDet.textContent = `${Number(tm.gpu_detect_ms || 0).toFixed(1)} ms`;
      els.tMask.textContent = `${Number(tm.gpu_masks_ms || 0).toFixed(1)} ms`;
      const scMs = Number(tm.scene_decode_ms || 0);
      const scTok = Number(tm.scene_tokens || 0);
      els.tScene.textContent = scMs > 0 ? `${scMs.toFixed(0)} ms (${scTok}t)` : "off";
      els.tTokSec.textContent = (scMs > 0 && scTok > 0) ? `${(scTok * 1000 / scMs).toFixed(0)} tok/s` : "—";
      els.tOcr.textContent = `${Number(tm.ocr_ms || 0).toFixed(1)} ms`;
      els.tServerFps.textContent = `${Number(tm.images_per_sec || 0).toFixed(1)} img/s`;
    }

    if (!els.drawer.classList.contains("open")) return;

    const items = [];
    if (vision?.reasoning) {
      items.push(`<div class="det-item think"><div><strong>Reasoning</strong><div>${escHtml(vision.reasoning)}</div></div></div>`);
    }
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i];
      const hit = wf.matchedIds.has(o.id);
      const isRel = wf.watchActive && !hit && wf.relatedIds.has(o.id);
      const title = o.name
        ? `E${o.id} ${escHtml(o.name)}${o.position ? ` <span class="meta">@${escHtml(o.position)}</span>` : ""}`
        : (o.label ? escHtml(o.label) : `Object #${o.id ?? i}`);
      const descStr = o.description
        ? Object.entries(o.description).map(([k, v]) => `${k}=${v}`).join(" · ")
        : "";
      const meta = (isRel ? "(related) " : "") + (descStr || `[${o.bbox.map((v) => Math.round(v)).join(", ")}]`);
      items.push(
        `<div class="det-item${hit ? " watch-hit" : (isRel ? " rel" : "")}"><div><strong>${hit ? "★ " : (isRel ? "↳ " : "")}${title}</strong><div class="meta">${escHtml(meta)}</div></div><strong>${Math.round((o.score || 0) * 100)}%</strong></div>`
      );
    }
    for (let i = 0; i < rels.length; i++) {
      const r = rels[i];
      const sn = idName.get(r.subject) || `E${r.subject}`;
      const on = idName.get(r.object) || `E${r.object}`;
      items.push(
        `<div class="det-item rel"><div><strong>E${r.subject} ${escHtml(sn)}</strong> <span class="meta">── ${escHtml(r.predicate.replace(/_/g, " "))} ──▶</span> <strong>E${r.object} ${escHtml(on)}</strong></div></div>`
      );
    }
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      const an = idName.get(ev.actor) || `E${ev.actor}`;
      items.push(
        `<div class="det-item ocr"><div><strong>⚡ E${ev.actor} ${escHtml(an)}</strong> <span class="meta">${escHtml(ev.action)}</span></div></div>`
      );
    }
    for (let i = 0; i < txts.length; i++) {
      const t = txts[i];
      items.push(
        `<div class="det-item ocr"><div><strong>${escHtml(t.text || "(text box)")}</strong><div class="meta">[${t.bbox.map((v) => Math.round(v)).join(", ")}]</div></div><strong>${Math.round(t.score * 100)}%</strong></div>`
      );
    }
    els.detList.innerHTML = items.length ? items.join("") : '<div class="meta">No detections above threshold.</div>';
  }

  async function sendBlobForInference(blob) {
    const seq = ++state.seq;
    state.inFlight++;
    const t0 = performance.now();
    try {
      const headers = {
        ...backendHeaders(),
        "Content-Type": blob.type || "image/jpeg",
        "X-Camera-Id": state.cameraId,
        "X-Include-Masks": state.includeMasks ? "1" : "0",
        "X-Include-Ocr": state.includeOcr ? "1" : "0",
        "X-Include-Scene": state.includeScene ? "1" : "0",
        "X-Include-Reasoning": state.includeReasoning ? "1" : "0",
        "X-Use-Mtp": "1",
        "X-Max-Tokens": String(state.maxSceneTokens),
        "X-Language": state.language,
        "X-Conf": state.conf.toFixed(2),
        "X-Text-Conf": state.textConf.toFixed(2),
      };
      if (!state.includeScene) {
        // Use Mirage's native GPU `name_head` (< 0.2 ms, 60-200 FPS, zero SigLIP2!)
        headers["X-Fast-Names"] = "1";
        headers["X-Include-Labels"] = "0";
        if (state.watchLabels.trim()) {
          headers["X-Watch-List"] = state.watchLabels.replace(/\s*\n\s*/g, ", ");
          headers["X-Filter-Labels"] = state.filterLabelsOnly ? "1" : "0";
          headers["X-Label-Threshold"] = "0.24";
        }
      } else {
        headers["X-Fast-Names"] = "0";
        headers["X-Include-Labels"] = "0";
      }
      const resp = await fetch("/api/vision/infer", {
        method: "POST",
        headers,
        body: blob,
      });
      if (!resp.ok) {
        const err = await resp.text().catch(() => "");
        throw new Error(`HTTP ${resp.status} ${err.slice(0, 120)}`);
      }
      const data = await resp.json();
      const vision = data.vision || data;
      const rtt = performance.now() - t0;

      if (seq >= state.lastAppliedSeq) {
        state.lastAppliedSeq = seq;
        state.latestVision = vision;
        state.latestRttMs = rtt;
        updateTelemetryUI(vision, rtt);
        if (els.statusDot.classList.contains("err")) {
          els.statusDot.className = "dot ok";
          els.statusText.textContent = "Connected";
        }
      }
    } catch (err) {
      els.statusDot.className = "dot err";
      els.statusText.textContent = "Error";
      showToast(`Inference error: ${err.message || err}`, 3000);
      await new Promise((r) => setTimeout(r, 400));
    } finally {
      state.inFlight = Math.max(0, state.inFlight - 1);
      if (state.streaming && !state.frozen && !document.hidden) {
        pumpInference();
      }
    }
  }

  function captureCurrentVideoFrameBlob() {
    return new Promise((resolve) => {
      const vw = els.video.videoWidth;
      const vh = els.video.videoHeight;
      if (!vw || !vh) return resolve(null);

      const scale = Math.min(1, state.maxSide / Math.max(vw, vh));
      const tw = Math.max(32, Math.round(vw * scale));
      const th = Math.max(32, Math.round(vh * scale));
      if (captureCanvas.width !== tw || captureCanvas.height !== th) {
        captureCanvas.width = tw;
        captureCanvas.height = th;
      }
      captureCtx.drawImage(els.video, 0, 0, tw, th);
      captureCanvas.toBlob((blob) => resolve(blob), "image/jpeg", state.jpegQuality);
    });
  }

  let captureBusy = false;
  async function pumpInference() {
    if (captureBusy) return;
    captureBusy = true;
    try {
      const limit = state.includeScene ? 1 : state.maxInFlight;
      while (state.streaming && !state.frozen && !document.hidden && state.inFlight < limit) {
        const blob = await captureCurrentVideoFrameBlob();
        if (!blob) {
          await new Promise((r) => setTimeout(r, 50));
          break;
        }
        sendBlobForInference(blob);
        if (state.inFlight < limit) {
          await new Promise((r) => setTimeout(r, 12));
        }
      }
    } finally {
      captureBusy = false;
    }
  }

  async function runPhotoFile(file) {
    if (!file) return;
    stopCamera();
    state.photoMode = true;
    state.lastPhotoBlob = file;
    els.video.style.display = "none";
    els.photo.style.display = "block";
    els.emptyState.classList.add("hidden");

    const url = URL.createObjectURL(file);
    els.photo.onload = () => {
      URL.revokeObjectURL(url);
      sendBlobForInference(file);
    };
    els.photo.src = url;
  }

  function reRunPhotoIfActive() {
    if (state.photoMode && state.lastPhotoBlob) {
      sendBlobForInference(state.lastPhotoBlob);
    }
  }

  // Event wiring
  els.heroStartBtn.addEventListener("click", () => startCamera());
  els.toggleCamBtn.addEventListener("click", () => (state.streaming ? stopCamera() : startCamera()));
  els.heroPhotoBtn.addEventListener("click", () => els.fileInput.click());
  els.photoBtn.addEventListener("click", () => els.fileInput.click());
  els.fileInput.addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) runPhotoFile(f);
    e.target.value = "";
  });

  els.flipCamBtn.addEventListener("click", () => {
    state.selectedDeviceId = "";
    state.facingMode = state.facingMode === "environment" ? "user" : "environment";
    if (state.streaming) startCamera();
  });

  els.quickWatchBtn.addEventListener("click", () => {
    state.filterLabelsOnly = !state.filterLabelsOnly;
    if (state.filterLabelsOnly && !state.watchLabels.trim()) {
      state.watchLabels = "person, dog, car, bicycle, stop sign";
    }
    saveSettings();
    syncControlsFromState();
    if (state.latestVision) updateTelemetryUI(state.latestVision, state.latestRttMs);
    if (!state.includeScene) reRunPhotoIfActive();
  });

  els.quickRelatedBtn.addEventListener("click", () => {
    state.includeRelated = !state.includeRelated;
    saveSettings();
    syncControlsFromState();
    if (state.latestVision) updateTelemetryUI(state.latestVision, state.latestRttMs);
  });

  els.quickFastWatchBtn.addEventListener("click", () => {
    state.includeScene = !state.includeScene;
    if (!state.includeScene) state.includeLabels = true;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });

  els.quickWatchInput.addEventListener("input", () => {
    state.watchLabels = els.quickWatchInput.value;
    els.labelsInput.value = state.watchLabels;
    saveSettings();
    if (state.latestVision) updateTelemetryUI(state.latestVision, state.latestRttMs);
  });
  els.quickWatchInput.addEventListener("change", () => {
    if (!state.includeScene) reRunPhotoIfActive();
  });

  els.quickSceneBtn.addEventListener("click", () => {
    state.includeScene = !state.includeScene;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });

  els.quickReasonBtn.addEventListener("click", () => {
    state.includeReasoning = !state.includeReasoning;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });

  els.quickRelsBtn.addEventListener("click", () => {
    state.drawRelations = !state.drawRelations;
    saveSettings();
    syncControlsFromState();
  });

  els.quickMasksBtn.addEventListener("click", () => {
    state.includeMasks = !state.includeMasks;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });

  els.quickOcrBtn.addEventListener("click", () => {
    state.includeOcr = !state.includeOcr;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });

  els.freezeBtn.addEventListener("click", () => {
    if (!state.streaming) return;
    state.frozen = !state.frozen;
    if (state.frozen) els.video.pause();
    else {
      els.video.play().catch(() => {});
      pumpInference();
    }
    syncControlsFromState();
  });

  const openDrawer = () => {
    els.drawer.classList.add("open");
    if (state.latestVision) updateTelemetryUI(state.latestVision, state.latestRttMs);
  };
  const closeDrawer = () => els.drawer.classList.remove("open");
  els.openDrawerBtn.addEventListener("click", openDrawer);
  els.heroSettingsBtn.addEventListener("click", openDrawer);
  els.closeDrawerBtn.addEventListener("click", closeDrawer);

  els.hudBackendSelect.addEventListener("change", () => selectBackendUrl(els.hudBackendSelect.value));
  els.backendInput.addEventListener("change", () => selectBackendUrl(els.backendInput.value));
  els.testBackendBtn.addEventListener("click", () => selectBackendUrl(els.backendInput.value));

  els.optScene.addEventListener("change", () => {
    state.includeScene = els.optScene.checked;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });
  els.optReasoning.addEventListener("change", () => {
    state.includeReasoning = els.optReasoning.checked;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });
  els.optDrawRels.addEventListener("change", () => {
    state.drawRelations = els.optDrawRels.checked;
    saveSettings();
    syncControlsFromState();
  });
  els.optShowAttrs.addEventListener("change", () => {
    state.showAttributes = els.optShowAttrs.checked;
    saveSettings();
    syncControlsFromState();
  });
  els.maxTokRange.addEventListener("input", () => {
    state.maxSceneTokens = Number(els.maxTokRange.value);
    saveSettings();
    syncControlsFromState();
  });
  els.langSelect.addEventListener("change", () => {
    state.language = els.langSelect.value;
    saveSettings();
    reRunPhotoIfActive();
  });

  els.cameraSelect.addEventListener("change", () => {
    state.selectedDeviceId = els.cameraSelect.value;
    if (state.streaming) startCamera();
  });

  els.maxSideRange.addEventListener("input", () => {
    state.maxSide = Number(els.maxSideRange.value);
    saveSettings();
    syncControlsFromState();
  });
  els.qualityRange.addEventListener("input", () => {
    state.jpegQuality = Number(els.qualityRange.value);
    saveSettings();
    syncControlsFromState();
  });
  els.inFlightRange.addEventListener("input", () => {
    state.maxInFlight = Number(els.inFlightRange.value);
    saveSettings();
    syncControlsFromState();
  });
  els.confRange.addEventListener("input", () => {
    state.conf = Number(els.confRange.value);
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });
  els.textConfRange.addEventListener("input", () => {
    state.textConf = Number(els.textConfRange.value);
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });

  els.optLabels.addEventListener("change", () => {
    state.includeLabels = els.optLabels.checked;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });
  els.optFilterLabels.addEventListener("change", () => {
    state.filterLabelsOnly = els.optFilterLabels.checked;
    saveSettings();
    syncControlsFromState();
    if (state.latestVision) updateTelemetryUI(state.latestVision, state.latestRttMs);
    if (!state.includeScene) reRunPhotoIfActive();
  });
  els.optIncludeRelated.addEventListener("change", () => {
    state.includeRelated = els.optIncludeRelated.checked;
    saveSettings();
    syncControlsFromState();
    if (state.latestVision) updateTelemetryUI(state.latestVision, state.latestRttMs);
  });
  els.labelsInput.addEventListener("input", () => {
    state.watchLabels = els.labelsInput.value;
    if (document.activeElement !== els.quickWatchInput) els.quickWatchInput.value = state.watchLabels;
    saveSettings();
    if (state.latestVision) updateTelemetryUI(state.latestVision, state.latestRttMs);
  });
  els.watchPresets.querySelectorAll("button[data-watch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.watchLabels = btn.getAttribute("data-watch") || "";
      state.filterLabelsOnly = true;
      saveSettings();
      syncControlsFromState();
      if (state.latestVision) updateTelemetryUI(state.latestVision, state.latestRttMs);
      if (!state.includeScene) reRunPhotoIfActive();
    });
  });

  els.optMasks.addEventListener("change", () => {
    state.includeMasks = els.optMasks.checked;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });
  els.optOcr.addEventListener("change", () => {
    state.includeOcr = els.optOcr.checked;
    saveSettings();
    syncControlsFromState();
    reRunPhotoIfActive();
  });
  els.optDrawBoxes.addEventListener("change", () => {
    state.drawBoxes = els.optDrawBoxes.checked;
    syncControlsFromState();
  });
  els.optDrawMasks.addEventListener("change", () => {
    state.drawMasks = els.optDrawMasks.checked;
    syncControlsFromState();
  });
  els.optMirror.addEventListener("change", () => {
    state.mirror = els.optMirror.checked;
    syncControlsFromState();
  });
  els.optCover.addEventListener("change", () => {
    state.cover = els.optCover.checked;
    syncControlsFromState();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.streaming && !state.frozen) {
      pumpInference();
    }
  });

  els.stage.addEventListener("dragover", (e) => e.preventDefault());
  els.stage.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f && f.type.startsWith("image/")) runPhotoFile(f);
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  initConfig();
  requestAnimationFrame(animationLoop);
})();
