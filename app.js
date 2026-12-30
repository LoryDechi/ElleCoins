'use strict';

/* ---------- Costanti ---------- */
const COUNTRIES = ['Andorra', 'Austria', 'Belgio', 'Bulgaria', 'Cipro', 'Croazia', 'Estonia', 'Finlandia',
  'Francia', 'Germania', 'Grecia', 'Irlanda', 'Italia', 'Lettonia', 'Lituania', 'Lussemburgo', 'Malta',
  'Monaco', 'Paesi Bassi', 'Portogallo', 'San Marino', 'Slovacchia', 'Slovenia', 'Spagna',
  'Città del Vaticano', 'Comune UE'];
const DENOMS = ['1 cent', '2 cent', '5 cent', '10 cent', '20 cent', '50 cent', '1 €', '2 €', '5 €', '10 €', '20 €', 'Altro'];
const TYPES = ['Circolazione', 'Commemorativa nazionale', 'Commemorativa comune UE', 'Tiratura limitata / set', 'Altro'];
const CONDITIONS = ['', 'FDC', 'SPL', 'BB', 'MB', 'Circolata'];

const TF_URL = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
const MOBILENET_URL = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Database (IndexedDB) ---------- */
let db;
const STORE = 'coins';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('monete', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function run(mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const rq = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(rq && rq.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const dbAll = () => run('readonly', (s) => s.getAll());
const dbGet = (id) => run('readonly', (s) => s.get(id));
const dbPut = (c) => run('readwrite', (s) => s.put(c));
const dbDelete = (id) => run('readwrite', (s) => s.delete(id));

/* ---------- Immagini ---------- */
async function resizeImage(file, max = 800) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}

/* ---------- Centratura foto nel cerchio ---------- */
const CROP_V = 640;   // lato dell'area di lavoro (px canvas)
const CROP_D = 540;   // diametro del cerchio (px canvas)
const cropDlg = $('#cropper');
const cropCv = $('#crop-canvas');
const cropCtx = cropCv.getContext('2d');
let cropState = null;
let cropResolve = null;
let cropResult = null;

function cropPhoto(blob) {
  return createImageBitmap(blob).then((bmp) => {
    cropState = { bmp, base: CROP_D / Math.min(bmp.width, bmp.height), z: 1, x: CROP_V / 2, y: CROP_V / 2 };
    cropResult = null;
    $('#crop-zoom').value = 1;
    drawCrop();
    return new Promise((resolve) => { cropResolve = resolve; cropDlg.showModal(); });
  });
}

function drawCrop() {
  if (!cropState) return;
  const { bmp, base, z, x, y } = cropState;
  const s = base * z;
  cropCtx.fillStyle = '#e8ebf0';
  cropCtx.fillRect(0, 0, CROP_V, CROP_V);
  cropCtx.drawImage(bmp, x - (bmp.width * s) / 2, y - (bmp.height * s) / 2, bmp.width * s, bmp.height * s);
  // zona fuori dal cerchio oscurata
  cropCtx.fillStyle = 'rgba(0,0,0,.55)';
  cropCtx.beginPath();
  cropCtx.rect(0, 0, CROP_V, CROP_V);
  cropCtx.arc(CROP_V / 2, CROP_V / 2, CROP_D / 2, 0, Math.PI * 2, true);
  cropCtx.fill('evenodd');
  cropCtx.strokeStyle = '#c9a227';
  cropCtx.lineWidth = 4;
  cropCtx.beginPath();
  cropCtx.arc(CROP_V / 2, CROP_V / 2, CROP_D / 2, 0, Math.PI * 2);
  cropCtx.stroke();
}

function renderCrop() {
  const OUT = 800;
  const k = OUT / CROP_D;
  const { bmp, base, z, x, y } = cropState;
  const s = base * z;
  const origin = (CROP_V - CROP_D) / 2;
  const c = document.createElement('canvas');
  c.width = c.height = OUT;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e8ebf0';
  ctx.fillRect(0, 0, OUT, OUT);
  ctx.drawImage(bmp, (x - (bmp.width * s) / 2 - origin) * k, (y - (bmp.height * s) / 2 - origin) * k, bmp.width * s * k, bmp.height * s * k);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
}

function setCropZoom(z) {
  if (!cropState) return;
  const nz = Math.min(4, Math.max(0.6, z));
  const ratio = nz / cropState.z;
  // lo zoom avviene attorno al centro del cerchio
  cropState.x = CROP_V / 2 + (cropState.x - CROP_V / 2) * ratio;
  cropState.y = CROP_V / 2 + (cropState.y - CROP_V / 2) * ratio;
  cropState.z = nz;
  $('#crop-zoom').value = nz;
  drawCrop();
}

const cropPtrs = new Map();
let cropLastDist = 0;
const pinchDist = () => {
  const [a, b] = [...cropPtrs.values()];
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
};
cropCv.addEventListener('pointerdown', (e) => {
  cropCv.setPointerCapture(e.pointerId);
  cropPtrs.set(e.pointerId, [e.clientX, e.clientY]);
  cropLastDist = cropPtrs.size === 2 ? pinchDist() : 0;
});
cropCv.addEventListener('pointermove', (e) => {
  if (!cropState || !cropPtrs.has(e.pointerId)) return;
  const prev = cropPtrs.get(e.pointerId);
  const k = CROP_V / cropCv.getBoundingClientRect().width;
  cropPtrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (cropPtrs.size === 1) {
    cropState.x += (e.clientX - prev[0]) * k;
    cropState.y += (e.clientY - prev[1]) * k;
    drawCrop();
  } else if (cropPtrs.size === 2) {
    const d = pinchDist();
    if (cropLastDist) setCropZoom(cropState.z * (d / cropLastDist));
    cropLastDist = d;
  }
});
['pointerup', 'pointercancel'].forEach((ev) => cropCv.addEventListener(ev, (e) => {
  cropPtrs.delete(e.pointerId);
  cropLastDist = 0;
}));
cropCv.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (cropState) setCropZoom(cropState.z * (e.deltaY < 0 ? 1.08 : 0.92));
}, { passive: false });
$('#crop-zoom').addEventListener('input', (e) => setCropZoom(Number(e.target.value)));
$('#crop-ok').addEventListener('click', async () => {
  if (cropState) cropResult = await renderCrop();
  cropDlg.close();
});
$('#crop-cancel').addEventListener('click', () => cropDlg.close());
cropDlg.addEventListener('close', () => {
  if (cropState) cropState.bmp.close();
  cropState = null;
  cropPtrs.clear();
  const resolve = cropResolve;
  cropResolve = null;
  if (resolve) resolve(cropResult);
});

