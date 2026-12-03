// ═══════════════════════════════════════════════════════════════════════════
// pvlaDocx.js — generatorul DOCX al PV-ului de lucrări ascunse pe formularul real (CTC S4c; docs/ctc/S4_PVLA.md §3)
// Funcție PURĂ „șablon + date → DOCX”: fără rețea, fără BD, fără dată curentă. Merge în browser și în Node (JSZip +
// WebCrypto, deja în proiect; nicio librărie nouă). Unealta locală: scripts/ctc/pvla_docx/genereaza.mjs.
//
// Șablonul = formularul real, cu câmpuri {{…}} (spec §3.1; pregătit din formular de scripts/ctc/pvla_docx/sablon.mjs):
//  • corpul documentului = UN PV; se repetă pe pagini (salt de pagină) pentru fiecare PV din fișier;
//  • câmpurile corpului: CAMPURI_CORP; subsolul: <rol>.nume / <rol>.prenume pentru ROLURI_SUBSOL;
//  • varianta cu 5 roluri are și proiectant.nume / proiectant.prenume (locul condiționat, spec §1.1).
// Reguli:
//  • determinist: același șablon + aceleași date = aceiași octeți = același sha256 (intrări zip cu dată fixă, fără dată
//    curentă în proprietăți, ordine stabilă);
//  • TIPĂRIT (ciorna: false) = strict: orice câmp al șablonului trebuie să aibă exact o formă admisă (valoare / text_act /
//    necompletat_formular); câmp lipsă, câmp în plus sau câmp necunoscut = eroare, nimic generat; fără galben;
//  • CIORNĂ (ciorna: true): un câmp lipsă apare „[necunoscut]” pe galben (nu spațiu gol tăcut), valorile deduse pe galben,
//    plus rândul de avertizare de la început;
//  • în document nu apare nimic despre unelte sau despre cine l-a pregătit: autorul și „modificat de” = firma, fără
//    comentarii, fără câmpuri ascunse, fără proprietăți personalizate; o mențiune interzisă = eroare.
// ═══════════════════════════════════════════════════════════════════════════

import JSZip from 'jszip'
import { codeazaTextXml } from './pvlaXmlText.js'
import { textDinXml } from './pvlaXmlCitire.js'

export const GENERATOR_PVLA_VERSIUNE = 'pvla-docx-v1'
export const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const CAMPURI_CORP = ['nr', 'data', 'faza', 'identificare', 'proiect_nr', 'planse', 'dispozitie_nr', 'dispozitie_data', 'concluzii', 'se_poate_trece_la']
export const ROLURI_SUBSOL = ['ctc', 'sef_santier', 'diriginte', 'rte']
export const ROL_CONDITIONAT = 'proiectant'
export const PARTICIPARI_PROIECTANT = ['a_participat', 'absent_sondaj', 'nu_se_aplica', 'necunoscut']
export const TEXT_NECUNOSCUT = '[necunoscut]'
export const TEXT_NECOMPLETAT = '…………….'   // punctele formularului (rubrică lăsată necompletată, ca în actul original)
export const TEXT_PROIECTANT_ABSENT = { nume: 'nu a participat', prenume: 'control prin sondaj, conform programului de control' }
export const AVERTIZARE_CIORNA = 'CIORNĂ – de verificat de CTC; se șterge la tipărire'
export const FORME = ['valoare', 'text_act', 'necompletat_formular']

const DATA_FIXA_ZIP = new Date(Date.UTC(2026, 0, 1, 0, 0, 0))
const OPT_ZIP = { date: DATA_FIXA_ZIP, createFolders: false }
const RX_CAMP = /\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g
const RX_PARAGRAF = /<w:p(?:\s[^>]*)?>(?:(?!<w:p[\s>])[\s\S])*?<\/w:p>/g
const RX_WT = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>/g
const RX_RUN = /<w:r(?:\s[^>]*)?>(?:(?!<w:r[\s>])[\s\S])*?<\/w:r>/g

// mențiuni care nu au voie în documentul generat (spec §3.2; regula „fără AI în ce ajunge la oameni”)
const INTERZISE = [
  /\b(?:claude|anthropic|rocky|chatgpt|openai|gemini|copilot|codex|jakarinos|ollama)\b/i,
  /\bAI\b/, /\bERP\b/, /generat\s+automat/i, /preg[aă]tit\s+de/i, /paw-data/i, /\bintelig\w*\s+artificial/i,
]

