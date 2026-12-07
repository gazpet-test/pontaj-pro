import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import {
  slugFisier, numeInZip, calculeazaOrdine, clonarePozitii, pozitiiPentruUnitate, calculeazaBorderou,
  paginiBorderou, progres, grupeazaDocumente, paginiDinBytes, numeProba, esteProba, etichetaTronson, calculeazaMutare, pozitiiLipsa, cheiePozitieTemplate, dubluriPozitii,
  randuriPentruRpc, rezultatCompletare, imparteInLoturi, clasificaEroareCompletare, literalTextArray, LOT_COMPLETARE,
} from './ctcUtil.js'

const T = [
  { id: 1, categorie: 'Autorizații & avize', denumire_document: 'Autorizație de construire', ordine: 10, obligatoriu: true, repetabil: false },
  { id: 2, categorie: 'Certificate materiale + PVRC', denumire_document: 'Țeavă de linie', ordine: 410, obligatoriu: true, repetabil: false },
  { id: 3, categorie: 'PVLA lucrări ascunse', denumire_document: 'PVLA săpătură șanț', ordine: 620, obligatoriu: true, repetabil: true },
  { id: 4, categorie: 'Sudură', denumire_document: 'Tabel execuție suduri', ordine: 710, obligatoriu: true, repetabil: true },
  { id: 5, categorie: 'Probe presiune', denumire_document: 'PV probă de presiune', ordine: 820, obligatoriu: true, repetabil: true },
  { id: 6, categorie: 'Recepție', denumire_document: 'PV recepție', ordine: 930, obligatoriu: true, repetabil: false },
]

describe('slugFisier / numeInZip', () => {
  it('scoate diacriticele și caracterele nepermise', () => {
    expect(slugFisier('Țeavă — certificat 3.1 (lot 2)')).toBe('Teava_certificat_3.1_lot_2')
    expect(slugFisier('')).toBe('fisier')
  })
  it('numerotează cu 3 cifre și pune tronsonul', () => {
    expect(numeInZip(7, 'PVLA săpătură șanț', 'Mal drept')).toBe('007_Mal_drept_PVLA_sapatura_sant.pdf')
    expect(numeInZip(12, 'Autorizație', null)).toBe('012_Autorizatie.pdf')
    expect(numeInZip(3, 'PV probă', numeProba('etanșeitate'))).toBe('003_etanseitate_PV_proba.pdf')
  })
})

describe('pozitiiLipsa (popularea idempotentă a checklist-ului)', () => {
  const carte = { id: 7, tronsoane: ['Mal drept', 'Mal stâng', numeProba('rezistență')] }
  it('fără documente = toate pozițiile clonate; cu toate = nimic; cu un lot scris la jumătate = exact cele rămase (pe cheia template + unitate)', () => {
    const toate = clonarePozitii(T, carte.tronsoane, carte.id)
    expect(pozitiiLipsa(T, carte, [])).toEqual(toate)
    expect(pozitiiLipsa(T, carte, toate.map((r, i) => ({ ...r, id: i + 1 })))).toEqual([])
    const primele = toate.slice(0, 4).map((r, i) => ({ ...r, id: i + 1 }))
    const lipsa = pozitiiLipsa(T, carte, primele)
    expect(lipsa).toEqual(toate.slice(4))
    expect(lipsa.length).toBe(toate.length - 4)
  })
  it('pozițiile adăugate de mână (fără template_pozitie_id) nu acoperă poziții din template; o unitate nouă în carte = pozițiile ei repetabile lipsesc', () => {
    const toate = clonarePozitii(T, carte.tronsoane, carte.id).map((r, i) => ({ ...r, id: i + 1 }))
    expect(pozitiiLipsa(T, carte, [{ id: 99, carte_id: 7, categorie: 'Sudură', denumire_document: 'Tabel execuție suduri', tronson: 'Mal drept' }]).length).toBe(toate.length)
    const cuUnitate = { ...carte, tronsoane: [...carte.tronsoane, 'Subtraversare'] }
    expect(pozitiiLipsa(T, cuUnitate, toate).map(r => [r.template_pozitie_id, r.tronson])).toEqual([[3, 'Subtraversare'], [4, 'Subtraversare']])
    expect(cheiePozitieTemplate({ template_pozitie_id: 3, tronson: null })).toBe('3|'); expect(cheiePozitieTemplate({})).toBe(null)
  })
  it('dubluriPozitii: aceeași poziție din template pe aceeași unitate de două ori = dublură (raportată, cu rândurile după id); pozițiile de mână nu intră', () => {
    const toate = clonarePozitii(T, carte.tronsoane, carte.id).map((r, i) => ({ ...r, id: i + 1 }))
    expect(dubluriPozitii(toate)).toEqual([])
    const dublat = [...toate, { ...toate[3], id: 99 }, { ...toate[0], id: 98 }, { id: 97, carte_id: 7, categorie: 'X', denumire_document: 'de mână' }, { id: 96, carte_id: 7, categorie: 'X', denumire_document: 'de mână' }]
    const d = dubluriPozitii(dublat)
    expect(d.map(x => [x.cheie, x.randuri.map(r => r.id)])).toEqual([[cheiePozitieTemplate(toate[0]), [1, 98]], [cheiePozitieTemplate(toate[3]), [4, 99]]])
    expect(dubluriPozitii([])).toEqual([]); expect(dubluriPozitii(null)).toEqual([])
  })
})

