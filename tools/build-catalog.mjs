// Genera data/euro-catalog.json a partire da it.wikipedia.org (testi CC BY-SA 4.0)
// e dai metadati di licenza dei file immagine. Le immagini NON vengono scaricate:
// il catalogo conserva solo URL, licenza e autore. Uso: node build-catalog.mjs
import * as cheerio from 'cheerio';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(HERE, '.cache');   // pagine già scaricate (--refresh per ignorarle)
const REFRESH = process.argv.includes('--refresh');

const UA = 'euro-coins-app/0.1 (personal project; catalogo euro)';
const API = 'https://it.wikipedia.org/w/api.php';
const FIRST_YEAR = 2004;
const LAST_YEAR = new Date().getFullYear();
const THUMB_W = 400;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(params) {
  const url = API + '?' + new URLSearchParams({ format: 'json', ...params });
  const cacheFile = path.join(CACHE_DIR, createHash('sha1').update(url).digest('hex') + '.json');
  if (!REFRESH) { try { return JSON.parse(await readFile(cacheFile, 'utf8')); } catch { /* non in cache */ } }
  for (let i = 0; i < 6; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.ok) {
      const data = await res.json();
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(cacheFile, JSON.stringify(data));
      return data;
    }
    const ra = Number(res.headers.get('retry-after')) || 0;
    await wait(Math.max(ra * 1000, 8000 * (i + 1)));
  }
  throw new Error('API non raggiungibile: ' + url);
}

// Nomi come nell'app (COUNTRIES in app.js)
const COUNTRY_MAP = {
  'città del vaticano': 'Città del Vaticano', vaticano: 'Città del Vaticano', 'stato della città del vaticano': 'Città del Vaticano',
  'paesi bassi': 'Paesi Bassi', olanda: 'Paesi Bassi', 'san marino': 'San Marino', 'repubblica di san marino': 'San Marino',
  'principato di monaco': 'Monaco', 'principato di andorra': 'Andorra',
};
const KNOWN = ['Andorra', 'Austria', 'Belgio', 'Bulgaria', 'Cipro', 'Croazia', 'Estonia', 'Finlandia', 'Francia', 'Germania',
  'Grecia', 'Irlanda', 'Italia', 'Lettonia', 'Lituania', 'Lussemburgo', 'Malta', 'Monaco', 'Paesi Bassi', 'Portogallo',
  'San Marino', 'Slovacchia', 'Slovenia', 'Spagna', 'Città del Vaticano'];
function normCountry(raw) {
  const t = raw.replace(/\s+/g, ' ').trim();
  const k = t.toLowerCase();
  if (COUNTRY_MAP[k]) return COUNTRY_MAP[k];
  const hit = KNOWN.find((c) => c.toLowerCase() === k);
  return hit || t;
}