// orice element de text ascuns (<w:vanish/>, <w:vanish></w:vanish>, <w:vanish w:val="1"/>, <w:specVanish/>), cu excepția celor
// dezactivate explicit (w:val="false" / "0" / "off")
const TEXT_ASCUNS = /<w:(?:vanish|specVanish)\b(?![^>]*\bw:val="(?:false|0|off)")[^>]*>/

// Scrierea textului: codarea într-un singur pas (src/ctc/pvlaXmlText.js); un caracter care nu poate exista în Word = EroareDate
// (nimic generat). Citirea textului din șablon: analizorul XML real (src/ctc/pvlaXmlCitire.js), ca la cititorul PV-urilor;
// o referință invalidă sau alt marcaj în interiorul unui <w:t> = EroareSablon (nu se ghicește ce voia să scrie).
export const escapeXml = s => {
  try { return codeazaTextXml(s) } catch (e) { if (e instanceof RangeError) throw new EroareDate(e.message); throw e }
}
const unescapeXml = s => {
  // „<” scris direct în interiorul unui <w:t> = alt marcaj (CDATA, comentariu, element), nu text: nu se reinterpretează
  if (String(s ?? '').includes('<')) throw new EroareSablon('Șablonul are marcaj XML în interiorul unui text (<w:t>)')
  try { return textDinXml(s, 'textul unui <w:t> din șablon') } catch (e) { throw new EroareSablon(`Șablonul are text XML invalid: ${e.message}`) }
}

const textParagraf = p => { let t = ''; for (const m of p.matchAll(RX_WT)) t += unescapeXml(m[1] ?? ''); return t }
const textVizibil = xml => [...String(xml).matchAll(RX_PARAGRAF)].map(m => textParagraf(m[0])).join('\n')
const campuriInText = t => [...String(t).matchAll(RX_CAMP)].map(m => m[1])

export class EroareSablon extends Error { constructor(m) { super(m); this.name = 'EroareSablon' } }
export class EroareDate extends Error { constructor(m) { super(m); this.name = 'EroareDate' } }

// ── șablonul ────────────────────────────────────────────────────────────────
function campuriInWt(xml) {
  const r = []
  for (const m of xml.matchAll(RX_WT)) for (const c of campuriInText(unescapeXml(m[1] ?? ''))) r.push(c)
  return r
}

/** Corpul documentului: { inainte (până la <w:body>), corp (un PV), sectiune (<w:sectPr> final), dupa }. */
function imparteDocument(xml) {
  const b = /<w:body>/.exec(xml)
  const e = xml.lastIndexOf('</w:body>')
  if (!b || e < 0) throw new EroareSablon('Șablonul nu are corp de document (<w:body>)')
  const continut = xml.slice(b.index + b[0].length, e)
  const s = continut.lastIndexOf('<w:sectPr')
  if (s < 0 || !/<\/w:sectPr>\s*$/.test(continut)) throw new EroareSablon('Șablonul nu are secțiunea finală (<w:sectPr>) la sfârșitul corpului')
  const corp = continut.slice(0, s)
  if (/<w:sectPr[\s/>]/.test(corp)) throw new EroareSablon('Șablonul are mai multe secțiuni; corpul unui PV trebuie să fie o singură secțiune')
  return { inainte: xml.slice(0, b.index + b[0].length), corp, sectiune: continut.slice(s), dupa: xml.slice(e) }
}

/**
 * Verifică șablonul (la încărcare și la fiecare generare) și întoarce ce câmpuri are.
 * Refuză: comentarii, modificări urmărite, text ascuns, evidențieri (galben), câmpuri rupte între run-uri, câmpuri
 * necunoscute, secțiuni multiple, mențiuni interzise. Întoarce { corp: [câmpuri], subsol: [câmpuri], cu_proiectant }.
 */
export async function analizeazaSablon(sablon) {
  const zip = await JSZip.loadAsync(sablon, { createFolders: false })
  return analizeazaZip(zip)
}

