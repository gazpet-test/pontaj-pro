// „🤖 Citește toate răspunsurile autorității (N)” (Răzvan 21.12.2026, Drobeta lic. 121: 6 răspunsuri = 6 click-uri).
// Logica pură: ce documente intră, în ce ordine, cât costă estimat și rularea SECVENȚIALĂ. Citirea unui document NU se
// rescrie aici: rularea primește funcția butonului per document (citesteCuAi din ofertareCitireDoc.js — pe felii, apoi
// rezumatul din text; poarta pe cheltuială rămâne pe server). Fără migrare, fără edge nou.
import { rcNecitite } from './ofertareRcNecitit.js'
import { STARI_CITITE, trebuieCititPeFelii } from './ofertareCitireDoc.js'

// ── Ce intră: exact documentele din banda roșie / portocalie (aceeași regulă, rcNecitite peste RPC-ul ofertare_rc_stari) ──
export const candidatiRc = (stari) => { const r = rcNecitite(stari || [], null); return r ? [...r.necitite, ...r.partiale] : [] }
export const numarRc = (stari) => candidatiRc(stari).length

// „Nimic de citit” = un apel plătit nu mai aduce nimic: ignorat de om, sau text extras (procesat / parțial) ȘI rezumatul AI există
// (citit_la = analiza.citire_noi.citit_la, scris de ofertare-document-nou-citeste). Un „partial” CU rezumat nu e citit complet
// (paginile lipsă rămân), dar recitirea lui aici ar da același rezumat → sărit cu motivul lui. Un „partial” fără rezumat se citește
// (doar rezumatul, ca la butonul per document: citesteCuAi nu mai trece pe felii un document parțial).
export const nimicDeCitit = (d) => !!d && (d.status_procesare === 'ignorat' || (STARI_CITITE.includes(d.status_procesare) && !!d.citit_la))

export const MOTIV = {
  lipsa: 'nu găsesc documentul în Documentație',
  neverificat: 'textul vine din citirea locală (OCR) și nu e confirmat de om — confirmă-l întâi în Documentație; un rezumat AI pe textul neconfirmat nu închide alerta',
  ignorat: 'marcat „ignorat” în Documentație',
  citit: 'deja citit',
  partialCitit: 'citit parțial, are deja rezumat — paginile necitite se văd în Documentație',
  placeholder: 'fișierul nu e în platformă — urcă-l întâi din Documente',
  arhiva: 'e o arhivă — se citesc fișierele scoase din ea',
  intreTimp: 'citit între timp',
  stareNecitita: 'nu pot reciti starea documentului',
  disparut: 'documentul nu mai există',
}
const motivCitit = (d) => d.status_procesare === 'ignorat' ? MOTIV.ignorat : d.status_procesare === 'partial' ? MOTIV.partialCitit : MOTIV.citit

// Ordinea: data documentului (created_at = apariția în platformă; tabelul nu are altă dată), de la cel mai vechi; egal → id.
const ts = (x) => { const t = Date.parse(x || ''); return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER }
export const ordineDocument = (a, b) => (ts(a.created_at) - ts(b.created_at)) || (Number(a.id) - Number(b.id))

// stari = rândurile RPC-ului ofertare_rc_stari; detalii = rândurile din ofertare_documente_atribuire pentru aceleași id-uri
// (id, nume_original, fisier_path, size_bytes, status_procesare, pagini, pagini_procesate, created_at, citit_la).
// opt: blocat(id) → mesaj (poarta pe loturi) sau null; estePlaceholder(d), esteArhiva(d) — aceleași reguli ca butonul per document.
export function planCitire(stari, detalii, { blocat = () => null, estePlaceholder = () => false, esteArhiva = () => false } = {}) {
  const peId = new Map((detalii || []).map(d => [Number(d.id), d]))
  const deCitit = [], sarite = []
  for (const s of candidatiRc(stari)) {
    const d = peId.get(Number(s.id))
    const doc = { ...s, ...(d || {}), stare: s.stare }
    let motiv = null
    if (!d) motiv = MOTIV.lipsa
    else if (s.stare === 'text_neverificat') motiv = MOTIV.neverificat
    else if (nimicDeCitit(d)) motiv = motivCitit(d)
    else if (estePlaceholder(d)) motiv = MOTIV.placeholder
    else if (esteArhiva(d)) motiv = MOTIV.arhiva
    else motiv = blocat(d.id) || null
    if (motiv) sarite.push({ doc, motiv }); else deCitit.push(doc)
  }
  deCitit.sort(ordineDocument)
  sarite.sort((a, b) => ordineDocument(a.doc, b.doc))
  return { deCitit, sarite }
}

// ── Costul estimat (Sonnet 5.5: răspunsurile autorității sunt tip critic → Sonnet și la felii, și la rezumat) ──
// Prețul e cel din edge-uri (ofertare-ingest-doc MODELE.sonnet, ofertare-document-nou-citeste PRICE_IN/OUT): 2 / 10 $ pe 1M tokeni.
// Tokenii pe pagină sunt o estimare acoperitoare (pagină PDF ≈ 1,5–3k tokeni la intrare; transcrierea ≈ 1k la ieșire; rezumatul pe
// felii de 15.000 de caractere ≈ 3–4k tokeni la ieșire pe felie). Costul real se vede după rulare în „Cost AI”.
export const PRET_SONNET_55 = { in: 2 / 1e6, out: 10 / 1e6 }
export const TOKENI = {
  feliiPePagina: { in: 2500, out: 1200 },     // citirea pe felii (ofertare-ingest-doc, câte 2 pagini pe felie)
  rezumatPePagina: { in: 1500, out: 800 },    // rezumatul din text (ofertare-document-nou-citeste, pe felii)
  sinteza: { in: 4000, out: 3000 },           // sinteza finală a rezumatului, o dată pe document
}
export const OCTETI_PE_PAGINA = 150_000       // pagini necunoscute (document necitit încă): estimate din mărimea fișierului
export const PAGINI_NECUNOSCUTE = 10          // fără pagini și fără mărime
const usd = (t) => t.in * PRET_SONNET_55.in + t.out * PRET_SONNET_55.out

