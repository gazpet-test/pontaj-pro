// Chat Web Gazpet, documentele de la agrafă: logica fără React (src/chat/chatDocumente.js). Așteptările vin din tabelul comun de cazuri
// (chatDocumente.cazuri.js, același pe care îl verifică și proba bazei de date, L19) și din regula scrisă în brief (L25), nu din cod.
import { describe, it, expect } from 'vitest'
import * as D from './chatDocumente.js'
import { CAZURI_NUME, CAZURI_TIP } from './chatDocumente.cazuri.js'

const C = (...x) => String.fromCharCode(...x)
const fisier = (nume, octeti, tip = '') => new File([octeti instanceof Uint8Array ? octeti : new TextEncoder().encode(String(octeti))], nume, { type: tip })
const oct = s => [...s].map(c => c.charCodeAt(0))
const utf16 = s => [...s].flatMap(c => [c.charCodeAt(0), 0])
const bytes = (...parti) => new Uint8Array(parti.flat())
// un fișier „mare” fără să aloce 25 MB: doar name / size / type contează pentru verificaDocument
const fals = (name, size, type = '') => ({ name, size, type })

describe('paritate cu baza de date (tabelul comun de cazuri)', () => {
  it.each(CAZURI_NUME)('numele %j -> %j', (intrare, asteptat) => {
    expect(D.numeCurat(intrare)).toBe(asteptat)
  })
  it.each(CAZURI_TIP)('tipul extensiei %j -> %j', (ext, asteptat) => {
    expect(D.mimeDocument(ext)).toBe(asteptat)
  })
  it('lista pozitivă are exact cele 14 tipuri din brief', () => {
    expect(Object.keys(D.TIPURI_DOCUMENT).sort()).toEqual(['csv', 'doc', 'docx', 'dwg', 'dxf', 'ods', 'odt', 'pdf', 'ppt', 'pptx', 'txt', 'xls', 'xlsx', 'zip'])
    expect(D.MARIME_MAXIMA_DOCUMENT).toBe(26214400)
    expect(D.mimeDocument('constructor')).toBeNull()
    expect(D.mimeDocument('__proto__')).toBeNull()
  })
})

describe('selectorul de fișiere (Android: Fișiere / Drive, iPhone: Fișiere, nu galeria)', () => {
  const parti = D.ACCEPT_DOCUMENTE.split(',')
  it('nu cere poze (fără image/*), are toate extensiile și tipurile', () => {
    expect(parti.some(p => p.startsWith('image/'))).toBe(false)
    for (const e of Object.keys(D.TIPURI_DOCUMENT)) expect(parti).toContain('.' + e)
    for (const t of Object.values(D.TIPURI_DOCUMENT)) expect(parti).toContain(t)
    expect(parti).not.toContain('*/*')
    expect(parti.filter(p => /html|svg|javascript|macroEnabled|octet-stream/.test(p))).toEqual([])
  })
})

describe('verificaDocument: spus omului ÎNAINTE de încărcare', () => {
  it('un pdf obișnuit: nume curățat, tipul canonic (nu cel al browserului), mărimea', () => {
    expect(D.verificaDocument(fals('Raport  final.PDF', 1234, 'application/octet-stream'))).toEqual({ ok: true, nume: 'Raport final.PDF', extensie: 'pdf', mime: 'application/pdf', marime: 1234 })
  })
  it('diacriticele rămân', () => {
    expect(D.verificaDocument(fals('Situație lucrări ' + C(0x2013) + ' martie.xlsx', 10)).nume).toBe('Situație lucrări ' + C(0x2013) + ' martie.xlsx')
  })
  it('prea mare (25 MB + 1 octet): refuz cu mesaj clar; exact 25 MB trece', () => {
    const r = D.verificaDocument(fals('mare.pdf', 26214401))
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/prea mare/)
    expect(r.motiv).toMatch(/25 MB/)
    expect(D.verificaDocument(fals('fix.pdf', 26214400)).ok).toBe(true)
  })
  it.each(['pagina.html', 'desen.svg', 'script.js', 'program.exe', 'macro.docm', 'macro.xlsm', 'poza.jpg', 'arhiva.rar', 'fara_extensie', 'dosar/'])('nepermis: %s', nume => {
    const r = D.verificaDocument(fals(nume, 10))
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/nepermis/)
  })
  it('fișier gol sau lipsă: refuz', () => {
    expect(D.verificaDocument(fals('a.pdf', 0)).ok).toBe(false)
    expect(D.verificaDocument(null).ok).toBe(false)
  })
  it('numele lung se scurtează la 200 de caractere, cu extensia păstrată și fără a rupe diacriticele / emoji', () => {
    const lung = 'ă'.repeat(150) + String.fromCodePoint(0x1F4CE).repeat(100) + '.xlsx'
    const r = D.verificaDocument(fals(lung, 5))
    expect(r.ok).toBe(true)
    expect([...r.nume].length).toBe(200)
    expect(r.nume.endsWith('.xlsx')).toBe(true)
    // niciun surogat UTF-16 rămas singur (emoji rupt în două)
    expect([...r.nume].filter(ch => ch.length === 1 && ch.charCodeAt(0) >= 0xD800 && ch.charCodeAt(0) <= 0xDFFF)).toEqual([])
  })
  it('caractere de direcție (o extensie falsă afișată invers) sunt scoase', () => {
    expect(D.verificaDocument(fals('factura' + C(0x202E) + 'fdp.exe.pdf', 5)).nume).toBe('facturafdp.exe.pdf')
  })
})