async function analizeazaZip(zip) {
  const docF = zip.file('word/document.xml')
  if (!docF) throw new EroareSablon('Fișierul nu e DOCX (lipsește word/document.xml)')
  if (zip.file('word/comments.xml')) throw new EroareSablon('Șablonul are comentarii: se scot înainte de aprobare')
  const doc = await docF.async('string')
  // text ascuns și prin stiluri (un stil cu „ascuns” aplicat unui paragraf / run)
  const stiluri = zip.file('word/styles.xml') ? await zip.file('word/styles.xml').async('string') : ''
  if (TEXT_ASCUNS.test(stiluri)) throw new EroareSablon('Șablonul are un stil cu text ascuns (word/styles.xml)')
  const parti = Object.keys(zip.files).filter(p => /^word\/(header|footer)\d*\.xml$/.test(p)).sort()
  const xmlParti = { 'word/document.xml': doc }
  for (const p of parti) xmlParti[p] = await zip.file(p).async('string')
  for (const [p, x] of Object.entries(xmlParti)) {
    if (/<w:(?:ins|del|moveFrom|moveTo)[\s>]/.test(x)) throw new EroareSablon(`Șablonul are modificări urmărite (${p}): se acceptă sau se resping înainte`)
    if (/<w:commentRangeStart[\s/>]|<w:commentReference[\s/>]/.test(x)) throw new EroareSablon(`Șablonul are comentarii (${p})`)
    if (TEXT_ASCUNS.test(x)) throw new EroareSablon(`Șablonul are text ascuns (${p})`)
    if (/<w:highlight[\s/>]/.test(x)) throw new EroareSablon(`Șablonul are text evidențiat (${p}): documentul tipărit nu are galben`)
    // fiecare câmp {{…}} trebuie să stea întreg într-un singur <w:t> (altfel nu se poate înlocui fără să strice formatarea)
    const vizibile = campuriInText(textVizibil(x))
    const intregi = campuriInWt(x)
    if (vizibile.length !== intregi.length) throw new EroareSablon(`Șablonul are câmpuri {{…}} rupte între bucăți de text (${p}): rescrieți câmpul dintr-o bucată`)
    // acolade duble care nu formează un câmp valid ({{ camp-gresit }}, „{{” rătăcit) ar rămâne literal în document
    if (/\{\{|\}\}/.test(textVizibil(x).replace(RX_CAMP, ''))) throw new EroareSablon(`Șablonul are acolade {{ }} care nu formează un câmp valid (${p})`)
    for (const rx of INTERZISE) if (rx.test(textVizibil(x).replace(RX_CAMP, ''))) throw new EroareSablon(`Șablonul conține o mențiune nepermisă (${p})`)
  }
  const { corp } = imparteDocument(doc)
  const inAfaraCorpului = doc.replace(corp, '')
  if (campuriInWt(inAfaraCorpului).length) throw new EroareSablon('Câmpurile {{…}} pot sta doar în corpul PV-ului și în antet / subsol')
  const campCorp = campuriInWt(corp)
  const campSubsol = parti.flatMap(p => campuriInWt(xmlParti[p]))
  const roluriPermise = new Set([...ROLURI_SUBSOL, ROL_CONDITIONAT].flatMap(r => [`${r}.nume`, `${r}.prenume`]))
  for (const c of campCorp) if (!CAMPURI_CORP.includes(c)) throw new EroareSablon(`Câmp necunoscut în corp: {{${c}}}`)
  for (const c of campSubsol) if (!roluriPermise.has(c)) throw new EroareSablon(`Câmp necunoscut în antet / subsol: {{${c}}}`)
  const unic = l => [...new Set(l)]
  const cuProiectant = campSubsol.some(c => c.startsWith(`${ROL_CONDITIONAT}.`))
  if (cuProiectant && !(campSubsol.includes(`${ROL_CONDITIONAT}.nume`) && campSubsol.includes(`${ROL_CONDITIONAT}.prenume`))) {
    throw new EroareSablon('Locul proiectantului trebuie să aibă ambele câmpuri: {{proiectant.nume}} și {{proiectant.prenume}}')
  }
  return { corp: unic(campCorp), subsol: unic(campSubsol), cu_proiectant: cuProiectant }
}

