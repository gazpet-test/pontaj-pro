// Logica ecranului Financiar → Contabilitate (src/contabExpertLogica.js): validarea încărcării, textul „nu include” din derogări (§6.3 / §9), caseta de control
// (venit ERP), marja pe proiect, blocantele / avertismentele / cererile de activare, drepturile. Așteptările sunt scrise de mână din spec. Fără date reale.
import { describe, it, expect } from 'vitest'
import { validaUpload, construiesteFormData, cheieCerere, explicaCod, textNuInclude, venitErp, categorii, marjaPeProiect, blocante, avertismente, cereriActivare, drepturi, lunaOptiuni, ultimaZi, lunaEticheta, stareAfisare, cheiePoateIesi, registruLaTrimitere, registruDupaRaspuns, registruLaMontare, registruAplicaRaspuns, CAP } from './contabExpertLogica.js'

const REZ = { ok: true, sigilat: true, legacy: false, varianta: 'final', perioada_de: '2026-10-01', perioada_pana: '2026-10-31', nealocat: 0, perechi_fara_derogare: 0, perimetru_confirmat: true, clasif_confirmata: true,
  total_cheltuiala: '4310.2500', derogari: [], raport_validare: { blocante: [], avertismente: [{ cod: 'fara_total_general' }, { cod: 'storno', nr: 1, suma: '-50.2500' }] },
  totaluri: [{ categorie: 'proiect:1', venit: '0.0000', cheltuiala: '1000.5000', nr: 1 }, { categorie: 'exclus', venit: '0.0000', cheltuiala: '210.0000', nr: 2 }, { categorie: 'finantare', venit: '0.0000', cheltuiala: '3000.0000', nr: 1 },
    { categorie: 'investitii', venit: '0.0000', cheltuiala: '150.0000', nr: 1 }, { categorie: 'proiect:2', venit: '0.0000', cheltuiala: '-50.2500', nr: 1 }], diff: null }

