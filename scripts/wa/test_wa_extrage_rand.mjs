// Proba extractorului din browser (scripts/wa/wa_extrage_rand.js) pe un DOM SINTETIC (jsdom), legată cap-coadă de clasificarea Python (wa_colector.planifica).
// Fixture-urile imită structura folosită de selectoare (role=row, data-id, data-pre-plain-text, span.selectable-text); NU sunt copiate din WhatsApp real și
// NU dovedesc că selectoarele se potrivesc pe WhatsApp Web de azi (asta se verifică la prima pornire, cu omul în buclă — scripts/wa/README.md).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH și jsdom): REDARI_JSDOM_DIR=<folder cu node_modules/jsdom> node scripts/wa/test_wa_extrage_rand.mjs
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = process.env.REDARI_JSDOM_DIR
if (!DIR) { console.log('EȘEC: REDARI_JSDOM_DIR lipsește (jsdom e obligatoriu pentru această probă)'); process.exit(1) }
const { JSDOM } = createRequire(join(resolve(DIR), 'package.json'))('jsdom')

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const ch = (...c) => String.fromCodePoint(...c)
const N = '40710000001'

const extractor = (0, eval)(readFileSync(join(ROOT, 'scripts/wa/wa_extrage_rand.js'), 'utf8'))
ok(typeof extractor === 'function', 'fișierul extractorului se evaluează la o funcție (aceeași formă ca la locator.evaluate_all)')

const msg = (k, interior, extra = '') => `<div role="row"><div data-id="false_${N}@c.us_${k}"${extra}><div class="copyable-text" data-pre-plain-text="[10:0${k.slice(-1)}, 06.12.2026] Contact: ">${interior}</div></div></div>`
const HTML = [
  // 0: text cu spații la început, emoji (img alt), <br>, spațiu Unicode la final — păstrate fidel
  msg('A001', `<span class="selectable-text copyable-text"><span>  x</span><img alt="${ch(0x1F600)}" src="data:,"><br>linia 2${ch(0x2003)}</span>`),
  // 1: span-uri imbricate (formatare): O SINGURĂ parte
  msg('A002', `<span class="selectable-text copyable-text"><span class="selectable-text">bold</span> și normal</span>`),
  // 2: răspuns cu citat: DOUĂ elemente de nivel superior → două părți (semnalat „compus”)
  msg('A003', `<div><span class="selectable-text">citatul</span></div><span class="selectable-text copyable-text">răspunsul</span>`),
  // 3: mesaj trimis de noi
  msg('A004', `<span class="selectable-text copyable-text">trimis</span>`, '').replace('<div data-id', '<span data-icon="tail-out"></span><div data-id'),
  // 4: document
  msg('A005', `<div title="Descarcă „Fisa avizului.pdf”"></div>`),
  // 5: separator de dată (sistem recunoscut)
  `<div role="row"><div><span>AZI</span></div></div>`,
  // 6: rând fără atribute, cu text (selectoare rupte?) → nerecunoscut, NU sistem
  `<div role="row"><div><span>Salut, ai primit?</span></div></div>`,
  // 7: anunțul de criptare
  `<div role="row"><div><span>Mesajele și apelurile sunt criptate integral. Nimeni din afara acestui chat nu le poate citi.</span></div></div>`,
  // 8: rândul altei conversații (id-ul arată alt număr)
  `<div role="row"><div data-id="false_40710000009@c.us_B001"><div class="copyable-text" data-pre-plain-text="[10:09, 06.12.2026] Altcineva: "><span class="selectable-text copyable-text">strain</span></div></div></div>`,
  // 9: mesaj cu id + oră, dar fără conținut extras (selectorul de text nu se potrivește) → nerecunoscut, nu persistabil gol
  msg('A006', `<div class="alt-text">Text vizibil dar nerecunoscut</div>`),
].join('')
const dom = new JSDOM(`<!doctype html><div id="main"><header><span dir="auto">Contact Unu</span><span>online</span></header>${HTML}</div>`)
const doc = dom.window.document
const randuriDom = [...doc.querySelectorAll('#main [role="row"]')]
// un rând pe care evaluarea aruncă (ex. nod detașat / excepție a DOM-ului): trebuie să iasă {eroare}, nu să dispară
const stricat = { querySelector() { throw new dom.window.DOMException('detasat', 'InvalidStateError') }, querySelectorAll() { return [] } }
const radacina = { querySelector: s => doc.querySelector(s), querySelectorAll: s => s.includes('role') ? [...randuriDom, stricat] : doc.querySelectorAll(s) }
const captura = extractor(radacina)
const iesire = captura.randuri

