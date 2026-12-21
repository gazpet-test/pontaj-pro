// ════════════════════════════════════════════════════════════════════════════
// Formularul QR de alimentare (QrUtilajPage): citirea de la bord obligatorie
// ════════════════════════════════════════════════════════════════════════════
// Decizia owner-ului (07.12.2026): QR-ul e metoda principală de alimentare, deci fiecare alimentare
// vine cu citirea de la bord: MAȘINILE cu km, UTILAJELE cu orele. O singură definiție (L19) pentru
// „ce citire cerem” și „e validă”, folosită de ecran (câmpul afișat, butonul, trimiterea) și de teste.
//
// Tipul vine din ce afișa deja pagina: utilaj.metric_tip din răspunsul qr-utilaj-info
//   'km'  → mașină  → km obligatoriu
//   'ore' → utilaj  → orele obligatorii
//   orice altceva ('none', lipsă, valoare necunoscută) → nu știm sigur ce contor are:
//         arătăm ambele câmpuri și cerem CEL PUȚIN UNA (km SAU ore), ca omul să nu rămână blocat.
// Avertismentele (valoare sub ultima cunoscută, peste plafon, salt mare) NU blochează: ecranul
// cere confirmare. Pragurile sunt cele comune din citiriBord.js (PRAG_CITIRI: plafonul; GARDA_ACTIV: saltul față de utilaj), nu altele noi.

import { PRAG_CITIRI, GARDA_ACTIV, citireSuspectaFataDeActiv } from './citiriBord.js'

export const TIP_KM = 'km'
export const TIP_ORE = 'ore'
export const TIP_ORICARE = 'oricare'

export function tipCitireBord(utilaj) {
  const t = utilaj?.metric_tip
  if (t === 'km') return TIP_KM
  if (t === 'ore') return TIP_ORE
  return TIP_ORICARE
}

// Valoarea din câmp. input type="number" dă în `value` fie '', fie un număr valid în forma HTML
// („valid floating-point number”: 125400, 3450.5, .5, 1e5). Când omul a scris ceva ce browserul
// nu poate citi (ex. „1e”, sau virgula pe un telefon care n-o acceptă), `value` e tot '' dar
// `validity.badInput` e true → apelantul trimite `invalid = true`, ca să nu-l luăm drept câmp gol (L18).
// Întoarce { gol: true } | { gol: false, valoare: număr > 0 } | { gol: false, valoare: null } (greșit).
const FORMAT = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/
export function citesteValoareBord(text, invalid = false) {
  if (invalid === true) return { gol: false, valoare: null }
  if (text == null) return { gol: true }
  if (typeof text === 'number') {
    return Number.isFinite(text) && text > 0 ? { gol: false, valoare: text } : { gol: false, valoare: null }
  }
  if (typeof text !== 'string') return { gol: false, valoare: null }
  const s = text.trim()
  if (s === '') return { gol: true }
  if (!FORMAT.test(s)) return { gol: false, valoare: null }
  const v = Number(s)
  return Number.isFinite(v) && v > 0 ? { gol: false, valoare: v } : { gol: false, valoare: null }
}

// Ultima valoare cunoscută din pagină (utilaj.km_actuali / utilaj.ore_functionare): număr > 0 sau null.
const ultimaCunoscuta = v => {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : (typeof v === 'string' && FORMAT.test(v.trim()) ? Number(v.trim()) : NaN)
  return Number.isFinite(n) && n > 0 ? n : null
}

const fmt = n => Number(n).toLocaleString('ro-RO')

const TEXT = {
  km: { lipsa: 'Scrie km de la bord', gresit: 'Km: scrie un număr mai mare ca 0, ex: 125400', unit: 'km' },
  ore: { lipsa: 'Scrie orele de la bord', gresit: 'Ore: scrie un număr mai mare ca 0, ex: 3450 sau 3450.5 (cu punct)', unit: 'ore' },
}
export const TEXT_LIPSA_ORICARE = 'Scrie km SAU orele de la bord (cel puțin una)'

