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
const sursaPy = (nume) => { const i = pySrc.indexOf(nume + ' = r"""'); return i >= 0 ? pySrc.slice(i + nume.length + 7, pySrc.indexOf('"""', i + nume.length + 7)) : null }
// _JS_ADUCE / _JS_EXTINDE primesc in Python textul lui _JS_TEXT_PANOU si _JS_MARCAJ_GRUP in locul marcajelor __JS_...__ (aceeasi inlocuire aici)
const cuGrup = (s) => s === null ? null : s.split('__JS_TEXT_PANOU__').join(sursaPy('_JS_TEXT_PANOU')).split('__JS_MARCAJ_GRUP__').join(sursaPy('_JS_MARCAJ_GRUP')).split('__JS_CANDIDATI_PANOU__').join(sursaPy('_JS_CANDIDATI_PANOU'))
  .split('__JS_TITLU_COMPARABIL__').join(sursaPy('_JS_TITLU_COMPARABIL'))
const aduceSrc = cuGrup(sursaPy('_JS_ADUCE'))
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
// jak #1503 r2: PERSOANELE rămân pe antetul EXACT (doar grupurile compară pe titluComparabil): NBSP / două spații față de titlul confirmat = refuz
for (const tv of ['Contact' + ch(0xA0) + 'Unu', 'Contact  Unu', ' Contact Unu']) {
  pg = pagina({ titlu: tv })
  ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, `persoana: antetul ${JSON.stringify(tv)} față de ${JSON.stringify(T)} = nimic derulat (comparație exactă)`)
}
pg = pagina({ panouNr: '' })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, '„Detalii contact” închis: nimic derulat')
pg = pagina({ panouNr: NRP.replace('001', '002') })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, 'alt număr în „Detalii contact” (contact omonim): nimic derulat')
pg = pagina({ panouNr: NRP.replace('</span></span>', '</span><span>+40 710 000 002</span></span>') })
ok(pg.aduce(arg(2)) === false && pg.derulate.length === 0, 'două numere diferite în panou: nimic derulat')

console.log('4. extinderea unui mesaj restrâns (_JS_EXTINDE din wa_colector.py): doar butonul LUI, cu identitatea verificată în același apel')
const extSrc = cuGrup(sursaPy('_JS_EXTINDE')), efSrc = sursaPy('_JS_EFECTE')
ok(extSrc !== null && extSrc.trim().startsWith('(a) =>') && efSrc !== null && efSrc.trim().startsWith('() =>'), '_JS_EXTINDE și _JS_EFECTE găsite în wa_colector.py')
// forma reală (sonda 09.12.2026): DIV role=button data-testid=caption-read-more-button, fără copii, eticheta „Afişează mai mult” (ş cu sedilă), frate cu textul
// trunchiat (terminat cu „…”) în DIV.copyable-text[data-pre-plain-text], în msg-container, în elementul cu data-id
const BUT = 'Afi' + ch(0x15F) + 'ează mai mult'
const buton = (eticheta = BUT, extra = '') => `<div role="button" tabindex="0" data-testid="caption-read-more-button"${extra}>${eticheta}</div>`
const rRestr = (k, { b = buton(), afara = '', cont = true } = {}) => `<div role="row"><div data-id="${id(k)}" data-testid="conv-msg-${id(k)}">` +
  (cont ? `<div><div data-testid="msg-container"><div class="copyable-text" data-pre-plain-text="[10:07, 06.12.2026] Asistent: "><div>${sel('<span>Început' + ch(0x2026) + '</span>')}${b}</div></div></div></div>` : `<div>${b}</div>`) +
  `${afara}</div></div>`
const paginaExt = ({ titlu = T, panouNr = NRP, randuri = rRestr(7) + r0a(8), afara = '' } = {}) => {
  const w = new JSDOM(`<!doctype html><div id="main"><header><span data-testid="conversation-info-header-chat-title">${titlu}</span></header><div data-testid="conversation-panel-messages">${randuri}</div></div>${afara}${panouNr}`,
    { runScripts: 'outside-only', url: 'https://web.whatsapp.com/' }).window
  const apasate = []
  w.document.addEventListener('click', (e) => apasate.push(e.target), true)
  return { extinde: w.eval('(' + extSrc + ')'), efecte: w.eval('(' + efSrc + ')'), apasate, w }
}
const argE = (k = 7) => ({ id: id(k), titlu: T, cifre: '40710000001' })
let pe = paginaExt()
let re = pe.extinde(argE())
ok(re.apasat === true && pe.apasate.length === 1 && pe.apasate[0].getAttribute('data-testid') === 'caption-read-more-button' && pe.apasate[0].closest('[data-id]').getAttribute('data-id') === id(7),
  'forma reală: exact butonul mesajului cerut, o singură apăsare')
ok(re.apasat === true && JSON.stringify(re.efecte) === JSON.stringify(pe.efecte()) && re.efecte.adresa === 'https://web.whatsapp.com/' && re.efecte.dialoguri === 0 && re.efecte.meniuri === 0,
  'efectele de dinainte (adresa, dialoguri, meniuri) = cele citite de _JS_EFECTE')
const cap = extractor(pe.w.document).randuri
ok(cap[0].restrans === true && JSON.stringify(cap[0].parti) === JSON.stringify(['Început' + ch(0x2026)]) && cap[0].pre === '[10:07, 06.12.2026] Asistent: ', 'extractorul pe forma reală: restrâns, eticheta butonului NU intră în text, data-pre-plain-text exterior')
pe = paginaExt({ randuri: rRestr(7) + rRestr(8) }); re = pe.extinde(argE(8))
ok(re.apasat === true && pe.apasate.length === 1 && pe.apasate[0].closest('[data-id]').getAttribute('data-id') === id(8), 'două mesaje restrânse: se apasă doar butonul celui cerut')
for (const [et, okEt] of [['Citește mai mult', true], ['Cite' + ch(0x15F) + 'te mai mult', true], ['Read more', true], ['Afișează mai mult', true], ['Șterge mesajul', false], ['Afişează mai mult acum', false], ['', false]]) {
  pe = paginaExt({ randuri: rRestr(7, { b: buton(et) }) }); re = pe.extinde(argE())
  ok(re.apasat === okEt && pe.apasate.length === (okEt ? 1 : 0) && (okEt || re.motiv === 'ETICHETA'), `eticheta „${et}”: ${okEt ? 'apăsat' : 'refuz ETICHETA, nimic apăsat'}`)
}
const refuz = (nume, motiv, opt, a = argE()) => {
  const p = paginaExt(opt); const r = p.extinde(a)
  ok(r.apasat === false && r.motiv === motiv && p.apasate.length === 0, `${nume}: refuz ${motiv}, nimic apăsat` + (r.apasat ? ' (APĂSAT)' : ` (${r.motiv})`))
}
refuz('butonul lipsește', 'FARA_BUTON', { randuri: rRestr(7, { b: '' }) })
refuz('două butoane în mesaj', 'BUTON', { randuri: rRestr(7, { b: buton() + buton() }) })
refuz('butonul în afara bulei (în rând, nu în msg-container)', 'BUTON', { randuri: rRestr(7, { b: '', afara: buton() }) })
refuz('mesaj fără msg-container', 'BUTON', { randuri: rRestr(7, { cont: false }) })
refuz('butonul într-un link', 'FORMA', { randuri: rRestr(7, { b: '<a href="https://exemplu.invalid/">' + buton() + '</a>' }) })
refuz('butonul în textul mesajului (span.selectable-text)', 'FORMA', { randuri: rRestr(7, { b: sel(buton()) }) })
refuz('butonul într-un câmp editabil', 'FORMA', { randuri: rRestr(7, { b: '<div contenteditable="true">' + buton() + '</div>' }) })
refuz('butonul cu copii', 'FORMA', { randuri: rRestr(7, { b: `<div role="button" data-testid="caption-read-more-button"><span>${BUT}</span></div>` }) })
refuz('butonul fără role=button', 'FORMA', { randuri: rRestr(7, { b: `<div data-testid="caption-read-more-button">${BUT}</div>` }) })
refuz('alt titlu în antet', 'TITLU', { titlu: 'Alt Contact' })
refuz('persoana: antetul cu NBSP față de titlul confirmat (comparație exactă; jak #1503 r2)', 'TITLU', { titlu: 'Contact' + ch(0xA0) + 'Unu' })
refuz('„Detalii contact” închis', 'PANOU', { panouNr: '' })
refuz('alt număr în „Detalii contact”', 'NUMAR', { panouNr: NRP.replace('001', '002') })
refuz('două numere în panou', 'NUMAR', { panouNr: NRP.replace('</span></span>', '</span><span>+40 710 000 002</span></span>') })
refuz('același id de două ori în #main', 'RAND', { randuri: rRestr(7) + rRestr(7) })
refuz('id-ul doar în afara #main', 'RAND', { randuri: r0a(8), afara: `<div id="lateral">${rRestr(7)}</div>` })
refuz('prefixul unui id (singurul rând care îl conține)', 'RAND', { randuri: rRestr(7) }, { ...argE(), id: id(7).slice(0, -1) })
pe = paginaExt(); pe.w.document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div><div role="menu"></div>')
ok(pe.efecte().dialoguri === 1 && pe.efecte().meniuri === 1, '_JS_EFECTE vede un dialog / meniu deschis (cititorul compară înainte / după)')

