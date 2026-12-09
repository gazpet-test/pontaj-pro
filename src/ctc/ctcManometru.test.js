// Teste: citirea Excel-ului manometrului înregistrator (ctcManometru.js).
// Valorile așteptate vin din surse INDEPENDENTE de parser (L25): cifrele din cererea din teren (129 de înregistrări, start 08.10.2026 11:11:12, prima
// 77 bar / 19,25 °C, ultima 66,5 bar / 25,28 °C după 32 h), citirea brută a aceleiași foi cu SheetJS (sheet_to_json) și SHA-256 calculat cu sha256sum.
// Fixtura din repo = copia celulă cu celulă a exportului real, fără metadatele fișierului (scripts/fixtures/manometru/genereaza_fixtura.mjs); dacă originalul
// e disponibil local (MANOMETRU_ORIGINAL sau calea implicită), se verifică și el și egalitatea fixturii cu el.
// Formele diferite se scriu ca fișiere Excel REALE (XLSX.write) și se recitesc, ca în browser.
import { describe, it, expect, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx-js-style'
import {
  citesteExcelManometru, citesteFoaieManometru, clasificaCelula, valoareCanal, timpScurs, unitateDinAntet, citesteDataStart, citesteOraStart,
  fmtMoment, fmtDurata, pasObisnuit, salturi, esteExcel, esteDiagramaProba, verificaAlegereExcel, numeDiagrama, esteDiagramaGenerata,
  MESAJ_FORMAT_NECUNOSCUT, MAX_BYTES_EXCEL, numeColoana, interpretariOraLocala, treceSchimbareaOrei,
} from './ctcManometru.js'
import { ceriAlegere, verificaSelectie } from './ctcIncarcare.js'

const AICI = path.dirname(fileURLToPath(import.meta.url))
const FIXTURA = path.join(AICI, '..', '..', 'scripts', 'fixtures', 'manometru', 'manometru_grafico.xls')
const ORIGINAL = process.env.MANOMETRU_ORIGINAL || 'C:/Users/Public/paw-data/brief/manometru_excel/exemplu_manometru.xls'
const ARE_ORIGINAL = fs.existsSync(ORIGINAL)
const SHA_ORIGINAL = 'ccccdfcf61cff0304fe5472e7f365ed06feda301912ab30f06cc22a3d9465979'   // sha256sum pe exportul din teren

const MIME_XLS = 'application/vnd.ms-excel'
const fisierDinCale = (cale, nume = path.basename(cale)) => new File([fs.readFileSync(cale)], nume, { type: MIME_XLS })
// fișier Excel real din foi [nume, aoa, modifica?]; modifica(ws) pune celule speciale (erori, formule, TRUE)
function fisierExcel(foi, { nume = 'manometru.xlsx', bookType = 'xlsx' } = {}) {
  const wb = XLSX.utils.book_new()
  for (const [n, aoa, modifica] of foi) {
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    if (modifica) { modifica(ws); ws['!ref'] = ws['!ref'] }
    XLSX.utils.book_append_sheet(wb, ws, n)
  }
  return new File([XLSX.write(wb, { type: 'buffer', bookType })], nume, { type: bookType === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : MIME_XLS })
}
const zi = (sec) => sec / 86400
const ANTET = ['t(hh:mm:ss)', 'CH1(bar)', 'CH2(Celsius)']
const foaie = (randuri, { antet = ANTET, data = 'Date : 08-10-2026', ora = 'Hour : 11:11:12' } = {}) => [[data], [ora], antet, ...randuri]
const simplu = (randuri, opt) => fisierExcel([['Grafico', foaie(randuri, opt)]])
const citeste = (f) => citesteExcelManometru(f, { xlsx: XLSX })
const tipuri = (rez) => rez.avertismente.map(a => a.tip)
const R3 = [[zi(0), 77, 19.25], [zi(900), 77, 19.5], [zi(1800), 76.9, 19.75]]

// așteptările din cererea din teren + citirea brută (SheetJS) a foii, independentă de parser
async function verificaExemplul(f) {
  const rez = await citeste(f)
  expect(rez.puncte).toHaveLength(129)
  expect(fmtMoment(rez.startMs)).toBe('08.10.2026 11:11:12')
  expect(fmtMoment(rez.primulMs)).toBe('08.10.2026 11:11:12')
  expect(fmtMoment(rez.sfarsitMs)).toBe('09.10.2026 19:11:12')
  expect(rez.durata).toBe(32 * 3600)
  expect(fmtDurata(rez.durata)).toBe('32:00:00')
  expect(rez.pas).toBe(15 * 60)
  expect(rez.canale).toEqual([
    { nr: 1, antet: 'CH1(bar)', coloana: 'B', marime: 'presiune', um: 'bar' },
    { nr: 2, antet: 'CH2(Celsius)', coloana: 'C', marime: 'temperatura', um: '°C' },
  ])
  const [p, t] = rez.statistici
  expect([p.prima.valoare, t.prima.valoare]).toEqual([77, 19.25])
  expect([p.ultima.valoare, t.ultima.valoare]).toEqual([66.5, 25.28])
  expect([p.ultima.secunde, t.ultima.secunde]).toEqual([115200, 115200])
  expect([p.lipsa, t.lipsa]).toEqual([[], []])
  // toate cele 129 de rânduri, față de citirea brută a foii (fără parser)
  const wb = XLSX.read(fs.readFileSync(ARE_ORIGINAL ? ORIGINAL : FIXTURA), { type: 'buffer' })
  const brut = XLSX.utils.sheet_to_json(wb.Sheets.Grafico, { header: 1, raw: true, defval: null }).slice(3)
  expect(brut).toHaveLength(129)
  rez.puncte.forEach((x, i) => {
    expect(x.secunde).toBe(Math.round(brut[i][0] * 86400))
    expect(x.valori).toEqual([brut[i][1], brut[i][2]])
  })
  expect(Math.min(...brut.map(r => r[1]))).toBe(p.min.valoare)
  expect(Math.max(...brut.map(r => r[2]))).toBe(t.max.valoare)
  // canalele CH3–CH16 sunt goale; CH5 are un „`” rătăcit la rândul 30 → avertisment, nu refuz; coborârea presiunii 76 → 66,3 bar = un singur avertisment
  expect(rez.ignorate.map(x => x.nr)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
  expect(rez.ignorate.find(x => x.nr === 5).rele).toEqual([{ rand: 30, motiv: 'text „`” în loc de număr' }])
  expect(tipuri(rez)).toEqual(['celule_ratacite', 'salt_presiune'])
  expect(rez.avertismente[1].text).toContain('de la 76 la 66,3 bar între 08.10.2026 17:41:12 și 08.10.2026 18:26:12')
  expect(rez.pauze).toEqual([])
  return rez
}

describe('fișierul din teren (export „Grafico”)', () => {
  it('fixtura din repo: parsare exactă (129 puncte, 08.10.2026 11:11:12, 77 bar / 19,25 °C → 66,5 bar / 25,28 °C după 32 h)', async () => {
    const rez = await verificaExemplul(fisierDinCale(FIXTURA, 'exemplu_manometru.xls'))
    expect(rez.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(rez.foaie).toBe('Grafico')
  })
  it.runIf(ARE_ORIGINAL)('exportul ORIGINAL (.xls vechi): aceeași parsare + SHA-256 egal cu sha256sum', async () => {
    const rez = await verificaExemplul(fisierDinCale(ORIGINAL))
    expect(rez.sha256).toBe(SHA_ORIGINAL)
    expect(rez.fisierNume).toBe('exemplu_manometru.xls')
  })
  it.runIf(ARE_ORIGINAL)('fixtura = originalul celulă cu celulă (tip + valoare), fără metadatele originalului', () => {
    const a = XLSX.read(fs.readFileSync(ORIGINAL), { type: 'buffer', sheetStubs: true })
    const b = XLSX.read(fs.readFileSync(FIXTURA), { type: 'buffer', sheetStubs: true })
    expect(b.SheetNames).toEqual(a.SheetNames)
    const wa = a.Sheets.Grafico, wbb = b.Sheets.Grafico
    expect(wbb['!ref']).toBe(wa['!ref'])
    const chei = Object.keys(wa).filter(k => k[0] !== '!')
    expect(Object.keys(wbb).filter(k => k[0] !== '!').sort()).toEqual([...chei].sort())
    for (const k of chei) expect([k, wbb[k].t, wbb[k].v]).toEqual([k, wa[k].t, wa[k].v])
    // metadatele: originalul are autor, fixtura nu are nimic (bookProps întoarce doar metadatele)
    expect(XLSX.read(fs.readFileSync(ORIGINAL), { type: 'buffer', bookProps: true }).Props?.Author).toBeTruthy()
    expect(XLSX.read(fs.readFileSync(FIXTURA), { type: 'buffer', bookProps: true }).Props || {}).toEqual({})
  })
})

describe('antete și forme diferite', () => {
  it('temperatura pe CH1, presiunea pe CH2, unități cu spații / „°C” / litere mici → recunoscute pe antet, nu pe poziție', async () => {
    const rez = await citeste(simplu([[zi(0), 19.25, 77], [zi(900), 19.5, 77]], { antet: ['t ( hh:mm:ss )', 'ch1( °C )', 'CH2 (Bar)'] }))
    expect(rez.canale.map(c => [c.nr, c.marime, c.um, c.coloana])).toEqual([[1, 'temperatura', '°C', 'B'], [2, 'presiune', 'bar', 'C']])
    expect(rez.statistici[1].prima.valoare).toBe(77)
  })
  it('.xls (BIFF8) scris din nou se citește la fel ca .xlsx', async () => {
    const f = fisierExcel([['Foaie1', foaie(R3)]], { nume: 'm.xls', bookType: 'biff8' })
    const rez = await citeste(f)
    expect(rez.puncte.map(p => p.valori)).toEqual([[77, 19.25], [77, 19.5], [76.9, 19.75]])
  })
  it('timpul ca text „h:mm:ss” și valorile ca text cu punct sau virgulă (un singur separator) → aceleași numere', async () => {
    const rez = await citeste(simplu([['0:00:00', '77', '19.25'], ['0:15:00', '76,5', '19,5'], ['32:00:00', 66.5, 25.28]]))
    expect(rez.puncte.map(p => [p.secunde, ...p.valori])).toEqual([[0, 77, 19.25], [900, 76.5, 19.5], [115200, 66.5, 25.28]])
  })
  it('valoare text ambiguă („1.234,5”) pe un canal folosit → refuz cu rândul și coloana', async () => {
    await expect(citeste(simplu([[zi(0), 77, 19], [zi(900), '1.234,5', 19]]))).rejects.toThrow('Rândul 5, canalul CH1 (coloana B): text „1.234,5” în loc de număr')
  })
  it('unitate necunoscută (psi) pe un canal cu date → avertisment, canalul NU intră (nu se convertește); singurul canal de presiune în psi → refuz', async () => {
    const rez = await citeste(simplu([[zi(0), 77, 19, 1100], [zi(900), 77, 19.5, 1100]], { antet: [...ANTET, 'CH3(psi)'] }))
    expect(rez.canale.map(c => c.nr)).toEqual([1, 2])
    expect(rez.ignorate).toEqual([expect.objectContaining({ nr: 3, motiv: 'unitate_necunoscuta', unitateText: 'psi', nrValori: 2 })])
    expect(tipuri(rez)).toContain('unitate_necunoscuta')
    const e = await citeste(simplu([[zi(0), 1100, 19], [zi(900), 1100, 19.5]], { antet: ['t(hh:mm:ss)', 'CH1(psi)', 'CH2(Celsius)'] })).catch(x => x)
    expect(e.formatNecunoscut).toBe(true)
    expect(e.message).toContain('nu are niciun canal de presiune în bar')
    expect(e.message).toContain('CH1 „psi”')
  })
  it('fără canal de temperatură → merge, cu avertisment', async () => {
    const rez = await citeste(simplu([[zi(0), 77], [zi(900), 77]], { antet: ['t(hh:mm:ss)', 'CH1(bar)'] }))
    expect(tipuri(rez)).toEqual(['fara_temperatura'])
  })
  it('valori lipsă pe un canal folosit: rămân LIPSĂ (nu 0), nu intră în minim, avertisment cu momentele', async () => {
    const rez = await citeste(simplu([[zi(0), 77, 19], [zi(900), ' ', 19.5], [zi(1800), 76.9, null], [zi(2700), 76.8, 20]]))
    expect(rez.puncte.map(p => p.valori)).toEqual([[77, 19], [null, 19.5], [76.9, null], [76.8, 20]])
    expect(rez.statistici[0].min.valoare).toBe(76.8)
    expect(rez.statistici[0].lipsa).toEqual([900])
    const t = rez.avertismente.filter(a => a.tip === 'lipsa_valori').map(a => a.text)
    expect(t[0]).toContain('CH1 (bar): lipsesc 1 valoare (la 11:26:12)')
    expect(t[1]).toContain('CH2 (°C): lipsesc 1 valoare (la 11:41:12)')
  })
  it('pauză în înregistrare (timp sărit) → avertisment cu intervalul și citirile lipsă', async () => {
    const rez = await citeste(simplu([[zi(0), 77, 19], [zi(900), 77, 19], [zi(4500), 77, 19], [zi(5400), 77, 19]]))
    expect(rez.pas).toBe(900)
    expect(rez.pauze).toEqual([{ de: 900, pana: 4500, lipsa: 3 }])
    expect(rez.avertismente.find(a => a.tip === 'pauza').text).toBe('Între 08.10.2026 11:26:12 și 08.10.2026 12:26:12 nu există înregistrări (pasul obișnuit e 15 min; lipsesc ~3 citiri).')
  })
  it('prima înregistrare după ora de pornire, rânduri goale în mijloc (avertisment) și la final (ignorate)', async () => {
    const rez = await citeste(simplu([[zi(900), 77, 19], [null], [zi(1800), 77, 19], [zi(2700), 77, 19], [null], [' ', ' ', ' ']]))
    expect(rez.puncte).toHaveLength(3)
    expect(tipuri(rez)).toEqual(['start_nenul', 'randuri_goale'])
    expect(fmtMoment(rez.primulMs)).toBe('08.10.2026 11:26:12')
  })
  it('salt de temperatură peste 5 °C între citiri vecine → avertisment; schimbarea orei de iarnă (25.10.2026) în interval → avertisment', async () => {
    const rez = await citeste(simplu([[zi(0), 77, 19], [zi(900), 77, 26], [zi(36000), 77, 26]], { data: 'Date : 24-10-2026', ora: 'Hour : 20:00:00' }))
    expect(tipuri(rez)).toEqual(expect.arrayContaining(['salt_temperatura', 'schimbare_ora', 'pauza']))
    const fara = await citeste(simplu(R3))
    expect(tipuri(fara)).not.toContain('schimbare_ora')
  })
  it('schimbarea orei, Jakarinos r1 P2: 25.10.2026 03:30–04:30 (oră repetată) și 29.03.2026 02:30–03:30 (oră sărită) → avertisment; capetele cu același decalaj nu-l ascund', async () => {
    const u = (z, l, h, m) => Date.UTC(2026, l - 1, z, h, m)
    expect(interpretariOraLocala(u(25, 10, 3, 30))).toEqual([120, 180])   // ora 03:30 există de două ori
    expect(interpretariOraLocala(u(29, 3, 3, 30))).toEqual([])            // ora 03:30 nu există
    expect(interpretariOraLocala(u(8, 10, 11, 11))).toEqual([180])
    expect(interpretariOraLocala(u(8, 12, 11, 11))).toEqual([120])
    expect(treceSchimbareaOrei(u(25, 10, 3, 30), u(25, 10, 4, 30))).toBe(true)
    expect(treceSchimbareaOrei(u(29, 3, 2, 30), u(29, 3, 3, 30))).toBe(true)
    expect(treceSchimbareaOrei(u(1, 10, 0, 0), u(1, 12, 0, 0))).toBe(true)
    expect(treceSchimbareaOrei(u(8, 10, 11, 11), u(9, 10, 19, 11))).toBe(false)
    expect(treceSchimbareaOrei(u(20, 3, 0, 0), u(1, 11, 0, 0))).toBe(true)   // două schimbări: capetele au același decalaj, scanarea le prinde
    const rez = await citeste(simplu([[zi(0), 77, 19], [zi(900), 77, 19], [zi(3600), 77, 19]], { data: 'Date : 25-10-2026', ora: 'Hour : 03:30:00' }))
    expect(tipuri(rez)).toContain('schimbare_ora')
  })
  it('amprenta SHA-256 obligatorie: dacă browserul n-o poate calcula, fișierul nu se citește (diagrama nu se generează)', async () => {
    const spion = vi.spyOn(globalThis.crypto.subtle, 'digest').mockRejectedValue(new Error('indisponibil'))
    try {
      await expect(citeste(simplu(R3))).rejects.toThrow('nu a putut calcula amprenta (SHA-256)')
    } finally { spion.mockRestore() }
    expect((await citeste(simplu(R3))).sha256).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('refuzuri: alt format / fișier stricat / celule care nu se pot citi (nu se ghicește)', () => {
  const refuz = async (f, text, { format = null } = {}) => {
    const e = await citeste(f).then(() => null, x => x)
    expect(e, 'trebuia refuzat').toBeInstanceOf(Error)
    expect(e.message).toContain(text)
    if (format !== null) expect(!!e.formatNecunoscut).toBe(format)
    return e
  }
  it('alt model de manometru (antet în română, data ca dată Excel) → mesaj clar de format necunoscut', async () => {
    await refuz(fisierExcel([['S', [['Data', 'Ora', 'Presiune'], [46303, 0.5, 77]]]]), MESAJ_FORMAT_NECUNOSCUT, { format: true })
    await refuz(fisierExcel([['S', [['Date : 2026-10-08'], ['Hour : 11:11:12'], ANTET, ...R3]]]), MESAJ_FORMAT_NECUNOSCUT, { format: true })
  })
  it('data / ora imposibile → refuz', async () => {
    await refuz(simplu(R3, { data: 'Date : 31-02-2026' }), 'nu e o zi validă', { format: true })
    await refuz(simplu(R3, { ora: 'Hour : 24:10:00' }), 'nu e o oră validă', { format: true })
  })
  it('antet de canal în altă formă / canal dublat / coloană cu date fără antet → refuz', async () => {
    await refuz(simplu(R3, { antet: ['t(hh:mm:ss)', 'Presiune bar', 'CH2(Celsius)'] }), 'nu e de forma „CHn(unitate)”', { format: true })
    await refuz(simplu(R3, { antet: ['t(hh:mm:ss)', 'CH1(bar)', 'CH1(Celsius)'] }), 'Canalul CH1 apare de două ori')
    await refuz(simplu([[zi(0), 77, 19, 5], [zi(900), 77, 19]]), 'Rândul 4, coloana D: are date, dar coloana nu are antet de canal')
  })
  it('timpi: text în alt format, care nu cresc, valori fără timp → refuz cu rândul', async () => {
    await refuz(simplu([['0:00', 77, 19], ['0:15', 77, 19]]), 'Rândul 4, coloana A (timpul): timpul „0:00” nu e în forma hh:mm:ss')
    await refuz(simplu([[zi(0), 77, 19], [zi(900), 77, 19], [zi(900), 77, 19]]), 'Rândul 6: timpul 0:15:00 nu e după cel de pe rândul 5')
    await refuz(simplu([[zi(0), 77, 19], [null, 77, 19]]), 'Rândul 5 are valori, dar nu are timpul')
  })
  it('eroare Excel (#DIV/0!), TRUE, formulă fără rezultat pe un canal FOLOSIT → refuz (cell.t citit înaintea valorii)', async () => {
    const cu = (cel) => fisierExcel([['G', foaie(R3), (ws) => { ws.B5 = cel }]])
    await refuz(cu({ t: 'e', v: 0x07 }), 'Rândul 5, canalul CH1 (coloana B): eroare Excel #DIV/0!')
    await refuz(cu({ t: 'b', v: true }), 'Rândul 5, canalul CH1 (coloana B): valoare logică')
    await refuz(cu({ t: 'n', f: 'B4/0' }), 'Rândul 5, canalul CH1 (coloana B): formulă fără rezultat salvat')
  })
  // Jakarinos r1 P1: lipsa numerelor nu dovedește că un canal era neconectat → pe canalul FĂRĂ valori se tolerează DOAR câteva caractere rătăcite
  const pePatru = (modifica, n = 3) => fisierExcel([['G', foaie([...R3, [zi(2700), 77, 20]].map(r => [...r, ' ']), { antet: [...ANTET, 'CH3(bar)'] }), modifica]])
  it('canal NECONECTAT (fără nicio valoare) cu eroare Excel / TRUE / formulă / text cu litere sau cifre → REFUZ (nu „neconectat”)', async () => {
    await refuz(pePatru((ws) => { ws.D5 = { t: 'e', v: 0x07 } }), 'Rândul 5, canalul CH3 (coloana D): eroare Excel #DIV/0!. Canalul nu are nicio valoare citibilă')
    await refuz(pePatru((ws) => { ['D4', 'D5', 'D6', 'D7'].forEach(k => { ws[k] = { t: 'e', v: 0x07 } }) }), 'eroare Excel #DIV/0!')
    await refuz(pePatru((ws) => { ws.D6 = { t: 'b', v: false } }), 'Rândul 6, canalul CH3 (coloana D): valoare logică')
    await refuz(pePatru((ws) => { ws.D6 = { t: 'n', f: 'B4/0' } }), 'formulă fără rezultat salvat')
    await refuz(pePatru((ws) => { ws.D6 = { t: 's', v: 'n/a' } }), 'text „n/a” în loc de număr')
    await refuz(pePatru((ws) => { ws.D6 = { t: 's', v: '1`' } }), 'text „1`” în loc de număr')
  })
  it('canal neconectat cu 1–3 caractere rătăcite (fără litere / cifre) → avertisment; peste 3 → refuz', async () => {
    const rez = await citeste(pePatru((ws) => { ws.D5 = { t: 's', v: '`' }; ws.D7 = { t: 's', v: '-' } }))
    expect(rez.avertismente.find(a => a.tip === 'celule_ratacite').text).toContain('rândul 5: text „`” în loc de număr; rândul 7: text „-” în loc de număr')
    await refuz(pePatru((ws) => { ['D4', 'D5', 'D6', 'D7'].forEach(k => { ws[k] = { t: 's', v: '`' } }) }), 'și încă 3 celule fără număr')
  })
  it('două foi cu antet de manometru → refuz (nu aleg eu)', async () => {
    await refuz(fisierExcel([['P1', foaie(R3)], ['P2', foaie(R3)]]), 'are 2 foi cu antet de manometru', { format: true })
  })
  it('o singură înregistrare / niciuna → refuz', async () => {
    await refuz(simplu([R3[0]]), 'o singură înregistrare', { format: true })
    await refuz(simplu([]), 'nicio înregistrare', { format: true })
  })
  it('fișier stricat / gol / prea mare / alt tip → refuz cu mesaj, fără excepții brute', async () => {
    const octeti = new Uint8Array(4096).map((_, i) => (i * 7919) % 251)
    await refuz(new File([octeti], 'stricat.xls', { type: MIME_XLS }), 'export de manometru', { format: true })
    await refuz(new File([new Uint8Array(0)], 'gol.xls', { type: MIME_XLS }), 'Fișierul Excel e gol', { format: true })
    await refuz({ name: 'mare.xlsx', type: '', size: MAX_BYTES_EXCEL + 1, arrayBuffer: async () => new ArrayBuffer(8) }, 'Nu îl citesc', { format: true })
    await refuz(new File(['%PDF-1.4'], 'diagrama.pdf', { type: 'application/pdf' }), 'nu e un tabel Excel', { format: true })
  })
})

describe('celule, unități, timp (unități mici)', () => {
  it('clasificaCelula: tipul înaintea valorii (eroarea are cod numeric, TRUE are 1)', () => {
    expect(clasificaCelula({ t: 'e', v: 7, w: '#DIV/0!' })).toEqual({ rea: 'eroare Excel #DIV/0!' })
    expect(clasificaCelula({ t: 'b', v: true }).rea).toContain('logică')
    expect(clasificaCelula({ t: 'n', v: 0 })).toEqual({ numar: 0 })
    expect(clasificaCelula({ t: 's', v: ' ' })).toEqual({ gol: true })
    expect(clasificaCelula({ t: 'z' })).toEqual({ gol: true })
    expect(clasificaCelula({ t: 'z', f: 'A1' }).rea).toContain('formulă')
    expect(clasificaCelula(undefined)).toEqual({ gol: true })
  })
  it('valoareCanal: doar numere; textul numeric cu un singur separator (L13 pozitiv + negativ)', () => {
    expect(valoareCanal({ t: 's', v: '-0,5' })).toEqual({ valoare: -0.5 })
    for (const s of ['77 bar', '1,2,3', '.5', '5.', '1e3', '0x10']) expect(valoareCanal({ t: 's', v: s }).rea).toBeTruthy()
  })
  it('timpScurs: fracțiune de zi pe secunde întregi, text h:mm:ss; restul refuz', () => {
    expect(timpScurs({ t: 'n', v: 1 / 96 })).toEqual({ secunde: 900 })
    expect(timpScurs({ t: 'n', v: 0.5 / 86400 }).rea).toBeTruthy()
    expect(timpScurs({ t: 'n', v: -1 }).rea).toBeTruthy()
    expect(timpScurs({ t: 's', v: '1:60:00' }).rea).toBeTruthy()
    expect(timpScurs({ t: 's', v: '100:00:05' })).toEqual({ secunde: 360005 })
  })
  it('unitățile, data și ora din antet', () => {
    expect(unitateDinAntet(' Bar ')).toEqual({ marime: 'presiune', um: 'bar' })
    expect(unitateDinAntet('ºC')).toEqual({ marime: 'temperatura', um: '°C' })
    for (const u of ['mbar', 'kPa', 'MPa', 'psi', 'C', 'F', '']) expect(unitateDinAntet(u)).toBeNull()
    expect(citesteDataStart('Date : 08-10-2026')).toEqual({ an: 2026, luna: 10, zi: 8 })
    expect(citesteDataStart('Date : 29-02-2027')).toBeNull()
    expect(citesteDataStart('Date : 29-02-2028')).toEqual({ an: 2028, luna: 2, zi: 29 })
    expect(citesteOraStart('Hour : 11:11:12')).toEqual({ ora: 11, minut: 11, secunda: 12 })
    expect(citesteOraStart('Hour : 11:61:12')).toBeNull()
  })
  it('pasul obișnuit, salturile grupate, numele coloanelor', () => {
    expect(pasObisnuit([0, 900, 1800, 2700, 4500])).toBe(900)
    expect(pasObisnuit([0, 600, 1500])).toBe(600)   // egalitate → cel mai mic
    const p = [0, 1, 2, 3, 4].map((k, i) => ({ secunde: k * 900, valori: [[77, 76, 72, 68, 68][i]] }))
    expect(salturi(p, 0, 2, 900)).toEqual([{ sens: -1, de: 900, pana: 2700, dela: 76, la: 68 }])
    expect(['A', 'Z', 'AA', 'AZ', 'BA'].map((_, i) => numeColoana([0, 25, 26, 51, 52][i]))).toEqual(['A', 'Z', 'AA', 'AZ', 'BA'])
  })
  it('citesteFoaieManometru pe o foaie dată direct (fără SheetJS): formula cu rezultat salvat e acceptată', () => {
    const cel = { A1: { t: 's', v: 'Date : 08-10-2026' }, A2: { t: 's', v: 'Hour : 11:11:12' }, A3: { t: 's', v: 't(hh:mm:ss)' }, B3: { t: 's', v: 'CH1(bar)' },
      A4: { t: 'n', v: 0 }, B4: { t: 'n', v: 77 }, A5: { t: 'n', v: 1 / 96 }, B5: { t: 'n', v: 76, f: 'B4-1' } }
    const rez = citesteFoaieManometru({ celula: (r, c) => cel[XLSX.utils.encode_cell({ r, c })], ultimulRand: 4, ultimaColoana: 1 })
    expect(rez.puncte.map(p => p.valori[0])).toEqual([77, 76])
  })
})

describe('pe ce poziții și cum se încarcă Excel-ul', () => {
  const xls = { name: 'manometru.XLS', type: '', size: 100 }
  const pdf = { name: 'a.pdf', type: 'application/pdf', size: 100 }
  const DIAG = { denumire_document: 'Diagramă înregistrator presiune / temperatură', fisier_path: null }
  it('esteExcel / esteDiagramaProba', () => {
    expect(esteExcel(xls)).toBe(true)
    expect(esteExcel({ name: 'x', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })).toBe(true)
    expect(esteExcel(pdf)).toBe(false)
    expect(esteDiagramaProba(DIAG)).toBe(true)
    expect(esteDiagramaProba({ denumire_document: 'DIAGRAMA PROBA' })).toBe(true)
    expect(esteDiagramaProba({ denumire_document: 'PV probă de presiune' })).toBe(false)
  })
  it('verificaAlegereExcel: Excel singur, doar pe diagramă; PDF-urile trec mai departe neatinse', () => {
    expect(verificaAlegereExcel(DIAG, [xls])).toBeNull()
    expect(verificaAlegereExcel(DIAG, [pdf, pdf])).toBeNull()
    expect(verificaAlegereExcel(DIAG, [xls, pdf])).toContain('se încarcă singur')
    expect(verificaAlegereExcel({ denumire_document: 'PV probă' }, [xls])).toContain('doar pe poziția de diagramă')
  })
  it('Excel-ul deschide mereu fereastra (previzualizarea înaintea generării); verificaSelectie îl refuză pe drumul PDF, cu explicația', () => {
    expect(ceriAlegere(DIAG, [xls])).toBe(true)
    expect(ceriAlegere(DIAG, [pdf])).toBe(false)
    expect(verificaSelectie([xls, pdf])).toContain('Excel-ul manometrului se încarcă singur')
  })
  it('numele PDF-ului generat și recunoașterea ciornei de diagramă', () => {
    expect(numeDiagrama('rezistență întreg fir', { start: { an: 2026, luna: 10, zi: 8 } })).toBe('CIORNA_Diagrama_rezistenta_intreg_fir_2026-10-08.pdf')
    expect(esteDiagramaGenerata({ sursa: 'upload', fisier_nume: 'CIORNA_Diagrama_x_2026-10-08.pdf' })).toBe(true)
    expect(esteDiagramaGenerata({ sursa: 'upload', fisier_nume: 'diagrama.pdf' })).toBe(false)
  })
})
