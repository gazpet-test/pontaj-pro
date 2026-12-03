// Logica importului în masă din dosar (CTC S2). Fixture-ul e IEȘIREA extractorului Python pe citiri sintetice
// (scripts/ctc/ndt_import/fixtures/ndt_import_T1_sintetic.json; Python-ul verifică același fișier), deci testele de aici
// leagă contractul dintre extractor și ecran. Date inventate, fără nume.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { normalizeazaRandBuletin } from './lib/izoNdt.js'
import { pregatesteRanduriConfirmare, calculeazaVerificari } from './izoBuletineNdtLogica.js'
import {
  citesteJsonImport, planImport, verificaCodRand, citireLocalaPentruServer, citireLocalaDinServer, citireLocalaDinJson,
  randuriPentruTabel, citireConfirmareDinLocala, descrieMotiv, textDeVerificat, FORMAT_IMPORT,
} from './izoNdtImportDosar.js'

const TEXT = readFileSync(new URL('../scripts/ctc/ndt_import/fixtures/ndt_import_T1_sintetic.json', import.meta.url), 'utf8')
const CAZURI = JSON.parse(readFileSync(new URL('../scripts/ctc/ndt_import/cazuri_cod_sql.json', import.meta.url), 'utf8'))
const TRONSON = { id: 50, cod: 'T1' }
const sha = s => createHash('sha256').update(s).digest('hex')
const fisierFals = nume => ({ nume, sha256: sha(`%PDF-1.7 ${nume}`) })
const date = () => citesteJsonImport(TEXT).date
const toate = () => date().buletine.map(b => fisierFals(b.pdf.nume))
const AZI = '2026-11-29'
const plan = (o = {}) => planImport({ date: date(), tronson: TRONSON, fisiere: toate(), existente: [], buletineTronson: [], azi: AZI, ...o })
const modifica = fn => { const d = JSON.parse(TEXT); fn(d); return JSON.stringify(d) }

