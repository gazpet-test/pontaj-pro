// ════════════════════════════════════════════════════════════════
// ctcManometru.js — citirea tabelului Excel exportat de manometrul înregistrator (cerere din teren, 07.12.2026): manometrele noi dau DOAR tabelul
// valorilor, fără diagramă; diagrama probei de presiune se generează din el în ERP (ctcManometruPdf.js) și intră pe poziția cărții ca PDF.
// Logică PURĂ (fără React, fără Supabase, fără canvas): testată cu vitest pe fișierul real din teren (ctcManometru.test.js).
//
// Formatul recunoscut („Grafico”, singurul văzut până acum) — ORICE altă formă = refuz cu mesaj clar, nu ghicit (L12 / L13):
//   A1 „Date : ZZ-LL-AAAA”   (ziua întâi: exemplul din teren 08-10-2026 = 8 octombrie 2026)
//   A2 „Hour : hh:mm:ss”     (ora pornirii înregistrării, ceasul aparatului)
//   A3 „t(hh:mm:ss)”, apoi B3, C3… „CHn(unitate)” — unitatea din antet: „bar” = presiune, „Celsius” / „°C” = temperatură; alta = necunoscută (nu se
//      convertește și nu intră în diagramă, avertisment vizibil);
//   de la rândul 4: timpul scurs de la pornire (număr Excel = fracțiune de zi, sau text „h:mm:ss”) + valorile canalelor (număr; celula goală / „ ” = lipsă).
// Reguli:
//   * necunoscut ≠ 0 (L18): o valoare lipsă rămâne LIPSĂ (null) — nu intră în minime / maxime, se arată ca „—” în tabel și ca întrerupere în diagramă;
//   * nimic nu dispare tăcut (L12): celulele care nu sunt nici număr, nici goale (text, eroare Excel, formulă fără rezultat, TRUE/FALSE), timpii nevalizi sau
//     care nu cresc, coloanele fără antet cu date = REFUZ cu rândul / coloana; lipsurile, pauzele, salturile, canalele cu unitate necunoscută = avertismente;
//   * celula se citește după TIPUL ei (cell.t) înaintea valorii: o eroare Excel are în `v` un cod numeric, TRUE are 1 (lecția #1288);
//   * numerele scrise ca text: doar „123”, „12.5” sau „12,5” (un singur separator, zecimal), prin parseNumar (helper existent, L17); altă formă = refuz;
//   * timpul real = ora de pornire + timpul scurs, pe ceasul aparatului (aritmetică fără fus orar, ca în fișier); dacă intervalul trece prin schimbarea
//     orei oficiale a României, se spune (orele pot diferi cu 1 oră de ora oficială).
// ════════════════════════════════════════════════════════════════
import { parseNumar } from '../izoDocumenteLogica.js'

export const MAX_BYTES_EXCEL = 10 * 1024 * 1024   // un export de manometru are zeci de KB; peste 10 MB nu e un astfel de fișier
export const MAX_PUNCTE = 5000                    // ~52 de zile la 15 min; tabelul din PDF are ~117 rânduri pe pagină
export const FACTOR_PAUZA = 1.5                   // un interval mai mare de 1,5 × pasul obișnuit = pauză în înregistrare
export const SALT_PRESIUNE_MIN_BAR = 2            // salt de presiune între două citiri vecine: peste max(2 bar, 2% din presiunea maximă)
export const SALT_PRESIUNE_RELATIV = 0.02
export const SALT_TEMPERATURA_C = 5               // salt de temperatură între două citiri vecine: peste 5 °C
const TOLERANTA_SECUNDE = 0.01                    // timpul ca fracțiune de zi: 0,0104166… × 86400 = 900,0000000002

