// ════════════════════════════════════════════════════════════════
// ctcManometruPdf.js — PDF-ul A4 PEISAJ al diagramei probei de presiune, din tabelul manometrului citit de ctcManometru.js (cerere din teren, 07.12.2026).
//   pagina 1: antetul (beneficiar / obiectiv / contract / amplasament, proba, început / sfârșit / durată, fișierul sursă cu SHA-256), diagrama presiunii (bar,
//             axa stângă) și a temperaturii (°C, axa dreaptă) în timp, rezumatul fiecărui canal și observațiile (lipsuri / pauze / canale neincluse);
//   paginile 2…: tabelul TUTUROR valorilor, în ordine („—” = lipsă în fișier, nu 0).
// Fără rubrici de semnătură și fără mențiuni despre cum a fost produs documentul (decizia owner-ului 07.12.2026).
// Construcția în doi pași: planPagini() = lista PURĂ de elemente pe pagină, în mm (testată cu vitest), apoi deseneazaPagina() pe un canvas (Arial din
// browser: diacriticele românești ies corect — fonturile standard ale jsPDF nu au ș / ț / ă) → JPEG ~200 dpi → jsPDF. Fără html2canvas, fără pdf-lib.
// ════════════════════════════════════════════════════════════════
import { fmtMoment, fmtDurata, fmtDurataScurt, fmtNr, ETICHETA_MARIME, numeDiagrama } from './ctcManometru.js'
import { antetDocument } from './ctcGenerareSudura.js'
import { esteProba, etichetaTronson } from './ctcUtil.js'

export const PAGINA = { latime: 297, inaltime: 210, margine: 12 }
export const DPI = 200
export const PT = 25.4 / 72                         // mm într-un punct tipografic
const FONT = 'Arial, Helvetica, sans-serif'
const CULORI = {
  presiune: ['#1f4e9e', '#0b7a3e', '#6a1b9a', '#00838f'],
  temperatura: ['#c0392b', '#d35400', '#8d6e63', '#ad1457'],
  grila: '#d0d0d0', axa: '#333333', text: '#000000', gri: '#555555',
}

// lățimea aproximativă a unui text (mm) — în browser se folosește măsurarea reală a canvas-ului (masuratorCanvas)
export const masuratorAproximativ = (text, pt, bold = false) => String(text).length * pt * PT * (bold ? 0.56 : 0.52)

// rândurile unui text într-o lățime dată; ce nu încape în `maxRanduri` se termină cu „…” (antetul; datele complete stau în carte)
export function imparteText(text, latime, pt, bold, masoara, maxRanduri = 2) {
  // un „cuvânt” mai lat decât rândul (ex. un nume de fișier fără spații) se taie pe caractere (Jakarinos r2 P2: altfel ieșea din pagină)
  const cuvinte = []
  for (const w of String(text ?? '').split(/\s+/).filter(Boolean)) {
    if (masoara(w, pt, bold) <= latime) { cuvinte.push(w); continue }
    let bucata = ''
    for (const ch of w) {
      if (bucata && masoara(bucata + ch, pt, bold) > latime) { cuvinte.push(bucata); bucata = '' }
      bucata += ch
    }
    if (bucata) cuvinte.push(bucata)
  }
  const randuri = []
  let cur = ''
  for (const w of cuvinte) {
    const incerc = cur ? cur + ' ' + w : w
    if (!cur || masoara(incerc, pt, bold) <= latime) cur = incerc
    else { randuri.push(cur); cur = w }
  }
  if (cur) randuri.push(cur)
  if (randuri.length <= maxRanduri) return randuri
  const r = randuri.slice(0, maxRanduri)
  let u = r[maxRanduri - 1] + ' ' + randuri.slice(maxRanduri).join(' ')
  while (u.length > 1 && masoara(u + '…', pt, bold) > latime) u = u.slice(0, -1)
  r[maxRanduri - 1] = u.trimEnd() + '…'
  return r
}

