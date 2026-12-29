// TKT-2026-0421 — „ZIP facturi” pe lucrare (CTC → Arhivă comenzi). Valorile așteptate sunt scrise de mână (L25).
import { describe, it, expect, vi } from 'vitest'
import JSZip from 'jszip'

vi.mock('../lib/supabase.js', () => ({ supabase: {} }))

import { facturileGrupului, facturiPeLucrare, ordineArhiva, incarcaArhivaComenzi, numeFacturaInZip, faraNumeRezervat, numeArhiva, construiesteZipFacturi, FISIER_EROARE, BUCKET_FACTURI } from './ctcZipFacturi.js'

const doc = (o) => ({ tip: 'factura', _furnizor: 'Valrom', _cmd: 'CMD-12', fisier_nume: 'F 100.pdf', fisier_path: 'cmd/12/a.pdf', ...o })

describe('facturileGrupului', () => {
  it('păstrează doar facturile, în ordinea primită', () => {
    const docs = [
      { id: 1, tip: 'calitate' }, { id: 2, tip: 'factura' }, { id: 3, tip: 'aviz' },
      { id: 4, tip: 'factura' }, null, { id: 5, tip: 'Factura' }, { id: 6, tip: 'factura' },
    ]
    expect(facturileGrupului(docs).map(d => d.id)).toEqual([2, 4, 6])
  })
  it('intrare care nu e listă → listă goală', () => {
    expect(facturileGrupului(undefined)).toEqual([])
    expect(facturileGrupului(null)).toEqual([])
  })
})

describe('ordineArhiva (Jak r2: citirea e pe chei, ordinea se face în client)', () => {
  it('cele mai noi primele, fără dată întâi, la egalitate id descrescător', () => {
    const docs = [
      { id: 1, uploadat_la: '2026-12-01T10:00:00+00:00' },
      { id: 2, uploadat_la: null },
      { id: 3, uploadat_la: '2026-12-20T08:00:00+00:00' },
      { id: 4, uploadat_la: '2026-12-01T10:00:00+00:00' },
      { id: 5, uploadat_la: 'nu e data' },
      { id: 6, uploadat_la: '2026-12-15T23:59:00+00:00' },
    ]
    expect([...docs].sort(ordineArhiva).map(d => d.id)).toEqual([5, 2, 3, 6, 4, 1])
  })
})

describe('facturiPeLucrare (Jak r1: identitatea proiectului, nu eticheta)', () => {
  it('două lucrări cu aceeași etichetă rămân separate, pe cheia proiectului', () => {
    const docs = [
      { id: 1, tip: 'factura', _proiect: 'RUNC', _proiectCheie: 'p47' },
      { id: 2, tip: 'factura', _proiect: 'RUNC', _proiectCheie: 'p52' },
      { id: 3, tip: 'factura', _proiect: 'RUNC', _proiectCheie: 'p47' },
      { id: 4, tip: 'calitate', _proiect: 'RUNC', _proiectCheie: 'p47' },
    ]
    const m = facturiPeLucrare(docs)
    expect([...m.keys()]).toEqual(['p47', 'p52'])
    expect(m.get('p47').map(d => d.id)).toEqual([1, 3])
    expect(m.get('p52').map(d => d.id)).toEqual([2])
  })
  it('facturile fără proiect găsit (cheie lipsă / goală / nu e text) nu intră în nicio lucrare', () => {
    const docs = [
      { id: 1, tip: 'factura', _proiect: 'Fără proiect', _proiectCheie: null },
      { id: 2, tip: 'factura', _proiect: 'Fără proiect' },
      { id: 3, tip: 'factura', _proiectCheie: '' },
      { id: 4, tip: 'factura', _proiectCheie: 47 },
      { id: 5, tip: 'factura', _proiectCheie: 'p9' },
    ]
    const m = facturiPeLucrare(docs)
    expect([...m.keys()]).toEqual(['p9'])
    expect(m.get('p9').map(d => d.id)).toEqual([5])
  })
})

