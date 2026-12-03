// ═══════════════════════════════════════════════════════════════════════════
// pvlaXmlCitire.js — CITIREA XML-ului din DOCX cu un analizor XML real (CTC S4; decizia owner-ului 03.12.2026, varianta A)
//
// Un singur analizor, același în browser și în Node: biblioteca `sax` (1.6.1, deja în proiect prin `docx` → `xml-js`;
// declarată explicit în package.json), în mod STRICT, cu spații de nume. Analizorul face tot: elementele, atributele,
// entitățile (o singură decodare), CDATA, comentariile, instrucțiunile de procesare. Cititorul PV-urilor
// (src/ctc/pvlaIstoric.js) lucrează DOAR pe arborele de aici — nicio expresie regulată pe XML brut, nicio decodare proprie.
//
// Reguli:
//  • XML invalid (orice abatere de la XML 1.0 + spații de nume pe care o vede analizorul sau verificările de mai jos) =
//    EroareXml cu motiv: fișierul iese „necitit”, niciodată citit pe jumătate;
//  • `sax` în mod strict NU verifică singur câteva reguli XML; le verifică acest modul, pe evenimentele analizorului:
//    caracterele permise (Char) în text / atribute / comentarii, al doilea element rădăcină, CDATA în afara rădăcinii,
//    DOCTYPE și declarațiile „<!…>” (refuzate: un DOCX nu le are, iar entitățile proprii nu se citesc), numele cu mai
//    multe „:”, prefixul „xmlns” pe element, spațiul după „<” / „</” / „<?”, CDATA deschis în afara rădăcinii (și gol) sau
//    scris altfel decât „<![CDATA[”, declarațiile de spațiu de nume rezervate (xml / xmlns, prefix „dezlegat”),
//    atributele duble (și după spațiul de nume), declarația „<?xml …?>” doar la
//    început, cu codarea reală a octeților, referințele „&AMP;” / „&#X31;” (sax le acceptă fără să țină cont de
//    majuscule; în XML sunt greșite);
//  • octeții se decodează STRICT (UTF-8 sau UTF-16 după BOM; o secvență greșită = eroare, nu „�”), iar sfârșitul de rând
//    se normalizează înaintea analizei (XML 1.0 §2.11: CR LF / CR → LF; o referință „&#13;” rămâne CR) — pasul pe care
//    orice analizor XML îl face la intrare și `sax` nu;
//  • ce NU face: normalizarea spațiilor din valorile atributelor (§3.3.3) — cititorul folosește doar `w:val` și
//    declarațiile de spațiu de nume, unde un spațiu în plus scoate valoarea din forma cunoscută (deci „de verificat”);
//    `sax` mai acceptă „<” direct într-o valoare de atribut și „]]>” direct în text (Word nu le scrie; textul citit e
//    același cu al referinței corecte).
//
// Arborele: element = { tip: 'el', nume, prefix, local, uri, atribute: [{ nume, prefix, local, uri, valoare }], copii },
// text = { tip: 'text', text, cdata }, instrucțiune = { tip: 'pi', nume, corp }. Comentariile nu intră (nu sunt conținut).
// ═══════════════════════════════════════════════════════════════════════════

import sax from 'sax'
import { esteCaracterXml } from './pvlaXmlText.js'

// spațiile de nume Word: formatul obișnuit („Transitional”) și formatul „Strict”
export const NS_WORD = ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main']
export const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
export const eWord = uri => NS_WORD.includes(uri)

// Doar pentru FRAGMENTE (teste, unealta șablonului): prefixele pe care Word le declară pe rădăcina unei părți. Un fragment
// citit separat nu are rădăcina, deci prefixele se declară pe elementul care îl înconjoară. Documentele reale NU trec pe aici.
export const PREFIXE_WORD = {
  w: NS_WORD[0],
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  mc: NS_MC,
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  v: 'urn:schemas-microsoft-com:vml',
  o: 'urn:schemas-microsoft-com:office:office',
  w10: 'urn:schemas-microsoft-com:office:word',
  w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
  w15: 'http://schemas.microsoft.com/office/word/2012/wordml',
  wp14: 'http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing',
  wps: 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
  wpg: 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
  wne: 'http://schemas.microsoft.com/office/word/2006/wordml',
}