export function paginiDoc(d) {
  const p = Number(d?.pagini)
  if (Number.isInteger(p) && p > 0) return { pagini: p, estimat: false }
  const o = Number(d?.size_bytes)
  if (Number.isFinite(o) && o > 0) return { pagini: Math.max(1, Math.ceil(o / OCTETI_PE_PAGINA)), estimat: true }
  return { pagini: PAGINI_NECUNOSCUTE, estimat: true }
}

export function costEstimatDoc(d) {
  const { pagini, estimat } = paginiDoc(d)
  const peFelii = trebuieCititPeFelii(d?.status_procesare)
  // citirea pe felii continuă de la pagini_procesate (edge-ul reia de unde a rămas); cu pagini estimate nu scădem nimic
  const facute = !estimat ? Math.min(Math.max(Number(d?.pagini_procesate) || 0, 0), pagini) : 0
  const v = (peFelii ? (pagini - facute) * usd(TOKENI.feliiPePagina) : 0) + pagini * usd(TOKENI.rezumatPePagina) + usd(TOKENI.sinteza)
  return { usd: v, pagini, estimat, peFelii }
}

// total rotunjit în SUS la 5 cenți (estimarea nu trebuie să pară mai mică decât e)
export function costEstimat(docs) {
  const parti = (docs || []).map(costEstimatDoc)
  const brut = parti.reduce((s, x) => s + x.usd, 0)
  return {
    usd: brut > 0 ? Math.ceil(brut * 20 - 1e-9) / 20 : 0,
    pagini: parti.reduce((s, x) => s + x.pagini, 0),
    cuPaginiEstimate: parti.filter(x => x.estimat).length,
  }
}
export const fmtUsd = (v) => `${Number(v || 0).toLocaleString('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`

// ── Rularea: un document după altul, în ordinea planului ──
// citesteUnul(doc, status, onProgres) → {ok} | {ok:false, eroare, poarta?}  (= citesteCuAi, ca butonul per document)
// stareProaspata(doc) → {stare, status_procesare, citit_la} | null (dispărut) | {eroare}  — starea se recitește ÎNAINTEA fiecărui
//   document: `stare` = starea canonică a benzii (ofertare_rc_stari: citit / text_neverificat / …), plus rândul documentului
// oprit() → true = omul a apăsat „Oprește” / fișa s-a închis / altă licitație: nu se mai începe niciun apel plătit (cel în curs se
//   termină). Se verifică ÎNAINTEA recitirii stării și din nou DUPĂ ea, imediat înaintea apelului plătit (review jak r1 P1).
// La eroare pe un document se trece la următorul. Refuzul porții pe cheltuială e TERMINAL (aceeași persoană, aceeași licitație:
// următoarele ar fi refuzate la fel) — restul rămân „neîncepute”.
export async function citesteToate(lista, { citesteUnul, stareProaspata, oprit = () => false, onProgres } = {}) {
  const rez = { citite: [], sarite: [], erori: [], neincepute: [], oprit: false, poarta: false }
  const n = lista.length
  for (let i = 0; i < n; i++) {
    const doc = lista[i]
    if (oprit()) { rez.oprit = true; rez.neincepute = lista.slice(i); break }
    const anunta = (text) => onProgres?.({ i: i + 1, n, doc, text })
    anunta('⏳ verific starea…')
    let st
    try { st = await stareProaspata(doc) } catch (e) { st = { eroare: e?.message || String(e) } }
    // eroare la citirea stării ≠ „necitit” (L18): fără apel plătit pe o stare necunoscută
    if (st?.eroare) { rez.erori.push({ doc, motiv: `${MOTIV.stareNecitita}: ${st.eroare}` }); continue }
    if (!st) { rez.erori.push({ doc, motiv: MOTIV.disparut }); continue }
    // starea canonică a benzii, recitită acum: textul poate fi devenit OCR local neverificat după confirmare (review jak r1 P2)
    if (st.stare === 'text_neverificat') { rez.sarite.push({ doc, motiv: MOTIV.neverificat }); continue }
    if (st.stare === 'citit' || nimicDeCitit(st)) { rez.sarite.push({ doc, motiv: MOTIV.intreTimp }); continue }
    // oprirea / închiderea fișei în timpul recitirii stării: documentul NU se mai începe
    if (oprit()) { rez.oprit = true; rez.neincepute = lista.slice(i); break }
    let r
    try { r = await citesteUnul(doc, st.status_procesare, anunta) } catch (e) { r = { ok: false, eroare: e?.message || String(e) } }
    if (r?.ok) { rez.citite.push({ doc }); continue }
    rez.erori.push({ doc, motiv: r?.eroare || 'eroare necunoscută' })
    if (r?.poarta) { rez.poarta = true; rez.neincepute = lista.slice(i + 1); break }
  }
  return rez
}
