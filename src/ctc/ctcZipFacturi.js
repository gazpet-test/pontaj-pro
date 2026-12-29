// ════════════════════════════════════════════════════════════════
// ctcZipFacturi.js — TKT-2026-0421: „ZIP facturi” pe o lucrare din CTC → Arhivă comenzi.
// Toate facturile proiectului (comenzi_furnizor_documente cu tip = 'factura') într-o singură arhivă,
// ca utilizatorul să le organizeze singur pe diametre / repere pentru cartea tehnică.
// Doar citire: aceleași rânduri și același bucket ('comenzi-furnizor') ca butonul „⬇” existent; nimic scris în BD.
// JSZip se încarcă DINAMIC (CTC.jsx e importat static din App.jsx). Testat în ctcZipFacturi.test.js.
// TKT-2026-0424: același mecanism pentru „ZIP calitate” (certificate, declarații, avize, pe dosare după tip) — construiesteZipCalitate.
// ════════════════════════════════════════════════════════════════
import { supabase } from '../lib/supabase.js'
import { slugFisier } from './ctcUtil.js'
import { aziBucuresti } from './ctcResponsabiliUtil.js'
import { citesteToate } from '../lib/citireCompleta.js'

export const BUCKET_FACTURI = 'comenzi-furnizor'
export const FISIER_EROARE = '000_EROARE_fisiere_necitite.txt'
export const MAX_NUME_IN_ZIP = 120   // caractere, cu sufixul _N și extensia (căile Windows au plafon de 260 cu tot cu dosar)

// TKT-2026-0424: „ZIP calitate” = certificatele de calitate, declarațiile și avizele lucrării (NU facturile, NU „altele”),
// în arhivă pe dosare după tip. Aceleași reguli de nume și aceeași descărcare ca la facturi.
export const TIPURI_CALITATE = ['calitate', 'declaratie', 'aviz']
export const DOSARE_CALITATE = { calitate: 'Calitate', declaratie: 'Declaratii', aviz: 'Avize' }

// documentele cu tipul în `tipuri`, în ordinea primită
export function documenteleGrupului(docs, tipuri) {
  const t = Array.isArray(tipuri) ? tipuri : []
  return (Array.isArray(docs) ? docs : []).filter(d => d && t.includes(d.tip))
}

// doar facturile, în ordinea primită
export function facturileGrupului(docs) {
  return documenteleGrupului(docs, ['factura'])
}

// ordinea listei din Arhivă (înainte: .order('uploadat_la', desc) pe server; acum citirea e pe chei, deci sortăm în client):
// încărcate cel mai recent primele, fără dată întâi (ca DESC în PostgreSQL, NULLS FIRST), la egalitate id descrescător (ordine stabilă)
export function ordineArhiva(a, b) {
  const t = d => { const x = Date.parse(d?.uploadat_la ?? ''); return Number.isFinite(x) ? x : null }
  const ta = t(a), tb = t(b)
  if (ta !== tb) {
    if (ta == null) return -1
    if (tb == null) return 1
    return tb - ta
  }
  return (Number(b?.id) || 0) - (Number(a?.id) || 0)
}