const clean = ($el) => {
  const c = $el.clone();
  c.find('sup.reference, style, .mw-editsection').remove();
  c.find('br').replaceWith(' — ');
  return c.text().replace(/\[\d+\]/g, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').replace(/(\s—)+\s*$/, '').trim();
};
const fileNameFromHref = (h) => decodeURIComponent((h || '').replace(/^.*\/wiki\/File:/, '')).replace(/_/g, ' ');
const parseDate = (txt) => {
  const m = txt.match(/(\d{1,2})\s*(?:º|°)?\s+([a-zà]+)\s+(\d{4})/i);
  if (!m) return '';
  const mesi = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const i = mesi.indexOf(m[2].toLowerCase());
  return i < 0 ? '' : `${m[3]}-${String(i + 1).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
};

async function parseYear(year) {
  const title = `2 euro commemorativi emessi nel ${year}`;
  const j = await api({ action: 'parse', prop: 'text', page: title, redirects: '1' });
  if (!j.parse) return { title, coins: [], missing: true };
  const $ = cheerio.load(j.parse.text['*']);
  const out = [];
  $('table.wikitable').each((_, table) => {
    const rows = $(table).find('tr').toArray();
    const head = $(rows[0]).children('th').toArray().map((c) => $(c).text().trim().toLowerCase());
    // colonne attese: Immagine, Paese, Tema, Tiratura, Emissione[, Disegnatore]
    if (!(head[0] || '').startsWith('immagine') || !(head[1] || '').startsWith('paese') || !(head[2] || '').startsWith('tema')) return;
    const isCoinImg = (cell) => {
      const href = $(cell).find('a.mw-file-description').attr('href') || '';
      return !!href && !/File:Flag_of_/i.test(href);
    };
    let lastFile = '';
    let last = null;
    let common = null;           // contesto di emissione comune (riga "Unione europea")
    const tableCoins = [];
    for (const r of rows.slice(1)) {
      const cells = $(r).children('th,td').toArray();
      if (cells.length === 1) { // riga descrizione
        const t = clean($(cells[0]));
        if (last && /^descrizione/i.test(t)) last.description = t.replace(/^descrizione:?\s*/i, '');
        continue;
      }
      if (cells.length < 4) continue;
      const hasImg = isCoinImg(cells[0]);   // altrimenti l'immagine è condivisa via rowspan
      const b = hasImg ? 0 : -1;
      const cell = (i) => (cells[b + i] ? $(cells[b + i]) : null);
      if (hasImg) lastFile = fileNameFromHref($(cells[0]).find('a.mw-file-description').attr('href'));
      const rawCountry = clean(cell(1));
      if (!rawCountry) continue;
      const isEU = /^unione europea$/i.test(rawCountry);
      const entry = {
        country: normCountry(rawCountry), year,
        event: clean(cell(2)),
        legend: '',
        description: '',
        mintage: Number((cell(3) ? clean(cell(3)) : '').replace(/[^\d]/g, '')) || null,
        issued: cell(4) ? parseDate(clean(cell(4))) : '',
        designer: cell(5) ? clean(cell(5)) : '',
        file: lastFile,
        common: false,
        source: `https://it.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      };
      if (isEU) { common = entry; last = entry; continue; }   // riga di intestazione dell'emissione comune
      if (common) { entry.common = true; entry.legend = entry.event; entry.event = common.event; entry.commonRef = common; }
      tableCoins.push(entry);
      last = entry;
    }
    tableCoins.forEach((e) => {
      if (e.commonRef) { e.description = e.commonRef.description; if (!e.designer) e.designer = e.commonRef.designer; delete e.commonRef; }
      out.push(e);
    });
  });
  return { title, coins: out };
}

async function imageInfo(files) {
  const info = {};
  const list = [...new Set(files.filter(Boolean))];
  for (let i = 0; i < list.length; i += 40) {
    const chunk = list.slice(i, i + 40);
    const j = await api({
      action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: String(THUMB_W),
      iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|Credit|NonFree',
      titles: chunk.map((f) => 'File:' + f).join('|'),
    });
    const norm = {};
    (j.query.normalized || []).forEach((n) => { norm[n.to] = n.from; });
    for (const p of Object.values(j.query.pages || {})) {
      const ii = p.imageinfo && p.imageinfo[0];
      if (!ii) continue;
      const m = ii.extmetadata || {};
      const strip = (h) => cheerio.load(`<i>${h || ''}</i>`)('i').text().replace(/\s+/g, ' ').trim();
      const key = (norm[p.title] || p.title).replace(/^File:/, '');
      info[key] = {
        url: (ii.thumburl || ii.url || '').replace(/\?.*$/, ''), page: ii.descriptionurl,
        license: m.LicenseShortName?.value || '', licenseUrl: m.LicenseUrl?.value || '',
        author: [strip(m.Artist?.value), strip(m.Credit?.value)].find((a) => a && !/nessun autore|non è stato specificato/i.test(a)) || '',
        nonFree: !!m.NonFree?.value,
      };
    }
    await wait(300);
  }
  return info;
}

