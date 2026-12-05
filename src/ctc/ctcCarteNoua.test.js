// Testele logicii pure a formularului „Carte tehnică nouă” (CTC, migrarea 20270204b). Așteptările sunt scrise de mână din contract
// (docs/ctc/S0_SCHELET_CARTE.md §6: implicitele pe server, RPC-ul fn_ctc_carte_creeaza, codurile de eroare), nu din codul testat (L25).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { profilPropus, versiuniOferite, implicitePentru, rezumatImplicite, pregatesteCarteNoua, argumenteCreare, descriereRezultat, carteIdValid, decizieCreare, mesajRefuzCreare, esteNeactivat, MESAJ_NEACTIV } from './ctcCarteNoua.js'
import { configDinImplicite, impliciteProfil, valideazaSetari, numarNecunoscute } from './ctcSchelet.js'

const OPT = {
  setari: {
    plansa_pvla: ['plansa_unitatii', 'plansele_traseului_dupa_km', 'necunoscut'], forma_tabel_sudura: ['grupat_pe_echipe', 'un_rand_pe_sudura', 'necunoscut'],
    locul_probelor: ['grupate', 'intercalate', 'necunoscut'], cuplari_dupa_proba_finala: ['da', 'nu', 'necunoscut'], inchidere_dupa_proba_finala: ['da', 'nu', 'necunoscut'],
    locul_etalonarilor: ['langa_proba', 'o_data_partea_I', 'necunoscut'], isc_pe_fd: ['dupa_program_avizat', 'fara_participare', 'necunoscut'],
    informare_autoritati: ['ceruta', 'neceruta', 'necunoscut'], pachet_proba: ['cerut', 'necerut', 'necunoscut'], pachet_lansare: ['cerut', 'necerut', 'necunoscut'],
  },
  numerotare: { tipuri: ['pvrc', 'pvla', 'pv_proba', 'fd_proba', 'pvv', 'tabel_sudura', 'buletin_vt', 'decizie'],
    politici: ['serie_pe_tip_proiect', 'serie_comuna_proiect_volum', 'numerotare_proprie', 'registrul_constructorului', 'fara_numar', 'dezactivat', 'necunoscut'] },
  volume: ['conducta', 'constructii', 'fibra_optica', 'electrice'],
  unitati: { tipuri: ['tronson'], localizari: ['interval_km', 'fara_km', 'segmente_km'], pozitii: ['normala', 'bloc_final_cuplare'] },
  pccvi_stari: ['extras', 'confirmat', 'respins'],
}
// seed-ul Transgaz v1 din migrare (decizia owner-ului 04.12.2026): numerotarea S0-1 / S0-2, toate cele 10 setări necunoscute, {conducta}
const NUMEROTARE_S0 = { pvrc: 'serie_comuna_proiect_volum', pvla: 'serie_comuna_proiect_volum', pv_proba: 'serie_comuna_proiect_volum', fd_proba: 'registrul_constructorului',
  pvv: 'fara_numar', tabel_sudura: 'numerotare_proprie', buletin_vt: 'numerotare_proprie', decizie: 'dezactivat' }
const SEED = { profil_versiune_id: 1, numerotare: NUMEROTARE_S0, plansa_pvla: 'necunoscut', forma_tabel_sudura: 'necunoscut', locul_probelor: 'necunoscut', cuplari_dupa_proba_finala: 'necunoscut',
  inchidere_dupa_proba_finala: 'necunoscut', locul_etalonarilor: 'necunoscut', isc_pe_fd: 'necunoscut', informare_autoritati: 'necunoscut', pachet_proba: 'necunoscut', pachet_lansare: 'necunoscut',
  volume: ['conducta'], sursa: 'Decizia owner-ului din 04.12.2026' }
