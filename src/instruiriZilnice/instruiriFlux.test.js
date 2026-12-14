import { describe, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
import { genereazaSiConfirma } from './instruiriFlux'
import { amprentaPrezenta, textPrezenta } from './instruiriAmprenta'
import { incarcaContext, semnaturiZi, salveazaSetari, incarcaPdf, incarcaScan, urlPdf, numeSigur, MIGRARE_LIPSA } from './instruiriApi'
import { tabeleFalse } from './tabeleFalse'

const randuri = [
  { employee_id: 1, nume: 'SUDOR UNU', functie: 'SUDOR', meserie: '', tronson_cod: 'T1', echipa: 'A', prezent: true },
  { employee_id: 2, nume: 'MUNCITOR DOI', functie: 'MUNCITOR', meserie: '', tronson_cod: 'T1', echipa: 'A', prezent: true },
]
const proiect = { id: 7, nume: 'Lot 1 - Proba', site_id: 4 }
const setari = { cod_transgaz: '29-30-TGN-HSE-DOC-00001', isu_text: 'ISU X' }
// client fals: înregistrează ordinea apelurilor; rpc-urile pot fi făcute să pice
function client({ pica = null } = {}) {
  const calls = []
  return {
    calls,
    rpc: async (nume, args) => {
      calls.push(['rpc', nume, args])
      if (pica === nume) return { data: null, error: { message: 'pica ' + nume } }
      if (nume === 'fn_instruiri_rezerva_numere') return { data: [{ tip: 'permis_foc', tronson_cod: 'T1', echipa: null, numar_text: '86' }, { tip: 'pv_instruire', tronson_cod: 'T1', echipa: 'A', numar_text: '85A' }, { tip: 'utilaje', tronson_cod: null, echipa: null, numar_text: null }], error: null }
      return { data: 1, error: null }
    },
    storage: { from: b => ({ upload: async (p, blob, o) => { calls.push(['upload', b, p, o]); return { error: null } } }) },
  }
}
const baza = c => ({ citesteSemnaturi: async () => ({ 1: { activa: null, asteptare: null }, 2: { activa: null, asteptare: null } }), citestePrezenta: async () => randuri.map(r => ({ ...r, confirmata: true })), client: c, proiect, setari, data: '2026-12-14', ziId: 99, randuri, utilaje: [{ tip: 'Excavator', buc: 1 }], roluri: { sefSantier: 'S', mp: 'M', supraveghetor: 'V' } })

describe('confirmaZi pe o bază fără 20270225a', () => {
  it('funcția cu 3 argumente lipsește → mesaj propriu, nu „migrarea 20270223a”', async () => {
    const { confirmaZi } = await import('./instruiriApi')
    for (const error of [{ code: '42883', message: 'function public.fn_instruiri_confirma_zi(...) does not exist' }, { code: 'PGRST202', message: 'Could not find the function public.fn_instruiri_confirma_zi(p_amprenta, p_pdf_path, p_zi) in the schema cache' }]) {
      await expect(confirmaZi({ rpc: async () => ({ data: null, error }) }, 9, 'x.pdf', 'a'.repeat(64))).rejects.toThrow(/migrarea 20270225a/)
    }
    await expect(confirmaZi({ rpc: async () => ({ data: null, error: { code: '23514', message: 'prezenta s-a schimbat' } }) }, 9, 'x.pdf', 'a'.repeat(64))).rejects.toMatchObject({ message: 'prezenta s-a schimbat' })
  })
})

describe('amprenta prezenței (20270225a)', () => {
  it('aceeași valoare fixă ca în proba SQL (supabase/tests/20270225a_..._dryrun.sql)', async () => {
    expect(await amprentaPrezenta([{ employee_id: 9302, tronson_cod: 'T1', echipa: 'A', prezent: true }, { employee_id: 9303, tronson_cod: 'T2', echipa: '', prezent: true }]))
      .toBe('8f67dd249ac648c9646d8f489a0a7f1989285326e4dddbaf9d45d9a029bcc65f')
  })
  it('fără coliziuni: un singur rând cu separatori în tronson ≠ două rânduri; caractere non-ASCII numărate în octeți', async () => {
    const un = [{ employee_id: 1, tronson_cod: 'T|A\n2|T', echipa: 'A', prezent: true }]
    const doua = [{ employee_id: 1, tronson_cod: 'T', echipa: 'A', prezent: true }, { employee_id: 2, tronson_cod: 'T', echipa: 'A', prezent: true }]
    expect(textPrezenta(un)).not.toBe(textPrezenta(doua)); expect(await amprentaPrezenta(un)).not.toBe(await amprentaPrezenta(doua))
    expect(await amprentaPrezenta([{ employee_id: 1, tronson_cod: 'Ț1', echipa: '', prezent: true }])).not.toBe(await amprentaPrezenta([{ employee_id: 1, tronson_cod: 'Ț', echipa: '1', prezent: true }]))
    expect(textPrezenta([{ employee_id: 1, tronson_cod: 'Ț1', echipa: '', prezent: true }])).toBe('1:3:Ț1:0:')   // Ț = 2 octeți
  })
  it('doar cei prezenți, ordonați NUMERIC după angajat (nu text), tronson / echipă nule = gol; mulțimea goală = sha256 al șirului gol', async () => {
    const r = [{ employee_id: 10, tronson_cod: 'T1', echipa: null, prezent: true }, { employee_id: 9, tronson_cod: 'T2', echipa: 'B', prezent: true }, { employee_id: 5, tronson_cod: 'T9', echipa: 'C', prezent: false }]
    expect(textPrezenta(r)).toBe('9:2:T2:1:B\n10:2:T1:0:')
    expect(await amprentaPrezenta([])).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })
})

describe('semnaturiZi (răspuns validat)', () => {
  const cl = r => ({ functions: { invoke: async () => r } })
  const bun = { 1: { activa: null, asteptare: null }, 2: { activa: 'data:image/png;base64,AA', asteptare: { id: 3, imagine: 'data:image/png;base64,BB' } } }
  it('răspuns corect trece', async () => { expect(await semnaturiZi(cl({ data: { ok: true, semnaturi: bun }, error: null }), 9)).toEqual(bun) })
  it('intrări incomplete / greșite = eroare, nu absență', async () => {
    for (const semnaturi of [{ 1: { activa: '', asteptare: null } }, { 1: { activa: 'data:text/html;base64,AAAA', asteptare: null } }, { 1: { activa: null, asteptare: { id: 3, imagine: 'http://x/y.png' } } }, { 1: null }, { 1: {} }, { 1: { activa: null } }, { 1: { activa: 5, asteptare: null } }, { 1: { activa: null, asteptare: { id: 'x', imagine: 'a' } } }, { 1: { activa: null, asteptare: {} } }, { abc: { activa: null, asteptare: null } }, []]) {
      await expect(semnaturiZi(cl({ data: { ok: true, semnaturi }, error: null }), 9)).rejects.toThrow()
    }
    await expect(semnaturiZi(cl({ data: { ok: false, mesaj: 'x' }, error: null }), 9)).rejects.toThrow('x')
    await expect(semnaturiZi(cl({ data: null, error: { message: 'e' } }), 9)).rejects.toBeTruthy()
  })
})

describe('genereazaSiConfirma', () => {
  it('ordinea pașilor: prezență confirmată → documente → numere → PDF → încărcare → confirmare', async () => {
    const c = client(); const pdf = vi.fn(async pagini => { c.calls.push(['pdf', pagini.length]); return new Blob(['x']) })
    const path = await genereazaSiConfirma({ ...baza(c), pdf })
    expect(c.calls.map(x => x[1] && x[0] === 'rpc' ? x[1] : x[0])).toEqual(['rpc', 'rpc', 'rpc', 'pdf', 'upload', 'rpc'].map((t, i) => t === 'rpc' ? ['fn_instruiri_prezenta_seteaza', 'fn_instruiri_doc_seteaza', 'fn_instruiri_rezerva_numere', null, null, 'fn_instruiri_confirma_zi'][i] : t))
    expect(c.calls[0][2]).toMatchObject({ p_zi: 99, p_confirma: true })
    expect(c.calls[0][2].p_randuri).toHaveLength(2)
    expect(c.calls[1][2].p_docuri).toEqual([{ tip: 'permis_foc', tronson_cod: 'T1' }, { tip: 'pv_instruire', tronson_cod: 'T1', echipa: 'A' }, { tip: 'utilaje' }])
    expect(c.calls[3][1]).toBe(3)   // permis + PV + utilaje = 3 pagini
    expect(path).toMatch(/^7\/instruiri\/2026-12-14\/instruiri_2026-12-14_[a-z0-9]+\.pdf$/)
    expect(c.calls[5][2]).toEqual({ p_zi: 99, p_pdf_path: path, p_amprenta: 'd03ae9cbab4a7856bad5cf2548acf39c4958cb1dceb9ca4b71dbab3773adadd0' })   // sha256('1|T1|A\\n2|T1|A')
  })
  it('semnăturile ACTIVE ajung în pagini (PV + permis), cele în așteptare nu; ordinea: prezență → semnături → documente', async () => {
    const c = client(); const SEM = 'data:image/png;base64,AAAA'
    let pagini = null
    const pdf = async p => { pagini = p; return new Blob(['x']) }
    await genereazaSiConfirma({ ...baza(c), pdf, citesteSemnaturi: async () => ({ 1: { activa: SEM, asteptare: null }, 2: { activa: null, asteptare: { id: 5, imagine: 'data:image/png;base64,BBBB' } } }) })
    const html = JSON.stringify(pagini)
    expect(html).toContain(SEM); expect(html).not.toContain('BBBB')
    expect(c.calls.map(x => x[1])[0]).toBe('fn_instruiri_prezenta_seteaza')
  })
  it('răspuns care nu acoperă toate persoanele prezente → eroare (nu PDF fără semnături)', async () => {
    const c = client()
    await expect(genereazaSiConfirma({ ...baza(c), citesteSemnaturi: async () => ({ 1: { activa: null, asteptare: null } }) })).rejects.toThrow(/nu acoperă toate persoanele/)
    expect(c.calls.map(x => x[1])).toEqual(['fn_instruiri_prezenta_seteaza'])
  })
  it('eroare la citirea semnăturilor: se oprește înainte de documente / numere / PDF', async () => {
    const c = client()
    await expect(genereazaSiConfirma({ ...baza(c), citesteSemnaturi: async () => { throw new Error('semnături indisponibile') } })).rejects.toThrow('semnături indisponibile')
    expect(c.calls.map(x => x[1])).toEqual(['fn_instruiri_prezenta_seteaza'])
  })
  it('prezența schimbată în BD între generare și confirmare → eroare, dosarul NU se confirmă', async () => {
    const c = client()
    for (const bd of [randuri.slice(0, 1).map(r => ({ ...r, confirmata: true })), randuri.map(r => ({ ...r, confirmata: true, prezent: r.employee_id !== 2 })), randuri.map(r => ({ ...r, confirmata: false })), randuri.map(r => ({ ...r, confirmata: true, echipa: 'Z' })), [...randuri.map(r => ({ ...r, confirmata: true })), { employee_id: 77, tronson_cod: 'T1', echipa: 'A', prezent: true, confirmata: false }]]) {
      await expect(genereazaSiConfirma({ ...baza(c), pdf: async () => new Blob(['x']), citestePrezenta: async () => bd })).rejects.toThrow(/schimbată de altcineva/)
    }
    expect(c.calls.map(x => x[1]).filter(n => n === 'fn_instruiri_confirma_zi')).toEqual([])
  })
  it('validarea oprește totul înainte de orice scriere', async () => {
    const c = client()
    await expect(genereazaSiConfirma({ ...baza(c), randuri: [{ ...randuri[0], tronson_cod: '' }] })).rejects.toMatchObject({ validare: true })
    expect(c.calls).toEqual([])
  })
  it('o eroare după rezervare nu confirmă și nu încarcă; reluarea refolosește numerele (RPC idempotent)', async () => {
    const c = client()
    await expect(genereazaSiConfirma({ ...baza(c), pdf: async () => { throw new Error('PDF picat') } })).rejects.toThrow('PDF picat')
    expect(c.calls.some(x => x[1] === 'fn_instruiri_confirma_zi' || x[0] === 'upload')).toBe(false)
    expect(c.calls.filter(x => x[1] === 'fn_instruiri_rezerva_numere')).toHaveLength(1)
  })
  it('eroarea unui RPC se propagă și oprește fluxul', async () => {
    const c = client({ pica: 'fn_instruiri_doc_seteaza' })
    await expect(genereazaSiConfirma({ ...baza(c), pdf: async () => new Blob([]) })).rejects.toMatchObject({ message: 'pica fn_instruiri_doc_seteaza' })
    expect(c.calls.map(x => x[1])).toEqual(['fn_instruiri_prezenta_seteaza', 'fn_instruiri_doc_seteaza'])
  })
})

describe('api', () => {
  it('setările: update sau insert doar pe cele 4 câmpuri (fără contoare, fără proiect_id în SET)', async () => {
    const ap = []; let zero = false
    const c = { from: t => ({ update: v => ({ eq: (k, id) => ({ select: () => { ap.push(['update', t, v, k, id]); return Promise.resolve({ data: zero ? [] : [{ proiect_id: id }], error: null }) } }) }), insert: v => ({ select: () => { ap.push(['insert', t, v]); return Promise.resolve({ data: [{ proiect_id: v.proiect_id }], error: null }) } }) }) }
    await salveazaSetari(c, 7, true, { instruiri_active: true, cod_transgaz: ' 29-30 ', isu_text: '', supraveghetor_employee_id: 5, nr_permis: 99 })
    await salveazaSetari(c, 7, false, { instruiri_active: false })
    expect(ap[0]).toEqual(['update', 'instruiri_proiect_setari', { instruiri_active: true, supraveghetor_employee_id: 5, cod_transgaz: '29-30', isu_text: null }, 'proiect_id', 7])
    expect(ap[1][2]).toEqual({ proiect_id: 7, instruiri_active: false, supraveghetor_employee_id: null, cod_transgaz: null, isu_text: null })
  })
  it('„ajutat de” (după 20270224a): trimis cu id sau null când cheia e în obiect; netrimis când lipsește (înainte de migrare)', async () => {
    const ap = []
    const c = { from: t => ({ update: v => ({ eq: () => ({ select: () => { ap.push(v); return Promise.resolve({ data: [{ proiect_id: 7 }], error: null }) } }) }) }) }
    await salveazaSetari(c, 7, true, { instruiri_active: true, ajutor_permis_employee_id: 12 })
    await salveazaSetari(c, 7, true, { instruiri_active: true, ajutor_permis_employee_id: '' })
    await salveazaSetari(c, 7, true, { instruiri_active: true })
    expect(ap[0].ajutor_permis_employee_id).toBe(12)
    expect(ap[1]).toHaveProperty('ajutor_permis_employee_id', null)
    expect(ap[2]).not.toHaveProperty('ajutor_permis_employee_id')
  })
  it('setările: 0 rânduri actualizate = eroare, nu succes (filtrat de RLS / fără drept)', async () => {
    const mk = zero => ({ from: () => ({ update: () => ({ eq: () => ({ select: () => Promise.resolve({ data: zero ? [] : [{ proiect_id: 7 }], error: null }) }) }) }) })
    await expect(salveazaSetari(mk(true), 7, true, { instruiri_active: true })).rejects.toThrow(/nu s-au salvat/)
    await expect(salveazaSetari(mk(false), 7, true, { instruiri_active: true })).resolves.toHaveLength(1)
  })
  it('PDF-ul: cale nouă la fiecare generare, în bucketul și pe forma „<proiect>/…” cerute de politicile pe proiect, fără suprascriere', async () => {
    const ups = []; const bucketuri = []; const c = { storage: { from: b => { bucketuri.push(b); return { upload: async (p, b2, o) => { ups.push([p, o]); return { error: null } } } } } }
    const [a, b] = [await incarcaPdf(c, 7, '2026-12-14', new Blob(['x'])), await incarcaPdf(c, 7, '2026-12-14', new Blob(['x']))]
    expect(a).not.toBe(b); expect(a).toMatch(/^7\/instruiri\/2026-12-14\/instruiri_2026-12-14_[a-z0-9]+\.pdf$/)
    expect(ups.every(([, o]) => o.upsert === false)).toBe(true)
    expect(bucketuri.every(b => b === 'executie-contracte')).toBe(true)
  })
  it('între pagini: id repetat / mai mic decât ultimul = eroare; răspuns nul după o pagină = eroare (nu listă parțială)', async () => {
    const dePagini = pagini => { let i = 0; return { from: () => { const q = { select: () => q, eq: () => q, gt: () => q, order: () => q, limit: () => q, maybeSingle: () => Promise.resolve({ data: null, error: null }), then: (a, b) => Promise.resolve({ data: pagini[Math.min(i++, pagini.length - 1)], error: null }).then(a, b) }; return q } } }
    const rau = pagini => expect(incarcaContext(dePagini(pagini), { id: 7, site_id: 4 }, '2026-12-14')).rejects.toThrow(/fără id sau neordonat|formă necunoscută/)
    await rau([[{ id: 1, employee_id: 1 }, { id: 2, employee_id: 2 }], [{ id: 2, employee_id: 3 }]])    // repetat între pagini
    await rau([[{ id: 5, employee_id: 1 }], [{ id: 4, employee_id: 2 }]])                                // mai mic decât ultimul
    await rau([[{ id: 1, employee_id: 1 }], null])                                                       // răspuns nul după o pagină
    await rau([[{ id: 1, employee_id: 1 }], { id: 2 }])                                                  // formă invalidă
  })
  it('migrarea lipsă e recunoscută din mesajele PostgREST / Postgres', () => {
    for (const m of ['relation "instruiri_zi" does not exist', 'Could not find the function public.fn_instruiri_zi_deschide', '42P01']) expect(MIGRARE_LIPSA.test(m)).toBe(true)
    expect(MIGRARE_LIPSA.test('permission denied')).toBe(false)
  })
})

describe('incarcaContext', () => {
  // client fals pe tabel: întoarce rândurile configurate, ignoră filtrele (testul verifică asamblarea, nu SQL-ul)
  const T = {
    instruiri_proiect_setari: { maybe: { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', supraveghetor_employee_id: 3, ajutor_permis_employee_id: 12 } },
    executie_proiecte: { maybe: { id: 7, nume: 'Lot 1 - X', site_id: 4, mp_employee_id: 10, sef_santier_employee_id: 11 } },
    instruiri_zi: { maybe: null },
    instruiri_prezenta: [{ employee_id: 1, tronson_cod: 'T2', echipa: 'B', data: '2026-12-12' }, { employee_id: 1, tronson_cod: 'T1', echipa: '', data: '2026-12-11' }],
    pontaj_records: [{ employee_id: 1 }, { employee_id: 2 }],
    executie_tronsoane: [{ cod: 'T1', ordine: 1 }, { cod: 'T2', ordine: 2 }],
    employees: [{ id: 1, name: 'A', functie: 'SUDOR' }, { id: 2, name: 'B', functie: 'MUNCITOR' }, { id: 3, name: 'SUP', functie: '' }, { id: 10, name: 'MPN', functie: '' }, { id: 11, name: 'SEF', functie: '' }, { id: 12, name: 'AJUTOR', functie: '' }],
    executie_alocari_personal: [{ employee_id: 2, meserie: 'sudor', data_start: '2026-01-01', data_end: null }, { employee_id: 1, meserie: 'sofer', data_start: '2027-01-01', data_end: null }],
    logistica_alocari: [{ active_id: 5, data_start: '2026-01-01', data_end: null, data_finalizare: null }, { active_id: 6, data_start: '2026-01-01', data_end: '2026-06-01', data_finalizare: null }, { active_id: 7, data_start: '2026-01-01', data_end: null, data_finalizare: '2026-02-01' }, { active_id: 8, data_start: '2026-01-01', data_end: null, data_finalizare: '2026-12-20T10:00:00Z' }, { active_id: 9, data_start: '2026-01-01', data_end: null, data_finalizare: null }],
    logistica_active: [{ id: 5, categorie_id: 1, vandut: false }, { id: 8, categorie_id: 1, vandut: false }, { id: 9, categorie_id: 1, vandut: true, data_vanzare: '2026-12-20' }],
    logistica_categorii: [{ id: 1, tip: 'Excavator' }],
  }
  const fals = tabeleFalse(T)
  it('asamblează lista: ultima prezență per om, meserii active, utilaje alocate în perioadă, roluri', async () => {
    const c = await incarcaContext(fals, { id: 7, site_id: 4 }, '2026-12-14')   // rândul din view nu are responsabilii: se completează din tabel
    expect(c.proiect).toMatchObject({ id: 7, nume: 'Lot 1 - X', mp_employee_id: 10 })
    expect(c.ultimaPrezenta[1]).toEqual({ tronson_cod: 'T2', echipa: 'B' })   // cea mai recentă (primul rând, ordinea descrescătoare)
    expect(c.meserii).toEqual({ 2: 'sudor' })                                  // alocarea viitoare a lui 1 nu se ia
    expect(c.utilaje).toEqual([{ tip: 'Excavator', buc: 1 }, { tip: 'Excavator', buc: 1 }, { tip: 'Excavator', buc: 1 }])   // 5 + 8 (finalizat DUPĂ 14.12) + 9 (vândut DUPĂ 14.12); 6 a expirat, 7 era finalizat înainte
    expect(c.roluri).toEqual({ mp: 'MPN', sefSantier: 'SEF', supraveghetor: 'SUP', ajutor: 'AJUTOR' })
    expect(c.tronsoane).toEqual(['T1', 'T2'])
    expect(c.angajati[1]).toEqual({ nume: 'A', functie: 'SUDOR' })
  })
  it('doar PREZENȚII la lucru: rândurile de pontaj cu cod de absență (CO, LL, CFP, IP, BO…) nu intră în listă; absenții zilei se întorc separat', async () => {
    const pont = [{ employee_id: 1, norma: null }, { employee_id: 2, norma: 'CO' }, { employee_id: 3, norma: 'LL' }, { employee_id: 10, norma: 'CFP' }, { employee_id: 11, norma: 'IP' }, { employee_id: 12, norma: '' }, { employee_id: 5, norma: 'BO' }]
    const c = await incarcaContext(tabeleFalse({ ...T, pontaj_records: pont }), { id: 7, site_id: 4 }, '2026-12-14')
    expect(c.pontatiAzi.map(r => r.employee_id).sort((a, b) => a - b)).toEqual([1, 12])   // norma NULL sau goală = prezent la lucru
    expect(c.absentiAzi.sort((a, b) => a - b)).toEqual([2, 3, 5, 10, 11])
    expect(c.pontatiAnterior.map(r => r.employee_id).sort((a, b) => a - b)).toEqual([1, 12])   // aceeași sursă fake și pentru ziua anterioară: absenții nu intră nici acolo
  })
  it('roluri externe: supraveghetorul / „ajutat de” pot fi persoane din hr_personal_extern (aceeași persoană, două roluri); numele vine din externi', async () => {
    const f = tabeleFalse({ ...T, instruiri_proiect_setari: { maybe: { proiect_id: 7, instruiri_active: true, supraveghetor_employee_id: null, ajutor_permis_employee_id: null, supraveghetor_extern_id: 31, ajutor_permis_extern_id: 31 } }, hr_personal_extern: [{ id: 31, nume: 'DUMITRESCU MARIUS' }] })
    const c = await incarcaContext(f, { id: 7, site_id: 4 }, '2026-12-14')
    expect(c.roluri).toMatchObject({ supraveghetor: 'DUMITRESCU MARIUS', ajutor: 'DUMITRESCU MARIUS' })
  })
  it('scanul: nume sigur (fără „..”), bucketul și forma căii pe proiect; URL-ul semnat folosește același bucket', async () => {
    expect(numeSigur('scan..pdf')).toBe('scan.pdf'); expect(numeSigur('../../x.pdf')).toBe('_._x.pdf'); expect(numeSigur('../../x.pdf')).not.toContain('..'); expect(numeSigur('...')).toBe('fisier'); expect(numeSigur('Șantier 1.pdf')).toBe('_antier_1.pdf')
    const ev = []
    const c = { storage: { from: b => ({ upload: async (p, f, o) => { ev.push(['up', b, p, o]); return { error: null } }, createSignedUrl: async (p, n) => { ev.push(['url', b, p, n]); return { data: { signedUrl: 'http://s' }, error: null } } }) },
      from: t => ({ insert: v => { ev.push(['insert', t, v]); return Promise.resolve({ data: null, error: null }) } }) }
    const path = await incarcaScan(c, 7, 99, '2026-12-14', { name: 'scan..pdf', type: 'application/pdf', size: 10 }, 'u1')
    expect(path).toMatch(/^7\/instruiri\/2026-12-14\/scan_\d+_scan\.pdf$/)
    expect(path).not.toContain('..')
    expect(ev[0].slice(0, 2)).toEqual(['up', 'executie-contracte'])
    expect(ev[1][2]).toMatchObject({ zi_id: 99, proiect_id: 7, fisier_path: path, uploadat_de: 'u1' })
    expect(ev[1][2]).not.toHaveProperty('uploadat_la')
    expect(await urlPdf(c, path)).toBe('http://s'); expect(ev[2].slice(0, 2)).toEqual(['url', 'executie-contracte'])
  })
  it('citire completă pe keyset: peste 1000 de rânduri și un server care taie pagina la 100 — nimic nu se pierde', async () => {
    const mare = Array.from({ length: 2300 }, (_, i) => ({ employee_id: i + 1 }))
    const cereri = []
    const c = tabeleFalse({ ...T, pontaj_records: mare, instruiri_zi: { maybe: null }, instruiri_proiect_setari: { maybe: null } }, { plafon: 100, cereri })
    const ctx = await incarcaContext(c, { id: 7, site_id: 4 }, '2026-12-14')
    expect(ctx.pontatiAzi).toHaveLength(2300)
    expect(cereri.filter(x => x.t === 'pontaj_records').every(x => x.gt != null || x === cereri.find(y => y.t === 'pontaj_records'))).toBe(true)
  })
  it('FIECARE id contează: lipsă la mijloc, neordonat în pagină, repetat în pagină sau id nenumeric = eroare (nu listă trunchiată)', async () => {
    for (const pagina of [[{ id: 1, employee_id: 1 }, { employee_id: 2 }, { id: 3, employee_id: 3 }], [{ id: 2, employee_id: 1 }, { id: 1, employee_id: 2 }, { id: 3, employee_id: 3 }], [{ id: 1, employee_id: 1 }, { id: 1, employee_id: 2 }], [{ id: 'x', employee_id: 1 }]]) {
      const c = { from: () => { const q = { select: () => q, eq: () => q, gt: () => q, order: () => q, limit: () => q, maybeSingle: () => Promise.resolve({ data: null, error: null }), then: (a, b) => Promise.resolve({ data: pagina, error: null }).then(a, b) }; return q } }
      await expect(incarcaContext(c, { id: 7, site_id: 4 }, '2026-12-14')).rejects.toThrow(/fără id sau neordonat/)
    }
  })
})
