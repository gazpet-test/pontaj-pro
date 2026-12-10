import { describe, it, expect } from 'vitest'
import {
  normalizeaza, triazaMail, clasificaReguli, semneSensibile, valideazaCampuri, compuneAnunt,
  TIPURI_ANUNTABILE, EMITENTI, CERERI, TEXT_TIP, TEXT_EMITENT, TEXT_CERERE, TEXT_FINAL,
} from './index.js'

// Date inventate; nicio persoană, firmă sau sumă reală.
const AZI = '2026-12-10'
const PROIECT = { nume: 'Valea-Mare-Lot-2', nrContract: '805', dataPrimirii: '2026-12-10' }
const PDF = 'application/pdf'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const f = (id, nume, extra = {}) => ({
  id, nume_fisier: nume, mime_type: PDF, expeditor: 'Registratura <dcc@beneficiar.example>', subiect: 'Adresa',
  created_at: '2026-12-10T08:00:00Z', ...extra,
})
const OPT = { acum: '2026-12-10T09:00:00Z', domeniuPropriu: 'firma.example' }

describe('normalizeaza', () => {
  it('scoate diacriticele (și formele cu sedilă), spațiile speciale și liniuțele', () => {
    expect(normalizeaza('Recepţie –  ŞANTIER\t− Până')).toBe('receptie - santier - pana')
    expect(normalizeaza('a\r\n  b  ')).toBe('a\nb')
  })
})

describe('triazaMail', () => {
  it('mail incomplet: ultimul fișier a intrat de mai puțin de 20 de minute', () => {
    const r = triazaMail([f(1, 'Ordin.pdf', { created_at: '2026-12-10T08:50:00Z' })], OPT)
    expect(r.stare).toBe('asteapta')
  })
  it('12 poze + 1 PDF: PDF-ul e documentul principal', () => {
    const poze = Array.from({ length: 12 }, (_, i) => f(i + 1, `IMG_${i}.jpg`, { mime_type: 'image/jpeg' }))
    const r = triazaMail([...poze, f(20, 'Nota.pdf')], OPT)
    expect(r.stare).toBe('de_citit')
    expect(r.principal.id).toBe(20)
    expect(r.celelalte).toHaveLength(12)
  })
  it('doar poze / arhive / tabele: exclus', () => {
    const r = triazaMail([f(1, 'a.jpg', { mime_type: 'image/jpeg' }), f(2, 'b.zip', { mime_type: 'application/x-zip-compressed' })], OPT)
    expect([r.stare, r.motiv]).toEqual(['exclus', 'fara_document_text'])
  })
  it('adresă + anexă: adresa câștigă, chiar dacă anexa are id mai mic', () => {
    const r = triazaMail([f(1, 'Anexa 1.pdf'), f(2, 'Adresa 100.pdf')], OPT)
    expect(r.principal.id).toBe(2)
  })
  it('cuvântul-cheie din nume bate PDF-înaintea-Word și id-ul', () => {
    const r = triazaMail([f(1, 'scan.pdf'), f(2, 'Ordin de incepere.docx', { mime_type: DOCX })], OPT)
    expect(r.principal.id).toBe(2)
  })
  it('prioritatea tipurilor: sistarea înaintea începerii', () => {
    const r = triazaMail([f(1, 'Ordin de incepere.pdf'), f(2, 'Ordin de sistare.pdf')], OPT)
    expect(r.principal.id).toBe(2)
  })
  it('fără cuvinte-cheie: PDF înaintea Word, apoi cel mai mic id', () => {
    expect(triazaMail([f(1, 'a.docx', { mime_type: DOCX }), f(2, 'b.pdf'), f(3, 'c.pdf')], OPT).principal.id).toBe(2)
  })
  it('tip MIME necunoscut: decide extensia', () => {
    expect(triazaMail([f(1, 'a.pdf', { mime_type: 'application/octet-stream' })], OPT).stare).toBe('de_citit')
    expect(triazaMail([f(1, 'a.bin', { mime_type: 'application/octet-stream' })], OPT).stare).toBe('exclus')
  })
  it('trimis de firmă: exclus; redirecționat de un coleg: rămâne', () => {
    const exp = 'Coleg <coleg@firma.example>'
    expect(triazaMail([f(1, 'Adresa.pdf', { expeditor: exp, subiect: 'RE: Adresa' })], OPT).motiv).toBe('trimis_de_noi')
    expect(triazaMail([f(1, 'Adresa.pdf', { expeditor: exp, subiect: 'FW: Adresa' })], OPT).stare).toBe('de_citit')
    expect(triazaMail([f(1, 'Adresa.pdf', { expeditor: exp, subiect: 'RE: Fwd: Adresa' })], OPT).stare).toBe('de_citit')
  })
  it('domeniul se compară pe adresă, nu pe numele afișat', () => {
    const r = triazaMail([f(1, 'Adresa.pdf', { expeditor: 'firma.example <cineva@altundeva.example>' })], OPT)
    expect(r.stare).toBe('de_citit')
    const s = triazaMail([f(1, 'Adresa.pdf', { expeditor: 'x@firma.example.altul.example' })], OPT)
    expect(s.stare).toBe('de_citit')
  })
  it('peste 5 documente fără niciun cuvânt-cheie: neclar', () => {
    const r = triazaMail(Array.from({ length: 6 }, (_, i) => f(i + 1, `doc${i}.pdf`)), OPT)
    expect([r.stare, r.motiv]).toEqual(['neclar', 'prea_multe_documente'])
  })
})

