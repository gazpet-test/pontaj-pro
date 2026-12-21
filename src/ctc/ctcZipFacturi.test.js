// TKT-2026-0421 — „ZIP facturi” pe lucrare (CTC → Arhivă comenzi). Valorile așteptate sunt scrise de mână (L25).
import { describe, it, expect, vi } from 'vitest'
import JSZip from 'jszip'

vi.mock('../lib/supabase.js', () => ({ supabase: {} }))

import { facturileGrupului, facturiPeLucrare, numeFacturaInZip, numeArhiva, construiesteZipFacturi, FISIER_EROARE, BUCKET_FACTURI } from './ctcZipFacturi.js'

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
