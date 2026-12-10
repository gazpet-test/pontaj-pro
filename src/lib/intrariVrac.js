// Intrările de motorină vrac în rezervoare (logistica_achizitii_vrac) — logica pură a ecranului
// „Intrări în rezervor”: dubluri aviz/factură, completarea facturii pe același rând, numărul avizului.
// Cererea lui Răzvan 10.12.2026: factura vine la 2–3 zile după aviz și se trecea a doua oară aceeași
// livrare (stocul creștea de două ori). Fără migrare: tabela NU are coloane pentru numărul avizului,
// data facturii sau cantitatea din aviz → le ținem ca rânduri marcate în `observatii` (formatul de mai jos).
//
// Stocul rezervorului îl ține trigger-ul trg_achizitii_stoc (update_stoc_achizitie, AFTER INSERT/UPDATE/DELETE):
// la UPDATE adună NEW.cantitate_litri − OLD.cantitate_litri, deci schimbarea cantității pe rândul existent
// se reflectă o singură dată. Ecranul NU scrie stocul.

export const ZILE_DUBLURA = 3            // ±3 zile față de data intrării noi
export const TOLERANTA_DUBLURA = 0.01    // ±1% din cantitatea intrării noi
export const CANTITATE_MAXIMA = 50000    // CHECK check_achizitii_cantitate_valida (0 < cantitate ≤ 50000)
export const LUNGIME_MAXIMA_NR = 100

export const MARCAJ_AVIZ = 'Aviz nr. '
export const MARCAJ_FACTURA = 'Factură completată: data '

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/
const RE_SUME = /^\d+(\.\d{1,2})?$/      // numeric(10,2): mai multe zecimale s-ar rotunji în tăcere → refuz
const RE_AVIZ = /^Aviz nr\.[ \t]+(\S(?:.*\S)?)[ \t]*$/
const RE_FACT = /^Factură completată: data (\d{4}-\d{2}-\d{2})(?:[,;. \t].*)?$/

const text = v => (v == null ? '' : String(v)).trim()
const randuri = obs => text(obs) ? String(obs).split(/\r?\n/) : []

/** Ziua 'AAAA-LL-ZZ' → milisecunde UTC; null dacă nu e o dată reală (ex. 2026-02-30). */
export function ziUtc(zi) {
  if (typeof zi !== 'string' || !RE_DATA.test(zi)) return null
  const [a, l, z] = zi.split('-').map(Number)
  const ms = Date.UTC(a, l - 1, z)
  const d = new Date(ms)
  return d.getUTCFullYear() === a && d.getUTCMonth() === l - 1 && d.getUTCDate() === z ? ms : null
}

/** Numărul de zile de la `a` la `b` (b − a); null dacă una nu e dată validă. */
export function zileIntre(a, b) {
  const x = ziUtc(a), y = ziUtc(b)
  return x == null || y == null ? null : Math.round((y - x) / 86400000)
}

/** Ziua `zi` ± `n` zile, ca 'AAAA-LL-ZZ'; null la dată invalidă. */
export function adunaZile(zi, n) {
  const ms = ziUtc(zi)
  return ms == null ? null : new Date(ms + n * 86400000).toISOString().slice(0, 10)
}

/** 'AAAA-LL-ZZ' → 'ZZ.LL.AAAA' (afișare); textul neschimbat dacă nu e dată. */
export const dataRo = zi => (ziUtc(zi) == null ? text(zi) : `${zi.slice(8, 10)}.${zi.slice(5, 7)}.${zi.slice(0, 4)}`)

/** Cantitate/sumă din câmpul de formular (input type=number → punct zecimal) în sutimi întregi; null = invalid. */
export function inSutimi(v) {
  const s = typeof v === 'number' ? (Number.isFinite(v) ? v.toFixed(2) : '') : text(v)
  if (!RE_SUME.test(s)) return null
  const [i, z = ''] = s.split('.')
  return Number(i) * 100 + Number((z + '00').slice(0, 2))
}

const dinSutimi = c => c / 100
/** Litri cu semn pentru mesaje: „+20”, „−15,5”. */
export const litriCuSemn = c => `${c > 0 ? '+' : c < 0 ? '−' : ''}${(Math.abs(c) / 100).toLocaleString('ro-RO', { maximumFractionDigits: 2 })}`
export const litri = v => Number(v).toLocaleString('ro-RO', { maximumFractionDigits: 2 })

/** O intrare fără număr de factură (null, gol sau doar spații) = „lipsește factura”. */
export const lipsesteFactura = intrare => !text(intrare?.numar_factura)