describe('verificaContinut: plasă pentru greșeli de bună-credință (serverul nu vede conținutul)', () => {
  const ZIP = [0x50, 0x4B, 0x03, 0x04]
  const OLE = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]
  it('pdf adevărat trece; un .pdf care e de fapt alt fișier nu', async () => {
    expect(await D.verificaContinut(fisier('a.pdf', bytes(oct('%PDF-1.7\n'))), 'pdf')).toEqual({ ok: true })
    const r = await D.verificaContinut(fisier('a.pdf', bytes(oct('MZ'), [0, 0, 0])), 'pdf')
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/nu pare a fi un \.pdf/)
  })
  it('docx / xlsx / pptx: arhivă Office fără macro-uri trece; cu vbaProject.bin (macro redenumit) nu', async () => {
    expect((await D.verificaContinut(fisier('a.docx', bytes(ZIP, oct('word/document.xml'))), 'docx')).ok).toBe(true)
    for (const ext of ['docx', 'xlsx', 'pptx']) {
      const r = await D.verificaContinut(fisier('a.' + ext, bytes(ZIP, oct('xl/vbaProject.bin'))), ext)
      expect(r.ok).toBe(false)
      expect(r.motiv).toMatch(/macro/)
    }
  })
  it('zip: orice arhivă (și una cu vbaProject.bin înăuntru) trece; un .zip care nu e arhivă nu', async () => {
    expect((await D.verificaContinut(fisier('a.zip', bytes(ZIP, oct('vbaProject.bin'))), 'zip')).ok).toBe(true)
    expect((await D.verificaContinut(fisier('a.zip', bytes([0x50, 0x4B, 0x05, 0x06], [0, 0])), 'zip')).ok).toBe(true)
    expect((await D.verificaContinut(fisier('a.zip', bytes(oct('Rar!'))), 'zip')).ok).toBe(false)
  })
  it('doc / xls / ppt vechi: fără proiect VBA trece, cu _VBA_PROJECT (UTF-16) nu', async () => {
    expect((await D.verificaContinut(fisier('a.xls', bytes(OLE, utf16('Workbook'))), 'xls')).ok).toBe(true)
    const r = await D.verificaContinut(fisier('a.doc', bytes(OLE, [1, 2], utf16('_VBA_PROJECT'))), 'doc')
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/macro/)
    expect((await D.verificaContinut(fisier('a.doc', bytes(oct('%PDF-'))), 'doc')).ok).toBe(false)
  })
  it('odt / ods cu macro-uri (Basic/) nu trec', async () => {
    expect((await D.verificaContinut(fisier('a.ods', bytes(ZIP, oct('content.xml'))), 'ods')).ok).toBe(true)
    expect((await D.verificaContinut(fisier('a.odt', bytes(ZIP, oct('Basic/Standard/Module1.xml'))), 'odt')).ok).toBe(false)
  })
  it('dwg: semnătura AC10..; text (txt / csv / dxf) fără semnătură = trece', async () => {
    expect((await D.verificaContinut(fisier('a.dwg', bytes(oct('AC1032'))), 'dwg')).ok).toBe(true)
    expect((await D.verificaContinut(fisier('a.dwg', bytes(oct('PK'))), 'dwg')).ok).toBe(false)
    for (const ext of ['txt', 'csv', 'dxf']) expect((await D.verificaContinut(fisier('a.' + ext, 'orice'), ext)).ok).toBe(true)
  })
  it('fișierul nu se poate citi: nu oprește (decide serverul)', async () => {
    expect(await D.verificaContinut({ arrayBuffer: () => Promise.reject(new Error('x')) }, 'pdf')).toEqual({ ok: true })
    expect(await D.verificaContinut({}, 'pdf')).toEqual({ ok: true })
  })
  it('contine: găsește secvența oriunde (și la final), nu și parțial', () => {
    expect(D.contine(new Uint8Array([1, 2, 3, 4]), [3, 4])).toBe(true)
    expect(D.contine(new Uint8Array([1, 2, 3]), [3, 4])).toBe(false)
    expect(D.contine(new Uint8Array([3, 3, 4]), [3, 4])).toBe(true)
  })
})