export class EroareXml extends Error { constructor(m) { super(m); this.name = 'EroareXml' } }

const BOM = String.fromCharCode(0xFEFF)

/** Octeții unei părți → text. UTF-8 strict (cu sau fără BOM) sau UTF-16 cu BOM; altceva = EroareXml. */
export function octetiInText(octeti, parte = 'XML') {
  const u8 = octeti instanceof Uint8Array ? octeti : new Uint8Array(octeti)
  let codare = 'utf-8'
  if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) codare = 'utf-16le'
  else if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) codare = 'utf-16be'
  let text
  try { text = new TextDecoder(codare, { fatal: true }).decode(u8) }   // BOM-ul de la început se scoate aici
  catch { throw new EroareXml(`XML invalid în ${parte}: octeți care nu sunt ${codare.toUpperCase()} valid`) }
  return { text, codare }
}

// sfârșitul de rând (XML 1.0 §2.11), înaintea analizei: CR LF → LF, CR singur → LF
const sfarsitDeRand = s => s.split('\r\n').join('\n').split('\r').join('\n')

// declarația XML: version, apoi opțional encoding și standalone, în ordinea asta (XML 1.0 §2.8 / §4.3.3)
// (spațiile = doar spațiul alb XML, nu `\s` din JS, care ar primi și NBSP)
const RX_DECLARATIE = /^version[ \t\n\r]*=[ \t\n\r]*(["'])1\.[0-9]+\1(?:[ \t\n\r]+encoding[ \t\n\r]*=[ \t\n\r]*(["'])([A-Za-z][A-Za-z0-9._-]*)\2)?(?:[ \t\n\r]+standalone[ \t\n\r]*=[ \t\n\r]*(["'])(?:yes|no)\4)?[ \t\n\r]*$/
// spațiile de nume rezervate (Namespaces in XML 1.0 §3): „xml” doar cu URI-ul lui, „xmlns” niciodată declarat, niciun alt
// prefix legat de ele; un prefix nu se „dezleagă” (xmlns:p="")
const NS_XML = 'http://www.w3.org/XML/1998/namespace', NS_XMLNS = 'http://www.w3.org/2000/xmlns/'
const CODARI = { 'utf-8': ['UTF-8'], 'utf-16le': ['UTF-16', 'UTF-16LE'], 'utf-16be': ['UTF-16', 'UTF-16BE'] }
const ENTITATI_XML = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const RX_NUME_CALIFICAT = /^[^:]+(?::[^:]+)?$/
const SPATII = new Set([' ', '\t', '\n', '\r'])   // spațiul alb din XML (S)

function primaLinie(e) { return String(e?.message ?? e).split('\n')[0] }

/**
 * Text XML (o parte întreagă) → { radacina, instructiuni (de procesare, oriunde în fișier, fără declarația XML), comentarii
 * (câte) }. Aruncă EroareXml la orice abatere.
 * `codare`: codarea în care au fost decodați octeții (pentru declarația „<?xml … encoding=…?>”).
 */