export const MIME_EXCEL = ['application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
export const ACCEPT_EXCEL = '.xls,.xlsx,' + MIME_EXCEL.join(',')
export const esteExcel = (f) => !!f && (/\.xlsx?$/i.test(f.name || '') || MIME_EXCEL.includes(f.type))

export const MESAJ_FORMAT_NECUNOSCUT = 'Nu recunosc fișierul ca export de manometru înregistrator. Forma citită: „Date : ZZ-LL-AAAA” (celula A1), '
  + '„Hour : hh:mm:ss” (A2), „t(hh:mm:ss)” (A3), apoi canalele „CH1(bar)”, „CH2(Celsius)”… și valorile de la rândul 4. '
  + 'Alt model de manometru nu se citește automat (nu ghicesc coloanele): încarcă diagrama ca PDF sau cere adăugarea formatului.'

function eroare(text, extra = {}) { const e = new Error(text); Object.assign(e, extra); return e }
const eroareFormat = (text) => eroare(text, { formatNecunoscut: true })

// ── unitățile din antet ──
// cheia = unitatea fără spații, litere mici (º = °); orice altceva = necunoscută
const UNITATI = {
  bar: { marime: 'presiune', um: 'bar' },
  celsius: { marime: 'temperatura', um: '°C' },
  '°c': { marime: 'temperatura', um: '°C' },
  degc: { marime: 'temperatura', um: '°C' },
}
export function unitateDinAntet(text) {
  const k = String(text ?? '').replace(/\s+/g, '').replace(/º/g, '°').toLowerCase()
  return UNITATI[k] || null
}
export const ETICHETA_MARIME = { presiune: 'Presiune', temperatura: 'Temperatură' }

// ── celulele ──
// → { gol: true } | { numar } | { text } | { rea: motiv } — după TIPUL celulei, apoi valoarea
export function clasificaCelula(c) {
  if (!c) return { gol: true }
  if (c.f != null && (c.t === 'z' || c.v === undefined)) return { rea: 'formulă fără rezultat salvat' }
  if (c.t === 'z') return { gol: true }
  if (c.t === 'e') return { rea: `eroare Excel ${c.w || ''}`.trim() }
  if (c.t === 'b') return { rea: 'valoare logică (TRUE / FALSE)' }
  if (c.t === 'd') return { rea: 'dată calendaristică în loc de număr' }
  if (c.t === 'n') return typeof c.v === 'number' && Number.isFinite(c.v) ? { numar: c.v } : { rea: 'număr nevalid' }
  if (c.t === 's' || c.t === 'str') {
    const s = String(c.v ?? '')
    return /\S/.test(s) ? { text: s.trim() } : { gol: true }
  }
  return { rea: `tip de celulă necunoscut (${c.t})` }
}

const RE_NUMAR_TEXT = /^-?[0-9]+(?:[.,][0-9]+)?$/
// „caracter rătăcit”: 1–2 semne fără nicio literă / cifră (exportul real are un „`” pe un canal neconectat). DOAR acesta e tolerat pe un canal fără valori;
// o eroare Excel, TRUE / FALSE, o formulă fără rezultat sau orice text cu litere / cifre = refuz și acolo (absența numerelor nu dovedește deconectarea).
const RE_RATACIT = /^[^\p{L}\p{N}]{1,2}$/u
export const MAX_RATACITE_PE_CANAL = 3
// valoarea unui canal → { gol } | { valoare } | { rea, ratacit? }
export function valoareCanal(c) {
  const k = clasificaCelula(c)
  if (k.gol || k.rea) return k
  if (k.numar !== undefined) return { valoare: k.numar }
  if (!RE_NUMAR_TEXT.test(k.text)) return { rea: `text „${k.text.slice(0, 30)}” în loc de număr`, ratacit: RE_RATACIT.test(k.text) }
  const v = parseNumar(k.text)
  return Number.isFinite(v) ? { valoare: v } : { rea: `text „${k.text.slice(0, 30)}” în loc de număr` }
}

const RE_TIMP_TEXT = /^([0-9]{1,4}):([0-5][0-9]):([0-5][0-9])$/
// timpul scurs de la pornire → { gol } | { secunde } | { rea }
export function timpScurs(c) {
  const k = clasificaCelula(c)
  if (k.gol || k.rea) return k
  if (k.numar !== undefined) {
    const s = k.numar * 86400
    if (k.numar < 0) return { rea: 'timp negativ' }
    const r = Math.round(s)
    return Math.abs(s - r) <= TOLERANTA_SECUNDE ? { secunde: r } : { rea: 'timp care nu cade pe o secundă întreagă' }
  }
  const m = RE_TIMP_TEXT.exec(k.text)
  return m ? { secunde: Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) } : { rea: `timpul „${k.text.slice(0, 30)}” nu e în forma hh:mm:ss` }
}