const PROFILURI = [{ id: 1, cod: 'transgaz', denumire: 'Transgaz — conductă', activ: true }, { id: 2, cod: 'romgaz', denumire: 'Romgaz', activ: true }, { id: 3, cod: 'vechi', denumire: 'Vechi', activ: false }]
const VERSIUNI = [{ id: 1, profil_id: 1, versiune: 1, stare: 'activa' }, { id: 2, profil_id: 1, versiune: 2, stare: 'ciorna' }, { id: 3, profil_id: 2, versiune: 1, stare: 'activa' }, { id: 4, profil_id: 3, versiune: 1, stare: 'activa' }]
const TEMPLATES = [{ id: 10, beneficiar_nume: 'Transgaz SA', denumire: 'Transgaz v2', activ: true }, { id: 11, beneficiar_nume: 'Primăria', denumire: 'Apă', activ: true }]
const PROIECTE = [{ id: 5, cod_intern: 'P5', nume: 'Proiect cinci', contract_id: 77 }, { id: 6, cod_intern: 'P6', nume: 'Proiect șase', contract_id: null }]

// migrarea e în PR-BD; pe un checkout fără ea (PR-ecran singur) paritatea e SĂRITĂ VIZIBIL, nu trecută
const F_MIG = new URL('../../supabase/migrations/20270204b_ctc_implicite_profil_carte.sql', import.meta.url)
const MOTIV_SARIT = 'SĂRIT: migrarea 20270204b nu e în checkout (e în PR-BD); paritatea cu seed-ul se verifică după merge-ul lui'
if (!existsSync(F_MIG)) console.warn(`[ctcCarteNoua.test] ${MOTIV_SARIT}`)
const cuMigrare = existsSync(F_MIG) ? describe : describe.skip
cuMigrare(existsSync(F_MIG) ? 'paritatea cu seed-ul migrării 20270204b (textual)' : `paritate — ${MOTIV_SARIT}`, () => {
  it('seed-ul Transgaz v1: numerotarea S0-1 / S0-2, 10 setări „necunoscut”, volumele {conducta}; RPC-ul și tabelele cu numele din client', () => {
    const mig = readFileSync(F_MIG, 'utf8').replace(/\r/g, '')
    const seed = mig.slice(mig.indexOf('INSERT INTO public.ctc_config_implicite'), mig.indexOf('-- ─── 9. Postcondi'))
    const num = seed.match(/jsonb_build_object\(([^)]*)\)/)[1]
    const perechi = Object.fromEntries([...num.matchAll(/'([a-z_]+)', '([a-z_]+)'/g)].map(m => [m[1], m[2]]))
    expect(perechi).toEqual(NUMEROTARE_S0)
    expect((seed.match(/'necunoscut'/g) || []).length).toBe(10)
    expect(seed).toContain("ARRAY['conducta']::text[]")
    expect(mig).toContain('CREATE FUNCTION public.fn_ctc_carte_creeaza(p_cheie uuid, p_profil_versiune_id bigint, p_proiect_id bigint, p_contract_id bigint, p_template_id bigint,')
    expect(mig).toContain('CREATE TABLE public.ctc_config_implicite (')
    expect(mig).toContain('CREATE TABLE public.ctc_carte_intentii (')
    // argumentele trimise de client = EXACT parametrii RPC-ului (nume și ordine)
    const semnatura = mig.match(/CREATE FUNCTION public\.fn_ctc_carte_creeaza\(([\s\S]*?)\)\nRETURNS jsonb/)[1]
    const params = [...semnatura.matchAll(/(p_\w+) /g)].map(m => m[1])
    const args = pregatesteCarteNoua({ denumire_obiectiv: 'x', template_id: 10 }, { templates: TEMPLATES }).args
    expect(['p_cheie', ...Object.keys(args)].sort()).toEqual([...params].sort())
    // motivul și cheile rezultatului pe care le citește clientul
    expect(mig).toContain("format('implicitele profilului %s v%s', v_profil, v_pver)")
    for (const k of ['carte_id', 'carte', 'profil', 'configuratie_id', 'configuratie_versiune', 'reguli_id', 'reguli_versiune', 'motiv', 'configuratie_lipsa', 'reguli_lipsa']) expect(mig).toContain(`'${k}'`)
    for (const v of ['fara_profil', 'profil_fara_implicite', 'carte_fara_proiect']) expect(mig).toContain(`'${v}'`)
  })
})