describe('completarea checklist-ului prin RPC (fn_ctc_checklist_completeaza, migrarea 20270206a)', () => {
  const carte = { id: 7, tronsoane: ['Mal drept', numeProba('rezistență')] }
  it('rândurile cerute = EXACT cheile serverului (poziția din template, unitatea sau null, ordinea); conținutul rămâne la server', () => {
    const r = randuriPentruRpc(clonarePozitii(T, carte.tronsoane, carte.id))
    expect(r.length).toBe(clonarePozitii(T, carte.tronsoane, carte.id).length)
    expect(r.every(x => JSON.stringify(Object.keys(x).sort()) === JSON.stringify(['ordine', 'template_pozitie_id', 'tronson']))).toBe(true)
    expect(r[0]).toEqual({ template_pozitie_id: 1, tronson: null, ordine: 10000 })
    expect(r.find(x => x.template_pozitie_id === 3 && x.tronson === 'Mal drept').ordine).toBe(600020)
    expect(randuriPentruRpc(null)).toEqual([]); expect(randuriPentruRpc([{ template_pozitie_id: 2, ordine: 5 }])[0].tronson).toBe(null)
  })
  it('rezultatul: forma contractului (carte_id = cartea cerută, întregi ≥ 0, ids = inserate) → obiect; orice abatere = null (necunoscut, nu succes)', () => {
    const bun = { carte_id: 7, cerute: 3, inserate: 2, existente_template: 9, ids: [11, 12] }
    expect(rezultatCompletare(bun, 7)).toEqual({ carteId: 7, cerute: 3, inserate: 2, existente: 9, ids: [11, 12] })
    expect(rezultatCompletare(bun, '7')).not.toBeNull()
    expect(rezultatCompletare({ ...bun, inserate: 0, ids: [] }, 7).inserate).toBe(0)
    for (const rau of [null, undefined, [], 'ok', { ...bun, carte_id: 8 }, { ...bun, ids: [11] }, { ...bun, ids: [11, '12'] }, { ...bun, inserate: -1, ids: [] }, { ...bun, inserate: 1.5 },
      { ...bun, cerute: '3' }, (() => { const o = { ...bun }; delete o.existente_template; return o })(), (() => { const o = { ...bun }; delete o.ids; return o })()]) {
      expect(rezultatCompletare(rau, 7)).toBeNull()
    }
  })
  it('loturile: cel mult LOT_COMPLETARE rânduri pe apel (sub limita serverului de 5000); 26 poziții × 200 unități = 5200 rânduri → 6 loturi, nimic pierdut, ordinea păstrată', () => {
    const multe = Array.from({ length: 5200 }, (_, i) => ({ template_pozitie_id: 1 + (i % 26), tronson: 'U' + Math.floor(i / 26), ordine: i }))
    const loturi = imparteInLoturi(multe)
    expect(LOT_COMPLETARE).toBeLessThanOrEqual(5000)
    expect(loturi.length).toBe(Math.ceil(5200 / LOT_COMPLETARE))
    expect(loturi.every(l => l.length <= LOT_COMPLETARE)).toBe(true)
    expect(loturi.flat()).toEqual(multe)
    expect(imparteInLoturi([])).toEqual([]); expect(imparteInLoturi(null)).toEqual([]); expect(imparteInLoturi(multe.slice(0, 3), 2).map(l => l.length)).toEqual([2, 1])
    expect(imparteInLoturi(multe.slice(0, 3), 0).length).toBe(1)   // mărime invalidă → implicită
  })
  it('clasificarea erorii (L05): PGRST202 = neactiv; SQLSTATE determinist / PGRST3xx = definitiv (nimic scris); transport / 5xx / fără cod = necunoscut', () => {
    expect(clasificaEroareCompletare({ code: 'PGRST202' })).toBe('neactiv')
    for (const c of ['22023', '23505', '42501', 'P0001', 'CT409', 'PGRST301']) expect(clasificaEroareCompletare({ code: c })).toBe('definitiv')
    for (const e of [{ message: 'Failed to fetch' }, { code: '', message: '504' }, { code: 'PGRST500' }, { code: '57014' }, { code: '08006' }, null, undefined]) expect(clasificaEroareCompletare(e)).toBe('necunoscut')
  })
  it('literalul text[] pentru CAS pe unități: ghilimele + escape; lista goală = {}', () => {
    expect(literalTextArray([])).toBe('{}')
    expect(literalTextArray(['FOD', 'Mal drept'])).toBe('{"FOD","Mal drept"}')
    expect(literalTextArray(['a"b', 'c\\d', numeProba('etanșeitate')])).toBe('{"a\\"b","c\\\\d","Probă · etanșeitate"}')
  })
  // paritatea TEXTUALĂ cu migrarea 20270206a (în PR-BD; pe un checkout fără ea paritatea e SĂRITĂ VIZIBIL, nu trecută): numele RPC-ului și al vederii,
  // parametrii, cheile acceptate ale unui rând, cheile rezultatului pe care le citește clientul
  const F_MIG = new URL('../../supabase/migrations/20270206a_ctc_implicite_v2_checklist_unic.sql', import.meta.url)
  const cuMigrare = existsSync(F_MIG) ? it : it.skip
  cuMigrare(existsSync(F_MIG) ? 'paritatea cu migrarea 20270206a (textual)' : 'paritatea cu migrarea 20270206a — SĂRIT: migrarea nu e în checkout (e în PR-BD)', () => {
    const mig = readFileSync(F_MIG, 'utf8').replace(/\r/g, '')
    expect(mig).toContain('CREATE FUNCTION public.fn_ctc_checklist_completeaza(p_carte_id bigint, p_pozitii jsonb) RETURNS jsonb')
    expect(mig).toContain('CREATE VIEW public.v_ctc_config_implicite_active WITH (security_invoker = on) AS')
    // serverul cere EXACT cele 3 chei pe rând (orice altă cheie = 22023) și le validează pe cele trei
    expect(mig).toContain("(SELECT count(*) FROM jsonb_object_keys(v_el)) <> 3")
    // limita serverului pe apel (5000) ≥ lotul clientului
    const limita = Number(mig.match(/jsonb_array_length\(p_pozitii\) > (\d+)/)[1])
    expect(limita).toBe(5000); expect(LOT_COMPLETARE).toBeLessThanOrEqual(limita)
    for (const k of ['template_pozitie_id', 'tronson', 'ordine']) expect(mig).toContain(`(v_el ? '${k}')`)
    // rezultatul: cheile citite de client, în ordinea contractului
    expect(mig).toContain("RETURN jsonb_build_object('carte_id', v_c.id, 'cerute', jsonb_array_length(p_pozitii), 'inserate', v_n, 'existente_template', v_dupa, 'ids', to_jsonb(coalesce(v_ids, '{}'::bigint[])));")
    // conținutul vine din template (t.categorie / t.denumire_document / t.obligatoriu), nu din cerere
    expect(mig).toContain("SELECT v_c.id, t.id, x.tronson, t.categorie, t.denumire_document, x.ordine, t.obligatoriu, 'lipsa'")
  })
})