/* ---------- Impronte immagine (MobileNet, in locale) ---------- */
let modelPromise = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Impossibile caricare ' + src));
    document.head.appendChild(s);
  });
}
function loadModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      await loadScript(TF_URL);
      await loadScript(MOBILENET_URL);
      return window.mobilenet.load({ version: 1, alpha: 1.0 });
    })();
    modelPromise.catch(() => { modelPromise = null; });
  }
  return modelPromise;
}
async function embed(blob) {
  const model = await loadModel();
  const bmp = await createImageBitmap(blob);
  // ritaglio quadrato centrale a 224x224
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = 224;
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 224, 224);
  bmp.close();
  const vec = window.tf.tidy(() => Array.from(model.infer(c, true).dataSync()));
  const norm = Math.hypot(...vec) || 1;
  return vec.map((v) => v / norm);
}
const cosine = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

/* ---------- Stato e rendering ---------- */
let coins = [];
let urls = [];

function fillSelect(sel, values, firstLabel) {
  sel.innerHTML = '';
  if (firstLabel !== undefined) sel.add(new Option(firstLabel, ''));
  values.forEach((v) => sel.add(new Option(v || '—', v)));
}

function thumbStyle(blob) {
  if (!blob) return '';
  const u = URL.createObjectURL(blob);
  urls.push(u);
  return `background-image:url('${u}')`;
}

