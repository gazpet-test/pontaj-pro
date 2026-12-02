// ═══════════════════════════════════════════════════════════════════════════
// pvlaIstoric.js — cititorul PV-urilor de lucrări ascunse ISTORICE (CTC S4d; docs/ctc/S4_PVLA.md §2.10, §6.1–6.2)
// Fără React, fără Supabase, fără scrieri, fără AI. Același cod îl folosesc unealta locală
// (scripts/ctc/pvla_import/citeste.mjs) și, la S4d, ecranul „Import PVLA din dosar”.
//
// Reguli (spec §2.10 + regula comună §5):
//  • nimic „probabil”: o valoare intră doar dacă textul o scrie explicit și forma e recunoscută (regex ancorate, L13);
//    altfel câmpul rămâne NULL, iar PV-ul iese „de_verificat” cu motivul (cod + fragment);
//  • nimic nu dispare (L12): fiecare paragraf al unui PV e citit ca rubrică sau marcat „nerecunoscut”; numitorul
//    fișierului (aparițiile titlului „… ce devin ascunse”, numărate separat) se compară cu PV-urile găsite;
//  • conținutul actului se păstrează așa cum e scris (km în afara tronsonului, data inversată, „fără număr”): se marchează,
//    nu se repară;
//  • semnatarii ies DOAR ca roluri (ctc, sef_santier, diriginte, rte, proiectant); numele din subsol nu se citesc;
//  • numerele (L, km) trec prin helperii existenți `parseNumar` / `kmInMm` (L17), fără reparsări proprii.
// ═══════════════════════════════════════════════════════════════════════════

import JSZip from 'jszip'
import { kmInMm } from '../conductaTronsonLogica.js'
import { parseNumar } from '../izoDocumenteLogica.js'

export const VERSIUNE_CITITOR = 'pvla-istoric-v1'
export const STARI_CITIRE = ['sigur', 'de_verificat', 'necitit']
export const ROLURI = ['ctc', 'sef_santier', 'diriginte', 'rte', 'proiectant']

// Catalogul fazelor (docs/ctc/S4_PVLA.md §1.2) — partea de CITIRE: începutul textului „Faza din lucrare supusă verificării”,
// pe text normalizat (majuscule, fără diacritice, liniuțe simple). Expresiile sunt mutual exclusive: un text care se
// potrivește cu zero sau cu mai multe → fază necunoscută / ambiguă (de verificat), niciodată prima potrivire.
// Coduri fără istoric (SUBTR_IZOLARE_TUB, SUBTR_ANOZI, …) nu au formă de citit: un PV care le-ar avea iese „nerecunoscut”.
export const FAZE_CITIRE = [
  ['CULOAR', /^REALIZAREA CULOARULUI\b/],
  ['MONTAJ_FIR', /^MONTARE TEAVA\b.*\bPE CULOAR(?:UL)? DE LUCRU\b/],
  ['SUBTR_MONTAJ', /^MONTARE TEAVA\b(?!.*\bPE CULOAR(?:UL)? DE LUCRU\b)/],
  ['LANSARE', /^LANSARE(?:A)? (?:TEAVA|TEVII|CONDUCTA|CONDUCTEI)\b/],
  ['MONTAJ_CURBA', /^MONTARE(?:A)? CURB(?:A|E|ELOR)\b/],
  ['SUBTR_MONTAJ_TUB', /^MONTARE(?:A)? TUB(?:ULUI|UL)? DE PROTECTIE\b/],
  ['SUBTR_INTRODUCERE', /^INTRODUCERE(?:A)? (?:TEAVA|TEVII|CONDUCTA|CONDUCTEI)\b/],
  ['SUBTR_GROPI_POZITIE', /^EXECUTIE(?:A)? GROPI(?:LOR)? DE POZITIE\b/],
  ['SANT', /^EXECUTIE(?:A)? SANT(?:ULUI)?\b/],
  ['PAT', /^EXECUTIE(?:A)? PAT(?:ULUI)?\b/],
  ['CURATARE_SUDURI', /^CURATARE(?:A)?\b/],
  ['IZOLARE_SUDURI', /^IZOLARE(?:A)?\b/],
  ['ASTUPARE', /^ASTUPA(?:T|RE|REA)\b/],
  ['REDARE_TEREN', /^(?:READUCERE|REDARE)(?:A)? (?:A )?TEREN(?:UL|ULUI)?\b/],
]

// ── text ─────────────────────────────────────────────────────────────────────
// Normalizare care păstrează LUNGIMEA (un caracter → un caracter), ca pozițiile găsite pe textul normalizat să taie
// exact aceeași bucată din textul brut. Majuscule, fără diacritice românești, liniuțe → „-”, spațiu fără rupere → spațiu.
const HARTA = (() => {
  const h = {}
  const per = (din, in_) => { for (const c of din) h[c] = in_ }
  per('ăâáàäÂĂÁÀÄ', 'A'); per('îíÎÍ', 'I'); per('șşŞȘ', 'S'); per('țţȚŢ', 'T'); per('éÉ', 'E'); per('óöÓÖ', 'O'); per('úüÚÜ', 'U')
  per(String.fromCharCode(0x2013, 0x2014, 0x2212, 0x2011, 0x2010), '-')
  per(String.fromCharCode(0x00a0, 0x2007, 0x202f), ' ')
  per(String.fromCharCode(0x2026), '.')
  return h
})()

export function normalizeazaText(s) {
  const t = String(s ?? '')
  let o = ''
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    const m = HARTA[c] ?? c
    const u = m.toUpperCase()
    o += u.length === 1 ? u : m
  }
  return o
}

const spatii = s => String(s ?? '').replace(/\s+/g, ' ').trim()
// Un token (număr de tronson, cod de subtraversare, capăt de interval) se ia doar ÎNTREG: după el nu urmează literă / cifră și nici
// „. , / ÷ -” urmat de cifră („TRONSON 1.2”, „TD5,6”, „S5/1”, „TRONSON 1-2”) — altfel e ilizibil, nu prefixul lui.
const TOKEN_INTREG = String.raw`(?![\d\p{L}]|\s*[.,/÷-]\s*\d)`
// o rubrică are conținut doar dacă are măcar o literă sau o cifră (punctele / liniuțele formularului = necompletat)
const areContinut = s => /[\p{L}\p{N}]/u.test(String(s ?? ''))
const fragment = (s, n = 80) => { const t = spatii(s); return t.length > n ? t.slice(0, n - 1) + '…' : t }

const unescapeXml = s => String(s ?? '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
  .replace(/&amp;/g, '&')

// paragraf „frunză” (fără alt <w:p> înăuntru); textul: <w:t>, <w:tab/> → \t, <w:br/> / <w:cr/> → \n, <w:noBreakHyphen/> → „-”.
// <w:delText> (text șters cu urmărirea modificărilor) și <w:instrText> (coduri de câmp) NU sunt text vizibil.
const RX_PARAGRAF = /<w:p(?:\s[^>]*)?>(?:(?!<w:p[\s>])[\s\S])*?<\/w:p>/g
const RX_TOKEN = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>|<w:tab\/>|<w:br(?:\s[^>]*)?\/>|<w:cr\/>|<w:noBreakHyphen\/>/g

export function textParagrafXml(pXml) {
  let t = ''
  for (const m of pXml.matchAll(RX_TOKEN)) {
    const tag = m[0]
    if (m[1] !== undefined) t += unescapeXml(m[1])
    else if (tag.startsWith('<w:tab')) t += '\t'
    else if (tag.startsWith('<w:br') || tag.startsWith('<w:cr')) t += '\n'
    else if (tag.startsWith('<w:noBreakHyphen')) t += '-'
  }
  return t
}

/** XML-ul unei părți Word → lista textelor de paragraf, în ordinea documentului (inclusiv celulele tabelelor). */
export function paragrafeDinXml(xml) {
  const curat = String(xml ?? '')
    .replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '')   // conținutul alternativ al casetelor ar dubla textul
    .replace(/<w:p(?:\s[^>]*)?\/>/g, '<w:p></w:p>')
  return [...curat.matchAll(RX_PARAGRAF)].map(m => textParagrafXml(m[0]))
}