console.log('5. bara laterală (wa_lista_propunere.py): starea listei și titlurile, doar citire')
const lpSrc = readFileSync(join(ROOT, 'scripts/wa/wa_lista_propunere.py'), 'utf8')
const sursaLp = (nume) => { const i = lpSrc.indexOf(nume + ' = r"""'); return i >= 0 ? lpSrc.slice(i + nume.length + 7, lpSrc.indexOf('"""', i + nume.length + 7)) : null }
const stareSrc = sursaLp('_JS_BARA_STARE'), citSrc = sursaLp('_JS_BARA_CITESTE')
ok(stareSrc !== null && citSrc !== null, '_JS_BARA_STARE și _JS_BARA_CITESTE găsite în wa_lista_propunere.py')
// forma reală (sonda 09.12.2026): filtrele = butoane aria-pressed în #side; #pane-side > [role=grid aria-rowcount] > [role=row] (76 px, virtualizate) cu
// [data-testid=cell-frame-title] span[title] = numele și [data-testid=last-msg-status][title] = previzualizarea (nu e nume)
const chip = (t, apasat) => `<button aria-pressed="${apasat}">${t}</button>`
const rBara = (nume, poz) => `<div role="row" data-testid="list-item-0" data-top="${poz}"><div data-testid="cell-frame-container"><div data-testid="cell-frame-title"><span dir="auto" title="${nume}">${nume}</span></div>` +
  `<div data-testid="cell-frame-secondary"><span data-testid="last-msg-status" title="Previzualizare: text">Previzualizare: text</span></div></div></div>`
const bara = ({ chips = chip('Toate', true) + chip('Necitite 6', false) + chip('Grupuri 5', false), cautare = '', randuri = rBara('Contact A', 1000) + rBara('Grup B', 1076) + '<div role="row" data-top="1152"></div>', rc = '28', grile = 1, scroll = 994 } = {}) => {
  const w = new JSDOM(`<!doctype html><div id="side"><input type="text" value="${cautare}">${chips}<div id="pane-side">` +
    Array.from({ length: grile }, () => `<div role="grid" aria-rowcount="${rc}">${randuri}</div>`).join('') + '</div></div>', { runScripts: 'outside-only' }).window
  const ps = w.document.querySelector('#pane-side')
  Object.defineProperty(ps, 'scrollTop', { value: scroll, writable: true })
  ps.getBoundingClientRect = () => ({ top: 100, bottom: 994, left: 0, right: 400, width: 400, height: 894 })
  w.Element.prototype.getBoundingClientRect = function () { const t = Number(this.getAttribute('data-top') || 0); return { top: 100 + t - scroll, bottom: 176 + t - scroll, left: 0, right: 400, width: 400, height: 76 } }
  return { stare: w.eval('(' + stareSrc + ')'), citeste: w.eval('(' + citSrc + ')') }
}
let bs = bara()
ok(JSON.stringify(bs.stare()) === JSON.stringify({ pozitie: 994, toate: true, cautare_goala: true, total: 28 }), 'starea: poziția, filtrul „Toate” apăsat, căutarea goală, numitorul aria-rowcount' + ` (${JSON.stringify(bs.stare())})`)
ok(JSON.stringify(bs.citeste()) === JSON.stringify([{ titlu: 'Contact A', pozitie: 1000 }, { titlu: 'Grup B', pozitie: 1076 }, { titlu: null, pozitie: 1152 }]),
  'titlurile din cell-frame-title (nu previzualizarea), poziția absolută în listă, rândul fără titlu = null' + ` (${JSON.stringify(bs.citeste())})`)
ok(bara({ chips: chip('Toate', false) + chip('Necitite 6', true) }).stare().toate === false, 'alt filtru activ: toate = false')
ok(bara({ chips: chip('Necitite 6', false) }).stare().toate === false, 'fără butonul „Toate”: toate = false')
ok(bara({ cautare: 'Ion' }).stare().cautare_goala === false, 'căutare activă: cautare_goala = false')
ok(bara({ rc: '' }).stare().total === null && bara({ rc: '2x' }).stare().total === null && bara({ grile: 2 }).stare().total === null, 'numitor lipsă / invalid / două grile: total null (unealta refuză)')

console.log('6. formele din trecerea pe 15 conversații (09.12.2026): cont de afaceri, emoji, mesaj șters, afișare unică, mesaje temporare')
// panoul „Detalii contact” al unui cont DE AFACERI (forma sondată): numărul în cardul „despre și număr” (container_with_separator > selectable-text > span > span),
// fără contact-info-secondary-title; în lista grupurilor comune (listitem / chat-subtitle) apar numerele ALTOR oameni — nu intră
const NRB = (nr = '+40 710 000 001', extra = '') => `<div data-testid="drawer-right"><div data-testid="chat-info-drawer"><div data-testid="contact-info-header"><span>Detaliile contactului</span></div>` +
  `<section><div data-testid="business-top-card-name-title"><div><span data-testid="selectable-text">${T}</span></div></div><div>Altă afacere</div><div><span>Închis azi</span></div></section>` +
  `<div><section><div><div data-testid="container_with_separator"><div><div><span data-testid="selectable-text" class="selectable-text copyable-text"><span><span>${ch(0x202A)}${nr}${ch(0x202C)}</span></span></span></div></div></div></div></section></div>${extra}` +
  `<div data-testid="list-item-0" role="listitem"><div data-testid="cell-frame-secondary"><div data-testid="chat-subtitle"><span data-testid="selectable-text" title="A, B, +40 710 000 009, Tu">A, B, +40 710 000 009, Tu</span></div></div></div>` +
  `<div data-testid="list-item-1" role="listitem"><div data-testid="container_with_separator"><span data-testid="selectable-text"><span>+40 710 000 009</span></span></div></div></div></div>`