describe('proba vs tronson', () => {
  it('prefixul distinge probele', () => {
    expect(esteProba(numeProba('rezistență'))).toBe(true)
    expect(esteProba('FOD')).toBe(false)
    expect(etichetaTronson(numeProba('rezistență'))).toBe('rezistență')
    expect(etichetaTronson('FOD')).toBe('FOD')
  })
})

describe('clonarePozitii', () => {
  it('poziții generale o dată, repetabile pe tronson, probe pe probă', () => {
    const r = clonarePozitii(T, ['FOD', 'Mal drept', numeProba('rezistență'), numeProba('etanșeitate')], 9)
    expect(r.filter(x => x.tronson === null)).toHaveLength(3)           // 3 generale
    expect(r.filter(x => x.tronson === 'FOD')).toHaveLength(2)          // PVLA + tabel suduri
    expect(r.filter(x => x.tronson === 'Mal drept')).toHaveLength(2)
    expect(r.filter(x => esteProba(x.tronson))).toHaveLength(2)         // 1 poziție de probă × 2 probe
    expect(r.every(x => x.carte_id === 9 && x.status === 'lipsa')).toBe(true)
    expect(r).toHaveLength(9)
  })
  it('fără tronsoane: repetabilele apar o singură dată, cu tronson null', () => {
    const r = clonarePozitii(T, [], 1)
    expect(r).toHaveLength(6)
    expect(r.every(x => x.tronson === null)).toBe(true)
  })
  it('3 tronsoane + 3 probe pe template-ul cu 38 generale / 16 C / 4 D = 98 rânduri', () => {
    const t = []
    for (let i = 0; i < 38; i++) t.push({ id: i + 1, categorie: 'X', denumire_document: 'g' + i, ordine: 10 + i, obligatoriu: true, repetabil: false })
    for (let i = 0; i < 16; i++) t.push({ id: 100 + i, categorie: 'PVLA lucrări ascunse', denumire_document: 'c' + i, ordine: 610 + i, obligatoriu: true, repetabil: true })
    for (let i = 0; i < 4; i++) t.push({ id: 200 + i, categorie: 'Probe presiune', denumire_document: 'd' + i, ordine: 810 + i, obligatoriu: true, repetabil: true })
    const r = clonarePozitii(t, ['FOD', 'Mal drept', 'Mal stâng', numeProba('a'), numeProba('b'), numeProba('c')], 1)
    expect(r).toHaveLength(38 + 16 * 3 + 4 * 3)
  })
  it('ordinea grupează pe tronson în cadrul secțiunii, nu pe tip de document', () => {
    const r = clonarePozitii(T, ['FOD', 'Mal drept'], 1).sort((a, b) => a.ordine - b.ordine)
    const ex = r.filter(x => x.categorie === 'PVLA lucrări ascunse' || x.categorie === 'Sudură').map(x => `${x.tronson}:${x.denumire_document}`)
    expect(ex).toEqual([
      'FOD:PVLA săpătură șanț', 'FOD:Tabel execuție suduri',
      'Mal drept:PVLA săpătură șanț', 'Mal drept:Tabel execuție suduri',
    ])
    // generale înainte de execuție, recepția la final
    expect(r[0].denumire_document).toBe('Autorizație de construire')
    expect(r[r.length - 1].denumire_document).toBe('PV recepție')
  })
  it('calculeazaOrdine e monoton între secțiuni', () => {
    const a = calculeazaOrdine({ ordine: 410, repetabil: false }, 0)
    const c = calculeazaOrdine({ ordine: 750, repetabil: true }, 5)
    const d = calculeazaOrdine({ ordine: 810, repetabil: true }, 0)
    const e = calculeazaOrdine({ ordine: 930, repetabil: false }, 0)
    expect(a < c && c < d && d < e).toBe(true)
  })
})

