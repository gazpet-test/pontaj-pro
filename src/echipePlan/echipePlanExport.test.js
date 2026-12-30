// Teste pe exportul planului de echipe (echipePlanExport.js). Date SINTETICE. Pornit din testele colegului (livrare_echipe/echipePlanExport.test.js),
// rescris: fișierul Excel se CITEȘTE ÎNAPOI (xlsx-js-style + arhiva cu jszip), iar PDF-ul se verifică pe paginile HTML din care e randat
// (randarea în imagine = browserul; verificată separat, vizual, pe un PDF sintetic). Așteptările sunt numărate aici din intrare (L25).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import * as XLSXmod from 'xlsx-js-style'
import JSZip from 'jszip'
import {
  pregatesteExport, construiesteExcel, construiestePdf, numeFisier, numeFoi, paginare, paginiHtml, intrareDinPlan, construiesteFisier,
  TEXT_CIORNA, TEXT_SIMULARE, INALTIME_UTILA, etichetaMeserie,
} from './echipePlanExport.js'
import { genereazaSintetic, marcheazaCompleta, muta } from './echipePlanLogica.js'

const XLSX = XLSXmod.default || XLSXmod
const SAPT = ['2027-03-22', '2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28']
const SECRETE = { telefon: 'SECRET_TELEFON', cnp: 'SECRET_CNP', absenta: 'SECRET_ABSENTA concediu medical', observatii: 'SECRET_OBS', salariu: 'SECRET_SALARIU', motiv: 'SECRET_MOTIV' }
// 12 echipe, 150 de oameni, 80 de utilaje, 12 mașini; echipa 0 are 60 de oameni (peste o pagină A4); echipa 0 nebifată (ciornă)
function intrare({ simulare = true } = {}) {
  let om = 0, ut = 0, ma = 0
  const echipe = Array.from({ length: 12 }, (_, i) => ({
    nume: i < 2 ? 'Echipa/duplicata' : `Echipa ${i}`, sarcina: i === 3 ? '=HYPERLINK("http://exemplu.invalid")' : '+Sarcina', completa: i !== 0, ...SECRETE,
    oameni: Array.from({ length: i === 0 ? 60 : i <= 9 ? 9 : i === 10 ? 4 : 5 }, () => ({ nume: `Om_${++om}`, meserie: om % 7 === 0 ? '@meserie' : 'Sudor', zile: SAPT.map((z, k) => (k === 6 ? null : k === 5 ? 'Echipa 5' : true)), ...SECRETE })),
    utilaje: Array.from({ length: i < 8 ? 7 : 6 }, () => ({ nume: `Utilaj_${++ut}`, cod: '-cod', zile: SAPT.map((z, k) => k % 2 === 0), ...SECRETE })),
    masini: [{ nume: `Masina_${++ma}`, cod: 'Autoturism', zile: SAPT.map(() => true), ...SECRETE }],
  }))
  return { proiect: '=PROIECT-Țintă', perioada: { de: SAPT[0], pana: SAPT[6] }, zileData: SAPT, generatLa: '24.03.2027, 11:00', simulare, ...SECRETE, echipe }
}
// estimare de înălțimi (în locul măsurării din browser): antet 150 px, continuare 54, cap 22, rând 18 px pe linie
const estimeaza = date => date.echipe.map(e => ({ hAntet: 150, hAntetCont: 54, hCap: 22,
  randuri: (e.randuri.length ? e.randuri : [null]).map(r => 18 * Math.max(1, Math.ceil((r?.nume.length || 10) / 40))) }))
async function celule(octeti) {
  const wb = XLSX.read(octeti, { type: 'array' })
  return { wb, toate: wb.SheetNames.flatMap(n => Object.entries(wb.Sheets[n]).filter(([k]) => !k.startsWith('!')).map(([, v]) => ({ foaie: n, ...v }))) }
}

