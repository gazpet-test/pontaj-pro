// Executie -> Rest de decontat: jurnalul de santier + oferta Doclib (20270402a). Verificari STATICE (fara BD):
// (1) forma pentru runner: antetul NEAPLICAT cu versiunea, fara BEGIN / COMMIT, fara CR / BOM, garda cu marcajul exact, NOTIFY la final,
//     migrarea SI revenirea;
// (2) amprentele: nicio eticheta AMPRENTA_* ramasa, blocurile LANT / STRUCTURA identice in migrare si revenire, md5-ul structurii acelasi in
//     postconditii si in revenire, CORPURI din revenire = md5-ul corpurilor din migrare (fara CR), cele 11 functii; lista LANT = inchiderea
//     tranzitiva calculata din textul migrarilor (ultima definitie), cu md5-ul corpului din repo;
// (2b) poarta 0e a runner-ului: nicio functie expusa nu contine set_config / request.jwt / execute / u& / set role; marcajul de scriere static;
//     proba clonei ruleaza interogarea portii copiata identic din scripts/control_0e.sql;
// (3) regulile citite din text: identitatea doar din auth.uid(), dreptul = fn_rest_decontat_drept (citire / confirmare), REVOKE de la PUBLIC / anon /
//     authenticated / service_role, EXECUTE doar pe cele 4 RPC-uri, RLS pe cele 5 tabele, revenirea refuza daca exista date;
// (4) contractul cu ecranul: cheile trimise de payloadJurnal / articolePentruServer / payloadOfertaObiect (src/restDecontat/jurnalEcranLogica.js)
//     sunt exact cele acceptate de RPC-uri; refuzurile pe care ecranul le citeste „inainte de cheie” sunt chiar cele verificate inaintea cheii;
// (5) probele: clona (ROLLBACK la final, blocurile), PGlite (fara shebang, sectiunea t6 ruleaza proba clonei).
// r4 (#1570): cheia in cascada a legaturilor graficului (proiect_activitate_coduri -> proiect_articole) intra in inchidere (tabelul scris prin
// cascada + garda lui), lista ei e verificata fata de harta BD si migrari, iar atributele fiecarei functii din LANT fata de textul migrarilor.
// Comportamentul pe BD: supabase/tests/pglite/20270402a_executie_jurnal_santier_local.mjs (PGlite, t0..t6) si proba pe clona (coordonatoarea).
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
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
// INCHIDEREA TRANZITIVA din textul migrarilor (ultima definitie a fiecarei functii castiga): pornind de la functiile 20270402a, orice functie
// din migrari chemata in corp (dupa nume) + functiile trigger-elor de pe tabelele scrise in corp (INSERT / UPDATE / DELETE). Numele fara schema:
// in public nu exista supraincarcari ale acestor functii (semnatura exacta o verifica garda LANT pe BD).
// r3 (#1570): trigger-ele puse DINAMIC (EXECUTE format, nevazute de regex) intra si ele: cele ale portii de acces 20261209a, din inventarul
// ei (fn_executie_acces_inventar, ultima definitie), cu argumentele exacte; `scrise` = tabelele EXISTENTE scrise de inchidere cu trigger-ele lor.
// r4 (#1570): cheile straine cu actiune care scrie alt tabel (CASCADE / SET NULL / SET DEFAULT) spre tabelele scrise. proiect_activitate_coduri
// NU e creat in migrari (tabel vechi, creat direct in BD): cheia vine din lista citita de coordonatoare pe productie (02.01.2027) si e
// verificata mai jos fata de harta BD din repo (docs/harta-bd.html) si fata de migrari (nicio alta cheie spre aceste tabele in migrari).
// [tabelul copil, numele cheii, tabelul tinta, coloana, coloana tinta, la stergere, la modificare]
const CASCADA_PROD = [['proiect_activitate_coduri', 'proiect_activitate_coduri_articol_id_fkey', 'proiect_articole', 'articol_id', 'id', 'c', 'a']]
const argumente = s => s.trim() === '' ? [] : s.split(',').map(x => x.trim().replace(/^'(.*)'$/, '$1'))
function inchidere() {
  const DIR = new URL('../migrations/', import.meta.url)
  const fn = new Map(), trg = new Map(), tabele = new Set()
  const pune = (tabel, nume, f, args) => {
    if (!trg.has(tabel)) trg.set(tabel, new Map())
    trg.get(tabel).set(nume, { fn: f, args })
  }
  for (const f of readdirSync(DIR).filter(x => x.endsWith('.sql')).sort()) {
    const t = readFileSync(new URL(f, DIR), 'utf8').split(CR).join('')
    let m
    const re = /CREATE (?:OR REPLACE )?FUNCTION (?:public\.)?"?(\w+)"?\s*\(([^)]*)\)([\s\S]*?)AS\s+(\$\w*\$)([\s\S]*?)\4/gi
    while ((m = re.exec(t))) fn.set(m[1].toLowerCase(), { fisier: f, antet: m[3], corp: m[5] })
    for (const x of t.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?"?(\w+)"?/gi)) tabele.add(x[1].toLowerCase())
    const rt = /CREATE (?:OR REPLACE )?(?:CONSTRAINT )?TRIGGER\s+"?(\w+)"?[\s\S]*?ON\s+(?:public\.)?"?(\w+)"?[\s\S]*?EXECUTE (?:FUNCTION|PROCEDURE)\s+(?:public\.)?"?(\w+)"?\s*\(([^)]*)\)/gi
    while ((m = rt.exec(t))) pune(m[2].toLowerCase(), m[1].toLowerCase(), m[3].toLowerCase(), argumente(m[4]))
    const dt = /DROP TRIGGER (?:IF EXISTS )?"?(\w+)"?\s+ON\s+(?:public\.)?"?(\w+)"?/gi
    while ((m = dt.exec(t))) trg.get(m[2].toLowerCase())?.delete(m[1].toLowerCase())
  }
  // poarta de acces 20261209a: pe fiecare tabel din inventar, trigger-ul clasei lui (aceleasi ramuri ca blocul $pol$ al migrarii)
  const inv = fn.get('fn_executie_acces_inventar')
  for (const m of (inv ? inv.corp : '').matchAll(/\(\s*'tabel',\s*'(\w+)',\s*'(\w+)',\s*(NULL|'\w+'),\s*(NULL|'\w+')/g)) {
    const [, tabel, clasa] = m, cheie = m[3].replace(/'/g, ''), parinte = m[4].replace(/'/g, '')
    if (clasa === 'proiect') pune(tabel, 'trg_executie_acces_garda', 'fn_executie_acces_garda', [cheie])
    else if (clasa === 'proiect_optional') pune(tabel, 'trg_executie_acces_garda', 'fn_executie_acces_garda', [cheie, 'nul'])
    else if (clasa === 'copil') pune(tabel, 'trg_executie_acces_garda', 'fn_executie_acces_garda_copil', [parinte, cheie])
    else if (clasa === 'inbox') pune(tabel, 'a0_executie_acces_inbox', 'fn_executie_acces_garda_inbox', [])
  }
  const start = [...fn.keys()].filter(n => /^(fn_executie_jurnal_|trg_executie_jurnal_)/.test(n))
  const vazut = new Set(), coada = [...start], scrise = new Set()
  // un tabel scris: trigger-ele lui intra in coada; r4: tabelele copil ale cheilor in cascada spre el sunt si ele scrise (cu trigger-ele lor)
  const scrie = tb => {
    if (scrise.has(tb)) return
    scrise.add(tb)
    for (const x of (trg.get(tb) || new Map()).values()) coada.push(x.fn)
    for (const k of CASCADA_PROD) if (k[2] === tb) scrie(k[0])
  }
  while (coada.length) {
    const n = coada.shift()
    if (vazut.has(n)) continue
    vazut.add(n)
    const d = fn.get(n)
    if (!d) continue
    const corp = d.corp.replace(/--[^\n]*/g, ' ')
    for (const x of new Set([...corp.matchAll(/\b([a-z_][a-z0-9_]*)\s*\(/gi)].map(y => y[1].toLowerCase()))) if (fn.has(x) && x !== n) coada.push(x)
    for (const m of corp.matchAll(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:public\.)?"?(\w+)"?/gi)) {
      const tb = m[1].toLowerCase()
      // doar nume de tabele reale (create in migrari sau cu trigger-e in migrari); cuvintele dupa „FOR UPDATE” nu sunt tabele
      if (!tabele.has(tb) && !trg.has(tb)) continue
      if (!/^executie_(jurnal|oferta)_/.test(tb)) scrie(tb) // tabelele 20270402a: trigger-ele lor le verifica postconditiile
      else for (const x of (trg.get(tb) || new Map()).values()) coada.push(x.fn)
    }
  }
  const trgScrise = [...scrise].sort().flatMap(tb => [...(trg.get(tb) || new Map()).entries()].map(([nume, x]) => [tb, nume, x.fn, x.args.length, x.args.map(a => a + '\\000').join('')]))
    .sort((a, b) => (a[0] !== b[0] ? (a[0] < b[0] ? -1 : 1) : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)) // ordinea octetilor, ca ORDER BY din LANT
  return { start, externe: [...vazut].filter(n => !start.includes(n)).sort(), fn, trgScrise, scrise: [...scrise].sort() }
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
    for (const f of ['fn_rest_decontat_drept', 'fn_rest_decontat_confirma_baza', 'fn_rest_decontat_baza_proiect', 'fn_rest_decontat_obiect_confirmat', 'fn_rest_decontat_cheie',
      'fn_rest_decontat_um', 'fn_rest_decontat_chei_referite']) {
      expect(lant.includes(`'public.${f}(`)).toBe(true)
    }
  })
  it('lista LANT = EXACT inchiderea tranzitiva a functiilor folosite (chemate + trigger-ele tabelelor scrise), cu md5-ul corpului din repo', () => {
    const { start, externe, fn, trgScrise, scrise } = inchidere()
    expect(start.length).toBe(11)
    const B = bloc(MIG, 'LANT_20270402a')
    const lant = [...B.matchAll(/\('public\.(\w+)\([^)]*\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[2]])
    expect(lant.map(l => l[0]).sort()).toEqual(externe) // o dependenta noua nelistata (sau una listata fara sens) = test picat
    expect(externe.length).toBe(22)
    expect(externe).toContain('fn_executie_acces_garda') // r3: functia trigger-ului portii de acces (pus dinamic de 20261209a)
    // r4: garda 'copil' de pe proiect_activitate_coduri (scris prin cascada) + predicatul parintelui chemat de ea
    expect(externe).toEqual(expect.arrayContaining(['fn_executie_acces_garda_copil', 'fn_executie_acces_parinte_permis']))
    for (const [n, h] of lant) expect([n, md5(fn.get(n).corp)]).toEqual([n, h]) // corpul revizuit = ultima definitie din migrari
    // r3: declansatoarele verificate pe BD = EXACT trigger-ele tabelelor existente scrise de inchidere (inclusiv cele dinamice), cu argumentele
    expect(scrise).toEqual(['proiect_activitate_coduri', 'proiect_articole', 'proiect_articole_istoric'])
    const trgLant = [...B.matchAll(/\('public\.(\w+)', '(\w+)', 'public\.(\w+)\(\)', (\d+), '([^']*)'\)/g)].map(m => [m[1], m[2], m[3], Number(m[4]), m[5]])
    expect(trgLant).toEqual(trgScrise)
    expect(trgScrise.map(t => t.slice(0, 3).join('.'))).toEqual(['proiect_activitate_coduri.trg_executie_acces_garda.fn_executie_acces_garda_copil',
      'proiect_articole.trg_executie_acces_garda.fn_executie_acces_garda',
      'proiect_articole.trg_rest_decontat_articole_garda.fn_rest_decontat_articole_garda', 'proiect_articole_istoric.trg_rest_decontat_istoric_garda.fn_rest_decontat_istoric_garda'])
    expect(trgScrise[0][4]).toBe('activitate\\000activitate_id\\000') // tgargs de pe productie (brief r4)
    // r4: cheile in cascada verificate pe BD = EXACT CASCADA_PROD (tabel, nume, tinta, coloane, actiuni)
    const casLant = [...B.matchAll(/\('public\.(\w+)', '(\w+)', 'public\.(\w+)', '(\w+)', '(\w+)', '([a-z])', '([a-z])'\)/g)].map(m => m.slice(1))
    expect(casLant).toEqual(CASCADA_PROD)
    // tabelele interogate in pg_trigger (si la cheile straine in cascada) = exact tabelele scrise
    const intrebate = [...new Set([...B.matchAll(/to_regclass\('public\.(\w+)'\)/g)].map(m => m[1]))].sort()
    expect(intrebate).toEqual(scrise)
    // multimea exacta: FULL JOIN (in plus si lipsa), nu doar „exista”
    expect(/FULL JOIN \(SELECT 'public\.' \|\| c\.relname AS rel/.test(B) && /WHERE a\.nume IS NULL OR r\.nume IS NULL/.test(B)).toBe(true)
  })
  it('lista de pe productie (02.01.2027, citita de coordonatoare) = lista LANT pe tabelele scrise; amprentele functiilor lor sunt cele din LANT', () => {
    // tabel|declansator|activ|functie|md5 — copiat din raportul coordonatoarei (trig_prod_rest.txt); executie_sl_detaliu* NU sunt scrise de inchidere.
    // r4: proiect_activitate_coduri din brief-ul r4 (02.01.2027: 0 randuri, un singur declansator ne-intern, tgtype 31, activ O, 2 argumente)
    const PROD = `proiect_activitate_coduri|trg_executie_acces_garda|O|fn_executie_acces_garda_copil|2b9d0d117b6692976d32ab2475f03ede
proiect_articole|trg_executie_acces_garda|O|fn_executie_acces_garda|35998e83e164102f8eb7dcfde6cc432b
proiect_articole|trg_rest_decontat_articole_garda|O|fn_rest_decontat_articole_garda|727178374ca47159157274d7aafc339b
proiect_articole_istoric|trg_rest_decontat_istoric_garda|O|fn_rest_decontat_istoric_garda|a83b31a1864cf1c9939be89d255af3f8
executie_sl_detaliu|trg_rest_decontat_sl_garda|O|fn_rest_decontat_sl_garda|c65b5cd5f342df4c17f4805d8d1b5246
executie_sl_detaliu_linii|trg_rest_decontat_sl_linii_garda|O|fn_rest_decontat_sl_garda|c65b5cd5f342df4c17f4805d8d1b5246`.split(NL).map(l => l.split('|'))
    const { trgScrise, scrise, fn } = inchidere()
    const B = bloc(MIG, 'LANT_20270402a')
    const peScrise = PROD.filter(p => scrise.includes(p[0]))
    expect(peScrise.map(p => [p[0], p[1], p[3]])).toEqual(trgScrise.map(t => [t[0], t[1], t[2]]))
    for (const [, , activ, f, h] of peScrise) {
      expect(activ).toBe('O')
      expect(md5(fn.get(f).corp)).toBe(h)                             // corpul din repo = cel de pe productie
      expect(B.includes(`('public.${f}()', '${h}'`)).toBe(true)      // si e in lista cu amprente a LANT
    }
  })
  it('r4: cheile in cascada din LANT = toate cheile cunoscute spre tabelele scrise (harta BD din repo + migrari), nimic presupus in plus', () => {
    // harta BD (docs/harta-bd.html, randuri „copil|coloana|parinte”): cheile spre proiect_articole / istoric / proiect_activitate_coduri
    const HARTA = brut('docs/harta-bd.html').split(CR).join('').split(NL).filter(l => /^\w+\|\w+\|\w+$/.test(l)).map(l => l.split('|'))
    expect(HARTA.length).toBeGreaterThan(100)
    const tinte = ['proiect_articole', 'proiect_articole_istoric', 'proiect_activitate_coduri']
    expect(HARTA.filter(h => tinte.includes(h[2]))).toEqual(CASCADA_PROD.map(k => [k[0], k[3], k[2]]))
    // migrarile: nicio cheie straina declarata spre aceste tabele (o cheie noua intr-o migrare = lista de aici se revizuieste)
    const DIR = new URL('../migrations/', import.meta.url)
    const gasite = readdirSync(DIR).filter(f => f.endsWith('.sql')).flatMap(f => [...readFileSync(new URL(f, DIR), 'utf8')
      .matchAll(/REFERENCES\s+(?:public\.)?"?(proiect_articole|proiect_articole_istoric|proiect_activitate_coduri)"?\s*[(\s]/gi)].map(m => f + ':' + m[1]))
    expect(gasite).toEqual([])
    // tabelul copil nu e creat in migrari (de aceea lista vine de pe productie); garda lui din inventar e clasa 'copil' pe activitate_id
    expect(inchidere().fn.get('fn_executie_acces_inventar').corp).toMatch(/\('tabel', 'proiect_activitate_coduri', 'copil', 'activitate_id', 'activitate',/)
  })
  it('r4: atributele verificate de LANT (limbaj, volatilitate, DEFINER, proconfig, EXECUTE) = cele din textul migrarilor, pentru fiecare functie', () => {
    const { fn } = inchidere()
    // EXECUTE pentru authenticated / anon, in ordinea migrarilor: functia creata = ambele (privilegiile implicite Supabase pe functii),
    // apoi fiecare GRANT / REVOKE (ALL / EXECUTE) care o numeste; DROP FUNCTION o scoate
    const DIR = new URL('../migrations/', import.meta.url)
    const drept = new Map()
    for (const f of readdirSync(DIR).filter(x => x.endsWith('.sql')).sort()) {
      const t = readFileSync(new URL(f, DIR), 'utf8').split(CR).join('').replace(/--[^\n]*/g, ' ')
      const ev = []
      for (const m of t.matchAll(/CREATE (OR REPLACE )?FUNCTION (?:public\.)?"?(\w+)"?\s*\(/gi)) ev.push([m.index, 'c', m[2].toLowerCase(), !!m[1]])
      for (const m of t.matchAll(/DROP FUNCTION (?:IF EXISTS )?(?:public\.)?"?(\w+)"?/gi)) ev.push([m.index, 'd', m[1].toLowerCase()])
      for (const m of t.matchAll(/\b(GRANT|REVOKE)\s+(?:ALL(?:\s+PRIVILEGES)?|EXECUTE)\s+ON\s+FUNCTION\s+([\s\S]*?)\s+(?:TO|FROM)\s+([^;]*);/gi)) {
        const roluri = m[3].replace(/WITH GRANT OPTION|CASCADE|RESTRICT/gi, '').split(',').map(r => r.trim().toLowerCase())
        for (const x of m[2].matchAll(/(?:public\.)?"?(\w+)"?\s*\(/g)) ev.push([m.index, m[1].toUpperCase() === 'GRANT' ? 'g' : 'r', x[1].toLowerCase(), roluri])
      }
      for (const [, tip, n, x] of ev.sort((a, b) => a[0] - b[0])) {
        if (tip === 'c') { if (!x || !drept.has(n)) drept.set(n, { authenticated: true, anon: true }) } else if (tip === 'd') drept.delete(n)
        else if (drept.has(n)) for (const r of x) if (r === 'authenticated' || r === 'anon') drept.get(n)[r] = tip === 'g'
      }
    }
    const ALIAS = { timestamptz: 'timestamp with time zone', int: 'integer', int4: 'integer', int8: 'bigint', bool: 'boolean' }
    const tipuri = s => s.trim() === '' ? '' : s.split(',').map(p => p.trim().replace(/\s+DEFAULT\s+.*$/i, '').split(/\s+/).slice(1).join(' ').toLowerCase())
      .map(x => ALIAS[x] || x).join(', ')
    const B = bloc(MIG, 'LANT_20270402a')
    const randuri = [...B.matchAll(/\('public\.(\w+)\(([^)]*)\)', '[0-9a-f]{32}', '(\w+)', '([a-z])', (true|false), (true|false)\)/g)]
    expect(randuri.length).toBe(22)
    for (const [, n, args, limbaj, volatil, definer, cuAuth] of randuri) {
      const d = fn.get(n), a = d.antet.replace(/\s+/g, ' ')
      const argsMig = /CREATE (?:OR REPLACE )?FUNCTION (?:public\.)?"?(\w+)"?\s*\(([^)]*)\)/i
      const sem = [...readFileSync(new URL(d.fisier, DIR), 'utf8').split(CR).join('').matchAll(new RegExp(argsMig.source, 'gi'))].filter(m => m[1].toLowerCase() === n).pop()
      const real = [n, tipuri(sem[2]), (/LANGUAGE\s+(\w+)/i.exec(a) || [])[1]?.toLowerCase(), /\bIMMUTABLE\b/i.test(a) ? 'i' : /\bSTABLE\b/i.test(a) ? 's' : 'v',
        /SECURITY DEFINER/i.test(a), (a.match(/\bSET\s+\w+\s*(=|TO)\s/gi) || []).length === 1 && /\bSET search_path = public, pg_temp\b/.test(a),
        drept.get(n)?.authenticated, drept.get(n)?.anon]
      expect(real).toEqual([n, args, limbaj, volatil, definer === 'true', true, cuAuth === 'true', false])
    }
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
  it('CORPURI din revenire = md5-ul corpurilor din migrare (11 functii, toate)', () => {
    const c = corpuri(MIG)
    expect(Object.keys(c).sort()).toEqual([
      'public.fn_executie_jurnal_cod(text)', 'public.fn_executie_jurnal_confirma(bigint,uuid,bigint,jsonb)', 'public.fn_executie_jurnal_deviz_reconciliat(jsonb,numeric)',
      'public.fn_executie_jurnal_modificari(bigint)', 'public.fn_executie_jurnal_numar(jsonb,numeric)',
      'public.fn_executie_jurnal_oferta_confirma(bigint,text,jsonb,jsonb,boolean,text)', 'public.fn_executie_jurnal_refuz(text,text,text,jsonb)',
      'public.fn_executie_jurnal_stare(bigint)', 'public.fn_executie_jurnal_surse(bigint)', 'public.fn_executie_jurnal_zi(text)', 'public.trg_executie_jurnal_garda()',
    ])
    const rev = Object.fromEntries([...REV.matchAll(/\('(public\.[\w]+\([^)]*\))', '([0-9a-f]{32})'\)/g)].map(m => [m[1], m[2]]))
    expect(rev).toEqual(c)
  })
  it('numarul functiilor declarat = 11 in postconditii si in revenire', () => {
    expect(MIG.includes('numarul functiilor jurnalului difera de cel declarat (11)')).toBe(true)
    expect(/<> 11 THEN\s*\n\s*RAISE EXCEPTION '20270402a revenire: numarul functiilor jurnalului nu e 11/.test(REV)).toBe(true)
  })
})

describe('20270402a: poarta 0e a runner-ului (marcajul de scriere)', () => {
  // corpurile functiilor expuse clientului (EXECUTE authenticated): exact ce citeste poarta 0e (corp + argumente, cu si fara comentarii)
  const EXPUSE = ['fn_executie_jurnal_stare', 'fn_executie_jurnal_surse', 'fn_executie_jurnal_oferta_confirma', 'fn_executie_jurnal_confirma']
  const corpFn = n => new RegExp(`CREATE FUNCTION public\\.${n}\\(([^)]*)\\)[\\s\\S]*?AS \\$fn\\$([\\s\\S]*?)\\$fn\\$`).exec(MIG)
  it.each(EXPUSE)('%s: fara set_config / request.jwt / execute / u& / session_authorization / set role (cu si fara comentarii)', n => {
    const m = corpFn(n)
    expect(m).not.toBe(null)
    const t = (m[2] + '\n ; ' + m[1]).toLowerCase().split('"').join('')
    expect(/set_config/.test(t)).toBe(false)
    expect(/request\s*\.\s*jwt/.test(t)).toBe(false)
    expect(/\bexecute\b/.test(t)).toBe(false)
    expect(/(^|[^a-z0-9_])u&/.test(t)).toBe(false)
    expect(/session[_\s]+authorization/.test(t)).toBe(false)
    expect(/\b(set|reset)\s+((session|local)\s+)?role\b/.test(t)).toBe(false)
  })
  it('marcajul: SET LOCAL static cu numele RPC-ului, golit dupa scrieri; garda accepta EXACT cele doua valori', () => {
    for (const n of ['fn_executie_jurnal_oferta_confirma', 'fn_executie_jurnal_confirma']) {
      const c = corpFn(n)[2]
      const i = c.indexOf(`SET LOCAL gazpet.executie_jurnal_scriere = '${n}';`), j = c.indexOf("SET LOCAL gazpet.executie_jurnal_scriere = '';")
      expect(i).toBeGreaterThan(0)
      expect(j).toBeGreaterThan(i)
      expect((c.match(/gazpet\.executie_jurnal_scriere/g) || []).length).toBe(2)
    }
    const g = corpFn('trg_executie_jurnal_garda')[2]
    expect(g.includes("coalesce(current_setting('gazpet.executie_jurnal_scriere', true), '')\n                              IN ('fn_executie_jurnal_confirma', 'fn_executie_jurnal_oferta_confirma');")).toBe(true)
    expect(/set_config\(\s*'gazpet\.executie_jurnal_scriere'/.test(faraComentarii(MIG))).toBe(false)
  })
  it('proba clonei ruleaza interogarea portii 0e copiata IDENTIC din scripts/control_0e.sql', () => {
    const c0 = brut('scripts/control_0e.sql').split(CR).join('')
    const q = c0.slice(c0.indexOf('WITH f AS ('), c0.lastIndexOf(';')).trimEnd()
    const a = CLONA.indexOf('-- POARTA_0E_INCEPUT\n'), b = CLONA.indexOf('\n-- POARTA_0E_SFARSIT')
    expect(a).toBeGreaterThan(0)
    expect(CLONA.slice(a + '-- POARTA_0E_INCEPUT\n'.length, b)).toBe(q)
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
  it('r4: refuzul „activitati_legate” al ofertei: dupa cautarea lotului, dupa blocarea articolelor, INAINTEA RPC-ului bazei; ecranul il explica', () => {
    const corp = /CREATE FUNCTION public\.fn_executie_jurnal_oferta_confirma[\s\S]*?\$fn\$([\s\S]*?)\$fn\$/.exec(MIG)[1]
    const iLot = corp.indexOf('WHERE l.proiect_id = p_proiect AND l.amprenta = p_amprenta'), iAdv = corp.indexOf('pg_advisory_xact_lock(')
    const iBloc = corp.indexOf('ORDER BY a.id FOR UPDATE;'), iNum = corp.indexOf('FROM public.proiect_activitate_coduri c JOIN public.proiect_articole a ON a.id = c.articol_id')
    const iRef = corp.indexOf("fn_executie_jurnal_refuz('22023', 'activitati_legate',"), iBaza = corp.indexOf('public.fn_rest_decontat_confirma_baza(')
    expect([iAdv, iLot, iBloc, iNum, iRef].every(i => i > 0)).toBe(true)
    expect(iAdv < iLot && iLot < iBloc && iBloc < iNum && iNum < iRef && iRef < iBaza).toBe(true)
    // aceeasi multime de articole ca stergerea din RPC-ul bazei (contract_initial ale obiectului, pe cheia canonica a obiectului)
    const pred = "a.proiect_id::bigint = p_proiect AND a.sursa = 'contract_initial'\n     AND public.fn_rest_decontat_cheie(a.obiect_cod::text, NULL, NULL, NULL) = v_ob[1]"
    expect(corp.split(pred).length - 1).toBe(2)
    expect(L.REFUZ_INAINTE_DE_CHEIE.has('activitati_legate')).toBe(false) // vine dupa cautarea lotului: nimic scris cu acest lot (dovedit)
    const r = L.rezultatTrimitere({ error: { code: '22023', hint: 'activitati_legate', message: 'm', details: '{"activitati": 3, "legaturi": 4, "articole": 2}' }, status: 400 },
      () => ({ tip: 'refuz' }))
    expect(r.stare).toBe('refuz')
    expect(r.mesaj).toMatch(/^3 activități din grafic sunt legate de articolele acestui tronson/)
    expect(r.mesaj).toMatch(/Nimic nu s-a scris/)
    expect(L.mesajRefuzJurnal({ hint: 'activitati_legate', details: '{"activitati": 1}' })).toMatch(/^1 activitate din grafic este legată/)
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
    for (const b of ['t_catalog ok', 't_poarta_0e ok', 't_declansatoare ok', 't_stare (6/6) ok', 't_oferta (4/4) ok', 't_oferta_legaturi ok', 't_jurnal (4/4) ok', 't_citire (4/4) ok', 't_fara_identitate ok',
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
