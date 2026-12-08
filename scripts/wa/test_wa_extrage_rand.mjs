// Proba extractorului din browser (scripts/wa/wa_extrage_rand.js) pe un DOM SINTETIC (jsdom), legată cap-coadă de clasificarea Python (wa_colector.planifica).
// Fixture-urile urmează FORMA DOM-ului WhatsApp Web sondată pe conversația de probă la 08.12.2026 (data-testid-uri, data-id = doar id-ul hex, schelete,
// mesaj de sistem cu id, liste ul/li cu data-pre-plain-text="* ", „Citește mai mult”, documente fără data-pre-plain-text, bifele cu aria-label); textele și
// id-urile sunt INVENTATE. Poziția bulelor (stânga / dreapta) e simulată: jsdom nu are layout, getBoundingClientRect e înlocuit după atributul sintetic data-lat.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH și jsdom): REDARI_JSDOM_DIR=<folder cu node_modules/jsdom> node scripts/wa/test_wa_extrage_rand.mjs
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = process.env.REDARI_JSDOM_DIR
// Codurile de ieșire: 0 = totul a trecut; 1 = cel puțin o VERIFICARE picată (rezultat funcțional); 2 = INFRASTRUCTURĂ (jsdom / Python / bash nu pornesc,
// excepție neașteptată) — linia „INFRA:”; runner-ul de mutanți nu numără 2 ca „prins”. Python-ul: WA_PROBA_PYTHON (implicit python3).
const infra = (motiv) => { console.log('INFRA: ' + motiv); process.exit(2) }
if (!DIR) infra('REDARI_JSDOM_DIR lipsește (jsdom e obligatoriu pentru această probă)')
let JSDOM
try { ({ JSDOM } = createRequire(join(resolve(DIR), 'package.json'))('jsdom')) } catch (e) { infra('jsdom nu se încarcă din REDARI_JSDOM_DIR (' + ((e && e.code) || 'eroare') + ')') }

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const ch = (...c) => String.fromCodePoint(...c)
const T = 'Contact Unu'
const id = (k) => '3EB0' + k.toString(16).toUpperCase().padStart(18, '0')
const CRIPTARE = 'Mesajele ' + ch(0x15F) + 'i apelurile sunt criptate integral.'

const rand = (k, interior, testid = id(k)) => `<div role="row" tabindex="-1"><div tabindex="-1" data-id="${id(k)}" data-testid="conv-msg-${testid}">${interior}</div></div>`
const meta = (ora, out) => `<div><div data-testid="msg-meta"${out ? ' role="button"' : ''}><span dir="auto"><span>${ora}</span></span>` +
  (out ? '<div><span aria-hidden="false" aria-label=" Citit "><svg viewBox="0 0 24 24"><title>wds-ic-read</title><path></path></svg></span></div>' : '') + '</div></div>'
// o bulă: lat = st (primit) / dr (trimis) / mij (fereastră îngustă: bula aproape de centru, ca pe DOM-ul real cu „Detalii contact” deschis); out = bifele;
// al = alinierea părintelui flex al msg-container (forma reală: align-items flex-end la trimise, flex-start la primite); eticheta = „Tu:” / „<titlu>:” / '';
// pre = data-pre-plain-text exterior sau null; coada = in / out / ''
const bula = ({ lat, out = lat === 'dr', al = out ? 'flex-end' : 'flex-start', eticheta = '', pre = null, corp, ora = '10:05', coada = '', extra = '' }) =>
  `<div><div><div class="focusable-list-item" style="display: flex; align-items: ${al}"><span></span><div data-testid="msg-container" data-lat="${lat}">` +
  (coada ? `<span data-testid="tail-${coada}" aria-hidden="true" data-icon="tail-${coada}"><svg viewBox="0 0 8 13"><title>tail-${coada}</title></svg></span>` : '') +
  `<div><div>${eticheta ? `<span aria-label="${eticheta}"></span>` : ''}` +
  (pre !== null ? `<div class="copyable-text" data-pre-plain-text="${pre}"><div>${corp}<span><span aria-hidden="true"><span>${ora}</span></span></span></div></div>` : `<div><div>${corp}</div></div>`) +
  `${extra}${meta(ora, out)}</div></div></div></div></div></div>`