describe('profilul propus și versiunile oferite', () => {
  it('template-ul cu beneficiarul „Transgaz SA” → versiunea ACTIVĂ a profilului transgaz (nu ciorna v2); alt beneficiar → fără profil', () => {
    expect(profilPropus(PROFILURI, VERSIUNI, TEMPLATES[0])).toBe(1)
    expect(profilPropus(PROFILURI, VERSIUNI, TEMPLATES[1])).toBe(null)
    expect(profilPropus(PROFILURI, VERSIUNI, null)).toBe(null)
    expect(profilPropus(PROFILURI, VERSIUNI, { beneficiar_nume: 'Vechi SA' })).toBe(null)   // profil inactiv
  })
  it('versiunile oferite: doar active, ale profilurilor active, cu etichetă; profilul inactiv și ciorna lipsesc', () => {
    expect(versiuniOferite(PROFILURI, VERSIUNI).map(v => [v.id, v.eticheta])).toEqual([[3, 'Romgaz — v1'], [1, 'Transgaz — conductă — v1']])
  })
})

describe('implicitele de pe server → propunerea configurației (o singură definiție, L19)', () => {
  it('seed-ul Transgaz v1: numerotarea decisă, cele 10 setări necunoscute, {conducta}; payload valid pentru fn_ctc_config_noua', () => {
    const c = configDinImplicite(SEED, OPT)
    expect(c.numerotare).toEqual(NUMEROTARE_S0)
    expect(c.volume).toEqual(['conducta'])
    expect(valideazaSetari(c, OPT)).toEqual([])
    expect(numarNecunoscute(c)).toBe(10)
    expect(c.locul_probelor).toBe('necunoscut')   // nu „intercalate” (varianta veche din client, nedecisă)
  })
  it('fără rând de implicite → totul necunoscut și Conducta; o valoare care nu mai e în listă → necunoscut; volumele fără Conductă o primesc', () => {
    const gol = configDinImplicite(null, OPT)
    expect(numarNecunoscute(gol)).toBe(18)
    expect(gol.volume).toEqual(['conducta'])
    const strain = configDinImplicite({ ...SEED, locul_probelor: 'oriunde', numerotare: { ...NUMEROTARE_S0, pvv: 'altceva' }, volume: ['constructii', 'constructii', 'x'] }, OPT)
    expect(strain.locul_probelor).toBe('necunoscut'); expect(strain.numerotare.pvv).toBe('necunoscut'); expect(strain.volume).toEqual(['conducta', 'constructii'])
    expect(configDinImplicite(SEED, null)).toBeNull()
    expect(impliciteProfil([SEED], 1)).toBe(SEED); expect(impliciteProfil([SEED], 2)).toBe(null); expect(implicitePentru([SEED], '1')).toBe(SEED)
  })
  it('rezumatul pentru ecran: 8 rânduri de numerotare, 10 necunoscute, volumele etichetate', () => {
    const r = rezumatImplicite(SEED, OPT)
    expect(r.numerotare.length).toBe(8); expect(r.setari.length).toBe(10); expect(r.necunoscute).toBe(10); expect(r.volume).toEqual(['Conductă'])
    expect(r.numerotare.find(([e]) => e === 'PVV')[1]).toMatch(/fără număr/)
    expect(rezumatImplicite(null, OPT)).toBe(null)
  })
})