/** Moneta nel suo incavo. opts: i (ordine di comparsa), pct (somiglianza 0-100), country (mostra il paese) */
function coinSlot(c, opts = {}) {
  const li = document.createElement('li');
  li.className = 'slot';
  li.style.setProperty('--i', Math.min(opts.i || 0, 14));
  li.tabIndex = 0;
  li.setAttribute('role', 'button');
  li.setAttribute('aria-label', `${c.country} ${c.denomination} ${c.year || ''}`.trim());
  const meter = opts.pct !== undefined;
  const face = c.photoFront
    ? `<div class="face" style="${thumbStyle(c.photoFront)}"></div>`
    : `<div class="face blank">${esc(c.denomination)}</div>`;
  li.innerHTML = `
    <div class="pocket">
      <div class="coin${meter ? ' meter' : ''}"${meter ? ` style="--p:${opts.pct}"` : ''}>${face}</div>
      ${c.quantity > 1 ? `<span class="qty">×${c.quantity}</span>` : ''}
    </div>
    <div class="cap">
      ${opts.country ? `<span class="cty">${esc(c.country)}</span>` : ''}
      <span class="den">${esc(c.denomination)}</span>
      <span class="yr">${esc(c.year || '—')}</span>
    </div>
    ${meter ? `<div class="pct">${opts.pct}%</div>` : ''}`;
  li.addEventListener('click', () => openDetail(c));
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(c); } });
  return li;
}

function refreshFilters() {
  const keep = { c: $('#f-country').value, d: $('#f-denom').value, t: $('#f-type').value };
  const uniq = (k) => [...new Set(coins.map((c) => c[k]).filter(Boolean))].sort();
  fillSelect($('#f-country'), uniq('country'), 'Tutti i paesi');
  fillSelect($('#f-denom'), DENOMS.filter((d) => coins.some((c) => c.denomination === d)), 'Tutti i tagli');
  fillSelect($('#f-type'), uniq('type'), 'Tutti i tipi');
  $('#f-country').value = keep.c;
  $('#f-denom').value = keep.d;
  $('#f-type').value = keep.t;
}

function renderList() {
  urls.forEach(URL.revokeObjectURL);
  urls = [];
  const q = $('#q').value.trim().toLowerCase();
  const fc = $('#f-country').value, fd = $('#f-denom').value, ft = $('#f-type').value;
  const rows = coins
    .filter((c) => (!fc || c.country === fc) && (!fd || c.denomination === fd) && (!ft || c.type === ft))
    .filter((c) => !q || [c.country, c.denomination, c.year, c.type, c.event, c.notes, c.condition].join(' ').toLowerCase().includes(q))
    .sort((a, b) => a.country.localeCompare(b.country) || String(a.year).localeCompare(String(b.year)));

  // griglia raggruppata per paese
  const list = $('#list');
  list.innerHTML = '';
  const perCountry = {};
  rows.forEach((c) => { perCountry[c.country] = (perCountry[c.country] || 0) + 1; });
  let last = null;
  rows.forEach((c, i) => {
    if (c.country !== last) {
      last = c.country;
      const h = document.createElement('li');
      h.className = 'section';
      h.innerHTML = `<span class="country">${esc(c.country)}</span><span class="rule"></span><span class="n">${perCountry[c.country]}</span>`;
      list.appendChild(h);
    }
    list.appendChild(coinSlot(c, { i }));
  });

  // riepilogo generale
  const pieces = coins.reduce((s, c) => s + (c.quantity || 1), 0);
  const stat = (n, label) => `<div class="stat"><b>${n}</b><span>${label}</span></div>`;
  $('#summary').hidden = !coins.length;
  $('#summary').innerHTML = stat(pieces, 'pezzi') + stat(new Set(coins.map((c) => c.country)).size, 'paesi') + stat(coins.length, 'schede');

  // filtri attivi e stato vuoto
  ['#f-country', '#f-denom', '#f-type'].forEach((s) => $(s).classList.toggle('on', !!$(s).value));
  $('#count').textContent = rows.length !== coins.length ? `${rows.length} di ${coins.length} schede` : '';
  $('#empty').hidden = rows.length > 0;
  $('#empty-title').textContent = coins.length ? 'Nessun risultato' : 'Il medagliere è vuoto';
  $('#empty-text').textContent = coins.length
    ? 'Prova a cambiare ricerca o filtri.'
    : 'Tocca il tasto in basso a destra per inserire la prima moneta.';
}

