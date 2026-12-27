// ═══════════════════════════════════════════════════════════════════════════
// citireCompleta.js — toate rândurile unei interogări PostgREST, pe chei, și ordinea catalogului de deviz în client.
//
// PostgREST dă cel mult 1000 de rânduri pe cerere (max-rows), indiferent de .limit(): o citire FĂRĂ ordine și FĂRĂ paginare primește un SUBSET
// care depinde de ordinea fizică a rândurilor în tabel. Review #1158 r8 (Rest de decontat): după confirmarea ofertei în „Rest de decontat”
// (rândurile vechi mutate în istoric, cele confirmate scrise la loc) „Contract” din ActivitatiProiectPanel și stadiul fizic din verificariProiect
// se schimbau pe proiectele cu peste 1000 de articole, deși datele erau echivalente — defectul era al cititorilor, confirmarea doar îl făcea vizibil.
// Audit de noapte 26.12.2026 (D1/D3/D5/D6/D8/D14): același plafon tăia Raportul Lunar de pe Panou, Cantitățile unei licitații, documentele
// personale, autorizațiile de citit, auditul split ANAF; iar buclele manuale de paginare din Pontaj opreau citirea la prima pagină picată
// ca și cum s-ar fi terminat datele. De aici: un singur ajutor, care citește până la pagina goală și ARUNCĂ la eroare (L18: eroare ≠ listă goală);
// garda statică src/citiriFaraPaginare.test.js refuză citirile noi nepaginate pe tabelele mari.
// Aici: paginareKeyset (src/hrDeciziiUtil.js, L23) pe id crescător, pagini de `pas`, până la pagina goală; o eroare se ARUNCĂ.
// Runda Astra 6.3 (27.12.2026): vederile fără id se citesc pe CHEIE compusă (citesteToateCheie), nu pe poziție; calendarul se citește cu
// citesteCalendar (eroare = eroare, nu „fără sărbători”); listele au mesajul lor (mesajListaIncompleta), fără „nimic salvat”.
// ═══════════════════════════════════════════════════════════════════════════
import { paginareKeyset } from '../hrDeciziiUtil.js'

/**
 * Toate rândurile: fabrica() = supabase.from(...).select('id, …') cu filtrele, FĂRĂ order / limit (le pune paginarea: order('id') + limit(pas) + gt('id', ultim)).
 * Rezultatul e tabloul rândurilor (nu { data, error }); eroarea PostgREST se aruncă. Ordinea dorită în ecran se dă în client (sort), nu în cerere.
 */
export const citesteToate = (fabrica, pas = 1000) => paginareKeyset((ultim, n) => {
  const q = fabrica().order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
}, pas)

/**
 * Citire STABILĂ pentru salvări / exporturi cu bani (review #1530 r63 P1): paginarea citește tabelul în mai multe cereri, iar o bifă mutată
 * între două pagini (diurnă debifată pe o zi deja citită, bifată pe una necitită) dă un rezultat care n-a existat niciodată în bază (500 → 550
 * lei, cu mesaj de succes). Verificarea simplă cerută: se citește de DOUĂ ori; dacă a doua citire nu e identică rând cu rând, se aruncă
 * `MSG_DATE_SCHIMBATE` (omul reia), nimic nu se salvează / exportă. Identic = aceleași rânduri, aceleași valori (cheile comparate sortat).
 */
export const MSG_DATE_SCHIMBATE = 'datele s-au schimbat în timpul citirii — reia'
export async function citesteToateStabil(fabrica, pas = 1000) {
  const prima = await citesteToate(fabrica, pas)
  const aDoua = await citesteToate(fabrica, pas)
  if (!aceleasiRanduri(prima, aDoua)) throw new Error(MSG_DATE_SCHIMBATE)
  return prima
}
/** textul canonic al unei valori (cheile obiectelor sortate, la orice adâncime), ca două rânduri egale să dea același text indiferent de ordinea cheilor */
const canonic = v => v == null ? 'null' : Array.isArray(v) ? `[${v.map(canonic).join(',')}]`
  : typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonic(v[k])}`).join(',')}}` : JSON.stringify(v)
export const aceleasiRanduri = (a, b) => a.length === b.length && a.every((r, i) => canonic(r) === canonic(b[i]))

/**
 * Setările cu bani ale diurnelor (review #1530 r63 P1): citirea `settings` picată sau o cheie lipsă / goală NU mai cade pe valoarea
 * implicită din cod (tarif 50 lei, IBAN-ul firmei scris în sursă) — plata se salva și exportul BT pleca cu tarif greșit și mesaj de succes.
 * Eroare = eroare (se aruncă), apelantul oprește totul ÎNAINTE de orice salvare / export. Întoarce { cheie: valoare } pentru TOATE cheile cerute.
 */