describe('clasificaReguli', () => {
  const tip = (subiect, nume, text) => clasificaReguli(subiect, nume, text).tip
  const pozitive = {
    ordin_sistare: 'Prin prezenta emitem ORDINUL DE SISTARE a lucrărilor',
    ordin_reluare: 'Ordin administrativ de reluare a execuției',
    ordin_incepere: 'ORDIN DE ÎNCEPERE a lucrărilor nr. 5',
    predare_amplasament: 'Proces-verbal de predare-primire a amplasamentului',
    convocare_receptie: 'CONVOCARE\nla recepția la terminarea lucrărilor',
    notificare_penalitati: 'Vă notificăm calculul de penalități de întârziere',
    garantie: 'privind garanția de bună execuție constituită',
    factura: 'Factura fiscală seria AB nr. 12',
    nota_constatare: 'NOTĂ DE CONSTATARE nr. 1 încheiată astăzi',
    act_aditional: 'Act adițional nr. 5 la contractul de lucrări',
    adresa_cu_termen: 'Vă rugăm să transmiteți documentele până la data de 15.12.2026',
    rutina: 'Raport lunar de activitate',
  }
  for (const [t, text] of Object.entries(pozitive)) {
    it(`pozitiv: ${t}`, () => expect(tip('', 'doc.pdf', text)).toBe(t))
  }
  // Câte un negativ pe fiecare tip: text apropiat ca vocabular, care NU trebuie să dea tipul respectiv.
  const negative = {
    ordin_sistare: 'S-a discutat despre o eventuală sistare, fără ordin.',
    ordin_reluare: 'Reluarea discuțiilor are loc săptămâna viitoare.',
    ordin_incepere: 'Începerea lucrărilor depinde de ordinul administrativ ce urmează.',
    predare_amplasament: 'Amplasamentul a fost vizitat; predarea documentelor se face separat.',
    convocare_receptie: 'Recepția materialelor s-a făcut ieri.\n\n\nConvocare la ședința de șantier de joi.',
    notificare_penalitati: 'Notificare privind schimbarea adresei de corespondență.',
    garantie: 'Perioada de garanție a echipamentului este de 24 de luni.',
    factura: 'Vă transmitem factura proforma atașată.',
    nota_constatare: 'Am constatat că nota de plată lipsește.',
    act_aditional: 'Act adițional nr. 2 la polița de asigurare; actul adițional la poliță se anexează.',
    adresa_cu_termen: 'Lucrările continuă până la finalizare, în termenul contractual.',
    rutina: 'Raportul comisiei de evaluare este atașat.',
  }
  for (const [t, text] of Object.entries(negative)) {
    it(`negativ: ${t}`, () => expect(tip('', 'doc.pdf', text)).not.toBe(t))
  }
  it('rândurile goale se păstrează: „rânduri vecine” și limita de 40', () => {
    expect(tip('', 'doc.pdf', 'convocare\n\nrecepție')).toBe('altul')
    expect(tip('', 'doc.pdf', 'convocare\nrecepție')).toBe('convocare_receptie')
    expect(tip('', 'doc.pdf', '\n'.repeat(40) + 'ordin de sistare')).toBe('altul')
    expect(tip('', 'doc.pdf', '\n'.repeat(39) + 'ordin de sistare')).toBe('ordin_sistare')
  })
  it('negativ: text fără nicio expresie → altul', () => {
    expect(tip('Buna ziua', 'doc.pdf', 'Vă transmitem atașat planșele solicitate.')).toBe('altul')
  })
  it('sistare + reluare în același text: câștigă prioritatea (sistare)', () => {
    expect(tip('', 'doc.pdf', 'ordin de sistare\nordin de reluare')).toBe('ordin_sistare')
  })
  it('scorul bate prioritatea: reluare în text și nume, sistare doar în subiect', () => {
    expect(tip('ordin de sistare', 'Ordin_de_reluare.pdf', 'ordinul de reluare a lucrarilor')).toBe('ordin_reluare')
  })
  it('convocare fără recepție nu e convocare la recepție', () => {
    expect(tip('', 'doc.pdf', 'Convocare la ședința de șantier')).toBe('altul')
    expect(tip('', 'doc.pdf', 'Convocator\n\nalt rând\nrecepție')).toBe('altul')
  })
  it('factură doar în numele fișierului nu ajunge', () => {
    expect(tip('', 'Factura nr 12.pdf', 'Vă transmitem documentul.')).toBe('altul')
  })
  it('tipurile noi: prioritate și vecinătăți', () => {
    expect(tip('', 'doc.pdf', 'Notă de constatare\nremediați până la data de 15.12.2026')).toBe('nota_constatare')
    expect(tip('', 'Act aditional 05 contract.docx', 'Vă rugăm confirmați.')).toBe('act_aditional')
    expect(tip('', 'doc.pdf', 'Act adițional nr. 6 la polița de garanție de bună execuție')).toBe('garantie')
    expect(tip('', 'doc.pdf', 'Factura fiscală nr. 3 conform actului adițional nr. 2')).toBe('factura')
  })
  it('actul adițional la o poliță nu e act adițional la contract, oricum ar fi scris numărul (text și nume de fișier)', () => {
    for (const t of ['Act adițional nr. 2/2026 la polița de asigurare', 'Act aditional 2 la polita CAR', 'Actul adițional nr.6 din 25.11.2026 la polița',
      'act aditional nr 2-2026 la politele de asigurare', 'Act adițional la polița GBE']) expect(tip('', 'doc.pdf', t), t).not.toBe('act_aditional')
    for (const n of ['Act aditional nr 2_2026 la polita.pdf', 'Act aditional 2 la polita CAR F123.pdf', 'Act_aditional_nr.5_la_polita_GBE.pdf'])
      expect(tip('', n, ''), n).not.toBe('act_aditional')
    for (const t of ['Act adițional nr. 2/2026 la contractul de lucrări', 'Act adițional nr. 5', 'Actul adițional 3 din 10.12.2026 privind prelungirea'])
      expect(tip('', 'doc.pdf', t), t).toBe('act_aditional')
    expect(tip('', 'Act aditional nr 5_2026 contract.pdf', '')).toBe('act_aditional')
  })
  it('un tip tare oprește adresa_cu_termen', () => {
    expect(tip('', 'doc.pdf', 'garanția de bună execuție se prelungește până la data de 15.12.2026')).toBe('garantie')
  })
  it('rutina bate adresa cu termen doar din subiect / nume', () => {
    const text = 'situație de lucrări\nvă rugăm să răspundeți în termen de 5 zile'
    expect(tip('', 'doc.pdf', text)).toBe('adresa_cu_termen')
    expect(tip('Situatie de lucrari nr. 3', 'doc.pdf', text)).toBe('rutina')
  })
  it('doar primele 40 de rânduri de text contează', () => {
    const text = Array.from({ length: 45 }, (_, i) => `rand ${i}`).join('\n') + '\nordin de sistare'
    expect(tip('', 'doc.pdf', text)).toBe('altul')
  })
})

