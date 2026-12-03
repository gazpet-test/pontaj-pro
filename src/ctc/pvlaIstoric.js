// ═══════════════════════════════════════════════════════════════════════════
// pvlaIstoric.js — cititorul PV-urilor de lucrări ascunse ISTORICE (CTC S4d; docs/ctc/S4_PVLA.md §2.10, §6.1–6.2)
// Fără React, fără Supabase, fără scrieri, fără AI. Același cod îl folosesc unealta locală
// (scripts/ctc/pvla_import/citeste.mjs) și, la S4d, ecranul „Import PVLA din dosar”.
//
// Reguli (spec §2.10 + regula comună §5):
//  • nimic „probabil”: o valoare intră doar dacă TOT textul rubricii are o formă din gramatica ei (expresii ancorate ^…$,
//    o singură potrivire — vezi „gramatica strictă a rubricilor” mai jos, L13); altfel câmpul rămâne NULL, iar PV-ul iese
//    „de_verificat” cu motivul „text în afara formei: <restul>”;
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
import { analizeazaParte, analizeazaFragmentXml, eWord, NS_MC } from './pvlaXmlCitire.js'

// v2: gramatica strictă a rubricilor („sigur” doar la potrivire completă); v3: XML-ul din DOCX citit cu analizorul XML real
export const VERSIUNE_CITITOR = 'pvla-istoric-v3'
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
// o rubrică are conținut doar dacă are măcar o literă sau o cifră (punctele / liniuțele formularului = necompletat)
const areContinut = s => /[\p{L}\p{N}]/u.test(String(s ?? ''))
const fragment = (s, n = 80) => { const t = spatii(s); return t.length > n ? t.slice(0, n - 1) + '…' : t }

// ── citirea DOCX: arborele analizorului XML (src/ctc/pvlaXmlCitire.js) ──────
// Decizia owner-ului (03.12.2026, varianta A): tot XML-ul din DOCX se citește cu un analizor XML real, în mod strict.
// Entitățile, CDATA, comentariile, instrucțiunile de procesare, spațiile de nume le rezolvă analizorul; aici nu există
// nicio expresie regulată pe XML brut și nicio decodare proprie. XML invalid = EroareXml → fișierul iese „necitit”.
// Elementele se recunosc după SPAȚIUL DE NUME Word (oricare ar fi prefixul scris în fișier), nu după textul „w:”.
//
// Paragraf „frunză” (fără alt <w:p> înăuntru), citit pe STRUCTURĂ (listă albă): în rulaj (<w:r>) <w:t> → textul, <w:tab> → \t,
// <w:br> / <w:cr> → \n, <w:noBreakHyphen> → „-”, <w:softHyphen> → U+00AD (caracterul lui; nu încape în nicio formă a
// rubricilor). Nu sunt text vizibil și se sar cu tot conținutul: proprietățile (*Pr), <w:delText> (text șters), <w:instrText> /
// <w:delInstrText> (coduri de câmp), <w:fldChar>, <w:lastRenderedPageBreak>, <w:commentReference> și marcajele de paragraf
// (semne de carte, corectură, comentarii). Containerele transparente (hiperlegătură, câmp simplu, control de conținut,
// inserare / ștergere …) se citesc mai departe. Comentariile XML nu sunt conținut (analizorul nu le dă).
// ORICE alt nod (simbol <w:sym>, <w:ptab>, desen, obiect, casetă, formulă, element necunoscut sau din alt spațiu de nume,
// text în afara lui <w:t>, un element de text cu conținut, instrucțiune de procesare) NU se pierde tăcut: intră în
// `necunoscute` → PV-ul iese de verificat.
const PROPRIETATI = new Set(['w:pPr', 'w:rPr', 'w:sdtPr', 'w:sdtEndPr', 'w:smartTagPr', 'w:customXmlPr', 'w:fldData'])
const CONTAINERE = new Set(['w:hyperlink', 'w:smartTag', 'w:customXml', 'w:sdt', 'w:sdtContent', 'w:fldSimple', 'w:ins', 'w:del',
  'w:moveFrom', 'w:moveTo', 'w:bdo', 'w:dir'])
const MARCAJE = new Set(['w:bookmarkStart', 'w:bookmarkEnd', 'w:proofErr', 'w:commentRangeStart', 'w:commentRangeEnd', 'w:permStart',
  'w:permEnd', 'w:moveFromRangeStart', 'w:moveFromRangeEnd', 'w:moveToRangeStart', 'w:moveToRangeEnd', 'w:customXmlInsRangeStart',
  'w:customXmlInsRangeEnd', 'w:customXmlDelRangeStart', 'w:customXmlDelRangeEnd', 'w:customXmlMoveFromRangeStart',
  'w:customXmlMoveFromRangeEnd', 'w:customXmlMoveToRangeStart', 'w:customXmlMoveToRangeEnd'])
const SEMNE_RULAJ = { 'w:tab': '\t', 'w:br': '\n', 'w:cr': '\n', 'w:noBreakHyphen': '-', 'w:softHyphen': String.fromCharCode(0xAD) }
const SARITE_RULAJ = new Set(['w:delText', 'w:instrText', 'w:delInstrText', 'w:fldChar'])   // fldChar: și datele câmpului de formular
const GOALE_RULAJ = new Set(['w:lastRenderedPageBreak', 'w:commentReference'])
// În afara paragrafelor (corpul, tabelele, antetul / subsolul): structura se parcurge, proprietățile se sar, marcajele sunt goale;
// orice alt element („<w:altChunk>”, un element din alt spațiu de nume …) sau text = semn pe tot documentul.
const STRUCTURA = new Set(['w:body', 'w:tbl', 'w:tr', 'w:tc', 'w:sdt', 'w:sdtContent', 'w:customXml'])
const PROPRIETATI_STRUCTURA = new Set([...PROPRIETATI, 'w:sectPr', 'w:tblPr', 'w:tblGrid', 'w:trPr', 'w:tcPr', 'w:tblPrEx', 'w:background'])
const RADACINI = { document: 'w:document', antet: 'w:hdr', subsol: 'w:ftr' }

