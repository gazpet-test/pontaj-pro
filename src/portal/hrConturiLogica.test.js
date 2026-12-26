// Ecranul HR „Conturi portal” (F1c): logica pură + verificări statice față de migrarea 20270306b (RPC-uri existente, drepturi, fără tabele).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  toateConturile, stareCont, actiuni, filtreaza, valideazaMotiv, mesaj, rezultat, rezultatEdge, cheieCreare, stergeCheieCreare, CHEIE_CREARE, areCheieCreare,
  adresaActivare, expiraText, RPC_CONTURI, etichetaTelefon, clasificaSonda, stareCreare, corpEroare, SONDA_CREARE, MOTIVE_CREARE
} from './hrConturiLogica.js'

const ROOT = join(__dirname, '..', '..')
const citeste = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r/g, '')
const MIG = citeste('supabase/migrations/20270306b_portal_f1c_login_conturi.sql')
const MIG19 = citeste('supabase/migrations/20261119a_portal_teren_provisioning.sql')
const ECRAN = citeste('src/HrConturiPortal.jsx')

const rand = (o = {}) => ({ employee_id: 1, nume: 'A B', activ: true, eligibil: true, cont_erp: false, cont_stare: null, provisioning_stare: null,
  propunere_id: null, propunere_versiune: null, telefon_stare: 'neconfirmat', telefon_final: '123', pin_setat: false, dispozitive: [], ...o })

describe('starea contului si actiunile', () => {
  it('starile, in ordinea de prioritate', () => {
    expect(stareCont(rand({ cont_erp: true, propunere_id: 3 }))).toBe('cont_erp')
    expect(stareCont(rand({ propunere_id: 3 }))).toBe('propus')
    expect(stareCont(rand())).toBe('fara_cont')
    expect(stareCont(rand({ eligibil: false }))).toBe('neeligibil')
    expect(stareCont(rand({ cont_stare: 'activ' }))).toBe('neactivat')
    expect(stareCont(rand({ cont_stare: 'activ', dispozitive: [{ id: 'x' }] }))).toBe('activ')
    expect(stareCont(rand({ cont_stare: 'revocat' }))).toBe('revocat')
    expect(stareCont(rand({ provisioning_stare: 'rezervat' }))).toBe('in_creare')
  })
  it('crearea e oprita fara verificarea edge-ului (implicit) si pornita doar cu sonda activa', () => {
    expect(actiuni(rand({ propunere_id: 3 })).creeaza).toBe(false)
    expect(actiuni(rand({ propunere_id: 3 }), false, true).creeaza).toBe(true)
  })
  it('„In creare” cu cheia locala = se poate CONTINUA aceeasi creare (nu dispare butonul); fara cheie = nu (rezervarea altcuiva)', () => {
    const r = rand({ provisioning_stare: 'rezervat' })
    expect(stareCont(r)).toBe('in_creare')
    expect(actiuni(r, true).continua).toBe(true)
    expect(actiuni(r, false).continua).toBe(false)
    expect(actiuni(r, true).creeaza).toBe(false)
    expect(actiuni(r, true, true).creeaza).toBe(true)
    expect(actiuni(r, false, true).creeaza).toBe(false)
  })
  it('codurile doar pe cont activ si eligibil; telefonul confirmabil doar daca exista in fisa', () => {
    expect(actiuni(rand()).codHartie).toBe(false)
    expect(actiuni(rand({ cont_stare: 'activ' })).codHartie).toBe(true)
    expect(actiuni(rand({ cont_stare: 'activ', eligibil: false })).codQr).toBe(false)
    expect(actiuni(rand({ telefon_stare: 'lipsa' })).confirmaTelefon).toBe(false)
    expect(actiuni(rand({ telefon_stare: 'duplicat' })).confirmaTelefon).toBe(true)
    expect(actiuni(rand({ cont_erp: true })).confirmaTelefon).toBe(false)
    expect(actiuni(rand({ propunere_id: 2 })).respinge).toBe(true)
  })
  it('propunerea deschisa pe o fisa care are deja cont: actiunea „rezolva” si ramane in „De lucru”', () => {
    const r = rand({ employee_id: 9, propunere_id: 3, cont_stare: 'activ', dispozitive: [{ id: 'd' }] })
    expect(stareCont(r)).toBe('activ')
    expect(actiuni(r).rezolva).toBe(true)
    expect(actiuni(rand({ propunere_id: 3 })).rezolva).toBe(false)
    expect(filtreaza([r], 'de_lucru')).toHaveLength(1)
  })
  it('filtrele', () => {
    const r = [rand({ employee_id: 1, propunere_id: 1 }), rand({ employee_id: 2, cont_stare: 'activ', dispozitive: [{ id: 'd' }] }), rand({ employee_id: 3 })]
    expect(filtreaza(r, 'de_lucru').map(x => x.employee_id)).toEqual([1])
    expect(filtreaza(r, 'active').map(x => x.employee_id)).toEqual([2])
    expect(filtreaza(r, 'toate')).toHaveLength(3)
  })
  it('etichetele telefonului nu contin numarul', () => {
    for (const s of ['confirmat', 'neconfirmat', 'duplicat', 'invalid', 'lipsa']) expect(etichetaTelefon(s)).not.toMatch(/[0-9]{3}/)
  })
})

