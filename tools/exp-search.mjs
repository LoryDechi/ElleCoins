// Esperimento: quale combinazione di impronte DINOv2 riconosce meglio una moneta fotografata?
// Riferimenti = immagini del catalogo; interrogazioni = stesse monete "fotografate" (rotazione, zoom, luce, sfocatura).
// Serve solo per tarare la ricerca da foto dell'app (vedi COIN_ZOOM, REF_VIEWS in app.js), non per l'app stessa.
//   npm install @huggingface/transformers sharp --no-save
//   Variabili: NREF (n. riferimenti), AUG (rot,zoom,light,blur), BZ (ingrandimento di base), GRAY=1, MV=1|9 (viste dei
//   riferimenti), QUICK=1 (solo foto dritta), RES (lato del canvas). Risultati in .cache/exp-results-<RES>.json.
import sharp from 'sharp';
import { pipeline, RawImage } from '@huggingface/transformers';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const IMG_DIR = path.join(HERE, '.cache', 'img');
mkdirSync(IMG_DIR, { recursive: true });
const S = Number(process.env.RES || 224);
const BG = { r: 232, g: 235, b: 240 };
const N_REF = Number(process.env.NREF || 100);
const AUG = (process.env.AUG || 'rot,zoom,light,blur').split(',');
const GRAY = process.env.GRAY === '1';
const QUICK = process.env.QUICK === '1';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- insieme di test ----------
const all = JSON.parse(readFileSync(path.join(HERE, '..', 'data', 'euro-catalog.json'), 'utf8')).coins.filter((c) => c.image);
const comm = all.filter((c) => c.type === 'Commemorativa nazionale');
const circ = all.filter((c) => c.type === 'Circolazione' && ['2 €', '1 €', '50 cent'].includes(c.denomination));
const pick = (arr, n) => { const step = arr.length / n; return Array.from({ length: n }, (_, i) => arr[Math.floor(i * step)]); };
const refs = [...pick(comm, Math.round(N_REF * 0.65)), ...pick(circ, Math.round(N_REF * 0.35))];

function thumbUrl(url, w) {
  let m = url.match(/^(https:\/\/(?:upload|thumb)\.wikimedia\.org\/.+\/thumb\/.+)\/\d+px-([^/]+)$/);
  if (m) return `${m[1]}/${w}px-${m[2]}`;
  m = url.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/(?:commons|it))\/([0-9a-f]\/[0-9a-f]{2})\/([^/]+)$/);
  return m ? `${m[1]}/thumb/${m[2]}/${m[3]}/${w}px-${m[3]}` : url;
}
async function download(c) {
  const f = path.join(IMG_DIR, c.id + '.img');
  if (existsSync(f)) return readFileSync(f);
  for (const u of [thumbUrl(c.image.url, 250), c.image.url]) {
    for (let t = 0; t < 4; t++) {
      const r = await fetch(u, { headers: { 'User-Agent': 'euro-coins-app/0.1 (personal project; test)' } });
      if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); writeFileSync(f, b); await wait(250); return b; }
      await wait(1500 * (t + 1));
    }
  }
  return null;
}

