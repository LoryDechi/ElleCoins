# Catalogo euro

`build-catalog.mjs` genera `../data/euro-catalog.json` da it.wikipedia.org:

- 2 € commemorativi 2004 → anno corrente (pagine "2 euro commemorativi emessi nel <anno>");
- monete di circolazione di 25 paesi, per serie e taglio (pagine "Monete euro <aggettivo>", sezione "Faccia nazionale");
- metadati di licenza dei file immagine.

```powershell
cd tools
npm install                    # solo la prima volta (cheerio)
node build-catalog.mjs         # usa le pagine in .cache se già scaricate
node build-catalog.mjs --refresh   # riscarica tutto da Wikipedia
```

Dopo la rigenerazione incrementa `VERSION` in `sw.js` per aggiornare la cache dell'app.

## Licenze

- Testi: CC BY-SA 4.0 (Wikipedia). Il file `euro-catalog.json` va quindi distribuito con la stessa licenza e
  con attribuzione (già nei metadati e nell'interfaccia).
- Immagini: non incluse nel repository, solo collegate a Wikimedia. Quasi tutte hanno licenza "Euro"
  (BCE): riproduzione fedele consentita, non è una licenza aperta. Alcune sono Public domain o CC.

## Ricerca da foto: come è stata tarata

`exp-search.mjs` confronta varianti delle impronte (quanto ingrandire, bianco e nero, viste multiple, rotazioni)
usando le immagini del catalogo come "collezione" e versioni disturbate delle stesse monete come "foto".
Risultato sintetico con 94 monete, foto quasi dritta, luce/zoom/sfocatura a caso:
vecchia impostazione (colore, 1 vista, 12 rotazioni) ~15-25% di monete trovate al primo posto;
attuale (bianco e nero, ingrandimento 1,25, 9 viste di riferimento, foto dritta) ~69% al primo posto, ~85% nelle prime cinque.
Le prove sono su foto simulate: con foto reali i numeri possono differire.
