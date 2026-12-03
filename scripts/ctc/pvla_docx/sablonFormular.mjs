// Pregătirea șablonului PVLA din formularul REAL (DOCX-ul „Procese verbale la SL” sau o ciornă făcută pe el).
// Păstrează antetul (cod formular, constructor, obiectiv), subsolul, stilurile și așezarea; din corp ia PRIMUL PV și
// înlocuiește valorile cu câmpuri {{…}} (CAMPURI_CORP din src/ctc/pvlaDocx.js); în tabelul semnatarilor din subsol,
// numele și prenumele devin {{<rol>.nume}} / {{<rol>.prenume}}. Varianta cu 5 roluri adaugă coloana „PROIECTANT”.
// Rezultatul conține numele obiectivului din formular: se păstrează în arhiva internă / bucket-ul CTC, NU în repo.
// Șablonul se aprobă de CTC (D12) înainte de folosire; unealta doar îl pregătește.
import JSZip from 'jszip'
import { analizeazaSablon, curataProprietati, escapeXml } from '../../../src/ctc/pvlaDocx.js'
import { textParagrafXml, normalizeazaText } from '../../../src/ctc/pvlaIstoric.js'

const RX_P = /<w:p(?:\s[^>]*)?>(?:(?!<w:p[\s>])[\s\S])*?<\/w:p>|<w:p(?:\s[^>]*)?\/>/g
const OPT = { date: new Date(Date.UTC(2026, 0, 1)), createFolders: false }
const spatii = s => s.replace(/\s+/g, ' ').trim()

// rubricile formularului (pe text normalizat, aceeași lungime ca textul brut)
const RX_TITLU = /^\s*PROCES\s*-?\s*VERBAL\b/
const RX = {
  nr: /^\s*NR\b/,
  faza: /^(\s*FAZA\s+DIN\s+LUCRARE(?:A)?\s+SUPUSA\s+VERIFICARII\b\s*:?)/d,
  identificare: /^(\s*ELEMENTE(?:LE)?\s+DE\s+IDENTIFICARE\b[^:]*:?\s*)/d,
  verificari: /^(\s*VERIFICARILE\s+S-?AU\s+FACUT\b.*?\bPROIECTULUI\s+NR\.?\s*)(\S+)(\s+.*?PLANSE(?:LOR)?\s+NR\.?\s*:?\s*)(.*?)(\s*SAU\s+A\s+DISPOZITIEI\s+DE\s+SANTIER\s+NR\.?\s*)(.*?)(\s*DIN\s+DATA\s*)(.*)$/sd,
  concluzii: /^(\s*CONCLUZI(?:I|E)\b\s*:?)/d,
  se_poate: /^(\s*SE\s+POATE\s+TRECE\s+LA\b\s*:?\s*)/d,
}

const rPrDe = runXml => (/<w:rPr>[\s\S]*?<\/w:rPr>/.exec(runXml) || [''])[0]
const faraGalben = x => x.replace(/<w:highlight\b[^>]*\/>/g, '')
function stiluri(pXml) {
  const runs = [...pXml.matchAll(/<w:r(?:\s[^>]*)?>(?:(?!<w:r[\s>])[\s\S])*?<\/w:r>/g)].map(m => m[0]).filter(r => /<w:t[\s>]/.test(r))
  const eticheta = faraGalben(runs.length ? rPrDe(runs[0]) : '')
  const bold = runs.find(r => /<w:b\/>|<w:b\s+w:val="(?:true|1|on)"\/>/.test(rPrDe(r)))
  let valoare = faraGalben(bold ? rPrDe(bold) : eticheta)
  if (!/<w:b\/>/.test(valoare)) valoare = valoare ? valoare.replace('<w:rPr>', '<w:rPr><w:b/><w:bCs/>') : '<w:rPr><w:b/><w:bCs/></w:rPr>'
  return { eticheta, valoare }
}
// un text cu tab-uri → run-uri (<w:tab/> în loc de \t)
const runuri = (text, rPr) => text.split('\t').map((bucata, i) => (i ? `<w:r>${rPr}<w:tab/></w:r>` : '') + (bucata ? `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(bucata)}</w:t></w:r>` : '')).join('')
function paragrafNou(pXml, bucati) {
  const deschidere = /^<w:p(?:\s[^>]*)?>/.exec(pXml)[0].replace(/\s+w14:(?:paraId|textId)="[^"]*"/g, '')
  const pPr = faraGalben((/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(pXml) || [''])[0])
  const st = stiluri(pXml)
  return `${deschidere}${pPr}${bucati.map(([t, tip]) => runuri(t, tip === 'v' ? st.valoare : st.eticheta)).join('')}</w:p>`
}

