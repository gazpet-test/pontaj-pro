// Generatorul lotului de avize istorice (A155): logica pe CSV-uri inventate și forma canonică. Valorile așteptate vin din fixtura scrisă de mână
// (supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json), aceeași pe care o folosesc generatorul Python (--test) și proba SQL pe clonă.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { etichetaAviz, citesteAviz, dataIso, pacheteCanonice, citesteCsv, genereazaLotA, genereazaLotB, canonic, sqlIncarcare, EroareLot } from './izoAvizeIstorice.js'

const F = JSON.parse(readFileSync(new URL('../../supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json', import.meta.url), 'utf8'))
const gen = (tip, csv, cfg) => (tip === 'A' ? genereazaLotA(csv, cfg) : genereazaLotB(csv, cfg))
const sha = (t) => createHash('sha256').update(Buffer.from(t, 'utf8')).digest('hex')

describe('forma canonică a lotului = fixtura scrisă de mână', () => {
  for (const c of F.loturi) {
    it(c.nume, () => {
      const { lot, respinse } = gen(c.tip, c.csv, c.cfg)
      const asteptat = c.canonic.join('\n')
      expect(canonic(lot)).toBe(asteptat)
      expect(sha(canonic(lot))).toBe(sha(asteptat))
      expect(respinse.map((r) => ({ bucata_id: r.bucata_id, motiv: r.motiv }))).toEqual(c.respinse)
    })
  }
  it('CRLF și BOM în CSV (Excel pe Windows) dau exact același lot', () => {
    const c = F.loturi[0]
    const crlf = String.fromCharCode(0xfeff) + c.csv.replace(/\n/g, '\r\n')
    expect(canonic(gen(c.tip, crlf, c.cfg).lot)).toBe(c.canonic.join('\n'))
  })
  it('ordinea contoarelor din configurare nu schimbă forma (sortare pe octeți)', () => {
    const c = F.loturi[0]
    const cfg = { ...c.cfg, contoare: { TSA: 7, TSB: 0 } }
    expect(canonic(gen(c.tip, c.csv, cfg).lot)).toBe(c.canonic.join('\n'))
  })
  it('NULL = „~”, fără LF final, separatorul „|”', () => {
    const t = canonic(gen('A', F.loturi[0].csv, F.loturi[0].cfg).lot)
    expect(t.endsWith('\n')).toBe(false)
    expect(t.split('\n')[3].split('|')).toHaveLength(16)   // „R” + 15 câmpuri, ca în SQL
    expect(t.split('\n')[3].split('|').slice(6, 9)).toEqual(['91', '~', '~'])
  })
})

describe('refuzurile generatorului (tot lotul, fail-closed)', () => {
  for (const e of F.erori) {
    it(e.nume, () => {
      const baza = F.loturi.find((l) => l.nume === e.baza)
      const csv = baza.csv.replace(e.inlocuieste[0], e.inlocuieste[1])
      expect(csv, 'înlocuirea trebuie să schimbe CSV-ul').not.toBe(baza.csv)
      expect(() => gen(e.tip, csv, baza.cfg)).toThrow(EroareLot)
      expect(() => gen(e.tip, csv, baza.cfg)).toThrow(e.contine)
    })
  }
  it('lotul B fără niciun rând aplicabil = refuz (nu lot gol)', () => {
    const b = F.loturi[1]
    const csv = b.csv.split('\n').filter((l, i) => i === 0 || l.includes('900014') || l === '').join('\n')
    expect(() => genereazaLotB(csv, b.cfg)).toThrow('gol')
  })
  it('configurarea: uuid în litere mici, motiv, azi, contoare cu depozit', () => {
    const a = F.loturi[0]
    expect(() => genereazaLotA(a.csv, { ...a.cfg, lotId: '11111111-2222-4333-8444-55555555555A' })).toThrow('uuid')
    expect(() => genereazaLotA(a.csv, { ...a.cfg, lotId: '11111111222243338444555555555555' })).toThrow('uuid')
    expect(() => genereazaLotA(a.csv, { ...a.cfg, motiv: 'a|b' })).toThrow('rezervate')
    expect(() => genereazaLotA(a.csv, { ...a.cfg, azi: '30.06.2026' })).toThrow('azi')
    expect(() => genereazaLotA(a.csv, { ...a.cfg, depozite: { TSA: 91 } })).toThrow('fără depozit')
    expect(() => genereazaLotA(a.csv, { ...a.cfg, contoare: { TSA: 7 } })).toThrow('fără contor')
  })
  it('B: coloana „schimba” goală sau necunoscută = refuz', () => {
    const b = F.loturi[1]
    expect(() => genereazaLotB(b.csv.replace(',T2,tronson,600', ',T2,,600'), b.cfg)).toThrow('schimba')
    expect(() => genereazaLotB(b.csv.replace(',T2,tronson,600', ',T2,tronson sarja,600'), b.cfg)).toThrow('schimba')
  })
})