function renderInfo() {
  const byCountry = {};
  coins.forEach((c) => { byCountry[c.country] = (byCountry[c.country] || 0) + (c.quantity || 1); });
  const total = Object.values(byCountry).reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...Object.values(byCountry));
  const bars = Object.entries(byCountry)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k, v]) => `<div class="bar"><span class="k">${esc(k)}</span><span class="track"><i style="width:${Math.round((v / max) * 100)}%"></i></span><span class="v">${v}</span></div>`)
    .join('');
  $('#stats').innerHTML = coins.length
    ? `<div class="bigstat"><b>${total}</b><span>pezzi<br>in ${coins.length} schede</span></div><div class="bars">${bars}</div>`
    : '<p class="muted">Ancora nessuna moneta.</p>';
  $('#missing-count').textContent = coins.filter((c) => c.photoFront && !c.embedding).length;
}

async function reload() {
  coins = await dbAll();
  refreshFilters();
  renderList();
  renderInfo();
}

/* ---------- Form moneta ---------- */
const dlg = $('#dlg');
let editing = null;      // record in modifica
let newFront = null;     // nuova foto (lato nazionale)
let prevUrls = [];

function setPreview(img, blob) {
  $('#btn-recenter').hidden = !blob;
  $('#prev-coin').classList.toggle('blank', !blob);
  if (!blob) { img.removeAttribute('src'); return; }
  const u = URL.createObjectURL(blob);
  prevUrls.push(u);
  img.src = u;
}

function openForm(coin) {
  editing = coin || null;
  newFront = null;
  prevUrls.forEach(URL.revokeObjectURL);
  prevUrls = [];
  $('#dlg-title').textContent = coin ? 'Modifica moneta' : 'Nuova moneta';
  $('#country').value = coin?.country || '';
  $('#country').setCustomValidity('');
  $('#denomination').value = coin?.denomination || '2 €';
  $('#year').value = coin?.year || '';
  $('#type').value = coin?.type || TYPES[0];
  $('#event').value = coin?.event || '';
  $('#condition').value = coin?.condition || '';
  $('#quantity').value = coin?.quantity || 1;
  $('#notes').value = coin?.notes || '';
  $('#form-status').textContent = '';
  $('#btn-delete').hidden = !coin;
  $('#btn-save').disabled = false;
  setPreview($('#prev-front'), coin?.photoFront);
  dlg.showModal();
  // evita che il focus automatico sul primo campo apra subito i suggerimenti del paese
  $('#dlg-title').focus();
}

async function saveForm(e) {
  e.preventDefault();
  const btn = $('#btn-save');
  btn.disabled = true;
  const status = $('#form-status');
  const rec = {
    ...(editing || {}),
    country: $('#country').value,
    denomination: $('#denomination').value,
    year: $('#year').value ? Number($('#year').value) : '',
    type: $('#type').value,
    event: $('#event').value.trim(),
    condition: $('#condition').value,
    quantity: Math.max(1, Number($('#quantity').value) || 1),
    notes: $('#notes').value.trim(),
    updatedAt: Date.now(),
  };
  if (newFront) { rec.photoFront = newFront; rec.embedding = null; rec.photoRev = Date.now(); }

  const isNew = !editing;
  let id;
  try {
    id = await dbPut(rec);
  } catch (err) {
    status.textContent = 'Errore nel salvataggio: ' + err.message;
    btn.disabled = false;
    return;
  }
  dlg.close();
  await reload();
  toast('Moneta salvata');
  // l'impronta per la ricerca da foto si calcola in secondo piano, senza far attendere
  if (rec.photoFront && !rec.embedding) embedLater(id, rec.photoRev);
  if (!isNew) openDetail(coins.find((c) => c.id === id));
}

async function embedLater(id, rev) {
  try {
    const rec = await dbGet(id);
    if (!rec || !rec.photoFront || rec.embedding) return;
    const emb = await embed(rec.photoFront);
    const latest = await dbGet(id);
    if (latest && latest.photoRev === rev && !latest.embedding) {
      latest.embedding = emb;
      await dbPut(latest);
    }
    coins = await dbAll();
    renderInfo();
  } catch (err) {
    console.warn('Impronta non calcolata:', err.message); // si può rifare da Info
  }
}

/* ---------- Dettaglio (sola lettura) ---------- */
const detail = $('#detail');
let detailUrl = null;
let detailCoin = null;