describe('formularul → argumentele RPC-ului (o singură formă; serverul decide)', () => {
  const f = { proiect_id: '5', template_id: '10', profil_versiune_id: 1, denumire_obiectiv: '  Cartea unu  ', beneficiar_nume: ' Transgaz ', numar_contract: '', data_contract: '2026-01-15', localitate: 'Ploiești', judet: '', tronsoane: [' T1 ', 'Mal drept'] }
  it('valid: textele curățate, goale = null, contractul din proiect, profilul numeric, tronsoanele curățate', () => {
    expect(pregatesteCarteNoua(f, { proiecte: PROIECTE, templates: TEMPLATES, versiuni: VERSIUNI }).args).toEqual({
      p_profil_versiune_id: 1, p_proiect_id: 5, p_contract_id: 77, p_template_id: 10, p_denumire_obiectiv: 'Cartea unu', p_beneficiar_nume: 'Transgaz', p_numar_contract: null,
      p_data_contract: '2026-01-15', p_localitate: 'Ploiești', p_judet: null, p_tronsoane: ['T1', 'Mal drept'],
    })
    const faraProiect = pregatesteCarteNoua({ ...f, proiect_id: '', profil_versiune_id: '' }, { proiecte: PROIECTE, templates: TEMPLATES, versiuni: VERSIUNI }).args
    expect([faraProiect.p_proiect_id, faraProiect.p_contract_id, faraProiect.p_profil_versiune_id]).toEqual([null, null, null])
  })
  it('refuzuri de confort: denumire goală, template lipsă, proiect dispărut, profil inactiv (ciorna), dubluri, lungimi, data', () => {
    const o = { proiecte: PROIECTE, templates: TEMPLATES, versiuni: VERSIUNI }
    expect(pregatesteCarteNoua({ ...f, denumire_obiectiv: '  ' }, o).erori).toEqual(['denumirea obiectivului e obligatorie'])
    expect(pregatesteCarteNoua({ ...f, template_id: '' }, o).erori).toEqual(['alege un template (beneficiar) activ'])
    expect(pregatesteCarteNoua({ ...f, proiect_id: '99' }, o).erori).toEqual(['proiectul ales nu mai e în listă'])
    expect(pregatesteCarteNoua({ ...f, profil_versiune_id: 2 }, o).erori).toEqual(['versiunea de profil aleasă nu e activă'])
    expect(pregatesteCarteNoua({ ...f, tronsoane: ['T1', ' T1'] }, o).erori).toEqual(['tronsoanele / probele au dubluri'])
    expect(pregatesteCarteNoua({ ...f, beneficiar_nume: 'b'.repeat(201) }, o).erori).toEqual(['beneficiarul depășește 200 de caractere'])
    expect(pregatesteCarteNoua({ ...f, data_contract: '15.01.2026' }, o).erori).toEqual(['data contractului are forma AAAA-LL-ZZ'])
  })
  it('argumentele unei intenții păstrate = cheia + payload-ul, identice la retrimitere', () => {
    const args = pregatesteCarteNoua(f, { proiecte: PROIECTE, templates: TEMPLATES, versiuni: VERSIUNI }).args
    expect(argumenteCreare({ cheie: 'k1', payload: args })).toEqual({ p_cheie: 'k1', ...args })
  })
})