// ── antetul ──
const zileInLuna = (a, l) => [31, (a % 4 === 0 && (a % 100 !== 0 || a % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][l - 1]
const RE_DATA = /^Date[ \t]*:[ \t]*([0-9]{2})-([0-9]{2})-([0-9]{4})$/i
const RE_ORA = /^Hour[ \t]*:[ \t]*([0-9]{2}):([0-9]{2}):([0-9]{2})$/i
const RE_ANTET_TIMP = /^t\(hh:mm:ss\)$/i
const RE_ANTET_CANAL = /^CH([0-9]{1,2})\(([^()]*)\)$/i
const textCelula = (c) => { const k = clasificaCelula(c); return k.text !== undefined ? k.text : null }
const faraSpatii = (s) => String(s).replace(/\s+/g, '')

export function citesteDataStart(text) {
  const m = RE_DATA.exec(String(text ?? '').trim())
  if (!m) return null
  const z = Number(m[1]), l = Number(m[2]), a = Number(m[3])
  return l >= 1 && l <= 12 && z >= 1 && z <= zileInLuna(a, l) ? { an: a, luna: l, zi: z } : null
}
export function citesteOraStart(text) {
  const m = RE_ORA.exec(String(text ?? '').trim())
  if (!m) return null
  const h = Number(m[1]), mi = Number(m[2]), s = Number(m[3])
  return h <= 23 && mi <= 59 && s <= 59 ? { ora: h, minut: mi, secunda: s } : null
}
// foaia are semnătura formatului (A1 / A2 / A3): doar atunci se citește; altfel nu se ghicește nimic din ea
export function areSemnatura(celula) {
  return RE_DATA.test(String(textCelula(celula(0, 0)) ?? '')) && RE_ORA.test(String(textCelula(celula(1, 0)) ?? ''))
    && RE_ANTET_TIMP.test(faraSpatii(textCelula(celula(2, 0)) ?? ''))
}

// ── timpul afișat (fără fus orar: ceasul aparatului) ──
const p2 = (n) => String(n).padStart(2, '0')
export const momentStart = ({ an, luna, zi, ora, minut, secunda }) => Date.UTC(an, luna - 1, zi, ora, minut, secunda)
export function fmtMoment(ms) {
  const d = new Date(ms)
  return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`
}
export function fmtDurata(sec) {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 3600)}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`
}
// ziua în cuvinte („joi, 8 octombrie 2026”): în previzualizare, ca o dată citită invers (LL-ZZ în loc de ZZ-LL) să se vadă imediat (L17)
const ZILE = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă']
const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']
export function ziInCuvinte(ms) {
  const d = new Date(ms)
  return `${ZILE[d.getUTCDay()]}, ${d.getUTCDate()} ${LUNI[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}
// durata în cuvinte: „32 h”, „1 h 30 min”, „15 min”
export function fmtDurataScurt(sec) {
  const s = Math.max(0, Math.round(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  const parti = [h ? `${h} h` : '', m ? `${m} min` : '', r ? `${r} s` : ''].filter(Boolean)
  return parti.length ? parti.join(' ') : '0 s'
}
export const fmtNr = (v) => (Number.isFinite(v) ? v.toLocaleString('ro-RO', { maximumFractionDigits: 3, useGrouping: false }) : '—')

// decalajul orei oficiale a României (minute) la un moment UTC; null = nu se poate calcula (browser fără date de fus orar)
let FMT_BUC = null
function decalajBucuresti(ms) {
  try {
    FMT_BUC ||= new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    const p = Object.fromEntries(FMT_BUC.formatToParts(new Date(ms)).map(x => [x.type, x.value]))
    const d = Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 60000)
    return Number.isFinite(d) ? d : null
  } catch (_) { return null }
}
// O oră a ceasului aparatului (citită ca ora României, `w` = ms „fără fus”) → decalajele cu care există: [120] iarna, [180] vara, ambele = oră AMBIGUĂ
// (ora repetată la trecerea la ora de iarnă), niciunul = oră INEXISTENTĂ (ora sărită primăvara); null = necunoscut
export function interpretariOraLocala(w) {
  const r = []
  for (const off of [120, 180]) {
    const d = decalajBucuresti(w - off * 60000)
    if (d == null) return null
    if (d === off) r.push(off)
  }
  return r
}
// Intervalul (ceasul aparatului ≈ ora României) atinge schimbarea orei? Se verifică fiecare oră a intervalului (și capetele): o oră ambiguă / inexistentă
// sau un decalaj diferit față de început = DA (conservator). true / false / null (necunoscut). (Jakarinos r1 P2: un singur decalaj fix rata 03:30–04:30, 25.10.)
export function treceSchimbareaOrei(startMs, sfarsitMs) {
  let primul = null
  const verifica = (w) => {
    const i = interpretariOraLocala(w)
    if (i == null) return null
    if (i.length !== 1) return true
    if (primul == null) primul = i[0]
    return i[0] !== primul
  }
  for (let w = startMs; ; w = Math.min(w + 3600000, sfarsitMs)) {
    const r = verifica(w)
    if (r !== false) return r
    if (w >= sfarsitMs) return false
  }
}

// pasul obișnuit = intervalul cel mai des întâlnit între citiri vecine (la egalitate, cel mai mic)
export function pasObisnuit(timpi) {
  const f = new Map()
  for (let i = 1; i < timpi.length; i++) { const d = timpi[i] - timpi[i - 1]; f.set(d, (f.get(d) || 0) + 1) }
  let pas = null, n = -1
  for (const [d, k] of f) if (k > n || (k === n && d < pas)) { pas = d; n = k }
  return pas
}

/**
 * Citește foaia recunoscută. `celula(r, c)` = obiectul SheetJS al celulei (0-based) sau undefined; `ultimulRand` / `ultimaColoana` = marginile foii.
 * → rezultatul (vezi citesteRegistruManometru); aruncă Error (`formatNecunoscut` / `randRau`) cu mesaj în română.
 */
export function citesteFoaieManometru({ celula, ultimulRand, ultimaColoana, numeFoaie = '' }) {
  if (!areSemnatura(celula)) throw eroareFormat(MESAJ_FORMAT_NECUNOSCUT)
  const data = citesteDataStart(textCelula(celula(0, 0)))
  const ora = citesteOraStart(textCelula(celula(1, 0)))
  if (!data) throw eroareFormat(`Data din antet („${textCelula(celula(0, 0))}”) nu e o zi validă în forma ZZ-LL-AAAA.`)
  if (!ora) throw eroareFormat(`Ora din antet („${textCelula(celula(1, 0))}”) nu e o oră validă hh:mm:ss.`)
  const start = { ...data, ...ora }

  // canalele: B3, C3… până la prima celulă goală; după ea antetul trebuie să fie gol
  const canaleAntet = []
  let c = 1
  for (; c <= ultimaColoana; c++) {
    const k = clasificaCelula(celula(2, c))
    if (k.gol) break
    const m = k.text !== undefined ? RE_ANTET_CANAL.exec(faraSpatii(k.text)) : null
    if (!m) throw eroareFormat(`Antetul coloanei ${numeColoana(c)} („${k.text ?? '?'}”) nu e de forma „CHn(unitate)”. ` + MESAJ_FORMAT_NECUNOSCUT)
    const nr = Number(m[1])
    if (canaleAntet.some(x => x.nr === nr)) throw eroareFormat(`Canalul CH${nr} apare de două ori în antet.`)
    canaleAntet.push({ nr, coloana: c, antet: k.text, unitateText: m[2].trim(), unitate: unitateDinAntet(m[2]) })
  }
  for (let c2 = c + 1; c2 <= ultimaColoana; c2++) {
    if (!clasificaCelula(celula(2, c2)).gol) throw eroareFormat(`Antetul are o coloană goală (${numeColoana(c)}) urmată de alte coloane: nu știu cărui canal îi aparțin.`)
  }
  if (!canaleAntet.length) throw eroareFormat('Antetul nu are niciun canal („CH1(bar)”…).')
  const ultimaCanal = canaleAntet[canaleAntet.length - 1].coloana

  // rândurile de date
  const randuri = []   // { rand, secunde, valori: [valoare | null per canal din antet] }
  // celulele care nu sunt nici număr, nici goale, pe fiecare canal din antet: { rand, motiv, ratacit }. Pe un canal CU valori = refuz (nu știu ce valoare
  // era acolo); pe un canal FĂRĂ nicio valoare: doar caracterele rătăcite (RE_RATACIT, cel mult MAX_RATACITE_PE_CANAL) = avertisment, canalul rămâne ignorat
  // (exportul real are un „`” rătăcit pe CH5, rândul 30); orice altceva = refuz
  const rele = canaleAntet.map(() => [])
  let goaleInMijloc = 0, goaleInAsteptare = 0
  for (let r = 3; r <= ultimulRand; r++) {
    // o celulă cu conținut în afara coloanelor din antet = refuz (nu se aruncă date tăcut)
    for (let cc = ultimaCanal + 1; cc <= ultimaColoana; cc++) {
      const k = clasificaCelula(celula(r, cc))
      if (!k.gol) throw eroare(`Rândul ${r + 1}, coloana ${numeColoana(cc)}: are date, dar coloana nu are antet de canal.`, { randRau: r + 1 })
    }
    const t = timpScurs(celula(r, 0))
    let areRele = false
    const valori = canaleAntet.map((ch, i) => {
      const v = valoareCanal(celula(r, ch.coloana))
      if (v.rea) { rele[i].push({ rand: r + 1, motiv: v.rea, ratacit: v.ratacit === true }); areRele = true; return null }
      return v.gol ? null : v.valoare
    })
    if (t.rea) throw eroare(`Rândul ${r + 1}, coloana A (timpul): ${t.rea}.`, { randRau: r + 1 })
    if (t.gol) {
      if (valori.some(v => v !== null)) throw eroare(`Rândul ${r + 1} are valori, dar nu are timpul (coloana A).`, { randRau: r + 1 })
      if (!areRele) goaleInAsteptare++   // rând fără timp, doar cu celule rele: contează la canalul lor (mai jos), nu ca rând gol
      continue
    }
    goaleInMijloc += goaleInAsteptare; goaleInAsteptare = 0   // rândurile goale de la final nu contează
    const prec = randuri[randuri.length - 1]
    if (prec && t.secunde <= prec.secunde) {
      throw eroare(`Rândul ${r + 1}: timpul ${fmtDurata(t.secunde)} nu e după cel de pe rândul ${prec.rand} (${fmtDurata(prec.secunde)}). Fișierul nu e în ordinea timpului.`, { randRau: r + 1 })
    }
    randuri.push({ rand: r + 1, secunde: t.secunde, valori })
    if (randuri.length > MAX_PUNCTE) throw eroare(`Fișierul are peste ${MAX_PUNCTE} de înregistrări: împarte-l (o probă pe fișier).`)
  }
  if (randuri.length < 2) throw eroareFormat(randuri.length ? 'Fișierul are o singură înregistrare: nu e o diagramă.' : 'Fișierul nu are nicio înregistrare sub antet.')

  // canalele folosite: unitate cunoscută + cel puțin o valoare; restul se spun
  const canale = [], ignorate = []
  canaleAntet.forEach((ch, i) => {
    const nrValori = randuri.reduce((n, x) => n + (x.valori[i] !== null ? 1 : 0), 0)
    if (nrValori && rele[i].length) {
      const x = rele[i][0]
      throw eroare(`Rândul ${x.rand}, canalul CH${ch.nr} (coloana ${numeColoana(ch.coloana)}): ${x.motiv}`
        + (rele[i].length > 1 ? ` (și încă ${rele[i].length - 1} ${rele[i].length === 2 ? 'celulă' : 'celule'} pe acest canal)` : '')
        + '. Canalul are valori, deci nu pot ști ce valoare era acolo: corectează fișierul sau încarcă diagrama ca PDF.', { randRau: x.rand })
    }
    if (!nrValori) {
      // canal fără nicio valoare: tolerat DOAR cu câteva caractere rătăcite; altceva (eroare, TRUE, formulă, text) = refuz (Jakarinos r1 P1)
      const rea = rele[i].find(x => !x.ratacit)
      if (rea || rele[i].length > MAX_RATACITE_PE_CANAL) {
        const x = rea || rele[i][0]
        throw eroare(`Rândul ${x.rand}, canalul CH${ch.nr} (coloana ${numeColoana(ch.coloana)}): ${x.motiv}`
          + (rea ? '' : ` (și încă ${rele[i].length - 1} celule fără număr)`)
          + '. Canalul nu are nicio valoare citibilă, dar nici nu e gol: nu pot spune dacă era neconectat. Corectează fișierul sau încarcă diagrama ca PDF.', { randRau: x.rand })
      }
      ignorate.push({ nr: ch.nr, antet: ch.antet, motiv: 'fara_date', rele: rele[i].map(({ rand, motiv }) => ({ rand, motiv })) })
      return
    }
    if (!ch.unitate) { ignorate.push({ nr: ch.nr, antet: ch.antet, unitateText: ch.unitateText, nrValori, motiv: 'unitate_necunoscuta' }); return }
    canale.push({ nr: ch.nr, antet: ch.antet, coloana: numeColoana(ch.coloana), marime: ch.unitate.marime, um: ch.unitate.um, idx: i })
  })
  if (!canale.some(ch => ch.marime === 'presiune')) {
    const nec = ignorate.filter(x => x.motiv === 'unitate_necunoscuta')
    throw eroareFormat('Fișierul nu are niciun canal de presiune în bar cu valori'
      + (nec.length ? ` (canale cu unitate necunoscută: ${nec.map(x => `CH${x.nr} „${x.unitateText}”`).join(', ')} — nu le convertesc)` : '') + ': nu pot desena diagrama.')
  }
  const puncte = randuri.map(x => ({ rand: x.rand, secunde: x.secunde, valori: canale.map(ch => x.valori[ch.idx]) }))
  const startMs = momentStart(start)
  const durata = puncte[puncte.length - 1].secunde - puncte[0].secunde
  const pas = pasObisnuit(puncte.map(p => p.secunde))
  const rez = {
    format: 'grafico', foaie: numeFoaie, start, startMs,
    canale: canale.map(({ idx, ...ch }) => ch), ignorate, puncte, pas, durata,
    sfarsitMs: startMs + puncte[puncte.length - 1].secunde * 1000,
    primulMs: startMs + puncte[0].secunde * 1000,
  }
  rez.statistici = rez.canale.map((ch, i) => statisticiCanal(puncte, i))
  rez.pauze = pauze(puncte, pas)
  rez.avertismente = avertismente(rez, { goaleInMijloc })
  return rez
}

export function numeColoana(c) {
  let s = '', n = c + 1
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) }
  return s
}