describe('paginarea keyset (L23)', () => {
  it('pana la pagina goala, crescator pe employee_id', async () => {
    const pagini = [[{ employee_id: 1 }, { employee_id: 4 }], [{ employee_id: 7 }], []]
    const apeluri = []
    const r = await toateConturile(async (dupa, lim) => { apeluri.push([dupa, lim]); return { data: pagini.shift() } }, () => true, 2)
    expect(r.map(x => x.employee_id)).toEqual([1, 4, 7])
    expect(apeluri).toEqual([[null, 2], [4, 2], [7, 2]])
  })
  it('ordinea gresita sau eroarea = eroare vizibila, nu lista taiata', async () => {
    await expect(toateConturile(async () => ({ data: [{ employee_id: 5 }, { employee_id: 3 }] }))).rejects.toThrow(/Ordinea/)
    await expect(toateConturile(async () => ({ error: new Error('PORTAL_ACCESS_DENIED') }))).rejects.toThrow('PORTAL_ACCESS_DENIED')
    await expect(toateConturile(async () => ({ data: null }))).rejects.toThrow(/neașteptat/)
  })
  it('ecranul demontat: rezultatul nu se aplica', async () => {
    expect(await toateConturile(async () => ({ data: [] }), () => false)).toBe(null)
  })
})

describe('rezultatele si mesajele (L05 / L18)', () => {
  it('RPC: ok / conflict / refuz / necunoscut', () => {
    expect(rezultat({ data: {}, error: null, status: 200 })).toBe('ok')
    expect(rezultat({ error: { message: 'PORTAL_CONFLICT' }, status: 409 })).toBe('conflict')
    expect(rezultat({ error: { message: 'PORTAL_ACCESS_DENIED' }, status: 403 })).toBe('refuz')
    for (const st of [0, 500, 503, 408, 429, undefined]) expect(rezultat({ error: { message: 'x' }, status: st })).toBe('necunoscut')
  })
  it('edge-ul de creare: doar finalizat = ok; 4xx = refuz; altfel necunoscut', () => {
    expect(rezultatEdge({ data: { ok: true, stare: 'finalizat' }, error: null })).toBe('ok')
    expect(rezultatEdge({ data: { ok: true, stare: 'creat' }, error: null })).toBe('necunoscut')
    expect(rezultatEdge({ error: { context: { status: 409 } } })).toBe('refuz')
    expect(rezultatEdge({ error: { context: { status: 503 } } })).toBe('necunoscut')
    expect(rezultatEdge({ error: { message: 'Failed to fetch' } })).toBe('necunoscut')
  })
  it('mesajele nu expun erori brute', () => {
    expect(mesaj({ message: 'PORTAL_TELEFON_DIFERIT' })).toMatch(/nu e cel din fișă/)
    expect(mesaj({ message: 'duplicate key value violates unique constraint "x"' })).not.toMatch(/duplicate|constraint/)
  })
  it('motivul', () => {
    expect(valideazaMotiv('  ')).toBeTruthy()
    expect(valideazaMotiv('x'.repeat(301))).toBeTruthy()
    expect(valideazaMotiv('telefon pierdut')).toBe(null)
  })
})