const SS = ch(0x15F), TT = ch(0x163)
const STERS_TU = 'Ai ' + SS + 'ters acest mesaj', STERS_EL = 'Acest mesaj a fost ' + SS + 'ters'
const UNICA = 'Ai primit un mesaj cu afi' + SS + 'are unic' + ch(0x103) + '. Pentru mai mult' + ch(0x103) + ' confiden' + TT + 'ialitate, ' + ch(0xEE) + 'l po' + TT + 'i deschide doar de pe telefon.'
const TEMP = `${T} folose${SS}te un timer implicit pentru mesajele temporare ${ch(0xEE)}n conversa${TT}iile noi. Mesajele noi vor disp${ch(0x103)}rea din aceast${ch(0x103)} conversa${TT}ie.`
const icon = (t) => `<span aria-hidden="true"><svg viewBox="0 0 24 24"><title>${t}</title><path></path></svg></span>`
const ascunsa = (o) => `<span><span aria-hidden="true"><span>${o}</span></span></span>`
const fara = (iconita, text, o, buton = '') => `<div>${iconita ? icon(iconita) : ''}<div>${text}</div>${buton}${ascunsa(o)}</div>`
const emoji = (...e) => '<div data-testid="selectable-text" dir="ltr">' + e.map((x) => `<span><img alt="${x}" data-testid="selectable-text" src="data:,"></span>`).join('') + '</div>'
const HTML2 = [
  // 0: notificarea de sistem a mesajelor temporare (cu id), textul în span[dir]; „Setează-ţi propriul timer implicit.” nu intră
  `<div role="row"><div data-id="${id(20)}" data-testid="conv-msg-${id(20)}"><div><div data-testid="msg-notification-container"><div><span data-testid="system_message"><div>${icon('wds-ic-disappearing-messages')}</div><span dir="ltr">${TEMP}</span><span>Seteaz${ch(0x103)}-${TT}i propriul timer implicit.</span></span></div></div></div></div></div>`,
  // 1: mesaj doar cu emoji (fără span.selectable-text): DIV[data-testid=selectable-text] > span > img
  rand(21, bula({ lat: 'st', eticheta: T + ':', pre: `[10:01, 06.12.2026] ${T}: `, coada: 'in', ora: '10:01', corp: emoji(ch(0x1F600), ch(0x1F44D)) })),
  // 2: „Ai şters acest mesaj” (trimis, fără bife), iconița ic-block + ora ascunsă în bulă
  //    (msg-meta cu un text în plus, „Editat”: nu intră în notă)
  rand(22, bula({ lat: 'dr', out: false, al: 'flex-end', ora: 'Editat 10:02', corp: fara('ic-block', STERS_TU, '10:02') })),
  // 3: afișare unică primită: iconița wds-ic-view-once, textul, butonul „Află mai multe” (nu intră în notă)
  rand(23, bula({ lat: 'st', eticheta: T + ':', ora: '10:03', corp: fara('wds-ic-view-once', UNICA, '10:03', '<button>Află mai multe</button>') })),
  // 4: textul ștergerii FĂRĂ iconiță = nerecunoscut (un singur semnal)
  rand(24, bula({ lat: 'st', ora: '10:04', corp: fara('', STERS_EL, '10:04') })),
  // 5: mesaj obișnuit cu un DIV[data-testid=selectable-text] în plus (ex. citat): textul vine DOAR din span.selectable-text, ca înainte
  rand(25, bula({ lat: 'st', eticheta: T + ':', pre: `[10:05, 06.12.2026] ${T}: `, ora: '10:05', corp: '<div data-testid="selectable-text"><span>citat</span></div>' + sel('<span>normal</span>') })),
  // 6: „Acest mesaj a fost şters” (primit) cu ic-block
  rand(26, bula({ lat: 'st', eticheta: T + ':', ora: '10:06', corp: fara('ic-block', STERS_EL, '10:06') })),
  // 7: ultimul mesaj datat
  rand(27, bula({ lat: 'st', pre: `[10:07, 06.12.2026] ${T}: `, ora: '10:07', corp: sel('<span>ultimul</span>') })),
].join('')
const pag2 = (drawer, html = HTML2) => {
  const w = new JSDOM(`<!doctype html><div id="main"><header><span data-testid="conversation-info-header-chat-title">${T}</span></header><div data-testid="conversation-panel-messages">${html}</div></div>${drawer}`).window
  w.Element.prototype.getBoundingClientRect = W.Element.prototype.getBoundingClientRect
  return w.document
}
const c2 = extractor(pag2(NRB()))
const R2 = c2.randuri
ok(c2.panou === true && JSON.stringify(c2.numere) === JSON.stringify(['+40 710 000 001']), 'cont de afaceri: numărul din cardul „despre și număr”, fără marcaje; numerele din lista grupurilor comune NU intră' + ` (${JSON.stringify(c2.numere)})`)
ok(JSON.stringify(extractor(pag2(NRB('+40 710 000 001', '<div data-testid="container_with_separator"><span data-testid="selectable-text">+40 710 000 002</span></div>'))).numere) === JSON.stringify(['+40 710 000 001', '+40 710 000 002']),
  'un al doilea număr (diferit) în panou e raportat (colectorul refuză: toate numerele trebuie să fie cel cerut)')
ok(R2[0].sistem === true && R2[0].brut === TEMP, 'notificarea mesajelor temporare: mesaj de sistem, textul din span[dir] (fără „Setează-ţi…”)')
ok(JSON.stringify(R2[1].parti) === JSON.stringify([ch(0x1F600) + ch(0x1F44D)]), 'mesajul doar cu emoji: textul = emoji-urile (img alt) din DIV[data-testid=selectable-text]' + ` (${JSON.stringify(R2[1].parti)})`)
ok(R2[2].icone.includes('ic-block') && JSON.stringify(R2[2].nota) === JSON.stringify([STERS_TU]) && R2[2].parti.length === 0, 'mesajul șters: iconița ic-block + nota = exact textul bulei (fără ora ascunsă / msg-meta)' + ` (${JSON.stringify(R2[2].nota)})`)
ok(R2[3].icone.includes('wds-ic-view-once') && JSON.stringify(R2[3].nota) === JSON.stringify([UNICA]), 'afișarea unică: iconița + textul, fără butonul „Află mai multe”' + ` (${JSON.stringify(R2[3].nota)})`)
ok(JSON.stringify(R2[5].parti) === JSON.stringify(['normal']), 'mesajul obișnuit: textul DOAR din span.selectable-text (neschimbat), DIV-ul în plus ignorat' + ` (${JSON.stringify(R2[5].parti)})`)
ok(R2[1].nota.length === 0 && R2[5].nota.length === 0 && R2[0].nota.length === 0, 'nota doar la bulele fără text / media')
ok(R[1].icone.includes('tail-out') && !R[1].icone.includes('wds-ic-read'), 'iconițele rândului fără cele din msg-meta (bifele)' + ` (${JSON.stringify(R[1].icone)})`)
const multe = extractor(pag2(NRB(), rand(30, bula({ lat: 'st', ora: '10:30', corp: '<div>' + Array.from({ length: 7 }, (_, i) => `<div>t${i}</div>`).join('') + '</div>' })))).randuri[0]
ok(JSON.stringify(multe.nota) === '["<multe>"]', 'peste 6 texte în bulă: nota = „<multe>” (nerecunoscut), nu o listă tăiată' + ` (${JSON.stringify(multe.nota)})`)
let py2 = null
try {
  py2 = JSON.parse(execFileSync('bash', ['-c', 'command -v "$1" >/dev/null || exit 127; exec "$1" -X utf8 -c "$2" "$3" "$4"', '_', process.env.WA_PROBA_PYTHON || 'python3', PY, join(ROOT, 'scripts/wa'), T],
    { input: JSON.stringify(c2), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }))
} catch (e) {
  if (e && (e.code || e.status === null || e.status === undefined || e.status === 127 || e.status === 126)) infra('procesul Python nu a pornit (' + (e.code || 'cod ' + e.status) + ')')
  if (e.status === 3) infra('initializarea Python a picat (' + String(e.stderr || '').trim().slice(0, 80) + ')')
}
ok(py2 !== null, 'Python a clasificat a doua captură')
ok(JSON.stringify(py2.cat) === JSON.stringify(['nemesaj', 'persistabile', 'nemesaj', 'ora_de_dedus', 'nerecunoscut', 'persistabile', 'nemesaj', 'persistabile']), 'categoriile formelor noi' + ` (${py2.cat.join(',')})`)
const lot2 = Object.fromEntries(py2.lot.map((m) => [m.cheie_sursa, m]))
ok(py2.numar.antet_nepotrivit === 0 && lot2[id(21)] && lot2[id(21)].text === ch(0x1F600) + ch(0x1F44D) && lot2[id(21)].tip === 'text', 'cap-coadă: identitatea confirmată din panoul de afaceri; emoji-urile persistate ca text')
ok(lot2[id(23)] && lot2[id(23)].tip === 'altul' && lot2[id(23)].text === undefined && lot2[id(23)].directie === 'primit' && lot2[id(23)].ora_mesaj === '2026-12-06T08:03:00Z', 'afișarea unică: salvată cu tipul „altul”, fără text, ora dedusă')
ok(!lot2[id(22)] && !lot2[id(26)] && py2.numar.sterse === 2 && py2.numar.afisare_unica === 1 && py2.numar.nerecunoscut === 1, 'mesajele șterse nu se salvează (numărate „sterse”), textul fără iconiță rămâne nerecunoscut (semnalat)')
const c3 = extractor(pag2(NRB('+40 710 000 002')))
ok(JSON.stringify(c3.numere) === '["+40 710 000 002"]', 'alt număr în cardul de afaceri: raportat ca atare (colectorul refuză identitatea)')
let pa = pagina({ panouNr: NRB() })
ok(pa.aduce(arg(2)) === true && pa.derulate.length === 1, '_JS_ADUCE: identitatea confirmată din panoul contului de afaceri')
pa = pagina({ panouNr: NRB('+40 710 000 002') })
ok(pa.aduce(arg(2)) === false && pa.derulate.length === 0, '_JS_ADUCE: alt număr în cardul de afaceri = nimic derulat')
pa = pagina({ panouNr: NRB('+40 710 000 001', '<div data-testid="container_with_separator"><span data-testid="selectable-text">+40 710 000 002</span></div>') })
ok(pa.aduce(arg(2)) === false && pa.derulate.length === 0, '_JS_ADUCE: două numere diferite în panoul de afaceri = nimic derulat')
let px = paginaExt({ panouNr: NRB() }); let rx = px.extinde(argE())
ok(rx.apasat === true && px.apasate.length === 1, '_JS_EXTINDE: identitatea confirmată din panoul contului de afaceri')
refuz('_JS_EXTINDE: alt număr în cardul de afaceri', 'NUMAR', { panouNr: NRB('+40 710 000 002') })
refuz('_JS_EXTINDE: numărul altcuiva doar în lista grupurilor comune', 'NUMAR', { panouNr: NRB().replace('+40 710 000 001', 'fara numar') })