function corpDinFormular(docXml, jurnal) {
  const b = /<w:body>/.exec(docXml), e = docXml.lastIndexOf('</w:body>')
  const continut = docXml.slice(b.index + b[0].length, e)
  const s = continut.lastIndexOf('<w:sectPr')
  const corp = continut.slice(0, s)
  if (/<w:tbl[\s>]/.test(corp)) throw new Error('Formularul are tabele în corp: neprevăzut pentru șablonul PVLA')
  const par = [...corp.matchAll(RX_P)].map(m => ({ xml: m[0], text: m[0].endsWith('/>') ? '' : textParagrafXml(m[0]) }))
  const titluri = par.map((p, i) => (RX_TITLU.test(normalizeazaText(p.text)) ? i : -1)).filter(i => i >= 0)
  if (!titluri.length) throw new Error('Formularul nu are niciun titlu „PROCES – VERBAL …”')
  const sfarsit = titluri[1] ?? par.length
  const iesire = []
  const vazute = new Set()
  let inConcluzii = false
  for (let i = titluri[0]; i < sfarsit; i++) {
    const { xml, text } = par[i]
    const n = normalizeazaText(text)
    const brut = (m, g) => text.slice(m.indices[g][0], m.indices[g][1])
    if (vazute.has('se_poate')) { if (spatii(n)) jurnal.push(`după „Se poate trece la” s-a scos: ${spatii(text).slice(0, 40)}`); continue }
    if (!spatii(n)) { iesire.push(faraGalben(xml)); continue }
    let m
    if (RX.nr.test(n) && !vazute.has('nr')) {
      vazute.add('nr'); inConcluzii = false
      iesire.push(paragrafNou(xml, [['Nr. ', 'v'], ['{{nr}}', 'v'], [' Data ', 'v'], ['{{data}}', 'v']]))
    } else if ((m = RX.faza.exec(n))) {
      vazute.add('faza'); inConcluzii = false
      iesire.push(paragrafNou(xml, [[brut(m, 1), 'e'], [' {{faza}}', 'v']]))
    } else if ((m = RX.identificare.exec(n))) {
      vazute.add('identificare'); inConcluzii = false
      iesire.push(paragrafNou(xml, [[brut(m, 1), 'e'], ['{{identificare}}', 'v']]))
    } else if ((m = RX.verificari.exec(n))) {
      vazute.add('verificari'); inConcluzii = false
      iesire.push(paragrafNou(xml, [[brut(m, 1), 'e'], ['{{proiect_nr}}', 'v'], [brut(m, 3), 'e'], ['{{planse}}', 'v'],
        [brut(m, 5), 'e'], ['{{dispozitie_nr}}', 'e'], [brut(m, 7), 'e'], ['{{dispozitie_data}}', 'e']]))
    } else if ((m = RX.concluzii.exec(n))) {
      vazute.add('concluzii'); inConcluzii = true
      iesire.push(paragrafNou(xml, [[brut(m, 1), 'e'], [' {{concluzii}}', 'v']]))
    } else if ((m = RX.se_poate.exec(n))) {
      vazute.add('se_poate'); inConcluzii = false
      iesire.push(paragrafNou(xml, [[brut(m, 1).replace(/\s*$/, ' '), 'e'], ['{{se_poate_trece_la}}', 'v']]))
    } else if (inConcluzii) {
      jurnal.push(`continuarea concluziilor scoasă din șablon (${spatii(text).length} caractere)`)
    } else if (RX_TITLU.test(n) || /CE\s+DEVIN\s+ASCUNSE/.test(n)) {
      iesire.push(faraGalben(xml))
    } else throw new Error(`Paragraf neprevăzut în primul PV al formularului: „${spatii(text).slice(0, 60)}”`)
  }
  for (const r of ['nr', 'faza', 'identificare', 'verificari', 'concluzii', 'se_poate']) if (!vazute.has(r)) throw new Error(`Primul PV al formularului nu are rubrica „${r}”`)
  return { inainte: docXml.slice(0, b.index + b[0].length), corp: iesire.join(''), sectiune: continut.slice(s), dupa: docXml.slice(e) }
}