// ---------- preparazione immagini ----------
const MASK = Buffer.from(`<svg width="${S}" height="${S}" xmlns="http://www.w3.org/2000/svg"><circle cx="${S / 2}" cy="${S / 2}" r="${S / 2 - 2}" fill="#fff"/></svg>`);
async function square(buf, size) {
  const m = await sharp(buf).metadata();
  const side = Math.min(m.width, m.height);
  return sharp(buf).flatten({ background: BG }).extract({ left: Math.floor((m.width - side) / 2), top: Math.floor((m.height - side) / 2), width: side, height: side })
    .resize(size, size, { fit: 'fill' }).png().toBuffer();
}
async function rotateCenter(buf, deg, size) {
  if (!deg) return buf;
  const r = await sharp(buf).rotate(deg, { background: BG }).toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = r.info;
  return sharp(r.data).extract({ left: Math.round((w - size) / 2), top: Math.round((h - size) / 2), width: size, height: size }).png().toBuffer();
}
async function zoomImg(img, P, z) {
  if (z === 1) return img;
  if (z > 1) {
    const c = Math.round(P / z);
    return sharp(img).extract({ left: Math.round((P - c) / 2), top: Math.round((P - c) / 2), width: c, height: c }).resize(P, P).png().toBuffer();
  }
  const c = Math.round(P * z);
  const pad = Math.round((P - c) / 2);
  return sharp(img).resize(c, c).extend({ top: pad, bottom: P - c - pad, left: pad, right: P - c - pad, background: BG }).png().toBuffer();
}
/** Come coinCanvas() dell'app: quadrato centrale, rotazione, ritaglio circolare su sfondo grigio. */
async function toCanvas(photo, deg, zoom = 1) {
  const sq = await zoomImg(await square(photo, S), S, zoom * Number(process.env.BZ || 1));
  const rot = await rotateCenter(sq, deg, S);
  const out0 = await sharp(rot).ensureAlpha().composite([{ input: MASK, blend: 'dest-in' }]).flatten({ background: BG }).removeAlpha().raw().toBuffer();
  const out = Buffer.from(out0);
  if (GRAY) grayStretch(out);
  return new RawImage(new Uint8ClampedArray(out), S, S, 3);
}
/** Bianco e nero con contrasto stirato (percentili 2-98 dentro il cerchio): meno sensibile a luce e colore. */
function grayStretch(buf) {
  const inside = [];
  const g = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    g[i] = 0.299 * buf[i * 3] + 0.587 * buf[i * 3 + 1] + 0.114 * buf[i * 3 + 2];
    if (Math.hypot(x - S / 2, y - S / 2) < S / 2 - 3) inside.push(g[i]);
  }
  inside.sort((a, b) => a - b);
  const lo = inside[Math.floor(inside.length * 0.02)], hi = inside[Math.floor(inside.length * 0.98)];
  for (let i = 0; i < S * S; i++) {
    const v = Math.max(0, Math.min(255, ((g[i] - lo) / Math.max(1, hi - lo)) * 255));
    buf[i * 3] = buf[i * 3 + 1] = buf[i * 3 + 2] = v;
  }
}
// generatore pseudo-casuale con seme
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const between = (a, b) => a + (b - a) * rnd();
/** Simula una foto: rotazione, zoom, luce/colore, sfocatura. */
async function makePhoto(buf, maxAngle) {
  const P = 300;
  let img = await square(buf, P);
  const theta = !AUG.includes('rot') ? 0 : maxAngle >= 180 ? between(0, 360) : between(-maxAngle, maxAngle);
  img = await rotateCenter(img, theta, P);
  const z = AUG.includes('zoom') ? between(0.88, 1.12) : 1;
  if (z >= 1) {
    const c = Math.round(P / z);
    img = await sharp(img).extract({ left: Math.round((P - c) / 2), top: Math.round((P - c) / 2), width: c, height: c }).resize(P, P).png().toBuffer();
  } else {
    const c = Math.round(P * z);
    const pad = Math.round((P - c) / 2);
    img = await sharp(img).resize(c, c).extend({ top: pad, bottom: P - c - pad, left: pad, right: P - c - pad, background: BG }).png().toBuffer();
  }
  let p = sharp(img);
  if (AUG.includes('light')) { const warm = between(-0.1, 0.1); p = p.modulate({ brightness: between(0.8, 1.2), saturation: between(0.7, 1.2) }).linear(between(0.85, 1.2), between(-12, 12)).recomb([[1 + warm, 0, 0], [0, 1, 0], [0, 0, 1 - warm]]); }
  if (AUG.includes('blur')) p = p.blur(between(0.4, 1.6));
  return p.png().toBuffer();
}

