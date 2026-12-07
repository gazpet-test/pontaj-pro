// Testele logicii pure a ecranului „🧱 Schelet carte” (CTC S0a). Valorile așteptate sunt scrise de mână din contract
// (docs/ctc/S0_SCHELET_CARTE.md §1.2–1.4), nu din codul testat (L25). Listele „din BD” sunt copia exactă a fn_ctc_config_optiuni din
// migrarea 20270122a (verificată textual mai jos, ca să nu divergă tăcut).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import {
  clasificaEroare, mesajRefuz, clasificaRefuz, optiuniValide, configDinImplicite, impliciteProfil, configDinRand, valideazaSetari, configIdentica, numarNecunoscute,
  grupeazaPozitii, rezumatPozitii, descriereObligativitate, kmText, parseKm, parseSegmente, segmenteValide, segmenteText, localizareText, pregatesteUnitate,
  ordoneazaUnitati, pregatestePccvi, pregatesteConfirmareToate, randPccviNeschimbat, confirmaPccviInLot, ordoneazaPccvi, poateConfirmaPccvi, stareaPccvi, eticheta, ETICHETE_SETARI, ETICHETE_TIPURI_DOC, STARI_PCCVI_FINALE,
  cartiCitibile,
} from './ctcSchelet.js'

// lista tipurilor de cerință PCCVI vine din RPC fn_ctc_pccvi_tipuri (13 valori, inclusiv 'alta'); copia de aici e verificată textual cu migrarea
const TIPURI_PCCVI = ['faza_determinanta', 'proba_presiune', 'control_ndt', 'examinare_vizuala', 'verificare_izolatie', 'lucrare_ascunsa', 'receptie_material',
  'trasare', 'calificare_personal', 'procedura_sudare', 'etalonare_aparat', 'documentatie_as_built', 'alta']

const OPT = {
  setari: {
    plansa_pvla: ['plansa_unitatii', 'plansele_traseului_dupa_km', 'necunoscut'],
    forma_tabel_sudura: ['grupat_pe_echipe', 'un_rand_pe_sudura', 'necunoscut'],
    locul_probelor: ['grupate', 'intercalate', 'necunoscut'],
    cuplari_dupa_proba_finala: ['da', 'nu', 'necunoscut'],
    inchidere_dupa_proba_finala: ['da', 'nu', 'necunoscut'],
    locul_etalonarilor: ['langa_proba', 'o_data_partea_I', 'necunoscut'],
    isc_pe_fd: ['dupa_program_avizat', 'fara_participare', 'necunoscut'],
    informare_autoritati: ['ceruta', 'neceruta', 'necunoscut'],
    pachet_proba: ['cerut', 'necerut', 'necunoscut'],
    pachet_lansare: ['cerut', 'necerut', 'necunoscut'],
  },
  numerotare: {
    tipuri: ['pvrc', 'pvla', 'pv_proba', 'fd_proba', 'pvv', 'tabel_sudura', 'buletin_vt', 'decizie'],
    politici: ['serie_pe_tip_proiect', 'serie_comuna_proiect_volum', 'numerotare_proprie', 'registrul_constructorului', 'fara_numar', 'dezactivat', 'necunoscut'],
  },
  volume: ['conducta', 'constructii', 'fibra_optica', 'electrice'],
  unitati: { tipuri: ['tronson', 'etapa_montaj', 'subtraversare', 'robinet', 'statie_dn', 'obiect', 'portiune_probata'], localizari: ['interval_km', 'fara_km', 'segmente_km'], pozitii: ['normala', 'bloc_final_cuplare'] },
  pccvi_stari: ['extras', 'confirmat', 'respins'],
}

