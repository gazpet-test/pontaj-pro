// Logica rubricii „Responsabili CTC” (fără React, fără rețea): starea rândului, ordinea, validările, clasificarea erorilor, cererile (client fals).
// Așteptatul e scris de mână din docs/ctc/S2B_DREPT_CTC.md §1 și §3 (L25), nu din codul testat.
import { describe, it, expect } from 'vitest'
import { aziBucuresti, zileIntre, stareRand, ordoneaza, angajatiDisponibili, valideazaAdaugare, valideazaRetragere, clasificaEroare,
  incarcaRubrica, incarcaAngajati, adaugaResponsabil, retrageResponsabil, MAX_MOTIV } from './ctcResponsabiliUtil.js'

const R = (id, employee_id, o = {}) => ({ id, employee_id, activ: true, de_la: '2026-11-20', pana_la: null, motiv: '', creat_de: 'o', creat_la: '2026-11-20T08:00:00Z', retras_de: null, retras_la: null, retras_motiv: null, ...o })
const RETRAS = (id, employee_id, retras_la) => R(id, employee_id, { activ: false, pana_la: '2026-11-30', retras_de: 'o', retras_la, retras_motiv: 'plecat' })

describe('aziBucuresti / zileIntre (L17: ziua de business Europe/Bucharest)', () => {
  it('23:30 UTC = ziua următoare la București (UTC+2 iarna)', () => {
    expect(aziBucuresti(new Date('2026-12-01T23:30:00Z'))).toBe('2026-12-02')
    expect(aziBucuresti(new Date('2026-12-01T21:30:00Z'))).toBe('2026-12-01')
    expect(aziBucuresti(new Date('2026-07-15T21:30:00Z'))).toBe('2026-07-16')   // vara UTC+3
  })
  it('zileIntre fără fus orar', () => {
    expect(zileIntre('2026-12-01', '2026-12-02')).toBe(1)
    expect(zileIntre('2026-12-01', '2027-12-02')).toBe(366)
    expect(zileIntre('2026-12-01', '2026-11-01')).toBe(-30)
  })
})

describe('stareRand (L18: alt format = necunoscut, nu activ)', () => {
  const azi = '2026-12-01'
  it('activ / viitor / retras', () => {
    expect(stareRand(R(1, 9, { de_la: '2026-12-01' }), azi)).toBe('activ')
    expect(stareRand(R(1, 9, { de_la: '2026-11-01' }), azi)).toBe('activ')
    expect(stareRand(R(1, 9, { de_la: '2026-12-02' }), azi)).toBe('viitor')
    expect(stareRand(RETRAS(1, 9, '2026-11-30T10:00:00Z'), azi)).toBe('retras')
  })
  it('format necunoscut', () => {
    expect(stareRand(null, azi)).toBe('necunoscut')
    expect(stareRand({ activ: 'da', de_la: '2026-12-01' }, azi)).toBe('necunoscut')
    expect(stareRand({ activ: true, de_la: null }, azi)).toBe('necunoscut')
    expect(stareRand({ activ: true, de_la: '01.12.2026' }, azi)).toBe('necunoscut')
  })
})

describe('ordoneaza / angajatiDisponibili', () => {
  const azi = '2026-12-01'
  const nume = { 9: 'POPESCU ION', 8: 'ANDREI ANA', 7: 'ZAMFIR DAN', 6: 'BARBU IOANA' }
  it('activii după nume, apoi viitorii, apoi retrașii cu retragerea cea mai recentă întâi', () => {
    const rows = [R(1, 9), RETRAS(2, 7, '2026-11-10T10:00:00Z'), R(3, 8), R(4, 6, { de_la: '2026-12-15' }), RETRAS(5, 7, '2026-11-29T10:00:00Z')]
    expect(ordoneaza(rows, nume, azi).map(r => r.id)).toEqual([3, 1, 4, 5, 2])
  })
  it('disponibili = fără rând activ, după nume', () => {
    const angajati = [{ id: 9, name: 'POPESCU ION' }, { id: 8, name: 'ANDREI ANA' }, { id: 7, name: 'ZAMFIR DAN' }]
    const rows = [R(1, 9), RETRAS(2, 7, '2026-11-10T10:00:00Z')]
    expect(angajatiDisponibili(angajati, rows).map(a => a.id)).toEqual([8, 7])   // 9 e activ; 7 e retras → se poate re-adăuga
  })
})

