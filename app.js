'use strict';

/* ---------- Costanti ---------- */
const COUNTRIES = ['Andorra', 'Austria', 'Belgio', 'Bulgaria', 'Cipro', 'Croazia', 'Estonia', 'Finlandia',
  'Francia', 'Germania', 'Grecia', 'Irlanda', 'Italia', 'Lettonia', 'Lituania', 'Lussemburgo', 'Malta',
  'Monaco', 'Paesi Bassi', 'Portogallo', 'San Marino', 'Slovacchia', 'Slovenia', 'Spagna',
  'Città del Vaticano', 'Comune UE'];
const DENOMS = ['1 cent', '2 cent', '5 cent', '10 cent', '20 cent', '50 cent', '1 €', '2 €', '5 €', '10 €', '20 €', 'Altro'];
const TYPES = ['Circolazione', 'Commemorativa nazionale', 'Commemorativa comune UE', 'Tiratura limitata / set', 'Altro'];

const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.6';
const EMB_MODEL = 'Xenova/dinov2-small';
const EMB_VER = 'dinov2s-1';   // cambia se cambia il modello: le impronte vecchie vengono ricalcolate

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Bandiere (file locali in flags/, da flagcdn.com) ---------- */
const FLAG_CODES = {
  'Andorra': 'ad', 'Austria': 'at', 'Belgio': 'be', 'Bulgaria': 'bg', 'Cipro': 'cy', 'Croazia': 'hr', 'Estonia': 'ee',
  'Finlandia': 'fi', 'Francia': 'fr', 'Germania': 'de', 'Grecia': 'gr', 'Irlanda': 'ie', 'Italia': 'it', 'Lettonia': 'lv',
  'Lituania': 'lt', 'Lussemburgo': 'lu', 'Malta': 'mt', 'Monaco': 'mc', 'Paesi Bassi': 'nl', 'Portogallo': 'pt',
  'San Marino': 'sm', 'Slovacchia': 'sk', 'Slovenia': 'si', 'Spagna': 'es', 'Città del Vaticano': 'va', 'Comune UE': 'eu',
};
const flagHtml = (country) => (FLAG_CODES[country] ? `<img class="flag" src="flags/${FLAG_CODES[country]}.png" alt="" width="18" height="12">` : '');

/** Miniatura Wikimedia a larghezza w (le originali pesano anche oltre 1 MB). */
function thumbUrl(url, w) {
  let m = url.match(/^(https:\/\/(?:upload|thumb)\.wikimedia\.org\/.+\/thumb\/.+)\/\d+px-([^/]+)$/);
  if (m) return `${m[1]}/${w}px-${m[2]}`;
  m = url.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/(?:commons|it))\/([0-9a-f]\/[0-9a-f]{2})\/([^/]+)$/);
  return m ? `${m[1]}/thumb/${m[2]}/${m[3]}/${w}px-${m[3]}${/\.svg$/i.test(m[3]) ? '.png' : ''}` : null;
}
/** <img> con miniatura; se Wikimedia la rifiuta (es. troppe richieste) ripiega su una più grande e poi sull'originale. */
function mkThumb(image, w) {
  const img = new Image();
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  const chain = [...new Set([thumbUrl(image.url, w), thumbUrl(image.url, 250), image.url].filter(Boolean))];
  let i = 0;
  img.src = chain[0];
  img.addEventListener('error', () => { if (++i < chain.length) img.src = chain[i]; });
  return img;
}

/* ---------- Foto ingrandita ---------- */
let zoomUrl = null;
function openZoom(imgEl) {
  $('#zoom-body').replaceChildren(imgEl);
  $('#zoom').showModal();
}
/** Ingrandisce una foto salvata (Blob). */
function zoomBlob(blob) {
  if (zoomUrl) URL.revokeObjectURL(zoomUrl);
  zoomUrl = URL.createObjectURL(blob);
  const img = new Image();
  img.alt = 'Foto ingrandita';
  img.src = zoomUrl;
  openZoom(img);
}
/** Ingrandisce l'immagine del catalogo (miniatura da 500 px, con ripiego sull'originale). */
function zoomCatalog(image) {
  const img = mkThumb(image, 500);
  img.loading = 'eager';
  img.alt = 'Foto ingrandita';
  openZoom(img);
}
/** Rende cliccabile un elemento per ingrandire la foto. */
function makeZoomable(el, open) {
  el.classList.add('zoomable');
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', 'Ingrandisci la foto');
  el.addEventListener('click', (ev) => { ev.stopPropagation(); open(); });
}