// migrarea e în PR-BD (ctc/s0-schelet-bd); pe un checkout fără ea (PR-ecran singur) paritatea e SĂRITĂ VIZIBIL, nu trecută
const F_MIG = new URL('../../supabase/migrations/20270122a_ctc_carte_schelet.sql', import.meta.url)
const MOTIV_SARIT = 'SĂRIT: migrarea 20270122a nu e în checkout (e în PR-BD); paritatea listelor se verifică după merge-ul lui'
if (!existsSync(F_MIG)) console.warn(`[ctcSchelet.test] ${MOTIV_SARIT}`)
const cuMigrare = existsSync(F_MIG) ? describe : describe.skip
cuMigrare(existsSync(F_MIG) ? 'listele din test = fn_ctc_config_optiuni din migrarea 20270122a (paritate textuală)' : `paritate textuală — ${MOTIV_SARIT}`, () => {
  it('setările, numerotarea, volumele, unitățile, stările PCCVI', () => {
    // citirea stă în test (describe.skip tot colectează corpul blocului)
    const mig = readFileSync(F_MIG, 'utf8')
    const corp = mig.slice(mig.indexOf('CREATE FUNCTION public.fn_ctc_config_optiuni()'), mig.indexOf('REVOKE ALL ON FUNCTION public.fn_ctc_config_optiuni()'))
    const lista = (nume) => { const m = corp.match(new RegExp(`'${nume}',\\s*jsonb_build_array\\(([^)]*)\\)`)); return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : null }
    for (const [k, v] of Object.entries(OPT.setari)) expect(lista(k), k).toEqual(v)
    expect(lista('tipuri')).toEqual(OPT.numerotare.tipuri)
    expect(lista('politici')).toEqual(OPT.numerotare.politici)
    expect(lista('volume')).toEqual(OPT.volume)
    expect(lista('localizari')).toEqual(OPT.unitati.localizari)
    expect(lista('pozitii')).toEqual(OPT.unitati.pozitii)
    expect(lista('pccvi_stari')).toEqual(OPT.pccvi_stari)
    // 'tipuri' apare de două ori în corp (numerotare și unități): a doua listă
    const toate = [...corp.matchAll(/'tipuri',\s*jsonb_build_array\(([^)]*)\)/g)].map(m => [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]))
    expect(toate[1]).toEqual(OPT.unitati.tipuri)
    // etichetele acoperă toate setările și tipurile de document (altfel ecranul arată codul brut)
    expect(Object.keys(ETICHETE_SETARI).sort()).toEqual(Object.keys(OPT.setari).sort())
    expect(Object.keys(ETICHETE_TIPURI_DOC).sort()).toEqual([...OPT.numerotare.tipuri].sort())
    // tipurile de cerință PCCVI (fn_ctc_pccvi_tipuri, 13 valori cu 'alta') = copia din test; stările finale (lista albă) = pccvi_stari fără 'extras'
    const corpTipuri = mig.slice(mig.indexOf('CREATE FUNCTION public.fn_ctc_pccvi_tipuri()'), mig.indexOf('REVOKE ALL ON FUNCTION public.fn_ctc_pccvi_tipuri()'))
    expect([...corpTipuri.slice(corpTipuri.indexOf('ARRAY['), corpTipuri.indexOf(']::text[]')).matchAll(/'([^']+)'/g)].map(x => x[1])).toEqual(TIPURI_PCCVI)
    expect(TIPURI_PCCVI).toHaveLength(13)
    expect(STARI_PCCVI_FINALE).toEqual(OPT.pccvi_stari.filter(s => s !== 'extras'))
  })
})

// Tabelul COMUN de cazuri (L19): aceleași așteptări, scrise de mână din contract, le rulează PR-BD în PGlite pe fn_ctc_config_setari_valide /
// fn_ctc_segmente_valide și acest test pe valideazaSetari / segmenteValide. Fără PR-BD în checkout tabelul lipsește → SĂRIT VIZIBIL (nu trecut).
const F_CAZURI = new URL('../../supabase/tests/20270122a_ctc_carte_schelet_cazuri.json', import.meta.url)
const MOTIV_CAZURI = 'SĂRIT: tabelul comun de cazuri 20270122a_ctc_carte_schelet_cazuri.json nu e în checkout (e în PR-BD); paritatea regulilor se verifică după merge-ul lui'
if (!existsSync(F_CAZURI)) console.warn(`[ctcSchelet.test] ${MOTIV_CAZURI}`)
const cuCazuri = existsSync(F_CAZURI) ? describe : describe.skip
cuCazuri(existsSync(F_CAZURI) ? 'paritatea regulilor cu BD pe tabelul comun de cazuri (setări + segmente)' : `paritatea regulilor — ${MOTIV_CAZURI}`, () => {
  it('fiecare caz dă în JS exact așteptarea scrisă de mână (aceeași pe care o verifică PGlite în SQL)', () => {
    const T = JSON.parse(readFileSync(F_CAZURI, 'utf8'))
    expect(T.setari.length).toBeGreaterThanOrEqual(20); expect(T.segmente.length).toBeGreaterThanOrEqual(20)
    const abateri = []
    for (const c of T.setari) {
      const s = JSON.parse(JSON.stringify(T._baza))
      for (const [k, v] of Object.entries(c.schimba || {})) s[k] = v
      for (const k of c.sterge || []) delete s[k]
      const valid = valideazaSetari(s, OPT).length === 0
      if (valid !== c.valid) abateri.push(`setări „${c.nume}”: JS ${valid}, așteptat ${c.valid}`)
    }
    for (const c of T.segmente) {
      const valid = segmenteValide(c.segmente)
      if (valid !== c.valid) abateri.push(`segmente „${c.nume}”: JS ${valid}, așteptat ${c.valid}`)
    }
    expect(abateri).toEqual([])
    // tabelul chiar deosebește: are și cazuri valide, și invalide, pe ambele părți
    expect(T.setari.some(c => c.valid) && T.setari.some(c => !c.valid)).toBe(true)
    expect(T.segmente.some(c => c.valid) && T.segmente.some(c => !c.valid)).toBe(true)
  })
})