// tabelul semnatarilor: rândul de cap (CTC / Șef șantier / Diriginte / RTE) dă coloanele; rândurile „Numele” / „Prenumele”
const ROL_DUPA_CAP = [['ctc', /^C\.?\s?T\.?\s?C\.?$/], ['sef_santier', /^SEF(?:UL)?\s+(?:DE\s+)?SANTIER$/], ['diriginte', /^DIRIGINTE(?:\s+DE\s+SANTIER)?$/], ['rte', /^R\.?\s?T\.?\s?E\.?$/]]
const textCel = tc => spatii(normalizeazaText([...tc.matchAll(RX_P)].map(m => (m[0].endsWith('/>') ? '' : textParagrafXml(m[0]))).join(' ')))
function celulaNoua(tc, text) {
  const tcPr = (/<w:tcPr>[\s\S]*?<\/w:tcPr>/.exec(tc) || [''])[0]
  const p = ([...tc.matchAll(RX_P)][0] || ['<w:p></w:p>'])[0]
  const deschidere = /^<w:p(?:\s[^>]*)?\/?>/.exec(p)[0].replace(/\/>$/, '>').replace(/\s+w14:(?:paraId|textId)="[^"]*"/g, '')
  const pPr = faraGalben((/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(p) || [''])[0])
  const run = [...p.matchAll(/<w:r(?:\s[^>]*)?>(?:(?!<w:r[\s>])[\s\S])*?<\/w:r>/g)].map(m => m[0]).find(r => /<w:t[\s>]/.test(r))
  const rPr = faraGalben(run ? rPrDe(run) : ((/<w:pPr>[\s\S]*?(<w:rPr>[\s\S]*?<\/w:rPr>)[\s\S]*?<\/w:pPr>/.exec(p) || [])[1] || ''))
  const r = text ? `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>` : ''
  return `<w:tc>${tcPr}${deschidere}${pPr}${r}</w:p></w:tc>`
}
function subsolCuCampuri(xml, cuProiectant, jurnal) {
  let gasit = false
  const nou = xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, tbl => {
    if (gasit) return tbl
    const randuriM = [...tbl.matchAll(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g)]
    const randuri = randuriM.map(m => m[0])
    const potriviri = randuri.map(r => [...r.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)])
    const celule = potriviri.map(ms => ms.map(m => m[0]))
    const iCap = celule.findIndex(cs => ROL_DUPA_CAP.every(([, rx]) => cs.some(c => rx.test(textCel(c)))))
    if (iCap < 0) return tbl
    gasit = true
    const coloane = new Map()
    celule[iCap].forEach((c, k) => { const r = ROL_DUPA_CAP.find(([, rx]) => rx.test(textCel(c))); if (r) coloane.set(k, r[0]) })
    const randuriNoi = randuri.map((rand, i) => {
      const cs = celule[i]
      const prima = textCel(cs[0] || '')
      const camp = /^NUMELE$/.test(prima) ? 'nume' : /^PRENUMELE$/.test(prima) ? 'prenume' : null
      let csNou = cs.slice()
      if (camp) for (const [k, rol] of coloane) csNou[k] = celulaNoua(cs[k], `{{${rol}.${camp}}}`)
      if (cuProiectant) csNou.push(celulaNoua(cs[cs.length - 1], i === iCap ? 'PROIECTANT' : camp ? `{{proiectant.${camp}}}` : ''))
      // rândul refăcut pe poziții (bucățile dintre celule rămân neatinse)
      let r = '', poz = 0
      potriviri[i].forEach((m, k) => { r += rand.slice(poz, m.index) + csNou[k]; poz = m.index + m[0].length })
      r += rand.slice(poz)
      if (cuProiectant) r = r.replace(/<\/w:tr>$/, csNou[csNou.length - 1] + '</w:tr>')
      return r
    })
    // tabelul refăcut pe pozițiile rândurilor (nu prin căutare de text: două rânduri pot fi identice)
    let tblNou = '', pz = 0
    randuriM.forEach((m, i) => { tblNou += tbl.slice(pz, m.index) + randuriNoi[i]; pz = m.index + m[0].length })
    tblNou += tbl.slice(pz)
    if (cuProiectant) {
      // coloana nouă: lățimile se micșorează proporțional, ca tabelul să rămână cât era
      const cols = [...tblNou.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map(m => +m[1])
      const total = cols.reduce((a, b) => a + b, 0), ultima = cols[cols.length - 1] || 0
      const k = total / (total + ultima)
      tblNou = tblNou.replace(/<w:gridCol w:w="(\d+)"\/>/g, (_, w) => `<w:gridCol w:w="${Math.round(+w * k)}"/>`)
        .replace('</w:tblGrid>', `<w:gridCol w:w="${Math.round(ultima * k)}"/></w:tblGrid>`)
        .replace(/<w:tcW w:w="(\d+)"/g, (_, w) => `<w:tcW w:w="${Math.round(+w * k)}"`)
    }
    jurnal.push(`subsol: coloanele ${[...coloane.values()].join(', ')}${cuProiectant ? ' + proiectant' : ''}`)
    return tblNou
  })
  return { xml: nou, gasit }
}