export function analizeazaXml(textXml, { parte = 'XML', codare = 'utf-8' } = {}) {
  const intrare = sfarsitDeRand(String(textXml ?? ''))
  const greseala = m => new EroareXml(`XML invalid în ${parte}: ${m}`)
  if (intrare.startsWith(BOM)) throw greseala('marcaj BOM în plus la început')
  const p = sax.parser(true, { xmlns: true, strictEntities: true, position: true })
  // `sax` caută o entitate întâi exact, apoi cu litere mici, iar „&#X31;” îl citește ca „&#x31;”. Aici: doar cele 5 entități
  // XML, scrise exact; a doua căutare (cu litere mici) nu găsește nimic → sax o refuză ca „Invalid character entity”.
  let cautare = null, referintaGresita = null
  p.ENTITIES = new Proxy(Object.create(null), {
    get(_, cheie) {
      if (typeof cheie !== 'string') return undefined
      if (cheie === cautare) { cautare = null; return undefined }   // a doua căutare a aceleiași referințe
      if (/^#X/.test(cheie)) referintaGresita ??= `&${cheie};`
      if (Object.hasOwn(ENTITATI_XML, cheie)) { cautare = null; return ENTITATI_XML[cheie] }
      cautare = cheie.toLowerCase()
      return undefined
    },
  })
  const pozitie = () => `rândul ${p.line + 1}, coloana ${p.column}`
  const caractere = (s, unde) => {
    for (const c of s) {
      const cp = c.codePointAt(0)
      if (!esteCaracterXml(cp)) throw greseala(`caracter nepermis în XML (cod ${cp.toString(16).toUpperCase().padStart(4, '0')}) în ${unde}, ${pozitie()}`)
    }
  }
  let radacina = null, evenimente = 0, comentarii = 0
  const instructiuni = []   // toate instrucțiunile de procesare în afară de declarația XML, oriunde ar fi
  const stiva = []
  let atribute = []
  p.onerror = e => { throw greseala(`${primaLinie(e)} (${pozitie()})`) }
  p.ondoctype = () => { throw greseala(`declarație DOCTYPE (${pozitie()})`) }
  p.onsgmldeclaration = d => { throw greseala(`declarație „<!${String(d).slice(0, 20)}” (${pozitie()})`) }
  p.oncomment = c => { evenimente++; comentarii++; caractere(c, 'comentariu') }
  p.onprocessinginstruction = ({ name, body }) => {
    const primul = evenimente++ === 0
    caractere(`${name} ${body}`, 'instrucțiune de procesare')
    if (/^xml$/i.test(name)) {
      if (name !== 'xml' || !primul || !intrare.startsWith('<?xml')) throw greseala(`declarația „<?${name}” nu e la începutul fișierului`)
      const m = RX_DECLARATIE.exec(body)
      if (!m) throw greseala(`declarația „<?xml ${body.slice(0, 60)}?>” nu are forma XML`)
      if (m[3] && !CODARI[codare].includes(m[3].toUpperCase())) throw greseala(`declarația spune codarea ${m[3]}, octeții sunt ${codare.toUpperCase()}`)
      return
    }
    const nod = { tip: 'pi', nume: name, corp: body }
    instructiuni.push(nod)
    if (stiva.length) stiva[stiva.length - 1].copii.push(nod)
  }
  p.onopentagstart = () => { atribute = [] }
  p.onattribute = a => {
    if (!RX_NUME_CALIFICAT.test(a.name)) throw greseala(`nume de atribut „${a.name}” (${pozitie()})`)
    caractere(a.value, `atributul ${a.name}`)
    if (a.prefix === 'xmlns') {   // declarație de spațiu de nume (a.local = prefixul declarat; '' = spațiul implicit)
      const p = a.local, v = a.value
      const bun = p === 'xml' ? v === NS_XML : p === 'xmlns' ? false : p === '' ? v !== NS_XML && v !== NS_XMLNS : v !== '' && v !== NS_XML && v !== NS_XMLNS
      if (!bun) throw greseala(`declarație de spațiu de nume nepermisă „${a.name}="${v.slice(0, 60)}"” (${pozitie()})`)
    }
    const cheie = a.prefix && a.prefix !== 'xmlns' ? `{${a.uri}}${a.local}` : a.name
    if (atribute.some(x => x.cheie === cheie)) throw greseala(`atribut dublu „${a.name}” (${pozitie()})`)
    atribute.push({ cheie, nume: a.name, prefix: a.prefix, local: a.local, uri: a.uri, valoare: a.value })
  }
  p.onopentag = t => {
    evenimente++
    if (!RX_NUME_CALIFICAT.test(t.name) || t.prefix === 'xmlns') throw greseala(`nume de element „${t.name}” (${pozitie()})`)
    const el = { tip: 'el', nume: t.name, prefix: t.prefix, local: t.local, uri: t.uri,
      atribute: atribute.map(({ cheie, ...a }) => a), copii: [] }
    atribute = []
    if (stiva.length) stiva[stiva.length - 1].copii.push(el)
    else if (radacina) throw greseala(`al doilea element rădăcină <${t.name}> (${pozitie()})`)
    else radacina = el
    stiva.push(el)
  }
  p.onclosetag = () => { stiva.pop() }
  p.ontext = s => {
    evenimente++
    caractere(s, 'text')
    if (stiva.length) stiva[stiva.length - 1].copii.push({ tip: 'text', text: s, cdata: false })
  }
  // la DESCHIDERE (și o secțiune goală, pentru care sax nu dă `oncdata`)
  // (sax recunoaște „<![cdata[” fără să țină cont de majuscule; în XML e exact „<![CDATA[”)
  p.onopencdata = () => {
    if (!stiva.length) throw greseala(`secțiune CDATA în afara elementului rădăcină (${pozitie()})`)
    if (!intrare.startsWith('![CDATA[', p.startTagPosition)) throw greseala(`început de CDATA scris altfel decât „<![CDATA[” (${pozitie()})`)
  }
  p.oncdata = s => {
    evenimente++
    caractere(s, 'CDATA')
    stiva[stiva.length - 1].copii.push({ tip: 'text', text: s, cdata: true })
  }
  try {
    // Intrarea se dă analizorului până la fiecare „<” inclusiv: dacă analizorul l-a luat drept început de marcaj (starea
    // OPEN_WAKA — nu în text CDATA, comentariu, instrucțiune sau valoare de atribut), după el nu poate urma spațiu, nici după
    // „</” sau „<?” (sax le sare în tăcere: „< w:t>”, „</ w:t>”, „<? x?>”; în XML sunt greșite).
    let i = 0
    for (let j = intrare.indexOf('<'); j >= 0; j = intrare.indexOf('<', j + 1)) {
      p.write(intrare.slice(i, j + 1))
      i = j + 1
      if (p.state === sax.STATE.OPEN_WAKA) {
        const urm = intrare[j + 1]
        if (SPATII.has(urm) || ((urm === '/' || urm === '?') && SPATII.has(intrare[j + 2]))) throw greseala(`spațiu după „<${urm === '/' || urm === '?' ? urm : ''}” (${pozitie()})`)
      }
    }
    p.write(intrare.slice(i))
    p.close()
  } catch (e) {
    if (e instanceof EroareXml) throw e
    throw greseala(primaLinie(e))
  }
  if (referintaGresita) throw greseala(`referința „${referintaGresita}” (în XML se scrie „&#x…;”, cu x mic)`)
  if (!radacina) throw greseala('fără element rădăcină')
  return { radacina, instructiuni, comentarii }
}

/** Octeții unei părți DOCX → arborele ei (aruncă EroareXml). */
export function analizeazaParte(octeti, parte) {
  const { text, codare } = octetiInText(octeti, parte)
  return analizeazaXml(text, { parte, codare })
}

/**
 * Un FRAGMENT de XML Word (fără rădăcina părții: teste, unealta șablonului) → elementul care îl înconjoară; prefixele
 * Word obișnuite (PREFIXE_WORD) sunt declarate pe el, iar fragmentul le poate redeclara.
 */
export function analizeazaFragmentXml(fragment, parte = 'fragment') {
  const declaratii = Object.entries(PREFIXE_WORD).map(([k, v]) => ` xmlns:${k}="${v}"`).join('')
  return analizeazaXml(`<fragment${declaratii}>${String(fragment ?? '')}</fragment>`, { parte }).radacina
}

/** Textul unui conținut de element (ex. interiorul unui <w:t> din șablon) → textul, citit de analizor; marcajul = EroareXml. */
export function textDinXml(continut, parte = 'text') {
  const { radacina, comentarii } = analizeazaXml(`<t>${String(continut ?? '')}</t>`, { parte })
  if (comentarii || radacina.copii.some(c => c.tip !== 'text')) throw new EroareXml(`XML invalid în ${parte}: marcaj în interiorul textului`)
  return radacina.copii.map(c => c.text).join('')
}