describe('ajutătoarele (aceleași reguli ca în SQL)', () => {
  it('eticheta = izo_avize_iesire.nr_complet (lpad la 4, numerele mari întregi)', () => {
    expect(etichetaAviz('TSA', 7)).toBe('TSA 0007')
    expect(etichetaAviz('TSA', 9999)).toBe('TSA 9999')
    expect(etichetaAviz('TSA', 12345)).toBe('TSA 12345')
    expect(() => etichetaAviz('tsa', 1)).toThrow(EroareLot)
    expect(() => etichetaAviz('TSA', 0)).toThrow(EroareLot)
    expect(() => etichetaAviz('TSA', 1.5)).toThrow(EroareLot)
  })
  it('citirea numărului de aviz: exact forma canonică (pozitiv + negativ)', () => {
    expect(citesteAviz(' TSA  0012 ')).toEqual({ serie: 'TSA', numar: 12, eticheta: 'TSA 0012' })
    expect(citesteAviz('TSA 12345')).toEqual({ serie: 'TSA', numar: 12345, eticheta: 'TSA 12345' })
    for (const rau of ['TSA 012', 'TSA 00012', 'TSA0012', 'tsa 0012', 'TSA 0012A', 'TSA-0012', '', null]) expect(() => citesteAviz(rau), String(rau)).toThrow(EroareLot)
  })
  it('data: doar calendaristică reală, fără Date / fus orar', () => {
    expect(dataIso('29.02.2024')).toBe('2024-02-29')
    for (const rau of ['29.02.2025', '31.04.2026', '00.01.2026', '1.1.2026', '2026-01-01', '05.13.2026']) expect(() => dataIso(rau), rau).toThrow(EroareLot)
  })
  it('pachetele: ordine numerică pe id, „-” = niciunul, duplicat / formă greșită = refuz', () => {
    expect(pacheteCanonice('')).toBe('-')
    expect(pacheteCanonice('600/tr901/draft;50/tr902/aprobat')).toBe('50:902:aprobat;600:901:draft')
    expect(pacheteCanonice('10/tr1/draft;9/tr1/draft')).toBe('9:1:draft;10:1:draft')
    expect(() => pacheteCanonice('9/tr1/draft;9/tr2/draft')).toThrow('dublat')
    expect(() => pacheteCanonice('9/tr1/Draft')).toThrow('necitibil')
  })
  it('CSV: ghilimele, virgule în câmp, rânduri inegale = refuz', () => {
    expect(citesteCsv('a,b\n"x,1","y ""z"""\n')).toEqual([{ a: 'x,1', b: 'y "z"' }])
    expect(() => citesteCsv('a,b\n1\n')).toThrow('câmpuri')
    expect(() => citesteCsv('a,b\n"1,2\n')).toThrow('ghilimele')
  })
})

describe('fișierul de încărcare (SQL)', () => {
  const c = F.loturi[1]
  const { lot } = genereazaLotB(c.csv, c.cfg)
  const s = sha(canonic(lot))
  const sql = sqlIncarcare(lot, s)
  it('o tranzacție, câte un INSERT pe rând, verificarea sha256 în bază înainte de COMMIT', () => {
    expect(sql.startsWith('BEGIN;\n')).toBe(true)
    expect(sql.trimEnd().endsWith('COMMIT;')).toBe(true)
    expect((sql.match(/INSERT INTO public\.izo_avize_istorice_randuri /g) || []).length).toBe(lot.randuri.length)
    expect(sql.indexOf('fn_izo_avize_istorice_canonic')).toBeLessThan(sql.indexOf('COMMIT;'))
    expect(sql).toContain(`IS DISTINCT FROM '${s}' THEN RAISE EXCEPTION`)
  })
  it('literalii: apostroful dublat, fără E-string / backslash, NULL fără ghilimele', () => {
    const l2 = { ...lot, motiv: "Lot d'proba", randuri: lot.randuri.map((r) => ({ ...r })) }
    const t = sqlIncarcare(l2, s)
    expect(t).toContain("'Lot d''proba'")
    expect(t).not.toMatch(/E'/)
    expect(t).toContain(', NULL, 902, ')
  })
  it('sha256 invalid = refuz', () => {
    expect(() => sqlIncarcare(lot, 'abc')).toThrow(EroareLot)
  })
})