// prima / ultima / minimul / maximul unui canal, doar pe valorile existente (lipsa ≠ 0)
export function statisticiCanal(puncte, i) {
  let prima = null, ultima = null, min = null, max = null, nr = 0, lipsa = []
  for (const p of puncte) {
    const v = p.valori[i]
    if (v === null) { lipsa.push(p.secunde); continue }
    nr++
    const x = { secunde: p.secunde, valoare: v }
    if (!prima) prima = x
    ultima = x
    if (!min || v < min.valoare) min = x
    if (!max || v > max.valoare) max = x
  }
  return { prima, ultima, min, max, nr, lipsa }
}

// intervalele dintre citiri vecine mai mari de FACTOR_PAUZA × pas
export function pauze(puncte, pas) {
  const r = []
  if (!(pas > 0)) return r
  for (let i = 1; i < puncte.length; i++) {
    const d = puncte[i].secunde - puncte[i - 1].secunde
    if (d > FACTOR_PAUZA * pas) r.push({ de: puncte[i - 1].secunde, pana: puncte[i].secunde, lipsa: Math.round(d / pas) - 1 })
  }
  return r
}

// salturile unui canal între citiri vecine (fără pauză între ele), grupate pe serii în același sens
export function salturi(puncte, i, prag, pas) {
  const r = []
  let cur = null
  for (let k = 1; k < puncte.length; k++) {
    const a = puncte[k - 1], b = puncte[k]
    const va = a.valori[i], vb = b.valori[i]
    const vecine = !(pas > 0) || (b.secunde - a.secunde) <= FACTOR_PAUZA * pas
    const d = va !== null && vb !== null && vecine ? vb - va : 0
    if (Math.abs(d) > prag) {
      const sens = Math.sign(d)
      if (cur && cur.sens === sens && cur.pana === a.secunde) { cur.pana = b.secunde; cur.la = vb }
      else { cur = { sens, de: a.secunde, pana: b.secunde, dela: va, la: vb }; r.push(cur) }
    } else cur = null
  }
  return r
}