describe('rezultatul și refuzurile (L05 / L18)', () => {
  it('descrierea rezultatului: configurația + regulile; lipsurile explicate, nu tăcute; răspuns fără carte = eroare', () => {
    const ok = descriereRezultat({ carte_id: 9, carte: { id: 9 }, profil: { cod: 'transgaz', versiune: 1 }, configuratie_id: 3, configuratie_versiune: 1, reguli_id: 4, reguli_versiune: 1 })
    expect(ok).toMatchObject({ ok: true, carteId: 9, cuConfiguratie: true })
    expect(ok.text).toBe('Carte creată: configurația v1 din implicitele profilului transgaz v1; regulile PVLA v1 din implicitele profilului.')
    expect(descriereRezultat({ carte_id: 9, carte: {}, configuratie_lipsa: 'fara_profil' }).text).toMatch(/fără configurație \(nu s-a ales un profil/)
    expect(descriereRezultat({ carte_id: 9, carte: {}, profil: { cod: 'dryx', versiune: 1 }, configuratie_lipsa: 'profil_fara_implicite' }).text).toMatch(/profilul dryx v1 nu are implicite/)
    expect(descriereRezultat({ carte_id: 9, carte: {}, profil: { cod: 'transgaz', versiune: 1 }, configuratie_lipsa: 'carte_fara_proiect', reguli_lipsa: 'carte_fara_proiect' }).text)
      .toMatch(/fără configurație și fără reguli PVLA \(cartea nu are proiect în Execuție; profilul transgaz v1 se aplică din „Schelet carte” după legarea proiectului\)/)
    expect(descriereRezultat({ carte_id: 9, carte: {}, profil: { cod: 'dryy', versiune: 1 }, configuratie_id: 3, configuratie_versiune: 1, reguli_lipsa: 'profil_fara_implicite' }).text).toMatch(/profilul nu are implicite de reguli/)
    expect(descriereRezultat({ carte_id: 9, carte: {} }).text).toMatch(/motiv necomunicat de server/)
    // fără cartea creată = NU e succes (controlerul păstrează cheia): null, obiect străin, carte_id lipsă / nenumeric / 0, listă
    for (const r of [null, { x: 1 }, { carte_id: 'abc' }, { carte_id: 0 }, { carte_id: null }, [{ carte_id: 9 }], 'text', { carte_id: true }, { carte_id: [9] }, { carte_id: 1.5 }, { carte_id: '09' }, { carte_id: ' 9' }]) {
      expect(descriereRezultat(r).ok).toBe(false)
    }
    expect(descriereRezultat({ carte_id: '9' }).ok).toBe(true); expect(descriereRezultat({ carte_id: 9 }).carteId).toBe(9)
    expect([9, '9', '120'].every(carteIdValid)).toBe(true); expect([true, [9], 1.5, 0, -3, '0', '9a', '', null, undefined, {}].some(carteIdValid)).toBe(false)
  })
  it('decizia: doar 4xx determinist = refuz; 42501 doar la prima trimitere; CT409 = conflict; rețea / 5xx = necunoscut', () => {
    expect(decizieCreare({ code: '22023', status: 400 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieCreare({ code: '23505', status: 409 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieCreare({ code: '42501', status: 403 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieCreare({ code: '42501', status: 403 }, { trimisaAnterior: true })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieCreare({ code: 'CT409', status: 400 })).toEqual({ actiune: 'pastreaza', tip: 'conflict' })
    expect(decizieCreare({ message: 'Failed to fetch' })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieCreare({ code: '22023', status: 503 })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieCreare(null)).toEqual({ actiune: 'scoate', tip: 'ok' })
    // RPC-ul lipsă (migrarea neaplicată) cu 404 = cererea n-a ajuns la funcție: refuz dovedit DOAR la prima trimitere; la retrimitere dovedește doar
    // încercarea curentă (prima a putut fi comisă) = necunoscut; același cod fără status = necunoscut
    expect(decizieCreare({ code: 'PGRST202', status: 404 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieCreare({ code: 'PGRST202', status: 404 }, { trimisaAnterior: true })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieCreare({ code: '42P01', status: 404 }, { trimisaAnterior: true })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieCreare({ code: 'PGRST202' })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
  })
  it('mesajele refuzurilor: 42501 generic, CT409, o singură carte pe proiect, neactivat', () => {
    expect(mesajRefuzCreare({ code: '42501' })).toMatch(/dreptul să creezi/)
    expect(mesajRefuzCreare({ code: 'CT409' })).toMatch(/altă cerere/)
    expect(mesajRefuzCreare({ code: '23505', message: 'ctc: proiectul are deja o carte tehnică (o singură carte pe proiect)' })).toBe('Proiectul are deja o carte tehnică (o singură carte pe proiect).')
    expect(mesajRefuzCreare({ code: 'PGRST202' })).toBe(MESAJ_NEACTIV)
    expect(mesajRefuzCreare({ code: '22023', message: 'ctc: template-ul cărții (beneficiarul) e obligatoriu' })).toMatch(/template-ul/)
    expect(esteNeactivat({ code: 'PGRST205' })).toBe(true); expect(esteNeactivat({ code: '42501' })).toBe(false)
  })
})
