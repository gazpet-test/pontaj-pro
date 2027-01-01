// Executie -> Rest de decontat: jurnalul de santier + oferta Doclib (20270402a). Verificari STATICE (fara BD):
// (1) forma pentru runner: antetul NEAPLICAT cu versiunea, fara BEGIN / COMMIT, fara CR / BOM, garda cu marcajul exact, NOTIFY la final,
//     migrarea SI revenirea;
// (2) amprentele: nicio eticheta AMPRENTA_* ramasa, blocurile LANT / STRUCTURA identice in migrare si revenire, md5-ul structurii acelasi in
//     postconditii si in revenire, CORPURI din revenire = md5-ul corpurilor din migrare (fara CR), cele 9 functii;
// (3) regulile citite din text: identitatea doar din auth.uid(), dreptul = fn_rest_decontat_drept (citire / confirmare), REVOKE de la PUBLIC / anon /
//     authenticated / service_role, EXECUTE doar pe cele 4 RPC-uri, RLS pe cele 5 tabele, revenirea refuza daca exista date;
// (4) contractul cu ecranul: cheile trimise de payloadJurnal / articolePentruServer / payloadOfertaObiect (src/restDecontat/jurnalEcranLogica.js)
//     sunt exact cele acceptate de RPC-uri; refuzurile pe care ecranul le citeste „inainte de cheie” sunt chiar cele verificate inaintea cheii;
// (5) probele: clona (ROLLBACK la final, blocurile), PGlite (fara shebang, sectiunea t6 ruleaza proba clonei).
// Comportamentul pe BD: supabase/tests/pglite/20270402a_executie_jurnal_santier_local.mjs (PGlite, t0..t6) si proba pe clona (coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import * as L from '../../src/restDecontat/jurnalEcranLogica.js'

const NUME = '20270402a_executie_jurnal_santier'
const brut = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
const MIG = brut(`supabase/migrations/${NUME}.sql`), REV = brut(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const CLONA = brut(`supabase/tests/${NUME}_clona.sql`), PGL = brut(`supabase/tests/pglite/${NUME}_local.mjs`)
const NL = String.fromCharCode(10), CR = String.fromCharCode(13)
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const faraComentarii = t => t.split(NL).filter(l => !/^\s*--/.test(l)).join(NL)
const bloc = (t, m) => { const a = t.indexOf(`-- >>> ${m}`), b = t.indexOf(`-- <<< ${m}`); return a < 0 || b < a ? null : t.slice(a, b) }

// corpurile functiilor publice din migrare: semnatura (forma din revenire: tipuri fara spatii) -> md5(prosrc fara CR)
function corpuri(text) {
  const out = {}
  const re = /CREATE FUNCTION public\.(\w+)\(([^)]*)\)[\s\S]*?AS \$fn\$([\s\S]*?)\$fn\$/g
  let m
  while ((m = re.exec(text))) {
    const tipuri = m[2].trim() === '' ? [] : m[2].split(',').map(p => p.trim().replace(/\s+DEFAULT\s+.*$/i, '').split(/\s+/).slice(1).join(' '))
    out[`public.${m[1]}(${tipuri.join(',')})`] = md5(m[3].split(CR).join(''))
  }
  return out
}
// lista dintr-un „k NOT IN ('a', 'b', …)” care urmeaza dupa un reper din text
function listaDupa(text, reper) {
  const i = text.indexOf(reper)
  if (i < 0) return null
  const m = /NOT IN \(([^)]*)\)/.exec(text.slice(i))
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]).sort() : null
}