// Încărcarea tab-ului „Arhivă comenzi”: documentele + comenzile + furnizorii + proiectele, query-uri separate + merge manual (fără FK joins).
// Jak r2: TOATE rândurile, pe chei (citesteToate, L23 — PostgREST dă cel mult 1000 pe cerere), iar orice eroare se ARUNCĂ (L18):
// o listă trunchiată sau necitită nu ajunge în ecran și nici în ZIP. `_proiectCheie` = identitatea proiectului găsit (Jak r1), null = „Fără proiect”.
export async function incarcaArhivaComenzi({ client = supabase, pas = 1000 } = {}) {
  const [docs, cmds, fzs, pjs] = await Promise.all([
    citesteToate(() => client.from('comenzi_furnizor_documente').select('*'), pas),
    citesteToate(() => client.from('comenzi_furnizor').select('id, numar_comanda, furnizor_id, proiect_id, status'), pas),
    citesteToate(() => client.from('logistica_furnizori').select('id, nume'), pas),
    citesteToate(() => client.from('executie_proiecte').select('id, nume, cod_intern, activ'), pas),
  ])
  const cmdMap = new Map(cmds.map(c => [c.id, c]))
  const fzMap = new Map(fzs.map(f => [f.id, f.nume]))
  const pjMap = new Map(pjs.map(p => [p.id, p]))
  return [...docs].sort(ordineArhiva).map(d => {
    const cmd = cmdMap.get(d.comanda_id)
    const pj = cmd?.proiect_id != null ? pjMap.get(cmd.proiect_id) : null
    return {
      ...d,
      _cmd: cmd?.numar_comanda || `#${d.comanda_id}`,
      _comandaId: d.comanda_id,
      _furnizor: (cmd?.furnizor_id != null && fzMap.get(cmd.furnizor_id)) || '—',
      _proiectId: cmd?.proiect_id || null,
      _proiectCheie: pj ? `p${pj.id}` : null,
      _proiect: pj ? (pj.cod_intern || pj.nume) : 'Fără proiect',
    }
  })
}

// facturile pe lucrare, după IDENTITATEA proiectului (`_proiectCheie`, ex. 'p47'), nu după etichetă: două lucrări cu același
// cod / nume rămân separate. Documentele fără proiect găsit (cheie lipsă) nu intră: „Fără proiect” nu e o lucrare.
export function documentePeLucrare(docs, tipuri) {
  const m = new Map()
  for (const d of documenteleGrupului(docs, tipuri)) {
    const k = typeof d._proiectCheie === 'string' && d._proiectCheie ? d._proiectCheie : null
    if (!k) continue
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(d)
  }
  return m
}
export function facturiPeLucrare(docs) { return documentePeLucrare(docs, ['factura']) }
export function calitatePeLucrare(docs) { return documentePeLucrare(docs, TIPURI_CALITATE) }

// bucată sigură de nume: fără diacritice, doar [A-Za-z0-9._-], fără punct / _ / - la capete (Windows nu acceptă punct final)
const CAPETE = /^[._-]+|[._-]+$/g
function parte(text, max, implicit) {
  const s = slugFisier(text, 400).replace(CAPETE, '')
  // slugFisier întoarce „fisier” pentru text gol; vrem implicitul nostru dacă nu există nicio literă / cifră reală
  if (!/[A-Za-z0-9]/.test(String(text ?? '').normalize('NFD'))) return implicit
  return s.slice(0, max).replace(CAPETE, '') || implicit
}

// numele original: fisier_nume, altfel ultimul segment din fisier_path
function numeOriginal(doc) {
  const n = typeof doc?.fisier_nume === 'string' ? doc.fisier_nume.trim() : ''
  if (n) return n
  return String(doc?.fisier_path ?? '').split('/').filter(Boolean).pop() || ''
}

// Windows refuză numele de dispozitiv (CON, PRN, AUX, NUL, COM0–9, LPT0–9) ca nume de fișier, și cu orice extensie după ele:
// „CON.SRL_C-1_F.pdf” e tot „CON” (contează partea dinaintea primului punct). Le facem neutre inserând „_” imediat după partea
// rezervată („CON_.SRL_C-1_F.pdf”, „CON_.pdf”): extensia rămâne, numele crește cu 1 caracter.
const REZERVAT_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i
export function faraNumeRezervat(nume) {
  const s = String(nume ?? '')
  const p = s.indexOf('.')
  const stem = p < 0 ? s : s.slice(0, p)
  if (!REZERVAT_WINDOWS.test(stem.replace(/ +$/, ''))) return s
  return p < 0 ? `${s}_` : `${stem}_${s.slice(p)}`
}

// '<furnizor>_<nr comanda>_<nume fișier>.<ext>', sigur pe Windows și UNIC în arhivă (comparat fără majuscule, ca pe Windows).
// `folosite` = Set cu numele deja puse (lowercase); funcția îl completează. Coliziune → _2, _3 … înaintea extensiei.
export function numeFacturaInZip(doc, folosite) { return numeDocumentInZip(doc, folosite, 'factura') }