/** Numărul avizului din observații (rândul „Aviz nr. …”); null dacă nu există. */
export function avizDinObservatii(obs) {
  for (const r of randuri(obs)) {
    const m = RE_AVIZ.exec(r)
    if (m) return m[1]
  }
  return null
}

/** Data facturii din observații (rândul „Factură completată: data AAAA-LL-ZZ…”); null dacă nu există. */
export function dataFacturiiDinObservatii(obs) {
  for (const r of randuri(obs)) {
    const m = RE_FACT.exec(r)
    if (m && ziUtc(m[1]) != null) return m[1]
  }
  return null
}

/** Observațiile salvate la o intrare nouă: rândul avizului primul, apoi textul liber. null dacă amândouă lipsesc. */
export function observatiiCuAviz(aviz, obs) {
  const a = text(aviz).replace(/[\r\n]+/g, ' ')
  const o = text(obs)
  if (!a) return o || null
  return o ? `${MARCAJ_AVIZ}${a}\n${o}` : `${MARCAJ_AVIZ}${a}`
}

/** Textul liber din observații, fără rândurile marcate (aviz / factură completată) — pentru afișare. */
export function observatiiLibere(obs) {
  return randuri(obs).filter(r => !RE_AVIZ.test(r) && !RE_FACT.test(r)).join('\n').trim()
}

/**
 * Intrările care par aceeași livrare cu cea nouă: același rezervor, data la cel mult ±3 zile,
 * cantitatea la cel mult ±1% din cantitatea nouă. Ordonate după apropierea datei, apoi cele mai noi.
 * `nou` = { rezervor_id, data_achizitie, cantitate_litri }. Intrare cu dată/cantitate invalidă = ignorată.
 */
export function gasesteDubluri(intrari, nou, { exceptId = null } = {}) {
  const c = Number(nou?.cantitate_litri)
  if (!Number.isFinite(c) || c <= 0 || ziUtc(nou?.data_achizitie) == null) return []
  const toleranta = c * TOLERANTA_DUBLURA
  return (intrari || [])
    .filter(i => i && i.id !== exceptId && String(i.rezervor_id) === String(nou.rezervor_id))
    .map(i => ({ i, zile: zileIntre(nou.data_achizitie, i.data_achizitie), q: Number(i.cantitate_litri) }))
    .filter(x => x.zile != null && Math.abs(x.zile) <= ZILE_DUBLURA && Number.isFinite(x.q) && Math.abs(x.q - c) <= toleranta + 1e-9)
    .sort((x, y) => Math.abs(x.zile) - Math.abs(y.zile) || String(y.i.data_achizitie).localeCompare(String(x.i.data_achizitie)) || (Number(y.i.id) - Number(x.i.id)))
    .map(x => x.i)
}

/** Fereastra de date în care se caută dublurile pe server (filtrul înaintea oricărei limite, L23). */
export function fereastraDubluri(zi) {
  const de = adunaZile(zi, -ZILE_DUBLURA), pana = adunaZile(zi, ZILE_DUBLURA)
  return de && pana ? { de, pana } : null
}

/** Mesajul de avertizare (cererea lui Răzvan, textul exact) pentru prima dublură, plus câte mai sunt. */
export function textAvertizareDubluri(dubluri) {
  if (!dubluri?.length) return ''
  const d = dubluri[0]
  let t = `Pare aceeași livrare cu intrarea din ${dataRo(d.data_achizitie)} (${litri(d.cantitate_litri)} L). Dacă ai primit factura pentru ea, folosește „Completează factura” pe acel rând.`
  if (dubluri.length > 1) t += `\n(Mai sunt ${dubluri.length - 1} intrări asemănătoare în aceleași zile.)`
  return t
}

/**
 * Validarea formularului „Completează factura”. `f` = { numar, data, cantitate, cost } (texte din formular),
 * `intrare` = rândul citit din BD, `azi` = 'AAAA-LL-ZZ' (ziua în București).
 * Rezultat: { erori, avertizari, diferentaSutimi, valori: { numar, data, cantitate, cost } }.
 * cost gol = rămâne costul existent al rândului.
 */