describe('normalizarea codului: ecranul (JS) = funcția SQL, pe cazurile comune cu Python', () => {
  it('fiecare caz cu tronson din context dă aceeași identitate ca SQL-ul', () => {
    let n = 0
    for (const c of CAZURI.cazuri) {
      if (c.tronson === null) continue          // ecranul are mereu tronsonul încărcării (D6)
      // diferență cunoscută (izoSudura.js, preexistentă): un TAB / spațiu alb la margine. SQL-ul taie doar spațiile → „format”;
      // JS taie tot. Importul refuză astfel de coduri (valideazaRand), iar confirmarea trimite codul tăiat (pregatesteRanduriConfirmare).
      if (c.in !== null && c.in.trim() !== c.in.replace(/^ +| +$/g, '')) {
        expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].randuri[0].cod_raw = c.in })).erori[0]).toMatch(/spații albe/)
        continue
      }
      // a doua divergență veche v3.1 (v3.2 r3, documentată în docs/izometrie/COD_SUDURA_V32.md și în test_ndt_import_cod_local.mjs): NBSP în interiorul
      // unui cod FĂRĂ „/” — JS îl strânge ca spațiu (TD14 SW1 citit), SQL / Python nu (td_fara_numar). Importul refuză codul (spații albe).
      if (c.in === 'TD' + String.fromCharCode(0xa0) + '14 SW1') {
        expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].randuri[0].cod_raw = c.in })).erori[0]).toMatch(/spații albe/)
        continue
      }
      n++
      const js = normalizeazaRandBuletin(c.in, c.tronson)
      const s = c.asteptat
      // r2 (Jakarinos P2): câmpul „localizare” EXISTĂ în JS exact când există în ieșirea SQL (doar pe codurile cu traversare), nu ca null
      expect({ in: c.in, areLocalizare: 'localizare' in js }).toEqual({ in: c.in, areLocalizare: 'localizare' in s })
      if (s.stare === 'ok') {
        // (v3, 20270124a: și seria și sudura înlocuită — BIS / NOU; v3.1, 20270125a: și traversarea de drum — localizare)
        expect({ in: c.in, stare: js.stare, cod: js.cod, refacuta: js.refacuta, remediere: js.remediere, serie: js.serie, inlocuieste: js.inlocuieste, localizare: js.localizare })
          .toEqual({ in: c.in, stare: 'ok', cod: s.cheie, refacuta: s.refacuta, remediere: s.remediere, serie: s.serie, inlocuieste: s.inlocuieste, localizare: s.localizare })
      } else {
        expect({ in: c.in, stare: js.stare }).toEqual({ in: c.in, stare: 'nepotrivit' })
        if (s.motiv === 'alt_tronson') expect({ in: c.in, motiv: js.motiv, remediere: js.remediere, sufix: js.sufix, localizare: js.localizare }).toEqual({ in: c.in, motiv: 'alt_tronson', remediere: s.remediere, sufix: s.sufix, localizare: s.localizare })
        if (['remediere_ambigua', 'serie_ambigua', 'td_fara_numar', 'td_numar', 'td_format', 'localizare_ambigua'].includes(s.motiv)) expect({ in: c.in, motiv: js.motiv }).toEqual({ in: c.in, motiv: s.motiv })
      }
    }
    expect(n).toBeGreaterThanOrEqual(40)
    expect(CAZURI.cazuri.some(c => c.asteptat?.remediere >= 2 && c.asteptat.stare === 'ok')).toBe(true)
    expect(CAZURI.cazuri.some(c => c.asteptat?.motiv === 'remediere_ambigua')).toBe(true)
  })
  it('remedierea numerotată (S438R2) = aceeași sudură ca S438 și S438R, cu numărul remedierii; R1 / R0 = ambiguu', () => {
    const n = normalizeazaRandBuletin('GAZPET TR1 S438R2', 1)
    expect([n.stare, n.cod, n.sufix, n.refacuta, n.remediere]).toEqual(['ok', 'T1S438', '', true, 2])
    expect(normalizeazaRandBuletin('GAZPET TR1 S438R', 1).remediere).toBe(1)
    expect(normalizeazaRandBuletin('GAZPET TR1 S438', 1).remediere).toBe(0)
    expect(normalizeazaRandBuletin('GAZPET TR1 S438R2', 1).cheie).toBe(normalizeazaRandBuletin('GAZPET TR1 S438', 1).cheie)
    const a = normalizeazaRandBuletin('T1S5/AR3', 1)
    expect([a.cod, a.sufix, a.remediere]).toEqual(['T1S5/A', '/A', 3])
    for (const c of ['T1S438R1', 'T1S438R0', 'T1S438AR1']) expect([normalizeazaRandBuletin(c, 1).stare, normalizeazaRandBuletin(c, 1).motiv]).toEqual(['nepotrivit', 'remediere_ambigua'])
    // alt tronson poartă și remedierea
    const t = normalizeazaRandBuletin('GAZPET TR2 S438R2', 1)
    expect([t.stare, t.motiv, t.remediere, t.refacuta]).toEqual(['nepotrivit', 'alt_tronson', 2, true])
  })
  it('verificaCodRand prinde un cod normalizat altfel în JSON', () => {
    expect(verificaCodRand({ cod_raw: 'GAZPET TR1 S11R', cod: 'T1S11', refacuta: true }, 1)).toBeNull()
    expect(verificaCodRand({ cod_raw: 'GAZPET TR1 S11R', cod: 'T1S11', refacuta: false }, 1)).toMatch(/refacerea/)
    expect(verificaCodRand({ cod_raw: 'GAZPET TR1 S11', cod: 'T1S12', refacuta: false }, 1)).toMatch(/extractorul dă T1S12/)
    expect(verificaCodRand({ cod_raw: 'GAZPET TR2 S11', cod: null, refacuta: false }, 1)).toBeNull()
    // numărul remedierii se compară și el (un JSON vechi, fără câmp, e citit ca refacuta ? 1 : 0)
    expect(verificaCodRand({ cod_raw: 'GAZPET TR1 S438R2', cod: 'T1S438', refacuta: true, remediere: 2 }, 1)).toBeNull()
    expect(verificaCodRand({ cod_raw: 'GAZPET TR1 S438R2', cod: 'T1S438', refacuta: true, remediere: 1 }, 1)).toMatch(/numărul remedierii/)
    expect(verificaCodRand({ cod_raw: 'GAZPET TR1 S438R', cod: 'T1S438', refacuta: true }, 1)).toBeNull()
    expect(verificaCodRand({ cod_raw: 'GAZPET TR1 S438R2', cod: 'T1S438', refacuta: true }, 1)).toMatch(/numărul remedierii/)
  })
})

