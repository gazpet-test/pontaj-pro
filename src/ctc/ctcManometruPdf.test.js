// Teste: PDF-ul diagramei din Excel-ul manometrului (ctcManometruPdf.js). Planul paginilor e pur (listă de elemente în mm) → se verifică direct:
// antetul, seriile (întrerupte la lipsuri / pauze), axele, tabelul TUTUROR valorilor în ordine („—” = lipsă), fără mențiuni interzise în document.
// PDF-ul propriu-zis: jsPDF real + un canvas fals (jsdom / Node nu desenează) → numărul de pagini și formatul A4 peisaj.
// Proba vizuală (canvas real, Edge) e în raportul PR-ului: PDF-ul generat din exemplu.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx-js-style'
import jsPDF from 'jspdf'
import { citesteExcelManometru, fmtMoment, fmtNr } from './ctcManometru.js'
import {
  planPagini, axaPresiune, axaPeDiviziuni, valoriAxa, pasFrumos, diviziuniTimp, fragmenteSerie, geometrieTabel, paginiTabel, imparteText,
  masuratorAproximativ, genereazaPdfManometru, observatiiPdf, deseneazaPagina, PAGINA,
} from './ctcManometruPdf.js'
import { numeProba } from './ctcUtil.js'

const AICI = path.dirname(fileURLToPath(import.meta.url))
const FIXTURA = path.join(AICI, '..', '..', 'scripts', 'fixtures', 'manometru', 'manometru_grafico.xls')
const CARTE = { id: 2, denumire_obiectiv: 'Conductă de test DN 300', beneficiar_nume: 'Beneficiar de test', numar_contract: '12/TEST', data_contract: '2026-01-15', localitate: 'Loc', judet: 'Prahova' }
const P = numeProba('etanșeitate')
let EXEMPLU = null
const exemplu = async () => (EXEMPLU ||= await citesteExcelManometru(new File([fs.readFileSync(FIXTURA)], 'exemplu_manometru.xls', { type: 'application/vnd.ms-excel' }), { xlsx: XLSX }))
const texte = (el) => el.filter(e => e.t === 'text').map(e => e.s)
const zi = (s) => s / 86400
async function dinRanduri(randuri, antet = ['t(hh:mm:ss)', 'CH1(bar)', 'CH2(Celsius)']) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Date : 08-10-2026'], ['Hour : 11:11:12'], antet, ...randuri]), 'G')
  return citesteExcelManometru(new File([XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })], 'm.xlsx', { type: '' }), { xlsx: XLSX })
}