export function valideazaFactura(f, intrare, azi) {
  const erori = [], avertizari = []
  const numar = text(f?.numar)
  if (!numar) erori.push('Completează numărul facturii.')
  else if (numar.length > LUNGIME_MAXIMA_NR) erori.push(`Numărul facturii e prea lung (cel mult ${LUNGIME_MAXIMA_NR} de caractere).`)
  else if (/[\r\n]/.test(String(f.numar))) erori.push('Numărul facturii trebuie să fie pe un singur rând.')

  const data = text(f?.data)
  if (ziUtc(data) == null) erori.push('Alege data facturii.')
  else if (ziUtc(azi) != null && data > azi) erori.push('Data facturii nu poate fi în viitor.')
  else if (ziUtc(intrare?.data_achizitie) != null && data < intrare.data_achizitie) {
    avertizari.push(`Data facturii (${dataRo(data)}) e înaintea datei intrării (${dataRo(intrare.data_achizitie)}).`)
  }

  const cS = inSutimi(f?.cantitate)
  if (cS == null || cS <= 0) erori.push('Cantitatea facturată trebuie să fie un număr mai mare ca 0, cu cel mult 2 zecimale.')
  else if (cS > CANTITATE_MAXIMA * 100) erori.push(`Cantitatea facturată depășește ${litri(CANTITATE_MAXIMA)} L.`)

  let costS = null
  if (text(f?.cost)) {
    costS = inSutimi(f.cost)
    if (costS == null) erori.push('Costul total trebuie să fie un număr pozitiv, cu cel mult 2 zecimale.')
  }

  const vechiS = inSutimi(intrare?.cantitate_litri)
  if (vechiS == null) erori.push('Cantitatea din intrare nu poate fi citită; reîncarcă lista.')
  const diferentaSutimi = cS != null && vechiS != null ? cS - vechiS : null

  return {
    erori, avertizari, diferentaSutimi,
    valori: { numar, data, cantitate: cS == null ? null : dinSutimi(cS), cost: costS == null ? null : dinSutimi(costS) },
  }
}

/** Rândul de observații adăugat la completarea facturii (păstrează cantitatea din aviz când diferă). */
export function notaFactura(dataFactura, vechiLitri, nouLitri) {
  const vS = inSutimi(vechiLitri), nS = inSutimi(nouLitri)
  let t = `${MARCAJ_FACTURA}${dataFactura}`
  if (vS != null && nS != null && vS !== nS) {
    t += `, cantitate aviz ${litri(dinSutimi(vS))} L, facturată ${litri(dinSutimi(nS))} L (diferență ${litriCuSemn(nS - vS)} L)`
  }
  return t
}

/**
 * UPDATE-ul pe același rând + condițiile CAS (L01): rândul se schimbă doar dacă are încă exact
 * cantitatea, numărul facturii și observațiile citite. 0 rânduri = altcineva l-a schimbat între timp.
 * `valori` = rezultatul valid din valideazaFactura.
 */
export function construiesteCompletare(intrare, valori) {
  const obsVechi = intrare.observatii == null ? null : String(intrare.observatii)
  const nota = notaFactura(valori.data, intrare.cantitate_litri, valori.cantitate)
  const patch = {
    numar_factura: valori.numar,
    cantitate_litri: valori.cantitate,
    observatii: text(obsVechi) ? `${obsVechi.replace(/\s+$/, '')}\n${nota}` : nota,
  }
  const cost = valori.cost != null ? valori.cost : (intrare.cost_total == null ? null : Number(intrare.cost_total))
  if (valori.cost != null) patch.cost_total = valori.cost
  // Prețul pe litru urmează costul pe cantitatea nouă (prețul mediu ponderat al rezervorului îl folosește).
  if (cost != null && Number.isFinite(cost) && valori.cantitate > 0) patch.pret_per_litru = Number((cost / valori.cantitate).toFixed(4))
  const cas = {
    id: intrare.id,
    rezervor_id: intrare.rezervor_id,
    cantitate_litri: intrare.cantitate_litri,
    numar_factura: intrare.numar_factura == null ? null : intrare.numar_factura,
    observatii: obsVechi,
  }
  return { patch, cas }
}

/** Aplică condițiile CAS pe un query supabase (null → IS NULL, altfel egalitate exactă). */
export function aplicaCas(q, cas) {
  let r = q
  for (const [k, v] of Object.entries(cas)) r = v == null ? r.is(k, null) : r.eq(k, v)
  return r
}

/** Ordinea listei: cele mai noi primele (data intrării desc, apoi id desc). */
export function ordoneazaIntrari(intrari) {
  return [...(intrari || [])].sort((a, b) => String(b.data_achizitie).localeCompare(String(a.data_achizitie)) || (Number(b.id) - Number(a.id)))
}
