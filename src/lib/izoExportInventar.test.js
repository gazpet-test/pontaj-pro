// „Export INVENTAR după lansare” pe pachet — logica pură. Date inventate: proiect 1, tronson 5 = „T10”, pachetele 21 / 22 / 23.
import { describe, it, expect } from 'vitest'
import {
  evalueazaExportInventar, cheieEcranDinServer, numeExportInventar, prefixSuduraTronson, pachetPermiteInventar, esteDocumentInventar,
  diferenteFotografieInventar, lipsuriNerezolvate, TIP_DOCUMENT_INVENTAR, OBSERVATII_INVENTAR, STARI_PACHET_INVENTAR,
} from './izoExportInventar.js'
import { stareButonExport, grupeazaLipsuri } from './izoExportIzo.js'

const A = c => c.repeat(32)   // amprentă md5 sintetică (32 de caractere hex)
const rand = (id, poz, sud, serie, km, extra = {}) => ({
  id, pachet_id: extra.pachet_id ?? 21, poz_in_pachet: poz, tip_rand: 'teava', serie_unica: serie, sarja: 'SJ-' + serie, dimensiune: '610X7.1',
  lungime_m: 10, sudura_cod: sud, poz_km_m: km, lot: '1', ...extra,
})
const TRONSON = { id: 5, cod: 'T10', proiect_id: 1 }
const P1 = { id: 21, proiect_id: 1, tronson_id: 5, cod_document_full: 'DOC-A', revizie: 0, km_start_m: 0, status: 'lansat', updated_at: '2026-11-30T10:00:00+00:00' }
const P2 = { id: 22, proiect_id: 1, tronson_id: 5, cod_document_full: 'DOC-B', revizie: 0, km_start_m: 40, status: 'aprobat', updated_at: '2026-11-30T10:00:00+00:00' }
// P1: S1 → SA1 → S2 (ultima sudură a pachetului: elementul aval e primul element din P2)
const TEVI_P1 = [rand(101, 1, 'T10S1', 'E1', 10), rand(102, 2, 'T10SA1', 'E2', 20), rand(103, 3, 'T10S2', 'E3', 30)]
const TEVI_P2 = [rand(201, 1, 'T10S3', 'E4', 50, { pachet_id: 22 }), rand(202, 2, 'T10S4', 'E5', 60, { pachet_id: 22 })]
const COORD = [
  { id: 901, cheie: 'T10S1', x: 584100, y: 350000, z: 120 },
  { id: 902, cheie: 'T10S1#SA', x: 584110, y: 350000, z: 120 },
  { id: 903, cheie: 'T10S2', x: 584120, y: 350000, z: 120 },
  { id: 904, cheie: 'T10S3', x: 584130, y: 350000, z: 120 },
]
const CLASE = { sursa: { id: 7, versiune: 2 }, intervale: [{ km_de: 0, km_pana: 100, clasa: '2' }] }
const date = (over = {}) => ({
  ok: true, drept: { citire: true, scriere: true, export: true },
  pachete: [{ ...P1, tevi: TEVI_P1 }, { ...P2, tevi: TEVI_P2 }],
  amprente: { 21: A('a'), 22: A('b') },
  buletine: [{ id: 3, versiune: 1, metoda: 'PM', numar: '12', data_buletin: '2026-11-20' }],
  eliminate: [], metode: null, coordonate: COORD, clase: CLASE, ultimExport: null, ...over,
})
const evalueaza = (over = {}, alegeri) => evalueazaExportInventar({ pachet: P1, tronson: TRONSON, date: date(over), alegeri })
const coduri = l => l.map(x => x.cod)