/** DOCX (octeți) → { paragrafe: [text], subsol: text (antete + subsoluri) }. Aruncă dacă nu e DOCX. */
export async function citesteDocx(octeti) {
  const zip = await JSZip.loadAsync(octeti, { createFolders: false })
  const doc = zip.file('word/document.xml')
  if (!doc) throw new Error('nu e DOCX (lipsește word/document.xml)')
  const paragrafe = paragrafeDinXml(await doc.async('string'))
  const parti = Object.keys(zip.files).filter(p => /^word\/(header|footer)\d*\.xml$/.test(p)).sort()
  let subsol = ''
  for (const p of parti) subsol += paragrafeDinXml(await zip.file(p).async('string')).join('\n') + '\n'
  return { paragrafe, subsol }
}

// ── rubricile formularului ───────────────────────────────────────────────────
const RX_TITLU_PROCES = /^PROCES\s*-?\s*VERBAL\b/
const RX_ASCUNSE = /\bCE\s+DEVIN\s+ASCUNSE\b/
const RX_ASCUNSE_G = /\bCE\s+DEVIN\s+ASCUNSE\b/g
const RUBRICI = [
  ['nr', /^NR\b\.?/],
  ['data', /^DATA\b\s*:?/],
  ['faza', /^FAZA\s+DIN\s+LUCRARE(?:A)?\s+SUPUSA\s+VERIFICARII\b\s*:?/],
  ['identificare', /^ELEMENTE(?:LE)?\s+DE\s+IDENTIFICARE\b[^:]*:?/],
  ['verificari', /^VERIFICARILE\s+S-?AU\s+FACUT\b/],
  ['concluzii', /^CONCLUZI(?:I|E)\b\s*:?/],
  ['se_poate', /^SE\s+POATE\s+TRECE\s+LA\b\s*:?/],
]
// subsolul formularului (tabelul semnatarilor, blocul de remediere) și antetul, când apar în textul paginii (PDF) sau în corp:
// zona lor nu se citește ca rubrică și NU iese în rezultat (conține nume); din ea se iau doar rolurile.
// Un rând e subsol dacă: începe cu eticheta unui rând din tabel (Numele / Prenumele / Semnătura), cu blocul de remediere,
// ori e format DOAR din etichete de rol (în PDF celulele capului de tabel pot ieși pe rânduri separate: „CTC”, „RTE”).
const ETICHETA_ROL = String.raw`(?:C\.?\s?T\.?\s?C\.?|SEF(?:UL)?\s+(?:DE\s+)?SANTIER|DIRIGINTE(?:\s+DE\s+SANTIER)?|R\.?\s?T\.?\s?E\.?|PROIECTANT|CONSTRUCTOR|BENEFICIAR)`
const RX_SUBSOL = new RegExp(String.raw`^(?:NUMELE\b|PRENUMELE\b|SEMNATURA\b|ATESTAM\s+REFACEREA\b|DATA\s*\.{3,}|(?:${ETICHETA_ROL}[\s,;/|-]*)+$)`)
const RX_ANTET = /^(?:COD\s+IL[_ ]?\d|S\.?\s*C\.?\s+\S+.*\bS\.?R\.?L\b|OBIECTIVUL\b)/

/** Rolurile semnatarilor scrise într-un text (subsol / zona de semnături). Niciodată numele. */
export function rolurileDinText(text) {
  const n = normalizeazaText(text)
  const r = []
  if (/\bC\.?\s?T\.?\s?C\b/.test(n)) r.push('ctc')
  if (/\bSEF(?:UL)?\s+(?:DE\s+)?SANTIER\b/.test(n)) r.push('sef_santier')
  if (/\bDIRIGINTE\b/.test(n)) r.push('diriginte')
  if (/\bR\.?\s?T\.?\s?E\b/.test(n)) r.push('rte')
  if (/\bPROIECTANT\b/.test(n)) r.push('proiectant')
  return r
}

/** Numărul PV-ului din textul dintre „Nr.” și „Data”. */
export function citesteNumar(brut) {
  // se scot punctele formularului de la capete; în interior se acceptă doar „cifre” + cel mult un spațiu + o literă de serie
  const r = String(brut ?? '').replace(/^[\s.…_:-]+|[\s.…_:-]+$/g, '')
  if (!r) return { fara_numar: true, brut: spatii(brut) }
  const m = /^(\d{1,4}) ?([A-Za-z]?)$/.exec(r)
  if (!m) return { ilizibil: true, brut: spatii(brut) }
  const serie = m[2].toUpperCase()
  return { canonic: `${Number(m[1])}${serie}`, serie: serie || null, brut: spatii(brut) }
}