// ---------- impronte ----------
const extractor = await pipeline('image-feature-extraction', 'Xenova/dinov2-small', { dtype: 'q8' });
if (process.env.RAWFEED === '1') { const ip = extractor.processor; ip.do_resize = false; ip.do_center_crop = false; }
const unit = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
async function features(raw) {
  const res = await extractor(raw);
  const [, n, d] = res.dims;
  const data = res.data;
  const cls = Array.from(data.subarray(0, d));
  const grid = Math.round(Math.sqrt(n - 1));
  const mean = new Array(d).fill(0);
  const g2 = Array.from({ length: 4 }, () => new Array(d).fill(0));
  const cnt = [0, 0, 0, 0];
  for (let i = 1; i < n; i++) {
    const p = i - 1, r = Math.floor(p / grid), cc = p % grid;
    const cell = (r < grid / 2 ? 0 : 2) + (cc < grid / 2 ? 0 : 1);
    cnt[cell]++;
    for (let j = 0; j < d; j++) { const v = data[i * d + j]; mean[j] += v / (n - 1); g2[cell][j] += v; }
  }
  g2.forEach((g, k) => g.forEach((_, j) => { g[j] /= cnt[k]; }));
  return { cls, mean, g2 };
}
// varianti di vettore
const V = {
  'attuale (cls+media)': (f) => [...unit(f.cls), ...unit(f.mean)].map((x) => x / Math.SQRT2),
  'solo cls': (f) => unit(f.cls),
  'solo media patch': (f) => unit(f.mean),
  'cls+griglia 2x2': (f) => [...unit(f.cls), ...f.g2.flatMap((g) => unit(g))].map((x) => x / Math.sqrt(5)),
  'griglia 2x2': (f) => f.g2.flatMap((g) => unit(g)).map((x) => x / 2),
};
const cos = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

// ---------- esecuzione ----------
console.log('riferimenti:', refs.length, '| risoluzione', S);
const refImgs = [];
for (const c of refs) { const b = await download(c); if (b) refImgs.push({ c, b }); }
console.log('immagini scaricate:', refImgs.length);

const refFeat = [];
const MV = process.env.MV === '1';
const VIEWS9 = [0.9, 1, 1.1].flatMap((z) => [-12, 0, 12].map((d) => [d, z]));
const VIEWS = process.env.MV === '9' ? VIEWS9 : MV ? [[0, 1], [0, 0.9], [0, 1.1], [-12, 1], [12, 1], [-12, 0.92], [12, 1.08]] : [[0, 1]];
for (const r of refImgs) { const vs = []; for (const [d, z] of VIEWS) vs.push(await features(await toCanvas(r.b, d, z))); refFeat.push(vs); }
console.log('impronte dei riferimenti calcolate');