/* ---------- Distinzione visiva per tipo (circolazione / commemorative / speciali) ---------- */
const EU_RING = '<svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true">' +
  Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    return `<circle cx="${(10 + 7.5 * Math.sin(a)).toFixed(1)}" cy="${(10 - 7.5 * Math.cos(a)).toFixed(1)}" r="1.6" fill="currentColor"/>`;
  }).join('') + '</svg>';
const KINDS = {
  'Circolazione': { k: 'circ', label: 'Circolazione', icon: '' },
  'Commemorativa nazionale': { k: 'comm', label: 'Commemorativa', icon: '★' },
  'Commemorativa comune UE': { k: 'eu', label: 'Comune UE', icon: EU_RING },
  'Tiratura limitata / set': { k: 'set', label: 'Tiratura limitata', icon: '◆' },
};
const kindOf = (type) => KINDS[type] || null;
/** Etichetta colorata del tipo. full: usa il nome completo del tipo invece di quello breve. */
const kindPill = (type, full) => {
  const k = kindOf(type);
  if (!k) return '';
  return `<span class="kind kind-${k.k}">${k.icon ? `<i aria-hidden="true">${k.icon}</i>` : ''}${esc(full ? type : k.label)}</span>`;
};
/** Medaglietta sul bordo della moneta: solo per le speciali, le monete di circolazione restano "lisce". */
const kindMark = (type) => {
  const k = kindOf(type);
  return k && k.k !== 'circ' ? `<span class="mark mark-${k.k}" title="${esc(type)}">${k.icon}</span>` : '';
};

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

/* ---------- Impronte immagine (DINOv2 in locale) ---------- */
// DINOv2 è addestrato per confrontare l'aspetto visivo degli oggetti: molto più adatto
// delle etichette ImageNet di MobileNet a distinguere una moneta da un'altra.
let modelPromise = null;
function loadModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const tfm = await import(TRANSFORMERS_URL);
      tfm.env.allowLocalModels = false;
      const extractor = await tfm.pipeline('image-feature-extraction', EMB_MODEL);
      return { extractor, RawImage: tfm.RawImage };
    })();
    modelPromise.catch(() => { modelPromise = null; });
  }
  return modelPromise;
}

/** Disegna la moneta (ruotata di `deg`) in un canvas 224x224, solo dentro il cerchio. */
function coinCanvas(bmp, deg) {
  const S = 224;
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e8ebf0';
  ctx.fillRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(S / 2, S / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, -S / 2, -S / 2, S, S);
  ctx.restore();
  return c;
}

const unit = (v) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
};