describe('INVENTAR cumulativ pe tronson', () => {
  const cumulativ = (over = {}, alegeri) => evalueazaExportInventar({ pachet: P1, tronson: TRONSON, date: date(over), totTronsonul: true, alegeri })
  it('include sudurile tuturor pachetelor și păstrează elementul aval peste graniță', () => {
    const e = cumulativ()
    expect(e.randuri.map(r => [r.nrSudura, r.amonte?.serie, r.aval?.serie])).toEqual([
      ['T10S1', 'E1', 'E2'], ['T10 SA1', 'E2', 'E3'], ['T10S2', 'E3', 'E4'], ['T10S3', 'E4', 'E5'],
    ])
    expect(e.fotografie).toMatchObject({ tip: 'inventar_tronson', tronson: { id: 5, proiect_id: 1, cod: 'T10' }, pachet: null })
    expect(e.fotografie.pachete).toEqual([{ id: 21, amprenta: A('a') }, { id: 22, amprenta: A('b') }])
    expect(e.pacheteIncluse.map(p => p.id)).toEqual([21,22])
    expect(coduri(e.verificare.blocajeDeblocabile)).toContain('fara_coordonate')
    expect(coduri(e.verificare.avertismente)).not.toContain('alte_pachete')
  })
  it('aceeași fotografie cumulativă este la zi; schimbarea oricărui pachet o învechește', () => {
    const f = cumulativ().fotografie
    expect(diferenteFotografieInventar(f, structuredClone(f))).toEqual([])
    const nou = structuredClone(f); nou.pachete[1].amprenta = A('c')
    expect(diferenteFotografieInventar(f, nou)).toEqual(['Pachetul #22 sau rândurile lui s-au schimbat după export.'])
  })
  it('o stare nelansată din al doilea pachet blochează, fără a bloca exportul primului pachet', () => {
    const pachete = date().pachete.map(p => p.id === 22 ? { ...p, status: 'draft' } : p)
    expect(coduri(cumulativ({ pachete }).verificare.blocaje)).toContain('pachet_nelansat')
    expect(coduri(evalueaza({ pachete }).verificare.blocaje)).not.toContain('pachet_nelansat')
  })
  it('sudură comună între pachete: un singur rând, apariția decisă de lantSuduri (R7)', () => {
    const pachete = date().pachete.map(p => p.id === 22 ? { ...p, tevi: [{ ...TEVI_P2[0], sudura_cod: 'T10S2' }, TEVI_P2[1]] } : p)
    const e = cumulativ({ pachete })
    expect(e.randuri.filter(r => r.nrSudura === 'T10S2')).toHaveLength(1)
    expect(coduri(e.verificare.avertismente)).toContain('sudura_dublata_in_pachete')
  })
  it('amprenta celui de-al doilea pachet este obligatorie; tronson gol rămâne blocat', () => {
    expect(cumulativ({ amprente: { 21: A('a') } }).fotografie).toBeNull()
    expect(cumulativ({ pachete: [] }).fotografie).toBeNull()
  })
  it('granițele claselor din toate pachetele se confirmă, iar numele nu depinde de pachetul de deschidere', () => {
    const e = cumulativ({ clase: { sursa: CLASE.sursa, intervale: [{ km_de: 0, km_pana: 50, clasa: '2' }, { km_de: 50, km_pana: 100, clasa: '3' }] } }, { '10|3|': '3' })
    expect(e.granite.map(g => [g.nrSudura, g.ales])).toEqual([['T10S3', '3']])
    expect(e.randuri.find(r => r.nrSudura === 'T10S3').clasaLocatie).toBe('3')
    expect(numeExportInventar(P1, { tronson: TRONSON, incomplet: true })).toBe('Tronson_T10_INCOMPLET_Inventar.xlsx')
  })
})