describe('planul paginilor, pe fișierul din teren', () => {
  it('3 pagini: diagrama + 2 pagini de tabel (117 rânduri pe pagină la 2 canale)', async () => {
    const plan = planPagini({ rez: await exemplu(), carte: CARTE, unitate: P })
    expect(plan.pagini).toHaveLength(3)
    expect(geometrieTabel(2)).toMatchObject({ blocuri: 3, randuriBloc: 39, peLaPagina: 117 })
    expect(paginiTabel(129, 2)).toBe(2)
    expect(plan.nume).toBe('CIORNA_Diagrama_etanseitate_2026-10-08.pdf')
    plan.pagini.forEach((el, i) => expect(texte(el)).toContain(`Pagina ${i + 1}/3`))
  })
  it('antetul: obiectiv / beneficiar / contract, proba aleasă, început + sfârșit + durata, fișierul sursă cu SHA-256, canalele', async () => {
    const rez = await exemplu()
    const t = texte(planPagini({ rez, carte: CARTE, unitate: P }).pagini[0]).join('\n')
    for (const s of ['DIAGRAMA ÎNREGISTRĂRII DE PRESIUNE ȘI TEMPERATURĂ', 'Probă de presiune: etanșeitate', 'Conductă de test DN 300', 'Beneficiar de test', '12/TEST / 15.01.2026',
      '08.10.2026 11:11:12', '09.10.2026 19:11:12', '32 h (32:00:00)', '129, la 15 min', `exemplu_manometru.xls · SHA-256 ${rez.sha256}`, 'Presiune CH1 (bar), Temperatură CH2 (°C)']) {
      expect(t).toContain(s)
    }
    expect(t).toContain('Presiune CH1 (bar): început 77 bar · sfârșit 66,5 bar · minim 66,3 bar (08.10.2026 18:26:12) · maxim 77 bar (08.10.2026 11:11:12)')
    expect(t).toContain('Temperatură CH2 (°C): început 19,25 °C · sfârșit 25,28 °C')
    // fără rubrici de semnătură și fără mențiuni despre cum a fost produs documentul (decizia owner-ului; regula „fără AI” în documente)
    expect(t).not.toMatch(/semn[aă]tur|\bAI\b|Claude|Rocky|generat|automat|ERP/i)
    expect(t).not.toContain('Observații')   // exemplul nu are lipsuri / pauze / canale neincluse
  })
  it('tabelul: TOATE cele 129 de înregistrări, în ordine, cu timpul scurs, ora reală și valorile exacte', async () => {
    const rez = await exemplu()
    const plan = planPagini({ rez, carte: CARTE, unitate: P })
    const celule = plan.pagini.slice(1).flatMap(texte)
    // numărul de ordine = celula urmată de timpul scurs (o valoare întreagă, ex. temperatura „30”, nu e număr de rând)
    const pozitii = celule.map((s, i) => i).filter(i => /^[0-9]+$/.test(celule[i]) && /^[0-9]+:[0-9]{2}:[0-9]{2}$/.test(celule[i + 1] || ''))
    expect(pozitii.map(i => Number(celule[i]))).toEqual(Array.from({ length: 129 }, (_, i) => i + 1))
    // fiecare rând: Nr., timp scurs, data și ora, CH1, CH2 — consecutive în plan
    expect(celule.slice(pozitii[0], pozitii[0] + 5)).toEqual(['1', '0:00:00', '08.10.2026 11:11:12', '77', '19,25'])
    expect(celule.slice(pozitii[128], pozitii[128] + 5)).toEqual(['129', '32:00:00', '09.10.2026 19:11:12', '66,5', '25,28'])
    rez.puncte.forEach((p, k) => {
      const i = pozitii[k]
      expect(celule.slice(i + 2, i + 5)).toEqual([fmtMoment(rez.startMs + p.secunde * 1000), fmtNr(p.valori[0]), fmtNr(p.valori[1])])
    })
  })
  it('diagrama: o linie continuă pe canal (fără lipsuri), axele presiunii de la 0 și ale temperaturii pe aceleași diviziuni', async () => {
    const rez = await exemplu()
    const el = planPagini({ rez, carte: CARTE, unitate: P }).pagini[0]
    const linii = el.filter(e => e.t === 'polilinie')
    expect(linii.map(l => l.p.length)).toEqual([129, 129])
    expect(linii.every(l => l.p.every(([x, y]) => x >= 28 - 1e-9 && x <= PAGINA.latime - 28 + 1e-9 && y > 0 && y < PAGINA.inaltime))).toBe(true)
    // capetele: primul punct pe marginea stângă, ultimul pe cea dreaptă
    expect(linii[0].p[0][0]).toBeCloseTo(28, 6)
    expect(linii[0].p[128][0]).toBeCloseTo(PAGINA.latime - 28, 6)
    const t = texte(el)
    for (const v of ['0', '10', '80', '12,5', '32,5']) expect(t).toContain(v)
    expect(t).toContain('bar'); expect(t).toContain('°C')
  })
})