describe('încărcarea', () => {
  const f = { name: 'export.xlsx', size: 1000 }
  it('validă: intermediar cu „până la” în lună; final fără; refuzuri clare', () => {
    expect(validaUpload({ luna: '2026-10-01', varianta: 'intermediar', perioada_pana: '2026-10-22', fisier: f }).ok).toBe(true)
    expect(validaUpload({ luna: '2026-10-01', varianta: 'final', perioada_pana: '', fisier: f }).ok).toBe(true)
    expect(validaUpload({ luna: '2026-10-01', varianta: 'intermediar', perioada_pana: '2026-11-02', fisier: f }).erori).toContain('„date până la” trebuie să fie în luna aleasă')
    expect(validaUpload({ luna: '2026-10-05', varianta: 'final', fisier: f }).erori).toContain('alege luna')
    expect(validaUpload({ luna: '2026-10-01', varianta: 'final', fisier: { name: 'x.xls', size: 5 } }).erori[0]).toMatch(/xlsx/)
    expect(validaUpload({ luna: '2026-10-01', varianta: 'final', fisier: { name: 'x.xlsx', size: 11 * 1024 * 1024 } }).erori[0]).toMatch(/10 MB/)
    expect(validaUpload({ luna: '2026-10-01', varianta: 'final', fisier: null }).erori[0]).toMatch(/alege fișierul/)
  })
  it('FormData: câmpurile cerute de edge; perioada doar la intermediar; cheia e UUID', () => {
    class FD { constructor() { this.v = [] } append(k, v, n) { this.v.push([k, typeof v === 'object' ? 'FISIER:' + n : v]) } }
    const fd = construiesteFormData({ luna: '2026-10-01', varianta: 'final', perioada_pana: '2026-10-22', cerere_id: 'c', fisier: f }, FD)
    expect(fd.v).toEqual([['luna', '2026-10-01'], ['varianta', 'final'], ['cerere_id', 'c'], ['fisier', 'FISIER:export.xlsx']])
    expect(construiesteFormData({ luna: '2026-10-01', varianta: 'intermediar', perioada_pana: '2026-10-22', cerere_id: 'c', fisier: f }, FD).v.map(x => x[0])).toContain('perioada_pana')
    expect(cheieCerere()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
  it('lunile: prima zi, descrescător; ultima zi a lunii; eticheta', () => {
    const o = lunaOptiuni(3, new Date(2026, 11, 6))
    expect(o.map(x => x.value)).toEqual(['2026-12-01', '2026-11-01', '2026-10-01']); expect(o[0].label).toBe('decembrie 2026')
    expect(ultimaZi('2026-02-01')).toBe('2026-02-28'); expect(ultimaZi('2028-02-01')).toBe('2028-02-29'); expect(lunaEticheta('2026-07-01')).toBe('iulie 2026')
  })
})

describe('textul „nu include” se regenerează din efectele reale ale derogărilor', () => {
  it('implicit: salarii, diurne, utilaje, centrale, finanțare, investiții', () => {
    const t = textNuInclude(REZ)
    expect(t.nu).toEqual(['salarii (Salarii)', 'diurne (Diurne)', 'costul utilajelor proprii (pontaj utilaje)', 'cheltuieli centrale (sediu, achiziții)', 'finanțare (rate leasing)', 'investiții']); expect(t.da).toEqual([])
  })
  it('625 / trateaza_cost: diurnele dispar din „nu include” și apar la „include”; investitii_cont confirmat exclus se spune', () => {
    const t = textNuInclude({ ...REZ, derogari: [{ familie: '625_fara_partener', tratament: 'trateaza_cost' }, { familie: 'investitii_cont', tratament: 'confirma_exclus' }, { familie: 'cont_de_clarificat', tratament: 'reclasifica', clasa_noua: 'cost' }] })
    expect(t.nu).not.toContain('diurne (Diurne)'); expect(t.da[0]).toMatch(/diurne .* tratate ca cost — derogare owner/); expect(t.nu.some(x => /INVESTITII, confirmate exclus/.test(x))).toBe(true); expect(t.da.some(x => /reclasificate ca cost/.test(x))).toBe(true)
  })
})

describe('caseta de control și marja', () => {
  const F = [{ data: '2026-10-05', status: 'emisa', valoare_neta: '1000.00', proiect_id: 1 }, { data: '2026-10-07', status: 'trimisa', valoare_neta: '-200.5', proiect_id: 1 }, { data: '2026-10-09', status: 'emisa', valoare_neta: 300, proiect_id: null },
    { data: '2026-10-25', status: 'emisa', valoare_neta: 999, proiect_id: 2 }, { data: '2026-10-10', status: 'anulata', valoare_neta: 50, proiect_id: 1 }, { data: '2026-09-30', status: 'emisa', valoare_neta: 50, proiect_id: 1 }]
  it('venit ERP: doar emisa / trimisa, în perioadă, negative incluse, fără proiect separat', () => {
    const v = venitErp(F, '2026-10-01', '2026-10-22')
    expect(v.total).toBeCloseTo(1099.5, 6); expect(v.faraProiect).toBe(300); expect(v.peProiect.get(1)).toBeCloseTo(799.5, 6); expect(v.peProiect.has(2)).toBe(false); expect(v.nr).toBe(3); expect(v.reconciliereIncompleta).toBe(true)
    expect(venitErp(F, '2026-10-01', '2026-10-31').total).toBeCloseTo(2098.5, 6)
    expect(venitErp([], '2026-10-01', '2026-10-31')).toMatchObject({ total: 0, faraProiect: 0, nr: 0, reconciliereIncompleta: false })
  })
  it('categoriile: etichete, Σ exact pe text (4 zecimale), storno, identitatea cu totalul importului', () => {
    const c = categorii(REZ)
    expect(c.randuri.find(r => r.categorie === 'proiect:1')).toMatchObject({ tip: 'proiect', proiectId: 1, eticheta: 'Proiect #1', cheltuiala: 1000.5 })
    expect(c.randuri.find(r => r.categorie === 'exclus').eticheta).toMatch(/^Exclus/); expect(c.totalChelt).toBe('4310.2500'); expect(c.totalVenit).toBe('0.0000'); expect(c.storno).toBe(-50.25); expect(c.identitateExacta).toBe(true); expect(c.rotunjireAfisare).toBe(0)
    expect(categorii({ ...REZ, total_cheltuiala: '4310.2600' }).identitateExacta).toBe(false)
    expect(categorii({ totaluri: [{ categorie: 'a', venit: '0', cheltuiala: '0.0040' }, { categorie: 'b', venit: '0', cheltuiala: '0.0040' }] }).rotunjireAfisare).toBe(0.01)
  })
  it('marja pe proiect = venit ERP − cheltuieli proiect:<id>, inclusiv proiecte doar cu venit sau doar cu cheltuială', () => {
    const m = marjaPeProiect(REZ, venitErp(F, '2026-10-01', '2026-10-31'))
    expect(m.find(x => x.proiectId === 1)).toMatchObject({ venit: 799.5, cheltuiala: 1000.5, marja: -201 })
    expect(m.find(x => x.proiectId === 2)).toMatchObject({ venit: 999, cheltuiala: -50.25, marja: 1049.25 })
    expect(m[0].proiectId).toBe(2)
  })
})

describe('blocante, avertismente, cererile de activare, coduri', () => {
  it('final: nealocat, D6, D1, perechile; intermediar: fără D1 / perechi; legacy: nimic', () => {
    expect(blocante(REZ)).toEqual([])
    expect(blocante({ ...REZ, nealocat: 2, perimetru_confirmat: false, clasif_confirmata: false, perechi_fara_derogare: 3, raport_validare: { blocante: [{ cod: 'contract_nemapat', nr: 2 }, { cod: 'fara_documente_in_luna', mesaj: 'niciun document in luna declarata' }] } }))
      .toEqual(['2 linii pe contracte nemapate (nederogabil — mapează contractele, apoi „Revizie din fișier”)', 'niciun document in luna declarata', 'perimetrul (D6) neconfirmat', 'matricea conturilor (D1) neconfirmată pe hash-ul acestui import', '3 perechi (linie, regulă) fără derogare — doar owner-ul derogă'])
    expect(blocante({ ...REZ, varianta: 'intermediar', clasif_confirmata: false, perechi_fara_derogare: 3 })).toEqual([])
    expect(blocante({ ok: true, legacy: true, sigilat: false })).toEqual([])
  })
  it('avertismentele cu număr și sumă; cererile: regresie / motiv revizie / ierarhie', () => {
    expect(avertismente(REZ)).toEqual(['fișierul nu are total general (sumă de control externă) — totalul se confirmă prin activare', 'linii storno (sume negative) (1) — -50,25 lei'])
    expect(cereriActivare({ ...REZ, varianta: 'intermediar', perioada_pana: '2026-10-15', diff: { activ_varianta: 'intermediar', activ_perioada_pana: '2026-10-22' } })).toEqual({ regresie: true, motivRevizie: false, ierarhie: false })
    expect(cereriActivare({ ...REZ, varianta: 'final', diff: { activ_varianta: 'legacy', activ_perioada_pana: '2026-10-31' } })).toEqual({ regresie: false, motivRevizie: true, ierarhie: false })
    expect(cereriActivare({ ...REZ, varianta: 'intermediar', perioada_pana: '2026-10-31', diff: { activ_varianta: 'final', activ_perioada_pana: '2026-10-31' } })).toEqual({ regresie: false, motivRevizie: false, ierarhie: true })
    expect(cereriActivare(REZ)).toEqual({ regresie: false, motivRevizie: false, ierarhie: false })
  })
  it('codurile: cunoscute → text pentru om; necunoscute nu dispar', () => {
    expect(explicaCod('CONFLICT_STALE')).toMatch(/nu mai e actual/); expect(explicaCod('necunoscut')).toMatch(/Nimic nu s-a pierdut/); expect(explicaCod('XYZ', 'detaliu')).toBe('Refuz: XYZ (detaliu)'); expect(explicaCod(undefined)).toBe('Refuz: ?')
    expect(stareAfisare('propus').eticheta).toMatch(/așteaptă activare/); expect(stareAfisare('ciudat')).toEqual({ eticheta: 'ciudat', culoare: 'dim' })
  })
  it('cheia intenției de preluare iese DOAR la stare terminală dovedită (L04 / L05, mail r2 P1.1)', () => {
    expect(cheiePoateIesi({ status: 200, body: { ok: true, cod: 'propus', import_id: 7 } })).toBe(true)
    expect(cheiePoateIesi({ status: 200, body: { ok: true, cod: 'existent', import_id: 7, stare: 'propus' } })).toBe(true)
    expect(cheiePoateIesi({ status: 200, body: { ok: true, cod: 'existent', import_id: 7, stare: 'procesare' } })).toBe(false)   // creat, dar neterminat
    expect(cheiePoateIesi({ status: 422, body: { ok: false, cod: 'INVALID', import_id: 7 } })).toBe(true)
    expect(cheiePoateIesi({ status: 422, body: { ok: false, cod: 'mesaj_nepotrivit' } })).toBe(true)                             // refuz înaintea creării
    expect(cheiePoateIesi({ status: 409, body: { ok: false, cod: 'FISIER_DUPLICAT' } })).toBe(true)
    expect(cheiePoateIesi({ status: 409, body: { ok: false, cod: 'FLUX_INACTIV', import_id: 7 } })).toBe(false)                  // poarta închisă DUPĂ creare: importul e în procesare
    expect(cheiePoateIesi({ status: 403, body: { ok: false, cod: 'DREPT_LIPSA', import_id: 7 } })).toBe(false)
    expect(cheiePoateIesi({ status: 401, body: { ok: false, cod: 'neautentificat' } }, true)).toBe(false)                         // 401 după un necunoscut anterior: importul poate exista
    expect(cheiePoateIesi({ status: 401, body: { ok: false, cod: 'neautentificat' } }, false)).toBe(true)
    expect(cheiePoateIesi({ status: 503, body: { ok: false, cod: 'necunoscut' } })).toBe(false); expect(cheiePoateIesi({ status: 0, body: { ok: false, cod: 'necunoscut' } })).toBe(false)
    expect(cheiePoateIesi({ status: 500, body: { ok: false, cod: 'creare_esuata' } })).toBe(false)
  })
  it('registrul intenției pe SECVENȚE (mail r3 P1): creat → 403 cu import_id → 401 = cheia RĂMÂNE; în zbor la remontare → necunoscut → 401 = rămâne; 401 curat = iese; propus = iese', () => {
    const CER = 'a0000000-0000-4000-8000-000000000001'
    const t0 = registruLaTrimitere(undefined, CER)
    expect(t0).toMatchObject({ cerere_id: CER, in_zbor: true })
    // 1) creat, apoi dreptul retras în timpul loturilor (403 cu import_id), apoi 401 la următoarea încercare
    const r1 = registruDupaRaspuns(t0, { status: 403, body: { ok: false, cod: 'DREPT_LIPSA', import_id: 7 } })
    expect(r1).toMatchObject({ cerere_id: CER, in_zbor: false, creat: true, import_id: 7 })
    const r2 = registruDupaRaspuns(registruLaTrimitere(r1, CER), { status: 401, body: { ok: false, cod: 'neautentificat' } })
    expect(r2).toMatchObject({ creat: true, import_id: 7, cerere_id: CER })   // dovada creării nu se pierde la un refuz înaintea creării
    expect(registruDupaRaspuns(registruLaTrimitere(r2, CER), { status: 422, body: { ok: false, cod: 'mesaj_nepotrivit' } })).not.toBeNull()
    expect(registruDupaRaspuns(registruLaTrimitere(r2, CER), { status: 200, body: { ok: true, cod: 'existent', import_id: 7, stare: 'propus' } })).toBeNull()   // continuat → sigilat → iese
    // 2) browser închis cu cererea în zbor → la montare devine necunoscut → 401 ulterior NU șterge
    const reg = registruLaMontare({ m1: registruLaTrimitere(undefined, CER), m2: { cerere_id: 'x', in_zbor: false } })
    expect(reg.m1).toMatchObject({ in_zbor: false, necunoscut: true }); expect(reg.m2).toEqual({ cerere_id: 'x', in_zbor: false })
    expect(registruDupaRaspuns(registruLaTrimitere(reg.m1, CER), { status: 401, body: { ok: false, cod: 'neautentificat' } })).toMatchObject({ necunoscut: true })
    // 3) 401 / FISIER_DUPLICAT pe o intrare curată (niciodată creat / necunoscut) → iese; propus → iese; necunoscut → rămâne cu steag
    expect(registruDupaRaspuns(registruLaTrimitere(undefined, CER), { status: 401, body: { ok: false, cod: 'neautentificat' } })).toBeNull()
    expect(registruDupaRaspuns(registruLaTrimitere(undefined, CER), { status: 409, body: { ok: false, cod: 'FISIER_DUPLICAT' } })).toBeNull()
    expect(registruDupaRaspuns(registruLaTrimitere(undefined, CER), { status: 200, body: { ok: true, cod: 'propus', import_id: 9 } })).toBeNull()
    const n = registruDupaRaspuns(registruLaTrimitere(undefined, CER), { status: 0, body: { ok: false, cod: 'necunoscut' } })
    expect(n).toMatchObject({ necunoscut: true, in_zbor: false })
    expect(registruDupaRaspuns(registruLaTrimitere(n, CER), { status: 403, body: { ok: false, cod: 'fara_drept_propune' } })).toMatchObject({ necunoscut: true })
    expect(registruDupaRaspuns(registruLaTrimitere(n, CER), { status: 200, body: { ok: true, cod: 'existent', import_id: 9, stare: 'procesare' } })).toMatchObject({ creat: true, import_id: 9 })
  })
  it('două file (mail r4 P1): răspunsul întârziat al tentativei A nu atinge intrarea tentativei B; răspunsul propriu se aplică', () => {
    const A = 'a0000000-0000-4000-8000-00000000000a', B = 'b0000000-0000-4000-8000-00000000000b'
    // fila 1 și fila 2 reiau A; fila 2 primește INVALID → cheia iese; fila 2 pornește B (în zbor, apoi creat)
    let reg = { m1: registruLaTrimitere(undefined, A) }
    reg = registruAplicaRaspuns(reg, 'm1', A, { status: 422, body: { ok: false, cod: 'INVALID', import_id: 5 } }).reg
    expect(reg.m1).toBeUndefined()
    reg = { ...reg, m1: registruLaTrimitere(undefined, B) }
    reg = registruAplicaRaspuns(reg, 'm1', B, { status: 503, body: { ok: false, cod: 'necunoscut' } }).reg   // B întreruptă după creare (rezultat nesigur)
    expect(reg.m1).toMatchObject({ cerere_id: B, necunoscut: true })
    // răspunsul întârziat pentru A ajunge în fila 1: NU are voie să șteargă B
    const tarziu = registruAplicaRaspuns(reg, 'm1', A, { status: 422, body: { ok: false, cod: 'INVALID', import_id: 5 } })
    expect(tarziu.aplicat).toBe(false); expect(tarziu.reg.m1).toMatchObject({ cerere_id: B, necunoscut: true })
    // și pe o intrare B în zbor (cazul reprodus în review): rămâne în zbor, neatinsă
    const inZbor = { m1: registruLaTrimitere(undefined, B) }
    expect(registruAplicaRaspuns(inZbor, 'm1', A, { status: 422, body: { ok: false, cod: 'INVALID' } }).reg.m1).toEqual(inZbor.m1)
    // alt mesaj / intrare lipsă: nimic de aplicat
    expect(registruAplicaRaspuns({}, 'm9', A, { status: 200, body: { ok: true, cod: 'propus' } })).toEqual({ reg: {}, aplicat: false })
  })
  it('două file montate, aceeași cerere A trimisă de ambele (mail r5 P1): refuzul retrimiterii înaintea creării NU șterge cheia cât prima cerere e încă în zbor', () => {
    const A = 'a0000000-0000-4000-8000-00000000000a'
    let reg = { m1: registruLaTrimitere(undefined, A) }                       // fila 1 trimite A (în zbor, fără răspuns încă)
    expect(reg.m1.necunoscut).toBe(false)
    reg = { m1: registruLaTrimitere(reg.m1, A) }                             // fila 2 reutilizează A cât fila 1 lucrează → incertitudine durabilă
    expect(reg.m1).toMatchObject({ cerere_id: A, in_zbor: true, necunoscut: true })
    const dupa403 = registruAplicaRaspuns(reg, 'm1', A, { status: 403, body: { ok: false, cod: 'fara_drept_propune' } })   // fila 2: drept retras, refuz înaintea creării
    expect(dupa403.aplicat).toBe(true); expect(dupa403.reg.m1).toMatchObject({ cerere_id: A, necunoscut: true })            // cheia RĂMÂNE
    const dupaTarziu = registruAplicaRaspuns(dupa403.reg, 'm1', A, { status: 503, body: { ok: false, cod: 'necunoscut' } }) // fila 1: răspuns pierdut → se aplică, cheia rămâne
    expect(dupaTarziu.aplicat).toBe(true); expect(dupaTarziu.reg.m1).toMatchObject({ cerere_id: A, necunoscut: true })
    expect(registruAplicaRaspuns(dupaTarziu.reg, 'm1', A, { status: 200, body: { ok: true, cod: 'existent', import_id: 7, stare: 'propus' } }).reg.m1).toBeUndefined()   // continuarea → terminal → iese
  })
  it('drepturile de afișare: owner = tot; cheia exactă admin / editor; viewer nu; salarii din steag', () => {
    expect(drepturi({ is_owner: true }, [])).toEqual({ owner: true, propune: true, activeaza: true, mapare: true, salarii: true })
    expect(drepturi({ is_owner: false, can_access_salarii: true }, [{ module: CAP.propune, access_level: 'editor' }, { module: CAP.activeaza, access_level: 'viewer' }])).toEqual({ owner: false, propune: true, activeaza: false, mapare: false, salarii: true })
    expect(drepturi(null, null).propune).toBe(false)
  })
})