describe('pozitiiPentruUnitate', () => {
  it('adaugă doar pozițiile potrivite tipului de unitate', () => {
    const tr = pozitiiPentruUnitate(T, 'Mal stâng', 2, 5)
    expect(tr.map(x => x.denumire_document).sort()).toEqual(['PVLA săpătură șanț', 'Tabel execuție suduri'])
    expect(tr.every(x => x.tronson === 'Mal stâng' && x.carte_id === 5)).toBe(true)
    const pr = pozitiiPentruUnitate(T, numeProba('etanșeitate'), 0, 5)
    expect(pr.map(x => x.denumire_document)).toEqual(['PV probă de presiune'])
  })
})

describe('calculeazaBorderou', () => {
  const d = (id, ordine, status, pagini, cale = 'p/' + id) => ({ id, ordine, status, nr_pagini: pagini, fisier_path: status === 'lipsa' || status === 'na' ? null : cale })
  it('paginare cumulată după borderou, doar poziții cu fișier', () => {
    const b = calculeazaBorderou([d(1, 20, 'incarcat', 3), d(2, 10, 'verificat', 2), d(3, 30, 'lipsa', null), d(4, 40, 'na', null), d(5, 50, 'incarcat', 5)], 2)
    expect(b.randuri.map(r => [r.nr, r.doc.id, r.start, r.end])).toEqual([[1, 2, 3, 4], [2, 1, 5, 7], [3, 5, 8, 12]])
    expect(b.totalPagini).toBe(12)
    expect(b.faraPagini).toBe(0)
  })
  it('poziție cu fișier dar fără pagini: apare, fără start/end, e numărată', () => {
    const b = calculeazaBorderou([d(1, 10, 'incarcat', null), d(2, 20, 'incarcat', 4)], 1)
    expect(b.randuri[0]).toMatchObject({ nr: 1, pagini: null, start: null, end: null })
    expect(b.randuri[1]).toMatchObject({ nr: 2, start: 2, end: 5 })
    expect(b.faraPagini).toBe(1)
  })
  it('pagini borderou', () => {
    expect(paginiBorderou(0)).toBe(1)
    expect(paginiBorderou(30)).toBe(1)
    expect(paginiBorderou(31)).toBe(2)
    expect(paginiBorderou(98)).toBe(4)
  })
})