describe('numeFacturaInZip', () => {
  it('furnizor_comanda_fișier, fără caractere interzise pe Windows și fără diacritice', () => {
    const f = new Set()
    expect(numeFacturaInZip(doc({ _furnizor: 'Țevi & Fitinguri: S.R.L.', _cmd: 'CF/2026/07', fisier_nume: 'Factură nr*12 "iunie"<x>|y?.pdf' }), f))
      .toBe('Tevi_Fitinguri_S.R.L_CF_2026_07_Factura_nr_12_iunie_x_y.pdf')
  })
  it('backslash, două puncte și spații dispar; extensia originală rămâne (cu majuscule)', () => {
    expect(numeFacturaInZip(doc({ _furnizor: 'A\\B', _cmd: 'C:1', fisier_nume: 'ș ț ă î â.PDF' }), new Set()))
      .toBe('A_B_C_1_s_t_a_i_a.PDF')
  })
  it('fără fisier_nume → ultimul segment din fisier_path', () => {
    expect(numeFacturaInZip(doc({ fisier_nume: null, fisier_path: 'comenzi/55/1718000000_scan factura.jpg' }), new Set()))
      .toBe('Valrom_CMD-12_1718000000_scan_factura.jpg')
    expect(numeFacturaInZip(doc({ fisier_nume: '   ', fisier_path: 'x/y/z.pdf' }), new Set())).toBe('Valrom_CMD-12_z.pdf')
  })
  it('furnizor lipsă („—”) și comandă / fișier fără litere → nume implicite', () => {
    expect(numeFacturaInZip(doc({ _furnizor: '—', _cmd: '#', fisier_nume: '???.pdf' }), new Set()))
      .toBe('Furnizor_necunoscut_Comanda_factura.pdf')
  })
  it('coliziuni → _2, _3 înaintea extensiei; comparat fără majuscule (ca pe Windows)', () => {
    const f = new Set()
    expect(numeFacturaInZip(doc({}), f)).toBe('Valrom_CMD-12_F_100.pdf')
    expect(numeFacturaInZip(doc({}), f)).toBe('Valrom_CMD-12_F_100_2.pdf')
    // același nume cu alte majuscule = același fișier pe Windows → _3; majusculele extensiei originale rămân
    expect(numeFacturaInZip(doc({ fisier_nume: 'f 100.PDF' }), f)).toBe('Valrom_CMD-12_f_100_3.PDF')
    expect(numeFacturaInZip(doc({ fisier_nume: 'F_100.pdf' }), f)).toBe('Valrom_CMD-12_F_100_4.pdf')
    expect(numeFacturaInZip(doc({ fisier_nume: 'F 100.jpg' }), f)).toBe('Valrom_CMD-12_F_100.jpg')   // altă extensie = alt nume
  })
  it('fără extensie → fără extensie, sufixul la capăt', () => {
    const f = new Set()
    expect(numeFacturaInZip(doc({ fisier_nume: 'factura' }), f)).toBe('Valrom_CMD-12_factura')
    expect(numeFacturaInZip(doc({ fisier_nume: 'factura' }), f)).toBe('Valrom_CMD-12_factura_2')
  })
  it('lungime limitată la 120 cu tot cu sufix și extensie; fără punct final', () => {
    const lung = 'x'.repeat(300)
    const f = new Set()
    const a = numeFacturaInZip(doc({ _furnizor: 'F'.repeat(100), _cmd: 'C'.repeat(100), fisier_nume: lung + '.pdf' }), f)
    // 40 F + _ + 30 C + _ + 80 x = 152 → tăiat la 120 - 4 (.pdf) = 116: 40 F + _ + 30 C + _ + 44 x
    expect(a).toBe('F'.repeat(40) + '_' + 'C'.repeat(30) + '_' + 'x'.repeat(44) + '.pdf')
    expect(a.length).toBe(120)
    const b = numeFacturaInZip(doc({ _furnizor: 'F'.repeat(100), _cmd: 'C'.repeat(100), fisier_nume: lung + '.pdf' }), f)
    expect(b).toBe('F'.repeat(40) + '_' + 'C'.repeat(30) + '_' + 'x'.repeat(42) + '_2.pdf')
    expect(b.length).toBe(120)
    expect(numeFacturaInZip(doc({ fisier_nume: 'raport. . .pdf' }), new Set())).toBe('Valrom_CMD-12_raport.pdf')
  })
  it('furnizor care începe cu un nume rezervat Windows + punct („CON.SRL”) → „_” după partea rezervată, extensia rămâne', () => {
    const f = new Set()
    expect(numeFacturaInZip(doc({ _furnizor: 'CON.SRL', _cmd: 'C-1', fisier_nume: 'F.pdf' }), f)).toBe('CON_.SRL_C-1_F.pdf')
    expect(numeFacturaInZip(doc({ _furnizor: 'CON.SRL', _cmd: 'C-1', fisier_nume: 'F.pdf' }), f)).toBe('CON_.SRL_C-1_F_2.pdf')
    expect(numeFacturaInZip(doc({ _furnizor: 'lpt1.ro', _cmd: 'C-1', fisier_nume: 'F.pdf' }), new Set())).toBe('lpt1_.ro_C-1_F.pdf')
    expect(numeFacturaInZip(doc({ _furnizor: 'Contor.SRL', _cmd: 'C-1', fisier_nume: 'F.pdf' }), new Set())).toBe('Contor.SRL_C-1_F.pdf')
  })
  it('nume rezervat la lungimea maximă → tot 120 de caractere (baza scurtată cu 1)', () => {
    const a = numeFacturaInZip(doc({ _furnizor: 'NUL.' + 'F'.repeat(100), _cmd: 'C'.repeat(100), fisier_nume: 'x'.repeat(300) + '.pdf' }), new Set())
    // furnizor tăiat la 40 („NUL.” + 36 F) + _ + 30 C + _ + 43 x + .pdf = 119, plus „_” după NUL = 120
    expect(a).toBe('NUL_.' + 'F'.repeat(36) + '_' + 'C'.repeat(30) + '_' + 'x'.repeat(43) + '.pdf')
    expect(a.length).toBe(120)
  })
})

