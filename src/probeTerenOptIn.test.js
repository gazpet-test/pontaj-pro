// Deschiderea Probe teren pentru rolul teren (migrarea 20270307b, NEAPLICATA): teste statice si de logica, fara retea.
//   * ecranul Probe nu mai citeste direct tabelele (niciun .from() in afara de bucket-ul pozelor); RPC-urile din cod = cele din migrare;
//   * GRANT-urile migrarii = exact lista RPC-urilor ecranului (citiri + scrieri), completarea NU e a lui teren;
//   * corpurile redefinite: payload-ul catre writer VERBATIM (idempotenta pe cheie), crearea = corpul 20261115a cu inlocuirile declarate;
//   * revenirea repune VERBATIM corpurile 20261114a / 20261115a;
//   * forma raspunsurilor (eroare != lista goala) si eticheta utilajului din coloanele reale.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ERORI, RPC_CITIRI, RPC_SCRIERI, codEroare, etichetaUtilaj, lista, mesajEroare, stareProba } from './probeTerenLogica.js'

const citeste = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r/g, '')
const MIG = citeste('supabase/migrations/20270307b_probe_teren_opt_in_teren.sql')
const REV = citeste('supabase/revenire/20270307b_probe_teren_opt_in_teren_ROLLBACK.sql')
const M1114 = citeste('supabase/migrations/20261114a_probe_teren.sql')
const M1115 = citeste('supabase/migrations/20261115a_probe_teren_faze.sql')
const ECRAN = citeste('src/ProbeTerenMobil.jsx')
const LANSATOR = citeste('src/AppMobilManageri.jsx')

// corpul (textul dintre tag-urile dolar) al functiei care incepe cu `antet`, intr-un fisier SQL
function corp(text, antet) {
  const i = text.indexOf(antet)
  assert.ok(i >= 0 && text.indexOf(antet, i + 1) < 0, 'antetul nu e unic: ' + antet)
  const t = text.slice(i).match(/\nAS (\$[A-Za-z0-9_]*\$)/)
  assert.ok(t, 'lipseste corpul: ' + antet)
  const a = i + t.index + t[0].length
  return text.slice(a, text.indexOf(t[1], a))
}
const payload = c => c.match(/public\.probe_teren_scrie\(('[a-z_]+',p_calc_id,jsonb_build_object\([\s\S]*?\),p_cheie)\)/)?.[1]