// ── valorile ────────────────────────────────────────────────────────────────
/**
 * Valoarea unui câmp, în forma finală. Intrare: text (= valoare) | { forma: 'valoare'|'text_act', text, dedus? } |
 * { forma: 'necompletat_formular' } | null / undefined (lipsă).
 * Tipărit: lipsa = eroare; „dedus” nu are efect. Ciornă: lipsa → „[necunoscut]” pe galben; dedus → pe galben.
 */
export function redaCamp(v, { ciorna = false, eticheta = 'câmp' } = {}) {
  let forma, text, dedus = false
  if (v === null || v === undefined) {
    if (!ciorna) throw new EroareDate(`Lipsește ${eticheta}`)
    return { forma: 'lipsa', text: TEXT_NECUNOSCUT, galben: true }
  }
  if (typeof v === 'string' || typeof v === 'number') { forma = 'valoare'; text = String(v) }
  else if (typeof v === 'object' && !Array.isArray(v)) {
    forma = v.forma; dedus = v.dedus === true
    if (!FORME.includes(forma)) throw new EroareDate(`Formă necunoscută pentru ${eticheta}: ${forma}`)
    if (forma === 'necompletat_formular') {
      if (v.text !== undefined && v.text !== null) throw new EroareDate(`${eticheta}: „necompletat_formular” nu are text`)
      text = TEXT_NECOMPLETAT
    } else {
      if (typeof v.text !== 'string') throw new EroareDate(`${eticheta}: lipsește textul`)
      text = v.text
    }
  } else throw new EroareDate(`Valoare nepermisă pentru ${eticheta}`)
  if (forma !== 'necompletat_formular' && !text.trim()) {
    if (!ciorna) throw new EroareDate(`${eticheta} e gol (o rubrică goală se dă explicit ca „necompletat_formular”)`)
    return { forma: 'lipsa', text: TEXT_NECUNOSCUT, galben: true }
  }
  return { forma, text, galben: ciorna && dedus }
}

/** Numele unui rol din subsol → { nume, prenume } redate (proiectantul după participare). */
function redaSemnatari(semnatari, cuProiectant, { ciorna }) {
  const r = {}
  const s = semnatari || {}
  for (const rol of ROLURI_SUBSOL) {
    const x = s[rol]
    r[`${rol}.nume`] = redaCamp(x ? x.nume : null, { ciorna, eticheta: `numele (${rol})` })
    r[`${rol}.prenume`] = redaCamp(x ? x.prenume : null, { ciorna, eticheta: `prenumele (${rol})` })
  }
  const p = s[ROL_CONDITIONAT] || { participare: 'nu_se_aplica' }
  if (!PARTICIPARI_PROIECTANT.includes(p.participare)) throw new EroareDate(`Participarea proiectantului necunoscută: ${p.participare}`)
  if (!cuProiectant) {
    if (p.participare !== 'nu_se_aplica') throw new EroareDate('Faza cere locul proiectantului: folosiți șablonul cu 5 roluri')
    return r
  }
  if (p.participare === 'nu_se_aplica') throw new EroareDate('Șablon cu 5 roluri pentru o fază fără proiectant: folosiți șablonul cu 4 roluri')
  if (p.participare === 'a_participat') {
    r[`${ROL_CONDITIONAT}.nume`] = redaCamp(p.nume, { ciorna, eticheta: 'numele (proiectant)' })
    r[`${ROL_CONDITIONAT}.prenume`] = redaCamp(p.prenume, { ciorna, eticheta: 'prenumele (proiectant)' })
  } else if (p.participare === 'absent_sondaj') {
    r[`${ROL_CONDITIONAT}.nume`] = { forma: 'valoare', text: TEXT_PROIECTANT_ABSENT.nume, galben: false }
    r[`${ROL_CONDITIONAT}.prenume`] = { forma: 'valoare', text: TEXT_PROIECTANT_ABSENT.prenume, galben: false }
  } else {
    if (!ciorna) throw new EroareDate('Participarea proiectantului e necunoscută: se decide înainte de tipărire')
    r[`${ROL_CONDITIONAT}.nume`] = { forma: 'lipsa', text: TEXT_NECUNOSCUT, galben: true }
    r[`${ROL_CONDITIONAT}.prenume`] = { forma: 'lipsa', text: TEXT_NECUNOSCUT, galben: true }
  }
  return r
}