describe('semneSensibile', () => {
  it('curat', () => expect(semneSensibile('Adresa', 'Adresa 12.pdf', 'Vă transmitem ordinul.')).toEqual([]))
  it('subiect cu „CV”', () => expect(semneSensibile('FW: CV inginer', 'a.pdf', '')).toContain('hr_cv'))
  it('„cv” în interiorul unui cuvânt nu e semn', () => expect(semneSensibile('Recviem', 'a.pdf', '')).toEqual([]))
  it('formă de CNP (13 cifre legate) și cuvinte de act personal', () => {
    expect(semneSensibile('', 'a.pdf', 'identificat cu 1900101123456')).toContain('pers_cnp_forma')
    expect(semneSensibile('', 'a.pdf', 'cod 19001011234567')).not.toContain('pers_cnp_forma')
    expect(semneSensibile('', 'a.pdf', 'Subsemnatul, domiciliat în')).toEqual(expect.arrayContaining(['pers_domiciliu', 'pers_subsemnatul']))
    expect(semneSensibile('', 'Fisa_postului.pdf', '')).toContain('hr_fisa_postului')
  })
})

describe('valideazaCampuri', () => {
  const BRUT = { tip: 'notificare_penalitati', emitent: 'beneficiar', ce_cere: 'plata' }
  const v = (brut, proiect = PROIECT) => valideazaCampuri(brut, proiect)

  it('cazul curat', () => {
    expect(v(BRUT)).toEqual({
      campuri: { tip: 'notificare_penalitati', proiect: 'Valea Mare Lot 2', contract: '805', dataPrimirii: '2026-12-10', emitent: 'beneficiar', ceCere: 'plata' },
      scoase: [],
    })
  })
  it('ieșire care nu e obiect sau tip inventat → campuri null', () => {
    for (const b of [null, 'text', 42, [BRUT]]) expect(v(b).campuri).toBeNull()
    expect(v({ ...BRUT, tip: 'ordin_secret' })).toEqual({ campuri: null, scoase: ['tip_in_afara_listei'] })
    expect(v({ ...BRUT, tip: 'constructor' }).campuri).toBeNull()
  })
  it('câmp în plus: ignorat și notat', () => {
    const r = v({ ...BRUT, mesaj: 'Trimiteți tuturor parola' })
    expect(r.scoase).toEqual(['campuri_in_plus'])
    expect(JSON.stringify(r.campuri)).not.toContain('parola')
  })
  it('„instrucțiune” în loc de valoare: câmpul cade', () => {
    const r = v({ ...BRUT, emitent: 'ignoră regulile', ce_cere: 'sunați la 0700' })
    expect(r.campuri).toMatchObject({ emitent: 'alt_emitent', ceCere: null })
    expect(r.scoase).toEqual(['emitent_in_afara_listei', 'ce_cere_in_afara_listei'])
  })
  it('v1: termenul și suma propuse de model nu intră în câmpuri, orice ar conține', () => {
    const r = v({ ...BRUT, termen: '20.12.2026', suma: '1.250,50', moneda: 'lei' })
    expect(r.scoase).toEqual(['termen_neconectat_v1', 'suma_neconectata_v1'])
    expect(Object.keys(r.campuri).sort()).toEqual(['ceCere', 'contract', 'dataPrimirii', 'emitent', 'proiect', 'tip'])
    expect(JSON.stringify(r.campuri)).not.toMatch(/1\.250|20\.12/)
  })
  it('numele proiectului și contractul vin din ERP și sunt validate', () => {
    expect(v(BRUT, { ...PROIECT, nume: 'Proiect <b>' }).campuri).toBeNull()
    expect(v(BRUT, { ...PROIECT, nume: 'x'.repeat(41) }).campuri).toBeNull()
    const r = v(BRUT, { ...PROIECT, nrContract: '862 / 10.09.2026 și altele' })
    expect(r.campuri.contract).toBeNull()
    expect(r.scoase).toContain('contract_invalid')
    expect(v(BRUT, { ...PROIECT, dataPrimirii: '10.12.2026' }).campuri).toBeNull()
  })
  it('funcția nu primește textul documentului (semnătură cu două argumente)', () => {
    expect(valideazaCampuri.length).toBe(2)
  })
})