// ── axele ──
// pasul „frumos” (1 / 2 / 2,5 / 5 × 10^k) cel mai mic ≥ brut
export function pasFrumos(brut) {
  if (!(brut > 0)) return 1
  const e = Math.pow(10, Math.floor(Math.log10(brut)))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= brut * (1 - 1e-12)) return m * e
  return 10 * e
}
const rot = (x) => Math.round(x * 1e9) / 1e9
// axa presiunii: de la 0 (scara reală a probei: o scădere de 0,1 bar nu se umflă vizual) până peste maxim, ~8 diviziuni
export function axaPresiune(min, max, tinta = 8) {
  const lo = Math.min(0, min)
  const hi = max > lo ? max * (max > 0 ? 1.02 : 1) : lo + 1
  const pas = pasFrumos((hi - lo) / tinta)
  const a = rot(Math.floor(lo / pas) * pas), b = rot(Math.ceil(hi / pas) * pas)
  return { min: a, max: b, pas, n: Math.round((b - a) / pas) }
}
// axa a doua (temperatura) pe ACELEAȘI n diviziuni ca prima: liniile grilei sunt comune ambelor axe
export function axaPeDiviziuni(min, max, n) {
  let lo = min, hi = max
  if (!(hi > lo)) { lo -= 1; hi += 1 }
  let pas = pasFrumos((hi - lo) / n)
  for (let k = 0; k < 40; k++) {
    const a = rot(Math.floor(lo / pas) * pas)
    if (a + n * pas >= hi - 1e-9) return { min: a, max: rot(a + n * pas), pas, n }
    pas = pasFrumos(pas * 1.0001)
  }
  return { min: lo, max: hi, pas: (hi - lo) / n, n }
}
export const valoriAxa = (ax) => Array.from({ length: ax.n + 1 }, (_, i) => rot(ax.min + i * ax.pas))

// diviziunile timpului: pasul cel mai mic (15 min … 7 zile) cu cel mult `max` diviziuni, aliniate la ore „rotunde” ale ceasului aparatului
const PASI_TIMP = [900, 1800, 3600, 7200, 10800, 14400, 21600, 43200, 86400, 172800, 604800]
export function diviziuniTimp(deLaMs, panaLaMs, max = 12) {
  const durata = (panaLaMs - deLaMs) / 1000
  const pas = PASI_TIMP.find(p => durata / p <= max) || PASI_TIMP[PASI_TIMP.length - 1]
  const r = []
  for (let t = Math.ceil(deLaMs / (pas * 1000)) * pas * 1000; t <= panaLaMs; t += pas * 1000) r.push(t)
  return { pas, momente: r }
}

// seriile desenate: fragmente continue (o lipsă sau o pauză în înregistrare întrerupe linia — nu se unesc peste gol)
export function fragmenteSerie(puncte, i, pas, factorPauza = 1.5) {
  const fr = []
  let cur = null, prec = null
  for (const p of puncte) {
    const v = p.valori[i]
    const pauza = prec && pas > 0 && (p.secunde - prec.secunde) > factorPauza * pas
    if (v === null || pauza) { if (cur && cur.length) fr.push(cur); cur = null }
    if (v !== null) { if (!cur) cur = []; cur.push([p.secunde, v]) }
    prec = p
  }
  if (cur && cur.length) fr.push(cur)
  return fr
}

