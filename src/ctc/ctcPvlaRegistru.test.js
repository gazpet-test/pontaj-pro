// Testele logicii pure a filei „📝 PVLA” (CTC S4b). Așteptările sunt scrise de mână din contract (docs/ctc/S4_PVLA.md §2.4–§2.10, §9; semnăturile RPC-urilor
// din 20270205a), nu din codul testat. Și controlerul S4a parametrizat cu tabela de operații S4b (spațiul propriu al intențiilor).
import { describe, it, expect } from 'vitest'
import {
  PREFIX_PVLA_REG, optiuniRegistruPvlaValide, pasiEmitibili, formularCiornaDin, parseSectoare, localizareNereprezentata, CAMPURI_FORMULAR_CIORNA, payloadCiorna, parseSuduri, payloadVerifica,
  payloadAbandon, payloadPachetCreeaza, payloadPachetMembru, payloadPachetAbandon, payloadSemnatarExtern, payloadSemnatarRetrage, payloadSeriePornire, payloadSablonPropune, pasiSablon,
  pasiSablonVechi, payloadSablonDecide, pregatestePvuri, stareaSeriei, OPERATII_REG, argumenteOperatieReg, poateRetrimiteReg, jurnalNormalizatReg, mesajRefuzReg, numarAfisatPv,
} from './ctcPvlaRegistru.js'
import { creeazaControlerPvla, MESAJ_INCOMPLET, MESAJ_RECITIRE_ESUATA } from './ctcPvlaControler.js'
import { creeazaRegistruIntentii } from './ctcRegistru.js'
import { PREFIX_PVLA } from './ctcPvla.js'

// sablon_tranzitii = lista EXACTĂ din fn_ctc_pvla_registru_optiuni (20270205a), copiată de mână (sursa independentă a parității D12)
const OPT = {
  stari: ['ciorna', 'verificata', 'tiparita', 'abandonata'], origini: ['emis', 'restanta', 'import_istoric'], localizari: ['interval', 'punct', 'obiect', 'ca_in_document'],
  participari: ['a_participat', 'absent_sondaj', 'nu_se_aplica', 'necunoscut'], roluri_externe: ['diriginte', 'proiectant', 'isc'], pachet_stari: ['deschis', 'tiparit', 'abandonat'],
  sablon_stari: ['propus', 'aprobat_ctc_rte', 'aprobat', 'respins', 'inlocuit'], sablon_pasi: ['confirma_rte', 'aproba', 'respinge'], forme_canonice: { cifre_A: 'A' },
  sablon_tranzitii: ['propus>aprobat_ctc_rte', 'propus>respins', 'aprobat_ctc_rte>aprobat', 'aprobat_ctc_rte>respins', 'aprobat>inlocuit'],
  rubrici: ['nr', 'data', 'faza', 'identificare', 'proiect_nr', 'planse', 'dispozitie_nr', 'dispozitie_data', 'concluzii', 'se_poate_trece_la'],
  campuri_ciorna: ['unitate_id', 'lant', 'faza_cod', 'obiect', 'subtraversare_id', 'origine', 'data_planificata', 'data_inceput', 'data_sfarsit', 'localizare', 'cantitati', 'teava', 'planse',
    'dispozitie_santier', 'proiectant_participare', 'anunt', 'proiect_nr', 'observatii', 'semnatari_alesi', 'suduri', 'tip_corectie', 'dovada', 'motiv', 'interpretari_reconfirmate', 'texte_act'],
  teava_chei: ['dn', 'de_mm', 'grosimi_mm', 'marca', 'dn_tub'], maxime: { motiv: 500, dovada: 500, observatii: 2000, nume: 200, planse: 5, ancora: 150, fisier: 500, suduri: 2000 },
  operatii: ['ciorna_salveaza', 'verifica', 'tipareste'],
}
const FAZE = [{ id: 1, cod: 'LANSARE', volum: 'conducta', denumire: 'Lansarea conductei în șanț', istoric_doar: false }, { id: 2, cod: 'VECHE', volum: 'conducta', denumire: 'Fază istorică', istoric_doar: true },
  { id: 3, cod: 'CURATARE_SUDURI', volum: 'conducta', denumire: 'Curățarea sudurilor', istoric_doar: false }]