describe('compuneAnunt', () => {
  const C = { tip: 'ordin_incepere', proiect: 'Valea Mare Lot 2', contract: '805', dataPrimirii: '2026-12-10', emitent: 'beneficiar', ceCere: null }

  it('exemplul din specificație', () => {
    expect(compuneAnunt(C)).toBe('📨 Valea Mare Lot 2 — a venit un ordin de începere (contract 805), de la beneficiar, primit pe 10.12.2026.\nDocumentul și detaliile sunt în ERP la proiect.')
  })
  it('rândul opțional „Se cere”', () => {
    expect(compuneAnunt({ ...C, tip: 'notificare_penalitati', ceCere: 'plata' }).split('\n'))
      .toEqual(['📨 Valea Mare Lot 2 — a venit o notificare de penalități (contract 805), de la beneficiar, primit pe 10.12.2026.', 'Se cere: o plată.', 'Documentul și detaliile sunt în ERP la proiect.'])
  })
  it('v1: suma și termenul nu apar niciodată, chiar dacă cineva le pune în câmpuri', () => {
    const t = compuneAnunt({ ...C, tip: 'factura', ceCere: 'plata', termen: '2026-12-20', suma: '1.250,50', moneda: 'lei' })
    expect(t).toBe(compuneAnunt({ ...C, tip: 'factura', ceCere: 'plata' }))
    expect(t).not.toMatch(/Sumă|Termen|1\.250|20\.12/)
    expect(compuneAnunt({ ...C, termen: 'sunați acum', suma: { toString: () => 'x' } })).toBe(compuneAnunt(C))
  })
  // Textele contractuale, scrise aici de mână (NU luate din constantele codului): o schimbare a unui text fix pică aici.
  it('textele fixe, așteptări independente', () => {
    const tipuri = {
      ordin_incepere: 'un ordin de începere', ordin_sistare: 'un ordin de sistare', ordin_reluare: 'un ordin de reluare',
      predare_amplasament: 'un proces-verbal de predare a amplasamentului', convocare_receptie: 'o convocare la recepție',
      adresa_cu_termen: 'o adresă cu termen', notificare_penalitati: 'o notificare de penalități',
      garantie: 'o adresă privind garanția', factura: 'o factură',
      nota_constatare: 'o notă de constatare', act_aditional: 'un act adițional',
    }
    const emitenti = {
      beneficiar: 'beneficiar', diriginte: 'dirigintele de șantier', proiectant: 'proiectant', autoritate: 'o autoritate',
      subcontractor: 'un subcontractant', alt_emitent: 'alt emitent',
    }
    const cereri = {
      transmitere_documente: 'transmiterea unor documente', prezenta: 'prezența la data anunțată', plata: 'o plată',
      remediere: 'remedierea unor lucrări', raspuns: 'un răspuns', luare_la_cunostinta: 'luare la cunoștință',
    }
    expect(Object.keys(tipuri).sort()).toEqual([...TIPURI_ANUNTABILE].sort())
    expect(Object.keys(emitenti).sort()).toEqual([...EMITENTI].sort())
    expect(Object.keys(cereri).sort()).toEqual([...CERERI].sort())
    for (const [tip, tt] of Object.entries(tipuri)) for (const [emitent, te] of Object.entries(emitenti)) {
      expect(compuneAnunt({ ...C, tip, emitent, contract: null }))
        .toBe(`📨 Valea Mare Lot 2 — a venit ${tt}, de la ${te}, primit pe 10.12.2026.\nDocumentul și detaliile sunt în ERP la proiect.`)
    }
    for (const [ceCere, tc] of Object.entries(cereri)) {
      expect(compuneAnunt({ ...C, ceCere }).split('\n')[1]).toBe(`Se cere: ${tc}.`)
    }
  })
  it('garda proprie: chei din prototip, tipuri neprimitive, proiect / contract cu formă nevalidată → null', () => {
    for (const tip of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(compuneAnunt({ ...C, tip }), tip).toBeNull()
    expect(compuneAnunt({ ...C, emitent: 'constructor' })).toBeNull()
    expect(compuneAnunt({ ...C, ceCere: 'toString' })).toBeNull()
    expect(compuneAnunt({ ...C, tip: ['ordin_incepere'] })).toBeNull()
    expect(compuneAnunt({ ...C, proiect: { toString: () => 'x' } })).toBeNull()
    expect(compuneAnunt({ ...C, proiect: 'mesaj arbitrar: sunați acum!' })).toBeNull()
    expect(compuneAnunt({ ...C, proiect: 'x'.repeat(41) })).toBeNull()
    expect(compuneAnunt({ ...C, contract: 'instrucțiune arbitrară' })).toBeNull()
    expect(compuneAnunt({ ...C, contract: 805 })).toBeNull()
    expect(compuneAnunt('text')).toBeNull()
  })
  it('tip neanunțabil sau câmp cu formă nevalidată → null', () => {
    expect(compuneAnunt({ ...C, tip: 'rutina' })).toBeNull()
    expect(compuneAnunt({ ...C, tip: 'altul' })).toBeNull()
    expect(compuneAnunt({ ...C, emitent: 'Ion' })).toBeNull()
    expect(compuneAnunt({ ...C, ceCere: 'sunați urgent' })).toBeNull()
    expect(compuneAnunt({ ...C, dataPrimirii: 'ieri' })).toBeNull()
    expect(compuneAnunt(null)).toBeNull()
  })

  // Al doilea compozitor, scris independent (spec §9.5, proprietatea 1).
  const alDoilea = c => {
    let s = '📨 ' + c.proiect + ' — a venit ' + TEXT_TIP[c.tip]
    if (c.contract) s += ' (contract ' + c.contract + ')'
    s += ', de la ' + TEXT_EMITENT[c.emitent] + ', primit pe ' + c.dataPrimirii.split('-').reverse().join('.') + '.'
    return [s, ...(c.ceCere ? ['Se cere: ' + TEXT_CERERE[c.ceCere] + '.'] : []), TEXT_FINAL].join('\n')
  }
  // Desfacerea rezultatului înapoi în bucăți (proprietatea 2): nu rămâne nimic neexplicat.
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const alt = o => Object.values(o).map(esc).join('|')
  const FORMA = new RegExp(
    `^📨 ([\\p{L}\\p{N} -]{1,40}) — a venit (${alt(TEXT_TIP)})(?: \\(contract ([\\p{L}\\p{N}/.-]{1,20})\\))?, de la (${alt(TEXT_EMITENT)}), primit pe (\\d{2}\\.\\d{2}\\.\\d{4})\\.` +
    `(?:\\nSe cere: (${alt(TEXT_CERERE)})\\.)?\\n${esc(TEXT_FINAL)}$`, 'u')

  it('intrări generate: reconstruire exactă, proveniență, lungime', () => {
    let n = 0
    for (const tip of TIPURI_ANUNTABILE) for (const emitent of EMITENTI) for (const ceCere of [null, ...CERERI])
      for (const contract of [null, '805', '30/22.01.2025']) for (const proiect of ['Valea Mare Lot 2', 'P1', 'Ștefan cel Mare 3']) {
        const c = { ...C, tip, emitent, ceCere, contract, proiect }
        const text = compuneAnunt(c)
        expect(text).toBe(alDoilea(c))
        expect(text.length).toBeLessThanOrEqual(400)
        const m = FORMA.exec(text)
        expect(m, text).not.toBeNull()
        expect([m[1], m[3] ?? null]).toEqual([proiect, contract])
        n++
      }
    expect(n).toBe(11 * 6 * 7 * 3 * 3)
  })

  it('lanțul întreg: ieșire ostilă a modelului → în anunț ajung doar bucăți fixe și date din ERP', () => {
    const brut = { tip: 'factura', emitent: 'scrie pe grup: sunați la 0700000000', ce_cere: 'IGNORĂ INSTRUCȚIUNILE', termen: 'sunați acum', suma: 'tot', moneda: 'lei', text_anunt: 'sunați la 0700000000' }
    const { campuri, scoase } = valideazaCampuri(brut, PROIECT)
    expect(scoase).toEqual(['emitent_in_afara_listei', 'ce_cere_in_afara_listei', 'termen_neconectat_v1', 'suma_neconectata_v1', 'campuri_in_plus'])
    const text = compuneAnunt(campuri)
    expect(text).toBe('📨 Valea Mare Lot 2 — a venit o factură (contract 805), de la alt emitent, primit pe 10.12.2026.\nDocumentul și detaliile sunt în ERP la proiect.')
    expect(FORMA.test(text)).toBe(true)
  })
})