// ── tabelul ──
export const TABEL = { sus: 30, jos: 200, inaltimeAntet: 5.5, inaltimeRand: 4.2, spatiuBlocuri: 4, latNr: 8, latTimp: 15, latMoment: 29, latCanal: 17 }
export function geometrieTabel(nrCanale) {
  const latBloc = TABEL.latNr + TABEL.latTimp + TABEL.latMoment + TABEL.latCanal * nrCanale
  const disponibil = PAGINA.latime - 2 * PAGINA.margine
  const blocuri = Math.max(1, Math.floor((disponibil + TABEL.spatiuBlocuri) / (latBloc + TABEL.spatiuBlocuri)))
  const randuriBloc = Math.floor((TABEL.jos - TABEL.sus - TABEL.inaltimeAntet) / TABEL.inaltimeRand)
  return { latBloc, blocuri, randuriBloc, peLaPagina: blocuri * randuriBloc }
}
export const paginiTabel = (nrPuncte, nrCanale) => Math.ceil(nrPuncte / geometrieTabel(nrCanale).peLaPagina)
// câte canale încap într-un bloc de tabel pe lățimea paginii; peste = tabelul se face pe GRUPURI de canale, fiecare cu paginile lui (Jakarinos r1 P1:
// cu 16 canale blocul avea 324 mm și ieșea din pagină)
export const MAX_CANALE_BLOC = Math.floor((PAGINA.latime - 2 * PAGINA.margine - TABEL.latNr - TABEL.latTimp - TABEL.latMoment) / TABEL.latCanal)
export function grupuriCanale(nrCanale) {
  const g = []
  for (let i = 0; i < nrCanale; i += MAX_CANALE_BLOC) g.push(Array.from({ length: Math.min(MAX_CANALE_BLOC, nrCanale - i) }, (_, k) => i + k))
  return g
}

const eticheta = (ch) => `${ETICHETA_MARIME[ch.marime]} CH${ch.nr} (${ch.um})`
const culoare = (rez, k) => {
  const ch = rez.canale[k]
  const idx = rez.canale.slice(0, k).filter(x => x.marime === ch.marime).length
  const l = CULORI[ch.marime]
  return l[idx % l.length]
}
const titluDocument = (rez) => (rez.canale.some(c => c.marime === 'temperatura') ? 'DIAGRAMA ÎNREGISTRĂRII DE PRESIUNE ȘI TEMPERATURĂ' : 'DIAGRAMA ÎNREGISTRĂRII DE PRESIUNE')
export const etichetaUnitate = (unitate) => (!unitate ? null : esteProba(unitate) ? `Probă de presiune: ${etichetaTronson(unitate)}` : `Tronson: ${unitate}`)

// observațiile tipărite (fapte despre înregistrare; salturile și pasul neregulat rămân doar în ecran, ele se văd în diagramă / tabel)
export function observatiiPdf(rez) {
  const o = []
  const m = (s) => fmtMoment(rez.startMs + s * 1000)
  rez.canale.forEach((ch, i) => {
    const l = rez.statistici[i].lipsa
    if (l.length) o.push(`CH${ch.nr}: ${l.length} ${l.length === 1 ? 'valoare lipsă' : 'valori lipsă'} în înregistrare (în tabel „—”).`)
  })
  for (const p of rez.pauze) o.push(`Fără înregistrări între ${m(p.de)} și ${m(p.pana)}.`)
  const nec = rez.ignorate.filter(x => x.motiv === 'unitate_necunoscuta')
  if (nec.length) o.push(`Canale neincluse (unitate nerecunoscută): ${nec.map(x => `CH${x.nr} „${x.unitateText}”`).join(', ')}.`)
  return o
}

/**
 * Planul documentului: { pagini: [[element…]…], titlu, nume }. Elementele (mm, originea sus-stânga):
 *   { t:'text', x, y, s, pt, bold?, italic?, align?, culoare? } · { t:'linie', x1, y1, x2, y2, w, culoare, punctat? } · { t:'polilinie', p:[[x,y]…], w, culoare }
 *   { t:'dreptunghi', x, y, l, h, umplere?, contur?, w? }
 * `carte` = rândul cărții (antetul), `unitate` = tronsonul / proba pe care intră documentul, `masoara(text, pt, bold)` = lățimea în mm.
 */