// După rescriere: în ORICE tabel din antet / subsol, rândurile „Numele” / „Prenumele” au doar câmpuri {{…}}, „-”, puncte sau
// nimic (ex. blocul de remediere CONSTRUCTOR / BENEFICIAR). Altceva poate fi un nume rămas din formular → refuz.
function verificaFaraNume(xml, parte) {
  for (const tbl of xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) || []) {
    for (const rand of tbl.match(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g) || []) {
      const cs = rand.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []
      if (!/^(?:NUMELE|PRENUMELE)$/.test(textCel(cs[0] || ''))) continue
      for (const c of cs.slice(1)) {
        const t = textCel(c).replace(/\{\{[A-Za-z0-9_.]+\}\}/g, '')
        if (!/^[-.\s…_]*$/.test(t)) throw new Error(`Formularul are text completat într-un rând „Numele / Prenumele” din ${parte} (posibil un nume): se golește în Word înainte`)
      }
    }
  }
}

/**
 * Formularul (octeți DOCX) → { patru, cinci, jurnal }: cele două variante de șablon (4 / 5 roluri), verificate cu
 * analizeazaSablon. `firma` = autorul din proprietățile fișierului.
 */
export async function sablonDinFormular(octeti, { firma, titlu = 'Formular PVLA' }) {
  if (!String(firma ?? '').trim()) throw new Error('Lipsește firma (autorul din proprietățile șablonului)')
  const rezultat = { jurnal: [] }
  for (const [cheie, cuProiectant] of [['patru', false], ['cinci', true]]) {
    const zip = await JSZip.loadAsync(octeti, { createFolders: false })
    const jurnal = []
    for (const p of ['word/comments.xml', 'word/commentsExtended.xml', 'word/commentsIds.xml', 'word/people.xml']) if (zip.file(p)) throw new Error(`Formularul are comentarii (${p}): se scot în Word înainte`)
    const doc = await zip.file('word/document.xml').async('string')
    if (/<w:(?:ins|del)[\s>]/.test(doc)) throw new Error('Formularul are modificări urmărite: se acceptă / resping în Word înainte')
    const c = corpDinFormular(doc, jurnal)
    zip.file('word/document.xml', c.inainte + c.corp + c.sectiune + c.dupa, OPT)
    let semnatari = false
    for (const p of Object.keys(zip.files).filter(x => /^word\/footer\d*\.xml$/.test(x)).sort()) {
      const r = subsolCuCampuri(await zip.file(p).async('string'), cuProiectant, jurnal)
      if (r.gasit) { semnatari = true; zip.file(p, faraGalben(r.xml), OPT) }
    }
    if (!semnatari) throw new Error('Subsolul formularului nu are tabelul semnatarilor (CTC / Șef șantier / Diriginte / RTE)')
    for (const p of Object.keys(zip.files).filter(x => /^word\/(header|footer)\d*\.xml$/.test(x)).sort()) verificaFaraNume(await zip.file(p).async('string'), p)
    await curataProprietati(zip, titlu, firma)
    const final = new JSZip()
    for (const p of Object.keys(zip.files)) if (!zip.files[p].dir) final.file(p, await zip.files[p].async('uint8array'), OPT)
    const u8 = await final.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })
    const info = await analizeazaSablon(u8)   // aruncă dacă șablonul nu e valid
    if (info.cu_proiectant !== cuProiectant) throw new Error('Varianta de șablon nu are locul proiectantului așa cum se cerea')
    rezultat[cheie] = u8
    if (cheie === 'patru') rezultat.jurnal.push(...jurnal)
  }
  return rezultat
}
