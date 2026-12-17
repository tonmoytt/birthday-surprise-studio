(function () {
  var C = window.REM || {}, $ = function (s) { return document.querySelector(s); };
  // time zone: default to this device's zone, and offer the full list
  var tz = $('#tz'); if (tz) { try { var zones = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : []; var dl = $('#tzlist'); zones.forEach(function (z) { var o = document.createElement('option'); o.value = z; dl.appendChild(o); }); } catch (e) {} if (!tz.value) { try { tz.value = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Dhaka'; } catch (e) { tz.value = 'Asia/Dhaka'; } } }
  function post(url, body) { return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': C.csrf }, body: JSON.stringify(body || {}) }).then(function (r) { return r.json().catch(function () { return {}; }); }); }
  var state = $('#pushState'), en = $('#enablePush'), te = $('#testPush');
  var supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  function b64(s) { var p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')), o = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
  function refresh() {
    if (!supported) { state.textContent = /iPhone|iPad/.test(navigator.userAgent) ? 'On iPhone/iPad: tap Share → “Add to Home Screen”, open the app from there, then enable notifications.' : 'This browser does not support push notifications. Use the calendar (.ics) button instead.'; en.hidden = true; return; }
    if (!C.pushReady) { state.textContent = 'Push is not switched on for this site yet (server keys missing). Email and calendar reminders still work.'; en.hidden = true; return; }
    if (Notification.permission === 'denied') { state.textContent = 'Blocked in your browser settings. Allow notifications for this site, then reload.'; en.hidden = true; return; }
    navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) { state.textContent = sub ? '✅ Enabled on this device.' : 'Not enabled on this device.'; en.hidden = !!sub; te.hidden = !sub; });
  }
  if (state) refresh();
  if (en) en.addEventListener('click', function () {
    Notification.requestPermission().then(function (p) { if (p !== 'granted') return refresh(); return fetch('/api/push/key', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (k) { return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(k.key) }); }); }).then(function (sub) { return post('/api/push/subscribe', sub.toJSON()); }).then(refresh); }).catch(function (e) { state.textContent = 'Could not enable: ' + e.message; });
  });
  if (te) te.addEventListener('click', function () { te.disabled = true; post('/api/push/test').then(function (r) { state.textContent = r.ok ? '✅ Test sent. Check your notifications.' : (r.error || 'Test failed.'); te.disabled = false; }); });
  var deferred; window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; var b = $('#installApp'); if (b) b.hidden = false; });
  var ib = $('#installApp'); if (ib) ib.addEventListener('click', function () { if (deferred) { deferred.prompt(); deferred = null; ib.hidden = true; } });

  /* ---- alarm screen: works while the page/app is open (browsers cannot ring a closed tab) ---- */
  var ac, osc, timer, current;
  function beep() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); var t = ac.currentTime; [0, .25, .5].forEach(function (d) { var o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = 880; g.gain.setValueAtTime(.0001, t + d); g.gain.exponentialRampToValueAtTime(.25, t + d + .02); g.gain.exponentialRampToValueAtTime(.0001, t + d + .2); o.connect(g); g.connect(ac.destination); o.start(t + d); o.stop(t + d + .22); }); return ac.state === 'running'; } catch (e) { return false; } }
  function ring() { var ok = beep(); if (navigator.vibrate) navigator.vibrate([400, 200, 400]); $('#alarmSound').hidden = ok; timer = timer || setInterval(function () { beep(); if (navigator.vibrate) navigator.vibrate([400, 200, 400]); }, 2000); }
  function stop() { clearInterval(timer); timer = null; if (navigator.vibrate) navigator.vibrate(0); }
  function show(it, sound) { current = it; $('#alarmTitle').textContent = it.title; $('#alarmNote').textContent = it.note || ''; $('#alarm').hidden = false; if (sound !== false && it.alarm !== false) ring(); else $('#alarmSound').hidden = true; }
  function close(act, min) { stop(); $('#alarm').hidden = true; if (current) post('/my-reminders/' + current.id + '/' + act, { minutes: min }).then(function () { if (act === 'dismiss') location.href = '/my-reminders'; else location.reload(); }); }
  if ($('#alarm')) {
    $('#alarmSnooze').addEventListener('click', function () { close('snooze', 10); }); $('#alarmDismiss').addEventListener('click', function () { close('dismiss'); }); $('#alarmSound').addEventListener('click', function () { ring(); $('#alarmSound').hidden = true; });
    var shown = {}; function tick() { var now = Date.now(); (C.items || []).forEach(function (it) { if (!shown[it.id] && new Date(it.at).getTime() <= now && now - new Date(it.at).getTime() < 3600000) { shown[it.id] = 1; show(it); } }); }
    setInterval(tick, 15000); tick();
    if (C.alarmId) { var f = (C.items || []).filter(function (i) { return i.id === C.alarmId; })[0]; if (f) { shown[f.id] = 1; show(f); } }
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.type === 'alarm') { var it = { id: e.data.id, title: e.data.title.replace(/^⏰ /, ''), note: e.data.body, alarm: e.data.alarm }; if (!shown[it.id]) { shown[it.id] = 1; show(it); } } });
  }
})();