const zileInLuna = (a, l) => [31, (a % 4 === 0 && (a % 100 !== 0 || a % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][l - 1]
const iso = (a, l, z) => `${a}-${String(l).padStart(2, '0')}-${String(z).padStart(2, '0')}`
const valida = (a, l, z) => l >= 1 && l <= 12 && z >= 1 && z <= zileInLuna(a, l)

/**
 * Data (sau intervalul de zile) scrisă pe PV → { inceput, sfarsit } ISO, fără obiecte Date (L17).
 * Forme: „zz.ll.aaaa”, „zz.ll.aaaa – zz.ll.aaaa”, „zz.ll – zz.ll.aaaa”, „zz – zz.ll.aaaa”.
 * Rezultat: { inceput, sfarsit, brut } | { lipsa: true } | { ilizibil: true } (+ `motiv` la inversare / an dedus).
 */
export function citesteData(brut) {
  const b = spatii(brut)
  const n = normalizeazaText(b).replace(/[.\s]+$/g, '').replace(/\s*[-÷]\s*/g, '-').replace(/\s+/g, ' ')
  if (!n || /^[.\s-]*$/.test(n)) return { lipsa: true, brut: b }
  let m, a1, l1, z1, a2, l2, z2, anDedus = false
  if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(n))) { z1 = z2 = +m[1]; l1 = l2 = +m[2]; a1 = a2 = +m[3] }
  else if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})-(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(n))) { z1 = +m[1]; l1 = +m[2]; a1 = +m[3]; z2 = +m[4]; l2 = +m[5]; a2 = +m[6] }
  else if ((m = /^(\d{1,2})\.(\d{1,2})\.?-(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(n))) {
    z1 = +m[1]; l1 = +m[2]; z2 = +m[3]; l2 = +m[4]; a2 = +m[5]; a1 = a2
    if (l1 > l2) { a1 = a2 - 1; anDedus = true }   // „29.12 – 03.01.2026”: anul începutului nu e scris
  } else if ((m = /^(\d{1,2})-(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(n))) { z1 = +m[1]; z2 = +m[2]; l1 = l2 = +m[3]; a1 = a2 = +m[4] }
  else return { ilizibil: true, brut: b }
  if (!valida(a1, l1, z1) || !valida(a2, l2, z2)) return { ilizibil: true, brut: b }
  const inceput = iso(a1, l1, z1), sfarsit = iso(a2, l2, z2)
  const r = { inceput, sfarsit, brut: b }
  if (inceput > sfarsit) r.motiv = 'interval_inversat'
  else if (anDedus) r.motiv = 'an_inceput_nescris'
  return r
}

// km în textul „Elemente de identificare”: „km1+584”, „km 0 + 834”, cu zecimale opționale. Forma metrilor (3 cifre) o
// judecă helperul existent `kmInMm`; altceva („km1+50”, „km14+3550”) = ilizibil, nu reparat.
// Tokenul se ia ÎNTREG (toate cifrele, toate zecimalele), ca validarea `kmInMm` să vadă forma scrisă, nu un prefix al ei.
// Grupul 4 = orice coadă numerică lipită după zecimale („km1+000.12.34”): tokenul e atunci ilizibil, nu se taie.
const RX_KM = /\bKM\s*(\d+)\s*\+\s*(\d+)(?:[.,](\d+))?((?:[.,]\d+)+)?/g
const RX_KM_FARA_PREFIX = /\d\s*\+\s*\d/

/**
 * Localizarea scrisă → { tip: 'interval'|'punct'|'ca_in_document', segmente: [{de_la_m, pana_la_m, inversat?}|{km_m}], brut }
 * sau { lipsa } / { ilizibil, motiv }. `limite` = { de_la_m, pana_la_m } ale tronsonului (opțional): capetele exacte →
 * „ca_in_document”; km în afara lor → motiv separat (`in_afara`), segmentele rămân cum sunt scrise.
 */
export function citesteLocalizare(brut, limite = null) {
  const b = spatii(brut)
  const n = normalizeazaText(b)
  if (!n || /^[.\s]*$/.test(n)) return { lipsa: true, brut: b }
  const bucati = n.split(/;|\bSI\b|,(?!\d)/)
  const segmente = []
  const probleme = []
  for (const buc of bucati) {
    const toks = [...buc.matchAll(RX_KM)]
    // ce rămâne după scoaterea km-ilor recunoscuți nu are voie să mai conțină un „a+b” (km fără prefix, ex. „km1+000 - 1+100”)
    if (RX_KM_FARA_PREFIX.test(buc.replace(RX_KM, ' '))) { probleme.push(`km fără prefix „km”: ${fragment(buc, 40)}`); continue }
    // LISTĂ ALBĂ a cuvintelor din jurul km-ilor: înainte doar „între” / „de la” / „la” / „din”; între doi km doar „–”, „÷”,
    // „până la”; altfel („sau”, „ori”, „aprox.”, paranteze, text) segmentul e ilizibil — nu se inventează un interval / punct.
    const rest = buc.replace(RX_KM, ' # ').replace(/\s+/g, ' ').trim().replace(/[.:]+$/, '').trim()
    if (!toks.length) {
      if (rest && !/^[\s.,:;()-]*$/.test(rest)) probleme.push(`text fără km: ${fragment(buc, 40)}`)
      continue
    }
    // „între” / „de la” cer DOUĂ capete în același segment („între km a și km b” se taie la „și” → „între a” singur = ilizibil,
    // nu două puncte); un punct poate avea doar „la” / „din” / „zona”
    const formaPunct = /^(?:(?:LA|DIN|ZONA) )?#$/
    const formaInterval = /^(?:(?:INTRE|DE LA|LA|DIN|ZONA) )?# ?(?:-|÷|PANA LA|LA) ?#$/
    if (!(toks.length === 1 ? formaPunct : formaInterval).test(rest)) { probleme.push(`altă formă decât „între km a – km b”: ${fragment(buc, 50)}`); continue }
    const mm = toks.map(t => (t[4] ? NaN : kmInMm(`${t[1]}+${t[2]}${t[3] ? '.' + t[3] : ''}`)))
    if (mm.some(x => !Number.isFinite(x))) { probleme.push(`km ilizibil: ${fragment(toks.map(t => t[0]).join(' / '), 40)}`); continue }
    const m = mm.map(x => x / 1000)
    if (m.length === 1) segmente.push({ km_m: m[0] })
    else segmente.push(m[0] <= m[1] ? { de_la_m: m[0], pana_la_m: m[1] } : { de_la_m: m[1], pana_la_m: m[0], inversat: true })
  }
  // plasa de siguranță: fiecare „KM” și fiecare „+” din text trebuie să aparțină unui km citit (ex. „km?+100” nu dispare tacit)
  const toti = [...n.matchAll(RX_KM)].length
  if ((n.match(/\bKM/g) || []).length !== toti || (n.match(/\+/g) || []).length !== toti) probleme.push('„km” / „+” fără valoare citibilă')
  if (probleme.length) return { ilizibil: true, motiv: probleme.join('; '), brut: b }
  if (!segmente.length) return { ilizibil: true, motiv: 'fără km', brut: b }
  const intervale = segmente.filter(s => s.km_m === undefined)
  const puncte = segmente.filter(s => s.km_m !== undefined)
  if (intervale.length && puncte.length) return { ilizibil: true, motiv: 'intervale și puncte amestecate', brut: b }
  const r = { tip: intervale.length ? 'interval' : 'punct', segmente, brut: b }
  if (limite && Number.isFinite(limite.de_la_m) && Number.isFinite(limite.pana_la_m)) {
    const vals = segmente.flatMap(s => (s.km_m !== undefined ? [s.km_m] : [s.de_la_m, s.pana_la_m]))
    const afara = vals.filter(v => v < limite.de_la_m || v > limite.pana_la_m)
    if (afara.length) r.in_afara = afara
    else if (intervale.length === 1 && intervale[0].de_la_m === limite.de_la_m && intervale[0].pana_la_m === limite.pana_la_m) r.tip = 'ca_in_document'
  }
  return r
}

/** Fază din catalog după textul rubricii; { cod } sau { cod: null, motiv }. */
export function clasificaFaza(text) {
  const n = spatii(normalizeazaText(text)).replace(/^[:\s]+/, '')
  if (!n) return { cod: null, motiv: 'fără text' }
  const potriviri = FAZE_CITIRE.filter(([, rx]) => rx.test(n)).map(([c]) => c)
  if (potriviri.length === 1) return { cod: potriviri[0] }
  return { cod: null, motiv: potriviri.length ? `ambiguă: ${potriviri.join(', ')}` : 'nerecunoscută' }
}

/** Tronsonul scris în text („TRONSON 5”, „tronsonul nr. 5”); mai multe numere diferite = ambiguu. */
export function tronsonDinText(text) {
  const n = normalizeazaText(text)
  // numărul se ia ÎNTREG: lipit de literă / cifră / „-” / „/” + cifră („TRONSON 12A”, „TRONSON 1-2”) = ilizibil, nu prefixul;
  // fiecare „TRONSON” din text trebuie să dea un număr
  const valide = [...n.matchAll(new RegExp(String.raw`\bTRONSON(?:UL|ULUI)?\s*(?:NR\.?\s*)?(\d{1,2})${TOKEN_INTREG}`, 'gu'))]
  if ((n.match(/\bTRONSON(?:UL|ULUI)?\b/g) || []).length !== valide.length) return { ilizibil: true }
  const nr = new Set(valide.map(m => Number(m[1])))
  if (nr.size === 1) return { cod: `T${[...nr][0]}` }
  if (nr.size > 1) return { ambiguu: [...nr].sort((a, b) => a - b).map(x => `T${x}`) }
  return null
}

/** Tronsonul din calea fișierului (dosarul „TRONSON n”). */
export function tronsonDinCale(cale) {
  const m = /(?:^|[\\/])TRONSON\s*(\d{1,2})(?:[\\/]|$)/i.exec(String(cale ?? ''))
  return m ? `T${Number(m[1])}` : null
}

/** Subtraversarea numită explicit în textul fazei: TA / TD / THC + număr, „CF” / „cale ferată”. */
export function subtraversareDinText(text) {
  const n = normalizeazaText(text)
  // codul se ia ÎNTREG („TD5A”, „TD5/6” = ambiguu, nu „TD5”); fiecare apariție „TA|TD|THC + cifră” trebuie să fie un cod valid
  const valide = [...n.matchAll(new RegExp(String.raw`\b(THC|TA|TD)\s*-?\s*(\d{1,3})${TOKEN_INTREG}`, 'gu'))]
  const toate = [...n.matchAll(/\b(THC|TA|TD)\s*-?\s*\d[\w/.-]*/g)].map(m => m[0].replace(/\s+/g, ''))
  if (toate.length !== valide.length) return { ambiguu: toate }
  const coduri = new Set(valide.map(m => `${m[1]}${Number(m[2])}`))
  if (/\bCF\b|\bCALE(?:A|II)?\s+FERAT[AE]\b/.test(n)) coduri.add('CF')
  if (coduri.size === 1) return { cod: [...coduri][0] }
  if (coduri.size > 1) return { ambiguu: [...coduri].sort() }
  return null
}

const FAZE_PE_SUDURI = new Set(['CURATARE_SUDURI', 'IZOLARE_SUDURI'])
// cuvinte care, înaintea „– N buc”, fac din N o aproximare / o limită / un capăt, nu o cantitate exactă
const CALIFICATORI = new Set(['APROX', 'APROXIMATIV', 'CCA', 'CIRCA', 'MAX', 'MAXIM', 'MAXIMUM', 'MIN', 'MINIM', 'MINIMUM', 'PESTE', 'SUB',
  'PANA', 'LA', 'DE', 'DIN', 'INTRE', 'SI', 'SAU', 'PUTIN', 'MULT', 'ESTIMAT', 'ESTIMATIV', 'PROBABIL', 'PARTIAL', 'RESTUL'])

/**
 * Cantitățile scrise în textul fazei: lungimi (L = …m), număr de suduri, intervalul de suduri (text), număr de curbe.
 * Numărul de suduri: „N buc suduri” oriunde; la curățare / izolare și „– N buc” simplu (formularul scrie așa), dar nu „N buc curbe”.
 */
export function citesteCantitati(text, cod = null) {
  const b = String(text ?? '')
  const n = normalizeazaText(b)
  const r = {}
  const probleme = []
  const lung = [...n.matchAll(/\bL\s*=\s*(\d(?:[\d.,]|\s+(?=\d))*)\s*(?:ML|M)\b/g)]
  // „L =” urmat de altceva decât un număr + „m” nu se ignoră tacit; „L ≈” e o aproximare, nu o valoare
  const lFara = (n.match(/\bL\s*=/g) || []).length - lung.length
  if (lFara > 0) probleme.push(`lungime ilizibilă (${lFara} × „L =” fără număr + m)`)
  if (/\bL\s*≈/.test(n)) probleme.push('lungime aproximativă („L ≈”): nu se ia ca valoare')
  if (lung.length) {
    r.lungimi_m = []
    for (const m of lung) {
      const brutL = b.slice(m.index, m.index + m[0].length)
      if (/\s/.test(m[1]) || /^\d{1,3}[.,]\d{3}$/.test(m[1])) { probleme.push(`lungime ambiguă (separator de mii sau zecimale?): ${spatii(brutL)}`); continue }
      const x = parseNumar(m[1])
      if (!Number.isFinite(x)) { probleme.push(`lungime ilizibilă: ${spatii(brutL)}`); continue }
      r.lungimi_m.push(x)
    }
  }
  // Numărul de suduri / curbe — LISTĂ ALBĂ: se ia doar în forma formularului, „<cuvânt sau cod> – N buc”: înaintea lui N stă o
  // liniuță cu spații, iar înaintea liniuței un cuvânt („sudurilor – 84 buc”, „culoar de lucru – 7 buc suduri”) sau un cod de
  // sudură lipit de literă („TR1 S1 ÷ TR1 S108 – 108 buc”). Orice altă formă în fața unui „buc” care numără suduri / curbe
  // („între 2 și 5 buc”, „≤ 5 buc”, „2-5 buc”, „6 – 84 buc”, „2,5 buc”, „1 000 buc”) = problemă, fără valoare.
  // Un „buc” numără suduri dacă urmează „suduri” sau faza e curățare / izolare; curbe dacă urmează „curb…”; altfel (ex. unghiurile
  // de la curbe, „10° = 2 buc”) nu se interpretează și nu se pretinde nicio valoare.
  const sud = [], curbe = []
  // „buc” poate fi lipit de număr („37buc”): înainte nu are voie doar o literă
  for (const o of n.matchAll(/(?<![A-Z])BUC(?:ATI|\.)?(?![A-Z])\.?(\s*SUDURI\b|\s*CURB\w*)?/g)) {
    const tip = /SUDURI/.test(o[1] || '') ? sud : /CURB/.test(o[1] || '') ? curbe : FAZE_PE_SUDURI.has(cod) ? sud : null
    if (!tip) continue
    // după liniuță spațiul e obligatoriu („–5” arată a număr negativ); înaintea ei, după un cuvânt, poate lipsi („sudurilor– 32buc”);
    // după un cod de sudură (S146) e obligatoriu, altfel „S1-5” ar putea fi un interval
    const m = /\b([A-Z]+)(\d*R?)\.?(\s*)-(\s+)(\d{1,4})\s*$/.exec(n.slice(0, o.index))   // (codul poate fi o remediere: „S5R”)
    const ok = m && !CALIFICATORI.has(m[1]) && (!m[2] || m[3])
    tip.push(ok ? m[5] : null)
  }
  for (const [lista, cheie, et] of [[sud, 'n_suduri', 'suduri'], [curbe, 'nr_curbe', 'curbe']]) {
    if (lista.includes(null)) probleme.push(`număr de ${et} ilizibil (altă formă decât „– N buc”)`)
    else if (lista.length > 1) probleme.push(`număr de ${et} scris de ${lista.length} ori`)
    else if (lista.length === 1) r[cheie] = Number(lista[0])
  }
  // TOATE intervalele de suduri scrise („TR1 S1 ÷ TR1 S108”, și mai multe), ca text; un cod de sudură rămas în afara lor = problemă
  const RX_INTERVAL = /\b(?:TR\s*\d{1,2}\s*)?S\s*\d{1,4}R?\s*(?:÷|-)\s*(?:TR\s*\d{1,2}\s*)?S\s*\d{1,4}R?\b/g
  const intervale = [...n.matchAll(RX_INTERVAL)]
  if (intervale.length) r.intervale_suduri_brut = intervale.map(x => spatii(b.slice(x.index, x.index + x[0].length)))
  if (/\bS\s*\d/.test(n.replace(RX_INTERVAL, ' '))) probleme.push('cod de sudură în afara unui interval „S a ÷ S b”')
  // intervalul se ia ÎNTREG: lipit de „/”, „.”, „,”, cifră sau literă la capete („S5/1”, „S5.2”) = altă formă, nu prefixul ei
  for (const x of intervale) {
    const dupa = n.slice(x.index + x[0].length), inainte = n.slice(0, x.index)
    // (sufixul de remediere se scrie lipit — „S5R”; „S5 R” separat nu e acceptat ca „S5”)
    // (după interval, formularul scrie „ – N buc”: liniuța cu spațiu e permisă; lipită — „S5-6” — sau „/ ÷” oricum, nu)
    if (/^(?:[\d\p{L}]|[.,/÷-]\s*\d|\s*[/÷]\s*\d|\s+R\b)/u.test(dupa) || /[/\d]\s*$/.test(inainte)) probleme.push(`interval de suduri cu altă formă: ${spatii(b.slice(x.index, x.index + x[0].length + 4))}`)
  }
  return { cantitati: r, probleme }
}

/** Obiectul verificat, DOAR dacă e scris (curățare / izolare): tubul de protecție sau țeava / conducta. */
export function obiectDinText(cod, text) {
  if (!['CURATARE_SUDURI', 'IZOLARE_SUDURI'].includes(cod)) return null
  const n = normalizeazaText(text)
  const tub = /\bTUB(?:UL|ULUI)?\s+DE\s+PROTECTIE\b/.test(n)
  const conducta = /\b(?:TEAV|TEVI|CONDUCT)/.test(n.replace(/\bTUB(?:UL|ULUI)?\s+DE\s+PROTECTIE\b/g, ' '))
  if (tub && conducta) return null   // amândouă pomenite: obiectul nu e scris fără echivoc
  return tub ? 'tub_protectie' : conducta ? 'conducta' : null
}

// ── împărțirea în PV-uri ─────────────────────────────────────────────────────
/** Aparițiile titlului PVLA în tot textul (numitorul, numărat independent de împărțirea pe paragrafe). */
export function numaraTitluri(paragrafe) {
  const tot = normalizeazaText(paragrafe.join(' '))
  return { pvla: (tot.match(RX_ASCUNSE_G) || []).length, procese_verbale: (tot.match(/\bPROCES\s*-?\s*VERBAL\b/g) || []).length }
}

/**
 * Paragrafele → blocuri. Un bloc începe la un paragraf „PROCES – VERBAL …”; e PVLA dacă „… ce devin ascunse” apare în el
 * sau în următoarele două paragrafe nevide; altfel e alt tip de document (PVRC etc.), raportat cu titlul lui.
 * Rezultat: { inainte: [indici paragrafe nevide dinaintea primului titlu], blocuri: [{ tip, start, titlu_pana, sfarsit }] }.
 */
export function imparteInBlocuri(paragrafe) {
  const norm = paragrafe.map(p => spatii(normalizeazaText(p)))
  const starturi = []
  for (let i = 0; i < norm.length; i++) if (RX_TITLU_PROCES.test(norm[i])) starturi.push(i)
  const blocuri = []
  for (let k = 0; k < starturi.length; k++) {
    const start = starturi[k]
    const sfarsit = k + 1 < starturi.length ? starturi[k + 1] : norm.length
    let titluPana = start, pvla = RX_ASCUNSE.test(norm[start])
    for (let j = start + 1, nevide = 0; !pvla && j < sfarsit && nevide < 2; j++) {
      if (!norm[j]) continue
      nevide++
      if (RX_ASCUNSE.test(norm[j])) { pvla = true; titluPana = j }
    }
    blocuri.push({ tip: pvla ? 'pvla' : 'alt', start, titlu_pana: titluPana, sfarsit, titlu: fragment(norm.slice(start, titluPana + 1).join(' '), 100) })
  }
  // textul dinaintea primului titlu: antetul formularului (cod, firmă, obiectiv — în PDF e în pagină) nu contează;
  // orice alt text de acolo se raportează (nimic nu dispare tacit)
  const primul = starturi.length ? starturi[0] : norm.length
  const inainte = []
  for (let i = 0; i < primul; i++) {
    if (RX_ANTET.test(norm[i])) break
    if (norm[i]) inainte.push(i)
  }
  return { blocuri, inainte }
}

const motiv = (cod, detaliu) => (detaliu ? { cod, detaliu } : { cod })

/**
 * Un bloc PVLA → înregistrarea PV-ului. `ctx`: { paragrafe, tronson_cale, roluri_subsol, limite_tronsoane,
 * continuare (PDF: rândurile fără etichetă continuă rubrica precedentă), pagini (indice paragraf → pagină) }.
 */
export function citesteBloc(bloc, ctx) {
  const { paragrafe } = ctx
  const campuri = {}
  const motive = []
  const repetate = new Set()
  let curent = null
  // zona de după rubrici: null = în PV; 'dupa' = după „Se poate trece la”, înaintea subsolului (orice text de aici se
  // NUMĂRĂ și se semnalează, fără să fie copiat: poate fi un nume); 'subsol' = tabelul semnatarilor / antetul paginii
  // (de aici se iau doar rolurile)
  let zona = null
  let necunoscuteDupa = 0, neatribuite = 0
  let paginaZona = null, liniiAntet = 0
  // PDF: în textul paginii, un rând fără etichetă după „Concluzii” nu se poate deosebi de un nume (subsolul e alături, iar
  // pagina se poate rupe în mijlocul concluziilor). Regula: concluziile din PDF = DOAR rândul rubricii; orice rând în plus se
  // NUMĂRĂ (`text_neatribuit`) și nu se copiază → PV-ul iese „de verificat”. Textul întreg al concluziilor se ia din DOCX-ul
  // oficial („la SL”), unde paragrafele sunt semantice. (PDF-urile sunt surse secundare: servesc la potrivirea cu scanurile.)
  const textSubsol = []
  const pag = i => (ctx.pagini ? ctx.pagini[i] ?? null : null)
  for (let i = bloc.titlu_pana + 1; i < bloc.sfarsit; i++) {
    const brut = paragrafe[i]
    const n = spatii(normalizeazaText(brut))
    if (!n) continue
    // PDF, PV pe mai multe pagini: după subsolul paginii, pe pagina următoare vine antetul formularului (cod, firmă, obiectiv —
    // obiectivul se termină cu ghilimeaua de închidere), apoi continuarea PV-ului. Antetul se sare; restul se citește.
    if (ctx.continuare && zona === 'subsol' && pag(i) !== null && paginaZona !== null && pag(i) > paginaZona) {
      zona = RX_ANTET.test(n) ? 'antet' : null
      paginaZona = pag(i); liniiAntet = 0
    }
    if (zona === 'antet') {
      liniiAntet++
      if (/[”"»]\s*$/.test(brut.trim())) { zona = null; continue }
      else if (liniiAntet >= 6) { zona = null; motive.push(motiv('antet_pagina_neinchis', `pagina ${pag(i)}`)) }
      continue
    }
    const eSubsol = RX_SUBSOL.test(n) || RX_ANTET.test(n)
    let rubrica = eSubsol ? null : RUBRICI.find(([, rx]) => rx.test(n))
    // PDF: „Nr.” / „Data” sunt rubrici doar la începutul PV-ului (un rând rupt poate începe cu „nr. :” din „planșelor nr.”)
    if (rubrica && ctx.continuare && ((rubrica[0] === 'nr' && curent !== null) || (rubrica[0] === 'data' && curent !== null && curent !== 'nr'))) rubrica = null
    // PDF pe mai multe pagini: după subsolul și antetul paginii, o rubrică încă necitită reia PV-ul
    if (zona && ctx.continuare && rubrica && campuri[rubrica[0]] === undefined) zona = null
    if (zona === 'subsol') { textSubsol.push(brut); continue }
    if (eSubsol) { zona = 'subsol'; paginaZona = pag(i); textSubsol.push(brut); continue }
    if (zona === 'dupa') { necunoscuteDupa++; continue }
    if (rubrica) {
      const [cheie, rx] = rubrica
      const m = rx.exec(normalizeazaText(brut.trimStart()))
      const valoare = brut.trimStart().slice(m[0].length)
      if (campuri[cheie] !== undefined) repetate.add(cheie)
      else campuri[cheie] = valoare
      curent = cheie
      if (cheie === 'se_poate' && !ctx.continuare) zona = 'dupa'   // după ultima rubrică urmează doar subsolul / pagina următoare
      continue
    }
    // PDF: un rând fără etichetă continuă rubrica precedentă (rândurile sunt doar așezarea în pagină), cu excepția celor două
    // rubrici de lângă subsol („Concluzii”, „Se poate trece la”): acolo nu primesc niciun rând în plus (vezi mai sus).
    if (ctx.continuare && (curent === 'se_poate' || curent === 'concluzii')) { neatribuite++; continue }
    if (curent === 'concluzii' || (ctx.continuare && curent && curent !== 'nr')) { campuri[curent] += '\n' + brut; continue }
    motive.push(motiv('paragraf_nerecunoscut', fragment(brut, 60)))
  }
  if (necunoscuteDupa) motive.push(motiv('text_dupa_ultima_rubrica', `${necunoscuteDupa} rânduri înaintea subsolului (textul nu se copiază: poate conține nume)`))
  if (neatribuite) motive.push(motiv('text_neatribuit', `${neatribuite} rânduri fără etichetă lângă subsol (textul nu se copiază: poate conține nume)`))
  if (zona === 'antet') motive.push(motiv('antet_pagina_neinchis', `${liniiAntet} rânduri de antet neînchis până la sfârșitul PV-ului`))

  // Nr. + Data (pe același rând în formular: „Nr. ……… Data 17.07.2025 – 19.07.2025”) sau pe rânduri separate
  let numar = null, dataBrut = campuri.data ?? null
  if (campuri.nr !== undefined) {
    const nn = normalizeazaText(campuri.nr)
    const md = /\bDATA\b\s*:?/.exec(nn)
    numar = citesteNumar(md ? campuri.nr.slice(0, md.index) : campuri.nr)
    if (md && dataBrut !== null) repetate.add('data')
    else if (md) dataBrut = campuri.nr.slice(md.index + md[0].length)
  }
  for (const c of repetate) motive.push(motiv('rubrica_repetata', c))
  if (!numar) motive.push(motiv('numar_negasit'))
  else if (numar.ilizibil) motive.push(motiv('numar_ilizibil', numar.brut))

  let data = null
  if (dataBrut === null) motive.push(motiv('data_negasita'))
  else {
    const d = citesteData(dataBrut)
    if (d.lipsa) motive.push(motiv('data_necompletata'))
    else if (d.ilizibil) motive.push(motiv('data_ilizibila', d.brut))
    else { data = { inceput: d.inceput, sfarsit: d.sfarsit, brut: d.brut }; if (d.motiv) motive.push(motiv(d.motiv, d.brut)) }
  }

  // faza: codul din catalog, tronsonul, subtraversarea, obiectul, cantitățile
  const fazaText = campuri.faza !== undefined ? spatii(campuri.faza).replace(/^:\s*/, '') : null
  let faza = null, tronson = null, subtraversare = null, obiect = null, cantitati = {}
  if (fazaText === null) motive.push(motiv('faza_negasita'))
  else {
    const f = clasificaFaza(fazaText)
    faza = { cod: f.cod, text: fazaText }
    if (!f.cod) motive.push(motiv('faza_' + (f.motiv.startsWith('ambigu') ? 'ambigua' : 'nerecunoscuta'), fragment(fazaText, 80)))
    obiect = obiectDinText(f.cod, fazaText)
    const st = subtraversareDinText(fazaText)
    if (st?.ambiguu) motive.push(motiv('subtraversare_ambigua', st.ambiguu.join(', ')))
    else if (st) subtraversare = { cod: st.cod, sursa: 'text' }
    const c = citesteCantitati(fazaText, f.cod)
    cantitati = c.cantitati
    for (const p of c.probleme) motive.push(motiv('cantitate_ilizibila', p))
  }
  const tt = fazaText !== null ? tronsonDinText(fazaText) : null
  // textul scrie tronsonul: el decide (ambiguu / ilizibil / contra dosarului = fără tronson, cu motiv); textul tace: dosarul
  if (tt?.ambiguu) motive.push(motiv('tronson_ambiguu', tt.ambiguu.join(', ')))
  else if (tt?.ilizibil) motive.push(motiv('tronson_ilizibil', fragment(fazaText, 60)))
  else if (tt && ctx.tronson_cale && tt.cod !== ctx.tronson_cale) motive.push(motiv('tronson_contradictoriu', `text ${tt.cod}, dosar ${ctx.tronson_cale}`))
  else if (tt) tronson = { cod: tt.cod, sursa: 'text' }
  else if (ctx.tronson_cale) tronson = { cod: ctx.tronson_cale, sursa: 'dosar' }
  else motive.push(motiv('tronson_necunoscut'))

  // localizarea (km), judecată față de limitele tronsonului când sunt date
  let localizare = null
  if (campuri.identificare === undefined) motive.push(motiv('identificare_negasita'))
  else {
    const lim = tronson ? ctx.limite_tronsoane?.[tronson.cod] ?? null : null
    const l = citesteLocalizare(campuri.identificare, lim)
    if (l.lipsa) motive.push(motiv('km_necompletati'))
    else if (l.ilizibil) motive.push(motiv('km_ilizibili', l.motiv))
    else {
      localizare = { tip: l.tip, segmente: l.segmente, brut: l.brut }
      if (l.in_afara) motive.push(motiv('km_in_afara_tronsonului', l.in_afara.map(v => `${v} m`).join(', ')))
    }
  }

  // verificări: proiectul, planșele, dispoziția de șantier (textul brut; punctele formularului = necompletat)
  let planse = null, proiect_nr = null, dispozitie = null
  if (campuri.verificari === undefined) motive.push(motiv('verificari_negasite'))
  else {
    const v = campuri.verificari
    const nv = normalizeazaText(v)   // aceeași lungime ca `v`: indicii grupurilor (flag d) taie textul brut
    const felie = (m, g) => (m.indices[g] ? spatii(v.slice(m.indices[g][0], m.indices[g][1])) : '')
    // Structura FIXĂ a rubricii din formular, fiecare valoare delimitată de eticheta următoare:
    //   „[pe baza prevederilor] proiectului nr. <P> si a planselor nr. : <PL> [sau a dispozitiei de santier nr. <D> [din data <DD>]]”
    //   (textul rubricii începe după eticheta „Verificările s-au făcut”)
    // („sau a dispozitiei” poate fi lipit de planșe: „km 2sau a dispozitiei”). Fiecare etichetă trebuie să apară o singură dată.
    const numara = rx => (nv.match(rx) || []).length
    const repetata = numara(/\bPROIECTULUI\s+NR\b/g) > 1 || numara(/\bPLANSE(?:LOR)?\s+NR\b/g) > 1 || numara(/DISPOZITIEI\s+DE\s+SANTIER/g) > 1
    const m = repetata ? null : /^\s*(?:PE\s+BAZA\s+(?:PREVEDERILOR\s+)?)?PROIECTULUI\s+NR\.?\s*([\s\S]*?)\s+SI\s+A\s+PLANSE(?:LOR)?\s+NR\.?\s*:?\s*([\s\S]*?)(?:\s*SAU\s+A\s+DISPOZITIEI\s+DE\s+SANTIER\s+NR\.?\s*([\s\S]*?)(?:\s*DIN\s+DATA\s*([\s\S]*?))?)?\s*$/d.exec(nv)
    // valorile extrase nu au voie să conțină cuvintele-etichetă ale rubricii (altfel o etichetă incompletă — „dispozitiei de santier 7”
    // fără „nr.” — ar fi înghițită de câmpul dinainte); „dispoziție” pomenită fără structura ei = formă neașteptată
    const ETICHETE = /PROIECT|PLANSE|DISPOZITI|SANTIER|\bDIN\s+DATA\b/
    const strica = m && ([1, 2, 3, 4].some(g => ETICHETE.test(m.indices[g] ? nv.slice(m.indices[g][0], m.indices[g][1]) : '')) ||
      (/DISPOZITI/.test(nv) && !m.indices[3]))
    if (!m || strica) motive.push(motiv('verificari_forma_neasteptata', repetata ? 'etichetă repetată' : fragment(v, 60)))
    else {
      // proiectul = UN cod (ex. „1413/2020”), cu cifre; altceva = necompletat / ilizibil
      const p = felie(m, 1)
      if (/^[\p{L}\p{N}][\p{L}\p{N}/.\-]*$/u.test(p) && /\d/.test(p)) proiect_nr = p
      else motive.push(motiv(areContinut(p) ? 'proiect_ilizibil' : 'proiect_necompletat', p ? fragment(p, 40) : undefined))
      const pl = felie(m, 2)
      if (areContinut(pl)) planse = pl
      else motive.push(motiv('planse_necompletate'))
      const nrD = felie(m, 3), dataD = felie(m, 4)
      if (/\d/.test(nrD) || /\d/.test(dataD)) dispozitie = { nr_brut: nrD, data_brut: dataD }   // punctele formularului = necompletat
    }
  }

  const concluzii = campuri.concluzii !== undefined ? campuri.concluzii.replace(/^[\s:]+/, '').trim() : null
  if (concluzii === null) motive.push(motiv('concluzii_negasite'))
  else if (!areContinut(concluzii)) motive.push(motiv('concluzii_necompletate'))
  const sePoate = campuri.se_poate !== undefined ? spatii(campuri.se_poate).replace(/^:\s*/, '') : null
  const observatii = []
  if (sePoate === null || !areContinut(sePoate)) observatii.push('fără „Se poate trece la”')
  if (faza?.cod?.startsWith('SUBTR_') && !subtraversare) observatii.push('subtraversarea nu e numită în text')
  if (localizare?.segmente?.some(s => s.inversat)) observatii.push('km scriși descrescător')

  // semnatarii: DOAR rolurile (subsolul fișierului + zona de semnături a blocului)
  const roluri = ROLURI.filter(r => (ctx.roluri_subsol || []).includes(r) || rolurileDinText(textSubsol.join('\n')).includes(r))
  if (!roluri.length) motive.push(motiv('roluri_semnatari_negasite'))

  // fără faza și fără km nu rămâne nimic de folosit din PV (ex. strat de text OCR stricat pe un scan): necitit, nu „de verificat”
  const nimicCitit = campuri.faza === undefined && campuri.identificare === undefined
  const stare = nimicCitit ? 'necitit' : motive.length ? 'de_verificat' : 'sigur'
  return {
    ancora: { paragraf: bloc.start, ...(ctx.pagini ? { pagini: paginiBloc(bloc, ctx.pagini) } : {}) },
    tronson, faza, obiect, subtraversare,
    numar: numar ? (numar.fara_numar ? { fara_numar: true } : numar.ilizibil ? { ilizibil: true, brut: numar.brut } : { canonic: numar.canonic, serie: numar.serie, brut: numar.brut }) : null,
    data, localizare, cantitati,
    planse_brut: planse, proiect_nr, dispozitie,
    // textele brute ÎNTREGI ale rubricilor, oricum s-ar fi citit valorile (zona de import, spec §2.10; cheia semantică)
    // (data: și când e scrisă pe rândul „Nr.”)
    texte_brute: { ...Object.fromEntries(RUBRICI.map(([k]) => [k, campuri[k] !== undefined ? spatii(campuri[k]) : null])), data: dataBrut !== null ? spatii(dataBrut) : null },
    concluzii, se_poate_trece_la: sePoate,
    semnatari_roluri: roluri,
    stare, motive: nimicCitit ? [motiv('pv_fara_rubrici', 'nici faza, nici elementele de identificare nu au forma formularului')] : motive, observatii,
  }
}

function paginiBloc(bloc, pagini) {
  const s = new Set()
  for (let i = bloc.start; i < bloc.sfarsit; i++) if (pagini[i] != null) s.add(pagini[i])
  return [...s].sort((a, b) => a - b)
}

/**
 * Subtraversarea dedusă din poziția în fișier (spec §6.2: „dedus”, de confirmat): un PV fără cod, între două PV-uri cu
 * ACELAȘI cod, toate cu aceeași dată de început și fără alt cod între ele. Nu schimbă starea citirii.
 */
export function deduceSubtraversari(pvuri) {
  for (let i = 0; i < pvuri.length; i++) {
    const p = pvuri[i]
    if (p.subtraversare || !p.data || !p.faza?.cod) continue
    let j = i - 1
    while (j >= 0 && !pvuri[j].subtraversare) j--
    let k = i + 1
    while (k < pvuri.length && !pvuri[k].subtraversare) k++
    if (j < 0 || k >= pvuri.length) continue
    const cod = pvuri[j].subtraversare.cod
    if (pvuri[k].subtraversare.cod !== cod) continue
    const zi = p.data.inceput
    let aceeasiZi = true
    for (let x = j; x <= k; x++) if (pvuri[x].data?.inceput !== zi) { aceeasiZi = false; break }
    if (aceeasiZi) p.subtraversare_dedusa = { cod, motiv: 'între două PV-uri ale aceleiași subtraversări, aceeași zi' }
  }
  return pvuri
}

/**
 * O sursă (paragrafele unui DOCX sau rândurile unui PDF cu text) → { sursa, pv }.
 * `info`: { cale, nume, sha256, tip_sursa, subsol (text antet+subsol), limite_tronsoane, continuare, pagini,
 *           pagini_fara_text, total_pagini }.
 */
export function citesteSursa(paragrafe, info = {}) {
  const tronson_cale = tronsonDinCale(info.cale)
  const roluri_subsol = rolurileDinText(info.subsol || '')
  const numitor = numaraTitluri(paragrafe)
  const { blocuri, inainte } = imparteInBlocuri(paragrafe)
  const pvla = blocuri.filter(b => b.tip === 'pvla')
  const ctx = { paragrafe, tronson_cale, roluri_subsol, limite_tronsoane: info.limite_tronsoane || null, continuare: !!info.continuare, pagini: info.pagini || null }
  const pv = pvla.map((b, k) => ({ nr_ordine: k + 1, ...citesteBloc(b, ctx) }))
  deduceSubtraversari(pv)
  const incertitudini = []
  if (numitor.pvla !== pvla.length) incertitudini.push(motiv('numitor_diferit', `titluri „ce devin ascunse”: ${numitor.pvla}, PV-uri împărțite: ${pvla.length}`))
  if (inainte.length) incertitudini.push(motiv('text_inaintea_primului_pv', `${inainte.length} paragrafe`))
  if (info.pagini_fara_text?.length) incertitudini.push(motiv('pagini_fara_text', info.pagini_fara_text.join(', ')))
  const necitite = pv.filter(p => p.stare === 'necitit').length
  if (pv.length && necitite * 2 >= pv.length) incertitudini.push(motiv('text_necitibil', `${necitite} din ${pv.length} PV-uri fără rubrici citibile (strat de text OCR slab?): de citit manual`))
  const sursa = {
    cale: info.cale ?? null, nume: info.nume ?? null, sha256: info.sha256 ?? null, tip_sursa: info.tip_sursa ?? null,
    tronson_dosar: tronson_cale, roluri_subsol,
    numitor_pvla: numitor.pvla, pv_gasite: pvla.length,
    alte_documente: blocuri.filter(b => b.tip === 'alt').map(b => ({ paragraf: b.start, titlu: b.titlu })),
    total_pagini: info.total_pagini ?? null, pagini_fara_text: info.pagini_fara_text ?? [],
    incertitudini,
    stare: pvla.length ? (incertitudini.length ? 'citit_incomplet' : 'citit') : 'fara_pvla',
  }
  return { sursa, pv }
}

// ── dubluri și variante (spec §6.2) ──────────────────────────────────────────
const normCheie = s => spatii(normalizeazaText(s ?? '')).replace(/\s*([:;,.()=])\s*/g, '$1').replace(/\.{2,}/g, '..')

/**
 * Textul canonic al cheii semantice: TOATE textele brute ale rubricilor, normalizate (spații, liniuțe, majuscule) + numărul
 * canonic. Rubrica „Verificările” intră întreagă (proiectul, planșele, dispoziția), nu doar bucățile citite din ea.
 * O rubrică lipsă și una goală se deosebesc (marcaj „∅” față de text gol).
 */
export function textCheieSemantica(pv) {
  const nr = pv.numar?.canonic ?? (pv.numar?.fara_numar ? 'FARA' : pv.numar?.brut ?? '')
  const t = v => (v === null || v === undefined ? '∅' : normCheie(v))
  const b = pv.texte_brute || {}
  // „Nr.” se compară după numărul canonic (punctele formularului variază), restul după textul brut întreg
  const nrText = pv.numar?.canonic || pv.numar?.fara_numar ? nr : b.nr
  return [t(nrText), t(b.data), t(b.faza), t(b.identificare), t(b.verificari), t(b.concluzii), t(b.se_poate)].join(' || ')
}

/**
 * Marchează, pe fiecare tronson și tip de sursă: dublurile identice (aceeași cheie semantică → `dublura_identica_a` = id-ul
 * primei apariții) și variantele (aceeași fază + dată + km scriși, alt text → `grup_varianta`). Nu șterge nimic.
 * Fiecare PV trebuie să aibă deja `id` și `cheie_semantica` (sha256 al textului canonic, calculat de apelant).
 */
export function marcheazaDubluri(pvuri) {
  const prime = new Map()
  const grupuri = new Map()
  for (const p of pvuri) {
    const domeniu = `${p.tip_sursa}|${p.tronson?.cod ?? '?'}`
    const k = `${domeniu}|${p.cheie_semantica}`
    if (prime.has(k)) p.dublura_identica_a = prime.get(k)
    else {
      prime.set(k, p.id)
      if (p.faza?.cod && p.texte_brute?.data && p.texte_brute?.identificare) {
        const g = `${domeniu}|${p.faza.cod}|${normCheie(p.texte_brute.data)}|${normCheie(p.texte_brute.identificare)}`
        if (!grupuri.has(g)) grupuri.set(g, [])
        grupuri.get(g).push(p)
      }
    }
  }
  let n = 0
  for (const [, membri] of [...grupuri.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (membri.length < 2) continue
    n++
    const cod = `V${String(n).padStart(3, '0')}`
    for (const p of membri) p.grup_varianta = cod
  }
  for (const p of pvuri) if (p.dublura_identica_a) {
    const prim = pvuri.find(x => x.id === p.dublura_identica_a)
    if (prim?.grup_varianta) p.grup_varianta = prim.grup_varianta
  }
  return pvuri
}

/** sha256 hex (WebCrypto: browser și Node ≥ 18). */
export async function sha256Hex(date) {
  const u8 = typeof date === 'string' ? new TextEncoder().encode(date) : date instanceof Uint8Array ? date : new Uint8Array(date)
  const d = await globalThis.crypto.subtle.digest('SHA-256', u8)
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('')
}

// ── rezumat și raport ────────────────────────────────────────────────────────
const ordTronson = c => { const m = /^T(\d+)$/.exec(c ?? ''); return m ? Number(m[1]) : 999 }

/** Numărători: pe tronson × stare, pe tronson × fază × stare, motivele, pentru o mulțime de PV-uri. */
export function numaratori(pvuri) {
  const peTronson = {}, peFaza = {}, motive = {}
  for (const p of pvuri) {
    const t = p.tronson?.cod ?? '?'
    peTronson[t] ??= { sigur: 0, de_verificat: 0, necitit: 0, total: 0 }
    peTronson[t][p.stare]++; peTronson[t].total++
    const f = `${t}|${p.faza?.cod ?? '?'}`
    peFaza[f] ??= { sigur: 0, de_verificat: 0, necitit: 0, total: 0 }
    peFaza[f][p.stare]++; peFaza[f].total++
    for (const m of p.motive) motive[m.cod] = (motive[m.cod] || 0) + 1
  }
  return { peTronson, peFaza, motive }
}

const linieTabel = c => `| ${c.join(' | ')} |`

/** Raportul Markdown al unei rulări (`date` = rezultatul unealtei: { versiune, surse, pv, rezumat }). */
export function raportMd(date, { titlu = 'Citirea PV-urilor de lucrări ascunse istorice' } = {}) {
  const L = []
  const { surse, pv } = date
  L.push(`# ${titlu}`, '')
  L.push(`Cititor: \`${date.versiune}\`. Fișiere: ${surse.length}; PV-uri găsite: ${pv.length}. Stări: **sigur** = toate rubricile citite în forma așteptată; **de verificat** = ceva lipsește sau nu are forma așteptată (motivul e scris); **necitit** = fișier fără text (scan) sau PV fără rubrici. Nimic nu e ghicit.`, '')
  const tipuri = [...new Set(pv.map(p => p.tip_sursa))].sort()
  for (const tip of tipuri) {
    const sub = pv.filter(p => p.tip_sursa === tip)
    const n = numaratori(sub)
    L.push(`## PV-uri din sursele „${tip}” (${sub.length})`, '')
    L.push(linieTabel(['Tronson', 'Sigur', 'De verificat', 'Necitit', 'Total', 'Dubluri identice', 'În grupuri de variante']))
    L.push(linieTabel(['---', '---:', '---:', '---:', '---:', '---:', '---:']))
    const tron = Object.keys(n.peTronson).sort((a, b) => ordTronson(a) - ordTronson(b))
    const tot = { sigur: 0, de_verificat: 0, necitit: 0, total: 0, dub: 0, var: 0 }
    for (const t of tron) {
      const x = n.peTronson[t]
      const dub = sub.filter(p => (p.tronson?.cod ?? '?') === t && p.dublura_identica_a).length
      const vr = sub.filter(p => (p.tronson?.cod ?? '?') === t && p.grup_varianta && !p.dublura_identica_a).length
      L.push(linieTabel([t, x.sigur, x.de_verificat, x.necitit, x.total, dub, vr]))
      for (const k of ['sigur', 'de_verificat', 'necitit', 'total']) tot[k] += x[k]
      tot.dub += dub; tot.var += vr
    }
    L.push(linieTabel(['**Total**', tot.sigur, tot.de_verificat, tot.necitit, tot.total, tot.dub, tot.var]), '')
    L.push(`### Pe tronson × fază („${tip}”)`, '')
    L.push(linieTabel(['Tronson', 'Fază', 'Sigur', 'De verificat', 'Necitit', 'Total']))
    L.push(linieTabel(['---', '---', '---:', '---:', '---:', '---:']))
    for (const k of Object.keys(n.peFaza).sort((a, b) => { const [ta, fa] = a.split('|'); const [tb, fb] = b.split('|'); return ordTronson(ta) - ordTronson(tb) || (fa < fb ? -1 : fa > fb ? 1 : 0) })) {
      const [t, f] = k.split('|'); const x = n.peFaza[k]
      L.push(linieTabel([t, f, x.sigur, x.de_verificat, x.necitit, x.total]))
    }
    L.push('', `### Motivele „de verificat” („${tip}”)`, '')
    L.push(linieTabel(['Motiv', 'PV-uri']))
    L.push(linieTabel(['---', '---:']))
    for (const [m, c] of Object.entries(n.motive).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) L.push(linieTabel([m, c]))
    L.push('')
  }
  L.push('## Fișierele', '')
  L.push(linieTabel(['Fișier', 'Tip', 'Tronson (dosar)', 'Stare', 'Titluri PVLA', 'PV găsite', 'Pagini fără text', 'Probleme']))
  L.push(linieTabel(['---', '---', '---', '---', '---:', '---:', '---', '---']))
  for (const s of surse) {
    L.push(linieTabel([s.cale ?? s.nume, s.tip_sursa ?? '', s.tronson_dosar ?? '', s.stare + (s.motiv ? ` (${s.motiv})` : ''), s.numitor_pvla ?? '', s.pv_gasite ?? '',
      s.pagini_fara_text?.length ? `${s.pagini_fara_text.length}/${s.total_pagini}` : '', (s.incertitudini || []).map(i => i.cod + (i.detaliu ? `: ${i.detaliu}` : '')).join('; ')]
      .map(v => String(v).replace(/\|/g, '/'))))
  }
  const necitite = surse.filter(s => s.stare === 'necitit')
  L.push('', `## De citit manual (${necitite.length} fișiere fără text sau în format necitibil)`, '')
  L.push('Ordonate după ce spune NUMELE fișierului (doar orientativ: un scan nu se clasifică după nume).', '')
  for (const [ind, et] of [['posibil_pvla', 'Numele arată a PVLA'], ['necunoscut', 'Numele nu spune tipul'], ['alt_tip', 'Numele arată alt tip (PVRC, PVV, probe, avize)'], [undefined, 'Fără indiciu']]) {
    const sub = necitite.filter(s => s.indiciu_nume === ind)
    if (!sub.length) continue
    L.push(`### ${et} (${sub.length})`, '')
    for (const s of sub) L.push(`- ${s.cale ?? s.nume} — ${s.motiv}${s.total_pagini ? ` (${s.total_pagini} pagini)` : ''}`)
    L.push('')
  }
  const pvNecitite = pv.filter(p => p.stare === 'necitit')
  if (pvNecitite.length) {
    L.push('', `## PV-uri necitite (${pvNecitite.length})`, '')
    for (const p of pvNecitite) L.push(`- ${p.id} — ${p.motive.map(m => m.cod).join(', ')}`)
  }
  const dv = pv.filter(p => p.stare === 'de_verificat')
  L.push('', `## PV-uri de verificat (${dv.length})`, '')
  L.push(linieTabel(['PV', 'Tronson', 'Fază', 'Nr.', 'Data', 'Motive']))
  L.push(linieTabel(['---', '---', '---', '---', '---', '---']))
  for (const p of dv) {
    L.push(linieTabel([p.id, p.tronson?.cod ?? '?', p.faza?.cod ?? '?', p.numar?.canonic ?? (p.numar?.fara_numar ? 'fără' : '?'), p.data?.brut ?? '?',
      p.motive.map(m => m.cod + (m.detaliu ? `: ${m.detaliu}` : '')).join('; ')].map(v => String(v).replace(/\|/g, '/'))))
  }
  L.push('')
  return L.join('\n')
}