console.log('7. căutarea din bara laterală (_JS_CAUTARE / _JS_MAIN / _JS_APLICATIE din wa_colector.py): deschiderea fără reîncărcarea paginii')
// DOM SINTETIC după forma barei laterale sondată pentru lista de urmărire (#side cu caseta, #pane-side cu rânduri [data-testid=cell-frame-title] span[title]);
// antetele secțiunilor rezultatelor („Conversaţii” / „Mesaje” / „Contacte”) NU au fost sondate pe DOM-ul real: proba acoperă ambele forme (rând fără titlu /
// element simplu între rânduri) și regula de refuz; caseta de scris mesaje din #main nu e niciodată numărată
const cautSrc = sursaPy('_JS_CAUTARE'), mainSrc = sursaPy('_JS_MAIN'), aplSrc = sursaPy('_JS_APLICATIE')
ok(cautSrc !== null && cautSrc.trim().startsWith('(a) =>') && mainSrc !== null && mainSrc.trim().startsWith('() =>') && aplSrc !== null && aplSrc.trim().startsWith('() =>'),
  '_JS_CAUTARE, _JS_MAIN și _JS_APLICATIE găsite în wa_colector.py')
const Q = '40710000001'
const CONVS = 'Conversa' + ch(0x163) + 'ii'                                   // „Conversaţii” (ţ cu sedilă, ca restul textelor WhatsApp)
const rC = (titlu, prev = 'ultimul mesaj') => `<div role="listitem"><div data-testid="cell-frame-container"><div data-testid="cell-frame-title"><span dir="auto" title="${titlu}">${titlu}</span></div>` +
  `<div data-testid="cell-frame-secondary"><span title="${prev}">${prev}</span></div></div></div>`
const ant = (t, rand = true) => rand ? `<div role="listitem"><div><div>${t}</div></div></div>` : `<div><span>${t}</span></div>`
const paginaC = ({ caseta = Q, input = false, lista = ant(CONVS) + rC(T) + ant('Mesaje') + rC(T, 'numărul meu e ' + Q), casete = 1, pane = true, main = '' } = {}) => {
  const box = input ? `<input type="text" value="${caseta}">` : `<div contenteditable="true" role="textbox" data-tab="3"><p><span>${caseta}</span></p></div>`
  const w = new JSDOM(`<!doctype html><div id="app"><div id="side"><header></header><div>${Array.from({ length: casete }, () => box).join('')}</div>` +
    (pane ? `<div id="pane-side"><div role="grid">${lista}</div></div>` : '') + `</div><div id="main"><header><span data-testid="conversation-info-header-chat-title">${T}</span></header>` +
    `<div>${main}</div><footer><div contenteditable="true" role="textbox"><p>ciorna</p></div></footer></div></div>`, { runScripts: 'outside-only' }).window
  return { caut: w.eval('(' + cautSrc + ')'), main: w.eval('(' + mainSrc + ')'), apl: w.eval('(' + aplSrc + ')'), w }
}
const J_ = (x) => JSON.stringify(x)
let pc = paginaC()
let ic = pc.caut({ index: null })
ok(J_(ic) === J_({ caseta: Q, sectiuni: ['conv', 'mesaje'], rezultate: [{ sectiune: 'conv', titlu: T }, { sectiune: 'mesaje', titlu: T }] }),
  'citirea: caseta (doar cea din #side; caseta de mesaje din #main nu contează), secțiunile în ordine, rezultatul din „Mesaje” marcat ca atare' + ` (${J_(ic)})`)
// alegerea (a.index = număr) întoarce {rand, info}: rândul de apăsat (sau null) + lista recitită în ACELAȘI apel (cititorul o compară cu lista stabilă)
const alege = (p, a) => { const r = p.caut(a); return r && typeof r === 'object' && 'rand' in r ? r.rand : 'FORMA' }
let ra = pc.caut({ index: 0, titlu: T, caseta: Q })
let el = ra && ra.rand
ok(el && el.getAttribute('role') === 'listitem' && el.querySelector('[data-testid="cell-frame-title"] span[title]').getAttribute('title') === T && el.closest('#pane-side'),
  'alegerea: rândul rezultatului din „Conversaţii” (elementul de apăsat, în #pane-side)')
ok(ra && J_(ra.info) === J_(ic), 'alegerea întoarce și lista recitită în același apel (identică cu citirea)')
ok(alege(pc, { index: 1, titlu: T, caseta: Q }) === null, 'rezultatul din „Mesaje” nu se întoarce niciodată (ar deschide conversația la un mesaj vechi)')
ok(alege(pc, { index: 0, titlu: T, caseta: Q + '9' }) === null, 'caseta schimbată între citire și alegere: nimic')
ok(alege(pc, { index: 0, titlu: 'Alt Contact', caseta: Q }) === null && alege(pc, { index: 7, titlu: T, caseta: Q }) === null, 'alt titlu / index inexistent: nimic')
ok(alege(paginaC({ lista: ant(CONVS) + rC(T) + rC('Ion') }), { index: 0, titlu: 'Ion', caseta: Q }) === null, 'titlul cerut există (unic) în „Conversaţii”, dar pe alt rând decât indexul: nimic')
ok(alege(paginaC({ lista: ant(CONVS) + rC(T) + rC(T) }), { index: 0, titlu: T, caseta: Q }) === null, 'același titlu de două ori în „Conversaţii”: nimic (ambiguu)')
// jak r1 P1-2: un antet necunoscut ca element SIMPLU (nu rând), de ex. „Mesaje (2)”, nu moștenește secțiunea anterioară; titlurile SVG nu contează
ic = paginaC({ lista: ant(CONVS) + rC('Ion') + ant('Mesaje (2)', false) + rC(T) }).caut({ index: null })
ok(J_(ic.sectiuni) === J_(['conv', 'necunoscuta']) && J_(ic.rezultate) === J_([{ sectiune: 'conv', titlu: 'Ion' }, { sectiune: 'necunoscuta', titlu: T }]),
  'antet necunoscut ca element simplu („Mesaje (2)”): rezultatul de după el nu e „Conversaţii”' + ` (${J_(ic)})`)
ok(alege(paginaC({ lista: ant(CONVS) + rC('Ion') + ant('Mesaje (2)', false) + rC(T) }), { index: 1, titlu: T, caseta: Q }) === null, '… și nu se întoarce la alegere')
ic = paginaC({ lista: ant(CONVS) + `<div>Mesaje <span>(2)</span></div>` + rC(T) }).caut({ index: null })
ok(J_(ic.rezultate) === J_([{ sectiune: 'necunoscuta', titlu: T }]), 'antet necunoscut cu text amestecat (text + element): tot necunoscut' + ` (${J_(ic.rezultate)})`)
ic = paginaC({ lista: `<div role="listitem"><div>${CONVS}<span><svg><title>ic-chevron</title></svg></span></div></div>` + rC(T) }).caut({ index: null })
ok(J_(ic.rezultate) === J_([{ sectiune: 'conv', titlu: T }]), 'titlul SVG al unei iconițe din antet nu e text (secțiunea rămâne „Conversaţii”)' + ` (${J_(ic.rezultate)})`)
ic = paginaC({ lista: `<div role="listitem"><div>Conversa<b>${ch(0x163)}ii</b></div></div>` + rC(T) }).caut({ index: null })
ok(J_(ic.rezultate) === J_([{ sectiune: 'conv', titlu: T }]), 'antetul cu textul împărțit în mai multe elemente: recunoscut' + ` (${J_(ic.rezultate)})`)
ic = paginaC({ input: true }).caut({ index: null })
ok(ic.caseta === Q && J_(ic.sectiuni) === J_(['conv', 'mesaje']), 'caseta ca <input type=text>: valoarea ei')
ic = paginaC({ lista: ant(CONVS, false) + rC(T) + ant('Mesaje', false) + rC('Alt Contact') }).caut({ index: null })
ok(J_(ic.rezultate) === J_([{ sectiune: 'conv', titlu: T }, { sectiune: 'mesaje', titlu: 'Alt Contact' }]), 'antetele ca elemente simple între rânduri (nu rânduri): aceleași secțiuni' + ` (${J_(ic.rezultate)})`)
ic = paginaC({ lista: ant('Chats') + rC('Mesaje', 'Mesaje') + rC(T) + ant('Contacts') + rC('Ion') }).caut({ index: null })
ok(J_(ic) === J_({ caseta: Q, sectiuni: ['conv', 'contacte'], rezultate: [{ sectiune: 'conv', titlu: 'Mesaje' }, { sectiune: 'conv', titlu: T }, { sectiune: 'contacte', titlu: 'Ion' }] }),
  'o conversație numită „Mesaje” (titlu / previzualizare) nu e antet; „Chats” / „Contacts” recunoscute' + ` (${J_(ic)})`)