const LANTURI = [{ id: 10, lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta', ordine: 70 }, { id: 11, lant: 'fir_curent', faza_cod: 'VECHE', obiect: 'conducta', ordine: 10 },
  { id: 12, lant: 'fir_curent', faza_cod: 'CURATARE_SUDURI', obiect: 'conducta', ordine: 30 }]
const UNITATI = [{ id: 5, cod: 'T1', denumire: 'Tronsonul 1', volum: 'conducta' }, { id: 6, cod: 'T2', denumire: 'Tronsonul 2', volum: 'conducta' }]
const PASI = pasiEmitibili({ lanturi: LANTURI, faze: FAZE })
const F_OK = { unitate_id: '5', pas: 'fir_curent|LANSARE|conducta', data_inceput: '2026-05-14', data_sfarsit: '2026-05-14', sectoare: '1+180 – 1992', L_m: '812', N_suduri: '',
  dn: '600', de_mm: '610', dn_tub: '', grosimi_mm: '7,1; 8', marca: 'L360NE', planse: 'Schema T1\nProfil', proiect_nr: 'P-1/2026', proiectant_participare: 'nu_se_aplica', observatii: '', ctc_ales: '',
  suduri: '12 T1S9001\n13 T1S9002 1' }

describe('listele și pașii', () => {
  it('forma minimă a listelor din BD; pașii emitibili sar fazele doar istorice, în ordinea lanțului', () => {
    expect(optiuniRegistruPvlaValide(OPT)).toBe(true)
    expect(optiuniRegistruPvlaValide({ ...OPT, forme_canonice: {} })).toBe(false)
    expect(optiuniRegistruPvlaValide({ ...OPT, maxime: { motiv: 500 } })).toBe(false)
    expect(PASI.map(p => p.faza_cod)).toEqual(['CURATARE_SUDURI', 'LANSARE'])
    expect(PASI[1].cheie).toBe('fir_curent|LANSARE|conducta')
  })
})

describe('ciorna PV: formularul → p_date cu EXACT cheile pe care le gestionează formularul (subset al campuri_ciorna; cheia absentă = păstrată de server)', () => {
  it('creare: date = exact CAMPURI_FORMULAR_CIORNA (toate în campuri_ciorna), km în metri, numerele ca numere, sudurile parsate, semnatarii aleși goi', () => {
    const r = payloadCiorna(F_OK, { optiuni: OPT, carte: 7, pasi: PASI, unitati: UNITATI })
    expect(r.eroare).toBeUndefined()
    expect(r.payload.carte).toBe(7); expect(r.payload.pvla).toBe(null); expect(r.payload.versiune_citita).toBe(null)
    const d = r.payload.date
    expect(Object.keys(d).sort()).toEqual([...CAMPURI_FORMULAR_CIORNA].sort())
    expect(CAMPURI_FORMULAR_CIORNA.every(k => OPT.campuri_ciorna.includes(k))).toBe(true)
    expect(d).toMatchObject({ unitate_id: 5, lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta', data_inceput: '2026-05-14', data_sfarsit: '2026-05-14',
      localizare: { tip: 'interval', segmente: [{ de_la_m: 1180, pana_la_m: 1992 }] }, cantitati: { L_m: 812 }, teava: { dn: 600, de_mm: 610, grosimi_mm: [7.1, 8], marca: 'L360NE' },
      planse: ['Schema T1', 'Profil'], proiect_nr: 'P-1/2026', proiectant_participare: 'nu_se_aplica', observatii: null, semnatari_alesi: {},
      suduri: [{ sudura_id: 12, remediere: 0, identificator: 'T1S9001' }, { sudura_id: 13, remediere: 1, identificator: 'T1S9002' }] })
  })
  it('editare: pvla + versiunea citită (CAS); CTC-ul ales ca text (id-ul angajatului); sudurile goale = listă goală (le șterge), nu cheie lipsă', () => {
    const pv = { id: 40, versiune: 3, unitate_id: 6, lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta', localizare: { tip: 'interval', segmente: [{ de_la_m: 2000, pana_la_m: 2500 }] },
      cantitati: { L_m: 500 }, teava: { dn: 600, grosimi_mm: [7.1] }, planse: ['A'], proiectant_participare: 'a_participat', semnatari_alesi: { ctc: '9202' }, suduri: [{ sudura_id: 3, remediere: 0, identificator: 'X' }] }
    const f = formularCiornaDin(pv, { unitati: UNITATI, pasi: PASI })
    expect([f.unitate_id, f.pas, f.sectoare, f.L_m, f.dn, f.grosimi_mm, f.ctc_ales, f.suduri]).toEqual(['6', 'fir_curent|LANSARE|conducta', '2+000 – 2+500', '500', '600', '7,1', '9202', '3 X'])
    const r = payloadCiorna({ ...f, suduri: '' }, { optiuni: OPT, carte: 7, pv, pasi: PASI, unitati: UNITATI })
    expect(r.payload.pvla).toBe(40); expect(r.payload.versiune_citita).toBe(3)
    expect(r.payload.date.semnatari_alesi).toEqual({ ctc: '9202' }); expect(r.payload.date.suduri).toEqual([])
    expect(r.payload.date.teava).toEqual({ dn: 600, grosimi_mm: [7.1] })
  })
  it('editarea NU pierde conținut (L12): toate segmentele sectorului și dn_tub se întorc identic; un sector de alt tip (punct / obiect) se păstrează (cheia nu se trimite)', () => {
    const pv = { id: 41, versiune: 1, unitate_id: 5, lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta',
      localizare: { tip: 'interval', segmente: [{ de_la_m: 100, pana_la_m: 200 }, { de_la_m: 300, pana_la_m: 400 }] }, cantitati: {}, teava: { dn: 600, dn_tub: 800.5 }, proiectant_participare: 'necunoscut', semnatari_alesi: {} }
    const f = formularCiornaDin(pv, { unitati: UNITATI, pasi: PASI })
    expect(f.sectoare).toBe('0+100 – 0+200\n0+300 – 0+400'); expect(f.dn_tub).toBe('800,5')
    const r = payloadCiorna(f, { optiuni: OPT, carte: 7, pv, pasi: PASI, unitati: UNITATI })
    expect(r.payload.date.localizare).toEqual(pv.localizare); expect(r.payload.date.teava).toEqual({ dn: 600, dn_tub: 800.5 })
    expect(parseSectoare('1+000 – 1+200\n1+100 1+300').eroare).toMatch(/suprapune/)
    expect(parseSectoare('1+000 - 1+200\n1+200 – 1+500').segmente).toEqual([{ de_la_m: 1000, pana_la_m: 1200 }, { de_la_m: 1200, pana_la_m: 1500 }])
    const pct = { ...pv, id: 42, localizare: { tip: 'punct', km_m: 1500 } }
    expect(localizareNereprezentata(pct.localizare)).toEqual({ tip: 'punct', km_m: 1500 }); expect(localizareNereprezentata(pv.localizare)).toBe(null)
    const fp = formularCiornaDin(pct, { unitati: UNITATI, pasi: PASI })
    expect(fp.sectoare).toBe('')
    const rp = payloadCiorna(fp, { optiuni: OPT, carte: 7, pv: pct, pasi: PASI, unitati: UNITATI })
    expect(Object.prototype.hasOwnProperty.call(rp.payload.date, 'localizare')).toBe(false)
    expect(payloadCiorna({ ...fp, sectoare: '1+000 – 1+100' }, { optiuni: OPT, carte: 7, pv: pct, pasi: PASI, unitati: UNITATI }).payload.date.localizare).toEqual({ tip: 'interval', segmente: [{ de_la_m: 1000, pana_la_m: 1100 }] })
    // la un PV cu sector pe km, golirea sectoarelor = localizare NULL (ștearsă explicit), nu cheie lipsă
    expect(payloadCiorna({ ...f, sectoare: '' }, { optiuni: OPT, carte: 7, pv, pasi: PASI, unitati: UNITATI }).payload.date.localizare).toBe(null)
  })
  it('refuzuri (L17 / L13): km neînțeles, capetele inversate, lungime cu 3 zecimale, dată inversată, sudură neînțeleasă, dublură, planșe peste maxim, participare în afara listei', () => {
    const c = (f) => payloadCiorna({ ...F_OK, ...f }, { optiuni: OPT, carte: 7, pasi: PASI, unitati: UNITATI }).eroare
    expect(c({ sectoare: '1,2 km – 2' })).toMatch(/Sector neînțeles/)
    expect(c({ sectoare: '2+000 – 1+000' })).toMatch(/înaintea/)
    expect(c({ dn_tub: '800,123' })).toMatch(/zecimale/)
    expect(c({ L_m: '812,125' })).toMatch(/zecimale/)
    expect(c({ data_inceput: '2026-05-15', data_sfarsit: '2026-05-14' })).toMatch(/înaintea/)
    expect(c({ suduri: 'abc' })).toMatch(/neînțeleasă/)
    expect(c({ suduri: '12 A\n12 B' })).toMatch(/de două ori/)
    expect(c({ planse: 'a\nb\nc\nd\ne\nf' })).toMatch(/Cel mult 5/)
    expect(c({ proiectant_participare: 'da' })).toMatch(/participarea/)
    expect(c({ pas: 'fir_curent|VECHE|conducta' })).toMatch(/faza/)
    expect(c({ unitate_id: '99' })).toMatch(/unitatea/)
    expect(parseSuduri('1 A\n2 B\n3 C', 2).eroare).toMatch(/Cel mult 2/)
  })
})

describe('celelalte acțiuni: o singură formă a cererii', () => {
  it('verificarea / abandonul / pachetul / semnatarul extern / seria / șablonul', () => {
    expect(payloadVerifica({ id: 40, versiune: 2 }).payload).toEqual({ pvla: 40, versiune_citita: 2 })
    expect(payloadAbandon({ id: 40, versiune: 2 }, '', OPT).eroare).toMatch(/obligatoriu/)
    expect(payloadAbandon({ id: 40, versiune: 2 }, 'x', null).eroare).toMatch(/Listele/)
    // limita motivului = maxime.motiv din BD (L19), nu o constantă locală
    const OPT10 = { ...OPT, maxime: { ...OPT.maxime, motiv: 10 } }
    expect(payloadAbandon({ id: 40, versiune: 2 }, 'unsprezece!', OPT10).eroare).toMatch(/peste 10/)
    expect(payloadPachetAbandon({ id: 9, versiune: 1 }, 'unsprezece!', OPT10).eroare).toMatch(/peste 10/)
    expect(payloadSemnatarRetrage({ id: 3 }, 'unsprezece!', OPT10).eroare).toMatch(/peste 10/)
    expect(payloadSablonDecide({ id: 2, stare: 'propus' }, 'respinge', 'unsprezece!', OPT10).eroare).toMatch(/peste 10/)
    expect(payloadSemnatarRetrage({ id: 3 }, 'scurt', OPT).payload).toEqual({ semnatar: 3, motiv: 'scurt' })
    expect(payloadPachetCreeaza({ unitate_id: '5', data: '2026-05-15', localizare: ' km2–km4 ' }, 7, UNITATI).payload).toEqual({ carte: 7, unitate: 5, data: '2026-05-15', localizare: 'km2–km4' })
    expect(payloadPachetMembru({ id: 40, versiune: 1, unitate_id: 5 }, { id: 9, unitate_id: 6 }).eroare).toMatch(/altă unitate/)
    expect(payloadPachetMembru({ id: 40, versiune: 1, unitate_id: 5 }, null).payload).toEqual({ pvla: 40, versiune_citita: 1, pachet: null })
    const s = payloadSemnatarExtern({ rol: 'diriginte', volum: 'conducta', nume: ' DIRIGINTE UNU ', de_la: '2025-01-01', pana_la: '', motiv: 'contract' }, 7, OPT, ['conducta'])
    expect(s.payload).toEqual({ carte: 7, rol: 'diriginte', volum: 'conducta', nume: 'DIRIGINTE UNU', de_la: '2025-01-01', pana_la: null, motiv: 'contract' })
    expect(payloadSemnatarExtern({ rol: 'diriginte', volum: 'conducta', nume: 'FARAPRENUME', de_la: '2025-01-01', pana_la: '', motiv: 'x' }, 7, OPT, ['conducta']).eroare).toMatch(/prenumele/)
    const ist = [{ id: 3, volum: 'conducta', istorica: true, eticheta: 'A' }]
    expect(payloadSeriePornire({ serie_istorica: '3', ultimul_numar: '720', forma_canonica: 'cifre_A', motiv: 'ultimul PV la SL' }, 7, OPT, ist).payload)
      .toEqual({ carte: 7, volum: 'conducta', serie_istorica: 3, ultimul_numar: 720, forma_canonica: 'cifre_A', motiv: 'ultimul PV la SL' })
    expect(payloadSeriePornire({ serie_istorica: '3', ultimul_numar: '0', forma_canonica: 'cifre_A', motiv: 'x' }, 7, OPT, ist).eroare).toMatch(/pozitiv/)
    const sb = payloadSablonPropune({ fisier: 'v1.docx', sha256: 'A'.repeat(64), cu_proiectant: true, motiv: 'formularul' }, 7, OPT)
    expect(sb.payload).toEqual({ carte: 7, cale: 'sabloane/pvla/7/v1.docx', sha256: 'a'.repeat(64), cu_proiectant: true, motiv: 'formularul' })
    expect(payloadSablonPropune({ fisier: '../x.docx', sha256: 'a'.repeat(64), motiv: 'x' }, 7, OPT).eroare).toMatch(/Numele/)
    expect(payloadSablonDecide({ id: 2, stare: 'propus' }, 'confirma_rte', '', OPT).payload).toEqual({ sablon: 2, stare_citita: 'propus', pas: 'confirma_rte', motiv: null })
    expect(payloadSablonDecide({ id: 2, stare: 'propus' }, 'respinge', '', OPT).eroare).toMatch(/motivul/)
    expect(payloadSablonDecide({ id: 2, stare: 'propus' }, 'altceva', '', OPT).eroare).toMatch(/lista/)
  })
  it('pașii D12 pe șablon vin din sablon_tranzitii / sablon_pasi (BD) și coincid cu tabelul textelor S4a pe toate stările × rolurile (paritate L19)', () => {
    const ROLURI = [{}, { rte: true }, { mp: true }, { ctc: true }, { rte: true, mp: true }, { ctc: true, rte: true, mp: true }]
    for (const stare of OPT.sablon_stari) for (const r of ROLURI) expect(pasiSablon({ stare }, r, OPT)).toEqual(pasiSablonVechi({ stare }, r))
    expect(pasiSablon({ stare: 'propus' }, { rte: true }, OPT)).toEqual(['confirma_rte', 'respinge'])
    expect(pasiSablon({ stare: 'aprobat_ctc_rte' }, { mp: true }, OPT)).toEqual(['aproba', 'respinge'])
    // un pas scos din listele BD dispare din ecran, deși rolul l-ar permite (sursa unică)
    expect(pasiSablon({ stare: 'propus' }, { rte: true }, { ...OPT, sablon_tranzitii: ['propus>aprobat_ctc_rte', 'aprobat_ctc_rte>aprobat', 'aprobat>inlocuit'] })).toEqual(['confirma_rte'])
    expect(pasiSablon({ stare: 'propus' }, { rte: true }, null)).toEqual([])
  })
  it('valid(data, payload) pe fiecare operație: rândul / manifestul contractului, starea din lista permisă, id-ul / rezultatul cererii trimise; null / {} / câmpuri lipsă / stare străină = nevalid', () => {
    // [răspunsul bun, payload-ul cererii]
    const BUN = {
      ciorna_salveaza: [{ id: 42, versiune: 1, stare: 'ciorna' }, { carte: 7, pvla: null, versiune_citita: null, date: {} }],
      ciorna_abandoneaza: [{ id: 42, versiune: 2, stare: 'abandonata' }, { pvla: 42, versiune_citita: 1, motiv: 'x' }],
      verifica: [{ id: 42, versiune: 2, stare: 'verificata', amprenta: 'ab'.repeat(16) }, { pvla: 42, versiune_citita: 1 }],
      tipareste: [{ pvla_id: 42, document_id: 90, numar_afisat: '721A', campuri: {}, semnatari: {} }, { pvla: 42 }],
      pachet_creeaza: [{ id: 9, versiune: 1, stare: 'deschis' }, { carte: 7, unitate: 5, data: '2026-05-15', localizare: null }],
      pachet_membru: [{ id: 42, versiune: 2, stare: 'ciorna', pachet_id: 9 }, { pvla: 42, versiune_citita: 1, pachet: 9 }],
      pachet_tipareste: [{ pachet_id: 9, versiune: 2, pvuri: [{ pvla_id: 42, document_id: 90, numar_afisat: null, campuri: {}, semnatari: {} }] }, { pachet: 9 }],
      pachet_abandoneaza: [{ id: 9, versiune: 2, stare: 'abandonat' }, { pachet: 9, versiune_citita: 1, motiv: 'x' }],
      semnatar_extern_adauga: [{ id: 3, stare: 'activa' }, { carte: 7, rol: 'diriginte' }],
      semnatar_extern_retrage: [{ id: 3, stare: 'retrasa' }, { semnatar: 3, motiv: 'x' }],
      sablon_propune: [{ id: 2, versiune: 1, stare: 'propus' }, { carte: 7 }],
      sablon_decide: [{ id: 2, versiune: 2, stare: 'aprobat_ctc_rte' }, { sablon: 2, stare_citita: 'propus', pas: 'confirma_rte', motiv: null }],
      serie_pornire: [{ id: 1, ultimul_pe_hartie: 720, sufix_tiparit: 'A' }, { carte: 7, ultimul_numar: 720 }],
    }
    expect(Object.keys(BUN).sort()).toEqual(Object.keys(OPERATII_REG).sort())
    for (const [op, [d, p]] of Object.entries(BUN)) {
      expect([op, OPERATII_REG[op].valid(d, p)]).toEqual([op, true])
      expect([op, OPERATII_REG[op].valid(null, p)]).toEqual([op, false]); expect([op, OPERATII_REG[op].valid({}, p)]).toEqual([op, false])
      expect([op, OPERATII_REG[op].valid([], p)]).toEqual([op, false])
      if (Object.prototype.hasOwnProperty.call(d, 'stare')) expect([op, OPERATII_REG[op].valid({ ...d, stare: 'nonsense' }, p)]).toEqual([op, false])
    }
    // stare permisă dar NU cea cerută de pas; alt id decât cel cerut; manifest cu campuri listă; versiunea nu a crescut
    expect(OPERATII_REG.sablon_decide.valid({ id: 2, versiune: 2, stare: 'respins' }, BUN.sablon_decide[1])).toBe(false)
    expect(OPERATII_REG.sablon_decide.valid({ id: 2, versiune: 2, stare: 'aprobat_ctc_rte' }, { ...BUN.sablon_decide[1], pas: 'aproba' })).toBe(false)
    expect(OPERATII_REG.sablon_decide.valid({ id: 2, stare: 'aprobat_ctc_rte' }, BUN.sablon_decide[1])).toBe(false)
    expect(OPERATII_REG.sablon_decide.valid({ id: 3, versiune: 2, stare: 'aprobat_ctc_rte' }, BUN.sablon_decide[1])).toBe(false)
    expect(OPERATII_REG.pachet_membru.valid({ id: 42, versiune: 2, stare: 'ciorna', pachet_id: 8 }, BUN.pachet_membru[1])).toBe(false)
    expect(OPERATII_REG.pachet_membru.valid({ id: 42, versiune: 2, stare: 'ciorna', pachet_id: null }, { ...BUN.pachet_membru[1], pachet: null })).toBe(true)
    expect(OPERATII_REG.tipareste.valid({ pvla_id: 42, document_id: 90, numar_afisat: '721A', campuri: [], semnatari: {} }, { pvla: 42 })).toBe(false)
    expect(OPERATII_REG.tipareste.valid({ pvla_id: 43, document_id: 90, numar_afisat: '721A', campuri: {}, semnatari: {} }, { pvla: 42 })).toBe(false)
    expect(OPERATII_REG.ciorna_salveaza.valid({ id: 42, versiune: 1, stare: 'verificata' }, BUN.ciorna_salveaza[1])).toBe(false)
    expect(OPERATII_REG.ciorna_salveaza.valid({ id: 40, versiune: 3, stare: 'ciorna' }, { pvla: 40, versiune_citita: 3 })).toBe(false)
    expect(OPERATII_REG.ciorna_salveaza.valid({ id: 40, versiune: 4, stare: 'ciorna' }, { pvla: 40, versiune_citita: 3 })).toBe(true)
    expect(OPERATII_REG.verifica.valid({ id: 42, versiune: 2, stare: 'verificata', amprenta: 'nu-e-hex' }, BUN.verifica[1])).toBe(false)
    expect(OPERATII_REG.pachet_tipareste.valid({ pachet_id: 9, pvuri: [] }, { pachet: 9 })).toBe(false)
    expect(OPERATII_REG.serie_pornire.valid({ id: 1, ultimul_pe_hartie: 721, sufix_tiparit: 'A' }, BUN.serie_pornire[1])).toBe(false)
  })
  it('editarea păstrează cantitățile și semnatarii aleși pe care formularul nu îi reprezintă (nr_curbe, L_tub_m; sef_santier)', () => {
    const pv = { id: 44, versiune: 1, unitate_id: 5, lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta', localizare: null, cantitati: { L_m: 500, nr_curbe: 2, L_tub_m: 12.5 },
      teava: null, proiectant_participare: 'necunoscut', semnatari_alesi: { ctc: '9202', sef_santier: '9204' } }
    const f = formularCiornaDin(pv, { unitati: UNITATI, pasi: PASI })
    const r = payloadCiorna({ ...f, L_m: '510' }, { optiuni: OPT, carte: 7, pv, pasi: PASI, unitati: UNITATI })
    expect(r.payload.date.cantitati).toEqual({ nr_curbe: 2, L_tub_m: 12.5, L_m: 510 })
    expect(r.payload.date.semnatari_alesi).toEqual({ sef_santier: '9204', ctc: '9202' })
    const r2 = payloadCiorna({ ...f, L_m: '', ctc_ales: '' }, { optiuni: OPT, carte: 7, pv, pasi: PASI, unitati: UNITATI })
    expect(r2.payload.date.cantitati).toEqual({ nr_curbe: 2, L_tub_m: 12.5 })
    expect(r2.payload.date.semnatari_alesi).toEqual({ sef_santier: '9204' })
  })
  it('argumentele RPC-urilor = semnăturile din 20270205a (p_…), aceleași la retrimitere', () => {
    const i = (operatie, payload) => argumenteOperatieReg({ cheie: 'k', operatie, payload })
    expect(i('ciorna_salveaza', { carte: 7, pvla: null, versiune_citita: null, date: { a: 1 } })).toEqual({ p_cheie: 'k', p_carte: 7, p_pvla: null, p_versiune_citita: null, p_date: { a: 1 } })
    expect(i('verifica', { pvla: 40, versiune_citita: 2 })).toEqual({ p_cheie: 'k', p_pvla: 40, p_versiune_citita: 2 })
    expect(i('tipareste', { pvla: 40 })).toEqual({ p_cheie: 'k', p_pvla: 40 })
    expect(i('pachet_membru', { pvla: 40, versiune_citita: 1, pachet: 9 })).toEqual({ p_cheie: 'k', p_pvla: 40, p_versiune_citita: 1, p_pachet: 9 })
    expect(i('serie_pornire', { carte: 7, volum: 'conducta', serie_istorica: 3, ultimul_numar: 720, forma_canonica: 'cifre_A', motiv: 'm' }))
      .toEqual({ p_cheie: 'k', p_carte: 7, p_volum: 'conducta', p_serie_istorica: 3, p_ultimul_numar: 720, p_forma_canonica: 'cifre_A', p_motiv: 'm' })
    expect(Object.values(OPERATII_REG).map(o => o.rpc).every(n => /^fn_ctc_pvla_/.test(n))).toBe(true)
    expect(Object.keys(OPERATII_REG).length).toBe(13)
  })
  it('cine retrimite identic: verificarea și seria = CTC titular cu scriere; decizia pe șablon = RTE / MP / CTC; restul = scrierea CTC', () => {
    const r = (op, roluri, poateScrie = true) => poateRetrimiteReg(op, { poateScrie, roluri: { proiect: true, ...roluri }, cont: 'c' })
    expect(r('verifica', { ctc: true })).toBe(true); expect(r('verifica', { ctc: false })).toBe(false); expect(r('verifica', { ctc: true }, false)).toBe(false)
    expect(r('sablon_decide', { rte: true }, false)).toBe(true); expect(r('ciorna_salveaza', {})).toBe(true); expect(r('ciorna_salveaza', {}, false)).toBe(false)
    expect(poateRetrimiteReg('verifica', { poateScrie: true, roluri: { proiect: false, ctc: true }, cont: 'c' })).toBe(false)
  })
})

describe('vederea', () => {
  it('PV-urile: numărul afișat din manifest (scris de server), sudurile atașate, ordinea stare → data', () => {
    const pvuri = [{ id: 1, stare: 'tiparita', unitate_id: 5, faza_cod: 'LANSARE', data_sfarsit: '2026-05-14', manifest: { numar_afisat: '721A' } },
      { id: 2, stare: 'ciorna', unitate_id: 5, faza_cod: 'LANSARE', data_sfarsit: '2026-05-13' }, { id: 3, stare: 'ciorna', unitate_id: 6, faza_cod: 'LANSARE', data_sfarsit: '2026-05-15' }]
    const v = pregatestePvuri({ pvuri, suduri: [{ id: 9, pvla_id: 2, sudura_id: 13, remediere: 1, identificator: 'S2' }, { id: 8, pvla_id: 2, sudura_id: 12, remediere: 0, identificator: 'S1' }], unitati: UNITATI, faze: FAZE })
    expect(v.map(p => p.id)).toEqual([3, 2, 1])
    expect(v[1].suduri.map(s => s.identificator)).toEqual(['S1', 'S2'])
    expect(v[2].numar_afisat).toBe('721A'); expect(numarAfisatPv({ stare: 'ciorna' })).toBe('(fără număr încă)')
    expect(v[2].unitate.cod).toBe('T1'); expect(v[0].faza.denumire).toBe('Lansarea conductei în șanț')
  })
  it('seria: regula cărții + seria istorică + pornirea → ce se poate face', () => {
    const serii = [{ id: 3, volum: 'conducta', istorica: true, eticheta: 'A' }]
    expect(stareaSeriei({ reguli: [], serii, continuari: [] }).poatePorni).toBe(false)
    const s1 = stareaSeriei({ reguli: [{ stare: 'activa', serie_pvla: 'continua_serie_istorica' }], serii, continuari: [] })
    expect(s1.poatePorni).toBe(true); expect(s1.explicatie).toMatch(/pornește seria/)
    const s2 = stareaSeriei({ reguli: [{ stare: 'activa', serie_pvla: 'continua_serie_istorica' }], serii, continuari: [{ volum: 'conducta', ultimul_pe_hartie: 720, sufix_tiparit: 'A' }] })
    expect(s2.poatePorni).toBe(false); expect(s2.explicatie).toMatch(/721A/)
    expect(stareaSeriei({ reguli: [{ stare: 'activa', serie_pvla: 'serie_noua' }], serii, continuari: [] }).explicatie).toMatch(/de la 1/)
    expect(stareaSeriei({ reguli: [{ stare: 'activa', serie_pvla: 'continua_serie_istorica' }], serii: [], continuari: [] }).poatePorni).toBe(false)
  })
  it('jurnalul serverului → forma registrului comun; mesajele refuzurilor', () => {
    expect(jurnalNormalizatReg([{ cheie: 'k', operatie: 'import_promoveaza', creat_la: 't', rezultat: { id: 9, document_id: 5 } }])[0].rezultat_id).toBe(9)
    expect(jurnalNormalizatReg([{ cheie: 'k', operatie: 'verifica', creat_la: 't', rezultat: null }])[0].rezultat_id).toBe(null)
    // rezultat {} sau fără id = NU închide intenția (serverul scrie mereu id-ul; altceva = necunoscut)
    expect(jurnalNormalizatReg([{ cheie: 'k', operatie: 'verifica', creat_la: 't', rezultat: {} }])[0].rezultat_id).toBe(null)
    expect(jurnalNormalizatReg([{ cheie: 'k', operatie: 'tipareste', creat_la: 't', rezultat: { document_id: 5, numar_afisat: '721A' } }])[0].rezultat_id).toBe(null)
    expect(mesajRefuzReg({ code: '42501', message: 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' })).toMatch(/Nu ai dreptul/)
    expect(mesajRefuzReg({ code: '42501', message: 'ctc: verificarea PV o face responsabilul CTC titular (S2b)' })).toMatch(/S2b/)
    expect(mesajRefuzReg({ code: '40001', message: 'x' })).toMatch(/schimbat între timp/)
  })
})

describe('controlerul S4a parametrizat cu tabela S4b (spațiul propriu al intențiilor)', () => {
  function storageFals() {
    const m = new Map()
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: (k) => { m.delete(k) }, get length() { return m.size }, key: (i) => [...m.keys()][i] ?? null, _m: m }
  }
  it('cheia merge în spațiul PREFIX_PVLA_REG (lacătul la fel), RPC-ul și argumentele din OPERATII_REG; intențiile catalogului S4a nu se văd', async () => {
    const storage = storageFals()
    storage.setItem(PREFIX_PVLA + 'x', JSON.stringify({ cheie: 'x', operatie: 'reguli_noua', carte: 7, cont: 'cont-A', la: '2026-12-01T00:00:00Z' }))
    const apeluri = [], lacate = []
    const ctrl = creeazaControlerPvla({
      domeniu: 7, cont: 'cont-A', registru: creeazaRegistruIntentii(storage, PREFIX_PVLA_REG), cheieNoua: () => 'k1',
      blocheaza: (nume, fn) => { lacate.push(nume); return Promise.resolve().then(fn) },
      rpc: async (n, a) => { apeluri.push([n, a]); return { data: { id: 40, versiune: 2, stare: 'verificata', amprenta: 'ab'.repeat(16) }, error: null, status: 200 } },
      citeste: async () => ({ jurnal: [] }),
      operatii: OPERATII_REG, prefix: PREFIX_PVLA_REG, argumente: argumenteOperatieReg, mesajRefuz: mesajRefuzReg, mesajNeactiv: 'neactiv S4b',
    })
    await ctrl.incarca()
    expect(ctrl.stare().deLamurit).toEqual([])
    ctrl.deschide('verifica', { id: 40, versiune: 1 })
    expect((await ctrl.trimite({ pvla: 40, versiune_citita: 1 })).efect).toBe('succes')
    expect(apeluri).toEqual([['fn_ctc_pvla_verifica', { p_cheie: 'k1', p_pvla: 40, p_versiune_citita: 1 }]])
    expect(lacate[0]).toBe(PREFIX_PVLA_REG + 'k1')
    expect(storage._m.has(PREFIX_PVLA + 'x')).toBe(true)
    expect(() => ctrl.deschide('reguli_noua')).toThrow(/necunoscută/)
  })
  it('răspuns fără eroare dar fără rândul contractului (data null / {} / stare greșită) = NECUNOSCUT: cheia rămâne, formularul înghețat, retrimiterea identică (L05 / L18)', async () => {
    for (const data of [null, {}, { id: 40 }, { id: 40, versiune: 2, stare: 'ciorna' }, { id: 41, versiune: 2, stare: 'verificata', amprenta: 'ab'.repeat(16) }, { id: 40, versiune: 2, stare: 'nonsense', amprenta: 'ab'.repeat(16) }]) {
      const storage = storageFals(), toasturi = [], apeluri = []
      let raspuns = { data, error: null, status: 200 }
      const ctrl = creeazaControlerPvla({
        domeniu: 7, cont: 'cont-A', registru: creeazaRegistruIntentii(storage, PREFIX_PVLA_REG), cheieNoua: () => 'k2', blocheaza: (n, fn) => Promise.resolve().then(fn),
        rpc: async (n, a) => { apeluri.push([n, a]); return raspuns }, citeste: async () => ({ jurnal: [] }), peToast: (m) => toasturi.push(m),
        operatii: OPERATII_REG, prefix: PREFIX_PVLA_REG, argumente: argumenteOperatieReg, mesajRefuz: mesajRefuzReg, mesajNeactiv: 'neactiv S4b',
      })
      await ctrl.incarca()
      ctrl.deschide('verifica', { id: 40, versiune: 1 })
      expect((await ctrl.trimite({ pvla: 40, versiune_citita: 1 })).efect).toBe('necunoscut')
      expect(ctrl.stare().modal?.faza).toBe('lamurire')
      expect(ctrl.stare().deLamurit.map(i => i.cheie)).toEqual(['k2'])
      expect(storage._m.has(PREFIX_PVLA_REG + 'k2')).toBe(true)
      expect(toasturi.at(-1)).toBe(MESAJ_INCOMPLET)
      // retrimiterea identică; răspunsul conform închide intenția
      raspuns = { data: { id: 40, versiune: 2, stare: 'verificata', amprenta: 'ab'.repeat(16) }, error: null, status: 200 }
      expect((await ctrl.retrimite('k2')).efect).toBe('succes')
      expect(apeluri.length).toBe(2); expect(apeluri[1]).toEqual(apeluri[0])
      expect(storage._m.has(PREFIX_PVLA_REG + 'k2')).toBe(false)
    }
  })
  it('după o recitire eșuată nu se trimite NIMIC (nici din formular, nici retrimiterea identică) până la o recitire reușită', async () => {
    const storage = storageFals(), apeluri = [], toasturi = []
    let citiri = 0
    const ctrl = creeazaControlerPvla({
      domeniu: 7, cont: 'cont-A', registru: creeazaRegistruIntentii(storage, PREFIX_PVLA_REG), cheieNoua: () => 'k4', blocheaza: (n, fn) => Promise.resolve().then(fn),
      rpc: async (n, a) => { apeluri.push([n, a]); return { data: null, error: { message: 'Failed to fetch' }, status: 0 } }, peToast: (m) => toasturi.push(m),
      citeste: async () => { citiri++; if (citiri === 2 || citiri === 3) throw new Error('rolurile au venit neconform'); return { jurnal: [] } },
      operatii: OPERATII_REG, prefix: PREFIX_PVLA_REG, argumente: argumenteOperatieReg, mesajRefuz: mesajRefuzReg, mesajNeactiv: 'neactiv S4b',
    })
    await ctrl.incarca()
    ctrl.deschide('verifica', { id: 40, versiune: 1 })
    expect((await ctrl.trimite({ pvla: 40, versiune_citita: 1 })).efect).toBe('necunoscut')   // rețea: cheia k4 rămâne de lămurit; recitirea de după (a 2-a) EȘUEAZĂ
    expect(ctrl.stare().avertisment).toMatch(/Recitirea a eșuat/)
    expect((await ctrl.retrimite('k4')).efect).toBe('recitire_esuata')
    expect((await ctrl.trimite({ pvla: 40, versiune_citita: 1 })).efect).toBe('recitire_esuata')
    expect(apeluri.length).toBe(1)
    expect(toasturi.at(-1)).toBe(MESAJ_RECITIRE_ESUATA)
    expect(await ctrl.incarca()).toBe('recitire_esuata')   // a 3-a: tot eșuată → gardă în continuare
    expect((await ctrl.retrimite('k4')).efect).toBe('recitire_esuata')
    expect(await ctrl.incarca()).toBe('gata')   // a 4-a: reușită → retrimiterea identică merge (același apel)
    expect((await ctrl.retrimite('k4')).efect).toBe('necunoscut')
    expect(apeluri.length).toBe(2); expect(apeluri[1]).toEqual(apeluri[0])
  })
  it('citirea depășită (demontare în timpul paginării) primește depasit() = true și se oprește; rezultatul ei nu se aplică', async () => {
    let depasit = null, pagini = 0
    const ctrl = creeazaControlerPvla({
      domeniu: 7, cont: 'cont-A', registru: creeazaRegistruIntentii(storageFals(), PREFIX_PVLA_REG), cheieNoua: () => 'k3', blocheaza: (n, fn) => Promise.resolve().then(fn),
      rpc: async () => ({ data: null, error: null }),
      citeste: async (_d, _c, o) => { depasit = o.depasit; pagini++; if (depasit()) throw new Error('citire anulată (încărcare depășită)'); await Promise.resolve(); if (depasit()) throw new Error('citire anulată (încărcare depășită)'); pagini++; return { jurnal: [] } },
      operatii: OPERATII_REG, prefix: PREFIX_PVLA_REG, argumente: argumenteOperatieReg, mesajRefuz: mesajRefuzReg, mesajNeactiv: 'neactiv S4b',
    })
    const p = ctrl.incarca()
    expect(depasit()).toBe(false)
    ctrl.demonteaza()
    expect(depasit()).toBe(true)
    expect(await p).toBe('depasit')
    expect(pagini).toBe(1)
    expect(ctrl.stare().stare).toBe('incarc')
  })
  it('fără migrare: mesajul „neactiv” al filei S4b', async () => {
    const ctrl = creeazaControlerPvla({
      domeniu: 7, cont: 'cont-A', registru: creeazaRegistruIntentii(storageFals(), PREFIX_PVLA_REG), cheieNoua: () => 'k1', blocheaza: (n, fn) => Promise.resolve().then(fn),
      rpc: async () => ({ data: null, error: null }), citeste: async () => { const e = new Error('Could not find the function'); e.code = 'PGRST202'; throw e },
      operatii: OPERATII_REG, prefix: PREFIX_PVLA_REG, argumente: argumenteOperatieReg, mesajRefuz: mesajRefuzReg, mesajNeactiv: 'neactiv S4b',
    })
    expect(await ctrl.incarca()).toBe('neactivat')
    expect(ctrl.stare().mesaj).toBe('neactiv S4b')
  })
})