describe('faraNumeRezervat', () => {
  it('CON / PRN / AUX / NUL / COM0-9 / LPT0-9, cu sau fără extensie, orice majuscule → „_” după partea rezervată', () => {
    expect(faraNumeRezervat('CON.pdf')).toBe('CON_.pdf')
    expect(faraNumeRezervat('con.srl.pdf')).toBe('con_.srl.pdf')
    expect(faraNumeRezervat('Aux')).toBe('Aux_')
    expect(faraNumeRezervat('NUL.txt')).toBe('NUL_.txt')
    expect(faraNumeRezervat('COM1.x')).toBe('COM1_.x')
    expect(faraNumeRezervat('com0.x')).toBe('com0_.x')
    expect(faraNumeRezervat('LPT9.pdf')).toBe('LPT9_.pdf')
    expect(faraNumeRezervat('PRN')).toBe('PRN_')
  })
  it('numele care doar încep cu literele rezervate rămân neschimbate', () => {
    expect(faraNumeRezervat('CONTOR.pdf')).toBe('CONTOR.pdf')
    expect(faraNumeRezervat('COM10.pdf')).toBe('COM10.pdf')
    expect(faraNumeRezervat('CON_SRL_C-1_F.pdf')).toBe('CON_SRL_C-1_F.pdf')
    expect(faraNumeRezervat('Valrom_CMD-12_F1.pdf')).toBe('Valrom_CMD-12_F1.pdf')
  })
})

describe('numeArhiva', () => {
  it('Facturi_<proiect>_<zi>.zip', () => {
    expect(numeArhiva('PR-104 Prunișor–Jupa', '2026-12-21')).toBe('Facturi_PR-104_Prunisor_Jupa_2026-12-21.zip')
    expect(numeArhiva('Fără proiect', '2026-01-05')).toBe('Facturi_Fara_proiect_2026-01-05.zip')
    expect(numeArhiva('', '2026-01-05')).toBe('Facturi_Fara_proiect_2026-01-05.zip')
  })
  it('ziua implicită = Europe/Bucharest (21.12.2026 23:30 UTC = 22.12 la București)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 21, 23, 30)))
    try { expect(numeArhiva('X')).toBe('Facturi_X_2026-12-22.zip') } finally { vi.useRealTimers() }
  })
})

// client Supabase fals: download(path) → Blob / eroare / aruncă, ca supabase-js
function clientFals(raspunsuri) {
  const apeluri = []
  return {
    apeluri,
    storage: { from: (bucket) => ({ download: async (path) => {
      apeluri.push([bucket, path])
      const r = raspunsuri[path]
      if (r instanceof Error) throw r
      return r
    } }) },
  }
}
const blob = (text) => ({ data: new Blob([text], { type: 'application/pdf' }), error: null })
async function citesteZip(b) {
  const z = await JSZip.loadAsync(await b.arrayBuffer())
  const out = {}
  for (const n of Object.keys(z.files).sort()) out[n] = await z.file(n).async('string')
  return out
}