function listaTimpi(rez, secunde, max = 5) {
  const t = secunde.slice(0, max).map(s => fmtMoment(rez.startMs + s * 1000).slice(11))
  return t.join(', ') + (secunde.length > max ? ` și încă ${secunde.length - max}` : '')
}

// avertismentele (nu opresc generarea; se arată ÎNAINTE de încărcare): { tip, text }
export function avertismente(rez, { goaleInMijloc = 0 } = {}) {
  const a = []
  const m = (s) => fmtMoment(rez.startMs + s * 1000)
  for (const x of rez.ignorate.filter(x => x.motiv === 'unitate_necunoscuta')) {
    a.push({ tip: 'unitate_necunoscuta', text: `CH${x.nr} are unitatea „${x.unitateText}”, pe care nu o recunosc: canalul (${x.nrValori} valori) NU intră în diagramă și nici în tabel (nu convertesc unități).` })
  }
  for (const x of rez.ignorate.filter(x => x.motiv === 'fara_date' && x.rele?.length)) {
    a.push({ tip: 'celule_ratacite', text: `CH${x.nr} nu are nicio valoare (canal neconectat), dar are ${x.rele.length === 1 ? 'o celulă' : x.rele.length + ' celule'} care nu ${x.rele.length === 1 ? 'e număr' : 'sunt numere'} `
      + `(${x.rele.slice(0, 3).map(r => `rândul ${r.rand}: ${r.motiv}`).join('; ')}${x.rele.length > 3 ? '; …' : ''}): ${x.rele.length === 1 ? 'ignorată' : 'ignorate'}, canalul nu intră în diagramă.` })
  }
  if (!rez.canale.some(ch => ch.marime === 'temperatura')) a.push({ tip: 'fara_temperatura', text: 'Fișierul nu are canal de temperatură (°C) cu valori: diagrama are doar presiunea.' })
  if (rez.puncte[0].secunde !== 0) a.push({ tip: 'start_nenul', text: `Prima înregistrare e la ${fmtDurata(rez.puncte[0].secunde)} după ora de pornire din antet (${m(0)}).` })
  rez.canale.forEach((ch, i) => {
    const l = rez.statistici[i].lipsa
    if (l.length) a.push({ tip: 'lipsa_valori', text: `CH${ch.nr} (${ch.um}): lipsesc ${l.length} ${l.length === 1 ? 'valoare' : 'valori'} (la ${listaTimpi(rez, l)}). În tabel apar cu „—”, în diagramă ca întrerupere; nu se completează.` })
  })
  for (const p of rez.pauze) {
    a.push({ tip: 'pauza', text: `Între ${m(p.de)} și ${m(p.pana)} nu există înregistrări (pasul obișnuit e ${fmtDurataScurt(rez.pas)}; lipsesc ~${p.lipsa} ${p.lipsa === 1 ? 'citire' : 'citiri'}).` })
  }
  const neregulate = rez.puncte.slice(1).filter((p, k) => { const d = p.secunde - rez.puncte[k].secunde; return d !== rez.pas && d <= FACTOR_PAUZA * rez.pas }).length
  if (neregulate) a.push({ tip: 'pas_neregulat', text: `Pasul înregistrării nu e constant: ${neregulate} ${neregulate === 1 ? 'interval diferă' : 'intervale diferă'} de ${fmtDurataScurt(rez.pas)}.` })
  rez.canale.forEach((ch, i) => {
    const st = rez.statistici[i]
    const prag = ch.marime === 'presiune' ? Math.max(SALT_PRESIUNE_MIN_BAR, SALT_PRESIUNE_RELATIV * Math.max(Math.abs(st.max.valoare), Math.abs(st.min.valoare))) : SALT_TEMPERATURA_C
    for (const s of salturi(rez.puncte, i, prag, rez.pas)) {
      a.push({ tip: ch.marime === 'presiune' ? 'salt_presiune' : 'salt_temperatura',
        text: `CH${ch.nr}: ${s.sens < 0 ? 'scădere' : 'creștere'} bruscă de ${ch.marime === 'presiune' ? 'presiune' : 'temperatură'}, de la ${fmtNr(s.dela)} la ${fmtNr(s.la)} ${ch.um} între ${m(s.de)} și ${m(s.pana)} `
          + `(peste ${fmtNr(Math.round(prag * 100) / 100)} ${ch.um} între două citiri vecine)${ch.marime === 'presiune' ? ': verifică dacă e o schimbare voită a treptei de presiune.' : '.'}` })
    }
  })
  if (goaleInMijloc) a.push({ tip: 'randuri_goale', text: `${goaleInMijloc} ${goaleInMijloc === 1 ? 'rând gol' : 'rânduri goale'} între înregistrări (fără timp și fără valori): ${goaleInMijloc === 1 ? 'sărit' : 'sărite'}.` })
  const dst = treceSchimbareaOrei(rez.primulMs, rez.sfarsitMs)
  if (dst === true) a.push({ tip: 'schimbare_ora', text: 'Intervalul trece prin schimbarea orei oficiale (vară / iarnă): orele sunt cele ale ceasului aparatului (ora de pornire + timpul scurs) și pot diferi cu 1 oră de ora oficială după schimbare.' })
  if (dst === null) a.push({ tip: 'schimbare_ora_necunoscuta', text: 'Nu pot verifica dacă intervalul trece prin schimbarea orei oficiale (browserul nu are datele de fus orar).' })
  return a
}