describe('datele exportului (listă albă, zi / săptămână, echipe alese)', () => {
  it('doar câmpurile permise; „diferențele pe zile” = ✓ / numele altei echipe / –; numărătorile', () => {
    const d = pregatesteExport(intrare())
    expect(JSON.stringify(d)).not.toMatch(/SECRET_/)
    expect(d.zile).toEqual(['Lu 22.03', 'Ma 23.03', 'Mi 24.03', 'Jo 25.03', 'Vi 26.03', 'Sâ 27.03', 'Du 28.03'])
    expect(d.perioadaText).toBe('22.03.2027 – 28.03.2027')
    expect(d.echipe[1].randuri[0]).toEqual({ categorie: 'Om', nume: 'Om_61', detaliu: 'Sudor', zile: ['✓', '✓', '✓', '✓', '✓', 'Echipa 5', '–'] })
    expect(d.echipe[0].nr).toEqual({ oameni: 60, utilaje: 7, masini: 1 })
    expect(d.echipe.reduce((s, e) => s + e.nr.oameni, 0)).toBe(150); expect(d.echipe.reduce((s, e) => s + e.nr.utilaje, 0)).toBe(80)
  })
  it('o zi: doar cine e în echipă în ziua aceea, fără coloane de zile; echipele alese = indici; zi / indici invalizi = eroare', () => {
    const d = pregatesteExport(intrare(), { zi: 1, echipeAlese: [2, 0] })
    expect(d.mod).toBe('zi'); expect(d.zile).toEqual([]); expect(d.perioadaText).toBe('marți 23.03.2027'); expect(d.perioada).toEqual({ de: '2027-03-23', pana: '2027-03-23' })
    expect(d.echipe.map(e => e.nume)).toEqual(['Echipa/duplicata', 'Echipa 2'])   // ordinea planului, nu a selecției
    expect(d.echipe[1].nr).toEqual({ oameni: 9, utilaje: 0, masini: 1 })        // utilajele sunt în echipă doar în zilele pare (luni, miercuri…)
    expect(pregatesteExport(intrare(), { zi: 6 }).echipe[0].nr.oameni).toBe(0)    // duminică toți sunt la Nealocați
    expect(() => pregatesteExport(intrare(), { zi: 7 })).toThrow(RangeError)
    expect(() => pregatesteExport(intrare(), { echipeAlese: [12] })).toThrow(RangeError)
    expect(() => pregatesteExport(intrare(), { echipeAlese: [1, 1] })).toThrow(RangeError)
    expect(() => pregatesteExport(intrare(), { echipeAlese: 'toate' })).toThrow(TypeError)
  })
  it('din planul filei: membrii pe săptămână, meseria, sarcina, bifa; câmpurile resursei în afara listei NU trec', () => {
    const s = genereazaSintetic({ saptamana: SAPT[0], samanta: 1 })
    let p = marcheazaCompleta(s.plan, 'e2', true).plan
    // un om dintr-o echipă (alta decât e3) mutat „doar miercuri” în e3
    const om = p.ordine.find(c => c.startsWith('o:') && p.alocare[c][0] !== null && !['e2', 'e3'].includes(p.alocare[c][0]))   // nu din echipa bifată (ar pierde bifa)
    const orig = p.alocare[om][0]
    p = muta(p, [om], 'e3', { mod: 'zi', zi: SAPT[2] }).plan
    const plan = { ...p, resurse: Object.fromEntries(Object.entries(p.resurse).map(([c, r]) => [c, { ...r, ...SECRETE }])) }
    const x = intrareDinPlan(plan, { proiect: 'P-SINT — Proiect sintetic', generatLa: 'acum', simulare: true })
    expect(JSON.stringify(x)).not.toMatch(/SECRET_/)
    expect(x.echipe.map(e => e.completa).filter(Boolean).length).toBe(1)
    const lui = id => x.echipe[plan.echipe.findIndex(e => e.id === id)].oameni.find(o => o.nume === plan.resurse[om].eticheta)
    expect(lui(orig).zile).toEqual([true, true, 'Echipa 3', true, true, true, true])
    expect(lui('e3').zile).toEqual([orig, orig, true, orig, orig, orig, orig].map(v => (v === true ? true : plan.echipe.find(e => e.id === v).nume)))
    expect(lui(orig).meserie).toBe(etichetaMeserie(plan.resurse[om]))
    expect(etichetaMeserie({ meserie: 'muncitor_izolator' })).toBe('Muncitor/Izolator'); expect(etichetaMeserie({ meserie: 'operator_nou' })).toBe('operator nou')
    expect(etichetaMeserie({ functie: 'Sudor' })).toBe('Sudor')
    const tot = pregatesteExport(x).echipe.reduce((s2, e) => s2 + e.randuri.length, 0)
    const inEchipe = plan.ordine.filter(c => plan.alocare[c].some(v => v !== null))
    // pe săptămână, o resursă mutată „doar ziua” apare în AMBELE echipe (în fiecare, cu zilele ei): numărăm perechile (resursă, echipă) din model
    const perechi = inEchipe.reduce((s2, c) => s2 + new Set(plan.alocare[c].filter(v => v !== null)).size, 0)
    expect(tot).toBe(perechi)
  })
})