describe('construiesteZipFacturi', () => {
  const docs = [
    doc({ id: 1, fisier_nume: 'F1.pdf', fisier_path: 'p/1.pdf' }),
    { id: 9, tip: 'calitate', fisier_nume: 'cert.pdf', fisier_path: 'p/9.pdf', _furnizor: 'Valrom', _cmd: 'CMD-12' },
    doc({ id: 2, fisier_nume: 'F2.pdf', fisier_path: 'p/2.pdf', _furnizor: 'Teraplast', _cmd: 'CMD-13' }),
    doc({ id: 3, fisier_nume: 'F3.pdf', fisier_path: 'p/3.pdf' }),
  ]

  it('3 facturi, una eșuează → 2 fișiere + 000_EROARE cu numele celei eșuate; secvențial, doar bucket-ul facturilor', async () => {
    const c = clientFals({ 'p/1.pdf': blob('unu'), 'p/2.pdf': { data: null, error: { message: 'Object not found' } }, 'p/3.pdf': blob('trei') })
    const progres = []
    const r = await construiesteZipFacturi({ docs, proiect: 'PR-104', client: c, azi: '2026-12-21', onProgres: (i, k) => progres.push(`${i}/${k}`) })
    expect(c.apeluri).toEqual([['comenzi-furnizor', 'p/1.pdf'], ['comenzi-furnizor', 'p/2.pdf'], ['comenzi-furnizor', 'p/3.pdf']])
    expect(BUCKET_FACTURI).toBe('comenzi-furnizor')
    expect(progres).toEqual(['1/3', '2/3', '3/3'])
    expect(r.nume).toBe('Facturi_PR-104_2026-12-21.zip')
    expect(r.total).toBe(3)
    expect(r.adaugate).toBe(2)
    expect(r.esuate.length).toBe(1)
    const z = await citesteZip(r.blob)
    expect(Object.keys(z)).toEqual(['000_EROARE_fisiere_necitite.txt', 'Valrom_CMD-12_F1.pdf', 'Valrom_CMD-12_F3.pdf'])
    expect(z['Valrom_CMD-12_F1.pdf']).toBe('unu')
    expect(z['Valrom_CMD-12_F3.pdf']).toBe('trei')
    expect(z[FISIER_EROARE]).toBe('Aceste facturi nu au putut fi descărcate:\r\nF2.pdf — comanda CMD-13, furnizor Teraplast: Object not found\r\n')
  })

  it('o excepție de rețea pe un fișier nu oprește arhiva', async () => {
    const c = clientFals({ 'p/1.pdf': new Error('Failed to fetch'), 'p/2.pdf': blob('doi'), 'p/3.pdf': { data: null, error: null } })
    const r = await construiesteZipFacturi({ docs, proiect: 'PR-104', client: c, azi: '2026-12-21' })
    expect(r.adaugate).toBe(1)
    expect(r.esuate).toEqual([
      'F1.pdf — comanda CMD-12, furnizor Valrom: Failed to fetch',
      'F3.pdf — comanda CMD-12, furnizor Valrom: fără date',
    ])
    expect(Object.keys(await citesteZip(r.blob))).toEqual(['000_EROARE_fisiere_necitite.txt', 'Teraplast_CMD-13_F2.pdf'])
  })

  it('un fișier gol (0 octeți, fără eroare) intră la „eșuate”, nu în arhivă și nu în contor', async () => {
    const c = clientFals({ 'p/1.pdf': blob('unu'), 'p/2.pdf': { data: new Blob([], { type: 'application/pdf' }), error: null }, 'p/3.pdf': blob('trei') })
    const r = await construiesteZipFacturi({ docs, proiect: 'PR-104', client: c, azi: '2026-12-21' })
    expect(r.adaugate).toBe(2)
    expect(r.esuate).toEqual(['F2.pdf — comanda CMD-13, furnizor Teraplast: fișier gol (0 octeți)'])
    const z = await citesteZip(r.blob)
    expect(Object.keys(z)).toEqual(['000_EROARE_fisiere_necitite.txt', 'Valrom_CMD-12_F1.pdf', 'Valrom_CMD-12_F3.pdf'])
  })

  it('toate fișierele goale → fără arhivă, eroare clară', async () => {
    const gol = () => ({ data: new Blob([]), error: null })
    const c = clientFals({ 'p/1.pdf': gol(), 'p/2.pdf': gol(), 'p/3.pdf': gol() })
    const r = await construiesteZipFacturi({ docs, proiect: 'PR-104', client: c, azi: '2026-12-21' })
    expect(r.blob).toBeNull()
    expect(r.eroare).toBe('Nicio factură nu s-a putut descărca (3 din 3).')
  })

  it('toate eșuează → fără arhivă, eroare clară', async () => {
    const c = clientFals({ 'p/1.pdf': { data: null, error: { message: 'x' } }, 'p/2.pdf': new Error('y'), 'p/3.pdf': { data: null, error: { message: 'z' } } })
    const r = await construiesteZipFacturi({ docs, proiect: 'PR-104', client: c, azi: '2026-12-21' })
    expect(r.blob).toBeNull()
    expect(r.eroare).toBe('Nicio factură nu s-a putut descărca (3 din 3).')
    expect(r.esuate.length).toBe(3)
  })

  it('nicio factură → fără descărcări, fără arhivă', async () => {
    const c = clientFals({})
    const r = await construiesteZipFacturi({ docs: [docs[1]], proiect: 'PR-104', client: c })
    expect(r.blob).toBeNull()
    expect(r.eroare).toBe('Lucrarea nu are nicio factură încărcată.')
    expect(c.apeluri).toEqual([])
  })

  it('pagina închisă în timpul lucrului (esteActiv fals) → se oprește, fără arhivă', async () => {
    const c = clientFals({ 'p/1.pdf': blob('unu'), 'p/2.pdf': blob('doi'), 'p/3.pdf': blob('trei') })
    let activ = true
    const r = await construiesteZipFacturi({ docs, proiect: 'PR-104', client: c, esteActiv: () => activ, onProgres: (i) => { if (i === 2) activ = false } })
    expect(r.anulat).toBe(true)
    expect(r.blob).toBeNull()
    expect(c.apeluri.length).toBe(2)
  })

  it('aceeași factură de două ori (aceleași nume) → _2 în arhivă', async () => {
    const dubla = [doc({ fisier_path: 'p/a.pdf' }), doc({ fisier_path: 'p/b.pdf' })]
    const c = clientFals({ 'p/a.pdf': blob('a'), 'p/b.pdf': blob('b') })
    const r = await construiesteZipFacturi({ docs: dubla, proiect: 'Fără proiect', client: c, azi: '2026-12-21' })
    expect(r.nume).toBe('Facturi_Fara_proiect_2026-12-21.zip')
    expect(await citesteZip(r.blob)).toEqual({ 'Valrom_CMD-12_F_100.pdf': 'a', 'Valrom_CMD-12_F_100_2.pdf': 'b' })
  })
})