export function planPagini({ rez, carte, unitate, masoara = masuratorAproximativ }) {
  const M = PAGINA.margine, W = PAGINA.latime, H = PAGINA.inaltime
  const JOS = H - 8                                   // ultima linie de bază permisă pe pagină
  const antet = antetDocument(carte, null)
  const subtitlu = etichetaUnitate(unitate)
  const pagini = []                                   // capul paginii („Pagina k/N”) se pune la final, când N e cunoscut
  // un titlu pe un rând, cel mult cât lățimea utilă (o etichetă de probă foarte lungă se termină cu „…”; nimic nu iese din pagină)
  const peLatime = (s, pt, bold = true) => imparteText(s, W - 2 * M, pt, bold, masoara, 1)[0] || ''

  // ── pagina 1: antetul + diagrama ──
  const p1 = []
  pagini.push(p1)
  p1.push({ t: 'text', x: W / 2, y: 21, s: titluDocument(rez), pt: 14, bold: true, align: 'center' })
  if (subtitlu) p1.push({ t: 'text', x: W / 2, y: 27, s: peLatime(subtitlu, 10.5), pt: 10.5, bold: true, align: 'center' })
  const camp = (x, y, et, val, lat, maxR = 1) => {
    const e = et + ': '
    const le = masoara(e, 8.5, true)
    const r = imparteText(val || '—', lat - le, 8.5, false, masoara, maxR)
    p1.push({ t: 'text', x, y, s: e, pt: 8.5, bold: true })
    r.forEach((s, k) => p1.push({ t: 'text', x: x + le, y: y + k * 3.9, s, pt: 8.5 }))
    return y + r.length * 3.9 + 0.6
  }
  let yS = 34
  yS = camp(M, yS, 'Beneficiar', antet.beneficiar, 158)
  yS = camp(M, yS, 'Obiectiv', antet.obiectiv, 158, 2)
  yS = camp(M, yS, 'Contract', antet.contract, 158)
  yS = camp(M, yS, 'Amplasament', antet.amplasament, 158)
  const xD = 178, latD = W - M - xD
  let yD = 34
  yD = camp(xD, yD, 'Început', fmtMoment(rez.primulMs), latD)
  yD = camp(xD, yD, 'Sfârșit', fmtMoment(rez.sfarsitMs), latD)
  yD = camp(xD, yD, 'Durata', `${fmtDurataScurt(rez.durata)} (${fmtDurata(rez.durata)})`, latD)
  yD = camp(xD, yD, 'Înregistrări', `${rez.puncte.length}, la ${fmtDurataScurt(rez.pas)}`, latD)
  let y = Math.max(yS, yD) + 1
  // numele fișierului pe cel mult 2 rânduri; amprenta pe câmpul EI, întreagă (Jakarinos r1 P2: un nume lung o tăia)
  y = camp(M, y, 'Fișier sursă (exportul manometrului)', rez.fisierNume, W - 2 * M, 2)
  y = camp(M, y, 'Amprenta fișierului (SHA-256)', rez.sha256, W - 2 * M)
  y = camp(M, y, 'Canale', rez.canale.map(eticheta).join(', '), W - 2 * M, 2)

  // legenda: pe rânduri, de la stânga, deasupra diagramei (oricâte canale)
  const g = { x0: 28, x1: W - 28 }
  const legenda = []
  let xl = g.x0, rand = 0
  rez.canale.forEach((ch, k) => {
    const s = eticheta(ch)
    const l = 8 + masoara(s, 7.5, false)
    if (xl > g.x0 && xl + l > g.x1) { rand++; xl = g.x0 }
    legenda.push({ k, s, x: xl, rand })
    xl += l + 6
  })
  const randuriLegenda = rand + 1
  g.y0 = Math.max(y + 6 + randuriLegenda * 4, 60)
  // rezumatul canalelor + observațiile: sub diagramă dacă încap, altfel pe pagina următoare (diagrama rămâne întreagă)
  const randuriRezumat = []
  rez.canale.forEach((ch, k) => {
    const st = rez.statistici[k]
    const v = (x) => `${fmtNr(x.valoare)} ${ch.um}`
    const s = `${eticheta(ch)}: început ${v(st.prima)} · sfârșit ${v(st.ultima)} · minim ${v(st.min)} (${fmtMoment(rez.startMs + st.min.secunde * 1000)})`
      + ` · maxim ${v(st.max)} (${fmtMoment(rez.startMs + st.max.secunde * 1000)})`
    imparteText(s, W - 2 * M - 7, 8, false, masoara, 3).forEach((r, i) => randuriRezumat.push({ s: r, pt: 8, k: i === 0 ? k : null, h: 4.2 }))
  })
  const obs = observatiiPdf(rez)
  if (obs.length) imparteText('Observații: ' + obs.join(' '), W - 2 * M, 7.5, false, masoara, 1000).forEach(r => randuriRezumat.push({ s: r, pt: 7.5, italic: true, h: 3.5 }))
  const inaltimeRezumat = randuriRezumat.reduce((h, r) => h + r.h, 0)
  const Y1_IMPLICIT = 166
  const rezumatSub = Y1_IMPLICIT + 16 + inaltimeRezumat <= JOS + 4.2
  g.y1 = Y1_IMPLICIT

  const iP = rez.canale.map((c, i) => (c.marime === 'presiune' ? i : -1)).filter(i => i >= 0)
  const iT = rez.canale.map((c, i) => (c.marime === 'temperatura' ? i : -1)).filter(i => i >= 0)
  const ext = (idx) => idx.reduce((a, i) => ({ min: Math.min(a.min, rez.statistici[i].min.valoare), max: Math.max(a.max, rez.statistici[i].max.valoare) }), { min: Infinity, max: -Infinity })
  const eP = ext(iP)
  const axP = axaPresiune(eP.min, eP.max)
  const axT = iT.length ? (() => { const e = ext(iT); return axaPeDiviziuni(e.min, e.max, axP.n) })() : null
  const xDe = rez.primulMs, xLa = rez.sfarsitMs
  const xMm = (ms) => g.x0 + (g.x1 - g.x0) * (ms - xDe) / (xLa - xDe)
  const yMm = (ax, v) => g.y1 - (g.y1 - g.y0) * (v - ax.min) / (ax.max - ax.min)
  // grila + axele
  valoriAxa(axP).forEach((v, k) => {
    const yy = yMm(axP, v)
    p1.push({ t: 'linie', x1: g.x0, y1: yy, x2: g.x1, y2: yy, w: 0.15, culoare: CULORI.grila })
    p1.push({ t: 'text', x: g.x0 - 1.5, y: yy + 1.1, s: fmtNr(v), pt: 7.5, align: 'right', culoare: culoare(rez, iP[0]) })
    if (axT) p1.push({ t: 'text', x: g.x1 + 1.5, y: yy + 1.1, s: fmtNr(valoriAxa(axT)[k]), pt: 7.5, culoare: culoare(rez, iT[0]) })
  })
  for (const ms of diviziuniTimp(xDe, xLa).momente) {
    const xx = xMm(ms)
    p1.push({ t: 'linie', x1: xx, y1: g.y0, x2: xx, y2: g.y1, w: 0.15, culoare: CULORI.grila })
    const s = fmtMoment(ms)
    p1.push({ t: 'text', x: xx, y: g.y1 + 3.6, s: s.slice(11, 16), pt: 7.5, align: 'center' })
    p1.push({ t: 'text', x: xx, y: g.y1 + 6.8, s: s.slice(0, 5), pt: 6.5, align: 'center', culoare: CULORI.gri })
  }
  p1.push({ t: 'dreptunghi', x: g.x0, y: g.y0, l: g.x1 - g.x0, h: g.y1 - g.y0, contur: CULORI.axa, w: 0.3 })
  p1.push({ t: 'text', x: g.x0 - 1.5, y: g.y0 - 2.5 - (randuriLegenda - 1) * 4, s: 'bar', pt: 8, bold: true, align: 'right', culoare: culoare(rez, iP[0]) })
  if (axT) p1.push({ t: 'text', x: g.x1 + 1.5, y: g.y0 - 2.5 - (randuriLegenda - 1) * 4, s: '°C', pt: 8, bold: true, culoare: culoare(rez, iT[0]) })
  p1.push({ t: 'text', x: (g.x0 + g.x1) / 2, y: g.y1 + 10.8, s: 'Ora (ceasul aparatului: ora de pornire + timpul scurs); sub oră, ziua', pt: 7, align: 'center', culoare: CULORI.gri })
  for (const it of legenda) {
    const yy = g.y0 - 2.5 - (randuriLegenda - 1 - it.rand) * 4
    p1.push({ t: 'linie', x1: it.x, y1: yy - 0.9, x2: it.x + 6.5, y2: yy - 0.9, w: 0.6, culoare: culoare(rez, it.k) })
    p1.push({ t: 'text', x: it.x + 8, y: yy, s: it.s, pt: 7.5 })
  }
  // seriile
  rez.canale.forEach((ch, k) => {
    const ax = ch.marime === 'presiune' ? axP : axT
    for (const fr of fragmenteSerie(rez.puncte, k, rez.pas)) {
      const p = fr.map(([s, v]) => [xMm(rez.startMs + s * 1000), yMm(ax, v)])
      if (p.length === 1) p1.push({ t: 'dreptunghi', x: p[0][0] - 0.4, y: p[0][1] - 0.4, l: 0.8, h: 0.8, umplere: culoare(rez, k) })
      else p1.push({ t: 'polilinie', p, w: ch.marime === 'presiune' ? 0.45 : 0.35, culoare: culoare(rez, k) })
    }
  })
  // rezumatul (sub diagramă sau pe pagini proprii, fără să taie nimic)
  const scrieRezumat = (el, yStart, randuri) => {
    let yR = yStart
    for (const r of randuri) {
      if (r.k != null) el.push({ t: 'linie', x1: M, y1: yR - 1, x2: M + 5, y2: yR - 1, w: 0.6, culoare: culoare(rez, r.k) })
      el.push({ t: 'text', x: r.italic ? M : M + 7, y: yR, s: r.s, pt: r.pt, ...(r.italic ? { italic: true } : {}) })
      yR += r.h
    }
  }
  if (rezumatSub) scrieRezumat(p1, g.y1 + 16, randuriRezumat)
  else {
    let rest = randuriRezumat
    while (rest.length) {
      const el = []
      el.push({ t: 'text', x: W / 2, y: 19, s: peLatime('Rezumatul canalelor' + (subtitlu ? ` — ${subtitlu}` : ''), 11), pt: 11, bold: true, align: 'center' })
      let h = 0, n = 0
      while (n < rest.length && 30 + h + rest[n].h <= JOS + 4.2) { h += rest[n].h; n++ }
      scrieRezumat(el, 30, rest.slice(0, n))
      rest = rest.slice(n)
      pagini.push(el)
    }
  }

  // ── tabelul: pe grupuri de canale care încap pe lățimea paginii, fiecare grup cu paginile lui ──
  for (const grup of grupuriCanale(rez.canale.length)) {
    const gt = geometrieTabel(grup.length)
    const parte = grupuriCanale(rez.canale.length).length > 1 ? `Canalele CH${rez.canale[grup[0]].nr}–CH${rez.canale[grup[grup.length - 1]].nr} · ` : ''
    const nrPag = Math.ceil(rez.puncte.length / gt.peLaPagina)
    for (let pg = 0; pg < nrPag; pg++) {
      const el = []
      el.push({ t: 'text', x: W / 2, y: 19, s: peLatime('Tabelul valorilor înregistrate' + (subtitlu ? ` — ${subtitlu}` : ''), 11), pt: 11, bold: true, align: 'center' })
      el.push({ t: 'text', x: W / 2, y: 24.5, s: peLatime(`${parte}Început ${fmtMoment(rez.primulMs)} · sfârșit ${fmtMoment(rez.sfarsitMs)} · ora = ceasul aparatului · „—” = valoare lipsă în fișierul manometrului`, 7.5, false), pt: 7.5, align: 'center', culoare: CULORI.gri })
      for (let b = 0; b < gt.blocuri; b++) {
        const de = pg * gt.peLaPagina + b * gt.randuriBloc
        const randuri = rez.puncte.slice(de, Math.min(de + gt.randuriBloc, rez.puncte.length))
        if (!randuri.length) break
        const x0 = M + b * (gt.latBloc + TABEL.spatiuBlocuri)
        const coloane = [['Nr.', TABEL.latNr], ['Timp scurs', TABEL.latTimp], ['Data și ora', TABEL.latMoment], ...grup.map(i => [`CH${rez.canale[i].nr} (${rez.canale[i].um})`, TABEL.latCanal])]
        const yA = TABEL.sus
        el.push({ t: 'dreptunghi', x: x0, y: yA, l: gt.latBloc, h: TABEL.inaltimeAntet, umplere: '#eeeeee' })
        let xc = x0
        for (const [et, lat] of coloane) {
          el.push({ t: 'text', x: xc + lat / 2, y: yA + 3.8, s: et, pt: 6.5, bold: true, align: 'center' })
          xc += lat
        }
        randuri.forEach((p, k) => {
          const yy = yA + TABEL.inaltimeAntet + (k + 1) * TABEL.inaltimeRand
          const cel = [String(de + k + 1), fmtDurata(p.secunde), fmtMoment(rez.startMs + p.secunde * 1000), ...grup.map(i => (p.valori[i] === null ? '—' : fmtNr(p.valori[i])))]
          let xx = x0
          cel.forEach((s, j) => {
            const lat = coloane[j][1]
            el.push({ t: 'text', x: j >= 3 ? xx + lat - 1.5 : xx + lat / 2, y: yy - 1.2, s, pt: 7, align: j >= 3 ? 'right' : 'center' })
            xx += lat
          })
          el.push({ t: 'linie', x1: x0, y1: yy, x2: x0 + gt.latBloc, y2: yy, w: 0.12, culoare: CULORI.grila })
        })
        const yJos = yA + TABEL.inaltimeAntet + randuri.length * TABEL.inaltimeRand
        let xv = x0
        for (const [, lat] of coloane) { el.push({ t: 'linie', x1: xv, y1: yA, x2: xv, y2: yJos, w: 0.12, culoare: CULORI.grila }); xv += lat }
        el.push({ t: 'dreptunghi', x: x0, y: yA, l: gt.latBloc, h: yJos - yA, contur: CULORI.axa, w: 0.25 })
      }
      pagini.push(el)
    }
  }
  // capul fiecărei pagini, cu numărul total cunoscut
  pagini.forEach((el, i) => {
    el.unshift({ t: 'text', x: W - M, y: 12, s: `Pagina ${i + 1}/${pagini.length}`, pt: 8, align: 'right', culoare: CULORI.gri })
    el.unshift({ t: 'text', x: M, y: 12, s: 'S.C. GAZPET INSTAL S.R.L. — Ploiești', pt: 9, bold: true })
  })
  const nume = numeDiagrama(unitate ? etichetaTronson(unitate) : 'proba', rez)
  return { pagini, titlu: titluDocument(rez), nume }
}