describe('validări (aceleași reguli ca RPC-urile)', () => {
  const azi = '2026-12-01'
  it('adăugare: angajat obligatoriu, de_la implicit azi, la cel mult un an; motiv ≤ 500, spațiile reduse', () => {
    expect(valideazaAdaugare({ employeeId: '', deLa: '', motiv: '' }, azi).erori.employeeId).toMatch(/Alege/)
    const v = valideazaAdaugare({ employeeId: '12', deLa: '', motiv: '  responsabil   CTC ' }, azi)
    expect(v.ok).toBe(true)
    expect(v.valori).toEqual({ employeeId: 12, deLa: azi, motiv: 'responsabil CTC' })
    expect(valideazaAdaugare({ employeeId: 12, deLa: '2026-12-15', motiv: '' }, azi).valori.motiv).toBe(null)
    expect(valideazaAdaugare({ employeeId: 12, deLa: '2028-01-01' }, azi).erori.deLa).toMatch(/un an/)
    expect(valideazaAdaugare({ employeeId: 12, deLa: '2025-11-01' }, azi).erori.deLa).toMatch(/un an/)
    expect(valideazaAdaugare({ employeeId: 12, deLa: '15.12.2026' }, azi).erori.deLa).toMatch(/AAAA-LL-ZZ/)
    expect(valideazaAdaugare({ employeeId: 12, motiv: 'm'.repeat(MAX_MOTIV + 1) }, azi).erori.motiv).toMatch(/500/)
    expect(valideazaAdaugare({ employeeId: 12, motiv: 'm'.repeat(MAX_MOTIV) }, azi).ok).toBe(true)
  })
  it('retragere: motivul obligatoriu, ≤ 500', () => {
    expect(valideazaRetragere('   ')).toEqual({ ok: false, eroare: 'Scrie motivul retragerii.', motiv: null })
    expect(valideazaRetragere(null).ok).toBe(false)
    expect(valideazaRetragere(' pleacă  din firmă ')).toEqual({ ok: true, eroare: null, motiv: 'pleacă din firmă' })
    expect(valideazaRetragere('m'.repeat(501)).ok).toBe(false)
  })
})

describe('clasificaEroare (L18 / L05)', () => {
  it('codurile RPC-urilor și ale tabelului', () => {
    expect(clasificaEroare({ code: '42501', message: 'ctc: doar owner-ul schimba rubrica responsabililor CTC' }).tip).toBe('fara_drept')
    expect(clasificaEroare({ code: '23505', message: 'ctc: responsabil_deja_activ' }).tip).toBe('duplicat')
    expect(clasificaEroare({ code: '55000', message: 'ctc: responsabilul e deja retras' }).tip).toBe('stare')
    expect(clasificaEroare({ code: '22023', message: 'ctc: angajat inexistent' })).toEqual({ tip: 'validare', mesaj: 'angajat inexistent' })
    for (const code of ['PGRST202', '42883', 'PGRST205', '42P01']) expect(clasificaEroare({ code, message: 'x' }).tip).toBe('neactivat')
  })
  it('rețea / 5xx / fără cod = necunoscut; alt cod 4xx = eroare', () => {
    expect(clasificaEroare({ message: 'Failed to fetch' }).tip).toBe('necunoscut')
    expect(clasificaEroare({ code: 'X', message: 'ceva' }, 503).tip).toBe('necunoscut')
    expect(clasificaEroare({ code: '22P02', message: 'invalid input' }, 400)).toEqual({ tip: 'eroare', mesaj: 'invalid input' })
  })
})