/** Impronte della moneta a più rotazioni (la foto può essere ruotata rispetto a quella salvata). */
async function embedAngles(blob, angles) {
  const { extractor, RawImage } = await loadModel();
  const bmp = await createImageBitmap(blob);
  const out = [];
  try {
    for (const a of angles) {
      const res = await extractor(RawImage.fromCanvas(coinCanvas(bmp, a)));
      const [, n, d] = res.dims;
      const data = res.data;
      const cls = Array.from(data.subarray(0, d));
      const mean = new Array(d).fill(0);
      for (let i = 1; i < n; i++) for (let j = 0; j < d; j++) mean[j] += data[i * d + j] / (n - 1);
      out.push([...unit(cls), ...unit(mean)].map((x) => x / Math.SQRT2));
    }
  } finally {
    bmp.close();
  }
  return out;
}
async function embed(blob) {
  return (await embedAngles(blob, [0]))[0];
}
const cosine = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const needsEmb = (c) => c.photoFront && (!c.embedding || c.embVer !== EMB_VER);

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
  if (kindOf(c.type)) li.dataset.kind = kindOf(c.type).k;
  li.style.setProperty('--i', Math.min(opts.i || 0, 14));
  li.tabIndex = 0;
  li.setAttribute('role', 'button');
  li.setAttribute('aria-label', `${c.country} ${c.denomination} ${c.year || ''} ${c.type || ''}`.trim());
  const meter = opts.pct !== undefined;
  const face = c.photoFront
    ? `<div class="face" style="${thumbStyle(c.photoFront)}"></div>`
    : `<div class="face blank">${esc(c.denomination)}</div>`;
  li.innerHTML = `
    <div class="pocket">
      <div class="coin${meter ? ' meter' : ''}"${meter ? ` style="--p:${opts.pct}"` : ''}>${face}</div>
      ${kindMark(c.type)}
      ${c.quantity > 1 ? `<span class="qty">×${c.quantity}</span>` : ''}
    </div>
    <div class="cap">
      ${opts.country ? `<span class="cty">${flagHtml(c.country)}${esc(c.country)}</span>` : ''}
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
    .filter((c) => !q || [c.country, c.denomination, c.year, c.type, c.event, c.notes].join(' ').toLowerCase().includes(q))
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
      h.innerHTML = `<span class="country">${flagHtml(c.country)}${esc(c.country)}</span><span class="rule"></span><span class="n">${perCountry[c.country]}</span>`;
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
    .map(([k, v]) => `<div class="bar"><span class="k">${flagHtml(k)}${esc(k)}</span><span class="track"><i style="width:${Math.round((v / max) * 100)}%"></i></span><span class="v">${v}</span></div>`)
    .join('');
  $('#stats').innerHTML = coins.length
    ? `<div class="bigstat"><b>${total}</b><span>pezzi<br>in ${coins.length} schede</span></div><div class="bars">${bars}</div>`
    : '<p class="muted">Ancora nessuna moneta.</p>';
  $('#missing-count').textContent = coins.filter(needsEmb).length;
}

/** Unisce il testo di un evento alla descrizione, senza perdere nulla e senza duplicarlo. */
function mergeEventIntoNotes(event, notes) {
  const ev = (event || '').trim();
  const n = (notes || '').trim();
  if (!ev) return n;
  if (!n) return ev;
  return n.includes(ev) ? n : `${ev}\n\n${n}`;
}

async function reload() {
  coins = await dbAll();
  // le monete di circolazione non hanno un evento: il testo (es. il soggetto raffigurato) va nella descrizione.
  // Sistema anche le monete salvate prima e quelle importate da un vecchio backup.
  for (const c of coins.filter((x) => x.type === 'Circolazione' && x.event && x.event.trim())) {
    c.notes = mergeEventIntoNotes(c.event, c.notes);
    c.event = '';
    await dbPut(c);
  }
  refreshFilters();
  renderList();
  renderInfo();
}

/* ---------- Catalogo euro (data/euro-catalog.json, generato da tools/build-catalog.mjs) ---------- */
let catalog = null;
let catalogPromise = null;
function loadCatalog() {
  catalogPromise ||= fetch('data/euro-catalog.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('catalogo non disponibile'))))
    .then((j) => { catalog = j.coins; return catalog; })
    .catch(() => { catalogPromise = null; return []; });
  return catalogPromise;
}
const catalogById = (id) => (catalog || []).find((c) => c.id === id);
const fmtNum = (n) => Number(n).toLocaleString('it-IT');
const licenseLabel = (im) => (!im ? '' : im.license === 'Euro' ? 'immagine BCE' : im.license);

let pickedId = null;   // voce di catalogo confermata con "Seleziona" (è quella che si salva)
let previewId = null;  // voce solo in anteprima: non tocca i campi del form
let shownId = null;    // voce di cui la scheda è attualmente aperta
let curMintage = null; // tiratura (solo informativa) della voce di catalogo selezionata

/** Bandiera accanto all'etichetta Paese, quando il nome è valido. */
function updateCountryFlag() {
  const img = $('#country-flag');
  const code = FLAG_CODES[$('#country').value];
  img.hidden = !code;
  if (code) img.src = `flags/${code}.png`;
}

/** Campo informativo "Tiratura": visibile solo se il catalogo la conosce. */
function setMintage(n) {
  curMintage = n || null;
  $('#mintage-row').hidden = !curMintage;
  $('#mintage').value = curMintage ? `${fmtNum(curMintage)} pezzi` : '';
}

/** Il campo Descrizione cresce con il testo, così non serve la barra di scorrimento. */
function autosize(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 2 + 'px';
}
let autoNotes = '';    // ultima descrizione inserita automaticamente dal catalogo
let sugToken = 0;

/** La voce di catalogo vale per paese, taglio e (se indicato) anno. Le monete di circolazione valgono per un periodo. */
function catalogMatches(c, country, denom, year) {
  if ((country && c.country !== country) || c.denomination !== denom) return false;   // paese vuoto = qualsiasi paese
  if (!year) return true;
  if (c.year) return c.year === year;
  return (!c.yearFrom || year >= c.yearFrom) && (!c.yearTo || year <= c.yearTo);
}
const catalogYears = (c) => (c.year ? String(c.year) : c.yearFrom ? (c.yearTo && c.yearTo !== c.yearFrom ? `${c.yearFrom}–${c.yearTo}` : c.yearTo ? String(c.yearFrom) : `dal ${c.yearFrom}`) : '—');
const catalogSortKey = (c) => c.year || c.yearFrom || 0;

async function renderSuggestions() {
  const token = ++sugToken;
  const box = $('#cat-box');
  const country = $('#country').value;
  const denom = $('#denomination').value;
  const year = Number($('#year').value) || null;
  // senza paese si cerca per taglio e anno: l'anno serve, altrimenti l'elenco sarebbe enorme
  if (country ? !COUNTRIES.includes(country) : !year) { box.hidden = true; return; }
  const all = await loadCatalog();
  if (token !== sugToken) return;
  const list = all.filter((c) => catalogMatches(c, country, denom, year))
    .sort((a, b) => catalogSortKey(a) - catalogSortKey(b) || a.country.localeCompare(b.country) || a.type.localeCompare(b.type));
  // la voce scelta o in anteprima decade se non corrisponde più a paese, taglio o anno
  const stale = (id) => { const e = id && catalogById(id); return e && !catalogMatches(e, country, denom, year); };
  if (stale(pickedId)) { pickedId = null; setMintage(null); }
  if (stale(previewId)) previewId = null;
  if (!pickedId && !previewId) { $('#cat-sel').hidden = true; shownId = null; }
  box.hidden = list.length === 0;
  $('#cat-count').textContent = list.length ? `(${list.length})` : '';
  const ul = $('#cat-list');
  ul.innerHTML = '';
  list.forEach((c) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = c.id;
    b.className = `k-${(kindOf(c.type) || { k: 'circ' }).k}${c.id === (previewId || pickedId) ? ' on' : ''}`;
    const sub = [country ? '' : `${flagHtml(c.country)}${esc(c.country)}`, esc(c.series || ''), c.mintage ? `Tiratura ${fmtNum(c.mintage)}` : '']
      .filter(Boolean).join(' · ');
    b.innerHTML = `<span class="th"></span>
      <span class="t"><span class="ctop">${kindPill(c.type)}<b class="yr">${catalogYears(c)}</b></span>
      <span class="ev">${esc(c.event)}</span>${sub ? `<small>${sub}</small>` : ''}</span>`;
    if (c.image) b.querySelector('.th').appendChild(mkThumb(c.image, 120));
    b.addEventListener('click', () => previewCatalog(c));
    li.appendChild(b);
    ul.appendChild(li);
  });
}

function showPicked(e) {
  const sel = $('#cat-sel');
  shownId = e.id;
  sel.hidden = false;
  const desc = e.description || '';
  const short = desc.length > 230 ? desc.slice(0, 230).replace(/\s+\S*$/, '') + '…' : desc;
  sel.innerHTML = `<span class="cat-img"></span>
    <div class="txt">${kindPill(e.type)} <small>${flagHtml(e.country)}${esc(e.country)}</small><br><strong>${esc(e.event)}</strong>${e.series ? `<br><small>${esc(e.series)}</small>` : ''}${e.mintage ? `<br><small>Tiratura: ${fmtNum(e.mintage)} pezzi</small>` : ''}${short ? `<br>${esc(short)}` : ''}
    <div class="cat-actions">
      ${e.id === pickedId ? '<span class="cat-ok">✓ Selezionata</span>' : '<button type="button" class="btn primary" id="cat-select">Seleziona</button>'}
      ${e.image ? '<button type="button" class="btn" id="cat-use-img">Usa l\'immagine come foto</button>' : ''}
    </div></div>`;
  if (e.image) {
    const holder = sel.querySelector('.cat-img');
    holder.appendChild(mkThumb(e.image, 250));
    makeZoomable(holder, () => zoomCatalog(e.image));
  }
  const selBtn = $('#cat-select');
  if (selBtn) selBtn.addEventListener('click', () => pickCatalog(e));
  const btn = $('#cat-use-img');
  if (btn) btn.addEventListener('click', () => useCatalogImage(e));
}

/** Tocco su una voce: solo anteprima, i campi del form (e quindi i filtri) non cambiano. */
function previewCatalog(e) {
  const sel = $('#cat-sel');
  if (!sel.hidden && shownId === e.id) {   // secondo tocco sulla stessa voce: chiude la scheda
    sel.hidden = true;
    shownId = null;
    previewId = null;
  } else {
    previewId = e.id;
    showPicked(e);
  }
  document.querySelectorAll('#cat-list button').forEach((b) => b.classList.toggle('on', b.dataset.id === (previewId || pickedId)));
}

/**
 * Il campo Evento ha senso solo per le monete speciali. Per quelle di circolazione resta nascosto;
 * se contiene del testo (cambio di tipo), questo passa alla descrizione.
 */
function syncEventField(moveText) {
  const circ = $('#type').value === 'Circolazione';
  $('#event').closest('label').hidden = circ;
  if (circ && moveText && $('#event').value.trim()) {
    $('#notes').value = mergeEventIntoNotes($('#event').value, $('#notes').value);
    $('#event').value = '';
    autosize($('#notes'));
  }
}

/** "Seleziona": conferma la voce e precompila i campi. */
function pickCatalog(e) {
  pickedId = e.id;
  previewId = e.id;
  $('#country').value = e.country;   // utile quando si è cercato senza indicare il paese
  $('#country').setCustomValidity('');
  updateCountryFlag();
  if (e.year) $('#year').value = e.year;
  $('#type').value = e.type;
  // monete di circolazione: nessun evento, il soggetto raffigurato (nel catalogo è in "event") va nella descrizione
  const circ = e.type === 'Circolazione';
  $('#event').value = circ ? '' : e.event;
  syncEventField(false);
  const text = circ ? [e.event, e.description].filter(Boolean).join('\n\n') : (e.description || '');
  // la descrizione sostituisce il testo solo se vuoto o inserito in automatico da una scelta precedente
  const notes = $('#notes');
  if (!notes.value.trim() || notes.value === autoNotes) { notes.value = text; autoNotes = notes.value; autosize(notes); }
  setMintage(e.mintage);
  showPicked(e);
  renderSuggestions();
}

async function useCatalogImage(e) {
  const st = $('#form-status');
  st.textContent = 'Scarico l\'immagine…';
  try {
    const res = await fetch(e.image.url, { mode: 'cors' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await resizeImage(await res.blob(), 800);
    newFront = blob;
    setPreview($('#prev-front'), blob);
    st.textContent = '';
  } catch (err) {
    st.textContent = 'Immagine non scaricabile (sei offline?).';
  }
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

/* ---- Modifiche non salvate ---- */
const leaveDlg = $('#leave');
let formSnap = '';   // stato del form all'apertura, per capire se è stato modificato
const formState = () => JSON.stringify([
  $('#country').value, $('#denomination').value, $('#year').value, $('#type').value,
  $('#event').value, $('#quantity').value, $('#notes').value, pickedId || '', newFront ? 1 : 0,
]);
const formDirty = () => formState() !== formSnap;

/** Chiude il form senza chiedere nulla (dopo salvataggio, eliminazione o scarto). */
function closeForm() {
  formSnap = formState();   // da qui in poi il form risulta "pulito": nessun avviso alla chiusura
  dlg.close();
}

/** Esce dal form e, se si stava modificando una moneta, torna alla sua pagina di dettaglio. */
function leaveForm() {
  closeForm();
  if (editing) openDetail(coins.find((c) => c.id === editing.id) || editing);
}

/** Esce dal form; se ci sono modifiche non salvate chiede prima conferma. */
function requestLeaveForm() {
  if (!formDirty()) { leaveForm(); return; }
  if (!leaveDlg.open) leaveDlg.showModal();
  $('#leave-title').focus();
}

function openForm(coin) {
  editing = coin || null;
  newFront = null;
  prevUrls.forEach(URL.revokeObjectURL);
  prevUrls = [];
  $('#dlg-title').textContent = coin ? 'Modifica moneta' : 'Nuova moneta';
  $('#country').value = coin?.country || '';
  $('#country').setCustomValidity('');
  updateCountryFlag();
  $('#denomination').value = coin?.denomination || '2 €';
  $('#year').value = coin?.year || '';
  $('#type').value = coin?.type || TYPES[0];
  $('#event').value = coin?.event || '';
  $('#quantity').value = coin?.quantity || 1;
  $('#notes').value = coin?.notes || '';
  $('#form-status').textContent = '';
  pickedId = coin?.catalogId || null;
  setMintage(pickedId ? coin?.mintage : null);
  previewId = null;
  shownId = null;
  autoNotes = '';
  $('#cat-sel').hidden = true;
  $('#cat-box').hidden = true;
  if (pickedId) loadCatalog().then(() => { const e = catalogById(pickedId); if (e) showPicked(e); });
  renderSuggestions();
  $('#btn-delete').hidden = !coin;
  $('#btn-save').disabled = false;
  setPreview($('#prev-front'), coin?.photoFront);
  syncEventField(false);
  formSnap = formState();
  dlg.showModal();
  autosize($('#notes'));
  // evita che il focus automatico sul primo campo apra subito i suggerimenti del paese
  $('#dlg-title').focus();
}

async function saveForm(e) {
  e.preventDefault();
  syncEventField(true);   // una moneta di circolazione non salva mai un evento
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
    quantity: Math.max(1, Number($('#quantity').value) || 1),
    notes: $('#notes').value.trim(),
    updatedAt: Date.now(),
  };
  delete rec.condition;   // campo rimosso dall'app
  if (pickedId) await loadCatalog();   // evita di perdere il collegamento se il catalogo non è ancora caricato
  const picked = pickedId && catalogById(pickedId);
  const linked = picked && catalogMatches(picked, rec.country, rec.denomination, rec.year || null);
  rec.catalogId = linked ? pickedId : undefined;
  rec.mintage = linked ? curMintage || picked.mintage || undefined : undefined;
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
  closeForm();
  await reload();
  toast('Moneta salvata');
  // l'impronta per la ricerca da foto si calcola in secondo piano, senza far attendere
  if (needsEmb(rec)) embedLater(id, rec.photoRev);
  if (!isNew) openDetail(coins.find((c) => c.id === id));
}

async function embedLater(id, rev) {
  try {
    const rec = await dbGet(id);
    if (!rec || !needsEmb(rec)) return;
    const emb = await embed(rec.photoFront);
    const latest = await dbGet(id);
    if (latest && latest.photoRev === rev && needsEmb(latest)) {
      latest.embedding = emb;
      latest.embVer = EMB_VER;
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
    <div class="hero"${kindOf(coin.type) ? ` data-kind="${kindOf(coin.type).k}"` : ''}><div class="pocket"><div class="coin">${face}</div>${kindMark(coin.type)}</div></div>
    <div class="label">
      <div class="kind-row">${kindPill(coin.type, true)}</div>
      <span class="eyebrow">${flagHtml(coin.country)}${esc(coin.country)}</span>
      <h2 class="detail-title">${esc(coin.denomination)}${coin.year ? `<small>${esc(coin.year)}</small>` : ''}</h2>
      ${coin.event ? `<p class="event">${esc(coin.event)}</p>` : ''}
      <div class="dl">
        ${row('Tipo', coin.type)}
        ${row('Quantità', coin.quantity)}
        ${row('Tiratura', coin.mintage ? `${fmtNum(coin.mintage)} pezzi` : '')}
      </div>
      ${coin.notes ? `<p class="cat-extra notes">${esc(coin.notes)}</p>` : ''}
      <div id="detail-cat" class="cat-extra"></div>
    </div>`;
  detail.showModal();
  $('#detail-title-focus').focus();
  if (coin.photoFront) makeZoomable(detail.querySelector('.face'), () => zoomBlob(coin.photoFront));
  enhanceDetail(coin);
}