// Validarea fotografiei la tip 'inventar', transcrisă din fn_sud_export_inregistreaza (supabase/migrations/20270116a, liniile 638–665):
// sursa independentă e migrarea, nu codul testat (L25).
function fotografieAcceptataDeServer(f) {
  const arr = k => Array.isArray(f?.[k])
  if (!f || typeof f !== 'object' || !arr('buletine') || !arr('eliminate') || !arr('metode') || !arr('lipsuri_blocante')) return 'incompleta'
  if (f.avertismente !== undefined && !Array.isArray(f.avertismente)) return 'avertismente'
  if (typeof f.amprenta_pachet !== 'string' || !/^[0-9a-f]{32}$/.test(f.amprenta_pachet)) return 'amprenta_pachet'
  if (!arr('coordonate') || !arr('pachete') || !(f.clase === null || (typeof f.clase === 'object' && !Array.isArray(f.clase)))) return 'inventar_incompleta'
  if (f.coordonate.some(e => typeof e !== 'number' || !/^[0-9]{1,18}$/.test(String(e)))) return 'coordonate'
  if (f.pachete.some(e => !e || typeof e !== 'object' || typeof e.id !== 'number' || !/^[0-9]{1,18}$/.test(String(e.id))
    || typeof e.amprenta !== 'string' || !/^[0-9a-f]{32}$/.test(e.amprenta) || Object.keys(e).some(k => !['id', 'amprenta'].includes(k)))) return 'pachete'
  if (f.clase && (typeof f.clase.id !== 'number' || typeof f.clase.versiune !== 'number' || Object.keys(f.clase).some(k => !['id', 'versiune'].includes(k)))) return 'clase'
  if (f.buletine.some(e => typeof e?.id !== 'number' || typeof e?.versiune !== 'number')) return 'buletine'
  if (f.eliminate.some(e => typeof e !== 'string') || f.metode.some(e => typeof e !== 'string')) return 'tipuri'
  return null
}

describe('lanțul S1 → SA1 → TD și elementul aval peste granița pachetului (R7)', () => {
  it('S1, SA1 și S2 au amonte = elementul rândului, aval = următorul element; ultima sudură a pachetului ia avalul din pachetul următor', () => {
    const e = evalueaza()
    expect(e.randuri.map(r => [r.nrSudura, r.amonte?.serie, r.aval?.serie, r.clasaLocatie, r.lot, r.x])).toEqual([
      ['T10S1', 'E1', 'E2', '2', 1, 584100],
      ['T10 SA1', 'E2', 'E3', '2', 1, 584110],
      ['T10S2', 'E3', 'E4', '2', 1, 584120],
    ])
    // doar sudurile pachetului exportat (S3 / S4 sunt ale pachetului următor)
    expect(e.info).toMatchObject({ suduriPachet: 3, inInventar: 3, pacheteTronson: 2 })
    expect(e.verificare.blocaje).toEqual([])
    expect(e.verificare.blocajeDeblocabile).toEqual([])
  })
  it('un cod „TD…” în pachet nu dispare: blocaj fără deblocare cu poziția lui; elementul rămâne în lanț (aval pentru SA1)', () => {
    const tevi = [rand(101, 1, 'T10S1', 'E1', 10), rand(102, 2, 'T10SA1', 'E2', 20), rand(103, 3, 'TD5', 'E3', 30)]
    const e = evalueaza({ pachete: [{ ...P1, tevi }, { ...P2, tevi: TEVI_P2 }] })
    expect(e.randuri.map(r => [r.nrSudura, r.aval?.serie])).toEqual([['T10S1', 'E2'], ['T10 SA1', 'E3']])
    expect(e.verificare.blocaje.map(x => [x.cod, x.rand])).toEqual([['cod_sudura_nevalid', 3]])
    expect(e.verificare.blocaje[0].mesaj).toContain('TD5')
  })
  it('același cod greșit în ALT pachet al tronsonului: nu blochează acest pachet, dar nu dispare — un avertisment cu pachetul și numărul', () => {
    const e = evalueaza({ pachete: [{ ...P1, tevi: TEVI_P1 }, { ...P2, tevi: [...TEVI_P2, rand(203, 3, 'TD9', 'E6', 70, { pachet_id: 22 })] }] })
    expect(e.verificare.blocaje).toEqual([])
    expect(e.verificare.blocajeDeblocabile).toEqual([])
    // TD9 (cod) + S4 fără coordonate = 2 probleme ale lui DOC-B; avertismentul lui (capăt de tronson) ține de exportul lui
    expect(e.verificare.avertismente.map(x => [x.cod, x.rand])).toEqual([['alte_pachete', null]])
    expect(e.verificare.avertismente[0].mesaj).toContain('DOC-B (2)')
  })
  it('pachet fără km start pe un tronson cu mai multe pachete: ordinea e nesigură → blocaj și când e celălalt pachet', () => {
    const e = evalueaza({ pachete: [{ ...P1, tevi: TEVI_P1 }, { ...P2, km_start_m: null, tevi: TEVI_P2 }] })
    expect(coduri(e.verificare.blocaje)).toContain('pachet_fara_km_start')
  })
  it('pachetul înlocuit de o revizie nouă: blocaj (inventarul se face pe revizia activă)', () => {
    const rev1 = { ...P1, id: 23, revizie: 1, tevi: TEVI_P1.map(r => ({ ...r, id: r.id + 1000, pachet_id: 23 })) }
    const e = evalueaza({ pachete: [{ ...P1, tevi: TEVI_P1 }, rev1, { ...P2, tevi: TEVI_P2 }], amprente: { 21: A('a'), 22: A('b'), 23: A('c') } })
    expect(coduri(e.verificare.blocaje)).toContain('pachet_inactiv')
    expect(e.randuri).toEqual([])
  })
})

