// Scanerul citirilor nepaginate pe tabelele mari (audit de noapte 26.12.2026, lecția L23). Folosit de src/citiriFaraPaginare.test.js
// și, direct, pentru inventar: `node scripts/citiriNepaginate.mjs` listează toate citirile găsite, cu clasificarea lor.
// Fără shebang (CRLF pe Windows îl strică în vitest).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src')

// Tabele / vederi cu ≥ 1000 de rânduri în producție la 26.12.2026 (inventarul auditului, tabele.tsv) + vederile peste ele folosite în ecrane.
// Se completează când un tabel trece pragul (nu se scot nume: un tabel care a fost mare rămâne candidat).
export const TABELE_MARI = [
  'ai_documente_inbox', 'ai_feedback', 'ai_usage_log', 'claude_bot_sugestii', 'claude_context', 'contab_expert_linii',
  'diurna_payment_details', 'documente_proiect', 'executie_tevi', 'hr_cereri_concediu', 'hr_documente_personale', 'iot_citiri',
  'izo_dosar_istoric', 'izo_dosar_suduri', 'izo_suduri', 'logistica_alimentari', 'logistica_piese_istoric', 'logistica_qr_submit_log',
  'logistica_service_intrari', 'logistica_telemetrie_zilnica', 'magazie_bucati', 'magazie_bucati_miscari', 'nas_documente',
  'necesar_notif_log', 'notifications', 'ofertare_acoperire', 'ofertare_acoperire_istoric', 'ofertare_cant_obs', 'ofertare_cantitati',
  'ofertare_cerinte', 'ofertare_documente_atribuire', 'ofertare_nas_inventar', 'ofertare_ocr_dezacorduri', 'ofertare_ocr_pagini',
  'ofertare_oferte_furnizori', 'ofertare_preturi_materiale', 'ofertare_radar', 'ofertare_raport_zilnic', 'ofertare_seap_manifest',
  'olx_orase', 'pontaj_records', 'proiect_articole', 'rag_utilaje', 'red_detinatori', 'red_detinatori_contact', 'red_detinatori_token',
  'red_jurnal', 'red_parcele', 'sud_buletin_randuri', 'supabase_usage_oficial', 'tichete_istoric', 'wa_mesaje',
  // vederi peste tabele mari, citite din ecrane (v_audit_split_detail = logistica_alimentari + cesiuni, fără coloană id)
  'v_audit_split_detail',
]

// Ajutoare de paginare din repo: un lanț construit în interiorul unui apel la ele e considerat paginat (ajutorul pune order / range / gt).
export const AJUTOARE = [
  'citesteToate', 'citesteToateCheie', 'citesteToateStabil', 'paginareKeyset', 'citestePaginat', 'citesteTot', 'toatePaginile', 'citesteToateKeyset', 'citestePagini',
  'pagini', 'citesteSoldPaginat', 'citesteOTrecere', 'citesteArhivaCompleta', 'citesteCompletDupaId', 'citesteOTrecereDupaId', 'incarcaTransporturi',
  'incarcaFiseService', 'incarcaDateService', 'citesteRezervoare', 'citesteQrRezervor', 'incarcaPinuri', 'inBucati',
]
const RE_AJUTOR = new RegExp(`\\b(${AJUTOARE.join('|')})\\s*\\(`, 'g')
/**
 * Adevărat dacă `.from` stă ÎN INTERIORUL unui apel la un ajutor de paginare: ultimul apel de ajutor din `inainte` are paranteza încă
 * deschisă la capătul textului. Un ajutor chemat și închis mai devreme în același enunț nu contează (review #1530 r1 P2).
 */
export function inAjutor(inainte) {
  let ultim = -1
  for (const m of inainte.matchAll(RE_AJUTOR)) ultim = m.index + m[0].length - 1   // poziția lui `(`
  if (ultim < 0) return false
  let adanc = 0
  for (let i = ultim; i < inainte.length; i++) { if (inainte[i] === '(') adanc++; else if (inainte[i] === ')') adanc-- }
  return adanc > 0
}

export const PLAFON = 1000   // max-rows al serverului PostgREST
export const LUNGIME_SEMN = 200
export const normalizeaza = s => s.replace(/\s+/g, ' ').trim()
export const semnatura = lant => normalizeaza(lant).slice(0, LUNGIME_SEMN)

export function fisiereSursa(dir, out = []) {
  for (const nume of readdirSync(dir)) {
    const cale = join(dir, nume)
    if (statSync(cale).isDirectory()) { if (nume !== 'node_modules') fisiereSursa(cale, out); continue }
    // fără teste și fără lista albă (semnăturile din ea conțin `.from('…')`, dar nu sunt citiri)
    if (/\.(js|jsx|mjs)$/.test(nume) && !/\.test\.(js|jsx|mjs)$/.test(nume) && nume !== 'citiriFaraPaginareListaAlba.js') out.push(cale)
  }
  return out
}

