// Paritatea marcajului de grup din „Info grup” (jak #1359 r1), in Node SIMPLU (fara jsdom, fara vitest, fara WhatsApp, fara BD): regula din browser
// (_JS_MARCAJ_GRUP + _JS_TEXT_PANOU din wa_colector.py, inlocuite in _JS_ADUCE / _JS_EXTINDE; textPanou si in wa_extrage_rand.js) pe ACELASI tabel de
// cazuri ca marcaj_grup din Python (test_wa_grupuri.py: wa_marcaj_grup_cazuri.json), plus comparatia directa cu Python pe 3000 de intrari generate.
//   node scripts/wa/test_wa_marcaj_grup.mjs          (Python: WA_PROBA_PYTHON, implicit python3; vitest il porneste prin wa_marcaj_grup.test.mjs)
// Coduri: 0 = totul a trecut; 1 = cel putin o VERIFICARE picata (linii „NU”); 2 = INFRASTRUCTURA (linia „INFRA:”). Python care nu porneste = comparatia
// directa SARITA (linia „SARIT:”); cu WA_PROBA_PYTHON_OBLIGATORIU=1 devine INFRA (rularea completa nu se poate declara fara ea).
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const AICI = dirname(fileURLToPath(import.meta.url))
const infra = (motiv) => { console.log('INFRA: ' + motiv); process.exit(2) }
let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const LF = String.fromCharCode(10)
const lf = (s) => s.split(String.fromCharCode(13) + LF).join(LF)
let pySrc, extractorSrc, cazuri
try {
  pySrc = lf(readFileSync(join(AICI, 'wa_colector.py'), 'utf8'))
  extractorSrc = lf(readFileSync(join(AICI, 'wa_extrage_rand.js'), 'utf8'))
  cazuri = JSON.parse(readFileSync(join(AICI, 'wa_marcaj_grup_cazuri.json'), 'utf8')).cazuri
} catch (e) { infra('fisierele de intrare nu se citesc (' + ((e && e.code) || (e && e.name) || 'eroare') + ')') }
const sursaPy = (nume) => { const i = pySrc.indexOf(nume + ' = r"""'); return i >= 0 ? pySrc.slice(i + nume.length + 7, pySrc.indexOf('"""', i + nume.length + 7)) : null }
const TEXT_PANOU = sursaPy('_JS_TEXT_PANOU'), MARCAJ = sursaPy('_JS_MARCAJ_GRUP')
if (TEXT_PANOU === null || MARCAJ === null) infra('_JS_TEXT_PANOU / _JS_MARCAJ_GRUP lipsesc din wa_colector.py')
let textPanou, marcajGrup
try {
  // eslint-disable-next-line no-new-func
  textPanou = new Function('return (' + TEXT_PANOU + ')')(); marcajGrup = new Function('return (' + MARCAJ + ')')()
} catch (e) { infra('regula JS nu se evalueaza (' + ((e && e.name) || 'eroare') + ')') }
const ch = (...k) => String.fromCodePoint(...k)
const B = ch(0xB7)
const J_ = (x) => JSON.stringify(x)

console.log('1. tabelul comun cu Python (wa_marcaj_grup_cazuri.json)')
ok(Array.isArray(cazuri) && cazuri.filter((c) => c.valid === true).length >= 15 && cazuri.filter((c) => c.valid === false).length >= 40, 'tabelul are ambele clase')
for (const c of cazuri) ok(marcajGrup(c.text) === c.valid, `${c.valid ? 'valid' : 'respins'}: ${c.caz} ${J_(c.text)}`)
ok([undefined, null, 19, ['Grup ' + B + ' Membri: 19'], { toString: () => 'Grup ' + B + ' Membri: 19' }].every((x) => marcajGrup(x) === false), 'ce nu e text = respins')

console.log('2. textul frunzei din panou (textPanou), identic in extractor si in _JS_ADUCE / _JS_EXTINDE')
ok(textPanou('') === '' && textPanou('   ') === '' && textPanou(undefined) === '' && textPanou(ch(0x200E)) === '', 'gol / doar spatii / doar marcaje = gol (frunza sarita)')
ok(textPanou(ch(0x202A) + ' Grup  de proba ' + ch(0x202C)) === 'Grup  de proba' && marcajGrup(textPanou('Grup ' + B + ' Membri: 19')) === true,
  'text normal: marcajele Cf scoase, taiat (spatiile din interior pastrate); forma reala trece')
let ctrl = true
for (const k of [10, 13, 0, 9, 0x1C, 0x7F, 0x85, 0x2028, 0x2029]) {
  for (const t of ['Grup ' + B + ' Membri:' + ch(k) + '19', ch(k) + 'Grup ' + B + ' Membri: 19', 'Grup ' + B + ' Membri: 19' + ch(k)]) {
    if (textPanou(t) !== '<control>' || marcajGrup(textPanou(t)) !== false) ctrl = false
  }
}
ok(ctrl, 'control / separator de rand in textul BRUT (in interior si la capete) = <control>, deci niciun marcaj')
const CANDIDATI = sursaPy('_JS_CANDIDATI_PANOU')
ok(extractorSrc.split('  const textPanou = ' + TEXT_PANOU + LF).length === 2 && extractorSrc.includes('const s = textPanou(e.textContent)')
  && !!CANDIDATI && extractorSrc.split('    const candidatiPanou = ' + CANDIDATI + LF).length === 2 && extractorSrc.includes('const cand = candidatiPanou(pEl, textPanou)'),
  'extractorul (wa_extrage_rand.js) foloseste EXACT acelasi textPanou')
