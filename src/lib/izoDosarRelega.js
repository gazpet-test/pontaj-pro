// Logica pură a re-legării sudurilor din dosar la pachetele de lansare încărcate după import (CTC S1, migrarea 20270133a;
// docs/ctc/S1_IMPORT_SUDURI_DOSAR.md §7). Contractul RPC-urilor:
//   fn_izo_dosar_relega_plan(p_proiect, p_tronson) → { tronson_nr, numar: { total, schimbate, neschimbate }, inainte: { legatura: n }, dupa: { legatura: n },
//     tranzitii: { "din>in": n }, randuri: [{ dosar_id, sudura_id, cheie, rand, serie, din: {legatura, teava_id, bucata_id, cod_pachet}, in: {…} }],
//     avertismente: [{ cod, detaliu, rand, cheie, sudura_id }], amprenta }
//   fn_izo_dosar_relega(p_proiect, p_tronson, p_motiv, p_amprenta) → { relegare_id (null la 0 schimbări), schimbate, numar: { …, inainte, dupa, tranzitii } }
// Regula legăturii e DOAR pe server (fn_izo_dosar_reconciliaza, aceeași cu importul): ecranul afișează, nu recalculează (L19).
import { AMPRENTA_RE, LEGATURI, mapeazaEroareDosar } from './izoImportSuduriDosar.js'

export const ETICHETA_LEGATURA = { teava: 'țeavă (pachet)', bucata: 'bucată (stoc)', nerezolvata: 'nerezolvată', ambigua: 'serie ambiguă', fara_serie: 'fără serie' }
// eticheta unei legături: doar valorile contractului (o cheie moștenită ca „constructor” nu e etichetă)
export const etichetaLegatura = k => (typeof k === 'string' && Object.hasOwn(ETICHETA_LEGATURA, k) ? ETICHETA_LEGATURA[k] : '—')

const obiect = x => !!x && typeof x === 'object' && !Array.isArray(x)
const intN = v => v == null || Number.isInteger(v)
const textN = v => v == null || typeof v === 'string'
const natural = v => Number.isInteger(v) && v >= 0
// numărătorile pe legătură: EXACT cele 5 chei ale contractului, fiecare întreg ≥ 0 (o cheie lipsă / în plus = formă refuzată, L18)
const peLegatura = o => obiect(o) && Object.keys(o).length === LEGATURI.length && LEGATURI.every(k => Object.hasOwn(o, k) && natural(o[k]))
// tranzițiile: chei „din>in” cu ambele capete din contract (și același tip: „teava>teava” = altă țeavă sau alt cod din pachet), valori întregi > 0
const tranzitiiValide = o => obiect(o) && Object.entries(o).every(([k, n]) => {
  const p = k.split('>'); return p.length === 2 && LEGATURI.includes(p[0]) && LEGATURI.includes(p[1]) && Number.isInteger(n) && n > 0
})
const legaturaValida = l => obiect(l) && LEGATURI.includes(l.legatura) && intN(l.teava_id) && intN(l.bucata_id) && textN(l.cod_pachet)
const sumaValori = o => Object.values(o).reduce((s, n) => s + n, 0)

/** Previzualizarea are forma integrală folosită de ecran (orice lipsă = răspuns refuzat, nu afișare care pică) și numărătorile coerente între ele. */
export function relegaPlanAreForma(d) {
  if (!obiect(d) || !AMPRENTA_RE.test(String(d.amprenta ?? '')) || !Number.isInteger(d.tronson_nr)) return false
  const n = d.numar
  if (!obiect(n) || !['total', 'schimbate', 'neschimbate'].every(k => natural(n[k])) || n.schimbate + n.neschimbate !== n.total) return false
  if (!peLegatura(d.inainte) || !peLegatura(d.dupa) || sumaValori(d.inainte) !== n.total || sumaValori(d.dupa) !== n.total) return false
  if (!tranzitiiValide(d.tranzitii) || !Array.isArray(d.randuri) || d.randuri.length !== n.schimbate || !Array.isArray(d.avertismente)) return false
  if (!d.randuri.every(r => obiect(r) && Number.isInteger(r.dosar_id) && Number.isInteger(r.sudura_id) && typeof r.cheie === 'string' && intN(r.rand) && textN(r.serie)
    && legaturaValida(r.din) && legaturaValida(r.in))) return false
  // tranzițiile = EXACT numărătoarea rândurilor schimbate pe „din>in” (fiecare rând într-o singură tranziție)
  const dinRanduri = {}
  for (const r of d.randuri) { const k = `${r.din.legatura}>${r.in.legatura}`; dinRanduri[k] = (dinRanduri[k] || 0) + 1 }
  const chei = Object.keys(d.tranzitii)
  if (chei.length !== Object.keys(dinRanduri).length || !chei.every(k => dinRanduri[k] === d.tranzitii[k])) return false
  return d.avertismente.every(a => obiect(a) && typeof a.cod === 'string' && textN(a.detaliu) && textN(a.cheie) && intN(a.rand))
}