// cheia cu care cititorul recunoaște un element: „w:<nume>” pentru spațiul de nume Word (formatul obișnuit sau Strict, ORICE
// prefix), altfel numele complet cu spațiul de nume (nu se poate confunda cu un element Word, chiar dacă e scris „w:…”)
const cheie = el => (eWord(el.uri) ? `w:${el.local}` : `{${el.uri}}${el.local}`)
const afisat = el => (eWord(el.uri) ? `w:${el.local}` : el.nume)
// conținutul alternativ al casetelor (<mc:Fallback>) repetă conținutul ales (<mc:Choice>): nu se citește, ca textul să nu se dubleze
const eFallback = el => el.uri === NS_MC && el.local === 'Fallback'

/** Are elementul un <w:p> înăuntru (în afara conținutului alternativ)? */
function areParagrafe(el) {
  for (const c of el.copii) if (c.tip === 'el' && !eFallback(c) && (cheie(c) === 'w:p' || areParagrafe(c))) return true
  return false
}

// Text care NU se vede în act așa cum e citit: text ascuns (<w:vanish/>, <w:specVanish/>, <w:webHidden/>, cu excepția celor
// dezactivate explicit, w:val = false / 0 / off) și modificări urmărite (inserări / mutări / ștergeri încă neacceptate). Un
// paragraf care le are nu se poate citi „sigur” (ce citim ≠ ce vede omul pe hârtie) → PV-ul iese „de verificat”.
const ASCUNS = new Set(['w:vanish', 'w:specVanish', 'w:webHidden'])
const REVIZIE = new Set(['w:ins', 'w:del', 'w:moveFrom', 'w:moveTo'])
const OPRIT = new Set(['false', '0', 'off'])
const val = el => el.atribute.find(a => eWord(a.uri) && a.local === 'val')?.valoare
function areAscuns(el, cuRevizii) {
  for (const c of el.copii) {
    if (c.tip !== 'el' || eFallback(c)) continue
    const k = cheie(c)
    if (ASCUNS.has(k) && !OPRIT.has(val(c))) return true
    if (cuRevizii && REVIZIE.has(k)) return true
    if (areAscuns(c, cuRevizii)) return true
  }
  return false
}

/** Un element <w:p> „frunză” → { text, suspect, necunoscute: [ce nu s-a recunoscut, în ordine, fără dubluri] }. */
function analizaParagraf(pEl) {
  let text = ''
  const necunoscute = []
  const necunoscut = n => { if (!necunoscute.includes(n)) necunoscute.push(n) }
  // rol: 'p' (paragraf / container), 'r' (rulaj), 't' (text), 'semn' (element fără conținut)
  const umbla = (el, rol) => {
    for (const c of el.copii) {
      if (c.tip === 'text') {
        if (rol === 't') text += c.text
        else if (/\S/.test(c.text)) necunoscut(rol === 'semn' ? `${afisat(el)} cu conținut` : 'text în afara lui <w:t>')
        continue
      }
      if (c.tip === 'pi') { necunoscut(`instrucțiune de procesare <?${c.nume}?>`); continue }
      if (rol === 't' || rol === 'semn') { necunoscut(`${afisat(el)} cu conținut`); continue }
      const k = cheie(c)
      if (PROPRIETATI.has(k)) continue
      let nou = null
      if (rol === 'p') nou = k === 'w:r' ? 'r' : CONTAINERE.has(k) ? 'p' : MARCAJE.has(k) ? 'semn' : null
      else if (k === 'w:t') nou = 't'                                       // rol 'r'
      else if (Object.hasOwn(SEMNE_RULAJ, k)) { text += SEMNE_RULAJ[k]; nou = 'semn' }
      else if (SARITE_RULAJ.has(k)) continue
      else if (GOALE_RULAJ.has(k)) nou = 'semn'
      if (nou === null) { necunoscut(`<${afisat(c)}>`); continue }
      umbla(c, nou)
    }
  }
  umbla(pEl, 'p')
  return { text, suspect: areAscuns(pEl, true), necunoscute }
}

/**
 * Arborele unei părți Word → { paragrafe: [{ text, suspect, necunoscute }] (în ordinea documentului, inclusiv celulele
 * tabelelor), semne: [ce nu se poate citi în afara paragrafelor] }. `radacina` = numele așteptat al rădăcinii („w:document”,
 * „w:hdr”, „w:ftr”) sau null pentru un fragment (elementul care îl înconjoară nu se judecă).
 */