// ─── TKT-2026-0424: „ZIP calitate” (certificate, declarații, avize, pe dosare). Nume inventate, valori scrise de mână (L25). ───
import { documenteleGrupului, calitatePeLucrare, numeDocumentInZip, numeArhivaCalitate, construiesteZipCalitate, TIPURI_CALITATE, DOSARE_CALITATE } from './ctcZipFacturi.js'

// conținutul arhivei: fișierele (fără intrările de dosar) + lista dosarelor
async function citesteZipCuDosare(b) {
  const z = await JSZip.loadAsync(await b.arrayBuffer())
  const fisiere = {}
  const dosare = []
  for (const n of Object.keys(z.files).sort()) {
    if (z.files[n].dir) dosare.push(n)
    else fisiere[n] = await z.file(n).async('string')
  }
  return { fisiere, dosare }
}
const dc = (o) => ({ _furnizor: 'Furnizor A', _cmd: 'C-1', _proiect: 'PR-1', _proiectCheie: 'p1', ...o })

describe('ZIP calitate: tipurile incluse / excluse', () => {
  it('calitate, declarație, aviz intră; factura, altele, tip cu majuscule sau lipsă nu', () => {
    expect(TIPURI_CALITATE).toEqual(['calitate', 'declaratie', 'aviz'])
    expect(DOSARE_CALITATE).toEqual({ calitate: 'Calitate', declaratie: 'Declaratii', aviz: 'Avize' })
    const docs = [
      { id: 1, tip: 'calitate' }, { id: 2, tip: 'factura' }, { id: 3, tip: 'declaratie' }, { id: 4, tip: 'altele' },
      { id: 5, tip: 'aviz' }, { id: 6, tip: 'Calitate' }, { id: 7 }, null,
    ]
    expect(documenteleGrupului(docs, TIPURI_CALITATE).map(d => d.id)).toEqual([1, 3, 5])
    expect(documenteleGrupului(docs, undefined)).toEqual([])
  })
  it('pe lucrare, după cheia proiectului; fără proiect nu intră', () => {
    const docs = [
      dc({ id: 1, tip: 'calitate' }), dc({ id: 2, tip: 'factura' }), dc({ id: 3, tip: 'aviz', _proiectCheie: 'p2' }),
      dc({ id: 4, tip: 'declaratie', _proiectCheie: null }), dc({ id: 5, tip: 'declaratie' }),
    ]
    const m = calitatePeLucrare(docs)
    expect([...m.entries()].map(([k, v]) => [k, v.map(d => d.id)])).toEqual([['p1', [1, 5]], ['p2', [3]]])
  })
})