console.log('1. extractorul: titlul + un obiect pe fiecare rând (nimic nu dispare), textul fidel, părțile separate')
ok(captura.titlu === 'Contact Unu', 'titlul antetului vine în ACEEAȘI captură cu rândurile (doar elementul de identitate, fără „online”)')
ok(extractor(new JSDOM('<!doctype html><div id="main"></div>').window.document).titlu === null && extractor(new JSDOM('<!doctype html><div id="main"></div>').window.document).randuri.length === 0, 'fără antet: titlul null (deschiderea / verificarea îl refuză)')
ok(Array.isArray(iesire) && iesire.length === randuriDom.length + 1, `ieșirea are exact ${randuriDom.length + 1} obiecte`)
ok(JSON.stringify(iesire[0].parti) === JSON.stringify(['  x' + ch(0x1F600) + '\nlinia 2' + ch(0x2003)]), 'textul: spațiile de la început, emoji (alt), <br> = newline și spațiul Unicode final păstrate')
ok(JSON.stringify(iesire[1].parti) === JSON.stringify(['bold și normal']), 'span-urile imbricate dau O singură parte')
ok(JSON.stringify(iesire[2].parti) === JSON.stringify(['citatul', 'răspunsul']), 'citat + răspuns = două părți (nu lipite cu spații)')
ok(iesire[3].out === true && iesire[0].out === false, 'direcția: tail-out = trimis')
ok(iesire[4].doc === 'Fisa avizului.pdf' && iesire[4].parti.length === 0, 'documentul din titlul „Descarcă „…””')
ok(iesire[5].brut === 'AZI' && iesire[5].id === '' && iesire[5].pre === '', 'separatorul de dată: fără id / oră, textul brut pentru recunoaștere')
ok(iesire[6].brut === 'Salut, ai primit?', 'rândul fără atribute: textul brut ajunge la clasificare (nu e aruncat)')
ok(iesire[10].eroare && /^EVALUARE: /.test(iesire[10].eroare), 'rândul pe care evaluarea aruncă = {eroare}')
ok(iesire[9].parti.length === 0 && iesire[9].brut === 'Text vizibil dar nerecunoscut', 'mesajul fără conținut extras poartă textul brut (diagnostic), nu un text gol')
ok(iesire.slice(0, 5).every(r => r.brut === ''), 'rândurile de mesaj nu poartă text brut')

console.log('2. cap-coadă: aceeași ieșire clasificată de wa_colector.planifica (Python)')
const PY = `
import sys, json
sys.path.insert(0, sys.argv[1])
import wa_colector as C
r = json.load(sys.stdin)
p = C.planifica(r, None, sys.argv[2])
print(json.dumps({"numar": p["numar"], "lot": p["lot"], "complet": p["complet"], "cat": [C.clasifica_rand(x, sys.argv[2])[0] for x in r]}, ensure_ascii=False))
`
const py = JSON.parse(execFileSync('bash', ['-c', 'exec python3 -X utf8 -c "$1" "$2" "$3"', '_', PY, join(ROOT, 'scripts/wa'), N], { input: JSON.stringify(iesire), encoding: 'utf8' }))
ok(JSON.stringify(py.cat) === JSON.stringify(['persistabile', 'persistabile', 'persistabile', 'persistabile', 'persistabile', 'nemesaj', 'nerecunoscut', 'nemesaj', 'straina', 'nerecunoscut', 'eroare_dom']),
  'categoriile: 5 mesaje, separatorul și criptarea = sistem, rândul cu text fără atribute și mesajul fără conținut = nerecunoscut, rândul străin, eroarea' + ` (${py.cat.join(',')})`)
ok(py.numar.compuse === 1 && py.complet === false, 'citatul e semnalat compus; citirea nu e completă (nerecunoscut / străin / eroare)')
const t0 = py.lot[0].text
ok(t0 === '  x' + ch(0x1F600) + '\nlinia 2' + ch(0x2003), 'textul persistat = regula comună (spațiile de la început și spațiul Unicode final rămân)')
ok(py.lot[3].directie === 'trimis' && py.lot[4].tip === 'document' && py.lot[4].atasament_ref === 'Fisa avizului.pdf', 'direcția și documentul ajung în lot')

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