export function citesteArbore(rad, radacina = null) {
  const paragrafe = []
  const semne = []
  const semn = s => { if (!semne.includes(s)) semne.push(s) }
  let casete = 0
  // tacut: în interiorul unui paragraf cu casetă sau al unui element necunoscut (deja semnalat) se iau doar paragrafele
  const umbla = (el, tacut) => {
    for (const c of el.copii) {
      if (c.tip === 'text') { if (!tacut && /\S/.test(c.text)) semn('text în afara paragrafelor'); continue }
      if (c.tip === 'pi') continue   // semnalate pe tot documentul, oriunde ar fi (citesteDocx, din lista analizorului)
      if (eFallback(c)) continue
      const k = cheie(c)
      if (k === 'w:p') {
        if (areParagrafe(c)) { casete++; umbla(c, true) }   // casetă de text: textul paragrafului din jur nu se citește
        else paragrafe.push(analizaParagraf(c))
        continue
      }
      if (tacut) { umbla(c, true); continue }
      if (PROPRIETATI_STRUCTURA.has(k)) continue
      if (STRUCTURA.has(k)) { umbla(c, false); continue }
      if (MARCAJE.has(k)) { if (c.copii.some(x => x.tip !== 'text' || /\S/.test(x.text))) semn(`${afisat(c)} cu conținut`); continue }
      semn(`<${afisat(c)}> în afara paragrafelor`)
      umbla(c, true)
    }
  }
  const altaRadacina = radacina !== null && cheie(rad) !== radacina
  if (altaRadacina) semn(`rădăcina părții e <${rad.nume}> (${rad.uri || 'fără spațiu de nume'}), nu <${radacina}> din spațiul de nume Word`)
  umbla(rad, altaRadacina)
  if (casete) semne.unshift(`${casete} paragrafe cu casetă de text (textul lor nu se citește)`)
  return { paragrafe, semne }
}

/** Fragment de XML Word (teste, unealta șablonului) → lista textelor de paragraf. Aruncă EroareXml dacă XML-ul e invalid. */
export function paragrafeDinXml(xml) {
  return citesteArbore(analizeazaFragmentXml(xml)).paragrafe.map(p => p.text)
}

/** Fragmentul unui singur paragraf (`<w:p>…</w:p>`) → { text, necunoscute }. Aruncă EroareXml dacă XML-ul e invalid. */
export function analizaParagrafXml(pXml) {
  const fr = analizeazaFragmentXml(pXml)
  const el = fr.copii.filter(c => c.tip !== 'text' || /\S/.test(c.text))
  if (el.length !== 1 || el[0].tip !== 'el' || cheie(el[0]) !== 'w:p') throw new Error('fragmentul nu e un singur <w:p>')
  const { text, necunoscute } = analizaParagraf(el[0])
  return { text, necunoscute }
}

export function textParagrafXml(pXml) {
  return analizaParagrafXml(pXml).text
}

/**
 * DOCX (octeți) → { paragrafe: [text], subsol: text (antete + subsoluri), suspecte: [indici de paragrafe cu text ascuns /
 * modificări urmărite], stil_ascuns: bool (un stil din word/styles.xml ascunde textul), nerecunoscute: [[indice paragraf,
 * [semne]]] (noduri din paragraf pe care cititorul nu le recunoaște), semne_document: [texte] (ce nu se poate citi în tot
 * documentul: structură, antet / subsol) }. Aruncă dacă nu e DOCX sau dacă oricare parte citită nu e XML valid (EroareXml).
 */
export async function citesteDocx(octeti) {
  const zip = await JSZip.loadAsync(octeti, { createFolders: false })
  const parte = async nume => analizeazaParte(await zip.file(nume).async('uint8array'), nume)
  if (!zip.file('word/document.xml')) throw new Error('nu e DOCX (lipsește word/document.xml)')
  const doc = await parte('word/document.xml')
  const corp = citesteArbore(doc.radacina, RADACINI.document)
  // instrucțiunile de procesare (oriunde: înaintea rădăcinii, în formatare, în paragrafe) nu sunt conținut Word cunoscut
  const instructiuni = x => [...new Set(x.instructiuni.map(pi => `instrucțiune de procesare <?${pi.nume}?>`))]
  const semne_document = [...corp.semne, ...instructiuni(doc)]
  const parti = Object.keys(zip.files).filter(p => /^word\/(header|footer)\d*\.xml$/.test(p)).sort()
  let subsol = ''
  for (const p of parti) {
    const x = await parte(p)
    const r = citesteArbore(x.radacina, p.startsWith('word/header') ? RADACINI.antet : RADACINI.subsol)
    subsol += r.paragrafe.map(y => y.text).join('\n') + '\n'
    const nec = [...new Set(r.paragrafe.flatMap(y => y.necunoscute))]
    if (nec.length) semne_document.push(`${nec.join(', ')} în ${p}`)
    for (const s of [...r.semne, ...instructiuni(x)]) semne_document.push(`${s} în ${p}`)
  }
  let stil_ascuns = false
  if (zip.file('word/styles.xml')) {
    const st = await parte('word/styles.xml')
    stil_ascuns = areAscuns(st.radacina, false)
    for (const s of instructiuni(st)) semne_document.push(`${s} în word/styles.xml`)
  }
  const cuSemne = corp.paragrafe
  return {
    paragrafe: cuSemne.map(p => p.text), subsol,
    suspecte: cuSemne.flatMap((p, i) => (p.suspect ? [i] : [])), stil_ascuns,
    nerecunoscute: cuSemne.flatMap((p, i) => (p.necunoscute.length ? [[i, p.necunoscute]] : [])), semne_document,
  }
}