describe('ZIP calitate: numele', () => {
  it('numele arhivei: Calitate_<proiect>_<zi>.zip și Calitate_noi_<proiect>_<zi>.zip', () => {
    expect(numeArhivaCalitate('PR-1 Lot Ă', '2026-12-29')).toBe('Calitate_PR-1_Lot_A_2026-12-29.zip')
    expect(numeArhivaCalitate('PR-1 Lot Ă', '2026-12-29', true)).toBe('Calitate_noi_PR-1_Lot_A_2026-12-29.zip')
    expect(numeArhivaCalitate('', '2026-12-29', true)).toBe('Calitate_noi_Fara_proiect_2026-12-29.zip')
    // facturile rămân cu numele lor
    expect(numeArhiva('PR-1 Lot Ă', '2026-12-29')).toBe('Facturi_PR-1_Lot_A_2026-12-29.zip')
  })
  it('ziua implicită = Europe/Bucharest (31.12.2026 22:30 UTC = 01.01.2027 la București)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 31, 22, 30)))
    try {
      expect(numeArhivaCalitate('X')).toBe('Calitate_X_2027-01-01.zip')
      expect(numeArhivaCalitate('X', undefined, true)).toBe('Calitate_noi_X_2027-01-01.zip')
    } finally { vi.useRealTimers() }
  })
  it('numele din dosar: aceleași reguli; fișier fără litere → „document”', () => {
    expect(numeDocumentInZip(dc({ fisier_nume: '???.pdf' }), new Set())).toBe('Furnizor_A_C-1_document.pdf')
    expect(numeDocumentInZip(dc({ _furnizor: '—', _cmd: '#', fisier_nume: 'Certificat ș.pdf' }), new Set())).toBe('Furnizor_necunoscut_Comanda_Certificat_s.pdf')
    expect(numeDocumentInZip(dc({ _furnizor: 'AUX', fisier_nume: 'c.pdf' }), new Set())).toBe('AUX_C-1_c.pdf')   // „AUX_C-1_c” nu e rezervat
    expect(numeDocumentInZip(dc({ _furnizor: 'AUX.SRL', fisier_nume: 'c.pdf' }), new Set())).toBe('AUX_.SRL_C-1_c.pdf')
  })
})

