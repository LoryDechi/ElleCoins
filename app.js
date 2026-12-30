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

function coinCard(c, extra = '') {
  const li = document.createElement('li');
  li.className = 'card';
  li.innerHTML = `
    <div class="thumb" style="${thumbStyle(c.photoFront)}"></div>
    <div class="info">
      <div class="title">${esc(c.country)} · ${esc(c.denomination)}${c.year ? ' · ' + esc(c.year) : ''}</div>
      <div class="sub">${esc(c.event || c.type)}</div>
    </div>
    ${extra}`;
  li.addEventListener('click', () => openForm(c));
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

  const list = $('#list');
  list.innerHTML = '';
  rows.forEach((c) => list.appendChild(coinCard(c, c.quantity > 1 ? `<span class="badge">×${c.quantity}</span>` : '')));
  $('#empty').hidden = coins.length > 0;
  const pieces = rows.reduce((s, c) => s + (c.quantity || 1), 0);
  $('#count').textContent = coins.length ? `${rows.length} schede · ${pieces} pezzi` : '';
}

function renderInfo() {
  const byCountry = {};
  coins.forEach((c) => { byCountry[c.country] = (byCountry[c.country] || 0) + (c.quantity || 1); });
  const total = Object.values(byCountry).reduce((a, b) => a + b, 0);
  $('#stats').innerHTML =
    `<div class="stat-row"><strong>Totale pezzi</strong><strong>${total}</strong></div>` +
    `<div class="stat-row"><span>Schede distinte</span><span>${coins.length}</span></div>` +
    Object.entries(byCountry).sort().map(([k, v]) => `<div class="stat-row"><span>${esc(k)}</span><span>${v}</span></div>`).join('');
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
  if (newFront) { rec.photoFront = newFront; rec.embedding = null; }

  if (rec.photoFront && !rec.embedding) {
    status.textContent = 'Calcolo l\'impronta della foto…';
    try { rec.embedding = await embed(rec.photoFront); }
    catch (err) { console.warn(err); status.textContent = 'Impronta non calcolata (serve connessione la prima volta). Puoi farlo più tardi da Info.'; await new Promise((r) => setTimeout(r, 1500)); }
  }
  try {
    await dbPut(rec);
  } catch (err) {
    status.textContent = 'Errore nel salvataggio: ' + err.message;
    btn.disabled = false;
    return;
  }
  dlg.close();
  await reload();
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
    const blob = await resizeImage(f);
    setter(blob);
    setPreview($(imgSel), blob);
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
    const blob = await resizeImage(file);
    const u = URL.createObjectURL(blob);
    urls.push(u);
    $('#search-preview').innerHTML = `<img src="${u}" alt="Foto cercata">`;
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
    status.textContent = 'Le più simili nella tua collezione:';
    ranked.forEach(({ c, s }) => results.appendChild(coinCard(c, `<span class="score">${Math.round(Math.max(0, s) * 100)}%</span>`)));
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
  $('#btn-cancel').addEventListener('click', () => dlg.close());
  $('#btn-delete').addEventListener('click', deleteCoin);
  bindPhoto('#photo-front', '#prev-front', (b) => { newFront = b; });

  $('#search-photo').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) searchByPhoto(f);
  });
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
