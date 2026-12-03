// Unealta locală de citire, de la cap la coadă pe un dosar temporar cu fișiere SINTETICE.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import JSZip from 'jszip'
import { main, iesireInterzisa, indiciuNume } from './citeste.mjs'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const p = t => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`
const PV = (data, faza, km) => [p('PROCES – VERBAL PENTRU VERIFICAREA CALITATII'), p('LUCRARILOR CE DEVIN ASCUNSE'), p(`Nr. …………. Data ${data}`),
  p(`Faza din lucrare supusa verificarii : ${faza}`), p(`Elemente de identificare ( sector , portiune , ax , cota , etc. ) : ${km}`),
  p('Verificarile s-au facut pe baza prevederilor proiectului nr. 0/2020 si a planselor nr. : Plan sau a dispozitiei de santier nr. … din data …'),
  p('Concluzii : Conform.'), p('Se poate trece la : urmatoarea')].join('')
async function docx(corp) {
  const z = new JSZip()
  z.file('word/document.xml', `<w:document ${W}><w:body>${corp}<w:sectPr/></w:body></w:document>`)
  z.file('word/footer1.xml', `<w:ftr ${W}>${p('CTC')}${p('Sef Santier')}${p('DIRIGINTE')}${p('RTE')}${p('Numele Zzsintetic')}</w:ftr>`)
  return z.generateAsync({ type: 'nodebuffer' })
}

let dir
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pvla-'))
  const t3 = path.join(dir, 'sursa', 'TRONSON 3'); fs.mkdirSync(t3, { recursive: true })
  const copie = path.join(dir, 'sursa', 'copie'); fs.mkdirSync(copie)
  const b = await docx(PV('01.10.2025', 'executie sant conducta – TRONSON 3', 'km5+000 – km5+500') + PV('02.10.2025', 'executie sant conducta – TRONSON 3', 'km5+000 – km10+000'))
  fs.writeFileSync(path.join(t3, 'PROCESE VERBALE LA SL.docx'), b)
  fs.writeFileSync(path.join(copie, 'PROCESE VERBALE LA SL.docx'), b)
  fs.writeFileSync(path.join(t3, 'PV vechi.doc'), Buffer.from('nu e docx'))
  fs.writeFileSync(path.join(t3, '~$OCESE VERBALE LA SL.docx'), Buffer.from('blocare'))
  fs.writeFileSync(path.join(t3, 'Schema montaj.docx'), b)   // numele nu arată a PV: sărit fără --toate
  fs.writeFileSync(path.join(dir, 'limite.json'), JSON.stringify({ T3: { de_la_m: 5000, pana_la_m: 10000 } }))
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('citeste.mjs', () => {
  it('citește, deduplică după sha256, scrie JSON pe tronson + raport', async () => {
    const out = path.join(dir, 'iesire')
    const d = await main(['--iesire', out, '--tronsoane', path.join(dir, 'limite.json'), path.join(dir, 'sursa')], { tacut: true })
    expect(d.surse.map(s => [s.nume, s.stare]).sort()).toEqual([['PROCESE VERBALE LA SL.docx', 'citit'], ['PV vechi.doc', 'necitit']])
    const la = d.surse.find(s => s.tip_sursa === 'la_sl')
    expect(la.cai_identice).toHaveLength(1)
    expect(d.pv.map(x => [x.stare, x.localizare.tip])).toEqual([['sigur', 'interval'], ['sigur', 'ca_in_document']])
    expect(d.pv[0].id).toMatch(/^[0-9a-f]{12}#p\d+$/)
    expect(d.pv[0].sursa_sha256).toBe(la.sha256)
    expect(d.surse.find(s => s.stare === 'necitit')).toMatchObject({ indiciu_nume: 'necunoscut' })
    expect(fs.readdirSync(out).sort()).toEqual(['pvla_istoric.json', 'pvla_istoric_T3.json', 'raport.md'])
    expect(fs.readFileSync(path.join(out, 'raport.md'), 'utf8')).toContain('| T3 | 2 | 0 | 0 | 2 |')
    expect(fs.readFileSync(path.join(out, 'pvla_istoric.json'), 'utf8')).not.toContain('Zzsintetic')
  })
  it('aceeași intrare → același JSON (determinist)', async () => {
    const a = await main(['--iesire', path.join(dir, 'o1'), path.join(dir, 'sursa')], { tacut: true })
    const b = await main(['--iesire', path.join(dir, 'o2'), path.join(dir, 'sursa')], { tacut: true })
    expect(JSON.stringify(b)).toBe(JSON.stringify(a))
  })
  it('ieșirea pe NAS / Drive / UNC e refuzată', async () => {
    expect(iesireInterzisa('Y:/x')).toBe(true)
    expect(iesireInterzisa('z:\\x')).toBe(true)
    expect(iesireInterzisa('\\\\nas\\x')).toBe(true)
    // aceleași răspunsuri pe Windows și pe Linux (CI): litera de unitate / calea de rețea din textul brut
    expect(iesireInterzisa('//nas/x')).toBe(true)
    expect(iesireInterzisa('\\\\?\\Z:\\x')).toBe(true)
    expect(iesireInterzisa('g:relativ')).toBe(true)
    expect(iesireInterzisa('C:/x')).toBe(false)
    expect(iesireInterzisa('iesire_locala')).toBe(false)
    expect(iesireInterzisa(path.join(dir, 'ok'))).toBe(false)
    await expect(main(['--iesire', 'Z:/oriunde', path.join(dir, 'sursa')], { tacut: true })).rejects.toThrow(/NAS/)
  })
  it('indiciul din nume (doar pentru lista de citit manual)', () => {
    expect(indiciuNume('PVLA MECANICE LUNA IUNIE 2026.pdf')).toBe('posibil_pvla')
    expect(indiciuNume('P.V.L.A - TRONSON 6.pdf')).toBe('posibil_pvla')
    expect(indiciuNume('PVRC - PVLA LEST BETON.pdf')).toBe('posibil_pvla')
    expect(indiciuNume('PV - Avize Balast.pdf')).toBe('alt_tip')
    expect(indiciuNume('Scan2025.pdf')).toBe('necunoscut')
  })
})