describe('lipsurile (R8) → fereastra', () => {
  it('sudură fără coordonate: blocaj cu deblocare de MP, cu rândul pentru „salt”; nu intră în inventar', () => {
    const e = evalueaza({ coordonate: COORD.filter(c => c.cheie !== 'T10S1#SA') })
    expect(e.randuri.map(r => r.nrSudura)).toEqual(['T10S1', 'T10S2'])
    expect(e.verificare.blocajeDeblocabile.map(x => [x.cod, x.rand])).toEqual([['fara_coordonate', 2]])
    expect(e.verificare.blocajeDeblocabile[0].mesaj).toContain('T10 SA1')
    // gruparea e cea a ferestrei IZO (aceeași formă)
    const g = grupeazaLipsuri(e.verificare)
    expect(g.find(x => x.tip === 'deblocabil')).toMatchObject({ total: 1 })
  })
  it('fără sursă de clase confirmată: avertisment + fiecare sudură „fără clasă” (deblocare MP); clasa nu se inventează', () => {
    const e = evalueaza({ clase: { sursa: null, intervale: [] } })
    expect(coduri(e.verificare.avertismente)).toContain('clase_neconfirmate')
    expect(e.verificare.blocajeDeblocabile.map(x => x.cod)).toEqual(['fara_clasa', 'fara_clasa', 'fara_clasa'])
    expect(e.randuri.every(r => r.clasaLocatie === null)).toBe(true)
    expect(e.fotografie.clase).toBeNull()
  })
  it('sudura la granița a două clase: de confirmat de om — fără alegere rămâne fără clasă, cu alegere ia clasa aleasă (doar dintre cele două)', () => {
    const clase = { sursa: { id: 7, versiune: 2 }, intervale: [{ km_de: 0, km_pana: 20, clasa: '1' }, { km_de: 20, km_pana: 100, clasa: '2' }] }
    const fara = evalueaza({ clase })
    expect(fara.granite).toEqual([{ cheie: '10|1|#SA', nrSudura: 'T10 SA1', rand: 2, optiuni: ['1', '2'], ales: null }])
    expect(fara.randuri.find(r => r.nrSudura === 'T10 SA1').clasaLocatie).toBeNull()
    expect(lipsuriNerezolvate(fara.verificare)).toHaveLength(1)
    const ales = evalueaza({ clase }, { '10|1|#SA': '2' })
    expect(ales.randuri.find(r => r.nrSudura === 'T10 SA1').clasaLocatie).toBe('2')
    expect(ales.verificare.blocajeDeblocabile).toEqual([expect.objectContaining({ cod: 'clasa_la_granita', alegere: '2', rand: 2 })])
    expect(lipsuriNerezolvate(ales.verificare)).toEqual([])
    // alegerea intră în lista deblocată (o confirmă MP-ul); mesajul rămâne același ca fără alegere („export depășit” compară alegerea separat)
    expect(ales.fotografie.lipsuri_blocante).toEqual([{ cod: 'clasa_la_granita', rand: 2, mesaj: fara.fotografie.lipsuri_blocante[0].mesaj, alegere: '2' }])
    // o valoare din afara celor două clase nu se aplică
    expect(evalueaza({ clase }, { '10|1|#SA': '3' }).randuri.find(r => r.nrSudura === 'T10 SA1').clasaLocatie).toBeNull()
  })
  it('elementul aval fără serie (din pachetul următor) blochează sudura acestui pachet fără deblocare', () => {
    const tevi2 = [rand(201, 1, 'T10S3', '', 50, { pachet_id: 22 }), ...TEVI_P2.slice(1)]
    const e = evalueaza({ pachete: [{ ...P1, tevi: TEVI_P1 }, { ...P2, tevi: tevi2 }] })
    expect(e.verificare.blocaje.map(x => [x.cod, x.rand])).toEqual([['element_fara_serie', 3]])
  })
  it('o cheie de server pe care ecranul n-o recunoaște nu dispare: blocaj', () => {
    const e = evalueaza({ coordonate: [...COORD, { id: 950, cheie: 'T11S5', x: 1, y: 2, z: 3 }] })
    expect(coduri(e.verificare.blocaje)).toEqual(['cheie_coordonata_necitita'])
  })
  it('date necitite = blocaj, fără fotografie (L18)', () => {
    const e = evalueazaExportInventar({ pachet: P1, tronson: TRONSON, date: { ok: false, eroare: 'x' } })
    expect(e.fotografie).toBeNull()
    expect(coduri(e.verificare.blocaje)).toEqual(['date_necitite'])
  })
})

