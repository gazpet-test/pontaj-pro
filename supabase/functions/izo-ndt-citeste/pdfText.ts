// izo-ndt-citeste / pdfText.ts — stratul de text al unui PDF, pe pagini, fără librărie nouă (pdf-lib 1.17.1, deja folosit de funcțiile edge).
// Scop RESTRÂNS: antetul buletinelor NDT („Annex no. 1 to Report no. 331 / 12.11.2026”, „Phased Array”, „Magnetic particle”), nu textul complet.
// Ce citește: operatorii de text din fluxurile de conținut ale paginii (Tj, TJ, ', "), cu fonturile paginii: ToUnicode (bfchar / bfrange),
// altfel octetul ca Latin-1 (fonturile simple WinAnsi ale exporturilor Word / Excel). Ce NU citește: textul din Form XObject-uri, adnotări,
// fonturi fără ToUnicode cu codificări proprii. Atunci pagina iese „fără text” sau cu text nerecunoscut, iar decizia trece la citirea AI
// (sau la om) — niciodată un antet ghicit (L12 / L13: eroarea de parsare se raportează pe pagină, nu se continuă tăcut).
// Conținutul PDF-ului e DATE (CLAUDE.md pct. 10): textul extras se compară doar cu expresii regulate ancorate (antet.ts).
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from 'npm:pdf-lib@1.17.1'

export type TextPagina = { pagina: number; text: string; eroare: string | null }

// Limite (un PDF construit rău nu ține funcția blocată): octeți decodați și operatori pe pagină, caractere de text pe pagină.
export const MAX_OCTETI_CONTINUT = 8 * 1024 * 1024
export const MAX_OPERATORI = 400_000
export const MAX_CARACTERE_PAGINA = 200_000

type Font = { octeti: number; harta: Map<number, string> | null }

const esteSpatiu = (c: number) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00
const esteDelimitator = (c: number) => c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25
const hexVal = (c: number) => (c >= 0x30 && c <= 0x39) ? c - 0x30 : (c >= 0x41 && c <= 0x46) ? c - 0x37 : (c >= 0x61 && c <= 0x66) ? c - 0x57 : -1

function octetiFlux(s: unknown): Uint8Array | null {
  if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode()
  // fluxurile create de pdf-lib (PDFContentStream / PDFFlateStream) își dau conținutul direct
  const g = (s as { getContents?: () => Uint8Array })?.getContents
  return typeof g === 'function' ? g.call(s) : null
}

// UTF-16BE (destinația hărților ToUnicode) → text; surogații se păstrează (String.fromCharCode pe unități).
function utf16be(b: number[]): string {
  let s = ''
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1])
  return s
}
const hexOcteti = (h: string): number[] => {
  const out: number[] = []
  const t = h.replace(/[^0-9a-fA-F]/g, '')
  for (let i = 0; i < t.length; i += 2) out.push(parseInt(t.slice(i, i + 2).padEnd(2, '0'), 16))
  return out
}
const octetiInCod = (b: number[]) => b.reduce((a, x) => a * 256 + x, 0)

/** Harta ToUnicode (CMap): codespacerange (lungimea codului), bfchar, bfrange (cu destinație simplă sau listă). */
export function parseazaToUnicode(text: string): { octeti: number; harta: Map<number, string> } {
  const harta = new Map<number, string>()
  let octeti = 0
  const cs = /begincodespacerange([\s\S]*?)endcodespacerange/.exec(text)
  if (cs) { const m = /<([0-9a-fA-F]+)>/.exec(cs[1]); if (m) octeti = Math.ceil(m[1].length / 2) }
  for (const bloc of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of bloc[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) {
      const src = hexOcteti(m[1])
      if (!octeti) octeti = src.length
      harta.set(octetiInCod(src), utf16be(hexOcteti(m[2])))
    }
  }
  for (const bloc of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of bloc[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const lo = hexOcteti(m[1]), hi = hexOcteti(m[2])
      if (!octeti) octeti = lo.length
      const a = octetiInCod(lo), b = octetiInCod(hi)
      if (b < a || b - a > 65535) continue
      if (m[3].startsWith('[')) {
        const lista = [...m[3].matchAll(/<([0-9a-fA-F]*)>/g)].map(x => utf16be(hexOcteti(x[1])))
        for (let k = 0; k <= b - a && k < lista.length; k++) harta.set(a + k, lista[k])
      } else {
        const d = hexOcteti(m[3].slice(1, -1))
        for (let k = 0; k <= b - a; k++) {
          const dd = d.slice()
          // incrementul se aplică ultimului octet al destinației (convenția CMap)
          let i = dd.length - 1, carry = k
          while (i >= 0 && carry > 0) { const v = dd[i] + carry; dd[i] = v & 0xff; carry = v >> 8; i-- }
          harta.set(a + k, utf16be(dd))
        }
      }
    }
  }
  return { octeti: octeti || 1, harta }
}