// ── rubricile formularului ───────────────────────────────────────────────────
const RX_TITLU_PROCES = /^PROCES\s*-?\s*VERBAL\b/
const RX_ASCUNSE = /\bCE\s+DEVIN\s+ASCUNSE\b/
const RX_ASCUNSE_G = /\bCE\s+DEVIN\s+ASCUNSE\b/g
const RUBRICI = [
  ['nr', /^NR\b\.?/],
  ['data', /^DATA\b\s*:?/],
  ['faza', /^FAZA\s+DIN\s+LUCRARE(?:A)?\s+SUPUSA\s+VERIFICARII\b\s*:?/],
  // eticheta EXACTĂ a formularului („Elemente de identificare ( sector , portiune , ax , cota , etc. ) :”); orice alt text
  // înaintea „:” rămâne în valoare și o scoate din forma km-ilor (nu se înghite nimic până la primul „:”)
  ['identificare', /^ELEMENTE(?:LE)?\s+DE\s+IDENTIFICARE(?:\s*\(\s*SECTOR\s*,\s*PORTIUNE\s*,\s*AX\s*,\s*COTA\s*,\s*ETC\.?\s*\))?\s*:?/],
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

/**
 * Numărul PV-ului din textul dintre „Nr.” și „Data”. Gramatica: [punctele formularului] CIFRE[LITERĂ DE SERIE] [punctele
 * formularului] — tot textul; punctele (și spațiile) de la capete sunt locul de completat din formular, nimic altceva nu se scoate.
 */
export function citesteNumar(brut) {
  const r = String(brut ?? '').replace(/^[\s.…]+|[\s.…]+$/g, '')
  if (!r) return { fara_numar: true, brut: spatii(brut) }
  const m = /^([1-9]\d{0,3})([A-Za-z]?)$/.exec(r)
  if (!m) return { ilizibil: true, brut: spatii(brut) }
  const serie = m[2].toUpperCase()
  return { canonic: `${Number(m[1])}${serie}`, serie: serie || null, brut: spatii(brut) }
}

const zileInLuna = (a, l) => [31, (a % 4 === 0 && (a % 100 !== 0 || a % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][l - 1]
const iso = (a, l, z) => `${a}-${String(l).padStart(2, '0')}-${String(z).padStart(2, '0')}`
const valida = (a, l, z) => l >= 1 && l <= 12 && z >= 1 && z <= zileInLuna(a, l)

/**
 * Data (sau intervalul de zile) scrisă pe PV → { inceput, sfarsit } ISO, fără obiecte Date (L17).
 * Forme (TOT textul rubricii, fără nimic înainte / după): „zz.ll.aaaa”, „zz.ll.aaaa – zz.ll.aaaa”, „zz.ll – zz.ll.aaaa”,
 * „zz.ll. – zz.ll.aaaa”, „zz – zz.ll.aaaa”; ziua și luna cu EXACT 2 cifre (în acte apar doar așa: „1.07” / „01.07” ar fi două
 * scrieri ale aceleiași date). Un punct sau alt caracter după an = în afara formei (ilizibil).
 * Rezultat: { inceput, sfarsit, brut } | { lipsa: true } | { ilizibil: true } (+ `motiv` la inversare / an dedus).
 */
export function citesteData(brut) {
  const b = spatii(brut)
  // („…” = trei puncte, ca în toată gramatica: „01…02…2026” e în afara formei, nu „01.02.2026”)
  const n = normalizeazaText(b.replace(/…/g, '...')).replace(/\s*[-÷]\s*/g, '-')
  if (!n || /^[.\s-]*$/.test(n)) return { lipsa: true, brut: b }
  let m, a1, l1, z1, a2, l2, z2, anDedus = false
  if ((m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(n))) { z1 = z2 = +m[1]; l1 = l2 = +m[2]; a1 = a2 = +m[3] }
  else if ((m = /^(\d{2})\.(\d{2})\.(\d{4})-(\d{2})\.(\d{2})\.(\d{4})$/.exec(n))) { z1 = +m[1]; l1 = +m[2]; a1 = +m[3]; z2 = +m[4]; l2 = +m[5]; a2 = +m[6] }
  else if ((m = /^(\d{2})\.(\d{2})\.?-(\d{2})\.(\d{2})\.(\d{4})$/.exec(n))) {
    z1 = +m[1]; l1 = +m[2]; z2 = +m[3]; l2 = +m[4]; a2 = +m[5]; a1 = a2
    if (l1 > l2) { a1 = a2 - 1; anDedus = true }   // „29.12 – 03.01.2026”: anul începutului nu e scris
  } else if ((m = /^(\d{2})-(\d{2})\.(\d{2})\.(\d{4})$/.exec(n))) { z1 = +m[1]; z2 = +m[2]; l1 = l2 = +m[3]; a1 = a2 = +m[4] }
  else return { ilizibil: true, brut: b }
  if (!valida(a1, l1, z1) || !valida(a2, l2, z2)) return { ilizibil: true, brut: b }
  const inceput = iso(a1, l1, z1), sfarsit = iso(a2, l2, z2)
  const r = { inceput, sfarsit, brut: b }
  if (inceput > sfarsit) r.motiv = 'interval_inversat'
  else if (anDedus) r.motiv = 'an_inceput_nescris'
  return r
}

// ── gramatica strictă a rubricilor ───────────────────────────────────────────
// REGULA (după runda 14 de review): o valoare e „sigură” DOAR dacă TOT textul rubricii (după normalizare: majuscule, fără
// diacritice, liniuțe „-”, spațiile reduse la unul) se potrivește cu o formă din gramatica rubricii, de la primul la ultimul
// caracter, într-un singur fel. Orice rest neconsumat, orice caracter în plus sau o a doua potrivire posibilă → câmpul NU se
// citește, iar PV-ul iese „de verificat” cu motivul „text în afara formei: <restul>”. Nu se caută „cea mai bună potrivire”
// în text liber și nu se adaugă gărzi pe cazuri: ce nu e în gramatică, nu e sigur (îl verifică inginerul CTC).
// Excepții scrise în gramatică (nu „reparații”): punctele formularului din jurul numărului PV și punctul final al rubricii.
const T = String.raw
// („…” = trei puncte în gramatică, nu punctul final al rubricii: „TRONSON 2…” e în afara formei)
const normRubrica = s => spatii(normalizeazaText(String(s ?? '').replace(/…/g, '...')))
const restInAfara = (n, poz) => `text în afara formei: ${fragment(n.slice(poz), 50) || '(nimic)'}`

// km în „Elemente de identificare”: „km1+584”, „km 0 + 834”, zecimale opționale (1–3 cifre). Metrii = EXACT 3 cifre
// („km1+50”, „km36+8487” = în afara formei). Valoarea o dă helperul existent `kmInMm` (L17).
const KM = g => T`KM ?(?<${g}a>0|[1-9]\d{0,2}) ?\+ ?(?<${g}b>\d{3})(?:[.,](?<${g}c>\d{0,2}[1-9]))?`
// un segment: interval „[între] km a – km b” (liniuță sau „÷”) SAU punct „[la] km a”; segmentele se leagă prin „și”, „;”, „,”
const RX_SEGMENT_KM = new RegExp(T`(?:(?:INTRE )?${KM('x')} ?[-÷] ?${KM('y')}|(?:LA )?${KM('p')})`, 'y')
const RX_LEGATURA_KM = / SI | ?; ?|, /y

/**
 * Localizarea scrisă → { tip: 'interval'|'punct'|'ca_in_document', segmente: [{de_la_m, pana_la_m, inversat?}|{km_m}], brut }
 * sau { lipsa } / { ilizibil, motiv }. Gramatica: SEGMENT ( („ și ” | „;” | „, ”) SEGMENT )* [punct final], tot textul.
 * `limite` = { de_la_m, pana_la_m } ale tronsonului (opțional): capetele exacte → „ca_in_document”; km în afara lor →
 * motiv separat (`in_afara`), segmentele rămân cum sunt scrise.
 */
export function citesteLocalizare(brut, limite = null) {
  const b = spatii(brut)
  const n = normRubrica(b)
  if (!n || /^[.\s]*$/.test(n)) return { lipsa: true, brut: b }
  const segmente = []
  let poz = 0, dupaSegment = 0
  for (;;) {
    RX_SEGMENT_KM.lastIndex = poz
    const m = RX_SEGMENT_KM.exec(n)
    if (!m) break
    const g = m.groups
    const mm = p => kmInMm(`${g[p + 'a']}+${g[p + 'b']}${g[p + 'c'] !== undefined ? '.' + g[p + 'c'] : ''}`)
    const vals = (g.pa !== undefined ? [mm('p')] : [mm('x'), mm('y')])
    if (vals.some(x => !Number.isFinite(x))) return { ilizibil: true, motiv: `km ilizibil: ${fragment(m[0], 40)}`, brut: b }
    const v = vals.map(x => x / 1000)
    if (v.length === 1) segmente.push({ km_m: v[0] })
    else segmente.push(v[0] <= v[1] ? { de_la_m: v[0], pana_la_m: v[1] } : { de_la_m: v[1], pana_la_m: v[0], inversat: true })
    poz = dupaSegment = m.index + m[0].length
    RX_LEGATURA_KM.lastIndex = poz
    const s = RX_LEGATURA_KM.exec(n)
    if (!s) break
    poz += s[0].length
  }
  // după ultimul segment citit poate urma doar punctul final al rubricii
  const rest = n.slice(dupaSegment)
  if (!segmente.length || (rest !== '' && rest !== '.')) return { ilizibil: true, motiv: restInAfara(n, segmente.length ? dupaSegment : 0), brut: b }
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

/** Tronsonul din calea fișierului (dosarul „TRONSON n”). */
export function tronsonDinCale(cale) {
  const m = /(?:^|[\\/])TRONSON\s*(\d{1,2})(?:[\\/]|$)/i.exec(String(cale ?? ''))
  return m ? `T${Number(m[1])}` : null
}

// ── gramatica rubricii „Faza din lucrare supusă verificării” ──────────────────
// Din rubrica fazei se citesc: tronsonul, subtraversarea (TA / TD / THC + număr sau CF), intervalul de suduri, numărul de
// suduri / curbe, lungimile și obiectul (curățare / izolare). Rubrica are, pe fiecare fază din catalog, o listă ÎNCHISĂ de
// forme (scrise după formularele reale); valorile vin doar din grupurile formei care a consumat TOT textul:
//   FAZA := DESCRIERE [ SEP „TRONSON” n ] [ „.” ]
// Piesele (fiecare cu forma ei exactă, fără variante „apropiate”):
const CUV = T`(?!TRONSON\b|KM\b|SI\b|DRUM\b)[A-Z]{2,}`                    // un cuvânt dintr-un nume (≥ 2 litere)
const DN = T`DN\d{3}`
const SPEC = T`\(\d{3} X \d{1,2}\.\d{1,2} MM(?:, L\d{3}NE)?\)`           // „(610 x 7.10 mm, L360NE)”
const LUNG = g => T`L= ?(?<${g}>(?:0|[1-9]\d{0,4})(?:[.,]\d?[1-9])?) ?M`              // „L= 561m”, „L= 97.6m”, „L= 475,8m”, „L= 972 m”
const NR_BUC = g => T`(?: - | -|- )(?<${g}>[1-9]\d{0,3}) ?BUC`             // „– 84 buc”, „– 37buc”, „L360NE -2 buc”, „sudurilor– 32buc” (liniuța lipită de AMBELE părți, „X-2”, nu)
const INTERVAL = T`(?: - | )TR(?<i1>[1-9]\d?) S(?<s1>[1-9]\d{0,3}) ÷ TR(?<i2>[1-9]\d?) S(?<s2>[1-9]\d{0,3})`   // „TR1 S1 ÷ TR1 S108”
const COD_ST = T`(?<stc>THC|TA|TD) ?(?<stn>[1-9]\d{0,2})`
const APA = T`PR?\. ${CUV}(?: ${CUV})*`                                   // „P. Husnita”, „Pr. Zegaia”, „P. Cosustea Mica”
// subtraversarea: drum („drum TD6 DC16”, „drum TD4 DJ 607A”), cod + nume de apă / „DE”, nume de apă + cod, cale ferată
const SUBTR = [
  T`DRUM ${COD_ST} D[CJN](?: ?\d{1,4}[A-Z]?)?`,
  T`${COD_ST}(?:(?: -)? ${APA}| DE)?`,
  T`PR?\. ${CUV} ${COD_ST}`,          // numele ÎNAINTEA codului: un singur cuvânt („Pr. Zegaia TA1”), ca un cuvânt în plus lângă cod să nu treacă drept nume
  T`(?<cf>CF) (?:${CUV}[ /])*${CUV}(?:, VARIANTA \d{1,2}(?: ${CUV})+)?(?:, LA KM \d{1,3}\+ ?\d{3})?`,
]
const SUBTRAV = T`SUBTRAVERSAREA? {S}`
const SUDURI = T`DIN ZONA SUDURILOR(?<tub> TUBULUI DE PROTECTIE ${DN})?(?:${INTERVAL})?(?:${NR_BUC('ns')})?`
const PENTRU_CURBE = T`PENTRU MONTAREA CONDUCTEI SI CURBELOR CARE FORMEAZA ${SUBTRAV}`
const INTRODUCERE = T`INTRODUCERE TEAVA ${DN} ${SPEC} PROTEJATA MECANIC, ${LUNG('l1')} PRIN TUBUL DE PROTECTIE ${DN}, ${LUNG('l2')} IZOLAT SI PROTEJAT MECANIC`
// (o formă cu subtraversare opțională se scrie ca DOUĂ forme — fără / cu {S} — altfel textul fără subtraversare s-ar potrivi
// cu fiecare variantă a lui {S} și ar ieși „mai multe forme posibile”)
export const GRAMATICA_FAZE = {
  CULOAR: [T`REALIZAREA CULOARULUI DE LUCRU CU DECOPERTAREA STRATULUI VEGETAL PENTRU MONTAJUL CONDUCTEI DE TRANSPORT GAZE NATURALE CU DIAMETRUL ${DN}`],
  MONTAJ_FIR: [T`MONTARE TEAVA ${DN} ${SPEC} PROTEJATA (?:ANTICOROZIV|MECANIC), ${LUNG('l1')} PE CULOAR DE LUCRU(?:${NR_BUC('ns')} SUDURI)?`],
  SUBTR_MONTAJ: [T`MONTARE TEAVA ${DN} ${SPEC} PROTEJATA (?:ANTICOROZIV|MECANIC), ${LUNG('l1')}`],
  LANSARE: [T`LANSARE TEAVA ${DN} ${SPEC} PROTEJATA ANTICOROZIV, ${LUNG('l1')}(?: PE CULOAR DE LUCRU)?`],
  MONTAJ_CURBA: [T`MONTARE CURBA CMF Ø\d{3} X \d{1,2}\.\d{1,2} MM L\d{3}NE${NR_BUC('nc')}`],
  CURATARE_SUDURI: [T`CURATARE SUPRAFETE METALICE ${SUDURI}`],
  IZOLARE_SUDURI: [T`IZOLARE PORTIUNI DE CONDUCTA(?: ${DN} ${SPEC})? ${SUDURI}`],
  SANT: [
    T`EXECUTIE SANT CONDUCTA`,
    T`EXECUTIE SANT CONDUCTA ${PENTRU_CURBE}`,
    T`EXECUTIE SANT CONDUCTA PENTRU MONTAREA TUBULUI DE PROTECTIE ${DN} SI A CONDUCTEI ${DN} CARE FORMEAZA ${SUBTRAV}`,
  ],
  PAT: [T`EXECUTIE PAT DIN PAMANT MARUNTIT`, T`EXECUTIE PAT DIN PAMANT MARUNTIT LA SANT CONDUCTA ${PENTRU_CURBE}`],
  ASTUPARE: [
    T`ASTUPAT(?: SI COMPACTAT)? SANT CONDUCTA`,
    T`ASTUPAT SANT CONDUCTA(?: LA SANT CONDUCTA)? ${PENTRU_CURBE}`,
    T`ASTUPAT SANT CONDUCTA LA ${SUBTRAV}`,
  ],
  REDARE_TEREN: [T`(?:READUCERE|REDARE) TEREN LA STAREA INITIALA`],
  SUBTR_GROPI_POZITIE: [T`EXECUTIE GROPI DE POZITIE LA ${SUBTRAV}`],
  SUBTR_MONTAJ_TUB: [T`MONTARE TUB DE PROTECTIE ${DN}, ${LUNG('l1')} PENTRU ${SUBTRAV}`],
  SUBTR_INTRODUCERE: [INTRODUCERE, T`${INTRODUCERE} ${SUBTRAV}`],
}
// coada: tronsonul („– TRONSON 5”, „-TRONSON 10”, „ TRONSON 2”) și punctul final al rubricii
const COADA = T`(?:(?: ?- ?| )TRONSON (?<tr>[1-9]\d?))?\.?`
// Pentru MOTIV (nu pentru citire): cel mai lung început al textului care urmează forma, cuvânt cu cuvânt. Forma se taie la
// spațiile de pe nivelul de sus (nu în paranteze / clase, nu înaintea unui cuantificator) și se pune în lanț opțional
// „a(?: b(?: c)?)?”, ca restul raportat să înceapă exact unde textul iese din formă.
function lantPrefix(src) {
  const bucati = []
  let ad = 0, clasa = false, start = 0
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (c === '\\') { i++; continue }
    if (clasa) { if (c === ']') clasa = false; continue }
    if (c === '[') clasa = true
    else if (c === '(') ad++
    else if (c === ')') ad--
    else if (c === ' ' && ad === 0 && !/[?*+{]/.test(src[i + 1] ?? '')) { bucati.push(src.slice(start, i)); start = i + 1 }
  }
  bucati.push(src.slice(start))
  return bucati.reduceRight((acc, b, k) => (k === 0 ? `(?:${b}${acc})` : `(?: ${b}${acc})?`), '')
}
// formele complete (o formă cu {S} se desface în câte una pe fiecare formă de subtraversare), compilate o singură dată
export const compileazaGramatica = gramatica => Object.fromEntries(Object.entries(gramatica).map(([cod, forme]) => [cod,
  forme.flatMap(f => (f.includes('{S}') ? SUBTR.map(s => f.replace('{S}', s)) : [f]))
    .map(f => ({ complet: new RegExp(T`^(?:${f})${COADA}$`, 'u'), inceput: new RegExp(T`^${lantPrefix(f)}`, 'u') }))]))
const FORME_FAZE = compileazaGramatica(GRAMATICA_FAZE)

/**
 * Rubrica fazei, citită pe gramatica fazei `cod` (din `clasificaFaza`) →
 * { tronson, subtraversare, obiect, cantitati } dacă TOT textul are exact o formă din gramatică, altfel { motiv }.
 * `cantitati`: { lungimi_m?, n_suduri?, nr_curbe?, intervale_suduri_brut? } — doar ce scrie forma.
 * `forme` (doar pentru teste): o gramatică compilată cu `compileazaGramatica`.
 */
export function citesteFaza(text, cod, formeFaze = FORME_FAZE) {
  const n = normRubrica(text)
  const forme = formeFaze[cod]
  if (!forme) return { motiv: `faza ${cod ?? '?'} nu are gramatică` }
  const potriviri = forme.map(f => f.complet.exec(n)).filter(Boolean)
  if (potriviri.length !== 1) {
    if (potriviri.length > 1) return { motiv: `${potriviri.length} forme posibile pentru același text` }
    // restul: ce rămâne după cel mai lung început care are forma (doar pentru motiv; nu se citește nimic din el)
    const consumat = Math.max(0, ...forme.map(f => f.inceput.exec(n)?.[0].length ?? 0))
    return { motiv: restInAfara(n, consumat) }
  }
  const g = potriviri[0].groups || {}
  const cantitati = {}
  const lungimi = [g.l1, g.l2].filter(x => x !== undefined).map(x => parseNumar(x))
  if (lungimi.some(x => !Number.isFinite(x))) return { motiv: `lungime ilizibilă: ${[g.l1, g.l2].filter(Boolean).join(' / ')}` }
  if (lungimi.length) cantitati.lungimi_m = lungimi
  if (g.ns !== undefined) cantitati.n_suduri = Number(g.ns)
  if (g.nc !== undefined) cantitati.nr_curbe = Number(g.nc)
  if (g.i1 !== undefined) cantitati.intervale_suduri_brut = [`TR${g.i1} S${g.s1} ÷ TR${g.i2} S${g.s2}`]
  const subtraversare = g.cf ? 'CF' : g.stc ? `${g.stc}${Number(g.stn)}` : null
  // obiectul verificat la curățare / izolare: tubul de protecție doar când e scris; „izolare porțiuni de conductă … sudurilor
  // tubului de protecție” pomenește amândouă → nescris fără echivoc
  let obiect = null
  if (cod === 'CURATARE_SUDURI') obiect = g.tub ? 'tub_protectie' : null
  else if (cod === 'IZOLARE_SUDURI') obiect = g.tub ? null : 'conducta'
  return { tronson: g.tr !== undefined ? `T${Number(g.tr)}` : null, subtraversare, obiect, cantitati }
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
  // DOCX: text ascuns / modificări urmărite în PV (sau un stil care ascunde text): ce citim poate să nu fie ce se vede în act
  const suspecte = []
  for (let i = bloc.start; i < bloc.sfarsit; i++) if (ctx.suspecte?.has(i)) suspecte.push(i)
  if (suspecte.length) motive.push(motiv('text_ascuns_sau_modificari', `paragrafele ${suspecte.join(', ')}`))
  if (ctx.stil_ascuns) motive.push(motiv('text_ascuns_sau_modificari', 'un stil al documentului ascunde text'))
  // DOCX: un element pe care cititorul nu îl recunoaște nu se pierde tăcut — PV-ul iese de verificat, cu elementul și paragraful
  for (let i = bloc.start; i < bloc.sfarsit; i++) {
    const semne = ctx.nerecunoscute?.get(i)
    if (semne) motive.push(motiv('semn_nerecunoscut', `semn nerecunoscut în fișier: ${semne.join(', ')} (paragraful ${i})`))
  }
  for (const s of ctx.semne_document || []) motive.push(motiv('semn_nerecunoscut', `semn nerecunoscut în fișier: ${s}`))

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
  // (tot textul de după eticheta exactă intră în gramatică; un „:” în plus — „verificării : : …” — rămâne și scoate faza din formă)
  const fazaText = campuri.faza !== undefined ? spatii(campuri.faza) : null
  let faza = null, tronson = null, tronsonText = null, formaFaza = false, subtraversare = null, obiect = null, cantitati = {}
  if (fazaText === null) motive.push(motiv('faza_negasita'))
  else {
    const f = clasificaFaza(fazaText)
    faza = { cod: f.cod, text: fazaText }
    if (!f.cod) motive.push(motiv('faza_' + (f.motiv.startsWith('ambigu') ? 'ambigua' : 'nerecunoscuta'), fragment(fazaText, 80)))
    else {
      // tronsonul, subtraversarea, obiectul și cantitățile vin DOAR dintr-o formă completă a rubricii (gramatica fazei);
      // altfel nu se citește nimic din text (nicio „cea mai bună potrivire”) și PV-ul e de verificat
      const g = citesteFaza(fazaText, f.cod)
      if (g.motiv) motive.push(motiv('faza_in_afara_formei', g.motiv))
      else {
        formaFaza = true
        tronsonText = g.tronson
        if (g.subtraversare) subtraversare = { cod: g.subtraversare, sursa: 'text' }
        obiect = g.obiect
        cantitati = g.cantitati
      }
    }
  }
  // textul (citit în formă completă) scrie tronsonul: el decide (contra dosarului = fără tronson, cu motiv); altfel: dosarul
  // (sursa „dosar” — folderul „TRONSON n”, nu o citire din text). Dacă faza NU are forma completă dar pomenește un tronson,
  // nu se poate dovedi că textul nu contrazice dosarul → fără tronson (nici din dosar), cu motiv.
  const tronsonNecitit = fazaText !== null && !formaFaza && /TRONSON/.test(normalizeazaText(fazaText))
  if (tronsonText && ctx.tronson_cale && tronsonText !== ctx.tronson_cale) motive.push(motiv('tronson_contradictoriu', `text ${tronsonText}, dosar ${ctx.tronson_cale}`))
  else if (tronsonNecitit) motive.push(motiv('tronson_necitit', `faza pomenește un tronson în afara formei${ctx.tronson_cale ? `; dosarul: ${ctx.tronson_cale}` : ''}`))
  else if (tronsonText) tronson = { cod: tronsonText, sursa: 'text' }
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
  const ctx = { paragrafe, tronson_cale, roluri_subsol, limite_tronsoane: info.limite_tronsoane || null, continuare: !!info.continuare, pagini: info.pagini || null,
    suspecte: new Set(info.suspecte || []), stil_ascuns: !!info.stil_ascuns,
    nerecunoscute: new Map(info.nerecunoscute || []), semne_document: info.semne_document || [] }
  const pv = pvla.map((b, k) => ({ nr_ordine: k + 1, ...citesteBloc(b, ctx) }))
  deduceSubtraversari(pv)
  const incertitudini = []
  if (numitor.pvla !== pvla.length) incertitudini.push(motiv('numitor_diferit', `titluri „ce devin ascunse”: ${numitor.pvla}, PV-uri împărțite: ${pvla.length}`))
  if (inainte.length) incertitudini.push(motiv('text_inaintea_primului_pv', `${inainte.length} paragrafe`))
  if (info.pagini_fara_text?.length) incertitudini.push(motiv('pagini_fara_text', info.pagini_fara_text.join(', ')))
  const necitite = pv.filter(p => p.stare === 'necitit').length
  if (pv.length && necitite * 2 >= pv.length) incertitudini.push(motiv('text_necitibil', `${necitite} din ${pv.length} PV-uri fără rubrici citibile (strat de text OCR slab?): de citit manual`))
  // ce nu s-a putut citi în tot documentul: și un fișier în care nu s-a găsit niciun PV iese „citit incomplet”, nu „fără PVLA”
  for (const s of info.semne_document || []) incertitudini.push(motiv('semn_nerecunoscut', `semn nerecunoscut în fișier: ${s}`))
  const sursa = {
    cale: info.cale ?? null, nume: info.nume ?? null, sha256: info.sha256 ?? null, tip_sursa: info.tip_sursa ?? null,
    tronson_dosar: tronson_cale, roluri_subsol,
    numitor_pvla: numitor.pvla, pv_gasite: pvla.length,
    alte_documente: blocuri.filter(b => b.tip === 'alt').map(b => ({ paragraf: b.start, titlu: b.titlu })),
    total_pagini: info.total_pagini ?? null, pagini_fara_text: info.pagini_fara_text ?? [],
    incertitudini,
    stare: pvla.length || info.semne_document?.length ? (incertitudini.length ? 'citit_incomplet' : 'citit') : 'fara_pvla',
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