describe('20270402a: forma pentru runner', () => {
  it.each([['migrarea', MIG, NUME], ['revenirea', REV, NUME + '_ROLLBACK']])('%s: antet NEAPLICAT, fara CR / BOM / BEGIN / COMMIT, garda, NOTIFY', (_, t, marcaj) => {
    expect(t.startsWith('-- Version 20270402100000. NEAPLICAT.')).toBe(true)
    expect(t.includes(CR)).toBe(false)
    expect(t.charCodeAt(0)).not.toBe(0xfeff)
    const cod = faraComentarii(t)
    expect(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im.test(cod)).toBe(false)
    expect(cod.split(`'${marcaj}:' || txid_current()`).length - 1).toBe(2) // garda de start + garda finala
    expect(t.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true)
    expect(/\bEXECUTE\s+format\b|\bEXECUTE\s+'/i.test(cod)).toBe(false) // fara SQL dinamic
  })
})

describe('20270402a: amprentele si blocurile comune', () => {
  it('nicio eticheta AMPRENTA_* ramasa; constantele lantului sunt md5-uri', () => {
    expect(/'AMPRENTA_[A-Z_]+'/.test(MIG)).toBe(false)
    expect(/'AMPRENTA_[A-Z_]+'/.test(REV)).toBe(false)
    const lant = bloc(MIG, 'LANT_20270402a')
    expect(lant).not.toBe(null)
    for (const f of ['fn_rest_decontat_drept', 'fn_rest_decontat_confirma_baza', 'fn_rest_decontat_baza_proiect', 'fn_rest_decontat_obiect_confirmat', 'fn_rest_decontat_cheie']) {
      expect(lant.includes(f)).toBe(true)
    }
    expect((lant.match(/'[0-9a-f]{32}'/g) || []).length).toBeGreaterThanOrEqual(5)
  })
  it('blocurile LANT / STRUCTURA sunt identice in migrare si revenire', () => {
    for (const b of ['LANT_20270402a', 'STRUCTURA_20270402a']) {
      expect(bloc(MIG, b)).not.toBe(null)
      expect(bloc(REV, b)).toBe(bloc(MIG, b))
    }
  })
  it('md5-ul structurii e acelasi in postconditiile migrarii si in preconditia revenirii', () => {
    const re = /s := pg_temp\.structura_20270402a\(\);\n\s*IF md5\(s\) IS DISTINCT FROM '([0-9a-f]{32})'/
    const a = re.exec(MIG), b = re.exec(REV)
    expect(a && b).toBeTruthy()
    expect(b[1]).toBe(a[1])
  })
  it('CORPURI din revenire = md5-ul corpurilor din migrare (9 functii, toate)', () => {
    const c = corpuri(MIG)
    expect(Object.keys(c).sort()).toEqual([
      'public.fn_executie_jurnal_cod(text)', 'public.fn_executie_jurnal_confirma(bigint,uuid,bigint,jsonb)', 'public.fn_executie_jurnal_numar(jsonb,numeric)',
      'public.fn_executie_jurnal_oferta_confirma(bigint,text,jsonb,jsonb,boolean,text)', 'public.fn_executie_jurnal_refuz(text,text,text,jsonb)',
      'public.fn_executie_jurnal_stare(bigint)', 'public.fn_executie_jurnal_surse(bigint)', 'public.fn_executie_jurnal_zi(text)', 'public.trg_executie_jurnal_garda()',
    ])
    const rev = Object.fromEntries([...REV.matchAll(/\('(public\.[\w]+\([^)]*\))', '([0-9a-f]{32})'\)/g)].map(m => [m[1], m[2]]))
    expect(rev).toEqual(c)
  })
  it('numarul functiilor declarat = 9 in postconditii si in revenire', () => {
    expect(MIG.includes('numarul functiilor jurnalului difera de cel declarat (9)')).toBe(true)
    expect(/<> 9 THEN\s*\n\s*RAISE EXCEPTION '20270402a revenire: numarul functiilor jurnalului nu e 9/.test(REV)).toBe(true)
  })
})

describe('20270402a: regulile din text', () => {
  const cod = faraComentarii(MIG)
  it('identitatea doar din auth.uid(); confirmat_de = apelantul', () => {
    expect((cod.match(/v_uid uuid := auth\.uid\(\)/g) || []).length).toBe(2)
    expect(/p_(uid|user|profil|cont)\b/i.test(cod)).toBe(false)
    expect(/confirmat_de\)\s*\n?\s*VALUES[\s\S]*?v_uid\)/.test(cod)).toBe(true)
  })
  it('dreptul = fn_rest_decontat_drept (citire pe politici / sonda / surse, confirmare pe scrieri), reverificat dupa lock', () => {
    expect((cod.match(/USING \(fn_rest_decontat_drept\(proiect_id, 'citire'::text\)\)/g) || []).length).toBe(4)
    expect(cod.includes("AND fn_rest_decontat_drept(v.proiect_id, 'citire'::text)))")).toBe(true)
    expect((cod.match(/IF NOT FOUND OR NOT public\.fn_rest_decontat_drept\(p_proiect, 'confirmare'\) THEN/g) || []).length).toBe(2)
    expect(/fn_rest_decontat_drept\([^)]*'(scriere|documente_baza)'/.test(cod)).toBe(false)
    expect(/user_module_access|is_owner/.test(cod)).toBe(false) // nicio regula de drept noua
  })
  it('drepturile pe functii si tabele: REVOKE complet, EXECUTE doar cele 4 RPC-uri, doar SELECT pe tabele, RLS pe 5 tabele', () => {
    expect(cod.includes('public.fn_executie_jurnal_confirma(bigint, uuid, bigint, jsonb) FROM PUBLIC, anon, authenticated, service_role;')).toBe(true)
    const g = /GRANT EXECUTE ON FUNCTION ([\s\S]*?) TO authenticated;/.exec(cod)
    expect(g[1].match(/public\.\w+/g).sort()).toEqual(['public.fn_executie_jurnal_confirma', 'public.fn_executie_jurnal_oferta_confirma',
      'public.fn_executie_jurnal_stare', 'public.fn_executie_jurnal_surse'])
    expect((cod.match(/GRANT EXECUTE/g) || []).length).toBe(1)
    expect(/GRANT (INSERT|UPDATE|DELETE|ALL|TRUNCATE)/i.test(cod)).toBe(false)
    expect(/TO (anon|service_role|PUBLIC)\b/.test(cod)).toBe(false)
    expect((cod.match(/ENABLE ROW LEVEL SECURITY/g) || []).length).toBe(5)
    expect((cod.match(/SECURITY DEFINER SET search_path = public, pg_temp/g) || []).length).toBe(4)
  })
  it('revenirea refuza daca exista date in oricare din cele 5 tabele (nu sterge date)', () => {
    for (const t of ['executie_oferta_lot', 'executie_oferta_deviz', 'executie_jurnal_versiune', 'executie_jurnal_articol', 'executie_jurnal_cantitate']) {
      expect(REV.includes(`EXISTS (SELECT 1 FROM public.${t})`)).toBe(true)
    }
    expect(REV.includes('revenirea nu sterge date - nimic schimbat')).toBe(true)
    expect(/\b(DELETE FROM|TRUNCATE)\b/i.test(faraComentarii(REV))).toBe(false)
  })
})