const sel = (interior) => `<span data-testid="selectable-text" class="selectable-text copyable-text" dir="ltr">${interior}</span>`
const lista = (...li) => '<span><ul dir="ltr">' + li.map((x) => `<li dir="auto"><span class="selectable-text copyable-text" data-testid="selectable-text" data-pre-plain-text="* ">${x}</span></li>\n`).join('') + '</ul></span>'

// separatorul de zi (forma reală: un element fără role=row între rânduri, fără data-testid), frate cu rândul împachetat în DIV-ul lui
const sep = (t) => `<div><div><span dir="auto">${t}</span></div></div>`
const inv = (s, r) => `<div>${s}<div>${r}</div></div>`
const HTML = [
  // separatorul zilei, înaintea primului rând
  sep('06.12.2026'),
  // 0: anunțul de criptare: mesaj de sistem CU id; punctul ascuns, iconița SVG (<title> în textContent) și „Află mai multe” nu intră în text
  `<div role="row" tabindex="-1"><div tabindex="-1" data-id="AC${'0'.repeat(29)}999" data-testid="conv-msg-AC${'0'.repeat(29)}999"><div><div><div class="focusable-list-item" role="button"><span></span><div data-testid="msg-notification-container"><div><div><span><div role="button"><span data-testid="system_message">. <div><span aria-hidden="true"><svg viewBox="0 0 24 24"><title>ic-lock-filled</title><path></path></svg></span></div><span dir="ltr">${CRIPTARE}</span><span><span data-testid="system-notification-cta-text">Află mai multe</span></span></span></div></span></div></div></div></div></div></div></div></div>`,
  // 1: trimis, primul din grup: „Tu:”, coada out, bifele; text cu spații la început, emoji (img alt), <br>, spațiu Unicode final
  rand(1, bula({ lat: 'dr', eticheta: 'Tu:', pre: '[10:01, 06.12.2026] Asistent: ', coada: 'out', ora: '10:01', corp: sel(`<span>  x<img alt="${ch(0x1F600)}" src="data:,"><br>linia 2${ch(0x2003)}</span>`) })),
  // 2: trimis, mijlocul grupului: fără etichetă / coadă; mesaj pe mai multe rânduri cu listă (li cu „* ”, link imbricat) — liniile rămân întregi
  rand(2, bula({ lat: 'dr', pre: '[10:02, 06.12.2026] Asistent: ', ora: '10:02', corp: sel('<span>Raport zilnic – 06.12</span><span>\n</span>' + lista('punct unu <a class="selectable-text copyable-text" data-testid="selectable-text">12.345</a>', 'punct doi') + '<span>Final</span>') })),
  // 3: primit, primul din grup: „<titlu>:”, coada in, fără bife
  rand(3, bula({ lat: 'st', eticheta: T + ':', pre: `[10:03, 06.12.2026] ${T}: `, coada: 'in', ora: '10:03', corp: sel('<span>primit</span>') })),
  // 4: document primit fără text: fără data-pre-plain-text, ora doar din msg-meta
  // (marcajul neutru „N mesaje necitite”, în același DIV cu rândul, ca separatoarele reale)
  inv(sep('3 mesaje necitite'), rand(4, bula({ lat: 'st', ora: '10:04', corp: '<div data-testid="document-thumb"><div title="Descarcă „Fisa avizului.pdf”"></div></div>' }))),
  // 5: video redirecționat (data-testid video-content), fără text
  rand(5, bula({ lat: 'st', eticheta: T + ':', ora: '10:05', corp: '<div data-testid="forwarded-header">Redirecționat</div><div data-testid="video-content"><span>0:12</span></div>' })),
  // 6: schelet virtualizat (în afara ecranului): id fără conținut
  rand(6, '<div style="height: 96px;"><div></div></div>'),
  // 7: mesaj lung restrâns („Citește mai mult”): textul din DOM e incomplet
  rand(7, bula({ lat: 'dr', pre: '[10:07, 06.12.2026] Asistent: ', ora: '10:07', corp: sel('<span>Început</span><span>…' + lista('a', 'b').slice(6, -7) + '</span>'), extra: '<div role="button" data-testid="caption-read-more-button">Citește mai mult</div>' })),
  // 8: rând al altui expeditor (altă conversație)
  rand(8, bula({ lat: 'st', eticheta: 'Altcineva:', pre: '[10:08, 06.12.2026] Altcineva: ', ora: '10:08', corp: sel('<span>strain</span>') })),
  // 9: data-testid conv-msg-<alt id>
  rand(9, bula({ lat: 'st', pre: `[10:09, 06.12.2026] ${T}: `, ora: '10:09', corp: sel('<span>x</span>') }), id(99)),
  // 10: imagine primită fără text (image-thumb)
  rand(10, bula({ lat: 'st', pre: `[10:10, 06.12.2026] ${T}: `, ora: '10:10', corp: '<div role="button" data-testid="image-thumb"><img alt="" src="https://exemplu.invalid/x"></div>' })),
  // (un marcaj nerecunoscut, cu iconiță SVG: ziua rândurilor de după el devine necunoscută)
  '<div><div><span dir="auto">Mesaj fixat</span><span><svg viewBox="0 0 8 8"><title>ic-pin</title></svg></span></div></div>',
  // 11: document trimis cu text sub formă de listă, FĂRĂ data-pre-plain-text exterior: „* ” din listă NU e ora mesajului
  //     bula aproape de centru (poziția sub prag): direcția = bifele + alinierea
  rand(11, bula({ lat: 'mij', out: true, ora: '10:11', corp: '<div data-testid="document-thumb"><div title="Vezi „Plan.pdf”"></div></div>' + sel(lista('unu')) })),
  // 12: primit, text simplu (ultimul mesaj datat: marginea de sus a deducerii orelor)
  rand(12, bula({ lat: 'st', pre: `[10:12, 06.12.2026] ${T}: `, ora: '10:12', corp: sel('<span>ultimul</span>') })),
].join('')
const dom = new JSDOM(`<!doctype html><div id="main"><header data-testid="conversation-header"><span dir="auto">Momeală</span><div data-testid="conversation-info-header"><button data-testid="conversation-info-header-button" title="Detalii contact"></button><div data-testid="conversation-info-header-content"><span data-testid="conversation-info-header-chat-title" dir="auto">${T}</span></div></div><span dir="auto">online</span></header><div data-testid="conversation-panel-messages">${HTML}</div></div>` +
  // „Detalii contact” deschis: numărul (cu marcaje de direcție invizibile), plus alte texte din panou care nu sunt numere
  `<div data-testid="drawer-right"><div data-testid="chat-info-drawer"><div data-testid="contact-info-header"><span>${T}</span></div><span data-testid="contact-info-secondary-title"><span>${ch(0x202A)}+40 710 000 001${ch(0x202C)}</span></span><div><span>Grupuri comune</span><span>2</span><span>06.12.2026</span><span>+40 710 000 009</span></div></div></div>`)