/** Registrul SheetJS (XLSX.read) → rezultatul. Exact O foaie cu semnătura formatului; zero sau mai multe = refuz. */
export function citesteRegistruManometru(wb, XLSX) {
  const cuSemnatura = (wb?.SheetNames || []).filter(n => {
    const ws = wb.Sheets[n]
    return ws && areSemnatura((r, c) => ws[XLSX.utils.encode_cell({ r, c })])
  })
  if (!cuSemnatura.length) throw eroareFormat(MESAJ_FORMAT_NECUNOSCUT)
  if (cuSemnatura.length > 1) throw eroareFormat(`Fișierul are ${cuSemnatura.length} foi cu antet de manometru (${cuSemnatura.map(n => `„${n}”`).join(', ')}): nu știu pe care s-o citesc. Încarcă un fișier cu o singură probă.`)
  const ws = wb.Sheets[cuSemnatura[0]]
  const ref = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : null
  if (!ref) throw eroareFormat(MESAJ_FORMAT_NECUNOSCUT)
  return citesteFoaieManometru({
    celula: (r, c) => ws[XLSX.utils.encode_cell({ r, c })], ultimulRand: ref.e.r, ultimaColoana: ref.e.c, numeFoaie: cuSemnatura[0],
  })
}

async function incarcaXlsx() {
  const m = await import('xlsx-js-style')
  return m.default?.read ? m.default : m
}