describe('cheia de idempotenta a crearii (L04 / L05)', () => {
  const stocare = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m } }
  it('aceeasi cheie pana la rezultat cert, pe fisa', () => {
    const s = stocare(); let n = 0
    const uuid = () => `00000000-0000-4000-8000-00000000000${++n}`
    const a = cheieCreare(s, 5, uuid), b = cheieCreare(s, 5, uuid), c = cheieCreare(s, 6, uuid)
    expect(a).toBe(b); expect(c).not.toBe(a)
    stergeCheieCreare(s, 5)
    expect(cheieCreare(s, 5, uuid)).not.toBe(a)
    expect(JSON.parse(s.getItem(CHEIE_CREARE))['6']).toBe(c)
  })
  it('stocarea care nu pastreaza = nicio cheie (nu se trimite nimic)', () => {
    expect(cheieCreare({ getItem: () => '{}', setItem: () => {} }, 1)).toBe(null)
    expect(cheieCreare({ getItem: () => '{x', setItem: () => {} }, 1)).toBe(null)
    expect(cheieCreare({ getItem: () => '{}', setItem: () => { throw new Error('plin') } }, 1)).toBe(null)
    expect(cheieCreare(null, 1)).toBe(null)
    expect(areCheieCreare(null, 1)).toBe(false)
  })
})

describe('codul de activare', () => {
  it('adresa din QR are doar codul, în fragment (nu pleacă la server / în Referer)', () => {
    expect(adresaActivare('https://x.ro', 'AB2C-3')).toBe('https://x.ro/portal#cod=AB2C-3')
  })
  it('expirarea', () => {
    const acum = new Date('2027-01-01T10:00:00Z')
    expect(expiraText('2027-01-01T10:05:00Z', acum)).toBe('expiră în 5 min')
    expect(expiraText('2027-01-01T09:00:00Z', acum)).toBe('expirat')
    expect(expiraText('2027-01-08T10:00:00Z', acum)).toBe('expiră în 7 zile')
  })
})

describe('static: ecranul fata de migrare', () => {
  const apelate = [...ECRAN.matchAll(/rpc\('([a-z_0-9]+)'/g)].map(m => m[1])
  it('apeleaza doar RPC-urile declarate, toate existente si executabile de authenticated', () => {
    expect(apelate.length).toBeGreaterThan(5)
    for (const f of apelate) {
      expect(RPC_CONTURI).toContain(f)
      const inF1c = MIG.includes(`CREATE FUNCTION public.${f}(`) && new RegExp(`GRANT EXECUTE ON FUNCTION[^;]*public\\.${f}\\([^;]*TO authenticated;`).test(MIG)
      const in19a = f === 'fn_portal_cont_pregateste' && /GRANT EXECUTE ON FUNCTION public\.fn_portal_cont_pregateste\(integer,uuid\) TO authenticated;/.test(MIG19)
      expect(inF1c || in19a, f).toBe(true)
    }
  })
  it('argumentele trimise = numele parametrilor din migrare', () => {
    const semn = f => { const m = MIG.match(new RegExp(`CREATE FUNCTION public\\.${f}\\(([^)]*)\\)`)); return m ? m[1].split(',').map(x => x.trim().split(' ')[0]) : null }
    for (const m of ECRAN.matchAll(/rpc\('(fn_portal_(?:conturi_lista|activare_emite|telefon_confirma|dispozitiv_revoca|acces_reseteaza|propunere_inchide))', \{([^}]*)\}/g)) {
      const chei = [...m[2].matchAll(/(p_[a-z_]+):/g)].map(x => x[1])
      expect(chei.sort(), m[1]).toEqual([...semn(m[1])].sort())
    }
  })
  it('fara acces direct la tabele, fara service_role, fara date de pontaj', () => {
    expect(ECRAN).not.toMatch(/\.from\(/)
    expect(ECRAN).not.toMatch(/service_role|SERVICE_ROLE/)
    expect(ECRAN).not.toMatch(/pontaj_records|check_in|diurna/)
  })
})