describe('Excel', () => {
  it('150 de oameni / 80 de utilaje exact o dată; foi unice; SIMULARE pe fiecare foaie, CIORNA doar pe echipa nebifată; câmpurile interzise lipsesc', async () => {
    const sursa = intrare(), d = pregatesteExport(sursa)
    const { wb, toate } = await celule(await construiesteExcel(d))
    expect(wb.SheetNames).toHaveLength(12)
    expect(new Set(wb.SheetNames.map(x => x.toLowerCase())).size).toBe(12)
    const v = toate.map(c => String(c.v))
    for (const e of sursa.echipe) for (const r of [...e.oameni, ...e.utilaje, ...e.masini]) expect(v.filter(x => x === r.nume)).toHaveLength(1)
    expect(v.filter(x => x.startsWith('Om_'))).toHaveLength(150); expect(v.filter(x => x.startsWith('Utilaj_'))).toHaveLength(80)
    expect(v.join(' ')).not.toMatch(/SECRET_|concediu|medical/i)
    for (const n of wb.SheetNames) expect(Object.values(wb.Sheets[n]).filter(c => c?.v === TEXT_SIMULARE)).toHaveLength(1)
    expect(toate.filter(c => c.v === TEXT_CIORNA).map(c => c.foaie)).toEqual([wb.SheetNames[0]])
    expect(v).toContain('Componența'); expect(v).toContain('60 oameni · 7 utilaje · 1 mașină')
    expect(v).toContain('24.03.2027, 11:00'); expect(v).toContain('Echipa 5')
  })
  it('textul care începe cu = + - @ rămâne TEXT (nicio formulă, nici în arhivă); fără simulare nu apare SIMULARE', async () => {
    const octeti = await construiesteExcel(pregatesteExport(intrare({ simulare: false })))
    const { toate } = await celule(octeti)
    expect(toate.some(c => c.f)).toBe(false); expect(toate.every(c => c.t === 's')).toBe(true)
    for (const t of ['=PROIECT-Țintă', '+Sarcina', '-cod', '@meserie', '=HYPERLINK("http://exemplu.invalid")']) expect(toate.map(c => c.v)).toContain(t)
    const zip = await JSZip.loadAsync(octeti)
    const foi = Object.keys(zip.files).filter(f => /^xl\/worksheets\/sheet\d+\.xml$/.test(f))
    expect(foi).toHaveLength(12)
    for (const f of foi) expect(await zip.file(f).async('string')).not.toMatch(/<f[ >]/)
    expect(toate.some(c => c.v === TEXT_SIMULARE)).toBe(false)
    // capul de tabel se repetă la tipărire (rândurile de titlu definite pe fiecare foaie)
    const wbXml = await zip.file('xl/workbook.xml').async('string')
    expect((wbXml.match(/_xlnm\.Print_Titles/g) || []).length).toBe(12)
  })
  it('o zi + o echipă goală + plan gol: foile există, fără coloane de zile, cu „Nimeni în echipă…”', async () => {
    const s = intrare(); s.echipe[4].oameni = []; s.echipe[4].utilaje = []; s.echipe[4].masini = []
    const { wb, toate } = await celule(await construiesteExcel(pregatesteExport(s, { echipeAlese: [4], zi: 2 })))
    expect(wb.SheetNames).toEqual(['Echipa 4']); expect(toate.map(c => c.v)).toContain('Nimeni în echipă în perioada aleasă')
    expect(toate.some(c => /^(Lu|Ma|Mi) /.test(String(c.v)))).toBe(false)
    const g = await celule(await construiesteExcel(pregatesteExport({ ...s, echipe: [] })))
    expect(g.wb.SheetNames).toEqual(['Plan gol'])
  })
  it('numele foilor: 31 de caractere, semne interzise, dubluri fără deosebire de litere, „History” rezervat', () => {
    const n = numeFoi(['Echipa/duplicata', 'echipa/DUPLICATA', 'A'.repeat(40), 'A'.repeat(40), "'Sudură:[Nord]*'", 'History', '', '   '])
    expect(n.every(x => [...x].length <= 31 && !/[\\/?*[\]:]/.test(x) && !/^'|'$/.test(x))).toBe(true)
    expect(new Set(n.map(x => x.toLowerCase())).size).toBe(n.length)
    expect(n[0]).toBe('Echipa duplicata'); expect(n[1]).toBe('echipa DUPLICATA (2)'); expect(n[3]).toBe('A'.repeat(27) + ' (2)')
    expect(n[4]).toBe('Sudură  Nord'.replace('  ', ' ')); expect(n[5]).toBe('History (2)'); expect(n[6]).toBe('Echipa 7'); expect(n[7]).toBe('Echipa 8')
  })
})