describe('fotografia (R6) = ce verifică fn_sud_export_inregistreaza la tip inventar', () => {
  it('forma e acceptată de regulile serverului; mulțimile sunt cele citite', () => {
    const e = evalueaza({ eliminate: [{ id: 1, cheie: 'T10S9' }], metode: ['UT', 'PM'] })
    expect(fotografieAcceptataDeServer(e.fotografie)).toBeNull()
    expect(e.fotografie).toMatchObject({
      coordonate: [901, 902, 903, 904], clase: { id: 7, versiune: 2 },
      pachete: [{ id: 21, amprenta: A('a') }, { id: 22, amprenta: A('b') }],
      eliminate: ['T10S9'], metode: ['PM', 'UT'], amprenta_pachet: A('a'), lipsuri_blocante: [],
      buletine: [{ id: 3, versiune: 1, eticheta: expect.any(String) }],
    })
    expect(e.fotografie.pachet).toMatchObject({ id: 21 })
    expect(e.fotografie.randuri).toMatchObject({ numar: 3 })
  })
  it('pachetele citite în altă ordine: aceeași fotografie (ordonată după id)', () => {
    const invers = evalueaza({ pachete: [{ ...P2, tevi: TEVI_P2 }, { ...P1, tevi: TEVI_P1 }] }).fotografie
    expect(invers.pachete.map(p => p.id)).toEqual([21, 22])
    expect(diferenteFotografieInventar(evalueaza().fotografie, invers)).toEqual([])
  })
  it('metodele nesetate = [] (serverul compară cu coalesce(metode, {}))', () => {
    expect(evalueaza({ metode: null }).fotografie.metode).toEqual([])
  })
  it('o amprentă lipsă pe ORICARE pachet al tronsonului: fără fotografie, blocaj (exportul nu pornește)', () => {
    const e = evalueaza({ amprente: { 21: A('a') }, eroareAmprente: 'fără drept de export' })
    expect(e.fotografie).toBeNull()
    expect(coduri(e.verificare.blocaje)).toEqual(['amprenta_lipsa'])
    expect(e.verificare.blocaje[0].mesaj).toContain('fără drept de export')
  })
})