/** Cheia semnatarilor (un fișier = aceiași semnatari pe toate paginile, spec §3.1). */
export function cheieSemnatari(semnatari) {
  const s = semnatari || {}
  const parti = [...ROLURI_SUBSOL, ROL_CONDITIONAT].map(rol => {
    const x = s[rol] || {}
    return [rol, x.participare ?? null, x.nume ?? null, x.prenume ?? null]
  })
  return JSON.stringify(parti)
}

/** PV-urile unui pachet → grupuri consecutive cu aceiași semnatari (câte un fișier pe grup). Ordinea se păstrează. */
export function grupeazaPeFisiere(pvuri) {
  const g = []
  for (const pv of pvuri || []) {
    const k = cheieSemnatari(pv.semnatari)
    if (g.length && g[g.length - 1].cheie === k) g[g.length - 1].pvuri.push(pv)
    else g.push({ cheie: k, pvuri: [pv] })
  }
  return g.map(x => x.pvuri)
}

// ── completarea XML ─────────────────────────────────────────────────────────
const ORDINE_RPR_DUPA_HIGHLIGHT = ['u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath']
function adaugaGalben(runXml) {
  const hl = '<w:highlight w:val="yellow"/>'
  // <w:rPr/> (gol, scurt) se înlocuiește; altfel ar ieși două <w:rPr> în același run (XML Word invalid)
  if (/<w:rPr\s*\/>/.test(runXml)) return runXml.replace(/<w:rPr\s*\/>/, `<w:rPr>${hl}</w:rPr>`)
  const m = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(runXml)
  if (!m) return runXml.replace(/^(<w:r(?:\s[^>]*)?>)/, `$1<w:rPr>${hl}</w:rPr>`)
  let interior = m[1]
  const rx = new RegExp(`<w:(?:${ORDINE_RPR_DUPA_HIGHLIGHT.join('|')})[\\s/>]`)
  const p = rx.exec(interior)
  interior = p ? interior.slice(0, p.index) + hl + interior.slice(p.index) : interior + hl
  return runXml.slice(0, m.index) + `<w:rPr>${interior}</w:rPr>` + runXml.slice(m.index + m[0].length)
}

const valoareInWt = v => escapeXml(v).split('\n').join('</w:t><w:br/><w:t xml:space="preserve">')

/** Înlocuiește câmpurile dintr-o parte XML. `valori`: nume → { text, galben }. Întoarce XML-ul și câmpurile folosite. */
function completeazaXml(xml, valori, folosite) {
  return xml.replace(RX_RUN, run => {
    if (!run.includes('{{')) return run
    let galben = false
    const nou = run.replace(RX_WT, (m, interior) => {
      if (interior === undefined || !interior.includes('{{')) return m
      const t = unescapeXml(interior).replace(RX_CAMP, (_, nume) => {
        const v = valori[nume]
        if (!v) throw new EroareDate(`Câmp fără valoare: {{${nume}}}`)
        folosite.add(nume)
        if (v.galben) galben = true
        return v.text
      })
      return `<w:t xml:space="preserve">${valoareInWt(t)}</w:t>`
    })
    return galben ? adaugaGalben(nou) : nou
  })
}

// corpul repetat: fără identificatori care s-ar dubla (paraId / textId, semne de carte)
const curataCopie = x => x
  .replace(/\s+w14:(?:paraId|textId)="[^"]*"/g, '')
  .replace(/<w:bookmark(?:Start|End)(?:\s[^>]*)?\/>/g, '')

const PARAGRAF_SALT_PAGINA = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
const paragrafAvertizare = () => `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:bCs/><w:highlight w:val="yellow"/></w:rPr><w:t xml:space="preserve">${escapeXml(AVERTIZARE_CIORNA)}</w:t></w:r></w:p>`

// ── proprietățile fișierului ────────────────────────────────────────────────
const CORE = (titlu, firma) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
  `<dc:title>${escapeXml(titlu)}</dc:title><dc:creator>${escapeXml(firma)}</dc:creator><cp:lastModifiedBy>${escapeXml(firma)}</cp:lastModifiedBy><cp:revision>1</cp:revision></cp:coreProperties>`
const APP = firma => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
  `<Company>${escapeXml(firma)}</Company></Properties>`