function fonturiPagina(resurse: PDFDict | undefined): Map<string, Font> {
  const out = new Map<string, Font>()
  const fd = resurse?.lookupMaybe(PDFName.of('Font'), PDFDict)
  if (!fd) return out
  for (const [nume, v] of fd.entries()) {
    const f = fd.context.lookupMaybe(v, PDFDict)
    if (!f) continue
    const sub = f.lookupMaybe(PDFName.of('Subtype'), PDFName)?.asString()
    let font: Font = { octeti: sub === '/Type0' ? 2 : 1, harta: null }
    const tu = f.lookupMaybe(PDFName.of('ToUnicode'), PDFStream)
    if (tu) {
      const b = octetiFlux(tu)
      if (b) {
        const p = parseazaToUnicode(new TextDecoder('latin1').decode(b))
        font = { octeti: sub === '/Type0' ? (p.octeti || 2) : 1, harta: p.harta }
      }
    }
    out.set(nume.asString(), font)
  }
  return out
}

function decodeazaSir(b: number[], font: Font | undefined): string {
  const f = font ?? { octeti: 1, harta: null }
  let s = ''
  for (let i = 0; i + f.octeti <= b.length; i += f.octeti) {
    const cod = f.octeti === 2 ? (b[i] << 8) | b[i + 1] : b[i]
    const t = f.harta?.get(cod)
    if (t !== undefined) s += t
    else if (f.octeti === 1) s += String.fromCharCode(cod)   // Latin-1 / WinAnsi pentru literele și cifrele ASCII
    // un cod pe 2 octeți fără hartă nu are text cunoscut: nu se inventează un caracter
  }
  return s
}

type Jeton = { t: 'num'; v: number } | { t: 'nume'; v: string } | { t: 'sir'; v: number[] } | { t: 'op'; v: string } | { t: '['} | { t: ']' }