/** Aggiunge alla scheda descrizione, dati di emissione e (senza foto propria) l'immagine del catalogo. */
async function enhanceDetail(coin) {
  if (!coin.catalogId) return;
  await loadCatalog();
  const e = catalogById(coin.catalogId);
  const box = $('#detail-cat');
  if (!e || !box || detailCoin !== coin) return;
  const dl = detail.querySelector('.dl');
  if (dl && e.mintage && !coin.mintage) {   // monete salvate prima che la tiratura venisse registrata
    dl.insertAdjacentHTML('beforeend', `<div class="dl-row"><span class="k">Tiratura</span><span class="lead"></span><span class="v">${esc(fmtNum(e.mintage))} pezzi</span></div>`);
  }
  const meta = [
    e.series ? `Serie: ${e.series}` : '',
    e.issued ? `Emissione: ${new Date(e.issued).toLocaleDateString('it-IT')}` : '',
    e.designer ? `Disegnatore: ${e.designer}` : '',
  ].filter(Boolean).map(esc).join(' · ');
  const imgCredit = e.image
    ? ` Immagine: <a href="${esc(e.image.page)}" target="_blank" rel="noopener">${esc(licenseLabel(e.image))}</a>${e.image.author && e.image.license !== 'Euro' ? ', ' + esc(e.image.author) : ''}.`
    : '';
  // la descrizione del catalogo è già nel campo Descrizione della moneta; la mostro qui solo se quel campo è vuoto
  box.innerHTML = `${e.description && !coin.notes ? `<p>${esc(e.description)}</p>` : ''}
    ${meta ? `<p class="src">${meta}</p>` : ''}
    <p class="src">Fonte: <a href="${esc(e.source)}" target="_blank" rel="noopener">Wikipedia</a> (CC BY-SA 4.0).${imgCredit}</p>`;
  if (!coin.photoFront && e.image) {
    const face = detail.querySelector('.face');
    if (face) {
      face.classList.remove('blank');
      face.textContent = '';
      face.style.backgroundImage = `url("${thumbUrl(e.image.url, 500) || e.image.url}")`;
      makeZoomable(face, () => zoomCatalog(e.image));
    }
  }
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
  closeForm();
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
  const todo = coins.filter(needsEmb);
  for (let i = 0; i < todo.length; i++) {
    statusEl.textContent = `Calcolo impronte ${i + 1}/${todo.length}…`;
    todo[i].embedding = await embed(todo[i].photoFront);
    todo[i].embVer = EMB_VER;
    await dbPut(todo[i]);
  }
  return todo.length;
}

