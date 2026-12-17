// Direct-to-Cloudinary uploader for the create/edit form: previews, captions, remove, progress, validation.
(function () {
  var form = document.getElementById('wish-form'); if (!form) return;
  var LIMITS = { image: 10 * 1048576, audio: 25 * 1048576, video: 100 * 1048576 }, MAX_PHOTOS = 25;
  var media = window.__MEDIA || { photos: [], audio: null, video: null };
  var photos = (media.photos || []).map(function (p) { return { done: true, url: p.url, publicId: p.publicId, caption: p.caption || '' }; });
  var audio = media.audio || null, video = media.video || null, pendingAudio = null, pendingVideo = null;
  var $ = function (id) { return document.getElementById(id); };
  var photoInput = $('photoInput'), audioInput = $('audioInput'), videoInput = $('videoInput'), list = $('photoList'), status = $('upload-status'), bar = $('upload-progress');
  var busy = false;
  function say(msg, isErr) { status.textContent = msg; status.className = 'upload-status' + (isErr ? ' err' : ''); }
  function mb(n) { return Math.round(n / 1048576) + ' MB'; }
  function el(tag, attrs, kids) { var e = document.createElement(tag); Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); }); (kids || []).forEach(function (c) { e.appendChild(c); }); return e; }
  function renderPhotos() {
    if (!list) return; list.innerHTML = '';
    photos.forEach(function (p, i) {
      var img = el('img', { alt: 'Photo ' + (i + 1), loading: 'lazy', src: p.done ? p.url : p.objectUrl });
      var cap = el('input', { type: 'text', maxlength: '200', placeholder: 'Caption (optional)', 'aria-label': 'Caption for photo ' + (i + 1) }); cap.value = p.caption || ''; cap.addEventListener('input', function () { p.caption = cap.value; });
      var rm = el('button', { type: 'button', class: 'btn small ghost danger', text: 'Remove' }); rm.addEventListener('click', function () { if (p.objectUrl) URL.revokeObjectURL(p.objectUrl); photos.splice(i, 1); renderPhotos(); });
      list.appendChild(el('div', { class: 'photo-item' }, [img, cap, rm]));
    });
  }
  function check(file, kind, prefix) {
    if (file.type && file.type.indexOf(prefix) !== 0) throw new Error('"' + file.name + '" is not a valid ' + kind + ' file.');
    if (file.size > LIMITS[kind]) throw new Error('"' + file.name + '" is too large (max ' + mb(LIMITS[kind]) + ').');
  }
  if (photoInput) photoInput.addEventListener('change', function () {
    try {
      var files = Array.prototype.slice.call(photoInput.files); if (photos.length + files.length > MAX_PHOTOS) throw new Error('You can add at most ' + MAX_PHOTOS + ' photos.');
      files.forEach(function (f) { check(f, 'image', 'image/'); });
      files.forEach(function (f) { photos.push({ done: false, file: f, objectUrl: URL.createObjectURL(f), caption: '' }); }); say(''); renderPhotos();
    } catch (e) { say(e.message, true); } photoInput.value = '';
  });
  function single(input, kind, prefix, info, setPending, current) {
    if (!input) return; var infoEl = $(info); if (current && infoEl) infoEl.textContent = '✓ Already added. Choose a file to replace it.';
    input.addEventListener('change', function () { var f = input.files[0]; if (!f) return; try { check(f, kind, prefix); setPending(f); infoEl.textContent = 'Ready: ' + f.name + ' (' + mb(f.size) + ')'; say(''); } catch (e) { say(e.message, true); input.value = ''; } });
  }
  single(audioInput, 'audio', 'audio/', 'audioInfo', function (f) { pendingAudio = f; }, audio);
  single(videoInput, 'video', 'video/', 'videoInfo', function (f) { pendingVideo = f; }, video);
  function sig(kind) { return fetch('/upload-signature?kind=' + kind, { headers: { Accept: 'application/json' }, credentials: 'same-origin' }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Could not prepare upload'); return d; }); }); }
  function send(file, kind, s, label) {
    return new Promise(function (resolve, reject) {
      var fd = new FormData(); fd.append('file', file); fd.append('api_key', s.apiKey); fd.append('timestamp', s.timestamp); fd.append('folder', s.folder); fd.append('allowed_formats', s.allowedFormats); fd.append('signature', s.signature);
      var x = new XMLHttpRequest(); x.open('POST', 'https://api.cloudinary.com/v1_1/' + s.cloudName + '/' + (kind === 'image' ? 'image' : 'video') + '/upload');
      x.upload.onprogress = function (e) { if (e.lengthComputable) { bar.hidden = false; bar.value = Math.round(e.loaded / e.total * 100); say(label + ' — ' + bar.value + '%'); } };
      x.onload = function () { var r = {}; try { r = JSON.parse(x.responseText); } catch (e) {} if (x.status >= 200 && x.status < 300 && r.secure_url) resolve({ url: r.secure_url, publicId: r.public_id }); else reject(new Error((r.error && r.error.message) || 'Upload failed. Check the file type and size.')); };
      x.onerror = function () { reject(new Error('Network error during upload. Please try again.')); }; x.send(fd);
    });
  }
  async function prepare() {
    var pend = photos.filter(function (p) { return !p.done; });
    if (pend.length) { var s = await sig('image'); for (var i = 0; i < pend.length; i++) { var r = await send(pend[i].file, 'image', s, 'Uploading photo ' + (i + 1) + ' of ' + pend.length); pend[i].done = true; pend[i].url = r.url; pend[i].publicId = r.publicId; URL.revokeObjectURL(pend[i].objectUrl); } renderPhotos(); }
    if (pendingAudio) { var r2 = await send(pendingAudio, 'audio', await sig('audio'), 'Uploading music'); audio = r2; pendingAudio = null; audioInput.value = ''; $('audioInfo').textContent = '✓ Uploaded'; }
    if (pendingVideo) { var r3 = await send(pendingVideo, 'video', await sig('video'), 'Uploading video'); video = r3; pendingVideo = null; videoInput.value = ''; $('videoInfo').textContent = '✓ Uploaded'; }
    bar.hidden = true;
    $('media_photos').value = JSON.stringify(photos.map(function (p) { return { url: p.url, publicId: p.publicId, caption: p.caption }; }));
    $('media_audio').value = audio ? JSON.stringify(audio) : ''; $('media_video').value = video ? JSON.stringify(video) : '';
  }
  function setBusy(b) { busy = b; $('save-btn').disabled = b; $('preview-btn').disabled = b; }
  async function go(target, action) {
    if (busy) return; if (!form.reportValidity()) return; setBusy(true); say('Preparing…');
    try { await prepare(); say(target ? 'Opening preview…' : 'Saving…'); form.action = action; form.target = target; form.submit(); form.action = form.dataset.action; form.target = ''; if (target) { setBusy(false); say(''); } }
    catch (e) { say(e.message, true); setBusy(false); }
  }
  $('preview-btn').addEventListener('click', function () { go('_blank', form.dataset.previewAction); });
  form.addEventListener('submit', function (e) { if (form.target === '_blank' || busy) return; e.preventDefault(); go('', form.dataset.action); });
  renderPhotos(); // initial: existing photos
  if (!photos.length && !audio && !video) { $('media_photos').value = '[]'; } else { $('media_photos').value = JSON.stringify(photos.map(function (p) { return { url: p.url, publicId: p.publicId, caption: p.caption }; })); $('media_audio').value = audio ? JSON.stringify(audio) : ''; $('media_video').value = video ? JSON.stringify(video) : ''; }
})();