function openDetail(coin) {
  if (!coin) return;
  detailCoin = coin;
  if (detailUrl) URL.revokeObjectURL(detailUrl);
  detailUrl = coin.photoFront ? URL.createObjectURL(coin.photoFront) : null;
  const row = (label, value) => (value ? `<div class="dl-row"><span class="k">${label}</span><span class="lead"></span><span class="v">${esc(value)}</span></div>` : '');
  const face = detailUrl
    ? `<div class="face" style="background-image:url('${detailUrl}')"></div>`
    : `<div class="face blank">${esc(coin.denomination)}</div>`;
  $('#detail-body').innerHTML = `
    <div class="hero"><div class="pocket"><div class="coin">${face}</div></div></div>
    <div class="label">
      <span class="eyebrow">${esc(coin.country)}</span>
      <h2 class="detail-title">${esc(coin.denomination)}${coin.year ? `<small>${esc(coin.year)}</small>` : ''}</h2>
      ${coin.event ? `<p class="event">${esc(coin.event)}</p>` : ''}
      <div class="dl">
        ${row('Tipo', coin.type)}
        ${row('Condizione', coin.condition)}
        ${row('Quantità', coin.quantity)}
        ${row('Note', coin.notes)}
      </div>
    </div>`;
  detail.showModal();
  $('#detail-title-focus').focus();
}

function closeDetail() {
  detail.close();
  if (detailUrl) { URL.revokeObjectURL(detailUrl); detailUrl = null; }
}

/* ---------- Chiusura toccando fuori dalla finestra ---------- */
function closeOnBackdrop(dialog, onClose) {
  let downOutside = false;
  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  // conta solo se il tocco inizia e finisce fuori (non se si trascina da un campo verso lo sfondo)
  dialog.addEventListener('pointerdown', (e) => { downOutside = e.target === dialog && outside(e); });
  dialog.addEventListener('click', (e) => {
    if (downOutside && e.target === dialog && outside(e)) onClose();
    downOutside = false;
  });
}

/* ---------- Messaggio breve ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2000);
}

async function deleteCoin() {
  if (!editing || !confirm('Eliminare questa moneta?')) return;
  await dbDelete(editing.id);
  dlg.close();
  await reload();
}

function bindPhoto(inputSel, imgSel, setter) {
  $(inputSel).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const cropped = await cropPhoto(await resizeImage(f, 1200));
    if (!cropped) return;
    setter(cropped);
    setPreview($(imgSel), cropped);
  });
}

/* ---------- Ricerca da foto ---------- */
async function ensureEmbeddings(statusEl) {
  const todo = coins.filter((c) => c.photoFront && !c.embedding);
  for (let i = 0; i < todo.length; i++) {
    statusEl.textContent = `Calcolo impronte ${i + 1}/${todo.length}…`;
    todo[i].embedding = await embed(todo[i].photoFront);
    await dbPut(todo[i]);
  }
  return todo.length;
}

