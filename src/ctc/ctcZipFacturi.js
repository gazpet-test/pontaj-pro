// ════════════════════════════════════════════════════════════════
// ctcZipFacturi.js — TKT-2026-0421: „ZIP facturi” pe o lucrare din CTC → Arhivă comenzi.
// Toate facturile proiectului (comenzi_furnizor_documente cu tip = 'factura') într-o singură arhivă,
// ca utilizatorul să le organizeze singur pe diametre / repere pentru cartea tehnică.
// Doar citire: aceleași rânduri și același bucket ('comenzi-furnizor') ca butonul „⬇” existent; nimic scris în BD.
// JSZip se încarcă DINAMIC (CTC.jsx e importat static din App.jsx). Testat în ctcZipFacturi.test.js.
// ════════════════════════════════════════════════════════════════
import { supabase } from '../lib/supabase.js'
import { slugFisier } from './ctcUtil.js'
import { aziBucuresti } from './ctcResponsabiliUtil.js'
import { citesteToate } from '../lib/citireCompleta.js'

export const BUCKET_FACTURI = 'comenzi-furnizor'
export const FISIER_EROARE = '000_EROARE_fisiere_necitite.txt'
export const MAX_NUME_IN_ZIP = 120   // caractere, cu sufixul _N și extensia (căile Windows au plafon de 260 cu tot cu dosar)

// doar facturile, în ordinea primită
export function facturileGrupului(docs) {
  return (Array.isArray(docs) ? docs : []).filter(d => d && d.tip === 'factura')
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
export function facturiPeLucrare(docs) {
  const m = new Map()
  for (const d of facturileGrupului(docs)) {
    const k = typeof d._proiectCheie === 'string' && d._proiectCheie ? d._proiectCheie : null
    if (!k) continue
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(d)
  }
  return m
}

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
export function numeFacturaInZip(doc, folosite) {
  const orig = numeOriginal(doc)
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(orig)
  const ext = m ? '.' + m[1] : ''
  const fara = m ? orig.slice(0, -m[0].length) : orig
  const furnizor = doc?._furnizor && doc._furnizor !== '—' ? doc._furnizor : ''
  const baza = [parte(furnizor, 40, 'Furnizor_necunoscut'), parte(doc?._cmd, 30, 'Comanda'), parte(fara, 80, 'factura')].join('_')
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
  const zi = /^\d{4}-\d{2}-\d{2}$/.test(String(azi)) ? azi : aziBucuresti()
  return `Facturi_${parte(proiect, 60, 'Fara_proiect')}_${zi}.zip`
}

// Descarcă SECVENȚIAL facturile (un fișier în memorie odată, pe lângă ZIP); ce nu se poate citi intră în FISIER_EROARE,
// nu oprește arhiva. `esteActiv()` = garda ecranului (L24): fals → se oprește între fișiere, fără ZIP.
// Rezultat: { blob, nume, total, adaugate, esuate[] } sau { blob: null, eroare } / { blob: null, anulat: true }.
export async function construiesteZipFacturi({ docs, proiect, onProgres, esteActiv = () => true, client = supabase, azi } = {}) {
  const facturi = facturileGrupului(docs)
  const total = facturi.length
  if (!total) return { blob: null, total: 0, adaugate: 0, esuate: [], eroare: 'Lucrarea nu are nicio factură încărcată.' }
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const folosite = new Set([FISIER_EROARE.toLowerCase()])
  const esuate = []
  let adaugate = 0
  for (let i = 0; i < total; i++) {
    if (!esteActiv()) return { blob: null, anulat: true, total, adaugate, esuate }
    const d = facturi[i]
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
      zip.file(numeFacturaInZip(d, folosite), continut)
      adaugate++
    } catch (e) {
      esuate.push(`${eticheta}: ${e?.message || 'eroare de rețea'}`)
    }
  }
  if (!esteActiv()) return { blob: null, anulat: true, total, adaugate, esuate }
  if (!adaugate) return { blob: null, total, adaugate, esuate, eroare: `Nicio factură nu s-a putut descărca (${esuate.length} din ${total}).` }
  if (esuate.length) zip.file(FISIER_EROARE, 'Aceste facturi nu au putut fi descărcate:\r\n' + esuate.join('\r\n') + '\r\n')
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' })   // PDF-urile / pozele sunt deja comprimate
  return { blob, nume: numeArhiva(proiect, azi), total, adaugate, esuate }
}