describe('lipsuri, pauze, canale neincluse', () => {
  it('o valoare lipsă și o pauză întrerup linia (nu se unesc peste gol); tabelul arată „—”; observațiile o spun', async () => {
    const rez = await dinRanduri([[zi(0), 77, 19], [zi(900), ' ', 19.5], [zi(1800), 76.9, 20], [zi(2700), 76.9, 20], [zi(6300), 76.8, 21], [zi(7200), 76.8, 21]])
    expect(fragmenteSerie(rez.puncte, 0, rez.pas).map(f => f.length)).toEqual([1, 2, 2])
    expect(fragmenteSerie(rez.puncte, 1, rez.pas).map(f => f.length)).toEqual([4, 2])
    const plan = planPagini({ rez, carte: CARTE, unitate: null })
    const el = plan.pagini[0]
    expect(el.filter(e => e.t === 'polilinie').map(l => l.p.length)).toEqual([2, 2, 4, 2])
    expect(el.filter(e => e.t === 'dreptunghi' && e.umplere)).toHaveLength(1)   // fragmentul de un punct = un punct desenat, nu dispare
    const tab = texte(plan.pagini[1])
    const i2 = tab.indexOf('2')
    expect(tab.slice(i2, i2 + 5)).toEqual(['2', '0:15:00', '08.10.2026 11:26:12', '—', '19,5'])
    const obs = texte(el).join(' ')
    expect(obs).toContain('CH1: 1 valoare lipsă')
    expect(obs).toContain('Fără înregistrări între 08.10.2026 11:56:12 și 08.10.2026 12:56:12')
    expect(texte(el)).not.toContain('Probă de presiune: ')   // fără unitate: fără subtitlu
  })
  it('canalul cu unitate necunoscută nu intră în diagramă / tabel, dar e trecut în observații; fără temperatură = titlul doar de presiune', async () => {
    const rez = await dinRanduri([[zi(0), 77, 1100], [zi(900), 77, 1100]], ['t(hh:mm:ss)', 'CH1(bar)', 'CH2(psi)'])
    const plan = planPagini({ rez, carte: CARTE, unitate: 'FOD' })
    const t = texte(plan.pagini[0])
    expect(t).toContain('DIAGRAMA ÎNREGISTRĂRII DE PRESIUNE')
    expect(t).toContain('Tronson: FOD')
    expect(observatiiPdf(rez)).toEqual(['Canale neincluse (unitate nerecunoscută): CH2 „psi”.'])
    expect(texte(plan.pagini[1])).not.toContain('CH2 (psi)')
  })
})

describe('axe, timp, text', () => {
  it('pasFrumos / axaPresiune / axaPeDiviziuni', () => {
    expect([0.7, 1, 1.3, 2.2, 4, 9.8, 13].map(pasFrumos)).toEqual([1, 1, 2, 2.5, 5, 10, 20])
    expect(axaPresiune(66.3, 77)).toEqual({ min: 0, max: 80, pas: 10, n: 8 })
    expect(axaPresiune(-0.2, 1.5)).toMatchObject({ min: -0.25, pas: 0.25 })
    const t = axaPeDiviziuni(12.89, 30.38, 8)
    expect(t).toEqual({ min: 12.5, max: 32.5, pas: 2.5, n: 8 })
    expect(valoriAxa(t)).toEqual([12.5, 15, 17.5, 20, 22.5, 25, 27.5, 30, 32.5])
    const plat = axaPeDiviziuni(20, 20, 4)
    expect(plat.min).toBeLessThanOrEqual(20); expect(plat.max).toBeGreaterThanOrEqual(20); expect(plat.n).toBe(4)
  })
  it('diviziunile timpului: cel mult 12, aliniate la ore rotunde ale ceasului aparatului', () => {
    const de = Date.UTC(2026, 9, 8, 11, 11, 12), la = de + 32 * 3600000
    const d = diviziuniTimp(de, la)
    expect(d.pas).toBe(10800)
    expect(d.momente.length).toBeLessThanOrEqual(12)
    expect(fmtMoment(d.momente[0])).toBe('08.10.2026 12:00:00')
    expect(d.momente.every(m => m >= de && m <= la && new Date(m).getUTCMinutes() === 0)).toBe(true)
  })
  it('imparteText: rupe pe cuvinte, iar ce nu încape în rândurile permise se termină cu „…”', () => {
    const m = masuratorAproximativ
    expect(imparteText('unu doi trei', 1000, 9, false, m)).toEqual(['unu doi trei'])
    const r = imparteText('cuvant '.repeat(60), 40, 9, false, m, 2)
    expect(r).toHaveLength(2)
    expect(r[1].endsWith('…')).toBe(true)
    expect(m(r[1], 9, false)).toBeLessThanOrEqual(40)
  })
})