// sare peste spații și comentarii; întoarce indexul primului caracter util
function sariSpatii(s, i) {
  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++
    if (s.startsWith('//', i)) { const n = s.indexOf('\n', i); i = n < 0 ? s.length : n; continue }
    if (s.startsWith('/*', i)) { const n = s.indexOf('*/', i); i = n < 0 ? s.length : n + 2; continue }
    return i
  }
}
// de la `(` (inclusiv) la `)` pereche, cu șiruri / template-uri respectate; întoarce indexul de după `)`
function sfarsitParanteza(s, i) {
  let adanc = 0, ghilimea = null
  for (; i < s.length; i++) {
    const c = s[i]
    if (ghilimea) { if (c === '\\') { i++; continue } if (c === ghilimea) ghilimea = null; continue }
    if (c === '\'' || c === '"' || c === '`') { ghilimea = c; continue }
    if (c === '(') adanc++
    else if (c === ')') { adanc--; if (adanc === 0) return i + 1 }
  }
  return s.length
}
/** Lanțul `.from('T')(.metoda(...))*` începând la `start` (= poziția lui `.from`), fără comentariile dintre metode. */
export function lantDeLa(s, start) {
  let i = sfarsitParanteza(s, s.indexOf('(', start))
  let out = s.slice(start, i)
  for (;;) {
    const j = sariSpatii(s, i)
    const m = /^\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(s.slice(j, j + 80))
    if (!m) break
    i = sfarsitParanteza(s, j + m[0].length - 1)
    out += ' ' + s.slice(j, i)
  }
  return out
}

export const RE_FROM = /\.from\(\s*['"]([A-Za-z_][\w]*)['"]\s*\)/g

/** Clasifică un lanț: 'scriere' | 'delimitat' | 'paginat' | 'nepaginat'. `inainte` = textul dinaintea lui .from (același enunț). */
export function clasifica(lant, inainte) {
  const metode = [...lant.matchAll(/\.\s*([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]).slice(1)   // fără `from`
  if (['insert', 'update', 'delete', 'upsert'].includes(metode[0])) return 'scriere'
  if (/\bhead\s*:\s*true\b/.test(lant)) return 'delimitat'
  if (metode.includes('single') || metode.includes('maybeSingle')) return 'delimitat'
  if (/\.(eq|in)\(\s*['"]id['"]/.test(lant)) return 'delimitat'
  // o limită SUB plafon = „vreau primele N” (delimitat); exact plafonul (1000) sau peste = „vreau tot” tăiat de server (nepaginat)
  const limita = /\.limit\(\s*(\d+)\s*\)/.exec(lant)
  if (limita) return Number(limita[1]) < PLAFON ? 'delimitat' : 'nepaginat'
  // .range(a, b) cu numere FIXE = o singură cerere pe poziții, nu o buclă de paginare (review Astra 6.3 P2: .range(0, 999) trecea drept paginat
  // deși e exact trunchierea urmărită) → se judecă precum .limit(b - a + 1); .range(variabile) = pagină dintr-o buclă
  const rangeFix = /\.range\(\s*(\d+)\s*,\s*(\d+)\s*\)/.exec(lant)
  if (rangeFix) return Number(rangeFix[2]) - Number(rangeFix[1]) + 1 < PLAFON ? 'delimitat' : 'nepaginat'
  if (metode.includes('range')) return 'paginat'
  if (/\.(gt|lt)\(\s*['"]id['"]/.test(lant)) return 'paginat'
  if (inAjutor(inainte)) return 'paginat'
  return 'nepaginat'
}
// LIMITE (documentate, verificate de teste negative în src/citiriFaraPaginare.test.js): scanerul vede doar `.from('literal')` — tabelul
// dintr-o variabilă, `.rpc(...)` și lanțurile rupte în mai multe enunțuri nu sunt clasificate; `.eq/.in('id', …)` e „delimitat” indiferent de
// mărimea listei (o listă de peste 1000 de id-uri ar fi și ea plafonată — se trimite pe bucăți). Garda e o plasă, nu o dovadă.

/** Toate citirile pe tabele mari din `radacina`, cu clasificarea; `doarNepaginate` = doar cele problematice. */
export function citiriTabeleMari(radacina = SRC, tabele = new Set(TABELE_MARI), doarNepaginate = true) {
  const out = []
  for (const cale of fisiereSursa(radacina)) {
    const text = readFileSync(cale, 'utf8').replace(/\r\n?/g, '\n')
    const fisier = relative(radacina, cale).replace(/\\/g, '/')
    for (const m of text.matchAll(RE_FROM)) {
      if (!tabele.has(m[1])) continue
      const lant = lantDeLa(text, m.index)
      // contextul dinainte: de la ultimul `;` / linie goală (cel mult 300 de caractere)
      const inainte = text.slice(Math.max(0, m.index - 300), m.index).split(/;|\n\s*\n/).pop()
      const clasa = clasifica(lant, inainte)
      if (doarNepaginate && clasa !== 'nepaginat') continue
      const linie = text.slice(0, m.index).split('\n').length
      out.push({ fisier, tabel: m[1], linie, clasa, semn: semnatura(lant), lant: normalizeaza(lant) })
    }
  }
  return out
}
export const citiriNepaginate = (radacina, tabele) => citiriTabeleMari(radacina, tabele, true)

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const toate = citiriTabeleMari(SRC, new Set(TABELE_MARI), false)
  for (const c of toate) console.log(`${c.clasa}\t${c.fisier}:${c.linie}\t${c.tabel}\t${c.semn}`)
  console.log(`# ${toate.length} citiri pe tabele mari, ${toate.filter(c => c.clasa === 'nepaginat').length} nepaginate`)
}