export async function citesteSetari(supabase, chei) {
  const { data, error } = await supabase.from('settings').select('key, value').in('key', chei)
  if (error) throw error
  if (!Array.isArray(data)) throw new Error('setări: răspuns neașteptat')
  const out = {}
  for (const k of chei) {
    const r = data.find(x => x.key === k)
    if (!r || r.value == null || String(r.value).trim() === '') throw new Error(`setarea „${k}” lipsește — completeaz-o în Setări`)
    out[k] = r.value
  }
  return out
}
/** tariful pe zi din setare: număr strict pozitiv, altfel eroare (un „50abc” sau 0 nu e un tarif) */
export function tarifDinSetare(valoare, cheie = 'diurna_amount') {
  const n = Number(valoare)
  if (!Number.isFinite(n) || n <= 0) throw new Error(`setarea „${cheie}” nu e un tarif valid (${valoare})`)
  return n
}

/**
 * Toate rândurile unei surse FĂRĂ coloană `id` (vederi, ex. v_audit_split_detail), pe o CHEIE compusă unică (`chei` = coloanele, în ordinea
 * cheii): keyset — după fiecare pagină se cer rândurile cu cheia mai mare SAU EGALĂ cu ultima primită (.or pe tuplă, filtruDupaCheie inclusiv;
 * rândul-cursor revine și se sare o dată), ordonate pe chei, până la pagina fără rânduri noi. Paginarea pe POZIȚIE (.range) deplasa rândurile când cineva insera / ștergea între două cereri
 * (export ANAF cu 1.201 rânduri din 1.200 distincte — review #1530 Astra 6.3 P1); cheia unui rând nu se mișcă. Unicitatea se VERIFICĂ: o cheie
 * văzută de două ori sau o cheie cu NULL = eroare (sursa nu e ce credeam), niciodată listă cu dubluri sau cu rânduri sărite tăcut.
 * fabrica() = select + filtre, FĂRĂ order / limit / or pe chei. Ordinea dorită în ecran se dă în client. Preferă citesteToate oriunde există `id`.
 */
export async function citesteToateCheie(fabrica, chei, pas = 1000, max = 200000) {
  if (!Array.isArray(chei) || !chei.length) throw new Error('citesteToateCheie: fără chei')
  if (!(pas >= 2)) throw new Error('citesteToateCheie: pasul trebuie să fie cel puțin 2 (pagina conține și ultimul rând al paginii dinainte)')
  const tot = [], vazute = new Set()
  // review Jakarinos #1530 r4 P1: paginile se cer cu „tupla >= ultim” (inclusiv), ca ultimul rând al paginii dinainte să revină primul pe
  // pagina următoare — se sare EXACT O dată; un al doilea rând cu aceeași cheie (dublură chiar pe limita paginii, pe care „> ultim” o excludea
  // tăcut) rămâne în pagină și pică pe verificarea de unicitate. Dacă rândul `ultim` a dispărut între timp (ștergere), pagina începe cu
  // următoarea cheie și nu se sare nimic.
  for (let ultim = null, ultimS = null; ;) {
    let q = fabrica()
    if (ultim) q = q.or(filtruDupaCheie(chei, ultim, true))
    for (const c of chei) q = q.order(c, { ascending: true })
    const { data, error } = await q.limit(pas)
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('citire: răspuns neașteptat')
    let noi = 0, repetat = false
    for (const r of data) {
      const k = chei.map(c => r[c])
      if (k.some(v => v == null)) throw new Error(`citire: cheie lipsă (${chei.join(', ')})`)
      const s = JSON.stringify(k)
      if (s === ultimS && !repetat) { repetat = true; continue }   // rândul-cursor, așteptat o singură dată
      if (vazute.has(s)) throw new Error(`citire: rând dublu pe cheia (${k.join(', ')})`)
      vazute.add(s); tot.push(r); noi++
    }
    if (!noi) return tot   // pagină goală sau doar rândul-cursor = sfârșit
    if (tot.length > max) throw new Error(`citire trunchiată: peste ${max} rânduri`)
    ultim = chei.map(c => data[data.length - 1][c]); ultimS = JSON.stringify(ultim)
  }
}
/**
 * Filtrul PostgREST „tupla > ultim”: k1 > a, sau (k1 = a și k2 > b), sau (k1 = a și k2 = b și k3 > c) …; textele între ghilimele duble (escapate).
 * `inclusiv` = „tupla >= ultim” (ultima comparație gte): rândul-cursor revine și el (citesteToateCheie îl sare o singură dată).
 */
