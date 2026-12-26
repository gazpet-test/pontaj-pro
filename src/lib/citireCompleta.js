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
 * Toate rândurile unei surse FĂRĂ coloană `id` (vederi agregate, ex. v_audit_split_detail): paginare pe poziție (.range), cu ordinea TOTALĂ
 * dată de apelant în fabrica() (altfel paginile se pot suprapune). Se continuă până la pagina goală (un plafon mai mic decât `pas` nu sare
 * rânduri: se avansează cu câte au venit); eroarea se aruncă; peste `max` rânduri se aruncă „trunchiat” — niciodată o listă parțială tăcută.
 * Preferă citesteToate (keyset) oriunde există `id`.
 */
export async function citesteToateRange(fabrica, pas = 1000, max = 200000) {
  const tot = []
  for (;;) {
    const { data, error } = await fabrica().range(tot.length, tot.length + pas - 1)
    if (error) throw error
    if (!data || !data.length) return tot
    tot.push(...data)
    if (tot.length > max) throw new Error(`citire trunchiată: peste ${max} rânduri`)
  }
}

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

export const mesajCitireIncompleta =(ce, e) => `${ce} nu s-a putut citi complet (${e?.message || String(e)}). Nimic nu a fost calculat sau salvat — reîncearcă.`

// ordinea de afișare a catalogului (CatalogDevizPanel), în client, ca .order('obiect_cod').order('deviz_cod').order('nr') de dinainte: text crescător
// pe coduri (comparare pe caractere), NULL la sfârșit (ca în PostgreSQL), la egalitate id crescător (ordine stabilă)
const cmpText = (a, b) => a == null ? (b == null ? 0 : 1) : b == null ? -1 : (a < b ? -1 : a > b ? 1 : 0)
export const ordineCatalog = (a, b) => cmpText(a.obiect_cod, b.obiect_cod) || cmpText(a.deviz_cod, b.deviz_cod) || cmpText(a.nr, b.nr) || cmpText(a.id, b.id)