ic = paginaC({ lista: ant('Conversa' + ch(0x21B) + 'ii') + rC('Ion') + ant('Nu sunt în agendă') + rC(T) }).caut({ index: null })
ok(J_(ic.sectiuni) === J_(['conv', 'necunoscuta']) && J_(ic.rezultate) === J_([{ sectiune: 'conv', titlu: 'Ion' }, { sectiune: 'necunoscuta', titlu: T }]),
  'un antet necunoscut (rând fără titlu cu alt text): rezultatele de după el nu sunt „Conversaţii”' + ` (${J_(ic)})`)
ok(alege(paginaC({ lista: ant(CONVS) + rC('Ion') + ant('Nu sunt în agendă') + rC(T) }), { index: 1, titlu: T, caseta: Q }) === null, 'rezultatul de după antetul necunoscut nu se întoarce')
ic = paginaC({ lista: rC(T) + rC('Ion') }).caut({ index: null })
ok(J_(ic.sectiuni) === '[]' && J_(ic.rezultate) === J_([{ sectiune: null, titlu: T }, { sectiune: null, titlu: 'Ion' }]), 'fără niciun antet recunoscut: secțiunile goale (colectorul trece pe rezervă)')
ok(paginaC({ casete: 2 }).caut({ index: null }) === null && paginaC({ casete: 0 }).caut({ index: null }) === null && paginaC({ pane: false }).caut({ index: null }) === null,
  'două casete / nicio casetă în #side / fără #pane-side: null (interfața lipsă)')
ok(paginaC({ caseta: '' }).caut({ index: null }).caseta === '', 'caseta goală citită ca „”')
ok(paginaC().apl() === true && paginaC({ pane: false }).apl() === false, '_JS_APLICATIE: lista conversațiilor prezentă / lipsă')
const mm = paginaC({ main: r0a(1) + r0a(2) })
mm.w.document.querySelector('#side').insertAdjacentHTML('beforeend', `<div data-id="${id(9)}"></div>`)
ok(J_(mm.main()) === J_({ titlu: T, ids: [id(1), id(2)] }), '_JS_MAIN: titlul antetului + id-urile rândurilor DOAR din #main' + ` (${J_(mm.main())})`)
// jak r2 P1: aducerea la mesajele recente (_JS_LA_CAPAT): panoul derulabil al rândurilor (jsdom fără layout: dimensiunile simulate) e derulat la capăt
const capSrc = sursaPy('_JS_LA_CAPAT')
ok(capSrc !== null && capSrc.trim().startsWith('() =>'), '_JS_LA_CAPAT găsit în wa_colector.py')
const paginaCap = (derulabil = true) => {
  const w = new JSDOM(`<!doctype html><div id="main"><header></header><div id="panou" style="overflow-y: auto"><div>${r0a(1) + r0a(2)}</div></div></div>`, { runScripts: 'outside-only' }).window
  const p = w.document.querySelector('#panou')
  let sus = 0
  Object.defineProperty(p, 'scrollHeight', { get: () => (derulabil ? 5000 : 800) })
  Object.defineProperty(p, 'clientHeight', { get: () => 800 })
  Object.defineProperty(p, 'scrollTop', { get: () => sus, set: (v) => { sus = Math.max(0, Math.min(v, (derulabil ? 5000 : 800) - 800)) } })
  return { cap: w.eval('(' + capSrc + ')'), p }
}
let pcap = paginaCap()
let rcap = pcap.cap()
ok(J_(rcap) === J_({ derulabil: true, sus: 4200, vizibil: 800, inaltime: 5000 }) && pcap.p.scrollTop === 4200, 'panoul derulat la capăt (scrollTop = scrollHeight - clientHeight)' + ` (${J_(rcap)})`)
ok(J_(paginaCap(false).cap()) === J_({ derulabil: false }), 'totul încape în ecran: niciun panou derulabil')

console.log('8. GRUPURILE (20270216a): „Info grup” capturat cu titlul și marcajul (fără membri), autorii pe rânduri, _JS_ADUCE / _JS_EXTINDE pe ramura de grup')
// forma panoului de grup e PRESUPUSĂ (nesondată pe DOM-ul real): același container drawer-right, data-testid group-info-drawer, titlul + „Grup · N membri”,
// lista membrilor în role=list / listitem (cu numerele ALTOR oameni: nu intră în textele panoului)
const TG = 'Grup  de proba - Lot1'
const MARCAJ = 'Grup ' + ch(0xB7) + ' 12 membri'
const PG = (titlu = TG, marcaj = MARCAJ) => `<div data-testid="drawer-right"><div data-testid="group-info-drawer"><div><span dir="auto">${ch(0x202A)}${titlu}${ch(0x202C)}</span></div>` +
  `<div><span>${marcaj}</span></div><div role="list"><div role="listitem"><span>+40 710 000 009</span><span>Ion Pop</span></div></div>` +
  `<button aria-label="${'Închide'}"><svg><title>x</title></svg></button></div></div>`
const randuriGrup = rand(31, bula({ lat: 'st', eticheta: 'Ion Pop:', pre: '[10:31, 06.12.2026] Ion Pop: ', coada: 'in', ora: '10:31', corp: sel('<span>primul</span>') })) +
  rand(32, bula({ lat: 'st', eticheta: '+40 712 345 678:', pre: '[10:32, 06.12.2026] +40 712 345 678: ', coada: 'in', ora: '10:32', corp: sel('<span>al doilea</span>') })) +
  rand(33, bula({ lat: 'dr', pre: '[10:33, 06.12.2026] Asistent: ', coada: 'out', ora: '10:33', corp: sel('<span>raspunsul</span>') }))
const domGrup = (panou = PG()) => new JSDOM(`<!doctype html><div id="main"><header><span data-testid="conversation-info-header-chat-title">${TG}</span></header>` +
  `<div data-testid="conversation-panel-messages">${randuriGrup}</div></div>${panou}`).window
const wg = domGrup()
const zeroG = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }
wg.Element.prototype.getBoundingClientRect = function () {
  const lat = this.getAttribute && this.getAttribute('data-lat')
  if (lat === 'st') return { ...zeroG, left: 10, right: 210, width: 200 }
  if (lat === 'dr') return { ...zeroG, left: 590, right: 790, width: 200 }
  if (this.getAttribute && this.getAttribute('data-testid') === 'conversation-panel-messages') return { ...zeroG, left: 0, right: 800, width: 800 }
  return zeroG
}
const capG = extractor(wg.document)
ok(capG.panou === true && J_(capG.numere) === '[]' && capG.panou_grup.includes(ch(0x202A) + TG + ch(0x202C)) && capG.panou_grup.includes(MARCAJ)
  && !capG.panou_grup.some((s) => /710 000 009|Ion Pop/.test(s)) && !capG.panou_grup.includes('x'),
  '„Info grup”: titlul BRUT (spațiile și marcajele de direcție păstrate; colectorul compară cu titlu_comparabil) și marcajul, fără lista membrilor și fără iconițe' + ` (${J_(capG.panou_grup)})`)