let searchBlob = null;   // ultima foto cercata, riusabile per una nuova moneta

/** Apre il form "Nuova moneta" con la foto della ricerca già inserita. */
function addFromSearch() {
  if (!searchBlob) return;
  const blob = searchBlob;
  openForm(null);
  newFront = blob;
  setPreview($('#prev-front'), blob);
}

async function searchByPhoto(file) {
  const status = $('#search-status');
  const results = $('#search-results');
  results.innerHTML = '';
  urls.forEach(URL.revokeObjectURL);
  urls = [];
  searchBlob = null;
  $('#search-add').hidden = true;
  try {
    const blob = await cropPhoto(await resizeImage(file, 1200));
    if (!blob) { status.textContent = ''; return; }
    searchBlob = blob;
    $('#search-add').hidden = false;
    const u = URL.createObjectURL(blob);
    urls.push(u);
    $('#search-preview').innerHTML = `<div class="pocket xl"><div class="coin"><div class="face" style="background-image:url('${u}')"></div></div></div>`;
    status.textContent = 'Caricamento modello (la prima volta serve connessione, circa 25 MB)…';
    await loadModel();
    await ensureEmbeddings(status);
    status.textContent = 'Confronto…';
    // la foto può essere ruotata rispetto a quella salvata: provo 12 rotazioni e tengo la migliore
    const qs = await embedAngles(blob, Array.from({ length: 12 }, (_, i) => i * 30));
    const ranked = coins
      .filter((c) => c.embedding && c.embVer === EMB_VER)
      .map((c) => ({ c, s: Math.max(...qs.map((q) => cosine(q, c.embedding))) }))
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

/* ---------- Schermata d'apertura ---------- */
(function splash() {
  const s = $('#splash');
  if (!s) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hide = () => {
    if (s.classList.contains('hide')) return;
    s.classList.add('hide');
    setTimeout(() => s.remove(), 700);
  };
  s.addEventListener('click', hide); // un tocco la salta
  setTimeout(hide, reduce ? 600 : 2200);
})();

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
  ['#country', '#denomination', '#year'].forEach((s) => $(s).addEventListener('input', renderSuggestions));
  $('#country').addEventListener('input', updateCountryFlag);
  $('#notes').addEventListener('input', (e) => autosize(e.target));
  $('#denomination').addEventListener('change', renderSuggestions);
  $('#type').addEventListener('change', () => syncEventField(true));
  setupTabs();

  ['#q', '#f-country', '#f-denom', '#f-type'].forEach((s) => $(s).addEventListener('input', renderList));
  $('#fab').addEventListener('click', () => openForm(null));
  $('#form').addEventListener('submit', saveForm);
  $('#btn-cancel').addEventListener('click', requestLeaveForm);
  closeOnBackdrop(dlg, requestLeaveForm);
  // Esc o tasto indietro: stessa conferma. Se il browser non permette di annullare la chiusura,
  // il form viene riaperto subito con i dati ancora dentro.
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); requestLeaveForm(); });
  dlg.addEventListener('close', () => {
    // l'evento arriva in ritardo: se nel frattempo il form è stato riaperto non si fa nulla
    if (!dlg.open && formDirty()) { dlg.showModal(); requestLeaveForm(); }
  });
  $('#leave-stay').addEventListener('click', () => leaveDlg.close());
  $('#leave-discard').addEventListener('click', () => { leaveDlg.close(); leaveForm(); });
  $('#leave-save').addEventListener('click', () => { leaveDlg.close(); $('#form').requestSubmit(); });
  closeOnBackdrop(leaveDlg, () => leaveDlg.close());
  window.addEventListener('beforeunload', (e) => { if (dlg.open && formDirty()) { e.preventDefault(); e.returnValue = ''; } });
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

  // foto ingrandita: si chiude con un tocco ovunque, con la X o con Esc
  const zoomDlg = $('#zoom');
  zoomDlg.addEventListener('click', () => zoomDlg.close());
  zoomDlg.addEventListener('close', () => {
    $('#zoom-body').replaceChildren();
    if (zoomUrl) { URL.revokeObjectURL(zoomUrl); zoomUrl = null; }
  });
  // anteprima nel form: ingrandisce la foto in uso (nuova o già salvata)
  makeZoomable($('#prev-coin'), () => { const b = newFront || editing?.photoFront; if (b) zoomBlob(b); });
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

  $('#search-add').addEventListener('click', addFromSearch);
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