describe('erori', () => {
  it('rezultatul unei scrieri (L05): doar 4xx = refuz sigur; 23505 / 23514 recitesc starea; rețea / 5xx / fără status = necunoscut + recitire', () => {
    expect(clasificaRefuz({ code: '42501', status: 403 })).toEqual({ tip: 'refuz', reconciliaza: false, mesaj: 'Nu ai dreptul de scriere în modulul CTC (sau cartea nu există).' })
    expect(clasificaRefuz({ code: '22023', status: 400, message: 'ctc: motivul e obligatoriu' })).toMatchObject({ tip: 'refuz', reconciliaza: false, mesaj: 'ctc: motivul e obligatoriu' })
    expect(clasificaRefuz({ code: '23505', status: 409, message: 'ctc: configurația e identică cu versiunea activă 2' })).toMatchObject({ tip: 'conflict', reconciliaza: true })
    expect(clasificaRefuz({ code: '23505', status: 409, message: 'ctc: configurația e identică cu versiunea activă 2' }).mesaj).toMatch(/identică.*se recitește.*rămâne în formular/)
    expect(clasificaRefuz({ code: '23514', status: 400, message: 'ctc: volumul are unități active' })).toMatchObject({ tip: 'conflict', reconciliaza: true })
    expect(clasificaRefuz({ code: 'FetchError', status: 0, message: 'TypeError: Failed to fetch' })).toMatchObject({ tip: 'necunoscut', reconciliaza: true })
    expect(clasificaRefuz({ code: '42501', status: 503 })).toMatchObject({ tip: 'necunoscut', reconciliaza: true })   // 5xx cu cod = tot necunoscut
    expect(clasificaRefuz({ code: '42501', status: 408 })).toMatchObject({ tip: 'necunoscut' })
    expect(clasificaRefuz({ code: '42501' })).toMatchObject({ tip: 'necunoscut' })                                 // fără status = nu e refuz sigur
    expect(clasificaRefuz(new Error('rețea'))).toMatchObject({ tip: 'necunoscut', reconciliaza: true })
    expect(clasificaRefuz(new Error('rețea')).mesaj).toMatch(/necunoscut.*\(rețea\)/)
  })
  it('clasificarea la citire: neactivat / fără drept / eroare', () => {
    expect(clasificaEroare({ code: '42P01' }).tip).toBe('neactivat')
    expect(clasificaEroare({ code: 'PGRST202' }).tip).toBe('neactivat')
    expect(clasificaEroare({ code: '42501' }).tip).toBe('fara_drept')
    expect(clasificaEroare({ code: 'XX000', message: 'boom' })).toEqual({ tip: 'eroare', mesaj: 'Scheletul cărții nu a putut fi încărcat: boom' })
    expect(clasificaEroare(null).tip).toBe('eroare')
  })
  it('refuzurile la scriere', () => {
    expect(mesajRefuz({ code: '42501' })).toMatch(/dreptul de scriere/)
    expect(mesajRefuz({ code: '23505', message: 'ctc: configurația e identică cu versiunea activă 2' })).toMatch(/identică/)
    expect(mesajRefuz({ code: '23505', message: 'duplicate key' })).toBe('duplicate key')
    expect(mesajRefuz({ code: '23514', message: 'ctc: volumul nu e în configurația activă a cărții' })).toMatch(/volumul/)
  })
})