const PYG = `
import sys, json, datetime
sys.path.insert(0, sys.argv[1])
import wa_colector as C
c = json.load(sys.stdin)
acum = datetime.datetime(2026, 12, 6, 14, 0, tzinfo=datetime.timezone.utc)
p = C.planifica([c], None, sys.argv[2], acum, None, grup=True)
fara = C.planifica([dict(c, panou_grup=[sys.argv[2]], panou_grup_brut=[sys.argv[2]])], None, sys.argv[2], acum, None, grup=True)
fara_brut = C.planifica([dict(c, panou_grup_brut=[sys.argv[2]])], None, sys.argv[2], acum, None, grup=True)
print(json.dumps({"lot": p["lot"], "curat": p["curat"], "nepotrivit": fara["numar"]["antet_nepotrivit"], "nepotrivit_brut": fara_brut["numar"]["antet_nepotrivit"]}, ensure_ascii=False))
`
let pyg = null
try {
  pyg = JSON.parse(execFileSync('bash', ['-c', 'exec "$1" -X utf8 -c "$2" "$3" "$4"', '_', process.env.WA_PROBA_PYTHON || 'python3', PYG, join(ROOT, 'scripts/wa'), TG],
    { input: JSON.stringify(capG), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }))
} catch (e) { if (e && (e.code || e.status === 127)) infra('procesul Python nu a pornit'); pyg = null }
const lotG = Object.fromEntries((pyg?.lot || []).map((m) => [m.cheie_sursa, m]))
ok(pyg && pyg.curat === true && lotG[id(31)]?.autor_nume === 'Ion Pop' && lotG[id(31)]?.directie === 'primit' && lotG[id(32)]?.autor_numar === '40712345678'
  && lotG[id(32)]?.autor_nume === undefined && lotG[id(33)]?.directie === 'trimis' && lotG[id(33)]?.autor_nume === undefined,
  'cap-coadă (Python, grup): autorii pe mesajele primite (nume / număr), mesajul propriu fără autor, nimic „străin”' + ` (${J_(pyg?.lot?.map((m) => [m.directie, m.autor_nume, m.autor_numar]))})`)
ok(pyg && pyg.nepotrivit === 1, 'aceeași captură fără marcajul de grup în panou = instantaneu nepotrivit (nimic legat)')
ok(pyg && pyg.nepotrivit_brut === 1 && J_(capG.panou_grup_brut.slice(0, capG.panou_grup.length)) === J_(capG.panou_grup.map((s) => (s === null ? '<lung>' : s)))
  && capG.panou_grup_brut.slice(capG.panou_grup.length).every((s) => [...s].length <= 120 && !/710 000 009|Ion Pop/.test(s)),
  'marcajul DOAR în textele curățate (panou_grup_brut fără el) = nepotrivit; textele brute = întâi aceleași frunze (marcajele de direcție păstrate), apoi compusele scurte, fără membri' + ` (${J_(capG.panou_grup_brut)})`)
const pgG = ({ panou = PG(), randuri = r0a(41) + r0a(42), antet = TG } = {}) => {
  const w = new JSDOM(`<!doctype html><div id="main"><header><span data-testid="conversation-info-header-chat-title">${antet}</span></header><div data-testid="conversation-panel-messages">${randuri}</div></div>${panou}`, { runScripts: 'outside-only' }).window
  const derulate = []
  w.Element.prototype.scrollIntoView = function () { derulate.push(this) }
  return { aduce: w.eval('(' + aduceSrc + ')'), ext: w.eval('(' + extSrc + ')'), derulate, w }
}
const argG = (k) => ({ id: id(k), titlu: TG, cifre: null, grup: true })
let g = pgG()
ok(g.aduce(argG(42)) === true && g.derulate.length === 1, '_JS_ADUCE pe grup: titlul + „Info grup” (titlu + marcaj) confirmate: rândul adus în ecran')
g = pgG({ panou: PG(TG, 'Grup') })
ok(g.aduce(argG(42)) === false && g.derulate.length === 0, '_JS_ADUCE pe grup: panoul fără marcajul „N membri” = nimic derulat')
g = pgG({ panou: PG('Grup  de proba - Lot2') })
ok(g.aduce(argG(42)) === false && g.derulate.length === 0, '_JS_ADUCE pe grup: panoul altui grup = nimic derulat')
// 24.12.2026: titlul de grup comparat pe titluComparabil (= titlu_comparabil din Python): spațiile strânse / NBSP în panou sau în antet = ACELAȘI titlu
// (înainte: respins); alt text = alt titlu. a.titlu = textContent-ul antetului (cititorul îl trimite exact cum l-a citit)
const NBG = ch(0xA0), TGN = TG.split('  ').join(NBG + NBG)
g = pgG({ panou: PG(TG.replace('  ', ' ')) })
ok(g.aduce(argG(42)) === true && g.derulate.length === 1, '_JS_ADUCE pe grup: titlul din panou cu spațiile strânse = același titlu')
for (const [antet, panou] of [[TGN, TGN], [TGN, TG], [TG, TGN]]) {
  g = pgG({ antet, panou: PG(panou), randuri: rRestr(43) + r0a(44) })
  const a1 = g.aduce({ ...argG(44), titlu: antet }), d1 = g.derulate.length, e1 = g.ext({ ...argG(43), titlu: antet })
  ok(a1 === true && d1 === 1 && e1?.apasat === true, `_JS_ADUCE / _JS_EXTINDE pe grup: antet ${J_(antet)} / panou ${J_(panou)} = același grup` + ` (${J_(e1)})`)
}
g = pgG({ antet: TGN, panou: PG('Grup' + NBG + NBG + 'de proba - Lot2'), randuri: rRestr(43) + r0a(44) })
ok(g.aduce({ ...argG(44), titlu: TGN }) === false && g.derulate.length === 0 && J_(g.ext({ ...argG(43), titlu: TGN })) === J_({ apasat: false, motiv: 'GRUP' }),
  '_JS_ADUCE / _JS_EXTINDE pe grup: antet cu NBSP, panoul altui grup (tot cu NBSP) = nimic derulat / apăsat')
// jak #1503 r2 P2: forma spațiilor din antet se poate schimba între capturi (titlul confirmat „A  B”, antetul acum „A”+NBSP+NBSP+„B”) = același grup;
// un antet efectiv diferit de titlul confirmat = refuz TITLU, chiar dacă panoul arată titlul confirmat
g = pgG({ antet: TGN, panou: PG(TGN), randuri: rRestr(43) + r0a(44) })
ok(g.aduce(argG(44)) === true && g.derulate.length === 1 && g.ext(argG(43))?.apasat === true,
  '_JS_ADUCE / _JS_EXTINDE pe grup: antetul acum cu NBSP, titlul confirmat cu spații = același grup (titluComparabil, nu egalitate exactă)')
g = pgG({ antet: 'Grup  de proba - Lot2', panou: PG(TG), randuri: rRestr(43) + r0a(44) })
ok(g.aduce(argG(44)) === false && g.derulate.length === 0 && J_(g.ext(argG(43))) === J_({ apasat: false, motiv: 'TITLU' }),
  '_JS_ADUCE / _JS_EXTINDE pe grup: antetul altui grup față de titlul confirmat = nimic derulat / apăsat (TITLU)')
// jak #1503 r1 P1 / P2: titlul se compară pe textul BRUT (antet și frunze), cu titluComparabil, pe AMBELE trasee — extractor -> Python și _JS_ADUCE /
// _JS_EXTINDE —, cu ACEEAȘI decizie: \p{Cf} nescos înainte (ZWSP rămâne parte din titlu), tab / rând nou în frunză = spațiu, santinelele '<lung>' /
// '<control>' nu sunt titluri, frunzele peste 120 de puncte de cod nu participă
const escH = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const domGrupA = (antet, panou) => {
  const w = new JSDOM(`<!doctype html><div id="main"><header><span data-testid="conversation-info-header-chat-title">${escH(antet)}</span></header>` +
    `<div data-testid="conversation-panel-messages">${randuriGrup}</div></div>${panou}`).window
  w.Element.prototype.getBoundingClientRect = wg.Element.prototype.getBoundingClientRect
  return w
}
const PYT = (cap, titlu) => { try { return JSON.parse(execFileSync('bash', ['-c', 'exec "$1" -X utf8 -c "$2" "$3" "$4"', '_', process.env.WA_PROBA_PYTHON || 'python3', PYG, join(ROOT, 'scripts/wa'), titlu],
  { input: JSON.stringify(cap), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })) } catch (e) { if (e && (e.code || e.status === 127)) infra('procesul Python nu a pornit'); return null } }