/* ---------- Monete di circolazione (pagine "Monete euro <aggettivo>") ---------- */
const COUNTRY_PAGES = {
  italiane: 'Italia', francesi: 'Francia', tedesche: 'Germania', spagnole: 'Spagna', portoghesi: 'Portogallo', greche: 'Grecia',
  belghe: 'Belgio', olandesi: 'Paesi Bassi', lussemburghesi: 'Lussemburgo', irlandesi: 'Irlanda', austriache: 'Austria',
  finlandesi: 'Finlandia', slovene: 'Slovenia', cipriote: 'Cipro', maltesi: 'Malta', slovacche: 'Slovacchia', estoni: 'Estonia',
  lettoni: 'Lettonia', lituane: 'Lituania', croate: 'Croazia', bulgare: 'Bulgaria', andorrane: 'Andorra',
  monegasche: 'Monaco', sammarinesi: 'San Marino', vaticane: 'Città del Vaticano',
};
// Primo anno di conio delle monete euro nazionali (adozione dell'euro; Andorra: accordo monetario)
const FIRST_COINAGE = {
  Italia: 2002, Germania: 2002, Portogallo: 2002, Grecia: 2002, Irlanda: 2002, Austria: 2002,
  Slovenia: 2007, Cipro: 2008, Malta: 2008, Slovacchia: 2009, Estonia: 2011, Lettonia: 2014, Lituania: 2015,
  Croazia: 2023, Bulgaria: 2026, Andorra: 2014,
};
const DENOM_BY_CENTS = { 1: '1 cent', 2: '2 cent', 5: '5 cent', 10: '10 cent', 20: '20 cent', 50: '50 cent', 100: '1 €', 200: '2 €' };
const denomOf = (t) => {
  const m = t.replace(/\u00a0/g, ' ').trim().match(/^\u20ac?\s*(\d+),(\d\d)\s*\u20ac?$/);
  return m ? DENOM_BY_CENTS[Number(m[1]) * 100 + Number(m[2])] || null : null;
};
function parseYears(label) {
  let m = label.match(/(\d{4})\s*[-–]\s*(\d{4})/);
  if (m) return [Number(m[1]), Number(m[2])];
  m = label.match(/dal\s+(\d{4})/i) || label.match(/(\d{4})\s*[-–]\s*(?:oggi|\))/i);
  if (m) return [Number(m[1]), null];
  m = label.match(/\((\d{4})\)/);            // anno singolo (es. restyling 2008, sede vacante 2005)
  if (m) return [Number(m[1]), Number(m[1])];
  return [null, null];
}

async function parseCountryCirculation(suffix, country) {
  const title = `Monete euro ${suffix}`;
  const j = await api({ action: 'parse', prop: 'text', page: title, redirects: '1' });
  if (!j.parse) return { title, coins: [], missing: true };
  const $ = cheerio.load(j.parse.text['*']);
  $('sup.reference, .mw-editsection, style, .toc').remove();
  const source = `https://it.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
  const out = [];
  let inSection = false, h3 = '', h4 = '';
  $('h2, h3, h4, table.wikitable').each((_, el) => {
    const $el = $(el);
    if (el.tagName === 'h2') { inSection = /faccia nazionale/i.test($el.text()); h3 = h4 = ''; return; }
    if (!inSection) return;
    if (el.tagName === 'h3') { h3 = $el.text().trim(); h4 = ''; return; }
    if (el.tagName === 'h4') { h4 = $el.text().trim(); return; }
    // tabella: righe con tagli, immagini e didascalie
    const label = [h3, h4].filter(Boolean).join(' / ');
    let [yFrom, yTo] = parseYears(h4);
    if (yFrom === null) [yFrom, yTo] = parseYears(h3);
    // paesi con una sola serie: la pagina non riporta anni, si parte dal primo anno di conio con l'euro
    if (yFrom === null) yFrom = FIRST_COINAGE[country] ?? null;
    let cur = null, pending = null;
    const flush = () => { if (pending) { out.push(...pending); pending = null; } };
    const expand = (cells) => cells.flatMap((c) => Array(Number($(c).attr('colspan')) || 1).fill(c));
    $el.find('tr').each((__, tr) => {
      const cells = expand($(tr).children('th,td').toArray());
      const texts = cells.map((c) => clean($(c)));
      const dens = texts.map(denomOf);
      const others = texts.filter((t, i) => !dens[i] && t && !/^bordo/i.test(t));
      if (dens.some(Boolean) && !others.length) { flush(); cur = dens; pending = []; return; }
      if (!cur) return;
      const withImg = cells.some((c) => $(c).find('a.mw-file-description').length);
      if (withImg) {
        cells.forEach((c, i) => {
          if (!cur[i] || pending.some((p) => p.denomination === cur[i])) return;
          const href = $(c).find('a.mw-file-description').first().attr('href');
          if (!href) return;
          pending.push({
            country, denomination: cur[i], series: label, yearFrom: yFrom, yearTo: yTo, caption: '', file: fileNameFromHref(href), source,
          });
        });
      } else if (pending && pending.length) {
        cells.forEach((c, i) => {
          const p = cur[i] && pending.find((x) => x.denomination === cur[i] && !x.caption);
          if (p) p.caption = texts[i];
        });
      }
    });
    flush();
  });
  return { title, coins: out };
}

const all = [];
const missing = [];
for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
  const r = await parseYear(y);
  if (r.missing) { missing.push(y); continue; }
  console.log(y, r.coins.length, 'monete');
  all.push(...r.coins);
  await wait(2000);
}

const circ = [];
const circMissing = [];
for (const [suffix, country] of Object.entries(COUNTRY_PAGES)) {
  const r = await parseCountryCirculation(suffix, country);
  if (r.missing) { circMissing.push(country); continue; }
  const per = {};
  r.coins.forEach((c) => { per[c.series] = (per[c.series] || 0) + 1; });
  console.log(country.padEnd(20), r.coins.length, 'tagli', JSON.stringify(per));
  circ.push(...r.coins);
  await wait(2000);
}

const info = await imageInfo([...all, ...circ].map((c) => c.file));
// Wikipedia lascia segnaposto (es. "Descrizione: in futuro.") per le monete non ancora emesse:
// se tolta la frase fissa sull'anello con le 12 stelle non resta testo utile, la descrizione resta vuota.
const RING_SENTENCE = /\s*Sull['’]anello esterno della moneta figurano le 12 stelle della bandiera dell['’]Unione europea\.?\s*$/i;
const cleanDescription = (d) => {
  const core = (d || '').replace(RING_SENTENCE, '').replace(/[\s.]+$/, '').trim();
  if (core.length < 25 || /^(in futuro|da definire|n\.?\s?d\.?)$/i.test(core)) return '';
  return d.replace(/^(\P{L}*)(\p{L})/u, (_, pre, ch) => pre + ch.toUpperCase());   // iniziale maiuscola
};
const seq = {};
const coins = all.map((c) => {
  const im = info[c.file];
  const base = `${c.country}-2eur-${c.year}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
  seq[base] = (seq[base] || 0) + 1;
  return {
    id: `${base}-${seq[base]}`,
    country: c.country,
    denomination: '2 €',
    year: c.year,
    type: c.common ? 'Commemorativa comune UE' : 'Commemorativa nazionale',
    event: c.event,
    legend: c.legend || undefined,
    description: cleanDescription(c.description),
    mintage: c.mintage,
    issued: c.issued,
    designer: c.designer,
    image: im && !im.nonFree ? { url: im.url, page: im.page, license: im.license, licenseUrl: im.licenseUrl, author: im.author } : null,
    source: c.source,
  };
});