// aceeași regulă pentru orice document; `implicit` = numele fișierului când originalul n-are nicio literă / cifră
// (dosarul, la „ZIP calitate”, se pune în fața numelui de apelant; unicitatea e pe dosar, deci `folosite` e al dosarului)
export function numeDocumentInZip(doc, folosite, implicit = 'document') {
  const orig = numeOriginal(doc)
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(orig)
  const ext = m ? '.' + m[1] : ''
  const fara = m ? orig.slice(0, -m[0].length) : orig
  const furnizor = doc?._furnizor && doc._furnizor !== '—' ? doc._furnizor : ''
  const baza = [parte(furnizor, 40, 'Furnizor_necunoscut'), parte(doc?._cmd, 30, 'Comanda'), parte(fara, 80, implicit)].join('_')
  for (let n = 1; ; n++) {
    const sufix = n === 1 ? '' : `_${n}`
    const lim = MAX_NUME_IN_ZIP - sufix.length - ext.length
    const compune = (l) => `${baza.slice(0, l).replace(CAPETE, '')}${sufix}${ext}`
    let nume = compune(lim)
    // nume rezervat Windows (ex. furnizor „CON.SRL”) → „_” după partea rezervată; baza se scurtează cu 1 ca plafonul să rămână 120
    if (faraNumeRezervat(nume) !== nume) nume = faraNumeRezervat(compune(lim - 1))
    const cheie = nume.toLowerCase()
    if (!folosite.has(cheie)) { folosite.add(cheie); return nume }
  }
}

// 'Facturi_<proiect>_<AAAA-LL-ZZ>.zip' — ziua în Europe/Bucharest (L17), din helperul existent
export function numeArhiva(proiect, azi = aziBucuresti()) {
  return numeArhivaCu('Facturi', proiect, azi)
}
// TKT-2026-0424: 'Calitate_<proiect>_<zi>.zip', iar pentru „doar noi” 'Calitate_noi_<proiect>_<zi>.zip'
export function numeArhivaCalitate(proiect, azi = aziBucuresti(), doarNoi = false) {
  return numeArhivaCu(doarNoi ? 'Calitate_noi' : 'Calitate', proiect, azi)
}
function numeArhivaCu(prefix, proiect, azi) {
  const zi = /^\d{4}-\d{2}-\d{2}$/.test(String(azi)) ? azi : aziBucuresti()
  return `${prefix}_${parte(proiect, 60, 'Fara_proiect')}_${zi}.zip`
}

// felurile de arhivă: tipurile incluse, dosarul pe tip (null = rădăcina), numele implicit și textele (facturile = exact ca în TKT-0421)
const FEL_FACTURI = {
  tipuri: ['factura'], dosare: null, implicit: 'factura',
  gol: 'Lucrarea nu are nicio factură încărcată.',
  niciunul: (e, t) => `Nicio factură nu s-a putut descărca (${e} din ${t}).`,
  antetEroare: 'Aceste facturi nu au putut fi descărcate:',
  nume: (proiect, azi) => numeArhiva(proiect, azi),
}
const FEL_CALITATE = {
  tipuri: TIPURI_CALITATE, dosare: DOSARE_CALITATE, implicit: 'document',
  gol: 'Lucrarea nu are niciun document de calitate (certificat, declarație, aviz) încărcat.',
  niciunul: (e, t) => `Niciun document de calitate nu s-a putut descărca (${e} din ${t}).`,
  antetEroare: 'Aceste documente nu au putut fi descărcate:',
  nume: (proiect, azi, doarNoi) => numeArhivaCalitate(proiect, azi, doarNoi),
}