// SHA-256 (hex) al fișierului sursă — identitatea lui în PDF (numele poate fi schimbat, conținutul nu); null = browserul nu-l poate calcula
export async function sha256Hex(bytes) {
  try {
    const d = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
  } catch (_) { return null }
}

/**
 * Fișierul ales (File / Blob cu nume) → { ...rezultat, fisierNume, fisierMarime, sha256 }. Aruncă Error cu mesaj în română (`formatNecunoscut` = alt format).
 * `xlsx` = modulul SheetJS (testele îl dau direct; în browser se încarcă la cerere).
 */
export async function citesteExcelManometru(fisier, { xlsx } = {}) {
  if (!esteExcel(fisier)) throw eroareFormat('Fișierul nu e un tabel Excel (.xls / .xlsx).')
  if (!(fisier.size > 0)) throw eroareFormat('Fișierul Excel e gol.')
  if (fisier.size > MAX_BYTES_EXCEL) throw eroareFormat(`Fișierul are ${(fisier.size / 1048576).toFixed(1)} MB: un export de manometru are câteva zeci de KB. Nu îl citesc.`)
  const XLSX = xlsx || await incarcaXlsx()
  const bytes = new Uint8Array(await fisier.arrayBuffer())
  let wb
  try {
    wb = XLSX.read(bytes, { type: 'array', cellFormula: true, sheetStubs: true, cellDates: false, cellHTML: false })
  } catch (e) {
    throw eroareFormat('Fișierul nu se poate deschide ca tabel Excel (stricat sau alt format): ' + (e?.message || String(e)))
  }
  const rez = citesteRegistruManometru(wb, XLSX)
  // amprenta e obligatorie: diagrama tipărește numele + SHA-256 ca identitate a sursei (Excel-ul nu se păstrează în arhivă); fără ea nu se generează
  const sha256 = await sha256Hex(bytes)
  if (!sha256) throw eroare('Browserul nu a putut calcula amprenta (SHA-256) a fișierului: diagrama nu se generează fără ea. Deschide ERP-ul într-un browser actualizat și încearcă din nou.')
  return { ...rez, fisierNume: fisier.name || 'manometru.xls', fisierMarime: fisier.size, sha256 }
}