describe('20270402a: contractul cu ecranul', () => {
  const jurnal = {
    versiune: 'jurnal-santier-1', complet: true, probleme: [], antet: { data_raportului: '2026-10-31' },
    articole: [{ rand: 1, grup: 1, obiect_text: 'T1', obiect_nr: 1, stadiu_text: 'D01', deviz_cod: 'D01', capitol: null, pozitie: 1, cod: 'A1', faza: null,
      denumire: 'Art', um: 'MC', cantitate_oferta: 10, nr_renuntare: null, ncs: null, revizuit: null, realizat_excel: null, context_incert: false, incert: [],
      necitite: {}, zile: [['2026-10-01', 2]] }],
  }
  it('cheile cererii jurnalului (p_date) si ale articolelor = cele acceptate de fn_executie_jurnal_confirma', () => {
    const prev = L.previzualizareJurnal({ jurnal, fisier: 'j.xlsx', amprenta: 'a'.repeat(64) })
    const p = L.payloadJurnal(prev, {}, jurnal)
    expect(Object.keys(p).sort()).toEqual(listaDupa(MIG, "k NOT IN ('fisier_nume'"))
    expect(Object.keys(p.articole[0]).sort()).toEqual(listaDupa(MIG, "k NOT IN ('cheie_jurnal'"))
    const acc = L.payloadJurnal({ ...prev, cere: { mai_veche: true, diferente: 2, probleme: true, potrivire: true } },
      { mai_veche: true, diferente: true, probleme: true, potrivire_motiv: 'm' }, jurnal).acceptari
    expect(Object.keys(acc).sort()).toEqual(listaDupa(MIG, "k NOT IN ('mai_veche'"))
  })
  it('cheile devizelor ofertei = cele acceptate de fn_executie_jurnal_oferta_confirma', () => {
    const of = {
      obiect_cod: '0001', obiect_nume: 'T', deviz_cod: 'D01', deviz_nume: 'Lucrari D01', capitol: '4.1.1/1',
      articole: [{ nr: '001', cod: 'A1', faza: null, denumire: 'Art', um: 'MC', cantitate: 2, pret_unitar: 5, valoare: 10, tip_rand: 'articol', cheie: null }],
      control: { total_general: 12, total_directe: { total: 10 }, alte: [], indirecte: { valoare: 1 }, profit: { valoare: 1 } }, probleme: [], complet: true,
    }
    const p = L.previzualizareOferta([{ nume: 'a.xls', amprenta: '1'.repeat(64), oferta: of }])
    const c = L.payloadOfertaObiect(p.obiecte[0], { amprenta: 'x', inlocuieste: false, motiv: null })
    expect(Object.keys(c).sort()).toEqual(['p_amprenta', 'p_devize', 'p_inlocuieste', 'p_linii', 'p_motiv'])
    expect(Object.keys(c.p_devize[0]).sort()).toEqual(listaDupa(MIG, "k NOT IN ('obiect_cod', 'deviz_cod'"))
  })
  it('refuzurile „inainte de cheie” din ecran sunt exact cele date de RPC-ul jurnalului inaintea verificarii cheii', () => {
    const corp = /CREATE FUNCTION public\.fn_executie_jurnal_confirma[\s\S]*?\$fn\$([\s\S]*?)\$fn\$/.exec(MIG)[1]
    const inainte = corp.slice(0, corp.indexOf('WHERE x.cheie_cerere = p_cheie'))
    const hinturi = [...new Set([...inainte.matchAll(/fn_executie_jurnal_refuz\('[0-9A-Z]{5}', '(\w+)'/g)].map(m => m[1]))].sort()
    expect(hinturi).toEqual([...L.REFUZ_INAINTE_DE_CHEIE].sort())
  })
  it('schema sondei si limitele = cele din migrare', () => {
    expect(MIG.includes(`'schema', '${L.SCHEMA_JURNAL}'`)).toBe(true)
    expect(MIG.includes(`jsonb_array_length(p_date->'articole') NOT BETWEEN 1 AND ${L.MAX_ARTICOLE}`)).toBe(true)
    expect(MIG.includes(`IF v_celule > ${L.MAX_CELULE} THEN`)).toBe(true)
    expect(MIG.includes(`jsonb_array_length(p_linii) NOT BETWEEN 1 AND ${L.MAX_LINII_OBIECT}`)).toBe(true)
    expect(MIG.includes(`v_pot < ${L.PRAG_POTRIVIRE}`)).toBe(true)
    expect(MIG.includes(`> ${L.TOL_DIFERENTA}) z;`)).toBe(true)
  })
})

describe('20270402a: probele', () => {
  it('proba clonei: o tranzactie anulata, identitatea verificata, blocurile drepturilor', () => {
    const cod = faraComentarii(CLONA).trim()
    expect(cod.startsWith('BEGIN;')).toBe(true)
    expect(cod.endsWith('ROLLBACK;')).toBe(true)
    expect(/^\s*(COMMIT|END)\s*;/im.test(cod)).toBe(false) // („ON COMMIT DROP” al tabelului temporar nu e o instructiune)
    expect(CLONA.includes(CR)).toBe(false)
    for (const b of ['t_catalog ok', 't_stare (6/6) ok', 't_oferta (4/4) ok', 't_jurnal (4/4) ok', 't_citire (4/4) ok', 't_fara_identitate ok',
      't_anon_service (2/2) ok', 't_scriere_directa (2/2) ok']) expect(CLONA.includes(b)).toBe(true)
    // fiecare SET LOCAL ROLE authenticated e urmat de verificarea identitatii in blocul urmator
    const n = (CLONA.match(/SET LOCAL ROLE authenticated;\nDO \$t\$\n(DECLARE[^\n]*\n)?BEGIN\n  (PERFORM pg_temp\.jr_identitate|IF auth\.uid\(\) IS NOT NULL)/g) || []).length
    expect(n).toBe((CLONA.match(/SET LOCAL ROLE authenticated;/g) || []).length)
  })
  it('proba PGlite: fara shebang, ruleaza proba clonei (t6) si revenirea', () => {
    expect(PGL.startsWith('#!')).toBe(false)
    expect(PGL.includes("ruleaza('t6')")).toBe(true)
    expect(PGL.includes(`supabase/tests/\${NUME}_clona.sql`)).toBe(true)
    expect(PGL.includes("ruleaza('t4')")).toBe(true)
  })
})