for (const nume of ['_JS_ADUCE', '_JS_EXTINDE']) {
  const s = sursaPy(nume) || ''
  ok(s.split('const textPanou = __JS_TEXT_PANOU__, marcajGrup = __JS_MARCAJ_GRUP__, candidatiPanou = __JS_CANDIDATI_PANOU__').length === 2
    && s.includes('const cand = candidatiPanou(pEl, textPanou)') && s.split('![...cand.frunze, ...cand.compuse].some((e) => marcajGrup(e.textContent))').length === 2
    && !s.includes('fr.some(') && !s.includes('toate.some(') && !s.includes('tx.some(') && !s.includes("normalize('NFD')"),
  `${nume}: regula comuna (o data), titlul pe textPanou, marcajul pe textContent BRUT (jak #1359 r2), fara normalizarea veche`)
}
ok(pySrc.split('.replace("__JS_TEXT_PANOU__", _JS_TEXT_PANOU).replace("__JS_MARCAJ_GRUP__", _JS_MARCAJ_GRUP).replace("__JS_CANDIDATI_PANOU__", _JS_CANDIDATI_PANOU)').length === 3, 'inlocuirea marcajelor in ambele functii JS')

console.log('2b. TRASEUL REAL din browser (jak #1359 r2): _JS_ADUCE / _JS_EXTINDE intregi, pe o pagina falsa cu frunzele panoului, pentru TOT tabelul')
// pagina falsa minima (fara jsdom): antetul cu titlul, panoul cu doua frunze (titlul grupului + textul de probat, BRUT, ca textContent) si un rand cu
// data-id. _JS_ADUCE: marcaj valid = true (randul derulat), altfel false. _JS_EXTINDE: marcaj valid = trece de GRUP si se opreste la FARA_BUTON.
const TG = 'Grup  de proba - Lot1'
const cuGrup = (s) => s === null ? null : s.split('__JS_TEXT_PANOU__').join(TEXT_PANOU).split('__JS_MARCAJ_GRUP__').join(MARCAJ).split('__JS_CANDIDATI_PANOU__').join(CANDIDATI)
let aduce, extinde
const paginaFalsa = (textMarcaj, titluPanou = TG) => {
  const frunza = (t) => ({ children: [], textContent: t, closest: () => null })
  const derulate = []
  const rand = { getAttribute: (n) => (n === 'data-id' ? 'ID1' : null), closest: () => rand, scrollIntoView: () => derulate.push(1), querySelector: () => null, querySelectorAll: () => [] }
  const panou = { querySelectorAll: (s) => (s === '*' ? [frunza(titluPanou), frunza(textMarcaj)] : []) }
  const titlu = { textContent: TG }
  const document = { querySelector: (s) => (s.includes('conversation-info-header-chat-title') ? titlu : s.includes('drawer') ? panou : null),
    querySelectorAll: (s) => (s === '#main [data-id]' ? [rand] : []) }
  return { document, location: { href: 'https://web.whatsapp.com/' }, derulate }
}
try {
  const fa = cuGrup(sursaPy('_JS_ADUCE')), fe = cuGrup(sursaPy('_JS_EXTINDE'))
  // eslint-disable-next-line no-new-func
  aduce = (p, a) => new Function('document', 'location', 'return (' + fa + ')')(p.document, p.location)(a)
  // eslint-disable-next-line no-new-func
  extinde = (p, a) => new Function('document', 'location', 'return (' + fe + ')')(p.document, p.location)(a)
} catch (e) { infra('_JS_ADUCE / _JS_EXTINDE nu se evalueaza (' + ((e && e.name) || 'eroare') + ')') }
const argG = { id: 'ID1', titlu: TG, cifre: null, grup: true }
const traseuBrowser = (text) => {
  const p = paginaFalsa(text), a = aduce(p, argG)
  const x = extinde(paginaFalsa(text), argG)
  // cele doua functii trebuie sa dea acelasi verdict; altfel = null (verificare picata)
  if (a === true && p.derulate.length === 1 && x && x.motiv === 'FARA_BUTON') return true
  if (a === false && p.derulate.length === 0 && x && x.motiv === 'GRUP') return false
  return null
}
for (const c of cazuri) ok(traseuBrowser(c.text) === c.valid, `traseul browser ${c.valid ? 'valid' : 'respins'}: ${c.caz} ${J_(c.text)}`)
ok(traseuBrowser('Grup ' + B + ' Membri: 19') === true && (() => { const p = paginaFalsa('Grup ' + B + ' Membri: 19', 'Alt grup'); return aduce(p, argG) === false && p.derulate.length === 0 })(),
  'traseul browser: marcaj valid langa ALT titlu = respins (titlul ramane obligatoriu)')
