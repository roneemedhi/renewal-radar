/* Renewal Radar orbit walkthrough: a game-like 3D timeline layer over the
   urgency bands. Procedural canvas rings plus real DOM hotspot buttons, so
   every station is keyboard reachable and every value is mirrored in the
   info panel text (accessible fallback). No libraries, no network, external
   file only (live CSP is script-src 'self'). App state is only read from
   the DOM, never written. Calm mode (and prefers-reduced-motion) stops all
   animation while keeping every station and control working. */
(function () {
  'use strict';

  var STATIONS = [
    { id: 'core', label: 'Radar core', icon: '◎', angle: null, band: null,
      tagline: 'Every cancel-by date, one orbit',
      blurb: 'Contracts orbit by urgency. The closer a station sits to the core, the sooner you need to act. Drag to orbit, or use Next station for the guided tour.' },
    { id: 'overdue', label: 'Overdue and notice passed', icon: '⛔', angle: 0, band: 'notice-passed',
      tagline: 'Act first, check the contract',
      blurb: 'The cancel-by date has passed. Renewal may still be ahead, so ask the vendor whether late notice is accepted, and check whether anything already auto-renewed.' },
    { id: 'due-soon', label: 'Due soon', icon: '⚠', angle: 90, band: 'act-now',
      tagline: 'Cancel-by within 30 days',
      blurb: 'You can still give notice, but the window is closing. Decide keep, review or cancel now, and send the email draft while it counts.' },
    { id: 'watch', label: 'Watch', icon: '◐', angle: 180, band: 'watch',
      tagline: 'Cancel-by within 90 days',
      blurb: 'Time to start the renewal conversation, right-size seats, and get a written price before the deadline pressure arrives.' },
    { id: 'safe', label: 'Safe and far future', icon: '●', angle: 270, band: 'safe',
      tagline: 'No action needed yet',
      blurb: 'Cancel-by is more than 90 days away, including far-future renewals. They stay on the radar so nothing sneaks up on you.' }
  ];
  var DEFAULT_VIEW = { yaw: -18, pitch: 52, zoom: 1 };
  var ZOOM_MIN = 0.65, ZOOM_MAX = 2.2, PITCH_MIN = 24, PITCH_MAX = 72;

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, isFinite(n) ? n : lo)); }
  function nextIndex(i, dir, total) { return ((i + dir) % total + total) % total; }
  function targetYaw(angle) { return angle === null ? 0 : angle - 90; }
  function shortestTurn(from, to) {
    var d = ((to - from) % 360 + 540) % 360 - 180;
    return d === -180 ? 180 : d;
  }
  function projectPoint(p, view, stage) {
    var yaw = view.yaw * Math.PI / 180, pitch = view.pitch * Math.PI / 180;
    var x1 = p.x * Math.cos(yaw) + p.z * Math.sin(yaw);
    var z1 = -p.x * Math.sin(yaw) + p.z * Math.cos(yaw);
    var depth = z1 * Math.cos(pitch) + p.y * Math.sin(pitch);
    var focal = 3.2;
    var persp = focal / (focal - depth * 0.55);
    var r = Math.min(stage.w * 0.31, stage.h * 0.38) * view.zoom * persp;
    return {
      x: stage.w / 2 + x1 * r,
      y: stage.h * 0.54 + (z1 * Math.sin(pitch) - p.y * Math.cos(pitch)) * r,
      depth: depth,
      scale: clamp(0.92 + depth * 0.22, 0.92, 1.3) * clamp(view.zoom, 0.92, 1.25)
    };
  }
  function stationPoint(station) {
    if (station.angle === null) return { x: 0, y: 0.2, z: 0 };
    var a = station.angle * Math.PI / 180;
    return { x: Math.cos(a), y: 0.08, z: Math.sin(a) };
  }

  var api = { STATIONS: STATIONS, DEFAULT_VIEW: DEFAULT_VIEW, clamp: clamp,
    nextIndex: nextIndex, targetYaw: targetYaw, shortestTurn: shortestTurn,
    projectPoint: projectPoint, stationPoint: stationPoint };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  var stage = document.getElementById('walkStage');
  if (!stage) return;
  var canvas = document.getElementById('walkCanvas');
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  var hotspots = {};
  STATIONS.forEach(function (s) {
    hotspots[s.id] = stage.querySelector('[data-station="' + s.id + '"]');
  });
  var els = {
    title: document.getElementById('walkPanelTitle'),
    tagline: document.getElementById('walkPanelTag'),
    metric: document.getElementById('walkMetric'),
    detail: document.getElementById('walkDetail'),
    blurb: document.getElementById('walkBlurb'),
    progress: document.getElementById('walkProgress'),
    bar: document.getElementById('walkBarFill'),
    live: document.getElementById('walkLive'),
    prev: document.getElementById('walkPrev'),
    next: document.getElementById('walkNext'),
    tour: document.getElementById('walkTour'),
    zoomIn: document.getElementById('walkZoomIn'),
    zoomOut: document.getElementById('walkZoomOut'),
    reset: document.getElementById('walkReset'),
    calm: document.getElementById('walkCalm'),
    minimap: document.getElementById('walkMinimap'),
    calmNote: document.getElementById('walkCalmNote')
  };

  var view = { yaw: DEFAULT_VIEW.yaw, pitch: DEFAULT_VIEW.pitch, zoom: 1 };
  var current = 0;
  var visited = { core: true };
  var calm = false;
  try {
    var conn = navigator.connection;
    calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !!(conn && conn.saveData) ||
      (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) ||
      (navigator.deviceMemory && navigator.deviceMemory <= 2);
  } catch (e) { /* capability checks are best-effort only */ }

  /* Live counts, read from the rendered contract cards. */
  function bandCount(band) {
    return document.querySelectorAll('.card.band-' + band).length;
  }
  function liveData(id) {
    var total = document.querySelectorAll('.card').length;
    if (id === 'core') {
      var action = bandCount('notice-passed') + bandCount('act-now');
      return { metric: total + ' contracts on screen, ' + action + ' needing action',
        chip: total + ' shown',
        detail: total === 0
          ? 'No contracts match the current search and filters. Clear them to see the full orbit.'
          : 'Counts follow the search and filters below, so the orbit always matches the list you can see.' };
    }
    var station = STATIONS.filter(function (s) { return s.id === id; })[0];
    var n = bandCount(station.band);
    var first = document.querySelector('.card.band-' + station.band + ' .vendor');
    return { metric: n + (n === 1 ? ' contract' : ' contracts') + ' in this band',
      chip: String(n),
      detail: n === 0 ? 'Nothing in this band right now.'
        : 'First in the list: ' + (first ? first.textContent.trim() : '') + '.' };
  }

  function stageSize() { return { w: stage.clientWidth || 320, h: stage.clientHeight || 320 }; }
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function drawScenery() {
    if (!ctx) return;
    var size = stageSize(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(size.w * dpr) || canvas.height !== Math.round(size.h * dpr)) {
      canvas.width = Math.round(size.w * dpr); canvas.height = Math.round(size.h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    var ring = cssVar('--line') || '#2a4a7d';
    var accent = cssVar('--blue') || '#4cc2ff';
    ctx.fillStyle = accent;
    for (var i = 0; i < 40; i++) {
      var sx = ((i * 137.5) % 100) / 100 * size.w;
      var sy = ((i * 89.3) % 62) / 100 * size.h;
      ctx.globalAlpha = 0.14 + ((i * 7) % 10) / 42;
      ctx.beginPath(); ctx.arc(sx, sy, i % 5 === 0 ? 1.8 : 1.1, 0, 6.284); ctx.fill();
    }
    ctx.globalAlpha = 1;
    [0.45, 0.72, 1].forEach(function (radius, ri) {
      ctx.strokeStyle = ring; ctx.globalAlpha = ri === 2 ? 0.85 : 0.45;
      ctx.lineWidth = ri === 2 ? 2 : 1.25;
      ctx.setLineDash(ri === 1 ? [5, 6] : []);
      ctx.beginPath();
      for (var step = 0; step <= 56; step++) {
        var a = step / 56 * Math.PI * 2;
        var p = projectPoint({ x: Math.cos(a) * radius, y: 0, z: Math.sin(a) * radius }, view, size);
        if (step === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    });
    ctx.setLineDash([]); ctx.globalAlpha = 0.5; ctx.strokeStyle = ring; ctx.lineWidth = 1.25;
    var coreBase = projectPoint({ x: 0, y: 0, z: 0 }, view, size);
    STATIONS.slice(1).forEach(function (s) {
      var a = s.angle * Math.PI / 180;
      var p = projectPoint({ x: Math.cos(a), y: 0, z: Math.sin(a) }, view, size);
      ctx.beginPath(); ctx.moveTo(coreBase.x, coreBase.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 30 * p.scale, 9 * p.scale, 0, 0, 6.284); ctx.stroke();
      ctx.globalAlpha = 0.5;
    });
    ctx.globalAlpha = 1;
  }
  function render() {
    var size = stageSize();
    drawScenery();
    STATIONS.forEach(function (s) {
      var el = hotspots[s.id]; if (!el) return;
      var p = projectPoint(stationPoint(s), view, size);
      el.style.left = p.x.toFixed(1) + 'px';
      el.style.top = p.y.toFixed(1) + 'px';
      el.style.transform = 'translate(-50%,-100%) scale(' + p.scale.toFixed(3) + ')';
      el.style.zIndex = String(10 + Math.round((p.depth + 1) * 10));
      el.classList.toggle('is-active', STATIONS[current].id === s.id);
      el.setAttribute('aria-pressed', String(STATIONS[current].id === s.id));
    });
    stage.dataset.yaw = String(Math.round(view.yaw));
    stage.dataset.pitch = String(Math.round(view.pitch));
    stage.dataset.zoom = view.zoom.toFixed(2);
    stage.dataset.station = STATIONS[current].id;
  }
  var rafQueued = false;
  function queueRender() {
    if (rafQueued) return; rafQueued = true;
    requestAnimationFrame(function () { rafQueued = false; render(); });
  }

  function exploredCount() { return STATIONS.filter(function (s) { return visited[s.id]; }).length; }
  function syncPanel(announce) {
    var s = STATIONS[current], data = liveData(s.id);
    if (els.title) els.title.textContent = s.icon + ' ' + s.label;
    if (els.tagline) els.tagline.textContent = s.tagline;
    if (els.metric) els.metric.textContent = data.metric;
    if (els.detail) els.detail.textContent = data.detail;
    if (els.blurb) els.blurb.textContent = s.blurb;
    var explored = exploredCount();
    if (els.progress) {
      els.progress.textContent = 'Station ' + (current + 1) + ' of ' + STATIONS.length +
        ' · Explored ' + explored + ' of ' + STATIONS.length +
        (explored === STATIONS.length ? ' · Orbit fully explored' : '');
    }
    if (els.bar) els.bar.style.width = (explored / STATIONS.length * 100) + '%';
    STATIONS.forEach(function (st) {
      var chip = hotspots[st.id] && hotspots[st.id].querySelector('.walk-value');
      if (chip) chip.textContent = liveData(st.id).chip;
      var dot = els.minimap && els.minimap.querySelector('[data-map="' + st.id + '"]');
      if (dot) {
        dot.classList.toggle('is-active', st.id === s.id);
        dot.classList.toggle('is-visited', !!visited[st.id]);
        dot.setAttribute('aria-label', 'Go to ' + st.label + ' station' +
          (visited[st.id] ? ', explored' : ''));
      }
    });
    if (announce && els.live) {
      els.live.textContent = s.label + '. ' + data.metric + '. ' + data.detail;
    }
  }
  var tween = null;
  function animateView(to, done) {
    if (tween) cancelAnimationFrame(tween);
    if (calm) { Object.assign(view, to); render(); if (done) done(); return; }
    var from = { yaw: view.yaw, pitch: view.pitch, zoom: view.zoom };
    var start = null, duration = 620;
    function frame(ts) {
      if (!start) start = ts;
      var t = clamp((ts - start) / duration, 0, 1);
      var ease = 1 - Math.pow(1 - t, 3);
      ['yaw', 'pitch', 'zoom'].forEach(function (k) {
        view[k] = from[k] + (to[k] - from[k]) * ease;
      });
      render();
      if (t < 1) tween = requestAnimationFrame(frame);
      else { tween = null; if (done) done(); }
    }
    tween = requestAnimationFrame(frame);
  }
  function goToStation(index, opts) {
    opts = opts || {};
    current = nextIndex(index, 0, STATIONS.length);
    var s = STATIONS[current];
    visited[s.id] = true;
    var toYaw = view.yaw + shortestTurn(view.yaw, targetYaw(s.angle));
    animateView({ yaw: s.angle === null ? view.yaw : toYaw, pitch: 52,
      zoom: s.angle === null ? 1.2 : 1.14 });
    syncPanel(opts.announce !== false);
    render();
    if (opts.focus && hotspots[s.id]) hotspots[s.id].focus({ preventScroll: true });
  }
  function resetView() {
    animateView({ yaw: DEFAULT_VIEW.yaw, pitch: DEFAULT_VIEW.pitch, zoom: 1 });
    if (els.live) els.live.textContent = 'View reset. Drag to orbit, or use Next station for the guided tour.';
  }
  function zoomBy(factor) {
    view.zoom = clamp(view.zoom * factor, ZOOM_MIN, ZOOM_MAX);
    queueRender();
  }

  var pointers = new Map();
  var dragMoved = 0, dragEndedAt = 0, lastPinch = 0;
  stage.addEventListener('pointerdown', function (e) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragMoved = 0; lastPinch = 0;
    if (tween) { cancelAnimationFrame(tween); tween = null; }
  });
  window.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    var prev = pointers.get(e.pointerId);
    var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (lastPinch > 0) zoomBy(dist / lastPinch);
      lastPinch = dist; dragMoved += Math.abs(dx) + Math.abs(dy);
      queueRender();
      return;
    }
    if (pointers.size !== 1) return;
    dragMoved += Math.abs(dx) + Math.abs(dy);
    view.yaw += dx * 0.35;
    view.pitch = clamp(view.pitch + dy * 0.22, PITCH_MIN, PITCH_MAX);
    queueRender();
  });
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) dragEndedAt = Date.now();
    if (pointers.size < 2) lastPinch = 0;
  }
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  stage.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.0014));
  }, { passive: false });
  stage.addEventListener('click', function (e) {
    if (dragMoved > 7 && Date.now() - dragEndedAt < 350) {
      e.preventDefault(); e.stopPropagation();
    }
    dragMoved = 0;
  }, true);

  STATIONS.forEach(function (s, i) {
    var el = hotspots[s.id];
    if (el) el.addEventListener('click', function () { goToStation(i); });
    var dot = els.minimap && els.minimap.querySelector('[data-map="' + s.id + '"]');
    if (dot) dot.addEventListener('click', function () { goToStation(i); });
  });
  if (els.prev) els.prev.addEventListener('click', function () { goToStation(current - 1); });
  if (els.next) els.next.addEventListener('click', function () { goToStation(current + 1); });
  if (els.tour) els.tour.addEventListener('click', function () { goToStation(0); });
  if (els.zoomIn) els.zoomIn.addEventListener('click', function () { zoomBy(1.22); });
  if (els.zoomOut) els.zoomOut.addEventListener('click', function () { zoomBy(1 / 1.22); });
  if (els.reset) els.reset.addEventListener('click', resetView);

  function applyCalm() {
    stage.classList.toggle('walk-calm', calm);
    if (els.calm) {
      els.calm.setAttribute('aria-pressed', String(calm));
      els.calm.textContent = calm ? 'Calm mode on' : 'Calm mode';
    }
    if (els.calmNote) {
      els.calmNote.textContent = calm
        ? 'Calm mode: transitions and pulsing are off. Every station, control and value still works.'
        : '';
    }
    render();
  }
  if (els.calm) els.calm.addEventListener('click', function () { calm = !calm; applyCalm(); });

  stage.addEventListener('keydown', function (e) {
    var key = e.key.toLowerCase();
    var next = ['arrowright', 'arrowdown', 'd', 's'].indexOf(key) !== -1;
    var prev = ['arrowleft', 'arrowup', 'a', 'w'].indexOf(key) !== -1;
    if (next || prev) {
      e.preventDefault();
      goToStation(current + (next ? 1 : -1), { focus: true });
    } else if (key === '+' || key === '=') { e.preventDefault(); zoomBy(1.22); }
    else if (key === '-' || key === '_') { e.preventDefault(); zoomBy(1 / 1.22); }
    else if (key === '0') { e.preventDefault(); resetView(); }
    else if (key === 'home') { e.preventDefault(); goToStation(0, { focus: true }); }
    else if (key === 'end') { e.preventDefault(); goToStation(STATIONS.length - 1, { focus: true }); }
  });

  if ('MutationObserver' in window) {
    var list = document.getElementById('contractList');
    if (list) {
      new MutationObserver(function () { syncPanel(false); queueRender(); })
        .observe(list, { childList: true, subtree: true, characterData: true });
    }
    new MutationObserver(function () { syncPanel(false); queueRender(); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  if ('ResizeObserver' in window) new ResizeObserver(queueRender).observe(stage);
  window.addEventListener('resize', queueRender);

  applyCalm();
  syncPanel(false);
  render();
})();