describe('configurația', () => {
  it('opțiunile valide / invalide', () => {
    expect(optiuniValide(OPT)).toBe(true)
    expect(optiuniValide({ ...OPT, volume: ['constructii'] })).toBe(false)
    expect(optiuniValide({ ...OPT, setari: {} })).toBe(false)
    expect(optiuniValide(null)).toBe(false)
  })
  // implicitele vin de pe SERVER (ctc_config_implicite, 20270204b): rândul seed-ului Transgaz v1 = numerotarea S0-1 / S0-2 + 10 setări necunoscute + {conducta}
  const SEED = { profil_versiune_id: 1, plansa_pvla: 'necunoscut', forma_tabel_sudura: 'necunoscut', locul_probelor: 'necunoscut', cuplari_dupa_proba_finala: 'necunoscut',
    inchidere_dupa_proba_finala: 'necunoscut', locul_etalonarilor: 'necunoscut', isc_pe_fd: 'necunoscut', informare_autoritati: 'necunoscut', pachet_proba: 'necunoscut', pachet_lansare: 'necunoscut',
    numerotare: { pvrc: 'serie_comuna_proiect_volum', pvla: 'serie_comuna_proiect_volum', pv_proba: 'serie_comuna_proiect_volum', fd_proba: 'registrul_constructorului',
      pvv: 'fara_numar', tabel_sudura: 'numerotare_proprie', buletin_vt: 'numerotare_proprie', decizie: 'dezactivat' }, volume: ['conducta'] }
  const configImplicita = (o) => configDinImplicite(SEED, o)
  it('implicitele serverului (seed-ul Transgaz v1): numerotarea S0-1 / S0-2; TOATE setările necunoscute (nedecise); nicio valoare scrisă în client', () => {
    const c = configImplicita(OPT)
    expect(c.numerotare).toEqual(SEED.numerotare)
    expect(c.volume).toEqual(['conducta'])
    expect(c.locul_probelor).toBe('necunoscut')
    expect(valideazaSetari(c, OPT)).toEqual([])
    expect(numarNecunoscute(c)).toBe(10)
  })
  it('o valoare de pe server care nu mai e în listă → necunoscut, nu o valoare inventată; fără liste → null', () => {
    expect(configDinImplicite({ ...SEED, locul_probelor: 'oriunde' }, OPT).locul_probelor).toBe('necunoscut')
    expect(configDinImplicite(SEED, null)).toBeNull()
  })
  it('profil fără implicite pe server (rând lipsă): totul necunoscut, volumul Conductă', () => {
    const c = configDinImplicite(null, OPT)
    expect(numarNecunoscute(c)).toBe(18)
    expect(c.volume).toEqual(['conducta'])
    expect(impliciteProfil([SEED], 1)).toBe(SEED); expect(impliciteProfil([SEED], 7)).toBe(null); expect(impliciteProfil(null, 1)).toBe(null)
  })
  it('validarea de confort prinde valorile din afara listei, cheile lipsă / în plus, numerotarea incompletă, volumele fără Conductă', () => {
    const c = configImplicita(OPT)
    expect(valideazaSetari({ ...c, locul_probelor: 'oriunde' }, OPT)).toEqual(['Locul probelor în carte: valoare lipsă sau în afara listei'])
    const faraCheie = { ...c }; delete faraCheie.isc_pe_fd
    expect(valideazaSetari(faraCheie, OPT)).toEqual(['Participarea ISC la fazele determinante: valoare lipsă sau în afara listei'])
    expect(valideazaSetari({ ...c, culoare: 'rosu' }, OPT)).toEqual(['setare necunoscută „culoare”'])
    expect(valideazaSetari({ ...c, numerotare: { ...c.numerotare, pvv: undefined } }, OPT)).toEqual(['numerotare PVV: politică lipsă sau în afara listei'])
    expect(valideazaSetari({ ...c, numerotare: { ...c.numerotare, nota: 'x' } }, OPT)).toEqual(['numerotare: tip de document necunoscut „nota”'])
    expect(valideazaSetari({ ...c, volume: ['constructii'] }, OPT)).toEqual(['volumul Conductă e obligatoriu'])
    expect(valideazaSetari({ ...c, volume: ['conducta', 'conducta'] }, OPT)).toEqual(['volumele au dubluri'])
    expect(valideazaSetari(c, null)).toEqual(['listele de valori nu sunt disponibile'])
  })
  it('configurația identică cu rândul activ (aceeași regulă ca RPC-ul: profil, setări, numerotare, volume în ordine)', () => {
    const c = configImplicita(OPT)
    const rand = { ...c, profil_versiune_id: 7, numerotare: { ...c.numerotare }, volume: ['conducta'] }
    expect(configIdentica(c, 7, rand)).toBe(true)
    expect(configIdentica(c, 8, rand)).toBe(false)
    expect(configIdentica({ ...c, locul_probelor: 'grupate' }, 7, rand)).toBe(false)
    expect(configIdentica({ ...c, numerotare: { ...c.numerotare, pvv: 'necunoscut' } }, 7, rand)).toBe(false)
    expect(configIdentica({ ...c, volume: ['conducta', 'constructii'] }, 7, rand)).toBe(false)
    expect(configIdentica(c, 7, null)).toBe(false)
    expect(configDinRand(rand, OPT)).toEqual(c)
  })
})

describe('profilul', () => {
  const P = [
    { id: 3, ordine: 420, volum: 'conducta', partea: 'II', tip: 'generat', obligativitate: 'cerut', conditie: null },
    { id: 1, ordine: 120, volum: 'conducta', partea: 'I', tip: 'atasat', obligativitate: 'cerut', conditie: null },
    { id: 5, ordine: 800, volum: 'constructii', partea: 'II', tip: 'generat', obligativitate: 'conditionat', conditie: 'volum_contractat' },
    { id: 2, ordine: 190, volum: 'conducta', partea: 'I', tip: 'atasat', obligativitate: 'conditionat', conditie: 'ordin_sistare_emis' },
    { id: 4, ordine: 630, volum: 'conducta', partea: 'III', tip: 'generat', obligativitate: 'de_confirmat', conditie: null },
    { id: 6, ordine: 900, volum: 'fibra_optica', partea: 'II', tip: 'comun', obligativitate: 'optional', conditie: null },
  ]
  it('grupare pe volum → parte, în ordinea profilului', () => {
    const g = grupeazaPozitii(P)
    expect(g.map(x => `${x.volum}/${x.partea}`)).toEqual(['conducta/I', 'conducta/II', 'conducta/III', 'constructii/II', 'fibra_optica/II'])
    expect(g[0].pozitii.map(p => p.id)).toEqual([1, 2])
  })
  it('rezumatul și descrierea obligativității', () => {
    expect(rezumatPozitii(P)).toEqual({ total: 6, generate: 3, atasate: 2, comune: 1, conditionate: 2, deConfirmat: 1 })
    expect(descriereObligativitate(P[2])).toBe('condiționat: volum_contractat')
    expect(descriereObligativitate(P[4])).toBe('de confirmat (necunoscut)')
    expect(descriereObligativitate(null)).toBe('—')
    expect(eticheta('bloc_final_cuplare')).toMatch(/blocul final/)
    expect(eticheta('ceva_nou')).toBe('ceva_nou')
  })
})