// marcajul cu Cf / spatii Unicode pe care textPanou le-ar fi scos: textPanou il „curata” intr-o forma valida, dar traseul real il respinge
const curatabile = cazuri.filter((c) => !c.valid && marcajGrup(textPanou(c.text)))
ok(curatabile.length >= 8 && curatabile.every((c) => traseuBrowser(c.text) === false),
  `textele pe care textPanou le-ar fi facut valide (${curatabile.length}: ${curatabile.map((c) => c.caz).slice(0, 4).join('; ')}…) sunt respinse pe traseul real`)

console.log('3. comparatia directa cu Python (marcaj_grup) pe intrari generate')
// determinist (mulberry32): forme valide mutate cu bucati „periculoase” (control, separatoare, spatii, invizibile, diacritice, omoglife, cifre late)
const bucati = ['Grup', 'Group', 'GRUP', 'grup', ' ', '  ', B, 'Membri', 'membri', 'Members', 'membru', ':', ' :', '19', '1', '0', '9999', '12345', ' membri',
  ' members', '-', ',', '.', 'x', 'activi', 'Participan' + ch(0x21B) + 'i', 'participan' + ch(0x163) + 'i', ch(0x103), ch(0xCE), ch(0xE9), 'e' + ch(0x301),
  ch(0x41C), ch(0xFF11), ch(0x661), ch(0xFF1A), ch(10), ch(13), ch(9), ch(0), ch(0x1C), ch(0x7F), ch(0x85), ch(0x2028), ch(0x2029), ch(0xA0), ch(0x202F),
  ch(0x2003), ch(0x200B), ch(0x200E), ch(0x202A), ch(0x2066), ch(0xFEFF), ch(0xAD), ch(0x1F600), 'I', ch(0x130), ch(0x131)]
const baze = ['Grup ' + B + ' Membri: 19', 'Grup ' + B + ' 12 membri', 'Group ' + B + ' 3 members', 'Grup' + B + '1 membru', 'GRUP ' + B + ' PARTICIPAN' + ch(0x21A) + 'I: 5']
const generator = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const r = generator(1359), alege = (a) => a[Math.floor(r() * a.length)], intrari = []
for (let i = 0; i < 3000; i++) {
  const s = [...alege(baze)]
  const pasi = Math.floor(r() * 3)
  for (let p = 0; p < pasi; p++) {
    const poz = Math.floor(r() * (s.length + 1)), op = r()
    if (op < 0.5) s.splice(poz, 0, alege(bucati)); else if (op < 0.8) s.splice(poz, 1); else s.splice(poz, 1, alege(bucati))
  }
  intrari.push(s.join(''))
}
const py = process.env.WA_PROBA_PYTHON || 'python3'
const cod = ['import sys, json', 'sys.path.insert(0, sys.argv[1])', 'import wa_colector as C', 'print(json.dumps([C.marcaj_grup(s) for s in json.load(sys.stdin)]))'].join(LF)
const rp = spawnSync(py, ['-X', 'utf8', '-c', cod, AICI], { input: JSON.stringify(intrari), encoding: 'utf8', maxBuffer: 1 << 24 })
let p = null
try { if (!rp.error && rp.status === 0) p = JSON.parse(rp.stdout) } catch (e) { p = null }
if (!Array.isArray(p) || p.length !== intrari.length) {
  if (process.env.WA_PROBA_PYTHON_OBLIGATORIU === '1') infra('Python nu porneste / nu raspunde (' + py + ')')
  console.log('SARIT: comparatia directa cu Python (' + py + ' nu porneste); tabelul comun ramane verificat in ambele limbaje')
} else {
  const j = intrari.map((s) => marcajGrup(s))
  const dif = intrari.filter((s, i) => p[i] !== j[i])
  ok(dif.length === 0, `aceleasi verdicte JS / Python pe ${intrari.length} intrari` + (dif.length ? ` (diferente: ${dif.length}, ex. ${dif.slice(0, 3).map(J_).join(' ')})` : ''))
  const difB = intrari.filter((s, i) => traseuBrowser(s) !== p[i])
  ok(difB.length === 0, `traseul real din browser (_JS_ADUCE / _JS_EXTINDE) = Python pe aceleasi ${intrari.length} intrari` + (difB.length ? ` (diferente: ${difB.length}, ex. ${difB.slice(0, 3).map(J_).join(' ')})` : ''))
  ok(j.filter(Boolean).length > 200 && j.filter((x) => !x).length > 200, `ambele clase prezente (${j.filter(Boolean).length} valide, ${j.filter((x) => !x).length} respinse)`)
}

console.log(esec ? `${esec} verificări picate (${nrOk} trecute)` : `toate cele ${nrOk} verificări au trecut`)
process.exit(esec ? 1 : 0)