async function searchByPhoto(file) {
  const status = $('#search-status');
  const results = $('#search-results');
  results.innerHTML = '';
  urls.forEach(URL.revokeObjectURL);
  urls = [];
  try {
    const blob = await cropPhoto(await resizeImage(file, 1200));
    if (!blob) { status.textContent = ''; return; }
    const u = URL.createObjectURL(blob);
    urls.push(u);
    $('#search-preview').innerHTML = `<div class="pocket xl"><div class="coin"><div class="face" style="background-image:url('${u}')"></div></div></div>`;
    status.textContent = 'Caricamento modello (la prima volta serve connessione)…';
    await loadModel();
    await ensureEmbeddings(status);
    status.textContent = 'Confronto…';
    const q = await embed(blob);
    const ranked = coins
      .filter((c) => c.embedding)
      .map((c) => ({ c, s: cosine(q, c.embedding) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 5);
    if (!ranked.length) { status.textContent = 'Nessuna moneta con foto nella collezione.'; return; }
    status.textContent = 'Le più simili nella tua collezione';
    ranked.forEach(({ c, s }, i) => results.appendChild(coinSlot(c, { i, pct: Math.round(Math.max(0, s) * 100), country: true })));
  } catch (err) {
    console.error(err);
    status.textContent = 'Errore: ' + err.message;
  }
}

/* ---------- Backup ---------- */
const toDataUrl = (blob) => new Promise((res) => {
  if (!blob) return res(null);
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.readAsDataURL(blob);
});

async function exportBackup() {
  const out = [];
  for (const c of coins) {
    out.push({ ...c, photoFront: await toDataUrl(c.photoFront), photoBack: await toDataUrl(c.photoBack) });
  }
  const blob = new Blob([JSON.stringify({ version: 1, coins: out })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `monete-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function importBackup(file) {
  const status = $('#info-status');
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.coins)) throw new Error('File non valido');
    if (!confirm(`Importare ${data.coins.length} schede? Verranno aggiunte a quelle esistenti.`)) return;
    for (const c of data.coins) {
      const { id, ...rest } = c;
      rest.photoFront = rest.photoFront ? await (await fetch(rest.photoFront)).blob() : null;
      rest.photoBack = rest.photoBack ? await (await fetch(rest.photoBack)).blob() : null;
      await dbPut(rest);
    }
    status.textContent = 'Import completato.';
    await reload();
  } catch (err) {
    status.textContent = 'Errore import: ' + err.message;
  }
}

/* ---------- Avvio ---------- */
function setupTabs() {
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === b.dataset.view));
    $('#fab').hidden = b.dataset.view !== 'view-list';
  }));
}

async function init() {
  db = await openDb();
  COUNTRIES.forEach((c) => $('#countries').appendChild(new Option(c)));
  const countryInput = $('#country');
  // seleziona il testo al tocco, così scrivendo si sostituisce e l'elenco mostra tutti i paesi filtrati
  countryInput.addEventListener('focus', () => countryInput.select());
  countryInput.addEventListener('input', () => {
    const match = COUNTRIES.find((c) => c.toLowerCase() === countryInput.value.trim().toLowerCase());
    if (match) countryInput.value = match;
    countryInput.setCustomValidity(match || !countryInput.value ? '' : 'Scegli un paese dall\'elenco');
  });
  fillSelect($('#denomination'), DENOMS);
  fillSelect($('#type'), TYPES);
  fillSelect($('#condition'), CONDITIONS);
  setupTabs();

  ['#q', '#f-country', '#f-denom', '#f-type'].forEach((s) => $(s).addEventListener('input', renderList));
  $('#fab').addEventListener('click', () => openForm(null));
  $('#form').addEventListener('submit', saveForm);
  const cancelForm = () => {
    dlg.close();
    if (editing) openDetail(coins.find((c) => c.id === editing.id) || editing);
  };
  $('#btn-cancel').addEventListener('click', cancelForm);
  closeOnBackdrop(dlg, cancelForm);
  closeOnBackdrop(detail, closeDetail);
  closeOnBackdrop(cropDlg, () => cropDlg.close());
  $('#detail-close').addEventListener('click', closeDetail);
  detail.addEventListener('close', () => { if (detailUrl) { URL.revokeObjectURL(detailUrl); detailUrl = null; } });
  $('#detail-edit').addEventListener('click', () => {
    const fresh = coins.find((c) => c.id === detailCoin.id) || detailCoin;
    closeDetail();
    openForm(fresh);
  });
  $('#btn-delete').addEventListener('click', deleteCoin);
  bindPhoto('#photo-front', '#prev-front', (b) => { newFront = b; });
  bindPhoto('#photo-front-cam', '#prev-front', (b) => { newFront = b; });
  $('#btn-recenter').addEventListener('click', async () => {
    const src = newFront || editing?.photoFront;
    if (!src) return;
    const cropped = await cropPhoto(src);
    if (!cropped) return;
    newFront = cropped;
    setPreview($('#prev-front'), cropped);
  });

  ['#search-photo', '#search-photo-cam'].forEach((sel) => $(sel).addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) searchByPhoto(f);
  }));
  $('#btn-export').addEventListener('click', exportBackup);
  $('#file-import').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) importBackup(f);
  });
  $('#btn-fingerprints').addEventListener('click', async () => {
    const st = $('#info-status');
    try {
      await loadModel();
      const n = await ensureEmbeddings(st);
      st.textContent = n ? `Fatto: ${n} impronte calcolate.` : 'Nessuna impronta mancante.';
      await reload();
    } catch (err) { st.textContent = 'Errore: ' + err.message; }
  });

  await reload();
  if (navigator.storage?.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
}

init().catch((err) => { document.body.insertAdjacentHTML('afterbegin', `<p style="color:red;padding:12px">Errore: ${esc(err.message)}</p>`); });