export function filtruDupaCheie(chei, ultim, inclusiv = false) {
  const v = x => typeof x === 'number' ? String(x) : `"${String(x).replace(/["\\]/g, '\\$&')}"`
  const n = chei.length
  return chei.map((c, i) => {
    const op = inclusiv && i === n - 1 ? 'gte' : 'gt'
    const parti = [...chei.slice(0, i).map((e, j) => `${e}.eq.${v(ultim[j])}`), `${c}.${op}.${v(ultim[i])}`]
    return parti.length === 1 ? parti[0] : `and(${parti.join(',')})`
  }).join(',')
}

/**
 * Zilele din calendar_days între `deLa` și `panaLa` (inclusiv): rândurile sau EROARE. Un calendar necitit NU e „fără sărbători” (L18): plata
 * diurnelor ar ieși greșită cu mesaj de succes (23 diurne × 50 lei cu o sărbătoare: 1.100 corect, 1.150 la eroare — review #1530 Astra 6.3 P1).
 */
export async function citesteCalendar(supabase, deLa, panaLa, col = 'date,type') {
  const { data, error } = await supabase.from('calendar_days').select(col).gte('date', deLa).lte('date', panaLa)
  if (error) throw error
  if (!Array.isArray(data)) throw new Error('calendar: răspuns neașteptat')
  return data
}
/** Sărbătorile legale (type = 'legal') dintr-o citire a calendarului, ca Set de zile ISO. */
export const sarbatoriLegale = randuri => new Set((randuri || []).filter(d => d.type === 'legal').map(d => d.date))

/** Ordinea pontajului cum o dădeau cererile vechi (.order('employee_id').order('date')): angajat, apoi zi; la egalitate id (stabil). */
const cmpNr = (a, b) => (Number(a) || 0) - (Number(b) || 0)
export const ordinePontaj = (a, b) => cmpNr(a.employee_id, b.employee_id) || String(a.date || '').localeCompare(String(b.date || '')) || cmpNr(a.id, b.id)

/** Ordinea listei de cantități (OfertareCantitati), ca .order('ordine', { nullsFirst: false }).order('id') de dinainte: ordine crescător, NULL la sfârșit, apoi id. */
export const ordineCantitati = (a, b) => (a.ordine == null) - (b.ordine == null) || cmpNr(a.ordine, b.ordine) || cmpNr(a.id, b.id)

/** Mesajul pentru om când o citire completă a picat: ce s-a întâmplat + ce să facă; fără listă parțială. */
/**
 * Generația unei încărcări (L24; review #1530 r2): `ref` = { current: număr } ținut de ecran (useRef). Fiecare apel pornește o generație nouă
 * și întoarce `actuala()`, adevărat cât timp nicio altă încărcare n-a pornit după ea. Rezultatul unei încărcări vechi, terminată DUPĂ una
 * mai nouă (reușită sau picată), nu se mai aplică: nici datele, nici eroarea, nici „gata de încărcat” — altfel raportul lunii A reapare
 * peste luna B și exportul pleacă pe date greșite.
 */
export function generatieNoua(ref) { const g = ++ref.current; return () => ref.current === g }

const motivEroare = e => e?.message || String(e)
/** Pentru calcule / exporturi / salvări oprite ÎNAINTE de orice scriere: e adevărat că nimic nu s-a salvat. */
export const mesajCitireIncompleta = (ce, e) => `${ce} nu s-a putut citi complet (${motivEroare(e)}). Nimic nu a fost calculat sau salvat — reîncearcă.`
/**
 * Pentru LISTE (ecrane care doar arată): nu promite „nimic salvat” — reîncărcarea de după o salvare REUȘITĂ poate pica, iar omul ar repeta
 * salvarea (la Cantități: alt rând inserat — review #1530 Astra 6.3 P1). `dupa` = ce s-a făcut deja („Rândul a fost adăugat”).
 */
export const mesajListaIncompleta = (ce, e, dupa = null) =>
  `${dupa ? `${dupa}. ` : ''}${ce} nu s-a putut ${dupa ? 'reciti' : 'citi'} complet (${motivEroare(e)}): ce vezi poate fi vechi sau incomplet — apasă Reîncarcă.`

// ordinea de afișare a catalogului (CatalogDevizPanel), în client, ca .order('obiect_cod').order('deviz_cod').order('nr') de dinainte: text crescător
// pe coduri (comparare pe caractere), NULL la sfârșit (ca în PostgreSQL), la egalitate id crescător (ordine stabilă)
const cmpText = (a, b) => a == null ? (b == null ? 0 : 1) : b == null ? -1 : (a < b ? -1 : a > b ? 1 : 0)
export const ordineCatalog = (a, b) => cmpText(a.obiect_cod, b.obiect_cod) || cmpText(a.deviz_cod, b.deviz_cod) || cmpText(a.nr, b.nr) || cmpText(a.id, b.id)