describe('progres / grupeazaDocumente', () => {
  const docs = [
    { id: 1, ordine: 10, status: 'verificat', obligatoriu: true, nr_pagini: 2, fisier_path: 'a', tronson: null },
    { id: 2, ordine: 20, status: 'lipsa', obligatoriu: true, tronson: null },
    { id: 3, ordine: 30, status: 'na', obligatoriu: true, tronson: null },
    { id: 4, ordine: 610000, status: 'incarcat', obligatoriu: false, nr_pagini: 5, fisier_path: 'b', tronson: 'FOD' },
    { id: 5, ordine: 800000, status: 'lipsa', obligatoriu: true, tronson: numeProba('etanșeitate') },
  ]
  it('progres', () => {
    expect(progres(docs)).toEqual({ total: 5, aplicabile: 4, incarcate: 2, verificate: 1, obligatoriiLipsa: 2, pagini: 7 })
  })
  it('grupare: generale, tronsoane, probe', () => {
    const g = grupeazaDocumente(docs)
    expect(g.map(x => x.eticheta)).toEqual(['Documentație generală', '🔧 Tronson: FOD', '🧪 Probă: etanșeitate'])
  })
})

describe('paginiDinBytes', () => {
  const enc = (s) => new TextEncoder().encode(s)
  it('numără /Type /Page, nu /Pages', () => {
    const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 2/Kids[3 0 R 4 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R>>endobj\n4 0 obj<< /Type /Page /Parent 2 0 R>>endobj'
    expect(paginiDinBytes(enc(pdf))).toBe(2)
  })
  it('fallback pe /Count când paginile sunt în object streams', () => {
    expect(paginiDinBytes(enc('2 0 obj<</Type/Pages/Count 17/Kids[]>>endobj'))).toBe(17)
    expect(paginiDinBytes(enc('2 0 obj<</Count 9/Type/Pages>>endobj'))).toBe(9)
  })
  it('null când nu se poate determina', () => {
    expect(paginiDinBytes(enc('nimic util aici'))).toBeNull()
  })
  it('PDF mare (3 MB, ca o scanare): numără paginile, fără depășire de stivă', () => {
    const umplutura = 'x'.repeat(1 << 20)
    const pdf = `%PDF-1.4
${umplutura}3 0 obj<</Type/Page>>endobj
${umplutura}4 0 obj<</Type/Page>>endobj
${umplutura}5 0 obj<</Type /Page>>endobj`
    expect(paginiDinBytes(enc(pdf))).toBe(3)
  })
})

describe('calculeazaMutare', () => {
  const g = [{ id: 1, ordine: 10 }, { id: 2, ordine: 20 }, { id: 3, ordine: 30 }]
  it('schimbă între ele ordinea a două poziții vecine', () => {
    expect(calculeazaMutare(g, 2, -1)).toEqual([{ id: 2, ordine: 10 }, { id: 1, ordine: 20 }])
    expect(calculeazaMutare(g, 2, 1)).toEqual([{ id: 2, ordine: 30 }, { id: 3, ordine: 20 }])
  })
  it('nu mută peste capete', () => {
    expect(calculeazaMutare(g, 1, -1)).toEqual([])
    expect(calculeazaMutare(g, 3, 1)).toEqual([])
    expect(calculeazaMutare(g, 99, 1)).toEqual([])
  })
  it('ordine egală: depărtează cu 1, în direcția cerută', () => {
    const e = [{ id: 1, ordine: 50 }, { id: 2, ordine: 50 }]
    expect(calculeazaMutare(e, 2, -1)).toEqual([{ id: 2, ordine: 49 }])
    expect(calculeazaMutare(e, 1, 1)).toEqual([{ id: 1, ordine: 51 }])
  })
})