// TKT-2026-0413: saltul se judecă față de valoarea de pe utilaj cu pragul gărzii (GARDA_ACTIV: 3.000 km / 300 h, același ca în BD),
// nu cu vechiul prag de 80.000 km. Dacă șoferul trimite oricum, alimentarea se salvează, dar BD o marchează „de verificat” și NU urcă
// km / orele utilajului până o confirmă biroul (migrarea 20270308b) — textul îi spune asta.
const DUPA_TRIMITERE = 'Dacă trimiți așa, alimentarea se salvează, iar biroul verifică cifra.'
function avertismente(tip, val, ultim) {
  const prag = PRAG_CITIRI[tip]
  const u = TEXT[tip].unit
  const out = []
  if (val > prag.plafon) {
    out.push(`Ai scris ${fmt(val)} ${u} — pare prea mult. Verifică să nu fi scris o cifră în plus.`)
  } else if (ultim != null && citireSuspectaFataDeActiv(val, ultim, GARDA_ACTIV[tip]) && val > ultim) {
    out.push(`Ai scris ${fmt(val)} ${u}, cu ${fmt(Math.round(val - ultim))} ${u} peste ultima valoare cunoscută (${fmt(ultim)} ${u}). Verifică să nu fi scris o cifră în plus. ${DUPA_TRIMITERE}`)
  }
  if (ultim != null && val < ultim) {
    out.push(`Ai scris ${fmt(val)} ${u}, mai puțin decât ultima valoare cunoscută (${fmt(ultim)} ${u}). Verifică cifra la bord. ${DUPA_TRIMITERE}`)
  }
  return out
}

// tip = rezultatul lui tipCitireBord; km / ore = textul din câmpuri; kmInvalid / oreInvalid = câmpul are
// text pe care browserul nu-l poate citi (validity.badInput); ultimKm / ultimOre = ultima valoare
// cunoscută (poate lipsi). Întoarce:
//   ok            — se poate trimite (după confirmarea avertismentelor, dacă sunt)
//   valori        — { km, ore } de trimis (număr sau null; câmpul care nu se cere pleacă null)
//   erori         — { km, ore } textul de sub fiecare câmp (null = fără eroare)
//   mesaj         — prima problemă, pentru butonul de trimitere (null când ok)
//   lipsa         — true când problema e doar lipsa citirii (ecranul o arată abia după prima apăsare)
//   avertismente  — texte care NU blochează (cer confirmare)
export function valideazaCitireBord({ tip, km, ore, kmInvalid = false, oreInvalid = false, ultimKm = null, ultimOre = null }) {
  const t = tip === TIP_KM || tip === TIP_ORE ? tip : TIP_ORICARE
  const cere = { km: t !== TIP_ORE, ore: t !== TIP_KM }
  const citit = { km: citesteValoareBord(km, kmInvalid), ore: citesteValoareBord(ore, oreInvalid) }
  const ultim = { km: ultimaCunoscuta(ultimKm), ore: ultimaCunoscuta(ultimOre) }
  const erori = { km: null, ore: null }
  const valori = { km: null, ore: null }
  const avert = []
  let lipsa = false

  for (const c of ['km', 'ore']) {
    if (!cere[c]) continue
    const r = citit[c]
    if (r.gol) continue
    if (r.valoare == null) { erori[c] = TEXT[c].gresit; continue }
    valori[c] = r.valoare
    avert.push(...avertismente(c, r.valoare, ultim[c]))
  }

  if (t === TIP_ORICARE) {
    if (citit.km.gol && citit.ore.gol) {
      erori.km = TEXT_LIPSA_ORICARE
      erori.ore = TEXT_LIPSA_ORICARE
      lipsa = true
    }
  } else if (citit[t].gol) {
    erori[t] = TEXT[t].lipsa
    lipsa = true
  }

  const mesaj = erori.km || erori.ore || null
  const ok = mesaj == null
  return {
    ok,
    tip: t,
    valori: ok ? valori : { km: null, ore: null },
    erori,
    mesaj,
    lipsa: !ok && lipsa,
    avertismente: ok ? avert : [],
  }
}

export function textConfirmareCitireBord(avertismente) {
  return '⚠️ Verifică cifra de la bord:\n\n' + (avertismente || []).map(a => `• ${a}`).join('\n') + '\n\nTrimit oricum?'
}