describe('ecranul Probe citeste doar prin functii (20270307b)', () => {
  it('niciun .from() pe tabele; doar bucket-ul pozelor', () => {
    const froms = [...ECRAN.matchAll(/([A-Za-z_.]*)\.from\(([^)]*)\)/g)].map(m => m[1] + '|' + m[2])
    assert.deepEqual(froms, ["sb.storage|'probe-citiri'", "sb.storage|'probe-citiri'"])
    for (const t of ['executie_proiecte', 'logistica_active', 'executie_tronsoane', 'probe_calcule', 'probe_oferte', 'contracte_terti',
      'probe_exec_utilaje', 'probe_log_executie', 'v_probe_raport']) assert.ok(!new RegExp(`['"]${t}['"]`).test(ECRAN), 'tabel citit direct: ' + t)
    assert.ok(!/supabase\.(rpc|from|storage)/.test(ECRAN), 'ecranul foloseste clientul primit (sb), nu clientul global direct')
  })
  it('RPC-urile din cod = cele din migrare (citiri) + scrierile existente', () => {
    const dinCod = [...new Set([...ECRAN.matchAll(/sb\.rpc\('([a-z_]+)'/g)].map(m => m[1]))].sort()
    assert.deepEqual(dinCod, [...RPC_CITIRI].sort())
    assert.ok(/sb\.rpc\(op\.nom, op\.args\)/.test(ECRAN), 'scrierile trec prin operatia validata (RPC_SCRIERI)')
    const create = [...MIG.matchAll(/^CREATE FUNCTION public\.([a-z_]+)\(/gm)].map(m => m[1]).filter(n => n !== 'fn_portal_porti_lipsa_probe').sort()
    assert.deepEqual(create, [...RPC_CITIRI].sort())
    assert.ok(/supabase\.rpc\('probe_teren_acces', \{ p_scriere: true \}\)/.test(LANSATOR) && !/probe_teren_drept/.test(LANSATOR), 'lansatorul /m intreaba acelasi predicat')
  })
  it('GRANT-urile migrarii: citirile pentru authenticated + teren, scrierile ecranului pentru teren, completarea NU', () => {
    const g = [...MIG.matchAll(/^GRANT EXECUTE ON FUNCTION ([\s\S]*?)\n  TO ([a-z, ]+);/gm)].map(m => ({ f: [...m[1].matchAll(/public\.([a-z_]+)\(/g)].map(x => x[1]).sort(), cui: m[2] }))
    assert.equal(g.length, 2)
    assert.deepEqual(g[0], { f: [...RPC_CITIRI].sort(), cui: 'authenticated, teren' })
    assert.deepEqual(g[1], { f: [...RPC_SCRIERI].map(n => n).sort(), cui: 'teren' })
    assert.ok(!RPC_SCRIERI.includes('fn_probe_completeaza_executie'))
    assert.ok(!/GRANT[^;]*(probe_teren_drept|probe_teren_bazin|probe_teren_norma|probe_teren_referinta_exista|probe_teren_statii_externe|fn_probe_completeaza_executie)[^;]*TO[^;]*teren/.test(MIG))
    assert.ok(!/GRANT\s+(SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*\bON\b[^;]*\bTO\b[^;]*teren/i.test(MIG), 'niciun drept pe tabele pentru teren')
    assert.ok(!/storage\./.test(MIG.replace(/^--.*$/gm, '')), 'nimic pe storage')
  })
})

describe('corpurile redefinite si revenirea', () => {
  const INVELISURI = [
    ['fn_probe_porneste(p_calc_id bigint,p_utilaje jsonb', M1114], ['fn_probe_citire(p_calc_id bigint,p_presiune_bar numeric', M1114],
    ['fn_probe_opreste_utilaj(p_calc_id bigint,p_active_id bigint', M1114], ['fn_probe_inchide(p_calc_id bigint,p_rezultat text', M1114],
    ['fn_probe_completeaza_executie(p_calc_id bigint,p_config_real_id bigint', M1114], ['fn_probe_schimba_faza(p_calc_id bigint,p_faza_noua text', M1115]]
  it('payload-ul catre writer = VERBATIM cel de azi; accesul verificat inainte si DUPA writer', () => {
    for (const [antet, sursa] of INVELISURI) {
      const vechi = corp(sursa, 'CREATE FUNCTION public.' + antet), nou = corp(MIG, 'CREATE OR REPLACE FUNCTION public.' + antet)
      assert.ok(payload(vechi) && payload(nou) === payload(vechi), 'payload diferit: ' + antet)
      const p = nou.split('public.probe_teren_scrie(')
      assert.equal(p.length, 2)
      assert.ok(/IF public\.probe_teren_acces\(true\) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;\s*v_rez := $/.test(p[0]), 'verificarea de la intrare: ' + antet)
      assert.ok(/IF public\.probe_teren_acces\(true\) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;\n  RETURN v_rez;\nEND $/.test(p[1]), 'reverificarea de dupa writer: ' + antet)
      // revenirea: corpul vechi VERBATIM
      assert.equal(corp(REV, 'CREATE OR REPLACE FUNCTION public.' + antet), vechi, 'revenirea nu repune verbatim: ' + antet)
    }
  })
  it('crearea = corpul 20261115a cu EXACT inlocuirile declarate; revenirea il repune verbatim', () => {
    const A = 'fn_probe_creeaza_teren(p_proiect_id bigint,p_tronson_id bigint'
    const vechi = corp(M1115, 'CREATE FUNCTION public.' + A), nou = corp(MIG, 'CREATE OR REPLACE FUNCTION public.' + A)
    const V = "  IF public.probe_teren_acces(true) IS NOT TRUE THEN RAISE EXCEPTION 'pt_acces: acces refuzat' USING ERRCODE='42501'; END IF;\n"
    const asteptat = vechi
      .replace("  IF NOT public.probe_teren_drept(true) THEN RAISE EXCEPTION 'pt_acces: drept explicit de scriere probe_teren necesar' USING ERRCODE='42501'; END IF;\n", V)
      .replace('    RETURN op.calc_id;\n', '    -- L01: dupa lacatul global\n' + V.replace(/^ {2}/, '    ') + '    RETURN op.calc_id;\n')
      .replace('  RETURN v_id;\n', '  -- L01: dupa toate asteptarile (lacatul global, proiectul, tronsonul, cheile straine ale INSERT-ului)\n' + V + '  RETURN v_id;\n')
    assert.notEqual(asteptat, vechi)
    assert.equal(nou, asteptat)
    assert.equal(corp(REV, 'CREATE OR REPLACE FUNCTION public.' + A), vechi)
  })
  it('revenirea retrage exact GRANT-ul lui teren si sterge exact functiile noi', () => {
    const rev = [...REV.matchAll(/^REVOKE EXECUTE ON FUNCTION ([\s\S]*?)\n  FROM teren;/gm)].map(m => [...m[1].matchAll(/public\.([a-z_]+)\(/g)].map(x => x[1]).sort())
    assert.deepEqual(rev, [[...RPC_SCRIERI].sort()])
    const drop = [...REV.matchAll(/^DROP FUNCTION public\.([a-z_]+)\(/gm)].map(m => m[1]).sort()
    assert.deepEqual(drop, [...RPC_CITIRI, 'fn_portal_porti_lipsa_probe'].sort())
  })
  it('fisierele SQL sunt ASCII', () => {
    for (const [n, t] of [['migrare', MIG], ['revenire', REV]]) assert.ok(/^[\x09\x0a\x20-\x7e]*$/.test(t), n + ' are caractere non-ASCII')
  })
})

describe('erori si forma raspunsurilor', () => {
  it('toate codurile pt_ noi au mesaj', () => {
    for (const code of new Set(MIG.match(/pt_[a-z_]+(?=:)/g))) assert.ok(ERORI[code], code)
    assert.equal(mesajEroare({ code: '42501', message: 'pt_acces: acces refuzat' }), ERORI.pt_acces)
    assert.equal(codEroare({ message: 'pt_limita: prea multe randuri' }), 'pt_limita')
  })
  it('lista: doar tablou; altfel eroare (nu lista goala)', () => {
    assert.deepEqual(lista([]), [])
    assert.deepEqual(lista([{ id: 1 }]), [{ id: 1 }])
    for (const x of [null, undefined, {}, 'x', 0, { length: 0 }]) assert.throws(() => lista(x), /Raspuns neasteptat/)
  })
  it('starea: calcul + utilaje + citiri + raport, altfel eroare', () => {
    const ok = { calcul: { id: 1 }, utilaje: [], citiri: [], raport: { calc_id: 1 } }
    assert.equal(stareProba(ok), ok)
    for (const x of [null, {}, { ...ok, calcul: null }, { ...ok, utilaje: null }, { ...ok, citiri: {} }, { ...ok, raport: null }]) assert.throws(() => stareProba(x), /Raspuns neasteptat/)
  })
  it('eticheta utilajului din coloanele reale (cod intern + marca / model, altfel inmatricularea)', () => {
    assert.equal(etichetaUtilaj({ id: 7, cod_intern: 'C-01', marca: 'Kaeser', model: 'M50' }, 7), 'C-01 Kaeser M50')
    assert.equal(etichetaUtilaj({ id: 7, cod_intern: null, marca: null, model: null, nr_inmatriculare: 'PH-01-ABC' }, 7), 'PH-01-ABC')
    assert.equal(etichetaUtilaj({ id: 7, cod_intern: 'C-02' }, 7), 'C-02')
    assert.equal(etichetaUtilaj({ id: 7 }, 7), 'Utilaj #7')
    assert.equal(etichetaUtilaj(undefined, 9), 'Utilaj #9')
  })
})