describe('mesajele documentelor și erorile', () => {
  it('conținutul mesajului = „📎 nume”; recunoașterea doar fără poză', () => {
    const p = String.fromCodePoint(0x1F4CE) + ' '
    expect(D.continutDocument('a.pdf')).toBe(p + 'a.pdf')
    expect(D.poateFiDocument({ content: p + 'a.pdf' })).toBe(true)
    expect(D.poateFiDocument({ content: p + 'a.pdf', imagine_path: '1/x.jpg' })).toBe(false)
    expect(D.poateFiDocument({ content: 'a.pdf' })).toBe(false)
  })
  it('migrarea neaplicată se recunoaște doar pe obiectele documentelor', () => {
    expect(D.eLipsaDocumente({ code: 'PGRST205', message: "Could not find the table 'public.chat_documente' in the schema cache" })).toBe(true)
    expect(D.eLipsaDocumente({ code: 'PGRST202', message: 'Could not find the function public.fn_chatdoc_trimite(p_cale, ...)' })).toBe(true)
    expect(D.eLipsaDocumente({ code: '42P01', message: 'relation "public.chat_documente" does not exist' })).toBe(true)
    expect(D.eLipsaDocumente({ code: 'PGRST205', message: "Could not find the table 'public.altceva'" })).toBe(false)
    expect(D.eLipsaDocumente({ code: '42501', message: 'chat_documente' })).toBe(false)
    expect(D.eLipsaDocumente(null)).toBe(false)
  })
  it('erorile serverului pe înțelesul omului', () => {
    expect(D.textEroareDocument({ code: 'PT400', message: 'CHAT_DOC_PREA_MARE' })).toMatch(/prea mare/)
    expect(D.textEroareDocument({ code: '42501', message: 'CHAT_ACCES_REFUZAT' })).toMatch(/membru/)
    expect(D.textEroareDocument({ code: 'PT409', message: 'CHAT_DOC_NEINCARCAT' })).toMatch(/nu a ajuns/)
  })
  // așteptările: din corpul fn_chatdoc_trimite (migrarea 20270314a, PR A): RAISE-urile de după pg_advisory_xact_lock, cu ERRCODE-ul lor
  it.each([
    ['CHAT_CHEIE_REFOLOSITA', '23505', true], ['CHAT_ACCES_REFUZAT', '42501', true], ['CHAT_DOC_TIP_NEPERMIS', 'PT400', true],
    ['CHAT_DOC_NUME_INVALID', 'PT400', true], ['CHAT_DOC_NEINCARCAT', 'PT409', true], ['CHAT_DOC_MARIME_NECUNOSCUTA', 'PT400', true],
    ['CHAT_DOC_PREA_MARE', 'PT400', true], ['CHAT_DOC_DEJA_TRIMIS', '23505', true],
    // înaintea lacătului sau înaintea funcției: neconcludente
    ['CHAT_DOC_INVALID', 'PT400', false], ['CHAT_DOC_CALE_INVALIDA', 'PT400', false],
    ['Could not find the function public.fn_chatdoc_trimite(p_cale, p_chat_id, p_client_id, p_nume) in the schema cache', 'PGRST202', false],
    ['permission denied for function fn_chatdoc_trimite', '42501', false],
    ['duplicate key value violates unique constraint "chat_documente_cale_key"', '23505', false],
    ['JWT expired', 'PGRST303', false],
    // mesajul potrivit cu alt cod, sau doar conținut în alt text: neconcludent
    ['CHAT_DOC_NEINCARCAT', 'PT400', false], ['CHAT_ACCES_REFUZAT', 'PGRST202', false], ['x CHAT_DOC_PREA_MARE', 'PT400', false],
  ])('refuz după lacăt: %s / %s -> %s', (message, code, asteptat) => {
    expect(D.refuzDupaLacat({ message, code })).toBe(asteptat)
  })
  it('refuz după lacăt: fără eroare / eroare goală -> neconcludent', () => {
    expect(D.refuzDupaLacat(null)).toBe(false)
    expect(D.refuzDupaLacat({})).toBe(false)
    expect(D.refuzDupaLacat({ message: 'hasOwnProperty', code: undefined })).toBe(false)
  })
  it.each([
    [200, '', 'ok'], [201, '{}', 'ok'],
    [409, '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}', 'exista'],
    [400, '{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}', 'exista'],
    [0, '', 'necunoscut'], [500, '', 'necunoscut'], [503, 'x', 'necunoscut'], [408, '', 'necunoscut'], [429, '', 'necunoscut'],
    [401, '', 'sesiune'], [400, '{"statusCode":"403","error":"Unauthorized","message":"jwt expired"}', 'sesiune'],
    [400, '{"statusCode":"403","error":"Unauthorized","message":"new row violates row-level security policy"}', 'refuz'],
    [413, '{"statusCode":"413","error":"Payload too large","message":"The object exceeded the maximum allowed size"}', 'refuz'],
    [400, '{"statusCode":"415","error":"invalid_mime_type","message":"mime type text/html is not supported"}', 'refuz'],
    [404, '{"statusCode":"404","error":"Bucket not found","message":"Bucket not found"}', 'refuz'],
    [400, 'nu-e-json', 'refuz'],
  ])('încărcarea: status %i, corp %j -> %s', (status, corp, asteptat) => {
    expect(D.clasificaIncarcare(status, corp)).toBe(asteptat)
  })
  it('textul refuzului de încărcare', () => {
    expect(D.textRefuzIncarcare(413, '{"message":"The object exceeded the maximum allowed size"}')).toMatch(/prea mare/)
    expect(D.textRefuzIncarcare(400, '{"error":"invalid_mime_type","message":"mime type text/html is not supported"}')).toMatch(/nepermis/)
    expect(D.textRefuzIncarcare(404, '{"error":"Bucket not found","message":"Bucket not found"}')).toMatch(/nu sunt încă disponibile/)
    expect(D.textRefuzIncarcare(403, '{"message":"new row violates row-level security policy"}')).toMatch(/drept/)
  })
  it('imaginea aleasă prin „Document” devine poză; tipul lipsă se ia din extensie; restul rămân documente', () => {
    const jpg = fisier('Felicitare.JPG', 'x', 'image/jpeg')
    expect(D.imagineCaPoza(jpg)).toBe(jpg)
    for (const [nume, tip, mime] of [['a.jpg', '', 'image/jpeg'], ['a.PNG', 'application/octet-stream', 'image/png'], ['poză.heic', '', 'image/heic']]) {
      const r = D.imagineCaPoza(fisier(nume, 'abc', tip))
      expect([r.name, r.type, r.size]).toEqual([nume, mime, 3])
    }
    for (const f of [fisier('a.svg', 'x', 'image/svg+xml'), fisier('a.pdf', 'x', 'application/pdf'), fisier('a.jpg', 'x', 'text/html'), fisier('jpg', 'x'), null]) expect(D.imagineCaPoza(f)).toBeNull()
  })
  it('mărimea afișată și iconița', () => {
    expect(D.formatMarime(512)).toBe('512 B')
    expect(D.formatMarime(2048)).toBe('2 KB')
    expect(D.formatMarime(26214400)).toBe('25,0 MB')
    expect(D.iconitaDocument('pdf')).toBe('📕')
    expect(D.iconitaDocument('necunoscut')).toBe('📄')
  })
})