describe('unitățile', () => {
  it('km: text și parsare fără ghicit', () => {
    expect(kmText(12500)).toBe('12+500'); expect(kmText(0)).toBe('0+000'); expect(kmText(null)).toBe('—'); expect(kmText(-1)).toBe('—')
    expect(parseKm('12+500')).toBe(12500); expect(parseKm('12500')).toBe(12500); expect(parseKm(' 0+000 ')).toBe(0)
    expect(parseKm('12,5')).toBeNull(); expect(parseKm('12+50')).toBeNull(); expect(parseKm('')).toBeNull(); expect(parseKm(null)).toBeNull()
  })
  it('segmentele: ordonate, fără suprapuneri', () => {
    expect(parseSegmente('0+000-0+500; 500-900')).toEqual({ segmente: [{ de_la_m: 0, pana_la_m: 500 }, { de_la_m: 500, pana_la_m: 900 }] })
    expect(parseSegmente('0-500; 400-900').eroare).toMatch(/suprapune/)
    expect(parseSegmente('500-500').eroare).toMatch(/≥/)
    expect(parseSegmente('abc').eroare).toMatch(/neînțeles/)
    expect(parseSegmente('').eroare).toMatch(/cel puțin un segment/)
    // regula BD (fn_ctc_segmente_valide), scrisă de mână: chei exacte, întregi 1–9 cifre, de_la < pana_la, în ordine, fără suprapuneri, ≤ 200
    expect(segmenteValide([{ de_la_m: 0, pana_la_m: 500 }, { de_la_m: 500, pana_la_m: 900 }])).toBe(true)
    expect(segmenteValide([{ de_la_m: 0, pana_la_m: 999999999 }])).toBe(true)
    expect(segmenteValide([])).toBe(false); expect(segmenteValide(null)).toBe(false); expect(segmenteValide({ de_la_m: 0, pana_la_m: 5 })).toBe(false)
    expect(segmenteValide([{ de_la_m: 0, pana_la_m: 500 }, { de_la_m: 400, pana_la_m: 900 }])).toBe(false)
    expect(segmenteValide([{ de_la_m: 5, pana_la_m: 5 }])).toBe(false)
    expect(segmenteValide([{ de_la_m: 0, pana_la_m: 5, x: 1 }])).toBe(false); expect(segmenteValide([{ de_la_m: 0 }])).toBe(false)
    expect(segmenteValide([{ de_la_m: '0', pana_la_m: '5' }])).toBe(false); expect(segmenteValide([{ de_la_m: -5, pana_la_m: 5 }])).toBe(false)
    expect(segmenteValide([{ de_la_m: 0.5, pana_la_m: 5 }])).toBe(false); expect(segmenteValide([{ de_la_m: 0, pana_la_m: 1000000000 }])).toBe(false)
    expect(segmenteValide([5])).toBe(false); expect(segmenteValide([null])).toBe(false); expect(segmenteValide([[0, 5]])).toBe(false)
    expect(segmenteValide(Array.from({ length: 201 }, (_, i) => ({ de_la_m: i * 10, pana_la_m: i * 10 + 5 })))).toBe(false)
    expect(segmenteText([{ de_la_m: 0, pana_la_m: 500 }])).toBe('0+000-0+500')
    expect(localizareText({ localizare: 'interval_km', km_start_m: 0, km_end_m: 12500 })).toBe('0+000 – 12+500')
    expect(localizareText({ localizare: 'fara_km' })).toBe('fără km')
  })
  it('formularul → argumentele RPC-ului (aceleași reguli ca CHECK-urile)', () => {
    const baza = { carte_id: '5', tip: 'tronson', cod: ' T3 ', denumire: 'Tronsonul 3', volum: 'conducta', localizare: 'interval_km', km_start: '12+500', km_end: '20000', tronson_id: '9', pozitie_in_carte: '' }
    expect(pregatesteUnitate(baza, { volumeConfig: ['conducta'], optiuni: OPT })).toEqual({ args: { p_carte: 5, p_tip: 'tronson', p_cod: 'T3', p_denumire: 'Tronsonul 3', p_volum: 'conducta',
      p_localizare: 'interval_km', p_km_start_m: 12500, p_km_end_m: 20000, p_segmente: null, p_tronson_id: 9, p_pozitie_in_carte: 'normala' } })
    expect(pregatesteUnitate({ ...baza, tip: 'tronson', localizare: 'fara_km' }, { volumeConfig: ['conducta'], optiuni: OPT }).erori).toEqual(['o unitate de tip „tronson” are km (interval sau segmente)'])
    expect(pregatesteUnitate({ ...baza, volum: 'electrice' }, { volumeConfig: ['conducta'], optiuni: OPT }).erori).toEqual(['volumul trebuie să fie unul din configurația activă a cărții'])
    expect(pregatesteUnitate({ ...baza, km_start: '30000' }, { volumeConfig: ['conducta'], optiuni: OPT }).erori).toEqual(['km de la > km până la'])
    expect(pregatesteUnitate({ ...baza, cod: 'T3 (vechi)' }, { volumeConfig: ['conducta'], optiuni: OPT }).erori[0]).toMatch(/codul:/)
    const seg = pregatesteUnitate({ ...baza, tip: 'obiect', localizare: 'segmente_km', segmente_text: '0-500', tronson_id: '', pozitie_in_carte: 'bloc_final_cuplare' }, { volumeConfig: ['conducta'], optiuni: OPT })
    expect(seg.args.p_segmente).toEqual([{ de_la_m: 0, pana_la_m: 500 }]); expect(seg.args.p_tronson_id).toBeNull(); expect(seg.args.p_pozitie_in_carte).toBe('bloc_final_cuplare')
    const rob = pregatesteUnitate({ ...baza, tip: 'robinet', localizare: 'fara_km', tronson_id: '' }, { volumeConfig: ['conducta'], optiuni: OPT })
    expect(rob.args.p_km_start_m).toBeNull(); expect(rob.args.p_segmente).toBeNull()
  })
  it('ordinea: active întâi, apoi ordinea, apoi id', () => {
    expect(ordoneazaUnitati([{ id: 1, stare: 'retrasa', ordine: 10 }, { id: 2, stare: 'activa', ordine: 30 }, { id: 3, stare: 'activa', ordine: 20 }]).map(u => u.id)).toEqual([3, 2, 1])
  })
})