// client fals: tabele în memorie cu .select/.order/.limit/.gt/.in + rpc
function clientFals({ tabele = {}, rpc = {}, erori = {} } = {}) {
  const apeluri = []
  return {
    apeluri,
    from: tabel => {
      const f = { gt: null, lim: Infinity, in: null }
      const rezultat = () => {
        apeluri.push([tabel, { ...f }])
        if (erori[tabel]) return { data: null, error: erori[tabel] }
        const rows = (tabele[tabel] || []).filter(r => (f.gt == null || r.id > f.gt) && (!f.in || f.in[1].includes(r[f.in[0]]))).sort((a, b) => a.id - b.id).slice(0, Math.min(f.lim, 1000))
        return { data: rows.map(r => ({ ...r })), error: null }
      }
      const q = { select: () => q, order: () => q, gt: (_c, v) => { f.gt = v; return q }, limit: n => { f.lim = n; return q }, in: (c, v) => { f.in = [c, v]; return q },
        then: (res, rej) => Promise.resolve(rezultat()).then(res, rej) }
      return q
    },
    rpc: (nume, args) => { apeluri.push([nume, args]); const r = rpc[nume]; return Promise.resolve(typeof r === 'function' ? r(args) : r ?? { data: null, error: { code: 'PGRST202', message: 'lipsa' } }) },
  }
}

describe('cererile (client fals)', () => {
  it('incarcaRubrica: keyset până la pagina goală + numele angajaților pe bucăți', async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => R(i + 1, 100 + (i % 3)))
    const sb = clientFals({ tabele: { ctc_responsabili: rows, employees: [{ id: 100, name: 'A' }, { id: 101, name: 'B' }, { id: 102, name: 'C' }, { id: 103, name: 'D' }] } })
    const r = await incarcaRubrica(sb)
    expect(r.rows.length).toBe(1500)
    expect(r.nume).toEqual({ 100: 'A', 101: 'B', 102: 'C' })
    expect(sb.apeluri.filter(a => a[0] === 'ctc_responsabili').length).toBe(3)   // 1000 + 500 + pagina goală
  })
  it('incarcaRubrica: eroarea tabelului se aruncă (nu listă goală, L18)', async () => {
    const sb = clientFals({ erori: { ctc_responsabili: { code: '42P01', message: 'relation does not exist' } } })
    await expect(incarcaRubrica(sb)).rejects.toMatchObject({ code: '42P01' })
  })
  it('incarcaAngajati: toți angajații (keyset)', async () => {
    const sb = clientFals({ tabele: { employees: [{ id: 2, name: 'B' }, { id: 1, name: 'A' }] } })
    expect((await incarcaAngajati(sb)).map(a => a.id)).toEqual([1, 2])
  })
  it('adaugaResponsabil / retrageResponsabil: argumentele RPC-urilor; eroarea vine clasificată', async () => {
    const sb = clientFals({ rpc: { fn_ctc_responsabil_adauga: { data: 7, error: null }, fn_ctc_responsabil_retrage: { data: null, error: { code: '55000', message: 'ctc: responsabilul e deja retras' } } } })
    expect(await adaugaResponsabil(sb, { employeeId: 12, deLa: '2026-12-01', motiv: null })).toEqual({ id: 7 })
    expect(sb.apeluri.at(-1)).toEqual(['fn_ctc_responsabil_adauga', { p_employee: 12, p_de_la: '2026-12-01', p_motiv: null }])
    await expect(retrageResponsabil(sb, { id: 7, motiv: 'x' })).rejects.toMatchObject({ cod: '55000', clasificare: { tip: 'stare' } })
    expect(sb.apeluri.at(-1)).toEqual(['fn_ctc_responsabil_retrage', { p_id: 7, p_motiv: 'x' }])
  })
})