const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
circ.forEach((c) => {
  const im = info[c.file];
  const base = `${slug(c.country)}-circ-${slug(c.denomination)}`;
  seq[base] = (seq[base] || 0) + 1;
  coins.push({
    id: `${base}-${seq[base]}`,
    country: c.country,
    denomination: c.denomination,
    year: null,
    yearFrom: c.yearFrom,
    yearTo: c.yearTo,
    type: 'Circolazione',
    series: c.series || undefined,
    event: c.caption,
    description: '',
    image: im && !im.nonFree ? { url: im.url, page: im.page, license: im.license, licenseUrl: im.licenseUrl, author: im.author } : null,
    source: c.source,
  });
});

const out = {
  meta: {
    generatedAt: new Date().toISOString(),
    sources: 'it.wikipedia.org — "2 euro commemorativi emessi nel <anno>" e "Monete euro <aggettivo>"',
    textLicense: 'CC BY-SA 4.0',
    textLicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/deed.it',
    imagesNote: 'Le immagini non sono incluse: sono collegate a Wikimedia, ciascuna con la propria licenza (campo image.license).',
  },
  coins,
};
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
await mkdir(dir, { recursive: true });
await writeFile(path.join(dir, 'euro-catalog.json'), JSON.stringify(out, null, 1));
console.log('\nTotale', coins.length, '(circolazione', circ.length + ')', '| senza immagine', coins.filter((c) => !c.image).length, '| anni mancanti', missing.join(',') || '-', '| paesi circolazione mancanti', circMissing.join(',') || '-');
const lic = {};
coins.forEach((c) => { const l = c.image?.license || '(nessuna)'; lic[l] = (lic[l] || 0) + 1; });
console.log('Licenze immagini:', lic);
const cty = {};
coins.forEach((c) => { cty[c.country] = (cty[c.country] || 0) + 1; });
console.log('Paesi:', cty);