describe('PCCVI', () => {
  it('formularul → argumentele RPC-ului', () => {
    expect(pregatestePccvi({ carte_id: 5, identificator: ' 3.1 ', tip_cerinta: 'proba_presiune', descriere: 'Proba de rezistență', faza_determinanta: true, piesa_ceruta: ' PV FD ', stare: 'extras' }, OPT))
      .toEqual({ args: { p_carte: 5, p_identificator: '3.1', p_tip_cerinta: 'proba_presiune', p_descriere: 'Proba de rezistență', p_faza_determinanta: true, p_piesa_ceruta: 'PV FD', p_stare: 'extras' } })
    expect(pregatestePccvi({ carte_id: 5, identificator: '', tip_cerinta: '', descriere: '', stare: 'x' }, OPT).erori).toEqual([
      'identificatorul (nr. crt. din PT) e obligatoriu', 'descrierea e obligatorie', 'tipul cerinței e obligatoriu', 'starea lipsește'])
    expect(pregatestePccvi({ carte_id: 5, identificator: '3.1', tip_cerinta: 'alta', descriere: 'x', stare: 'confirmat', piesa_ceruta: '' }, OPT).args.p_piesa_ceruta).toBeNull()
  })
  it('tipul cerinței vine din lista RPC fn_ctc_pccvi_tipuri: „alta” e legitim (L20), un tip din afara listei e refuzat în client (L19)', () => {
    const f = { carte_id: 5, identificator: '7', tip_cerinta: 'alta', descriere: 'Cerință care nu intră în celelalte tipuri', stare: 'extras' }
    expect(pregatestePccvi(f, OPT, TIPURI_PCCVI).args).toMatchObject({ p_tip_cerinta: 'alta', p_stare: 'extras' })
    expect(pregatestePccvi({ ...f, tip_cerinta: 'inventat' }, OPT, TIPURI_PCCVI).erori).toEqual(['tipul cerinței nu e în lista din baza de date'])
    expect(pregatestePccvi({ ...f, tip_cerinta: 'inventat' }, OPT).erori).toBeUndefined()   // fără listă: serverul decide (CHECK-ul coloanei)
  })
  it('„Confirmă toate rândurile”: doar rândurile extras, starea confirmat, restul câmpurilor neschimbate; un rând nevalid = nimic trimis', () => {
    const rows = [
      { id: 1, identificator: '1', tip_cerinta: 'alta', descriere: 'Ordin de începere', faza_determinanta: false, piesa_ceruta: 'FP', stare: 'extras' },
      { id: 2, identificator: '4.23', tip_cerinta: 'faza_determinanta', descriere: 'Stație de robinete', faza_determinanta: true, piesa_ceruta: null, stare: 'extras' },
      { id: 3, identificator: '5.1', tip_cerinta: 'proba_presiune', descriere: 'Rezistență', faza_determinanta: true, piesa_ceruta: 'PV', stare: 'confirmat' },
      { id: 4, identificator: '6', tip_cerinta: 'alta', descriere: 'Respins', faza_determinanta: false, piesa_ceruta: null, stare: 'respins' },
    ]
    const tot = pregatesteConfirmareToate(rows, 2, OPT, TIPURI_PCCVI)
    expect(tot.randuri.map(r => r.id)).toEqual([1, 2])
    expect({ args: tot.args }).toEqual({ args: [
      { p_carte: 2, p_identificator: '1', p_tip_cerinta: 'alta', p_descriere: 'Ordin de începere', p_faza_determinanta: false, p_piesa_ceruta: 'FP', p_stare: 'confirmat' },
      { p_carte: 2, p_identificator: '4.23', p_tip_cerinta: 'faza_determinanta', p_descriere: 'Stație de robinete', p_faza_determinanta: true, p_piesa_ceruta: null, p_stare: 'confirmat' },
    ] })
    const cuNevalid = [...rows, { id: 5, identificator: '7', tip_cerinta: 'inventat', descriere: 'x', stare: 'extras' }]
    expect(pregatesteConfirmareToate(cuNevalid, 2, OPT, TIPURI_PCCVI)).toEqual({ erori: ['7: tipul cerinței nu e în lista din baza de date'] })
    expect(pregatesteConfirmareToate(rows.filter(r => r.stare !== 'extras'), 2, OPT)).toEqual({ args: [], randuri: [] })
    expect(pregatesteConfirmareToate(null, 2, OPT)).toEqual({ args: [], randuri: [] })
  })
  it('rândul recitit înaintea confirmării în lot: doar „extras” cu exact câmpurile văzute', () => {
    const v = { id: 1, identificator: '4.31', tip_cerinta: 'lucrare_ascunsa', descriere: 'Fibră', faza_determinanta: false, piesa_ceruta: null, stare: 'extras' }
    expect(randPccviNeschimbat(v, { ...v })).toBe(true)
    expect(randPccviNeschimbat(v, { ...v, piesa_ceruta: undefined })).toBe(true)   // null ≡ lipsă
    expect(randPccviNeschimbat(v, { ...v, stare: 'respins' })).toBe(false)        // respins între timp de altcineva
    expect(randPccviNeschimbat(v, { ...v, descriere: 'Fibră optică' })).toBe(false) // editat între timp
    expect(randPccviNeschimbat(v, null)).toBe(false)                                // șters / invizibil
  })
  describe('confirmaPccviInLot (bucla confirmării în lot)', () => {
    const rand = (id) => ({ id, identificator: String(id), tip_cerinta: 'alta', descriere: 'd' + id, faza_determinanta: false, piesa_ceruta: null, stare: 'extras' })
    const randuri = [rand(1), rand(2), rand(3)]
    const args = randuri.map(r => ({ p_identificator: r.identificator }))
    it('totul neschimbat: scrie toate rândurile', async () => {
      const scrise = []
      const x = await confirmaPccviInLot({ args, randuri, valid: () => true, citeste: async r => ({ ...r }), scrie: async a => { scrise.push(a.p_identificator) } })
      expect(x).toEqual({ reusite: 3, oprit: null }); expect(scrise).toEqual(['1', '2', '3'])
    })
    it('ecranul închis / altă carte CÂT DUREAZĂ recitirea: nicio scriere după (r2 P1)', async () => {
      let ok = true; const scrise = []
      const x = await confirmaPccviInLot({ args, randuri, valid: () => ok, citeste: async r => { if (r.id === 2) ok = false; return { ...r } }, scrie: async a => { scrise.push(a.p_identificator) } })
      expect(x).toEqual({ reusite: 1, oprit: 'carte_schimbata' }); expect(scrise).toEqual(['1'])
    })
    it('ecranul închis înaintea primului rând: zero scrieri', async () => {
      const scrise = []
      const x = await confirmaPccviInLot({ args, randuri, valid: () => false, citeste: async r => ({ ...r }), scrie: async a => { scrise.push(a) } })
      expect(x).toEqual({ reusite: 0, oprit: 'carte_schimbata' }); expect(scrise).toEqual([])
    })
    it('rând respins între timp: refuz 409 cu numărul celor reușite, fără scriere pe el', async () => {
      const scrise = []
      await expect(confirmaPccviInLot({ args, randuri, valid: () => true, citeste: async r => (r.id === 2 ? { ...r, stare: 'respins' } : { ...r }), scrie: async a => { scrise.push(a.p_identificator) } }))
        .rejects.toMatchObject({ status: 409, code: 'CT409', reusite: 1, schimbat: true })
      expect(scrise).toEqual(['1'])
    })
    it('recitirea refuzată după un succes: eroarea poartă numărul celor reușite (r3 P2)', async () => {
      const scrise = []
      await expect(confirmaPccviInLot({ args, randuri, valid: () => true, citeste: async r => { if (r.id === 2) { const e = new Error('fără drept'); e.status = 403; throw e } return { ...r } }, scrie: async a => { scrise.push(a.p_identificator) } }))
        .rejects.toMatchObject({ status: 403, reusite: 1 })
      expect(scrise).toEqual(['1'])
    })
    it('refuzul serverului după un succes: eroarea poartă numărul celor reușite', async () => {
      await expect(confirmaPccviInLot({ args, randuri, valid: () => true, citeste: async r => ({ ...r }), scrie: async a => { if (a.p_identificator === '2') { const e = new Error('fără drept'); e.status = 403; e.code = '42501'; throw e } } }))
        .rejects.toMatchObject({ status: 403, reusite: 1 })
    })
  })
  it('ordinea identificatorilor pe bucăți numerice (3.1 < 3.2 < 3.10 < 10)', () => {
    expect(ordoneazaPccvi([{ id: 1, identificator: '10' }, { id: 2, identificator: '3.10' }, { id: 3, identificator: '3.2' }, { id: 4, identificator: '3.1' }]).map(r => r.identificator)).toEqual(['3.1', '3.2', '3.10', '10'])
  })
  it('confirmarea se poate cere doar cu rânduri, TOATE în stările finale (lista albă confirmat / respins, L18): „extras” sau o stare necunoscută o blochează; starea din view are etichetă', () => {
    expect(poateConfirmaPccvi([])).toBe(false); expect(poateConfirmaPccvi(null)).toBe(false)
    expect(poateConfirmaPccvi([{ stare: 'confirmat' }, { stare: 'extras' }])).toBe(false)
    expect(poateConfirmaPccvi([{ stare: 'confirmat' }, { stare: 'respins' }])).toBe(true)
    expect(poateConfirmaPccvi([{ stare: 'confirmat' }, { stare: 'verificat' }])).toBe(false)   // stare necunoscută ≠ finală (nu „≠ extras”)
    expect(poateConfirmaPccvi([{ stare: 'confirmat' }, {}])).toBe(false); expect(poateConfirmaPccvi([{ stare: 'confirmat' }, null])).toBe(false)
    expect(STARI_PCCVI_FINALE).toEqual(['confirmat', 'respins'])
    expect(stareaPccvi({ pccvi_stare: 'schimbat' }).culoare).toBe('orange')
    expect(stareaPccvi({ pccvi_stare: 'altceva' }).text).toMatch(/necunoscută/)
  })
})