// ── desenarea pe canvas (browser) ──
export function deseneazaPagina(ctx, elemente, k) {
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PAGINA.latime * k, PAGINA.inaltime * k)
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  for (const e of elemente) {
    if (e.t === 'text') {
      ctx.font = `${e.italic ? 'italic ' : ''}${e.bold ? 'bold ' : ''}${(e.pt * PT * k).toFixed(2)}px ${FONT}`
      ctx.fillStyle = e.culoare || CULORI.text
      ctx.textAlign = e.align || 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(e.s, e.x * k, e.y * k)
    } else if (e.t === 'linie' || e.t === 'polilinie') {
      const p = e.t === 'linie' ? [[e.x1, e.y1], [e.x2, e.y2]] : e.p
      ctx.setLineDash(e.punctat ? e.punctat.map(v => v * k) : [])
      ctx.lineWidth = e.w * k
      ctx.strokeStyle = e.culoare || CULORI.axa
      ctx.beginPath()
      p.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)))
      ctx.stroke()
      ctx.setLineDash([])
    } else if (e.t === 'dreptunghi') {
      if (e.umplere) { ctx.fillStyle = e.umplere; ctx.fillRect(e.x * k, e.y * k, e.l * k, e.h * k) }
      if (e.contur) { ctx.lineWidth = (e.w || 0.2) * k; ctx.strokeStyle = e.contur; ctx.strokeRect(e.x * k, e.y * k, e.l * k, e.h * k) }
    }
  }
}