const ANGLES12 = QUICK ? (process.env.QV === '1' ? [0, 12, -12] : [0]) : Array.from({ length: 12 }, (_, i) => i * 30);
const sets = QUICK ? { 'foto quasi dritta (±15°)': 15 } : { 'foto quasi dritta (±15°)': 15, 'foto ruotata a caso': 360 };
const results = [];
const dump = [];
for (const [setName, maxAngle] of Object.entries(sets)) {
  const queries = [];
  for (const r of refImgs) {
    const photo = await makePhoto(r.b, maxAngle);
    const feats = [];
    for (const a of ANGLES12) feats.push(await features(await toCanvas(photo, a)));
    queries.push(feats);
  }
  console.log('interrogazioni calcolate:', setName);
  for (const [vname, vf] of Object.entries(V)) {
    const R = refFeat.map((vs) => vs.map(vf));
    const flat = R.flat();
    const mu = flat[0].map((_, j) => flat.reduce((s, r) => s + r[j], 0) / flat.length);
    for (const centered of [false, true]) {
      const Rv = centered ? R.map((vs) => vs.map((r) => unit(r.map((x, j) => x - mu[j])))) : R;
      for (const rotMode of ['solo 0°', '0°±30°', '4 rotazioni', '6 rotazioni', '12 rotazioni']) {
        if (QUICK && rotMode !== 'solo 0°') continue;
        const idx = rotMode === 'solo 0°' ? (process.env.QV === '1' ? [0, 1, 2] : [0]) : rotMode === '0°±30°' ? [0, 1, 11] : rotMode === '4 rotazioni' ? [0, 3, 6, 9] : rotMode === '6 rotazioni' ? [0, 2, 4, 6, 8, 10] : ANGLES12.map((_, i) => i);
        let top1 = 0, top5 = 0, mrr = 0;
        queries.forEach((qf, qi) => {
          const Q = idx.map((i) => { const q = vf(qf[i]); return centered ? unit(q.map((x, j) => x - mu[j])) : q; });
          const scores = Rv.map((vs) => Math.max(...vs.flatMap((r) => Q.map((q) => cos(q, r)))));
          const rank = scores.filter((s) => s > scores[qi]).length + 1;
          if (vname === 'griglia 2x2' && !centered && ['solo 0°', '12 rotazioni'].includes(rotMode)) {
            const others = scores.filter((_, k) => k !== qi).sort((a, b) => b - a);
            dump.push({ set: setName, rotMode, genuine: scores[qi], impostor1: others[0], impostor2: others[1], impostorMedian: others[Math.floor(others.length / 2)], rank });
          }
          if (rank === 1) top1++;
          if (rank <= 5) top5++;
          mrr += 1 / rank;
        });
        const n = queries.length;
        results.push({ set: setName, variante: vname, centrata: centered, rotazioni: rotMode, top1: +(100 * top1 / n).toFixed(0), top5: +(100 * top5 / n).toFixed(0), mrr: +(mrr / n).toFixed(2) });
        // penalità per le rotazioni lontane da quella dritta (le foto sono quasi sempre dritte)
        if (!QUICK && vname === 'griglia 2x2' && !centered && rotMode === '12 rotazioni') {
          for (const lam of [0.01, 0.02, 0.03, 0.05, 0.08]) {
            let t1 = 0, t5 = 0, mr = 0;
            queries.forEach((qf, qi) => {
              const Qs = ANGLES12.map((a, i) => ({ q: vf(qf[i]), pen: (lam * Math.min(a, 360 - a)) / 180 }));
              const scores = Rv.map((vs) => Math.max(...vs.flatMap((r) => Qs.map(({ q, pen }) => cos(q, r) - pen))));
              const rank = scores.filter((s) => s > scores[qi]).length + 1;
              if (rank === 1) t1++;
              if (rank <= 5) t5++;
              mr += 1 / rank;
            });
            const n2 = queries.length;
            results.push({ set: setName, variante: vname, centrata: false, rotazioni: `12 rot. penalità ${lam}`, top1: +(100 * t1 / n2).toFixed(0), top5: +(100 * t5 / n2).toFixed(0), mrr: +(mr / n2).toFixed(2) });
          }
        }
      }
    }
  }
}
writeFileSync(path.join(HERE, '.cache', `exp-results-${S}.json`), JSON.stringify(results, null, 1));
writeFileSync(path.join(HERE, '.cache', `exp-scores-${S}.json`), JSON.stringify(dump, null, 1));
for (const setName of Object.keys(sets)) {
  console.log('\n===', setName);
  results.filter((r) => r.set === setName).sort((a, b) => b.mrr - a.mrr).slice(0, 12)
    .forEach((r) => console.log(`${String(r.top1).padStart(3)}% top1 ${String(r.top5).padStart(3)}% top5  mrr ${r.mrr}  | ${r.variante}${r.centrata ? ' + centrata' : ''} | ${r.rotazioni}`));
  const cur = results.find((r) => r.set === setName && r.variante.startsWith('attuale') && !r.centrata && r.rotazioni === (QUICK ? 'solo 0°' : '12 rotazioni'));
  console.log(`>> impostazione attuale: top1 ${cur.top1}% top5 ${cur.top5}% mrr ${cur.mrr}`);
}