const W = dom.window
const zero = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }
W.Element.prototype.getBoundingClientRect = function () {
  if (this.getAttribute('data-testid') === 'conversation-panel-messages') return { ...zero, left: 0, right: 2000, width: 2000 }
  const lat = this.getAttribute('data-lat')
  if (lat === 'st') return { ...zero, left: 200, right: 500, width: 300 }
  if (lat === 'dr') return { ...zero, left: 1500, right: 1800, width: 300 }
  if (lat === 'mij') return { ...zero, left: 850, right: 1174, width: 324 }
  return zero
}
const doc = W.document
const randuriDom = [...doc.querySelectorAll('#main [role="row"]')]
// un rând pe care evaluarea aruncă (ex. nod detașat / excepție a DOM-ului): trebuie să iasă {eroare}, nu să dispară
const stricat = { querySelector() { throw new W.DOMException('detasat', 'InvalidStateError') }, querySelectorAll() { return [] } }
const radacina = { querySelector: (s) => doc.querySelector(s), querySelectorAll: (s) => s.includes('role') ? [...randuriDom, stricat] : doc.querySelectorAll(s) }
const extractor = (0, eval)(readFileSync(join(ROOT, 'scripts/wa/wa_extrage_rand.js'), 'utf8'))
ok(typeof extractor === 'function', 'fișierul extractorului se evaluează la o funcție (aceeași formă ca la page.evaluate)')
const captura = extractor(radacina)
const R = captura.randuri