describe('lista cărților: doar cele pe care contul le poate citi (fn_ctc_carte_citire, 20270201a)', () => {
  const CARTI = [{ id: 1, denumire_obiectiv: 'A' }, { id: 2, denumire_obiectiv: 'B' }, { id: 3, denumire_obiectiv: 'C' }]
  const rpcDin = (raspuns) => {
    const apeluri = []
    const rpc = async (nume, args) => { apeluri.push([nume, args]); return raspuns(args.p_carte) }
    return { rpc, apeluri }
  }
  it('păstrează DOAR cărțile cu „da” de la server, în ordinea primită, cu o întrebare pe carte', async () => {
    const { rpc, apeluri } = rpcDin(id => ({ data: id !== 2, error: null }))
    expect((await cartiCitibile(CARTI, rpc)).map(c => c.id)).toEqual([1, 3])
    expect(apeluri).toEqual([['fn_ctc_carte_citire', { p_carte: 1 }], ['fn_ctc_carte_citire', { p_carte: 2 }], ['fn_ctc_carte_citire', { p_carte: 3 }]])
  })
  it('niciun „da” = listă goală (nu eroare); nicio carte = nicio întrebare', async () => {
    expect(await cartiCitibile(CARTI, rpcDin(() => ({ data: false, error: null })).rpc)).toEqual([])
    const { rpc, apeluri } = rpcDin(() => ({ data: true, error: null }))
    expect(await cartiCitibile([], rpc)).toEqual([])
    expect(await cartiCitibile(null, rpc)).toEqual([])
    expect(apeluri).toEqual([])
  })
  it('funcția lipsește pe server (migrarea neaplicată: PGRST202 / 42883) = lista de azi, neschimbată', async () => {
    for (const code of ['PGRST202', '42883']) {
      const l = await cartiCitibile(CARTI, rpcDin(() => ({ data: null, error: { code, message: 'lipsa' } })).rpc)
      expect(l.map(c => c.id)).toEqual([1, 2, 3])
    }
  })
  it('altă eroare = eroare (L18: nu „nicio carte”), inclusiv după cărți deja verificate', async () => {
    await expect(cartiCitibile(CARTI, rpcDin(id => (id === 2 ? { data: null, error: { code: '42501', message: 'fara drept' } } : { data: true, error: null })).rpc))
      .rejects.toMatchObject({ code: '42501' })
    await expect(cartiCitibile(CARTI, rpcDin(() => ({ data: null, error: { code: '08006', message: 'retea' } })).rpc)).rejects.toMatchObject({ code: '08006' })
  })
  it('un răspuns care nu e boolean = eroare (nu „nu”)', async () => {
    for (const data of [null, 'true', 1, undefined]) {
      await expect(cartiCitibile(CARTI, rpcDin(() => ({ data, error: null })).rpc)).rejects.toThrow(/neașteptat/)
    }
  })
  it('L24: continua() = false între pași → nicio întrebare în plus, rezultat null (nu o listă parțială)', async () => {
    let viu = true
    const { rpc, apeluri } = rpcDin(id => { if (id === 1) viu = false; return { data: true, error: null } })
    expect(await cartiCitibile(CARTI, rpc, () => viu)).toBeNull()
    expect(apeluri.map(a => a[1].p_carte)).toEqual([1])                     // după oprire nu mai pleacă nicio cerere
    const r2 = rpcDin(() => ({ data: true, error: null }))
    expect(await cartiCitibile(CARTI, r2.rpc, () => false)).toBeNull()      // oprit dinainte: nicio cerere
    expect(r2.apeluri).toEqual([])
  })
})