/** Rezultatul aplicării: relegare_id întreg (număr sau text de cifre) când s-a scris ceva, null la 0 schimbări; numărătorile întregi. Altceva = NEDOVEDIT. */
export function relegaRezultatAreForma(d) {
  if (!obiect(d) || !natural(d.schimbate) || !obiect(d.numar) || !natural(d.numar.total)) return false
  const id = d.relegare_id
  const idOk = (typeof id === 'number' && Number.isInteger(id) && id > 0) || (typeof id === 'string' && /^[1-9][0-9]{0,17}$/.test(id))
  return d.schimbate === 0 ? id === null : idOk
}

/** Tranzițiile ca listă ordonată (cele mai multe întâi), cu etichetele legăturilor. */
export function listaTranzitii(t) {
  return Object.entries(obiect(t) ? t : {}).map(([k, n]) => {
    const [din, in_] = k.split('>')
    return { din, in: in_, n, text: din === in_ ? `${etichetaLegatura(din)}: altă țeavă / bucată sau alt cod din pachet` : `${etichetaLegatura(din)} → ${etichetaLegatura(in_)}` }
  })
    .sort((a, b) => b.n - a.n || a.text.localeCompare(b.text))
}

/**
 * Departajările din avertismentele serverului (r5: seria pe mai multe poziții = țeavă tăiată; regula e DOAR pe server, fn_izo_dosar_reconciliaza):
 * câte suduri au fost legate după codul sudurii din pachet / după lungime și câte au rămas ambigue pentru că cele două criterii arată poziții diferite.
 * Ecranul le arată vizibil (nu doar în lista pliată), ca omul să știe că nu sunt potriviri directe. Text = null când nu e nimic de spus.
 */
export function departajari(avertismente) {
  const n = { sudura: 0, lungime: 0, conflict: 0 }
  for (const a of Array.isArray(avertismente) ? avertismente : []) {
    if (a?.cod === 'departajat_sudura') n.sudura++
    else if (a?.cod === 'departajat_lungime') n.lungime++
    else if (a?.cod === 'departajare_conflict') n.conflict++
  }
  const legate = n.sudura + n.lungime
  const parti = []
  if (legate) parti.push(`${legate} ${legate === 1 ? 'sudură legată' : 'suduri legate'} prin departajare (aceeași serie pe mai multe poziții — țeavă tăiată): ${n.sudura} după codul sudurii din pachet, ${n.lungime} după lungime (±0,01 m). Verifică poziția aleasă în avertismente (departajat_…).`)
  if (n.conflict) parti.push(`${n.conflict} ${n.conflict === 1 ? 'sudură rămâne ambiguă' : 'suduri rămân ambigue'}: codul din pachet și lungimea arată poziții diferite (departajare_conflict) — de lămurit în pachet.`)
  return { ...n, text: parti.length ? parti.join(' ') : null }
}

/**
 * Mesajele erorilor re-legării, pe aceeași clasificare ca importul (mapeazaEroareDosar: transportul întâi; 4xx = refuz cert). Re-legarea nu are cheie per
 * intenție: un răspuns pierdut se lămurește cu o previzualizare nouă (dacă a trecut, arată 0 schimbări; o aplicare repetată cu amprenta veche = PT412, HTTP 412).
 */
export function mapeazaEroareRelega(error, status = null) {
  const m = mapeazaEroareDosar(error, status)
  if (!m) return null
  if (m.tip === 'necunoscut') return { ...m, mesaj: 'Răspunsul serverului nu a ajuns (rețea / timeout). Nu se știe dacă re-legarea a trecut: previzualizează din nou — dacă a trecut, previzualizarea arată 0 schimbări (nu se aplică de două ori).' }
  // PT412 (HTTP 412) = confirmarea veche a re-legării (40001 ar fi venit ca HTTP 500 = necunoscut; review r3)
  if (m.tip === 'concurenta' || error.code === 'PT412') return { ...m, tip: 'concurenta', mesaj: 'Starea tronsonului sau a pachetelor s-a schimbat de la previzualizare (alt import, o scriere de teren sau o corectare în pachet). Nimic nu s-a scris: previzualizează din nou și confirmă.' }
  // PT409 (HTTP 409): un rând al pachetelor / țevilor proiectului e ținut de o scriere în curs (NOWAIT): refuz cert, nimic scris. Serverul NU trimite
  // 55P03 pentru asta: PostgREST dă clasei 55 HTTP 500, care aici înseamnă (prudent) răspuns pierdut — Jakarinos r3 P2
  if (error.code === 'PT409') return { tip: 'ocupat', mesaj: 'Pachetele de lansare ale proiectului au o modificare în curs. Nimic nu s-a scris: reîncearcă peste câteva secunde (previzualizează din nou și confirmă).' }
  if (m.tip === 'drept') return { ...m, mesaj: 'Nu ai drept să refaci legăturile (doar managerul de proiect sau owner-ul).' }
  if (m.tip === 'lipsa_rpc') return { ...m, mesaj: 'Re-legarea nu există încă pe server (migrarea 20270133a nu e aplicată).' }
  return m
}