// cap-coadă: aceeași captură clasificată de wa_colector.planifica (Python). Procesul care NU pornește (bash / Python lipsă, EPERM, cod 127) = INFRA;
// un Python care pornește și respinge captura (excepție, cod ≠ 0) = verificare picată.
const PY = `
import sys, json, datetime
try:
    sys.path.insert(0, sys.argv[1])
    import wa_colector as C
    c = json.load(sys.stdin)
except BaseException as e:
    print("INFRA_INIT " + type(e).__name__, file=sys.stderr); sys.exit(3)
acum = datetime.datetime(2026, 12, 6, 14, 0, tzinfo=datetime.timezone.utc)
p = C.planifica([c], None, sys.argv[2], acum, "40710000001")
print(json.dumps({"numar": p["numar"], "lot": p["lot"], "complet": p["complet"], "cat": [C.clasifica_rand(x, sys.argv[2])[0] for x in c["randuri"]]}, ensure_ascii=False))
`
let py = null, pyEroare = null
try {
  const iesire = execFileSync('bash', ['-c', 'command -v "$1" >/dev/null || exit 127; exec "$1" -X utf8 -c "$2" "$3" "$4"', '_', process.env.WA_PROBA_PYTHON || 'python3', PY, join(ROOT, 'scripts/wa'), T],
    { input: JSON.stringify(captura), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
  py = JSON.parse(iesire)
} catch (e) {
  if (e && (e.code || e.status === null || e.status === undefined || e.status === 127 || e.status === 126)) infra('procesul Python nu a pornit (' + (e.code || 'cod ' + e.status) + ')')
  // cod 3 = initializarea (importul colectorului / citirea capturii) a picat: captura n-a ajuns la clasificare -> INFRA, nu verificare picata (jak r3 P2)
  if (e.status === 3) infra('initializarea Python a picat (' + String(e.stderr || '').trim().slice(0, 80) + ')')
  pyEroare = (e && e.name) + ' cod ' + (e && e.status)
}

// o verificare care dă de date lipsă (ex. rândul / mesajul așteptat nu există) = verificare PICATĂ și raportată, nu prăbușirea probei
try {
console.log('1. extractorul: titlul + un obiect pe fiecare rând, forma reală')
ok(captura.titlu === T, 'titlul = [data-testid=conversation-info-header-chat-title] (nu primul span[dir=auto] din antet, nici „online”)')
const gol = new JSDOM('<!doctype html><div id="main"><header><span dir="auto">Contact Unu</span></header></div>').window.document
ok(extractor(gol).titlu === null && extractor(gol).randuri.length === 0, 'fără elementul de titlu: titlul null (colectorul refuză), fără selector de rezervă')
ok(extractor(gol).panou === false && extractor(gol).numere.length === 0, 'fără „Detalii contact”: panou false, niciun număr')
ok(captura.panou === true && JSON.stringify(captura.numere) === JSON.stringify(['+40 710 000 001']), 'numărul din subtitlul „Detalii contact” în ACEEAȘI captură, fără marcajele invizibile; data / „2” / un număr din alt loc al panoului nu intră' + ` (${JSON.stringify(captura.numere)})`)
ok(R.length === randuriDom.length + 1, `ieșirea are exact ${randuriDom.length + 1} obiecte`)
ok(R[0].sistem === true && R[0].incarcat === true && R[0].brut === CRIPTARE && R[0].id === 'AC' + '0'.repeat(29) + '999', 'sistemul: cu id, textul fără punctul ascuns / titlul SVG / „Află mai multe”')
ok(JSON.stringify(R[1].parti) === JSON.stringify(['  x' + ch(0x1F600) + '\nlinia 2' + ch(0x2003)]), 'textul: spațiile de la început, emoji (alt), <br> și spațiul Unicode final păstrate')
ok(JSON.stringify(R[2].parti) === JSON.stringify(['Raport zilnic – 06.12\n* punct unu 12.345\n* punct doi\nFinal']), 'lista: O singură parte, „* ” pe fiecare element, liniile întregi (nimic pierdut)' + ` (${JSON.stringify(R[2].parti)})`)
ok(R[2].pre === '[10:02, 06.12.2026] Asistent: ', 'data-pre-plain-text = cel EXTERIOR, nu „* ” al elementelor de listă')
ok(R[1].eticheta === 'Tu:' && R[1].coada === 'out' && JSON.stringify(R[1].stare) === '["Citit"]' && R[1].poz > 0 && R[1].ora_meta === '10:01', 'trimis: „Tu:”, coada, bifele, poziția dreapta, ora din msg-meta (fără titlul SVG)')
ok(R[2].eticheta === '' && R[2].coada === '' && R[2].stare.length === 1 && R[2].poz > 0, 'trimis la mijlocul grupului: doar bifele + poziția')
ok(R[3].eticheta === T + ':' && R[3].coada === 'in' && R[3].stare.length === 0 && R[3].meta === true && R[3].poz < 0, 'primit: „<titlu>:”, coada in, msg-meta fără stare, poziția stânga')
ok(R[1].aliniere === 'flex-end' && R[3].aliniere === 'flex-start' && R[4].aliniere === 'flex-start' && R[11].aliniere === 'flex-end', 'alinierea calculată a părintelui msg-container (flex-end / flex-start)')
ok(R[11].poz === 12 && R[6].aliniere === '', 'bula de lângă centru: poziția sub prag (+12, ca pe DOM-ul real); scheletul: fără aliniere')
ok(R[4].pre === '' && R[4].doc === 'Fisa avizului.pdf' && R[4].ora_meta === '10:04' && R[4].parti.length === 0, 'document fără text: fără ora completă, doar „HH:MM” din msg-meta')
ok(R[5].video === true && R[5].brut === '', 'video redirecționat = media (data-testid video-content)')
ok(R[6].incarcat === false && R[6].id === id(6) && R[6].idTest === id(6), 'scheletul: id fără conținut, incarcat = false')
ok(R[7].restrans === true, '„Citește mai mult” = restrans')
ok(R[9].idTest === id(99) && R[9].id === id(9), 'data-testid conv-msg-<alt id> e raportat (colectorul îl refuză)')
ok(R[10].img === true, 'imaginea (image-thumb) = media')
ok(R[11].pre === '' && R[11].doc === 'Plan.pdf' && JSON.stringify(R[11].parti) === JSON.stringify(['* unu\n']), 'documentul cu listă: fără ora exterioară, „* ” rămâne în text (separatorul „\\n” de după li, ca în DOM-ul real)')
ok(R[12].eroare === undefined && R[13].eroare && /^EVALUARE: /.test(R[13].eroare), 'rândul pe care evaluarea aruncă = {eroare}')
ok(R.slice(1, 6).every((r) => r.idTest === r.id), 'data-testid conv-msg-<id> = data-id pe rândurile normale')
const azi = new Date()
ok(captura.zi_browser === `${azi.getFullYear()}-${String(azi.getMonth() + 1).padStart(2, '0')}-${String(azi.getDate()).padStart(2, '0')}`, 'zi_browser = data locală a browserului, AAAA-LL-ZZ' + ` (${captura.zi_browser})`)
ok(JSON.stringify(R[0].marcaje) === '["06.12.2026"]', 'separatorul de dinaintea primului rând e atașat rândului' + ` (${JSON.stringify(R[0].marcaje)})`)
ok(JSON.stringify(R[1].marcaje) === '[]' && JSON.stringify(R[3].marcaje) === '[]' && JSON.stringify(R[12].marcaje) === '[]', 'marcajele se golesc după fiecare rând (lista goală, nu null)')
ok(JSON.stringify(R[4].marcaje) === '["3 mesaje necitite"]', 'marcajul din același DIV cu rândul (forma reală: separator frate cu rândul împachetat)' + ` (${JSON.stringify(R[4].marcaje)})`)
ok(JSON.stringify(R[11].marcaje) === '["Mesaj fixat"]', 'textul marcajului fără titlul iconiței SVG' + ` (${JSON.stringify(R[11].marcaje)})`)
ok(R[13].marcaje === undefined, 'rândul pe care evaluarea aruncă: doar {eroare}, fără marcaje')
const mic = (corp) => extractor(new JSDOM(`<!doctype html><div id="main"><header><span data-testid="conversation-info-header-chat-title">${T}</span></header>${corp}</div>`).window.document).randuri
const r0 = `<div role="row"><div data-id="${id(1)}" data-testid="conv-msg-${id(1)}"></div></div>`
ok(mic(r0)[0].marcaje === null, 'rând în afara panoului de mesaje: marcaje null (ziua necunoscută), nu listă goală')
const panouMic = (x) => mic(`<div data-testid="conversation-panel-messages">${x}${r0}</div>`)[0].marcaje
ok(JSON.stringify(panouMic(sep('x'.repeat(61)))) === '["<lung>"]', 'marcaj mai lung de 60 = „<lung>” (nerecunoscut), nu text tăiat')
ok(JSON.stringify(panouMic(Array.from({ length: 11 }, (_, i) => sep('s' + i)).join(''))) === '["<multe>"]', 'peste 10 marcaje între două rânduri = „<multe>” (nu se taie ultimul)')
ok(JSON.stringify(panouMic(sep('Ieri') + '<div><div> </div></div>')) === '["Ieri"]', 'elementele fără text nu sunt marcaje')

console.log('2. cap-coadă: aceeași ieșire clasificată de wa_colector.planifica (Python)')
ok(py !== null, 'Python a clasificat captura' + (pyEroare ? ` (a respins-o: ${pyEroare})` : ''))
const asteptat = ['nemesaj', 'persistabile', 'persistabile', 'persistabile', 'ora_de_dedus', 'ora_de_dedus', 'neincarcat', 'restrans', 'straina', 'cheie_invalida', 'persistabile', 'ora_de_dedus', 'persistabile', 'eroare_dom']
ok(JSON.stringify(py.cat) === JSON.stringify(asteptat), 'categoriile pe forma reală' + ` (${py.cat.join(',')})`)
const lot = Object.fromEntries(py.lot.map((m) => [m.cheie_sursa, m]))
ok(lot[id(1)].directie === 'trimis' && lot[id(2)].directie === 'trimis' && lot[id(3)].directie === 'primit' && lot[id(4)].directie === 'primit' && lot[id(11)].directie === 'trimis', 'direcția din semnale (bife / etichetă / coadă / poziție) ajunge în lot')
ok(lot[id(2)].text === 'Raport zilnic – 06.12\n* punct unu 12.345\n* punct doi\nFinal', 'mesajul pe mai multe rânduri e persistat ÎNTREG')
ok(lot[id(4)].ora_mesaj === '2026-12-06T08:04:00Z' && lot[id(4)].tip === 'document' && lot[id(5)].tip === 'video', 'ora documentului dedusă între mesajele datate (10:03 .. 10:10), tipurile media')
ok(lot[id(1)].text === '  x' + ch(0x1F600) + '\nlinia 2' + ch(0x2003), 'textul persistat = regula comună')
ok(!lot[id(7)] && !lot[id(6)] && py.complet === false && py.numar.straina === 1, 'restrânsul / scheletul nu se persistă; străinul anulează (colectorul nu scrie nimic)')
ok(captura.fus === Intl.DateTimeFormat().resolvedOptions().timeZone && typeof captura.fus === 'string' && captura.fus.length > 0, 'fus = fusul IANA al browserului (colectorul cere Europe/Bucharest)' + ` (${captura.fus})`)

ok(py.numar.ore_deduse === 3 && py.numar.ore_din_separator === 3 && py.numar.separatoare_contrazise === 0, 'marginea de jos din separatorul „06.12.2026” pentru rândurile 4, 5, 11 (marcajele neutru / nerecunoscut nu o șterg)' + ` (${py.numar.ore_deduse}/${py.numar.ore_din_separator})`)

console.log('3. aducerea în ecran a unui schelet (_JS_ADUCE din wa_colector.py), cu identitatea verificată în același apel')
const pySrc = readFileSync(join(ROOT, 'scripts/wa/wa_colector.py'), 'utf8')
const inceput = pySrc.indexOf('_JS_ADUCE = r"""')
const aduceSrc = inceput >= 0 ? pySrc.slice(inceput + 16, pySrc.indexOf('"""', inceput + 16)) : null
ok(aduceSrc !== null && aduceSrc.trim().startsWith('(a) =>'), '_JS_ADUCE găsit în wa_colector.py')
const NRP = `<div data-testid="drawer-right"><div data-testid="chat-info-drawer"><span data-testid="contact-info-secondary-title"><span>${ch(0x202A)}+40 710 000 001${ch(0x202C)}</span></span></div></div>`
const r0a = (k) => `<div role="row"><div data-id="${id(k)}" data-testid="conv-msg-${id(k)}"></div></div>`
const pagina = ({ titlu = T, panouNr = NRP, randuri = r0a(1) + r0a(2), afara = '' } = {}) => {
  const w = new JSDOM(`<!doctype html><div id="main"><header><span data-testid="conversation-info-header-chat-title">${titlu}</span></header><div data-testid="conversation-panel-messages">${randuri}</div></div>${afara}${panouNr}`, { runScripts: 'outside-only' }).window
  const derulate = []
  w.Element.prototype.scrollIntoView = function () { derulate.push(this) }
  return { aduce: w.eval('(' + aduceSrc + ')'), derulate, w }
}
const arg = (k) => ({ id: id(k), titlu: T, cifre: '40710000001' })
let pg = pagina()
ok(pg.aduce(arg(2)) === true && pg.derulate.length === 1 && pg.derulate[0].getAttribute('role') === 'row' && pg.derulate[0].querySelector('[data-id]').getAttribute('data-id') === id(2), 'identitate confirmată + id unic în #main: rândul lui e adus în ecran')
pg = pagina({ randuri: r0a(2) })
ok(pg.aduce({ ...arg(2), id: id(2).slice(0, -1) }) === false && pg.derulate.length === 0, 'prefixul unui id (singurul rând care îl conține) nu se potrivește: comparație exactă pe atribut')
pg = pagina({ randuri: r0a(1) + r0a(2) + r0a(2) })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, 'același id de două ori în #main: nimic derulat')
pg = pagina({ randuri: r0a(1), afara: `<div id="lateral">${r0a(2)}</div>` })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, 'id-ul doar în afara #main: nimic derulat')
pg = pagina({ titlu: 'Alt Contact' })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, 'alt titlu în antet: nimic derulat')
pg = pagina({ panouNr: '' })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, '„Detalii contact” închis: nimic derulat')
pg = pagina({ panouNr: NRP.replace('001', '002') })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, 'alt număr în „Detalii contact” (contact omonim): nimic derulat')
pg = pagina({ panouNr: NRP.replace('</span></span>', '</span><span>+40 710 000 002</span></span>') })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, 'două numere diferite în panou: nimic derulat')

} catch (e) {
  // DOAR accesul la date lipsă (TypeError: rând / mesaj / rezultat așteptat inexistent) e verificare picată; orice altă excepție = INFRA
  if (!(e instanceof TypeError)) infra('excepție neașteptată în probă: ' + ((e && e.name) || 'Error'))
  esec++; console.log('  NU  verificare întreruptă de date lipsă: ' + e.name + ' (' + String(e.message || '').slice(0, 80) + ')')
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
