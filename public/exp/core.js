// Shared toolkit for every occasion experience (light, dependency-free, honours reduced-motion).
(function () {
  var BSS = window.BSS = {};
  BSS.reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  BSS.$ = function (s, r) { return (r || document).querySelector(s); };
  BSS.$$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var R = function (a, b) { return a + Math.random() * (b - a); };
  BSS.fx = function (canvas) {
    var ctx = canvas.getContext('2d'), W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2), ps = [], emit = null, raf = 0, last = 0, cap = (navigator.hardwareConcurrency || 4) <= 4 ? 70 : 130;
    function size() { W = canvas.width = innerWidth * dpr; H = canvas.height = innerHeight * dpr; canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px'; }
    size(); addEventListener('resize', size);
    function start() { if (!raf && !BSS.reduced && !document.hidden) raf = requestAnimationFrame(tick); }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) start(); });
    function add(p) { if (ps.length < cap) ps.push(p); start(); }
    function draw(p) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      if (p.emoji) { ctx.font = p.size + 'px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.emoji, 0, 0); }
      else if (p.shape === 'spark') { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.283); ctx.fill(); }
      else { ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
      ctx.restore();
    }
    function tick(t) {
      raf = 0; var dt = Math.min((t - last) / 16.7 || 1, 3); last = t; ctx.clearRect(0, 0, W, H);
      if (emit && Math.random() < emit.rate * dt) add(emit.make());
      for (var i = ps.length - 1; i >= 0; i--) {
        var p = ps[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; if (p.sway) p.x += Math.sin(t / 600 + p.ph) * p.sway * dpr; p.rot += p.vr * dt; p.life += dt;
        if (p.life > p.ttl || p.y > H + 60 || p.x < -60 || p.x > W + 60) { ps.splice(i, 1); continue; }
        ctx.globalAlpha = p.fade ? Math.max(0, 1 - p.life / p.ttl) : 1; draw(p);
      }
      ctx.globalAlpha = 1; if (ps.length || emit) raf = requestAnimationFrame(tick);
    }
    var api = {
      burst: function (o) {
        o = o || {}; var n = o.n || 40, cols = o.colors || ['#ff4f8b', '#f5b700', '#38bdf8', '#22c55e', '#a855f7'];
        for (var i = 0; i < n; i++) { var a = R(0, 6.283), sp = R(o.min || 3, o.max || 9) * dpr;
          add({ x: (o.x == null ? W / 2 : o.x * dpr), y: (o.y == null ? H / 2 : o.y * dpr), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.up || 0) * dpr, g: (o.g == null ? 0.18 : o.g) * dpr, size: R(o.s1 || 6, o.s2 || 12) * dpr, color: cols[i % cols.length], shape: o.shape || 'confetti', rot: R(0, 6), vr: R(-0.2, 0.2), life: 0, ttl: o.ttl || 90, fade: true, emoji: o.emoji ? (Array.isArray(o.emoji) ? o.emoji[i % o.emoji.length] : o.emoji) : null, ph: 0 }); }
      },
      rain: function (o) {
        emit = { rate: o.rate || 0.2, make: function () { var e = o.chars ? o.chars[Math.floor(Math.random() * o.chars.length)] : null;
          return { x: R(0, W), y: -30 * dpr, vx: R(-0.5, 0.5) * dpr, vy: R(o.v1 || 1, o.v2 || 2.5) * dpr, g: 0, size: R(o.s1 || 14, o.s2 || 26) * dpr, emoji: e, color: o.colors ? o.colors[Math.floor(Math.random() * o.colors.length)] : '#fff', shape: o.shape || 'confetti', rot: R(0, 6), vr: R(-0.03, 0.03), life: 0, ttl: 99999, fade: false, sway: o.sway == null ? 0.25 : o.sway, ph: R(0, 6) }; } };
        start();
      },
      stop: function () { emit = null; },
      fireworks: function (n, colors) {
        var cols = colors || ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#ffffff'];
        for (var k = 0; k < (n || 5); k++) (function (k) { setTimeout(function () { api.burst({ x: R(0.15, 0.85) * innerWidth, y: R(0.12, 0.5) * innerHeight, n: 46, shape: 'spark', min: 1.5, max: 6, g: 0.07, s1: 3, s2: 6, ttl: 75, colors: [cols[k % cols.length], cols[(k + 2) % cols.length]] }); }, k * 380); })(k);
      }
    };
    return api;
  };
  BSS.type = function (el, txt, speed, done) {
    txt = String(txt || ''); if (BSS.reduced || !txt) { el.textContent = txt; if (done) done(); return; }
    el.textContent = ''; var i = 0; (function s() { el.textContent = txt.slice(0, ++i); if (i < txt.length) setTimeout(s, speed || 28); else if (done) done(); })();
  };
  BSS.reveal = function (sel) {
    var els = BSS.$$(sel || '.rv'); if (!('IntersectionObserver' in window)) { els.forEach(function (e) { e.classList.add('in'); }); return; }
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { threshold: 0.15 }); els.forEach(function (e) { io.observe(e); });
  };
  BSS.music = function (src, btn) {
    if (!src) { if (btn) btn.hidden = true; return { play: function () {}, toggle: function () {} }; }
    var a = new Audio(src); a.loop = true; a.volume = 0.7; a.preload = 'none'; var on = false;
    function set(v) { on = v; if (btn) { btn.textContent = v ? '🔊' : '🔇'; btn.setAttribute('aria-pressed', v); } }
    function play() { var p = a.play(); if (p && p.then) p.then(function () { set(true); }, function () { set(false); }); else set(true); }
    function toggle() { if (on) { a.pause(); set(false); } else play(); }
    if (btn) { btn.hidden = false; btn.addEventListener('click', toggle); set(false); } return { play: play, toggle: toggle };
  };
  BSS.img = function (url, w) { return /\/upload\//.test(url) ? url.replace('/upload/', '/upload/f_auto,q_auto,w_' + (w || 900) + '/') : url; };
  BSS.gallery = function (root, photos, opt) {
    opt = opt || {}; if (!root) return; if (!photos || !photos.length) { root.hidden = true; return; }
    var i = 0, track = document.createElement('div'); track.className = 'g-track';
    photos.forEach(function (p, k) { var f = document.createElement('figure'); f.className = 'g-slide'; var im = new Image(); im.alt = p.caption || ('Photo ' + (k + 1)); im.loading = 'lazy'; im.decoding = 'async'; im.src = BSS.img(p.url, opt.w); f.appendChild(im); if (p.caption) { var c = document.createElement('figcaption'); c.textContent = p.caption; f.appendChild(c); } track.appendChild(f); });
    root.appendChild(track); var dots = document.createElement('div'); dots.className = 'g-dots';
    function go(n) { i = (n + photos.length) % photos.length; track.style.transform = 'translateX(-' + i * 100 + '%)'; BSS.$$('i', dots).forEach(function (d, k) { d.classList.toggle('on', k === i); }); }
    if (photos.length > 1) {
      ['prev', 'next'].forEach(function (d) { var b = document.createElement('button'); b.type = 'button'; b.className = 'g-btn g-' + d; b.setAttribute('aria-label', d === 'prev' ? 'Previous photo' : 'Next photo'); b.textContent = d === 'prev' ? '‹' : '›'; b.addEventListener('click', function () { go(i + (d === 'prev' ? -1 : 1)); }); root.appendChild(b); });
      photos.forEach(function (_, k) { var d = document.createElement('i'); dots.appendChild(d); }); root.appendChild(dots);
      var x0 = 0; root.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true }); root.addEventListener('touchend', function (e) { var dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) go(i + (dx < 0 ? 1 : -1)); }, { passive: true });
      if (opt.auto && !BSS.reduced) setInterval(function () { go(i + 1); }, opt.auto);
    }
    go(0);
  };
  BSS.stepper = function (root, opt) {
    opt = opt || {}; var steps = BSS.$$('.step', root), i = 0, dots = BSS.$('.step-dots', root);
    if (dots) steps.forEach(function () { dots.appendChild(document.createElement('i')); });
    function show(n) { i = Math.max(0, Math.min(steps.length - 1, n)); steps.forEach(function (s, k) { s.classList.toggle('on', k === i); s.setAttribute('aria-hidden', k !== i); }); if (dots) BSS.$$('i', dots).forEach(function (d, k) { d.classList.toggle('on', k <= i); }); if (opt.onStep) opt.onStep(i, steps[i]); }
    root.addEventListener('click', function (e) { if (e.target.closest('[data-next]')) show(i + 1); else if (e.target.closest('[data-prev]')) show(i - 1); else if (e.target.closest('[data-restart]')) show(0); });
    return { show: show, index: function () { return i; } };
  };
  BSS.countdown = function (dateStr, cb) {
    var t = new Date(dateStr + 'T00:00:00').getTime(); if (isNaN(t)) return null;
    function tick() { var d = Math.max(0, t - Date.now()), s = Math.floor(d / 1000); cb({ days: Math.floor(s / 86400), hours: Math.floor(s % 86400 / 3600), mins: Math.floor(s % 3600 / 60), secs: s % 60, done: d === 0 }); }
    tick(); return setInterval(tick, 1000);
  };
  BSS.fmtDate = function (s) { var d = new Date(s + 'T00:00:00'); return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
  BSS.start = function (opts) { // tap-to-open gate: unlocks audio autoplay and kicks off the opening
    var gate = BSS.$('.gate'), btn = BSS.$('.gate-btn'), m = BSS.music(opts.audio, BSS.$('.music-btn'));
    if (!gate) { if (opts.onOpen) opts.onOpen(); return m; }
    btn.addEventListener('click', function () { gate.classList.add('gone'); document.body.classList.add('opened'); m.play(); setTimeout(function () { gate.hidden = true; }, 700); if (opts.onOpen) opts.onOpen(); });
    return m;
  };
})();