describe('butonul (§24): complet = drept de export; cu lipsuri = doar MP, bifă + motiv', () => {
  it('complet', () => {
    const e = evalueaza()
    expect(stareButonExport({ evaluare: e, drept: { export: true, scriere: false } })).toMatchObject({ activ: true, incomplet: false })
    expect(stareButonExport({ evaluare: e, drept: { export: false } })).toMatchObject({ activ: false })
  })
  it('cu lipsuri deblocabile', () => {
    const e = evalueaza({ coordonate: COORD.slice(1) })
    expect(stareButonExport({ evaluare: e, drept: { export: true, scriere: false }, bifa: true, motiv: 'motiv lung' })).toMatchObject({ activ: false, incomplet: true })
    expect(stareButonExport({ evaluare: e, drept: { scriere: true }, bifa: false, motiv: 'motiv lung' })).toMatchObject({ activ: false })
    expect(stareButonExport({ evaluare: e, drept: { scriere: true }, bifa: true, motiv: 'abc' })).toMatchObject({ activ: false })
    expect(stareButonExport({ evaluare: e, drept: { scriere: true }, bifa: true, motiv: 'coordonate în lucru' })).toMatchObject({ activ: true, incomplet: true })
  })
  it('blocaj fără deblocare: oprit pentru oricine', () => {
    const tevi = [...TEVI_P1.slice(0, 2), rand(103, 3, 'TD5', 'E3', 30)]
    const e = evalueaza({ pachete: [{ ...P1, tevi }, { ...P2, tevi: TEVI_P2 }] })
    expect(stareButonExport({ evaluare: e, drept: { scriere: true, export: true }, bifa: true, motiv: 'orice motiv' })).toMatchObject({ activ: false })
  })
})

describe('„export depășit” (R6)', () => {
  const f0 = evalueaza().fotografie
  it('aceeași fotografie = la zi', () => {
    expect(diferenteFotografieInventar(f0, evalueaza().fotografie)).toEqual([])
  })
  it('coordonate noi, clase schimbate, alt pachet schimbat = diferențe', () => {
    const f1 = evalueaza({ coordonate: [...COORD, { id: 905, cheie: 'T10S4', x: 1, y: 2, z: 3 }] }).fotografie
    expect(diferenteFotografieInventar(f0, f1).join(' ')).toContain('1 poziții noi')
    const f2 = evalueaza({ clase: { ...CLASE, sursa: { id: 7, versiune: 3 } } }).fotografie
    expect(diferenteFotografieInventar(f0, f2)).toEqual(['Clasele de locație ale tronsonului s-au schimbat după export.'])
    const f3 = evalueaza({ amprente: { 21: A('a'), 22: A('d') } }).fotografie
    expect(diferenteFotografieInventar(f0, f3, { 22: 'DOC-B' })).toEqual(['Pachetul DOC-B sau rândurile lui s-au schimbat după export.'])
  })
  it('alegerea clasei la graniță (și lipsa ei) intră în comparație: altă celulă în Excel = export depășit (Jakarinos #1251 r1 P2)', () => {
    const clase = { sursa: { id: 7, versiune: 2 }, intervale: [{ km_de: 0, km_pana: 20, clasa: '1' }, { km_de: 20, km_pana: 100, clasa: '2' }] }
    const cu1 = evalueaza({ clase }, { '10|1|#SA': '1' }).fotografie
    const cu2 = evalueaza({ clase }, { '10|1|#SA': '2' }).fotografie
    const fara = evalueaza({ clase }).fotografie
    // sursa independentă: celula „clasă” a lui SA1 în rândurile Excel diferă între cele trei evaluări
    const clasaSA1 = al => evalueaza({ clase }, al).randuri.find(r => r.nrSudura === 'T10 SA1').clasaLocatie
    expect([clasaSA1({ '10|1|#SA': '1' }), clasaSA1({ '10|1|#SA': '2' }), clasaSA1({})]).toEqual(['1', '2', null])
    expect(diferenteFotografieInventar(cu1, cu2)).toEqual([expect.stringMatching(/^Clasa aleasă la graniță s-a schimbat: .*SA1.*\(1 → 2\)\.$/)])
    expect(diferenteFotografieInventar(cu1, fara)).toEqual([expect.stringContaining('(1 → fără alegere)')])
    expect(diferenteFotografieInventar(fara, cu2)).toEqual([expect.stringContaining('(fără alegere → 2)')])
    // aceeași alegere = la zi
    expect(diferenteFotografieInventar(cu1, evalueaza({ clase }, { '10|1|#SA': '1' }).fotografie)).toEqual([])
    expect(diferenteFotografieInventar(fara, evalueaza({ clase }).fotografie)).toEqual([])
  })
  it('fotografie veche fără sursele inventarului / curentă necunoscută = diferență explicită (L18)', () => {
    const { coordonate, ...fara } = f0
    void coordonate
    expect(diferenteFotografieInventar(fara, f0)).toEqual(['Fotografia exportului anterior nu are sursele inventarului (coordonate, clase, pachete).'])
    expect(diferenteFotografieInventar(f0, null)).toHaveLength(1)
  })
})