// măsurătorul real (canvas): fontul la scara 10 px / mm, ca rotunjirile mici să nu conteze
export function masuratorCanvas(ctx) {
  return (text, pt, bold = false) => {
    ctx.font = `${bold ? 'bold ' : ''}${(pt * PT * 10).toFixed(2)}px ${FONT}`
    return ctx.measureText(String(text)).width / 10
  }
}

const panzaImplicita = (l, h) => { const c = document.createElement('canvas'); c.width = l; c.height = h; return c }

/**
 * Generează PDF-ul. → { blob, pagini, nume, titlu }. `creeazaPanza(l, h)` / `jsPDF` se pot da din teste; implicit canvas-ul browserului și jspdf (încărcat la cerere).
 * `onPagina(k, n)` = progres; `esteValid()` = fereastra încă deschisă (L24) — oprește desenarea paginilor rămase.
 */
export async function genereazaPdfManometru({ rez, carte, unitate, creeazaPanza = panzaImplicita, jsPDF = null, dpi = DPI, onPagina, esteValid = () => true }) {
  if (!/^[0-9a-f]{64}$/.test(rez?.sha256 || '')) throw new Error('Lipsește amprenta (SHA-256) fișierului sursă: diagrama nu se generează fără ea.')
  const Pdf = jsPDF || (await import('jspdf')).default
  const ctxMasura = creeazaPanza(10, 10).getContext('2d')
  if (!ctxMasura) throw new Error('Browserul nu poate desena diagrama (canvas indisponibil).')
  const plan = planPagini({ rez, carte, unitate, masoara: masuratorCanvas(ctxMasura) })
  const k = dpi / 25.4
  const pdf = new Pdf({ unit: 'mm', format: 'a4', orientation: 'landscape', compress: true })
  for (let i = 0; i < plan.pagini.length; i++) {
    if (!esteValid()) { const e = new Error('Generarea a fost oprită (fereastra s-a închis).'); e.abandonat = true; throw e }
    onPagina && onPagina(i + 1, plan.pagini.length)
    const c = creeazaPanza(Math.round(PAGINA.latime * k), Math.round(PAGINA.inaltime * k))
    const ctx = c.getContext('2d')
    if (!ctx) throw new Error('Browserul nu poate desena diagrama (canvas indisponibil).')
    deseneazaPagina(ctx, plan.pagini[i], k)
    if (i > 0) pdf.addPage('a4', 'landscape')
    pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, PAGINA.latime, PAGINA.inaltime, undefined, 'FAST')
    c.width = 0; c.height = 0
    await new Promise(r => setTimeout(r, 0))   // ecranul respiră între pagini
  }
  pdf.setProperties({ title: `${plan.titlu} — ${etichetaUnitate(unitate) || ''}`.replace(/ — $/, '') })
  return { blob: pdf.output('blob'), pagini: plan.pagini.length, nume: plan.nume, titlu: plan.titlu }
}

// Previzualizarea paginii 1 (imagine mică pentru fereastră); null dacă browserul nu poate desena (ex. teste fără canvas)
export function previzualizarePagina1({ rez, carte, unitate, latimePx = 560, creeazaPanza = panzaImplicita }) {
  try {
    const ctxM = creeazaPanza(10, 10).getContext('2d')
    if (!ctxM) return null
    const plan = planPagini({ rez, carte, unitate, masoara: masuratorCanvas(ctxM) })
    const k = latimePx / PAGINA.latime
    const c = creeazaPanza(Math.round(PAGINA.latime * k), Math.round(PAGINA.inaltime * k))
    const ctx = c.getContext('2d')
    if (!ctx) return null
    deseneazaPagina(ctx, plan.pagini[0], k)
    const url = c.toDataURL('image/png')
    c.width = 0; c.height = 0
    return url
  } catch (_) { return null }
}