const TGZ = 'Grup' + ch(0x200B) + '  de proba - Lot1', LUNG = 'y'.repeat(130)
for (const [et, antet, panou, exp] of [
  ['ZWSP în antet, nu și în panou', TGZ, PG(TG), false],
  ['ZWSP în panou, nu și în antet', TG, PG(TGZ), false],
  ['ZWSP în antet și în panou (același titlu)', TGZ, PG(TGZ), true],
  ['ZWJ în antet și în panou (același titlu)', TG.replace('-', '-' + ch(0x200D)), PG(TG.replace('-', '-' + ch(0x200D))), true],
  ['tab în frunza titlului', TG, PG(TG.replace('  ', '\t')), true],
  ['rând nou în frunza titlului', TG, PG(TG.replace('  ', ' ' + ch(10) + ' ')), true],
  ['tab în frunza ALTUI titlu', TG, PG('Grup\tde proba - Lot2'), false],
  ['antetul „<lung>”, frunza titlului de 130 de caractere', '<lung>', PG(LUNG), false],
  ['antetul „<control>”, frunza titlului cu tab', '<control>', PG('A\tB'), false],
  ['antet și frunză identice de 130 de caractere (frunza lungă nu participă)', LUNG, PG(LUNG), false]]) {
  const py = PYT(extractor(domGrupA(antet, panou).document), antet)
  const gg = pgG({ antet: escH(antet), panou, randuri: rRestr(43) + r0a(44) })
  const d = { py: !!(py && py.curat === true && py.lot.length === 3), aduce: gg.aduce({ ...argG(44), titlu: antet }) === true, ext: gg.ext({ ...argG(43), titlu: antet })?.apasat === true }
  ok(d.py === exp && d.aduce === exp && d.ext === exp, `titlu brut, paritate extractor -> Python / _JS_ADUCE / _JS_EXTINDE: ${et} = ${exp ? 'acceptat' : 'respins'} pe toate trei` + ` (${J_(d)})`)
}
g = pgG({ panou: '' })
ok(g.aduce(argG(42)) === false, '_JS_ADUCE pe grup: „Info grup” închis = nimic derulat')
g = pgG({ panou: NRP })
const gPers = pgG()
ok(g.aduce(argG(42)) === false && gPers.aduce({ id: id(42), titlu: TG, cifre: '40710000001' }) === false && gPers.derulate.length === 0,
  '_JS_ADUCE: panoul unei persoane nu confirmă un grup, iar ramura persoanei (fără „grup”) nu acceptă panoul de grup')
g = pgG({ panou: PG(), randuri: rRestr(43) + r0a(44) })
const rg1 = g.ext(argG(43))
ok(rg1 && rg1.apasat === true, '_JS_EXTINDE pe grup: butonul mesajului apăsat cu identitatea grupului verificată' + ` (${J_(rg1)})`)
g = pgG({ panou: PG(TG, 'Detalii'), randuri: rRestr(43) + r0a(44) })
ok(J_(g.ext(argG(43))) === J_({ apasat: false, motiv: 'GRUP' }), '_JS_EXTINDE pe grup: fără marcajul de grup = nimic apăsat (GRUP)')
// forma reală (sonda 10.12.2026: „Grup · Membri: 19”, un singur element) și marcajele respinse în textul BRUT (jak #1359 r1; tabelul complet: test_wa_marcaj_grup.mjs)
const REAL = 'Grup ' + ch(0xB7) + ' Membri: 19'
g = pgG({ panou: PG(TG, REAL), randuri: rRestr(43) + r0a(44) })
ok(g.aduce(argG(44)) === true && g.derulate.length === 1 && g.ext(argG(43))?.apasat === true, '_JS_ADUCE / _JS_EXTINDE pe grup: forma reală „Grup · Membri: 19” acceptată')
for (const [et, m] of [['rând nou', 'Grup ' + ch(0xB7) + ' Membri:' + ch(10) + '19'], ['rând nou la capăt', REAL + ch(10)], ['U+001C', 'Grup ' + ch(0xB7) + ' Membri:' + ch(0x1C) + '19'],
  ['U+2028', 'Grup ' + ch(0xB7) + ' Membri:' + ch(0x2028) + '19'], ['diacritic străin', 'Grup ' + ch(0xB7) + ' M' + ch(0xE9) + 'mbri: 19'],
  // jak #1359 r2: forme pe care textPanou (Cf scos + trim) le-ar fi „curățat” într-un marcaj valid
  ['cratimă moale la capăt', REAL + ch(0xAD)], ['cratimă moale în cuvânt', 'Grup ' + ch(0xB7) + ' Me' + ch(0xAD) + 'mbri: 19'], ['spațiu em la început', ch(0x2003) + REAL]]) {
  g = pgG({ panou: PG(TG, m), randuri: rRestr(43) + r0a(44) })
  ok(g.aduce(argG(44)) === false && g.derulate.length === 0 && J_(g.ext(argG(43))) === J_({ apasat: false, motiv: 'GRUP' }), `_JS_ADUCE / _JS_EXTINDE pe grup: marcajul cu ${et} = nimic derulat / apăsat`)
}
// forma reală PRECISĂ (sonda 10.12.2026, 12:40, IDENTITATE pe Probleme comune): marcajul NU e frunză — span cu copii: <span>Grup</span>, textul „  · ”,
// <button>Membri: 19</button>. Extractorul aduce textul compus în panou_grup_brut, Python îl acceptă, _JS_ADUCE / _JS_EXTINDE la fel
const PGR = (titlu = TG, interior = '<span dir="auto">Grup</span>  ' + ch(0xB7) + ' <button type="button">Membri: 19</button>') =>
  `<div data-testid="drawer-right"><div data-testid="chat-info-drawer"><div data-testid="group-info-drawer-body"><div><span dir="auto">${titlu}</span></div>` +
  `<div data-testid="group-info-top-card-subtitle"><span dir="auto">${interior}</span></div><div role="list"><div role="listitem"><span>+40 710 000 009</span></div></div></div></div></div>`
const wC = domGrup(PGR())
wC.Element.prototype.getBoundingClientRect = wg.Element.prototype.getBoundingClientRect
const capC = extractor(wC.document)
let pyc = null
try {
  pyc = JSON.parse(execFileSync('bash', ['-c', 'exec "$1" -X utf8 -c "$2" "$3" "$4"', '_', process.env.WA_PROBA_PYTHON || 'python3', PYG, join(ROOT, 'scripts/wa'), TG],
    { input: JSON.stringify(capC), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }))
} catch (e) { if (e && (e.code || e.status === 127)) infra('procesul Python nu a pornit'); pyc = null }
ok(capC.panou_grup.includes('Grup') && capC.panou_grup.includes('Membri: 19') && capC.panou_grup_brut.includes('Grup  ' + ch(0xB7) + ' Membri: 19')
  && pyc && pyc.curat === true && pyc.lot.length === 3,
  'forma reală compusă (span Grup + „ · ” + buton Membri: 19): textul compus ajunge în panou_grup_brut și Python confirmă grupul' + ` (${J_(capC.panou_grup_brut)})`)
g = pgG({ panou: PGR(), randuri: rRestr(43) + r0a(44) })
ok(g.aduce(argG(44)) === true && g.derulate.length === 1 && g.ext(argG(43))?.apasat === true, '_JS_ADUCE / _JS_EXTINDE pe grup: forma reală compusă acceptată')
for (const [et, inter] of [['fără numărul de membri', '<span dir="auto">Grup</span>  ' + ch(0xB7) + ' <button type="button">Membri</button>'],
  ['cu rând nou în compus', '<span dir="auto">Grup</span>' + ch(10) + ch(0xB7) + ' <button type="button">Membri: 19</button>'],
  ['cu text în plus', '<span dir="auto">Grup</span>  ' + ch(0xB7) + ' <button type="button">Membri: 19</button> <span>Admin</span>']]) {
  g = pgG({ panou: PGR(TG, inter), randuri: rRestr(43) + r0a(44) })
  ok(g.aduce(argG(44)) === false && g.derulate.length === 0 && J_(g.ext(argG(43))) === J_({ apasat: false, motiv: 'GRUP' }), `forma compusă ${et} = nimic derulat / apăsat`)
}
// jak #1360 r1: (P1) un container care cuprinde lista membrilor / o descriere cu <br> / un compus mare NU poate forma marcajul; (P2) aceleași candidate
// și plafoane în extractor -> Python și în _JS_ADUCE / _JS_EXTINDE (60 de frunze cu text, 60 de compuse), deci aceeași decizie pe ambele trasee
const PGX = (corp) => `<div data-testid="drawer-right"><div data-testid="chat-info-drawer"><div><span dir="auto">${TG}</span></div>${corp}</div></div>`
const PYC = (cap) => { try { return JSON.parse(execFileSync('bash', ['-c', 'exec "$1" -X utf8 -c "$2" "$3" "$4"', '_', process.env.WA_PROBA_PYTHON || 'python3', PYG, join(ROOT, 'scripts/wa'), TG],
  { input: JSON.stringify(cap), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })) } catch (e) { if (e && (e.code || e.status === 127)) infra('procesul Python nu a pornit'); return null } }