describe('citesteJsonImport', () => {
  it('fixture-ul extractorului: 5 buletine, cu rânduri, PDF-uri, stări și laboratorul', () => {
    const r = citesteJsonImport(TEXT)
    expect(r.ok).toBe(true)
    expect(r.date.tronson).toEqual({ cod: 'T1', nr: 1 })
    expect(r.date.buletine.map(b => [b.metoda, b.numar, b.data, b.laborator, b.stare, b.randuri.length])).toEqual([
      ['PA-UT', '501', '2025-10-05', 'LABFICTIV', 'local_sigur', 4], ['PM', '502', '2025-10-05', 'LABFICTIV', 'local_sigur', 3],
      ['PA-UT', '503', '2025-10-12', 'LABFICTIV', 'ai_necesar', 3], ['PM', '504', '2025-10-12', 'LABFICTIV', 'local_sigur', 3],
      ['PA-UT', '505', '2025-10-14', null, 'local_sigur', 3],
    ])
    // al cincilea: S438 / S438R / S438R2 = aceeași sudură, remedierea 0 / 1 / 2 (din extractor, verificată de ecran)
    expect(r.date.buletine[4].randuri.map(x => [x.cod, x.refacuta, x.remediere])).toEqual([['T1S438', false, 0], ['T1S438', true, 1], ['T1S438', true, 2]])
    // remedierea din JSON: alt tip / în afara 0–9 / contrazisă de „refăcută” = refuz
    expect(citesteJsonImport(modifica(d => { d.fisiere[2].buletine[0].randuri[2].remediere = '2' })).erori[0]).toMatch(/„remediere” nu e un întreg/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[2].buletine[0].randuri[2].remediere = 10 })).erori[0]).toMatch(/„remediere” nu e un întreg/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[2].buletine[0].randuri[2].remediere = 0 })).erori[0]).toMatch(/nu se potrivește cu „refăcută”/)
    // JSON de la extractorul 1.1.0 (fără câmp): remedierea se deduce din „refăcută” (R = 1)
    expect(citesteJsonImport(modifica(d => { delete d.fisiere[0].buletine[0].randuri[2].remediere })).date.buletine[0].randuri[2].remediere).toBe(1)
    expect(r.date.buletine[1].nrRanduriTiparit).toBe(3)
    expect(r.date.buletine[0].fisierSursa.nrBuletine).toBe(2)
    // laboratorul: text scurt sau nimic (un JSON cu alt tip / peste 200 de caractere nu-l aduce în firma)
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].laborator = 7 })).date.buletine[0].laborator).toBeNull()
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].laborator = 'X'.repeat(201) })).date.buletine[0].laborator).toBeNull()
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].laborator = ' UNIVTEH ' })).date.buletine[0].laborator).toBe('UNIVTEH')
  })
  it('formă străină = refuz cu motiv (nu „gol”)', () => {
    expect(citesteJsonImport('nu e json').erori[0]).toMatch(/JSON valid/)
    expect(citesteJsonImport('{"format":"altceva"}').erori[0]).toMatch(new RegExp(FORMAT_IMPORT))
    expect(citesteJsonImport(modifica(d => { d.versiune = 2 })).erori[0]).toMatch(/Versiunea 2/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].randuri[0].rezultat = 'ok' })).erori[0]).toMatch(/rezultatul/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].randuri[0].cod_raw = 'X'.repeat(81) })).erori[0]).toMatch(/80/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].randuri[0].data_inspectie = '01.10.2025' })).erori[0]).toMatch(/AAAA-LL-ZZ/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].randuri[0].start_mm = { x: 1 } })).erori[0]).toMatch(/start_mm/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].pdf.sha256 = 'zz' })).erori[0]).toMatch(/PDF-ul/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].stare = 'sigur' })).erori[0]).toMatch(/starea/)
    expect(citesteJsonImport(modifica(d => { d.fisiere = [] })).erori[0]).toMatch(/niciun buletin/)
    // Jakarinos r1 P1: „sigur” trebuie să decurgă din pagini / motive / rânduri; un JSON modificat nu ascunde nesiguranța
    expect(citesteJsonImport(modifica(d => { d.fisiere[1].buletine[0].stare = 'local_sigur' })).erori[0]).toMatch(/marcat „sigur”, dar are motive/)
    expect(citesteJsonImport(modifica(d => { const b = d.fisiere[1].buletine[0]; b.stare = 'local_sigur'; b.motive = [] })).erori[0]).toMatch(/pagina 2 nu e sigură/)
    expect(citesteJsonImport(modifica(d => { const b = d.fisiere[1].buletine[0]; b.stare = 'local_sigur'; b.motive = []; b.pagini_stare.forEach(p => { p.stare = 'local_sigur'; p.motive = [] }) })).erori[0]).toMatch(/rândul \d+ e incomplet sau nesigur/)
    expect(citesteJsonImport(modifica(d => { delete d.fisiere[0].buletine[0].pagini_stare })).erori[0]).toMatch(/starea paginilor/)
    expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].pagini_stare = [] })).erori[0]).toMatch(/nu are starea paginilor/)
    // codul: extractorul strânge spațiile; altă formă (margini, dublu, TAB) = alt producător → refuz
    for (const c of [' GAZPET TR1 S10', 'GAZPET TR1 S10 ', 'GAZPET  TR1 S10', 'GAZPET\tTR1 S10']) {
      expect(citesteJsonImport(modifica(d => { d.fisiere[0].buletine[0].randuri[0].cod_raw = c })).erori[0]).toMatch(/spații albe/)
    }
  })
})

