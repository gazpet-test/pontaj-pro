// Gardă statică (audit de noapte 26.12.2026, D1/D3/D5/D6/D8/D14 + lecția L23): PostgREST dă cel mult 1000 de rânduri pe cerere,
// indiferent de .limit(). Orice citire din src/ pe un tabel / o vedere care trece (sau poate trece) de 1000 de rânduri trebuie să
// meargă printr-un ajutor de paginare (citesteToate / citesteToateRange / paginareKeyset / citestePaginat …) sau să fie delimitată explicit
// (.single(), .eq('id'), .limit(N ≤ 1000), head: true). Ce nu e paginat e refuzat aici, cu excepția listei albe EXPLICITE de mai jos
// (fiecare intrare = fișier + tabel + semnătura exactă a lanțului + motiv). O citire nouă nepaginată pe un tabel mare pică testul.
// Scanerul: scripts/citiriNepaginate.mjs (`node scripts/citiriNepaginate.mjs` = inventarul complet, cu clasificarea fiecărei citiri).
import { describe, it, expect } from 'vitest'
import { citiriNepaginate, lantDeLa, clasifica, normalizeaza, inAjutor, RE_FROM, TABELE_MARI } from '../scripts/citiriNepaginate.mjs'
import { LISTA_ALBA } from './citiriFaraPaginareListaAlba.js'

const permis = (c, intrare) => intrare.fisier === c.fisier && (intrare.tabel === '*' || (intrare.tabel === c.tabel && intrare.semn === c.semn))