describe('numele fișierului', () => {
  it('fără diacritice, spații sau semne interzise; spune SIMULARE / CIORNA; o zi = o dată', () => {
    const d = pregatesteExport(intrare())
    expect(numeFisier(d, 'xlsx')).toBe('SIMULARE_Echipe_PROIECT-Tinta_2027-03-22_2027-03-28_CIORNA.xlsx')
    const z = pregatesteExport(intrare({ simulare: false }), { zi: 3, echipeAlese: [5] })
    expect(numeFisier(z, '.PDF')).toBe('Echipe_PROIECT-Tinta_2027-03-25.pdf')
    expect(numeFisier({ ...z, proiect: 'Ș/ț: <> |?*"' }, 'pdf')).toBe('Echipe_S-t_2027-03-25.pdf')
    expect(() => numeFisier(z, 'exe')).toThrow(RangeError)
  })
})

describe('PDF (pagini HTML A4, paginare controlată)', () => {
  it('paginarea: echipă nouă = pagină nouă; rândurile nerupte; capul pe fiecare pagină; un rând mai înalt decât pagina = eroare', () => {
    expect(paginare([{ hAntet: 100, hAntetCont: 40, hCap: 20, randuri: [300, 300, 300, 300] }, { hAntet: 100, hAntetCont: 40, hCap: 20, randuri: [10] }], 800))
      .toEqual([{ e: 0, continuare: false, de: 0, pana: 2 }, { e: 0, continuare: true, de: 2, pana: 4 }, { e: 1, continuare: false, de: 0, pana: 1 }])
    expect(() => paginare([{ hAntet: 100, hAntetCont: 40, hCap: 20, randuri: [10, 900] }], 800)).toThrow(/nu încape/)
  })
  it('150 / 80 / 12 cu o echipă de peste o pagină: mai mult de 12 pagini; fiecare om / utilaj o singură dată; antet repetat; SIMULARE pe fiecare pagină; CIORNA pe paginile echipei nebifate', async () => {
    const sursa = intrare(), d = pregatesteExport(sursa)
    let pagini = null
    const r = await construiestePdf(d, { masoara: estimeaza, randeaza: async p => { pagini = p; return { blob: new Uint8Array([37, 80, 68, 70, 45]) } } })
    expect(r.pagini).toBe(pagini.length); expect(pagini.length).toBeGreaterThan(12)
    const pe0 = pagini.filter(h => /Echipa\/duplicata/.test(h) && /data-antet="cont"/.test(h))
    expect(pe0.length).toBeGreaterThan(0)   // echipa 0 (60 de oameni) continuă pe pagina următoare
    const tot = pagini.join('')
    for (const e of sursa.echipe) for (const x of [...e.oameni, ...e.utilaje, ...e.masini]) expect(tot.split(`>${x.nume}<`).length - 1).toBe(1)
    expect(tot).not.toMatch(/SECRET_|concediu|medical/i)
    pagini.forEach((h, k) => {
      expect(h).toContain(TEXT_SIMULARE); expect(h).toContain(`Pagina ${k + 1} / ${pagini.length}`)
      expect((h.match(/<thead>/g) || []).length).toBe(1); expect(h).toContain('>Meserie / tip<')
    })
    // CIORNA pe FIECARE pagină a echipei 0 (nebifată, prima) și pe nicio altă pagină
    const ciorne = pagini.filter(h => h.includes(TEXT_CIORNA))
    const p0 = paginare(estimeaza(d)).filter(x => x.e === 0).length
    expect(ciorne.length).toBe(p0); expect(ciorne.every((h, k) => h === pagini[k])).toBe(true)
    // textul e scăpat (HTML): numele cu < > nu devin etichete
    const s2 = intrare(); s2.echipe[1].oameni[0].nume = '<img src=x onerror=alert(1)>'
    let p2 = null
    await construiestePdf(pregatesteExport(s2), { masoara: estimeaza, randeaza: async p => { p2 = p; return { blob: new Uint8Array([1]) } } })
    expect(p2.join('')).toContain('&lt;img src=x onerror=alert(1)&gt;'); expect(p2.join('')).not.toContain('<img')
  })
  it('fără simulare: nici urmă de SIMULARE; diacriticele rămân în HTML (randarea le desenează cu fontul browserului)', () => {
    const d = pregatesteExport(intrare({ simulare: false }), { echipeAlese: [2] })
    const p = paginiHtml(d, estimeaza(d))
    expect(p.join('')).not.toMatch(/SIMULARE/); expect(p.join('')).toContain('=PROIECT-Țintă'); expect(p.join('')).toContain('Mașină')
  })
  it('construiesteFisier: numele și tipul canonic pe care chat-ul le acceptă', async () => {
    const d = pregatesteExport(intrare(), { echipeAlese: [3] })
    const x = await construiesteFisier(d, 'xlsx')
    expect(x.nume).toBe('SIMULARE_Echipe_PROIECT-Tinta_2027-03-22_2027-03-28.xlsx'); expect(x.mime).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect([...x.octeti.slice(0, 4)]).toEqual([0x50, 0x4B, 0x03, 0x04])
    const p = await construiesteFisier(d, 'pdf', { masoara: estimeaza, randeaza: async () => ({ blob: new Uint8Array([37, 80, 68, 70, 45]) }) })
    expect(p.mime).toBe('application/pdf'); expect(p.nume.endsWith('.pdf')).toBe(true)
    await expect(construiesteFisier(d, 'docx')).rejects.toThrow(RangeError)
    expect(INALTIME_UTILA).toBeGreaterThan(1000)
  })
})