describe('construiesteZipCalitate', () => {
  const docs = [
    dc({ id: 1, tip: 'calitate', fisier_nume: 'cert.pdf', fisier_path: 'q/1.pdf' }),
    dc({ id: 2, tip: 'declaratie', fisier_nume: 'decl.pdf', fisier_path: 'q/2.pdf' }),
    dc({ id: 3, tip: 'aviz', fisier_nume: 'aviz 1.pdf', fisier_path: 'q/3.pdf', _furnizor: 'Furnizor B', _cmd: 'C-2' }),
    dc({ id: 4, tip: 'factura', fisier_nume: 'fact.pdf', fisier_path: 'q/4.pdf' }),
    dc({ id: 5, tip: 'altele', fisier_nume: 'alt.pdf', fisier_path: 'q/5.pdf' }),
    dc({ id: 6, tip: 'calitate', fisier_nume: 'CERT.pdf', fisier_path: 'q/6.pdf' }),    // același nume fără majuscule → _2 în Calitate/
    dc({ id: 7, tip: 'declaratie', fisier_nume: 'cert.pdf', fisier_path: 'q/7.pdf' }),  // același nume, alt dosar → fără sufix
    dc({ id: 8, tip: 'aviz', fisier_nume: 'aviz 2.pdf', fisier_path: 'q/8.pdf' }),      // eșuează
  ]

  it('doar calitate / declarații / avize, pe dosare; coliziuni pe dosar; eșuatele în 000_EROARE; ids = doar cele puse', async () => {
    const c = clientFals({
      'q/1.pdf': blob('c1'), 'q/2.pdf': blob('d2'), 'q/3.pdf': blob('a3'), 'q/6.pdf': blob('c6'), 'q/7.pdf': blob('d7'),
      'q/8.pdf': { data: null, error: { message: 'Object not found' } },
    })
    const progres = []
    const r = await construiesteZipCalitate({ docs, proiect: 'PR-1', client: c, azi: '2026-12-29', onProgres: (i, k) => progres.push(`${i}/${k}`) })
    expect(c.apeluri).toEqual([
      ['comenzi-furnizor', 'q/1.pdf'], ['comenzi-furnizor', 'q/2.pdf'], ['comenzi-furnizor', 'q/3.pdf'],
      ['comenzi-furnizor', 'q/6.pdf'], ['comenzi-furnizor', 'q/7.pdf'], ['comenzi-furnizor', 'q/8.pdf'],
    ])
    expect(progres).toEqual(['1/6', '2/6', '3/6', '4/6', '5/6', '6/6'])
    expect(r.nume).toBe('Calitate_PR-1_2026-12-29.zip')
    expect(r.total).toBe(6)
    expect(r.adaugate).toBe(5)
    expect(r.ids).toEqual([1, 2, 3, 6, 7])
    const { fisiere, dosare } = await citesteZipCuDosare(r.blob)
    expect(dosare).toEqual(['Avize/', 'Calitate/', 'Declaratii/'])
    expect(fisiere).toEqual({
      '000_EROARE_fisiere_necitite.txt': 'Aceste documente nu au putut fi descărcate:\r\naviz 2.pdf — comanda C-1, furnizor Furnizor A: Object not found\r\n',
      'Avize/Furnizor_B_C-2_aviz_1.pdf': 'a3',
      'Calitate/Furnizor_A_C-1_cert.pdf': 'c1',
      'Calitate/Furnizor_A_C-1_CERT_2.pdf': 'c6',
      'Declaratii/Furnizor_A_C-1_cert.pdf': 'd7',
      'Declaratii/Furnizor_A_C-1_decl.pdf': 'd2',
    })
  })

  it('„doar noi” schimbă doar numele arhivei (apelantul dă documentele noi)', async () => {
    const c = clientFals({ 'q/2.pdf': blob('d2') })
    const r = await construiesteZipCalitate({ docs: [docs[1], docs[3]], proiect: 'PR-1', client: c, azi: '2026-12-29', doarNoi: true })
    expect(r.nume).toBe('Calitate_noi_PR-1_2026-12-29.zip')
    expect(r.ids).toEqual([2])
    expect((await citesteZipCuDosare(r.blob)).fisiere).toEqual({ 'Declaratii/Furnizor_A_C-1_decl.pdf': 'd2' })
  })

  it('niciun document de calitate (doar factură / altele) → fără descărcări, eroare clară', async () => {
    const c = clientFals({})
    const r = await construiesteZipCalitate({ docs: [docs[3], docs[4]], proiect: 'PR-1', client: c })
    expect(r.blob).toBeNull()
    expect(r.ids).toEqual([])
    expect(r.eroare).toBe('Lucrarea nu are niciun document de calitate (certificat, declarație, aviz) încărcat.')
    expect(c.apeluri).toEqual([])
  })

  it('toate eșuează (eroare, fișier gol) → fără arhivă, ids gol', async () => {
    const c = clientFals({ 'q/1.pdf': new Error('Failed to fetch'), 'q/2.pdf': { data: new Blob([]), error: null } })
    const r = await construiesteZipCalitate({ docs: [docs[0], docs[1]], proiect: 'PR-1', client: c, azi: '2026-12-29' })
    expect(r.blob).toBeNull()
    expect(r.ids).toEqual([])
    expect(r.eroare).toBe('Niciun document de calitate nu s-a putut descărca (2 din 2).')
  })

  it('pagina închisă în timpul lucrului → anulat, fără arhivă', async () => {
    const c = clientFals({ 'q/1.pdf': blob('c1'), 'q/2.pdf': blob('d2'), 'q/3.pdf': blob('a3') })
    let activ = true
    const r = await construiesteZipCalitate({ docs, proiect: 'PR-1', client: c, esteActiv: () => activ, onProgres: (i) => { if (i === 2) activ = false } })
    expect(r.anulat).toBe(true)
    expect(r.blob).toBeNull()
    expect(c.apeluri.length).toBe(2)
  })

  it('facturile: aceeași arhivă ca înainte, plus id-urile puse efectiv', async () => {
    const c = clientFals({ 'q/4.pdf': blob('f4'), 'q/9.pdf': { data: null, error: null } })
    const facturi = [docs[3], dc({ id: 9, tip: 'factura', fisier_nume: 'f9.pdf', fisier_path: 'q/9.pdf' }), docs[0]]
    const r = await construiesteZipFacturi({ docs: facturi, proiect: 'PR-1', client: c, azi: '2026-12-29' })
    expect(r.nume).toBe('Facturi_PR-1_2026-12-29.zip')
    expect(r.ids).toEqual([4])
    expect(await citesteZip(r.blob)).toEqual({
      '000_EROARE_fisiere_necitite.txt': 'Aceste facturi nu au putut fi descărcate:\r\nf9.pdf — comanda C-1, furnizor Furnizor A: fără date\r\n',
      'Furnizor_A_C-1_fact.pdf': 'f4',
    })
  })
})