/** Textul unui flux de conținut, cu fonturile paginii. Aruncă Error('prea_mare') la depășirea limitelor (pagina se raportează). */
export function textDinContinut(b: Uint8Array, fonturi: Map<string, Font>): string {
  let i = 0, operatori = 0
  const stiva: Jeton[] = []
  let font: Font | undefined
  let text = ''
  const adauga = (s: string) => { text += s; if (text.length > MAX_CARACTERE_PAGINA) throw new Error('prea_mare') }
  const n = b.length
  while (i < n) {
    const c = b[i]
    if (esteSpatiu(c)) { i++; continue }
    if (c === 0x25) { while (i < n && b[i] !== 0x0a && b[i] !== 0x0d) i++; continue }       // comentariu
    if (c === 0x28) {                                                                       // (șir literal)
      const out: number[] = []; let adanc = 1; i++
      while (i < n && adanc > 0) {
        const d = b[i]
        if (d === 0x5c) {
          const e = b[i + 1]; i += 2
          if (e === 0x6e) out.push(0x0a); else if (e === 0x72) out.push(0x0d); else if (e === 0x74) out.push(0x09)
          else if (e === 0x62) out.push(0x08); else if (e === 0x66) out.push(0x0c)
          else if (e >= 0x30 && e <= 0x37) {
            let v = e - 0x30, k = 0
            while (k < 2 && b[i] >= 0x30 && b[i] <= 0x37) { v = v * 8 + (b[i] - 0x30); i++; k++ }
            out.push(v & 0xff)
          } else if (e === 0x0d) { if (b[i] === 0x0a) i++ } else if (e === 0x0a) { /* continuare de rând */ } else if (e !== undefined) out.push(e)
          continue
        }
        if (d === 0x28) adanc++
        else if (d === 0x29) { adanc--; if (adanc === 0) { i++; break } }
        out.push(d); i++
      }
      stiva.push({ t: 'sir', v: out }); continue
    }
    if (c === 0x3c && b[i + 1] === 0x3c) { i += 2; stiva.push({ t: 'op', v: '<<' }); continue }   // dicționar (doar marcaj)
    if (c === 0x3e && b[i + 1] === 0x3e) { i += 2; continue }
    if (c === 0x3c) {                                                                       // <șir hex>
      const out: number[] = []; let jum = -1; i++
      while (i < n && b[i] !== 0x3e) {
        const h = hexVal(b[i]); i++
        if (h < 0) continue
        if (jum < 0) jum = h; else { out.push(jum * 16 + h); jum = -1 }
      }
      if (jum >= 0) out.push(jum * 16)
      i++
      stiva.push({ t: 'sir', v: out }); continue
    }
    if (c === 0x5b) { stiva.push({ t: '[' }); i++; continue }
    if (c === 0x5d) { stiva.push({ t: ']' }); i++; continue }
    if (c === 0x2f) {                                                                       // /Nume
      let j = i + 1
      while (j < n && !esteSpatiu(b[j]) && !esteDelimitator(b[j])) j++
      stiva.push({ t: 'nume', v: new TextDecoder('latin1').decode(b.subarray(i, j)) }); i = j; continue
    }
    if (c === 0x7b || c === 0x7d || c === 0x29 || c === 0x3e) { i++; continue }
    // număr sau operator
    let j = i
    while (j < n && !esteSpatiu(b[j]) && !esteDelimitator(b[j])) j++
    if (j === i) { i++; continue }
    const cuv = new TextDecoder('latin1').decode(b.subarray(i, j))
    i = j
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cuv)) { stiva.push({ t: 'num', v: Number(cuv) }); continue }
    if (++operatori > MAX_OPERATORI) throw new Error('prea_mare')
    // operatorul consumă stiva
    switch (cuv) {
      case 'BT': adauga('\n'); break
      case 'ET': adauga('\n'); break
      case 'Tf': { const nm = stiva.find(x => x.t === 'nume') as { v: string } | undefined; font = nm ? fonturi.get(nm.v) : undefined; break }
      case 'Td': case 'TD': { const nums = stiva.filter(x => x.t === 'num') as { v: number }[]; adauga(nums.length >= 2 && Math.abs(nums[1].v) > 0.01 ? '\n' : ' '); break }
      case 'T*': case 'Tm': adauga('\n'); break
      case 'Tj': case "'": case '"': {
        if (cuv !== 'Tj') adauga('\n')
        const s = [...stiva].reverse().find(x => x.t === 'sir') as { v: number[] } | undefined
        if (s) adauga(decodeazaSir(s.v, font))
        break
      }
      case 'TJ': {
        let dinArr = false
        for (const x of stiva) {
          if (x.t === '[') { dinArr = true; continue }
          if (x.t === ']') { dinArr = false; continue }
          if (!dinArr) continue
          if (x.t === 'sir') adauga(decodeazaSir(x.v, font))
          else if (x.t === 'num' && x.v < -200) adauga(' ')   // spațiere mare între cuvinte (în miimi de em)
        }
        break
      }
      case 'ID': {                                                                          // imagine inline: date binare până la „EI”
        let k = i + 1
        while (k + 2 < n && !(esteSpatiu(b[k - 1]) && b[k] === 0x45 && b[k + 1] === 0x49 && (k + 2 >= n || esteSpatiu(b[k + 2]) || esteDelimitator(b[k + 2])))) k++
        i = k + 2
        break
      }
      default: break
    }
    stiva.length = 0
  }
  return text
}

/** Textul fiecărei pagini (1..N). O pagină care nu se poate citi are `eroare` (nu aruncă). */
export function textPagini(pdf: PDFDocument): TextPagina[] {
  const out: TextPagina[] = []
  const pagini = pdf.getPages()
  for (let k = 0; k < pagini.length; k++) {
    try {
      const nod = pagini[k].node
      const fonturi = fonturiPagina(nod.Resources())
      const cont = nod.Contents()
      const fluxuri: unknown[] = []
      if (cont instanceof PDFArray) for (const r of cont.asArray()) fluxuri.push(r instanceof PDFRef ? pdf.context.lookup(r) : r)
      else if (cont) fluxuri.push(cont)
      let total = 0, text = ''
      for (const f of fluxuri) {
        const b = octetiFlux(f)
        if (!b) continue
        total += b.length
        if (total > MAX_OCTETI_CONTINUT) throw new Error('prea_mare')
        text += textDinContinut(b, fonturi) + '\n'
        if (text.length > MAX_CARACTERE_PAGINA) throw new Error('prea_mare')
      }
      out.push({ pagina: k + 1, text, eroare: null })
    } catch (e) {
      out.push({ pagina: k + 1, text: '', eroare: e instanceof Error && e.message === 'prea_mare' ? 'continut_prea_mare' : 'continut_ilizibil' })
    }
  }
  return out
}
