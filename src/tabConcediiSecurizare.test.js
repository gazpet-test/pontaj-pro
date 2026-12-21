// Testele securizarii cererilor de concediu (migrarea 20270304a) pe partea de ecran:
//   (1) static pe src/TabConcedii.jsx: nicio scriere directa pe hr_cereri_concediu (insert / update / delete / upsert), citirea select('*')
//       ramasa, cele 6 RPC-uri apelate cu parametrii lor, ordinea pasilor la stergere (BD intai, fisierele dupa) si la importul scanat
//       (creare → urcare → legatura; stergere DOAR la refuz clar);
//   (2) regula L05 a urcarii (src/concediiHr.js): ce e „definitiv” si ce e „ambiguu” (asteptat scris de mana din brief, L25), caile fisierelor
//       (aceeasi forma pe care o cere fn_concediu_hr_seteaza_fisier) si textele refuzurilor.
// Comportamentul RPC-urilor in BD: supabase/tests/hr_cereri_concediu_securizare.test.sql (PGlite: scripts/pglite/test_hr_cereri_concediu_securizare_local.mjs).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { clasificaEroareUpload, mesajConcedii, ceruReincarcare, caleScan, calePdf } from './concediiHr.js'

const SURSA = readFileSync(new URL('./TabConcedii.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
// fara comentarii, ca un text din comentariu sa nu treaca drept cod
const COD = SURSA.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
const MIG = readFileSync(new URL('../supabase/migrations/20270304a_hr_cereri_concediu_securizare.sql', import.meta.url), 'utf8').replace(/\r/g, '')
// F1b (portalul angajatului): deciziile / perioada / reasignarea trec pe RPC-urile cu versiune din 20270305a (cele 3 vechi sunt retrase de 20270305b)
const MIG_F1 = readFileSync(new URL('../supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql', import.meta.url), 'utf8').replace(/\r/g, '')

// corpul unei functii din componenta: de la `const nume = async` pana la urmatoarea definitie de acelasi nivel
function corp(nume) {
  const i = COD.indexOf(`const ${nume} = async`)
  if (i < 0) throw new Error('lipseste ' + nume)
  const j = COD.indexOf('\n  const ', i + 10)
  return COD.slice(i, j < 0 ? undefined : j)
}
function corpModal(nume) {
  const i = COD.indexOf(`function ${nume}(`)
  if (i < 0) throw new Error('lipseste ' + nume)
  const j = COD.indexOf('\nfunction ', i + 10)
  return COD.slice(i, j < 0 ? undefined : j)
}
const RPC = ['fn_concediu_hr_creeaza', 'fn_concediu_hr_seteaza_fisier', 'fn_concediu_hr_sterge', 'fn_concediu_hr_sterge_import_esuat']
const RPC_F1 = ['fn_concediu_hr_decide', 'fn_concediu_hr_perioada', 'fn_concediu_hr_reasigneaza']
const RETRASE = ['fn_concediu_hr_semneaza', 'fn_concediu_hr_respinge', 'fn_concediu_hr_actualizeaza_perioada']

describe('TabConcedii.jsx — scrierile doar prin RPC', () => {
  it('nicio scriere directa pe hr_cereri_concediu (insert / update / delete / upsert), oricum ar fi inlantuita', () => {
    const apeluri = [...COD.matchAll(/\.from\(\s*['"`]hr_cereri_concediu['"`]\s*\)([\s\S]{0,200})/g)].map(m => m[1])
    // doua citiri: lista (pe pagini) si recitirea randului dupa aprobarea HR (pentru PDF)
    expect(apeluri.length).toBe(2)
    for (const rest of apeluri) expect(rest).toMatch(/^\.select\('\*'\)/)
    expect(COD).not.toMatch(/hr_cereri_concediu['"`]\s*\)\s*\.(insert|update|delete|upsert)/)
  })
  it('citirea ramane select(*) directa, pe pagini keyset (L23: plafonul de 1000 de randuri)', () => {
    expect(COD).toMatch(/let q = supabase\.from\('hr_cereri_concediu'\)\.select\('\*'\)\.order\('id', \{ ascending:false \}\)\.limit\(lim\)\n\s*if \(dupa != null\) q = q\.lt\('id', dupa\)/)
    expect(COD).toMatch(/toatePaginile\(\(dupa, lim\) => \{/)
  })
  it('apeleaza RPC-urile pastrate (20270304a) si pe cele cu versiune (20270305a), cu parametrii semnaturii', () => {
    for (const f of RPC) {
      expect(COD).toContain(`supabase.rpc('${f}'`)
      expect(MIG).toContain(`CREATE FUNCTION public.${f}(`)
    }
    for (const f of RPC_F1) {
      expect(COD).toMatch(new RegExp(`(supabase\\.rpc|apelRpc)\\('${f}'`))
      expect(MIG_F1).toContain(`CREATE FUNCTION public.${f}(`)
    }
    for (const f of RETRASE) expect(COD).not.toContain(`'${f}'`)
    // numele parametrilor trimisi = numele din semnatura SQL (PostgREST potriveste dupa nume)
    const params = { fn_concediu_hr_creeaza: ['p_employee_id', 'p_data_start', 'p_data_sfarsit', 'p_nr_zile', 'p_sursa', 'p_aprobator', 'p_observatii'],
      fn_concediu_hr_seteaza_fisier: ['p_id', 'p_camp', 'p_cale'], fn_concediu_hr_sterge: ['p_id'], fn_concediu_hr_sterge_import_esuat: ['p_id'],
      fn_concediu_hr_decide: ['p_cerere', 'p_pas', 'p_motiv', 'p_stare_asteptata', 'p_versiune_asteptata'],
      fn_concediu_hr_perioada: ['p_cerere', 'p_data_start', 'p_data_sfarsit', 'p_stare_asteptata', 'p_versiune_asteptata'],
      fn_concediu_hr_reasigneaza: ['p_cerere', 'p_aprobator_nou', 'p_motiv', 'p_stare_asteptata', 'p_aprobator_anterior_asteptat', 'p_versiune_asteptata'] }
    for (const [f, lista] of Object.entries(params)) {
      const sursa = RPC_F1.includes(f) ? MIG_F1 : MIG
      const sem = sursa.slice(sursa.indexOf(`CREATE FUNCTION public.${f}(`)).split(')')[0]
      for (const p of lista) expect(sem).toContain(p + ' ')
      const gasite = [...COD.matchAll(new RegExp(`(?:supabase\\.rpc|apelRpc)\\('${f}', \\{([^}]*)\\}`, 'g'))]
      expect(gasite.length).toBeGreaterThan(0)
      for (const m of gasite) {
        const trimise = [...m[1].matchAll(/(p_[a-z_]+):/g)].map(x => x[1]).sort()
        expect(trimise).toEqual([...lista].sort())
      }
    }
  })
  it('identitatea semnaturii nu mai vine din ecran (fara semnat_*_de trimise)', () => {
    expect(COD).not.toMatch(/semnat_(mp|hr)_de\s*:/)
    expect(corp('semneaza')).not.toMatch(/p_[a-z_]*: profile\.id/)
  })
  it('stergerea: intai RPC-ul, apoi fisierele, pe caile randului intors de server', () => {
    const s = corp('stergeCerere')
    const iRpc = s.indexOf("supabase.rpc('fn_concediu_hr_sterge'"), iRm = s.indexOf('.remove(')
    expect(iRpc).toBeGreaterThan(0)
    expect(iRm).toBeGreaterThan(iRpc)
    expect(s).toMatch(/sters\?\.pdf_path, sters\?\.scan_path/)
    expect(s).not.toMatch(/\[c\.pdf_path, c\.scan_path\]/)
  })
  it('semnarea HR regenereaza PDF-ul din randul RECITIT dupa aprobare (fn_concediu_hr_decide intoarce doar id / stare / versiune)', () => {
    const s = corp('semneaza')
    const iDec = s.indexOf("apelRpc('fn_concediu_hr_decide'"), iCit = s.indexOf(".from('hr_cereri_concediu').select('*').eq('id', c.id)"), iPdf = s.indexOf('regeneratePdf(rand)')
    expect(iDec).toBeGreaterThan(0)
    expect(iCit).toBeGreaterThan(iDec)
    expect(iPdf).toBeGreaterThan(iCit)
    expect(s).toMatch(/rand\.status !== 'aprobata'/)
  })
  it('importul scanat: creare → urcare → legatura; stergere doar la refuz clar, altfel cererea ramane', () => {
    const s = corpModal('ImportScanModal')
    const iCreeaza = s.indexOf("supabase.rpc('fn_concediu_hr_creeaza'"), iUp = s.indexOf('.upload('), iSet = s.indexOf("supabase.rpc('fn_concediu_hr_seteaza_fisier'")
    expect(iCreeaza).toBeGreaterThan(0)
    expect(iUp).toBeGreaterThan(iCreeaza)
    expect(iSet).toBeGreaterThan(iUp)
    // stergerea e conditionata de clasificarea 'definitiv', e SINGURA stergere din modal si foloseste RPC-ul de compensare
    // (sterge doar cererea neatinsa a apelantului; r1 Jakarinos P1), nu stergerea obisnuita
    const iSterge = s.indexOf("supabase.rpc('fn_concediu_hr_sterge_import_esuat'")
    expect(iSterge).toBeGreaterThan(iUp)
    expect(s.lastIndexOf("clasificaEroareUpload(eUp) === 'definitiv'", iSterge)).toBeGreaterThan(iUp)
    expect(s.split("supabase.rpc('fn_concediu_hr_sterge_import_esuat'").length).toBe(2)
    expect(s).not.toContain("supabase.rpc('fn_concediu_hr_sterge'")
    expect(s).not.toMatch(/\.remove\(/)
    expect(s).toMatch(/Cererea a fost creată, încărcarea PDF-ului nu e confirmată — reîncearcă din cerere/)
  })
  it('editarea perioadei: la conflict / cerere disparuta modalul se inchide si lista se reincarca', () => {
    const s = corpModal('EditCerereModal')
    expect(s).toMatch(/if \(r === 'conflict'\) onConflict\(/)
    expect(s).toMatch(/else if \(r === 'necunoscut'\) onConflict\(/)
    expect(COD).toMatch(/onConflict=\{\(msg, e\) => \{ const c0 = editC; setEditC\(null\); if \(e\) arataEroare\('Eroare: ', e, c0\); else \{ loadAll\(\); showToast\(msg, 'error'\) \} \}\}/)
  })
  it('reincercarea din cerere urca pe aceeasi cale si leaga fisierul prin RPC (fara stergere)', () => {
    const s = corp('ataseazaScan')
    expect(s).toMatch(/const path = caleScan\(c\)/)
    expect(s.indexOf("supabase.rpc('fn_concediu_hr_seteaza_fisier'")).toBeGreaterThan(s.indexOf('.upload('))
    expect(s).not.toMatch(/fn_concediu_hr_sterge|\.remove\(/)
    expect(COD).toMatch(/isHR && eScan && !c\.scan_path && \(/)
  })
})

describe('regula L05 a urcarii scanului (clasificaEroareUpload)', () => {
  const api = (status) => Object.assign(new Error('x'), { name: 'StorageApiError', status })
  it('refuz clar (4xx fara 408 / 429) = definitiv', () => {
    for (const s of [400, 401, 403, 404, 409, 413, 415, 422]) expect(clasificaEroareUpload(api(s))).toBe('definitiv')
  })
  it('timeout / limitare / server / retea / necunoscut = ambiguu', () => {
    for (const s of [408, 429, 500, 502, 503, 504]) expect(clasificaEroareUpload(api(s))).toBe('ambiguu')
    expect(clasificaEroareUpload(Object.assign(new Error('Failed to fetch'), { name: 'StorageUnknownError' }))).toBe('ambiguu')
    expect(clasificaEroareUpload(new TypeError('NetworkError when attempting to fetch resource.'))).toBe('ambiguu')
    expect(clasificaEroareUpload({ name: 'StorageApiError', status: '403' })).toBe('definitiv')
    expect(clasificaEroareUpload({ name: 'StorageApiError', status: undefined })).toBe('ambiguu')
    expect(clasificaEroareUpload({ name: 'AbortError' })).toBe('ambiguu')
    expect(clasificaEroareUpload({ status: 400 })).toBe('ambiguu') // fara marca StorageApiError nu stim ca a raspuns stocarea
  })
  it('fara eroare = nimic de clasificat', () => {
    expect(clasificaEroareUpload(null)).toBe(null)
  })
})

describe('caile fisierelor si textele refuzurilor', () => {
  it('caile = forma ceruta de fn_concediu_hr_seteaza_fisier', () => {
    expect(caleScan({ employee_id: 203, id: 1104 })).toBe('concedii/203/scan_1104.pdf')
    expect(calePdf({ employee_id: 203, id: 1104, an: 2027 })).toBe('concedii/203/2027_cerere_1104.pdf')
    // aceeasi regula ca in migrare (regex-ul / egalitatea din RPC)
    expect(MIG).toContain("'/[0-9]{4}_cerere_' || v_vechi.id || '[.]pdf$'")
    expect(MIG).toContain("'concedii/' || v_vechi.employee_id || '/scan_' || v_vechi.id || '.pdf'")
  })
  it('refuzurile au text pe intelesul HR, iar conflictul / disparitia cer reincarcarea listei', () => {
    expect(mesajConcedii({ message: 'CONFLICT_STARE', hint: 'x' })).toMatch(/modificată între timp/)
    expect(mesajConcedii({ message: 'CONCEDII_FARA_DREPT' })).toMatch(/Doar HR/)
    expect(mesajConcedii({ message: 'COD_NOU', hint: 'Textul din BD' })).toBe('Textul din BD')
    expect(mesajConcedii({ message: 'altceva' })).toBe('altceva')
    expect(ceruReincarcare({ message: 'CONFLICT_STARE' })).toBe(true)
    expect(ceruReincarcare({ message: 'CERERE_INEXISTENTA' })).toBe(true)
    expect(ceruReincarcare({ message: 'PERIOADA_INVALIDA' })).toBe(false)
    expect(ceruReincarcare(null)).toBe(false)
  })
  it('fiecare cod de refuz din migrare are text in ecran', () => {
    const coduri = new Set([...MIG.matchAll(/RAISE EXCEPTION '([A-Z_]+)' USING ERRCODE/g)].map(m => m[1]))
    coduri.delete('JURNAL_DOAR_ADAUGARE') // nu ajunge la ecran (doar UPDATE / DELETE pe jurnal)
    coduri.delete('ROL_INVALID'); coduri.delete('CAMP_INVALID') // valori fixe din cod, nu din ce scrie omul
    for (const c of coduri) expect(mesajConcedii({ message: c, hint: '__hint__' })).not.toBe('__hint__')
  })
})