const decizii = (corp) => {
  const w = domGrup(PGX(corp)); w.Element.prototype.getBoundingClientRect = wg.Element.prototype.getBoundingClientRect
  const py = PYC(extractor(w.document)); const gg = pgG({ panou: PGX(corp), randuri: rRestr(43) + r0a(44) })
  return { py: !!(py && py.curat === true && py.lot.length === 3), aduce: gg.aduce(argG(44)) === true, ext: gg.ext(argG(43))?.apasat === true }
}
const MB = '<span>Grup</span> ' + ch(0xB7) + ' '
for (const [et, corp, asteptat] of [
  ['compus valid (control)', `<div><span>${MB}<button>Membri: 19</button></span></div>`, true],
  ['container peste lista membrilor', `<div><span>${MB}</span><div role="list"><div role="listitem"><span>Membri: 19</span></div></div></div>`, false],
  ['descriere cu <br>', `<div><span>Grup ${ch(0xB7)}<br>Membri: 19</span></div>`, false],
  ['compus cu iconiță', `<div><span>${MB}<svg><title>Membri: 19</title></svg></span></div>`, false],
  ['compus mare (5 elemente)', `<div><span><b>G</b><b>r</b><b>u</b><b>p</b> ${ch(0xB7)} <b>Membri: 19</b></span></div>`, false],
  ['marcaj după 60 de frunze', '<div>' + '<span>x</span>'.repeat(60) + `<span>${MB}<button>Membri: 19</button></span></div>`, true],
  ['titlu după 60 de frunze', '<div>' + '<span>x</span>'.repeat(60) + '</div>', null]]) {
  const corp2 = asteptat === null ? '' : corp
  const d = asteptat === null ? (() => {
    const html = `<div data-testid="drawer-right"><div data-testid="chat-info-drawer">${'<span>x</span>'.repeat(60)}<div><span dir="auto">${TG}</span></div><div><span>${MB}<button>Membri: 19</button></span></div></div></div>`
    const w = domGrup(html); w.Element.prototype.getBoundingClientRect = wg.Element.prototype.getBoundingClientRect
    const py = PYC(extractor(w.document)); const gg = pgG({ panou: html, randuri: rRestr(43) + r0a(44) })
    return { py: !!(py && py.curat === true && py.lot.length === 3), aduce: gg.aduce(argG(44)) === true, ext: gg.ext(argG(43))?.apasat === true }
  })() : decizii(corp2)
  const exp = asteptat === null ? false : asteptat
  ok(d.py === exp && d.aduce === exp && d.ext === exp, `paritate extractor -> Python / _JS_ADUCE / _JS_EXTINDE: ${et} = ${exp ? 'acceptat' : 'respins'} pe toate trei` + ` (${J_(d)})`)
}
// jak #1503 r2: textPanou alege frunzele candidate (text nevid dupa \p{Cf} scos): frunzele DOAR cu marcaje invizibile nu ocupa locurile celor 60 de
// candidate, deci titlul de dupa ele e gasit pe toate trei traseele
{
  const html = `<div data-testid="drawer-right"><div data-testid="chat-info-drawer">${('<span>' + ch(0x200E) + '</span>').repeat(60)}<div><span dir="auto">${TG}</span></div>` +
    `<div><span>${MB}<button>Membri: 19</button></span></div></div></div>`
  const w = domGrup(html); w.Element.prototype.getBoundingClientRect = wg.Element.prototype.getBoundingClientRect
  const py = PYC(extractor(w.document)); const gg = pgG({ panou: html, randuri: rRestr(43) + r0a(44) })
  const d = { py: !!(py && py.curat === true && py.lot.length === 3), aduce: gg.aduce(argG(44)) === true, ext: gg.ext(argG(43))?.apasat === true }
  ok(d.py && d.aduce && d.ext, '60 de frunze doar cu marcaje invizibile înaintea titlului: nu sunt candidate, titlul e găsit pe toate trei' + ` (${J_(d)})`)
}
const brL = extractor(domGrup(PGR(TG, '<span dir="auto">Grup</span> <span>' + 'x'.repeat(130) + '</span>')).document).panou_grup_brut
ok(brL.includes('<lung>') && !brL.some((s) => s.includes('x'.repeat(130))), 'compusele peste 120 de puncte de cod nu intră (frunza lungă ajunge doar ca <lung>)')
const wR = domGrup(PG(TG, 'Grup ' + ch(0xB7) + ' Membri:' + ch(10) + '19'))
wR.Element.prototype.getBoundingClientRect = wg.Element.prototype.getBoundingClientRect
const capR = extractor(wR.document)
ok(capR.panou_grup.includes(ch(0x202A) + TG + ch(0x202C)) && capR.panou_grup.includes('Grup ' + ch(0xB7) + ' Membri:' + ch(10) + '19') && !capR.panou_grup.includes('<control>')
  && capR.panou_grup_brut.includes('Grup ' + ch(0xB7) + ' Membri:' + ch(10) + '19'),
  'extractor: frunza cu rând nou ajunge la colector BRUTĂ (fără santinela <control>; marcajul îl respinge marcaj_grup pe textul brut)' + ` (${J_(capR.panou_grup)})`)
// jak #1359 r2: TOT tabelul comun (wa_marcaj_grup_cazuri.json) pe traseul REAL extractor -> Python (instantaneu_confirmat pe ramura de grup). Textul de
// probat e pus ca textContent (prin DOM, nu prin HTML: parserul ar schimba CR / NUL), deci ajunge în extractor exact cum îl dă WhatsApp Web.
const cazuriM = JSON.parse(readFileSync(join(ROOT, 'scripts/wa/wa_marcaj_grup_cazuri.json'), 'utf8')).cazuri
const capturiM = cazuriM.map((c) => {
  const w = domGrup(PG(TG, 'MARCAJ_DE_PROBA'))
  w.Element.prototype.getBoundingClientRect = wg.Element.prototype.getBoundingClientRect
  const sp = [...w.document.querySelectorAll('[data-testid="group-info-drawer"] span')].filter((e) => e.textContent === 'MARCAJ_DE_PROBA')
  if (sp.length !== 1) throw new TypeError('frunza marcajului lipsește din panoul sintetic')
  sp[0].textContent = c.text
  return extractor(w.document)
})
ok(capturiM.every((cp, i) => cp.panou_grup.includes(ch(0x202A) + TG + ch(0x202C)) && (cazuriM[i].text === '' || cp.panou_grup_brut.includes([...cazuriM[i].text].length > 120 ? '<lung>' : cazuriM[i].text))),
  `extractor: textul BRUT al frunzei ajunge neschimbat în panou_grup_brut (${cazuriM.length} cazuri; peste 120 de puncte de cod = <lung>)`)
const PYM = `
import sys, json
sys.path.insert(0, sys.argv[1])
import wa_colector as C
print(json.dumps([C.instantaneu_confirmat(c, sys.argv[2], None, grup=True) for c in json.load(sys.stdin)]))
`
let pym = null
try {
  pym = JSON.parse(execFileSync('bash', ['-c', 'exec "$1" -X utf8 -c "$2" "$3" "$4"', '_', process.env.WA_PROBA_PYTHON || 'python3', PYM, join(ROOT, 'scripts/wa'), TG],
    { input: JSON.stringify(capturiM), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 24 }))
} catch (e) { if (e && (e.code || e.status === 127)) infra('procesul Python nu a pornit'); pym = null }
ok(Array.isArray(pym) && pym.length === cazuriM.length, 'cap-coadă (Python): un verdict pe fiecare captură')
for (const [i, c] of cazuriM.entries()) ok(pym?.[i] === c.valid, `extractor -> Python ${c.valid ? 'valid' : 'respins'}: ${c.caz} ${J_(c.text)}`)
// cazurile pe care o formă curățată (\p{Cf} scos + trim, ca textPanou) le-ar fi lăsat să treacă: respinse pentru că marcajul se citește DOAR din textul brut
const curatateM = cazuriM.map((c, i) => [c, capturiM[i]]).filter(([c, cp]) => !c.valid && cp.panou_grup.some((s) => typeof s === 'string'
  && /^Grup · (Membri: 19|12 membri)$/.test(s.replace(/\p{Cf}/gu, '').trim().replace(/ +/g, ' '))))
ok(curatateM.length >= 8 && curatateM.every(([c]) => pym?.[cazuriM.indexOf(c)] === false),
  `extractor -> Python: ${curatateM.length} marcaje „curățate” valide în panou_grup, respinse pe textul brut (${curatateM.slice(0, 3).map(([c]) => c.caz).join('; ')}…)`)

} catch (e) {
  // DOAR accesul la date lipsă (TypeError: rând / mesaj / rezultat așteptat inexistent) e verificare picată; orice altă excepție = INFRA
  if (!(e instanceof TypeError)) infra('excepție neașteptată în probă: ' + ((e && e.name) || 'Error'))
  esec++; console.log('  NU  verificare întreruptă de date lipsă: ' + e.name + ' (' + String(e.message || '').slice(0, 80) + ')')
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