describe('ordinea coloanelor din antet nestabilită (cazul PA-UT 184, T2, 02.12)', () => {
  // extractorul: pe pagina cu antetul în altă ordine, rândurile au cod null + de_verificat „extragere:antet_ordine_coloane”
  const cuOrdine = (n = 3) => modifica(d => {
    const b = d.fisiere[2].buletine[0]
    b.stare = 'ai_necesar'
    b.motive = [...(b.motive || []), 'pagina_2:extragere:antet_ordine_coloane']
    for (const r of b.randuri.slice(0, n)) { r.cod = null; r.refacuta = false; r.remediere = 0; r.pagina = 2; r.de_verificat = ['extragere:antet_ordine_coloane'] }
    ;(b.pagini_stare || []).forEach(p => { if (p.pagina === 2) { p.stare = 'ai_necesar'; p.motive = [...(p.motive || []), 'extragere:antet_ordine_coloane'] } })
  })
  it('buletinul se blochează cu motivul real (pagina, ordinea coloanelor, numărul de rânduri), NU „normalizarea diferă”', () => {
    const r = citesteJsonImport(cuOrdine(3))
    expect(r.erori || []).toEqual([])
    const p = planImport({ date: r.date, tronson: TRONSON, fisiere: toate(), existente: [], buletineTronson: [], azi: AZI })
    const b = p.buletine.find(x => /ordinea coloanelor/.test(x.motiv || ''))
    expect(b).toBeTruthy()
    expect(b.actiune).toBe('nimic')
    expect(b.motiv).toMatch(/^Pagina 2: ordinea coloanelor din antet nu s-a putut stabili \(3 rânduri, ex\. „/)
    expect(b.motiv).toMatch(/Verifică PDF-ul \/ încarcă-l manual\.$/)
    expect(p.buletine.some(x => /Normalizarea codurilor diferă/.test(x.motiv || ''))).toBe(false)
  })
  it('textul pentru om la marcajul de rând', () => {
    expect(textDeVerificat('extragere:antet_ordine_coloane')).toMatch(/ordinea coloanelor/i)
  })
  it('alte nepotriviri de normalizare rămân prinse (rândurile fără marcaj se compară în continuare)', () => {
    const d = citesteJsonImport(modifica(x => { x.fisiere[2].buletine[0].randuri[2].remediere = 3 })).date
    const p = planImport({ date: d, tronson: TRONSON, fisiere: toate(), existente: [], buletineTronson: [], azi: AZI })
    expect(p.buletine.some(x => /Normalizarea codurilor diferă/.test(x.motiv || ''))).toBe(true)
  })
})

describe('planImport — previzualizarea, nimic scris', () => {
  it('toate PDF-urile alese: 5 de încărcat (și cel cu S438R2: aceeași sudură, remedierea 2), numărătorile', () => {
    const p = plan()
    expect(p.ok).toBe(true)
    expect(p.buletine.map(b => b.actiune)).toEqual(['incarca', 'incarca', 'incarca', 'incarca', 'incarca'])
    expect(p.numaratori).toMatchObject({ total: 5, local_sigur: 4, ai_necesar: 1, de_incarcat: 5, de_incarcat_sigure: 4, deja_ciorna: 0, blocate: 0, randuri_de_incarcat: 16, fisiere_alese: 5, fisiere_nefolosite: 0 })
    expect(p.buletine[2].avertismente.join(' ')).toMatch(/citește-l cu AI/)
  })
  it('remedierea scrisă altfel de extractor decât o calculează ecranul = buletinul nu se încarcă (JSON modificat / altă versiune)', () => {
    const d = citesteJsonImport(modifica(x => { x.fisiere[2].buletine[0].randuri[2].remediere = 3 })).date
    const p = planImport({ date: d, tronson: TRONSON, fisiere: toate(), existente: [], buletineTronson: [], azi: AZI })
    expect(p.buletine[4].actiune).toBe('nimic')
    expect(p.buletine[4].motiv).toMatch(/Normalizarea codurilor diferă.*numărul remedierii/)
    // și textele pentru om
    expect(descrieMotiv('pagina_2:extragere:mineru:cod_remediere_ambigua:GAZPET TR1 S438R1')).toBe('pagina 2: codul „GAZPET TR1 S438R1” are sufixul „R0” / „R1”, care nu e în convenția laboratorului (ambiguu)')
    expect(textDeVerificat('extragere:cod_remediere_ambigua')).toMatch(/„R0” \/ „R1”/)
    expect(descrieMotiv('laborator_nesigur')).toMatch(/laboratorului/)
  })
  it('laboratorul citit ajunge în citirea păstrată la buletin (p_firma) și la ecranul de confirmare', () => {
    const b = date().buletine[0]
    expect(b.laborator).toBe('LABFICTIV')
    const srv = citireLocalaPentruServer(b)
    expect(srv.antet.laborator).toBe('LABFICTIV')
    expect(citireLocalaDinServer(JSON.parse(JSON.stringify(srv))).antet.laborator).toBe('LABFICTIV')
    expect(citireLocalaDinServer({ ...srv, antet: { ...srv.antet, laborator: 5 } }).antet.laborator).toBeNull()
  })
  it('aceleași număr + metodă cu DATE diferite (ani diferiți) sunt buletine diferite în JSON și pe tronson', () => {
    const d = citesteJsonImport(modifica(x => {
      const b = x.fisiere[1].buletine[0]                    // PA-UT 503 / 2025-10-12 → devine „501 / 2026-10-05”: alt an decât PA-UT 501 / 2025-10-05
      b.numar = '501'; b.data = '2026-10-05'
    })).date
    const p = planImport({ date: d, tronson: TRONSON, fisiere: toate(), existente: [], buletineTronson: [{ id: 7, metoda: 'PA-UT', numar: '501', data_buletin: '2024-10-05', stare: 'confirmat', fortat_motiv: null }], azi: '2026-11-30' })
    expect(p.buletine[0].actiune).toBe('incarca')          // 501 / 2025 nu e „dublura” lui 501 / 2024 de pe tronson
    expect(p.buletine[2].actiune).toBe('incarca')          // 501 / 2026 nu e dublura lui 501 / 2025 din același JSON
    const p2 = planImport({ date: citesteJsonImport(modifica(x => { const b = x.fisiere[1].buletine[0]; b.numar = '501'; b.data = '2025-10-05' })).date, tronson: TRONSON, fisiere: toate(), existente: [], buletineTronson: [], azi: AZI })
    expect(p2.buletine[2].motiv).toMatch(/Apare de două ori în fișier/)
  })
  it('PDF lipsă; PDF-ul întreg din dosar ales în locul celor împărțite; PDF străin', () => {
    const d = date()
    const p = plan({ fisiere: [fisierFals(d.buletine[1].pdf.nume), { nume: d.buletine[0].fisierSursa.nume, sha256: d.buletine[0].fisierSursa.sha256 }, { nume: 'alt.pdf', sha256: 'f'.repeat(64) }] })
    expect(p.buletine[0].actiune).toBe('nimic')
    expect(p.buletine[0].motiv).toMatch(/PDF-ul întreg din dosar/)
    expect(p.buletine[1].actiune).toBe('incarca')
    expect(p.buletine[2].motiv).toMatch(/Lipsește PDF-ul/)
    expect(p.fisiereNefolosite.map(f => f.motiv)).toEqual([expect.stringMatching(/PDF-ul întreg/), expect.stringMatching(/amprentă necunoscută/)])
  })
  it('JSON-ul altui tronson blochează tot importul', () => {
    const p = plan({ tronson: { id: 51, cod: 'T2' } })
    expect(p.ok).toBe(false)
    expect(p.erori[0]).toMatch(/tronsonul T1/)
    expect(p.buletine.every(b => b.actiune === 'nimic')).toBe(true)
  })
  it('buletinele tronsonului necitite = blocat (L18)', () => {
    const p = plan({ buletineTronson: null })
    expect(p.ok).toBe(false)
    expect(p.numaratori.de_incarcat).toBe(0)
  })
  it('deja în ERP după amprentă: ciornă → se deschide; confirmat → nimic; alt tronson / alt buletin → nimic', () => {
    const d = date()
    const ex = (i, o) => ({ id: 90 + i, tronson_id: 50, metoda: d.buletine[i].metoda, numar: d.buletine[i].numar, data_buletin: d.buletine[i].data, stare: 'ciorna', fisier_sha256: d.buletine[i].pdf.sha256, ...o })
    const p = plan({ existente: [ex(0), ex(1, { stare: 'confirmat' }), ex(2, { tronson_id: 51 }), ex(3, { numar: '999' })] })
    expect(p.buletine.map(b => b.actiune)).toEqual(['deschide', 'nimic', 'nimic', 'nimic', 'incarca'])
    expect(p.buletine[0].existent.id).toBe(90)
    expect(p.buletine[1].motiv).toMatch(/confirmat/)
    expect(p.buletine[2].motiv).toMatch(/alt tronson/)
    expect(p.buletine[3].motiv).toMatch(/alt buletin/)
    expect(p.numaratori.fisiere_nefolosite).toBe(0)
  })
  it('cheia metodă + număr + dată ocupată pe tronson de alt fișier → nu se încarcă (forțarea rămâne manuală)', () => {
    const p = plan({ buletineTronson: [{ id: 7, metoda: 'PA-UT', numar: ' 501', data_buletin: '2025-10-05', stare: 'ciorna', fortat_motiv: null }, { id: 8, metoda: 'PM', numar: '502', data_buletin: '2025-10-05', stare: 'anulat', fortat_motiv: null }] })
    expect(p.buletine[0].actiune).toBe('nimic')
    expect(p.buletine[0].motiv).toMatch(/#7/)
    expect(p.buletine[1].actiune).toBe('incarca')   // cel anulat nu ocupă cheia
  })
  it('cod normalizat altfel în JSON (modificat / altă versiune) → buletinul nu se încarcă', () => {
    const d = citesteJsonImport(modifica(x => { x.fisiere[0].buletine[0].randuri[0].cod = 'T1S99' })).date
    const p = planImport({ date: d, tronson: TRONSON, fisiere: toate(), existente: [], buletineTronson: [], azi: AZI })
    expect(p.buletine[0].actiune).toBe('nimic')
    expect(p.buletine[0].motiv).toMatch(/Normalizarea codurilor diferă/)
  })
  it('metodă / dată nesigure în citire → nu se încarcă', () => {
    const d = citesteJsonImport(modifica(x => { x.fisiere[0].buletine[0].metoda = null; x.fisiere[0].buletine[1].data = null })).date
    const p = planImport({ date: d, tronson: TRONSON, fisiere: toate(), existente: [], buletineTronson: [], azi: AZI })
    expect(p.buletine.slice(0, 2).map(b => b.actiune)).toEqual(['nimic', 'nimic'])
    expect(p.buletine[1].motiv).toMatch(/manual/)
  })
})

describe('citirea locală păstrată la buletin și precompletarea', () => {
  it('server → înapoi: aceleași rânduri și același antet', () => {
    const b = date().buletine[0]
    const srv = citireLocalaPentruServer(b, { jsonSha256: 'a'.repeat(64), extractor: { nume: 'x', versiune: '1' } })
    expect(srv).toMatchObject({ format: 'gazpet-ndt-citire-locala', versiune: 1, sursa: 'ocr_local', stare: 'local_sigur', json_sha256: 'a'.repeat(64) })
    expect(JSON.stringify(srv).length).toBeLessThan(2000000)
    const inapoi = citireLocalaDinServer(JSON.parse(JSON.stringify(srv)))
    expect(inapoi.randuri).toEqual(b.randuri)
    expect(inapoi.antet).toEqual({ numar: '501', data: '2025-10-05', metoda: 'PA-UT', laborator: 'LABFICTIV', nr_randuri_tiparit: null })
    expect(citireLocalaDinJson(b).randuri).toEqual(b.randuri)
  })
  it('altă formă în citiri = null (nu e din import); formă stricată = eroare spusă', () => {
    expect(citireLocalaDinServer(null)).toBeNull()
    expect(citireLocalaDinServer({ model: 'sonnet' })).toBeNull()
    expect(citireLocalaDinServer({ format: 'gazpet-ndt-citire-locala', versiune: 1, stare: 'local_sigur', antet: {}, randuri: [{ cod_raw: 5 }] }).eroare).toMatch(/rând de alt format/)
    expect(citireLocalaDinServer({ format: 'gazpet-ndt-citire-locala', versiune: 9 }).eroare).toMatch(/alt format/)
    // „sigur” contrazis de pagini (citirile de pe server sunt scrise tot de client)
    const srv = citireLocalaPentruServer(date().buletine[2])
    expect(citireLocalaDinServer({ ...srv, stare: 'local_sigur', motive: [] }).eroare).toMatch(/nu e de încredere: .*pagina 2/)
    expect(citireLocalaDinServer({ ...srv, pagini_stare: 'x' }).eroare).toMatch(/alt format/)
  })
  it('rândurile locale sigure trec validarea de confirmare (aceleași reguli ca serverul) și sunt marcate', () => {
    for (const b of date().buletine.filter(x => x.stare === 'local_sigur')) {
      const r = randuriPentruTabel(b.randuri)
      expect(r.every(x => x._local)).toBe(true)
      const p = pregatesteRanduriConfirmare(r)
      expect(p.erori).toEqual([])
      expect(p.randuri.length).toBe(b.randuri.length)
    }
    const r = randuriPentruTabel(date().buletine[0].randuri)
    expect(r[1].observatii).toBe('Indicații multiple: start 231/740; end 264/965; lungime 33/225')
    expect(r[1]._verifica).toBe(textDeVerificat('indicatii_multiple'))
    expect(r[1].start_mm).toBe('')
    expect(r[1].adancime_mm).toBe(7.1)
  })
  it('verificările (§23): antetul local se compară cu buletinul; local nesigur precompletat = avertismente', () => {
    const d = date()
    const loc = citireLocalaDinJson(d.buletine[2])
    const buletin = { id: 1, metoda: 'PA-UT', numar: '503', data_buletin: '2025-10-12' }
    const v1 = calculeazaVerificari({ randuri: randuriPentruTabel(loc.randuri), citire: citireConfirmareDinLocala(loc), buletin, tronsonCod: 'T1', coduriPachete: new Set(), eliminate: [], arhiva: [] })
    expect(v1.probleme.some(p => p.cod === 'citire_locala_nesigura')).toBe(false)
    const v2 = calculeazaVerificari({ randuri: randuriPentruTabel(loc.randuri), citire: citireConfirmareDinLocala(loc, { cuAvertisment: true }), buletin, tronsonCod: 'T1', coduriPachete: new Set(), eliminate: [], arhiva: [] })
    const nes = v2.probleme.filter(p => p.cod === 'citire_locala_nesigura')
    expect(nes.length).toBe(loc.motive.length)
    expect(nes[0].mesaj).toMatch(/sudura T1S22 e citită doar de MinerU/)
    expect(v2.probleme.filter(p => p.cod === 'rand_de_verificat').length).toBe(1)
    const v3 = calculeazaVerificari({ randuri: [], citire: citireConfirmareDinLocala(loc), buletin: { ...buletin, numar: '599' }, tronsonCod: 'T1', coduriPachete: new Set(), eliminate: [], arhiva: [] })
    expect(v3.probleme.some(p => p.cod === 'antet_numar')).toBe(true)
  })
  it('descrieMotiv: motivele extractorului în fraze', () => {
    expect(descrieMotiv('pagina_2:diferit:T1S22:data_inspectie')).toBe('pagina 2: la sudura T1S22 cititorii diferă (data_inspectie)')
    expect(descrieMotiv('pagina_4:ambii_cititori_opriti')).toBe('pagina 4: ambii cititori au fost opriți de gardă')
    expect(descrieMotiv('nr_crt_discontinuu')).toBe('numerele curente (nr. crt.) au goluri')
    expect(descrieMotiv('ceva_nou')).toBe('ceva_nou')
  })
})