/** Proprietățile pachetului (folosit și de unealta care pregătește șablonul): titlu + firmă, fără date, fără părți ascunse. */
export async function curataProprietati(zip, titlu, firma) { return curataPachet(zip, titlu, firma) }

async function curataPachet(zip, titlu, firma) {
  // proprietăți: doar titlul și firma; fără date, fără autor personal, fără proprietăți personalizate
  zip.file('docProps/core.xml', CORE(titlu, firma), OPT_ZIP)
  if (zip.file('docProps/app.xml')) zip.file('docProps/app.xml', APP(firma), OPT_ZIP)
  const scoase = Object.keys(zip.files).filter(p => p === 'docProps/custom.xml' || p.startsWith('customXml/'))
  for (const p of scoase) zip.remove(p)
  const relRad = zip.file('_rels/.rels')
  if (relRad) {
    let r = await relRad.async('string')
    r = r.replace(/<Relationship\b[^>]*Target="\/?docProps\/custom\.xml"[^>]*\/>/g, '')
    if (!/Target="\/?docProps\/core\.xml"/.test(r)) r = r.replace('</Relationships>', '<Relationship Id="rIdPvlaCore" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>')
    zip.file('_rels/.rels', r, OPT_ZIP)
  }
  const relDoc = zip.file('word/_rels/document.xml.rels')
  if (relDoc) zip.file('word/_rels/document.xml.rels', (await relDoc.async('string')).replace(/<Relationship\b[^>]*Target="\.\.\/customXml\/[^"]*"[^>]*\/>/g, ''), OPT_ZIP)
  const ct = zip.file('[Content_Types].xml')
  if (ct) {
    let c = await ct.async('string')
    c = c.replace(/<Override\b[^>]*PartName="\/(?:customXml\/[^"]*|docProps\/custom\.xml)"[^>]*\/>/g, '')
    if (!/PartName="\/docProps\/core\.xml"/.test(c)) c = c.replace('</Types>', '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>')
    zip.file('[Content_Types].xml', c, OPT_ZIP)
  }
  const st = zip.file('word/settings.xml')
  if (st) {
    const s = (await st.async('string')).replace(/<w:attachedTemplate\b[^>]*\/>/g, '').replace(/<w:docVars>[\s\S]*?<\/w:docVars>/g, '')
    zip.file('word/settings.xml', s, OPT_ZIP)
  }
  const relSt = zip.file('word/_rels/settings.xml.rels')
  if (relSt) zip.file('word/_rels/settings.xml.rels', (await relSt.async('string')).replace(/<Relationship\b[^>]*Type="[^"]*\/attachedTemplate"[^>]*\/>/g, ''), OPT_ZIP)
}

async function sha256Hex(u8) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', u8)
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Generează DOCX-ul unui fișier de PV-uri.
 * @param {ArrayBuffer|Uint8Array} sablon  șablonul aprobat (formularul real cu câmpuri {{…}})
 * @param {{ pvuri: Array<{ campuri: Record<string, any>, semnatari: object }>, titlu: string, firma: string }} date
 *   pvuri[].campuri = exact câmpurile corpului din șablon (o cheie în plus = eroare; lipsa cheii = câmp lipsă);
 *   pvuri[].semnatari = { ctc|sef_santier|diriginte|rte: { nume, prenume }, proiectant: { participare, nume?, prenume? } },
 *   aceiași pe tot fișierul (altfel `grupeazaPeFisiere`).
 * @param {{ ciorna?: boolean }} [opt]
 * @returns {Promise<{ octeti: Uint8Array, sha256: string, generator: string, campuri: Array<Record<string, {forma, text}>>,
 *   subsol: Record<string, {forma, text}> }>}
 */
export async function genereazaPvlaDocx(sablon, date, { ciorna = false } = {}) {
  const pvuri = date?.pvuri
  if (!Array.isArray(pvuri) || !pvuri.length) throw new EroareDate('Niciun PV de generat')
  const titlu = String(date.titlu ?? '').trim(), firma = String(date.firma ?? '').trim()
  if (!titlu) throw new EroareDate('Lipsește titlul documentului')
  if (!firma) throw new EroareDate('Lipsește firma (autorul documentului)')
  for (const rx of INTERZISE) if (rx.test(titlu) || rx.test(firma)) throw new EroareDate('Titlul sau firma conțin o mențiune nepermisă')
  const chei = new Set(pvuri.map(p => cheieSemnatari(p.semnatari)))
  if (chei.size > 1) throw new EroareDate('PV-urile au semnatari diferiți: generați câte un fișier pe grup (grupeazaPeFisiere)')

  const zip = await JSZip.loadAsync(sablon, { createFolders: false })
  const info = await analizeazaZip(zip)
  const docXml = await zip.file('word/document.xml').async('string')
  const parti = imparteDocument(docXml)

  // valorile: corpul pe fiecare PV, subsolul o dată
  const campuriRedate = pvuri.map((pv, i) => {
    const c = pv?.campuri || {}
    const extra = Object.keys(c).filter(k => !info.corp.includes(k))
    if (extra.length) throw new EroareDate(`PV ${i + 1}: câmpuri care nu sunt în șablon: ${extra.join(', ')}`)
    const r = {}
    for (const k of info.corp) r[k] = redaCamp(Object.prototype.hasOwnProperty.call(c, k) ? c[k] : undefined, { ciorna, eticheta: `PV ${i + 1}: „${k}”` })
    return r
  })
  const subsol = redaSemnatari(pvuri[0].semnatari, info.cu_proiectant, { ciorna })

  // corpul: un PV pe pagină
  const folosite = new Set()
  const bucati = []
  if (ciorna) bucati.push(paragrafAvertizare())
  campuriRedate.forEach((valori, i) => {
    if (i > 0) bucati.push(PARAGRAF_SALT_PAGINA)
    const f = new Set()
    bucati.push(curataCopie(completeazaXml(parti.corp, valori, f)))
    for (const k of info.corp) if (!f.has(k)) throw new EroareSablon(`Câmpul {{${k}}} nu s-a putut completa`)
    for (const k of f) folosite.add(k)
  })
  const docNou = parti.inainte + bucati.join('') + parti.sectiune + parti.dupa
  zip.file('word/document.xml', docNou, OPT_ZIP)

  // antet / subsol
  const fs_ = new Set()
  for (const p of Object.keys(zip.files).filter(x => /^word\/(header|footer)\d*\.xml$/.test(x)).sort()) {
    const x = await zip.file(p).async('string')
    if (x.includes('{{')) zip.file(p, completeazaXml(x, subsol, fs_), OPT_ZIP)
  }
  for (const k of info.subsol) if (!fs_.has(k)) throw new EroareSablon(`Câmpul {{${k}}} nu s-a putut completa`)

  // nimic rămas, nimic interzis în textul final
  const finale = { 'word/document.xml': docNou }
  for (const p of Object.keys(zip.files).filter(x => /^word\/(header|footer)\d*\.xml$/.test(x))) finale[p] = await zip.file(p).async('string')
  for (const [p, x] of Object.entries(finale)) {
    const t = textVizibil(x)
    if (/\{\{|\}\}/.test(t)) throw new EroareDate(`Au rămas acolade {{ }} în ${p} (câmp necompletat sau o valoare care le conține)`)
    for (const rx of INTERZISE) if (rx.test(t)) throw new EroareDate(`Documentul generat ar conține o mențiune nepermisă (${p})`)
  }
  if (!ciorna && Object.values(finale).some(x => /<w:highlight[\s/>]/.test(x))) throw new EroareSablon('Documentul tipărit nu poate avea text evidențiat')

  await curataPachet(zip, titlu, firma)
  // arhivă nouă: doar fișierele (fără intrări de dosar), în ordinea din șablon, toate cu aceeași dată fixă (cele neatinse
  // ar fi păstrat data din șablon). Atenție: în JSZip, remove() pe un dosar șterge și fișierele din el → nu se folosește.
  const final = new JSZip()
  for (const p of Object.keys(zip.files)) {
    const f = zip.files[p]
    if (f.dir) continue
    final.file(p, await f.async('uint8array'), OPT_ZIP)
  }
  const octeti = await final.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 }, platform: 'DOS' })
  const simplu = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { forma: v.forma, text: v.text }]))
  return { octeti, sha256: await sha256Hex(octeti), generator: GENERATOR_PVLA_VERSIUNE, campuri: campuriRedate.map(simplu), subsol: simplu(subsol) }
}