// client Supabase fals pentru citirea pe chei: from(t).select().order('id').limit(n).gt('id', u) → { data, error }
function clientTabele(tabele, { eroarePe = null, cereri = [] } = {}) {
  return {
    from(t) {
      const st = { t, gt: null, limit: Infinity }
      const q = {
        select() { return q },
        order() { return q },
        limit(n) { st.limit = n; return q },
        gt(_c, u) { st.gt = u; return q },
        then(res, rej) {
          cereri.push(`${t}>${st.gt ?? '-'}`)
          if (eroarePe === t) return Promise.resolve({ data: null, error: { message: `eroare ${t}` } }).then(res, rej)
          const data = (tabele[t] || []).filter(r => st.gt == null || r.id > st.gt).sort((a, b) => a.id - b.id).slice(0, st.limit)
          return Promise.resolve({ data, error: null }).then(res, rej)
        },
      }
      return q
    },
  }
}

describe('incarcaArhivaComenzi (Jak r2: toate rândurile, eroarea se aruncă)', () => {
  const tabele = {
    comenzi_furnizor_documente: [
      { id: 1, comanda_id: 10, tip: 'factura', uploadat_la: '2026-12-01T10:00:00+00:00' },
      { id: 2, comanda_id: 11, tip: 'factura', uploadat_la: '2026-12-03T10:00:00+00:00' },
      { id: 3, comanda_id: 12, tip: 'calitate', uploadat_la: '2026-12-02T10:00:00+00:00' },
      { id: 4, comanda_id: 99, tip: 'factura', uploadat_la: '2026-12-04T10:00:00+00:00' },
      { id: 5, comanda_id: 13, tip: 'factura', uploadat_la: '2026-12-05T10:00:00+00:00' },
    ],
    comenzi_furnizor: [
      { id: 10, numar_comanda: 'C-10', furnizor_id: 7, proiect_id: 47 },
      { id: 11, numar_comanda: 'C-11', furnizor_id: 8, proiect_id: 52 },
      { id: 12, numar_comanda: 'C-12', furnizor_id: 7, proiect_id: 47 },
      { id: 13, numar_comanda: 'C-13', furnizor_id: 7, proiect_id: 60 },
    ],
    logistica_furnizori: [{ id: 7, nume: 'Valrom' }, { id: 8, nume: 'Teraplast' }],
    executie_proiecte: [{ id: 47, cod_intern: 'RUNC', nume: 'Runc–Borsec' }, { id: 52, cod_intern: 'RUNC', nume: 'Runc 2' }],
  }

  it('citește pe pagini mici până la pagina goală și asociază pe identitatea proiectului', async () => {
    const cereri = []
    const r = await incarcaArhivaComenzi({ client: clientTabele(tabele, { cereri }), pas: 2 })
    // documente: 3 pagini cu date (1-2, 3-4, 5) + pagina goală
    expect(cereri.filter(c => c.startsWith('comenzi_furnizor_documente'))).toEqual([
      'comenzi_furnizor_documente>-', 'comenzi_furnizor_documente>2', 'comenzi_furnizor_documente>4', 'comenzi_furnizor_documente>5',
    ])
    expect(r.map(d => d.id)).toEqual([5, 4, 2, 3, 1])
    expect(r.map(d => [d.id, d._proiectCheie, d._proiect, d._cmd, d._furnizor])).toEqual([
      [5, null, 'Fără proiect', 'C-13', 'Valrom'],      // proiectul 60 nu există în listă → fără proiect
      [4, null, 'Fără proiect', '#99', '—'],            // comanda 99 nu există
      [2, 'p52', 'RUNC', 'C-11', 'Teraplast'],
      [3, 'p47', 'RUNC', 'C-12', 'Valrom'],
      [1, 'p47', 'RUNC', 'C-10', 'Valrom'],
    ])
    const m = facturiPeLucrare(r)
    expect([...m.entries()].map(([k, v]) => [k, v.map(d => d.id)])).toEqual([['p52', [2]], ['p47', [1]]])
  })

  it('o eroare pe ORICARE din cele 4 citiri se aruncă (nu listă goală / parțială)', async () => {
    for (const t of ['comenzi_furnizor_documente', 'comenzi_furnizor', 'logistica_furnizori', 'executie_proiecte']) {
      await expect(incarcaArhivaComenzi({ client: clientTabele(tabele, { eroarePe: t }), pas: 2 })).rejects.toMatchObject({ message: `eroare ${t}` })
    }
  })
})