// canvas fals: înregistrează desenarea; toDataURL dă un JPEG minimal valid (jsPDF citește doar marcajele SOF)
const JPEG_1x1 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APn+iiigD//Z'
function panzaFalsa(jurnal) {
  return (l, h) => {
    const ctx = new Proxy({ measureText: (s) => ({ width: String(s).length * 20 }) }, {
      get: (o, k) => (k in o ? o[k] : (...a) => { jurnal.push(k) }),
      set: (o, k, v) => { o[k] = v; return true },
    })
    return { width: l, height: h, getContext: () => ctx, toDataURL: () => JPEG_1x1 }
  }
}

describe('PDF-ul (jsPDF real, canvas fals)', () => {
  it('3 pagini A4 PEISAJ, câte o imagine pe pagină; numărul de pagini întors = cel din PDF', async () => {
    const jurnal = []
    const r = await genereazaPdfManometru({ rez: await exemplu(), carte: CARTE, unitate: P, creeazaPanza: panzaFalsa(jurnal), jsPDF })
    expect(r.pagini).toBe(3)
    expect(r.nume).toBe('CIORNA_Diagrama_etanseitate_2026-10-08.pdf')
    const text = Buffer.from(await r.blob.arrayBuffer()).toString('latin1')
    expect(text.startsWith('%PDF-')).toBe(true)
    expect((text.match(/\/Type \/Page\b/g) || []).length).toBe(3)
    // A4 peisaj: lățimea 841,89 pt > înălțimea 595,28 pt (jsPDF scrie numerele cu mai multe zecimale)
    const cutii = [...text.matchAll(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/g)].map(m => [Math.round(Number(m[1]) * 100) / 100, Math.round(Number(m[2]) * 100) / 100])
    expect(cutii).toEqual([[841.89, 595.28], [841.89, 595.28], [841.89, 595.28]])
    expect(jurnal.filter(k => k === 'fillText').length).toBeGreaterThan(400)
  })
  it('fereastra închisă în timpul desenării → oprire („abandonat”), nimic întors', async () => {
    let n = 0
    const e = await genereazaPdfManometru({ rez: await exemplu(), carte: CARTE, unitate: P, creeazaPanza: panzaFalsa([]), jsPDF, esteValid: () => n++ < 1 }).catch(x => x)
    expect(e.abandonat).toBe(true)
  })
  it('fără canvas (getContext null) → eroare clară, nu PDF gol', async () => {
    const e = await genereazaPdfManometru({ rez: await exemplu(), carte: CARTE, unitate: P, creeazaPanza: () => ({ getContext: () => null }), jsPDF }).catch(x => x)
    expect(e.message).toContain('nu poate desena')
  })
  it('deseneazaPagina: fiecare element ajunge pe canvas la scara cerută', () => {
    const apeluri = []
    const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => apeluri.push([k, ...a])), set: (o, k, v) => { o[k] = v; return true } })
    deseneazaPagina(ctx, [{ t: 'text', x: 10, y: 20, s: 'ș ț ă î â', pt: 10 }, { t: 'linie', x1: 0, y1: 0, x2: 1, y2: 1, w: 0.5 }], 2)
    expect(apeluri).toContainEqual(['fillText', 'ș ț ă î â', 20, 40])
    expect(apeluri).toContainEqual(['lineTo', 2, 2])
  })
})