// Descarcă SECVENȚIAL facturile (un fișier în memorie odată, pe lângă ZIP); ce nu se poate citi intră în FISIER_EROARE,
// nu oprește arhiva. `esteActiv()` = garda ecranului (L24): fals → se oprește între fișiere, fără ZIP.
// Rezultat: { blob, nume, total, adaugate, esuate[], ids[] } sau { blob: null, eroare } / { blob: null, anulat: true }.
// `ids` = id-urile documentelor puse EFECTIV în arhivă (cele eșuate nu sunt acolo).
export async function construiesteZipFacturi(opt = {}) {
  return construiesteZip(FEL_FACTURI, opt)
}

// TKT-2026-0424: certificatele, declarațiile și avizele din `docs`, în dosarele Calitate/, Declaratii/, Avize/.
// Apelantul dă în `docs` fie toate documentele lucrării, fie doar cele noi (`doarNoi` schimbă doar numele arhivei).
export async function construiesteZipCalitate(opt = {}) {
  return construiesteZip(FEL_CALITATE, opt)
}

async function construiesteZip(fel, { docs, proiect, onProgres, esteActiv = () => true, client = supabase, azi, doarNoi = false } = {}) {
  const lista = documenteleGrupului(docs, fel.tipuri)
  const total = lista.length
  if (!total) return { blob: null, total: 0, adaugate: 0, esuate: [], ids: [], eroare: fel.gol }
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  // unicitatea numelor e pe dosar (Windows compară fără majuscule); FISIER_EROARE stă în rădăcină
  const folositePeDosar = new Map([['', new Set([FISIER_EROARE.toLowerCase()])]])
  const esuate = []
  const ids = []
  let adaugate = 0
  for (let i = 0; i < total; i++) {
    if (!esteActiv()) return { blob: null, anulat: true, total, adaugate, esuate, ids }
    const d = lista[i]
    const eticheta = `${numeOriginal(d) || '(fără nume)'} — comanda ${d._cmd ?? '?'}, furnizor ${d._furnizor ?? '?'}`
    onProgres?.(i + 1, total)
    try {
      if (typeof d.fisier_path !== 'string' || !d.fisier_path.trim()) { esuate.push(`${eticheta}: fără cale de fișier`); continue }
      const { data, error } = await client.storage.from(BUCKET_FACTURI).download(d.fisier_path)
      if (error) { esuate.push(`${eticheta}: ${error.message || 'eroare la descărcare'}`); continue }   // L18: eroarea înaintea lui „gol”
      if (!data) { esuate.push(`${eticheta}: fără date`); continue }
      const continut = typeof data.arrayBuffer === 'function' ? await data.arrayBuffer() : data
      // un fișier gol (0 octeți, fără eroare) nu e o factură reușită: intră la „eșuate” (L18: gol ≠ reușit)
      const marime = typeof continut?.byteLength === 'number' ? continut.byteLength : typeof continut?.size === 'number' ? continut.size : typeof continut?.length === 'number' ? continut.length : null
      if (!marime) { esuate.push(`${eticheta}: fișier gol (0 octeți)`); continue }
      const dosar = fel.dosare ? fel.dosare[d.tip] : ''
      if (!folositePeDosar.has(dosar)) folositePeDosar.set(dosar, new Set())
      const nume = numeDocumentInZip(d, folositePeDosar.get(dosar), fel.implicit)
      zip.file(dosar ? `${dosar}/${nume}` : nume, continut)
      adaugate++
      if (d.id != null) ids.push(d.id)
    } catch (e) {
      esuate.push(`${eticheta}: ${e?.message || 'eroare de rețea'}`)
    }
  }
  if (!esteActiv()) return { blob: null, anulat: true, total, adaugate, esuate, ids }
  if (!adaugate) return { blob: null, total, adaugate, esuate, ids, eroare: fel.niciunul(esuate.length, total) }
  if (esuate.length) zip.file(FISIER_EROARE, fel.antetEroare + '\r\n' + esuate.join('\r\n') + '\r\n')
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' })   // PDF-urile / pozele sunt deja comprimate
  return { blob, nume: fel.nume(proiect, azi, doarNoi), total, adaugate, esuate, ids }
}