describe('citiri fără paginare pe tabelele mari (plafonul PostgREST de 1000 de rânduri)', () => {
  const gasite = citiriNepaginate()

  it('parserul de lanțuri: metode, șiruri cu paranteze, comentarii între metode, oprire la sfârșitul lanțului', () => {
    const s = "const x = await supabase.from('pontaj_records').select('a, b(c)') // notă\n  .gte('date', `${d}`).in('employee_id', ids).limit(50000)\nconst y = 1"
    expect(normalizeaza(lantDeLa(s, s.indexOf('.from')))).toBe(".from('pontaj_records') .select('a, b(c)') .gte('date', `${d}`) .in('employee_id', ids) .limit(50000)")
    expect(clasifica(".from('t').select('*').limit(50000)", '')).toBe('nepaginat')
    // review Astra 6.3 P2: o cerere pe poziții FIXE nu e paginare; exact plafonul (1000) = „vreau tot”, tăiat de server → nepaginat; sub plafon = delimitat
    expect(clasifica(".from('t').select('*').limit(1000)", '')).toBe('nepaginat')
    expect(clasifica(".from('t').select('*').limit(999)", '')).toBe('delimitat')
    expect(clasifica(".from('t').select('*').order('id').range(0, 999)", '')).toBe('nepaginat')
    expect(clasifica(".from('t').select('*').order('id').range(0, 4999)", '')).toBe('nepaginat')
    expect(clasifica(".from('t').select('*').order('id').range(0, 49)", '')).toBe('delimitat')
    expect(clasifica(".from('t').select('*').eq('id', 3)", '')).toBe('delimitat')
    expect(clasifica(".from('t').select('id', { count: 'exact', head: true })", '')).toBe('delimitat')
    expect(clasifica(".from('t').select('*').order('id').range(a, b)", '')).toBe('paginat')
    expect(clasifica(".from('t').select('*').eq('x', 1)", 'const r = await citesteToate(() => supabase')).toBe('paginat')
    expect(clasifica(".from('t').insert({ a: 1 }).select()", '')).toBe('scriere')
    expect(clasifica(".from('t').select('*').order('x')", 'const { data } = await supabase')).toBe('nepaginat')
    expect(TABELE_MARI).toContain('pontaj_records')
  })

  it('„paginat prin ajutor” doar dacă .from stă ÎN apelul ajutorului; un ajutor chemat și închis mai devreme în același enunț nu contează (review r1 P2)', () => {
    expect(inAjutor('const r = await citesteToate(() => supabase')).toBe(true)
    expect(inAjutor('const r = await citesteToateCheie(() => supabase.from("x").select("a")')).toBe(true)   // alt .from, tot în ajutor
    expect(inAjutor('recs=(await citesteToateStabil(() => supabase')).toBe(true)                            // r63: citirea dublă pentru salvări / exporturi cu bani
    expect(inAjutor('const a = await citesteToate(() => q(1)), b = await supabase')).toBe(false)      // ajutorul s-a închis
    expect(inAjutor('const r = await altceva(() => supabase')).toBe(false)
    expect(clasifica(".from('t').select('*')", 'const a = await citesteToate(() => q(1)), b = await supabase')).toBe('nepaginat')
  })

  it('LIMITE documentate (teste negative): ce scanerul NU vede — tabel din variabilă, .rpc, listă de id-uri oricât de mare', () => {
    // tabelul dintr-o variabilă nu e găsit deloc (RE_FROM cere literal) — garda e o plasă, nu o dovadă
    const text = "const t = 'pontaj_records'; const { data } = await supabase.from(t).select('*')"
    expect([...text.matchAll(RE_FROM)]).toHaveLength(0)
    expect([..."supabase.from('pontaj_records').select('*')".matchAll(RE_FROM)].map(m => m[1])).toEqual(['pontaj_records'])   // regex-ul exportat chiar găsește literalul
    // .rpc(...) nu e un lanț .from → nu e clasificat (un RPC care întoarce mii de rânduri e tot plafonat la 1000)
    expect([..."const { data } = await supabase.rpc('fn_pontaj_toate', { luna })".matchAll(RE_FROM)]).toHaveLength(0)
    // .in('id', ids) e „delimitat” indiferent de mărimea listei (peste 1000 de id-uri ar fi și ea plafonată — se trimite pe bucăți)
    expect(clasifica(".from('t').select('*').in('id', ids)", '')).toBe('delimitat')
  })

  it('nicio citire nepaginată pe un tabel mare în afara listei albe', () => {
    const neacoperite = gasite.filter(c => !LISTA_ALBA.some(i => permis(c, i)))
    expect(neacoperite, 'citiri nepaginate noi (folosește citesteToate din src/lib/citireCompleta.js sau adaugă intrarea în LISTA_ALBA cu motiv):\n' +
      neacoperite.map(c => `  ${c.fisier}:${c.linie} ${c.tabel} — ${c.semn}`).join('\n')).toEqual([])
  })

  it('lista albă nu are intrări moarte (fiecare potrivește cel puțin o citire) și fiecare are motiv', () => {
    const moarte = LISTA_ALBA.filter(i => !gasite.some(c => permis(c, i)))
    expect(moarte.map(i => `${i.fisier} ${i.tabel} ${i.semn || ''}`)).toEqual([])
    expect(LISTA_ALBA.filter(i => !i.motiv || i.motiv.length < 8)).toEqual([])
  })

  it('reparațiile din audit nu mai apar ca nepaginate', () => {
    const chei = new Set(gasite.map(c => `${c.fisier}|${c.tabel}`))
    for (const k of ['OfertareCantitati.jsx|ofertare_cantitati', 'HrAutorizatiiCitire.jsx|hr_documente_personale',
      'TabDocumentePersonale.jsx|hr_documente_personale', 'DocumenteBulkImportModal.jsx|hr_documente_personale', 'Logistica.jsx|v_audit_split_detail']) {
      expect(chei.has(k), k).toBe(false)
    }
    // Panou / Pontaj: singura citire nepaginată rămasă pe pontaj_records e cea pe O ZI (prezența de azi); cele pe săptămână / lună / 3 zile au dispărut
    const pontajApp = gasite.filter(c => c.fisier === 'App.jsx' && c.tabel === 'pontaj_records')
    expect(pontajApp.map(c => c.semn)).toEqual(pontajApp.map(c => c.semn).filter(s => s.includes(".eq('date',today)")))
    expect(pontajApp.some(c => c.semn.includes('.limit(50000)') || c.semn.includes(".gte('date'"))).toBe(false)
  })
})