// ── pe ce poziții se poate încărca Excel-ul manometrului ──
// Poziția de diagramă („Diagramă înregistrator presiune / temperatură” și variantele ei din template-uri): denumirea conține „diagram”.
const normal = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const esteDiagramaProba = (doc) => !!doc && /\bdiagram/.test(normal(doc.denumire_document))

// Verificarea alegerii când printre fișiere e un Excel → mesaj sau null (Excel-ul singur, pe o poziție de diagramă).
export function verificaAlegereExcel(doc, fisiere) {
  const l = fisiere || []
  const excel = l.filter(esteExcel)
  if (!excel.length) return null
  if (!esteDiagramaProba(doc)) return `„${excel[0].name}” e un tabel Excel: se acceptă doar pe poziția de diagramă a probei de presiune (din el se generează diagrama PDF). Aici încarcă PDF sau imagini.`
  if (l.length > 1) return 'Excel-ul manometrului se încarcă singur (un singur fișier): din el se generează diagrama. PDF-urile / imaginile se încarcă separat.'
  return null
}

// Numele PDF-ului generat (ciornă, ca la documentele generate din ERP): CIORNA_Diagrama_<probă>_<ziua de start>.pdf
export function numeDiagrama(unitateEticheta, rez) {
  const slug = (s) => normal(s).replace(/[^a-z0-9._-]+/gi, '_').replace(/^_+|_+$/g, '').slice(0, 40)
  const zi = `${rez.start.an}-${p2(rez.start.luna)}-${p2(rez.start.zi)}`
  return `CIORNA_Diagrama_${slug(unitateEticheta) || 'proba'}_${zi}.pdf`
}
export const esteDiagramaGenerata = (doc) => !!doc && doc.sursa === 'upload' && /^CIORNA_Diagrama_/.test(doc.fisier_nume || '')
