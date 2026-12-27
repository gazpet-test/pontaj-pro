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
 * Toate rândurile unei surse FĂRĂ coloană `id` (vederi, ex. v_audit_split_detail), pe o CHEIE compusă unică (`chei` = coloanele, în ordinea
 * cheii): keyset — după fiecare pagină se cer doar rândurile cu cheia STRICT mai mare decât ultima primită (.or pe tuplă, filtruDupaCheie),
 * ordonate pe chei, până la pagina goală. Paginarea pe POZIȚIE (.range) deplasa rândurile când cineva insera / ștergea între două cereri
 * (export ANAF cu 1.201 rânduri din 1.200 distincte — review #1530 Astra 6.3 P1); cheia unui rând nu se mișcă. Unicitatea se VERIFICĂ: o cheie
 * văzută de două ori sau o cheie cu NULL = eroare (sursa nu e ce credeam), niciodată listă cu dubluri sau cu rânduri sărite tăcut.
 * fabrica() = select + filtre, FĂRĂ order / limit / or pe chei. Ordinea dorită în ecran se dă în client. Preferă citesteToate oriunde există `id`.
 */
export async function citesteToateCheie(fabrica, chei, pas = 1000, max = 200000) {
  if (!Array.isArray(chei) || !chei.length) throw new Error('citesteToateCheie: fără chei')
  const tot = [], vazute = new Set()
  for (let ultim = null; ;) {
    let q = fabrica()
    if (ultim) q = q.or(filtruDupaCheie(chei, ultim))
    for (const c of chei) q = q.order(c, { ascending: true })
    const { data, error } = await q.limit(pas)
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('citire: răspuns neașteptat')
    if (!data.length) return tot
    for (const r of data) {
      const k = chei.map(c => r[c])
      if (k.some(v => v == null)) throw new Error(`citire: cheie lipsă (${chei.join(', ')})`)
      const s = JSON.stringify(k)
      if (vazute.has(s)) throw new Error(`citire: rând dublu pe cheia (${k.join(', ')})`)
      vazute.add(s); tot.push(r)
    }
    if (tot.length > max) throw new Error(`citire trunchiată: peste ${max} rânduri`)
    ultim = chei.map(c => data[data.length - 1][c])
  }
}
/** Filtrul PostgREST „tupla > ultim”: k1 > a, sau (k1 = a și k2 > b), sau (k1 = a și k2 = b și k3 > c) …; textele între ghilimele duble (escapate). */
export function filtruDupaCheie(chei, ultim) {
  const v = x => typeof x === 'number' ? String(x) : `"${String(x).replace(/["\\]/g, '\\$&')}"`
  return chei.map((c, i) => {
    const parti = [...chei.slice(0, i).map((e, j) => `${e}.eq.${v(ultim[j])}`), `${c}.gt.${v(ultim[i])}`]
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