describe('mărunte', () => {
  it('cheile serverului → cheile ecranului (fără ghicit)', () => {
    expect(cheieEcranDinServer('T10S126', 'T10')).toBe('10|126|')
    expect(cheieEcranDinServer('T10S1#SA', 'T10')).toBe('10|1|#SA')
    expect(cheieEcranDinServer('T10S50A', 'T10')).toBe('10|50|A')
    expect(cheieEcranDinServer('T11S1', 'T10')).toBeNull()
    expect(cheieEcranDinServer('T10S1R', 'T10')).toBeNull()
    expect(cheieEcranDinServer('10|1|', 'T10')).toBeNull()
    expect(cheieEcranDinServer(null, 'T10')).toBeNull()
  })
  it('numele fișierului', () => {
    expect(numeExportInventar(P1)).toBe('DOC-A_rev0_Inventar.xlsx')
    expect(numeExportInventar({ cod_document_full: 'GTZ/12 00040', revizie: 2 }, { incomplet: true })).toBe('GTZ_12_00040_rev2_INCOMPLET_Inventar.xlsx')
    expect(numeExportInventar({ cod_document_full: 'X_00040_rev_1', revizie: 1 })).toBe('X_00040_rev_1_Inventar.xlsx')
  })
  it('stările pachetului, prefixul, documentul din istoric', () => {
    expect(STARI_PACHET_INVENTAR.filter(s => pachetPermiteInventar({ status: s }))).toEqual(['aprobat', 'lansat', 'finalizat'])
    expect(['draft', 'trimis_aprobare', 'respins', undefined].some(s => pachetPermiteInventar({ status: s }))).toBe(false)
    expect([prefixSuduraTronson('T10'), prefixSuduraTronson('TR10'), prefixSuduraTronson(' tr3')]).toEqual(['T', 'TR', 'TR'])
    expect(esteDocumentInventar({ tip_document: TIP_DOCUMENT_INVENTAR, observatii: `${OBSERVATII_INVENTAR}: 3 suduri` })).toBe(true)
    expect(esteDocumentInventar({ tip_document: 'altul', observatii: 'alt document' })).toBe(false)
    expect(esteDocumentInventar({ tip_document: 'centralizator', observatii: OBSERVATII_INVENTAR })).toBe(false)
  })
})
