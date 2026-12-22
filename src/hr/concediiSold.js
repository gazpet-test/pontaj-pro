// HR → Concedii → Sold zile CO (migrarea 20270310b, fn_hr_concediu_sold): logica fără React, testată în src/hr/concediiSold.test.js.
// Soldul vine din BD (o singură definiție, L19): drept anual (employees.co_maxim_zile, implicit 21), zile lucrătoare din cererile aprobate
// și din cele în curs (depusă / semnată de MP), zile CO din pontaj, zile CO din pontaj fără cerere, rămase = drept − aprobate − în curs.
// Reportul din anii trecuți NU e în ERP.

// L17: anul curent în ora României, nu în UTC / ora calculatorului
export function anCurentRo(acum = new Date()) {
  const an = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', year: 'numeric' }).format(acum))
  return Number.isInteger(an) ? an : acum.getUTCFullYear()
}

const CAMPURI = ['angajat_id', 'an', 'drept_zile', 'zile_aprobate', 'zile_in_curs', 'zile_co_pontaj', 'zile_co_fara_cerere', 'zile_ramase']

// L23 (review r5): soldul se citește pe PAGINI keyset (angajat_id crescător, „după ultimul id”) până la pagina GOALĂ — nu „pagina mai mică
// decât pasul”: un plafon de server (max-rows, implicit 1000, oricât de mic) nu poate tăia lista în tăcere. cerePagina(dupa, pas) întoarce
// { data, error } (ca supabase-js). Eroare, răspuns care nu e listă sau id lipsă / care nu crește strict = eroare vizibilă, nu listă parțială.
// L24 (review jak r3): `{ signal }` (AbortSignal) OPREȘTE bucla — verificat înaintea FIECĂREI pagini și după fiecare răspuns; semnalul
// se dă și cererii (cerePagina(dupa, pas, signal)), ca cererea în zbor să fie oprită. Anulat = { data: null, error: null, anulat: true }:
// nici listă (parțială), nici eroare de arătat; nicio cerere după anulare.
export const PAS_SOLD = 500
const anulat = () => ({ data: null, error: null, anulat: true })
export async function citesteSoldPaginat(cerePagina, pas = PAS_SOLD, { signal = null } = {}) {
  const tot = []
  for (let dupa = null; ;) {
    if (signal?.aborted) return anulat()
    let res
    try { res = await cerePagina(dupa, pas, signal) } catch (e) { return signal?.aborted ? anulat() : { data: null, error: e } }
    if (signal?.aborted) return anulat()
    const { data, error } = res || {}
    if (error) return { data: null, error }
    if (!Array.isArray(data)) return { data: null, error: { message: 'Răspuns neașteptat de la server (nu e o listă).' } }
    if (data.length === 0) return { data: tot, error: null }
    for (const r of data) {
      const id = r?.angajat_id
      if (!Number.isInteger(id) || (dupa != null && !(id > dupa))) {
        return { data: null, error: { message: 'Lista soldului a venit neordonată sau fără angajat (paginare oprită).' } }
      }
      dupa = id
      tot.push(r)
    }
  }
}

// L18: un rând cu valori lipsă / nenumerice nu devine 0 — se numără separat și ecranul îl arată ca neclar
export function normalizeazaSold(rows, an) {
  if (!Array.isArray(rows)) return { randuri: [], invalide: 0, eroare: 'Răspuns neașteptat de la server.' }
  const randuri = []
  let invalide = 0
  for (const r of rows) {
    const ok = r && CAMPURI.every(k => Number.isInteger(r[k])) && r.an === an
    if (ok) randuri.push(Object.fromEntries(CAMPURI.map(k => [k, r[k]])))
    else invalide++
  }
  return { randuri, invalide, eroare: null }
}

// zile CO din pontaj pe care nu le acoperă nicio cerere activă — calculate în BD pe ZILE (diferență de mulțimi), nu din totaluri:
// 5 zile CO în iulie fără cerere + 5 zile cerute în august = 5 fără cerere, nu 0 (review r4). Semnal pentru HR, nu corecție.
export const zileFaraCerere = r => r.zile_co_fara_cerere

export function stareSold(r) {
  if (r.zile_ramase < 0) return 'depasit'
  if (r.zile_ramase <= 3) return 'putin'
  return 'ok'
}

// ordinea din tabel: 'ramase' (crescător, apoi nume) sau 'nume'
export function sorteazaSold(randuri, numeDupaId = {}, ordine = 'ramase') {
  const nume = r => (numeDupaId[r.angajat_id] || `#${r.angajat_id}`)
  return [...randuri].sort((a, b) => {
    if (ordine === 'ramase' && a.zile_ramase !== b.zile_ramase) return a.zile_ramase - b.zile_ramase
    return nume(a).localeCompare(nume(b), 'ro') || a.angajat_id - b.angajat_id
  })
}

export function filtreazaSold(randuri, { angajatId = null, numeDupaId = {}, cauta = '' } = {}) {
  const q = String(cauta || '').trim().toLocaleLowerCase('ro')
  return randuri.filter(r => (angajatId == null || r.angajat_id === angajatId)
    && (!q || (numeDupaId[r.angajat_id] || '').toLocaleLowerCase('ro').includes(q)))
}

export function totaluriSold(randuri) {
  return randuri.reduce((t, r) => ({
    angajati: t.angajati + 1,
    aprobate: t.aprobate + r.zile_aprobate,
    inCurs: t.inCurs + r.zile_in_curs,
    faraCerere: t.faraCerere + zileFaraCerere(r),
    depasiti: t.depasiti + (r.zile_ramase < 0 ? 1 : 0),
  }), { angajati: 0, aprobate: 0, inCurs: 0, faraCerere: 0, depasiti: 0 })
}

// L18: refuzul de drept e spus ca atare; restul = eroare de citire (nu „nicio zi”)
export function mesajEroareSold(e) {
  if (!e) return null
  if (e.code === '42501' || e.message === 'CONCEDII_FARA_DREPT') return 'Soldul îl văd doar HR (editor / admin) și owner-ul.'
  if (e.message === 'SOLD_AN_INVALID') return 'Anul ales nu e valid.'
  return 'Soldul nu s-a putut citi: ' + (e.hint || e.message || String(e))
}