// Paginile PDF se randează în documentul ERP, deci le atinge stilul GLOBAL din App.jsx (th: gri, MAJUSCULE, spațiere; td: 13px, padding).
// Regula se citește din App.jsx (sursa independentă); fiecare th / td al paginilor își fixează singur fiecare proprietate pusă de ea (ca CTC #1558).
describe('PDF: capul de tabel și celulele nu iau stilul global al aplicației', () => {
  const css = /const css = `([\s\S]*?)`/.exec(readFileSync(new URL('../App.jsx', import.meta.url), 'utf8'))[1]
  const regula = sel => { const m = new RegExp(`(?:^|\\n)${sel}\\{([^}]*)\\}`).exec(css); return m ? m[1].split(';').map(x => x.split(':')[0].trim()).filter(Boolean) : [] }
  const d = pregatesteExport(intrare())
  const pagini = paginiHtml(d, estimeaza(d))
  const stiluri = tag => pagini.flatMap(h => [...h.matchAll(new RegExp(`<${tag}\\b[^>]*style="([^"]*)"`, 'g'))].map(m => m[1]))
  it('regula globală există și pune majuscule / gri pe th (altfel testul nu dovedește nimic); paginile au th și td', () => {
    expect(regula('th')).toEqual(expect.arrayContaining(['text-transform', 'letter-spacing', 'color', 'font-size']))
    expect(regula('td')).toEqual(expect.arrayContaining(['font-size', 'padding']))
    expect(stiluri('th').length).toBeGreaterThan(20); expect(stiluri('td').length).toBeGreaterThan(100)
  })
  it('fiecare th / td fixează inline fiecare proprietate a regulii globale; text negru, fără majuscule, fără spațiere', () => {
    for (const [tag, props] of [['th', regula('th')], ['td', regula('td')]]) {
      for (const s of stiluri(tag)) {
        for (const p of props) expect(s.includes(`${p}:`) || (p.startsWith('border') && s.includes('border:')), `${tag} fără ${p}: ${s}`).toBe(true)
        expect(s).toContain('text-transform:none'); expect(s).toContain('letter-spacing:normal'); expect(s).toMatch(/color:#(000|555)/)
      }
    }
  })
})
