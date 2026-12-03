// Generatorul migrării 20270130b (CTC: accesul la proiectul cărții în RPC-urile S0a / S0b) și al revenirii ei — NU atinge nicio bază.
// Corpurile NOI = corpurile din 20270122a / 20270123a (VERBATIM) + DOAR blocuri inserate, fiecare între liniile „-- >>> 20270130b …” și „-- <<< 20270130b”
//   (proba PGlite verifică: corpul nou fără blocuri = corpul vechi, octet cu octet). Revenirea repune corpurile vechi VERBATIM (CREATE OR REPLACE).
// Șabloanele (antet, $pre$, $post$) sunt fișierele *.sablon din supabase/tests/; locul funcțiilor = linia „-- @@FUNCTII@@”.
// Rulare (din rădăcina repo-ului): node scripts/pglite/genereaza_20270130b.cjs [--verifica]   (--verifica: nu scrie, doar compară cu fișierele din repo)
'use strict'
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '..', '..')
const NUME = '20270130b_ctc_acces_proiect_carte'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const S_MIG = `supabase/tests/${NUME}_migrare.sablon`, S_REV = `supabase/tests/${NUME}_revenire.sablon`
const citeste = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r/g, '')
const M_S0A = '20270122a_ctc_carte_schelet', M_S0B = '20270123a_ctc_registru_documente'

// accesul pe proiectul cărții X (expresie SQL care dă id-ul cărții): aceeași formă peste tot (fără coalesce, NULL = refuz)
const acces = x => `coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = ${x}), false), false)`
const bloc = (titlu, linii) => ['  -- >>> 20270130b: ' + titlu, ...linii, '  -- <<< 20270130b']
const PRE = (x, msg) => bloc('accesul la proiectul cărții în Execuție, imediat după dreptul pe carte, ÎNAINTEA oricărui răspuns diferențiat (validări, cheia, stările)', [
  `  IF NOT ${acces(x)} THEN`,
  `    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`,
  '  END IF;'])
const RETRY = (x, msg) => bloc('reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat', [
  `  IF v_rez IS NOT NULL AND (NOT coalesce(public.fn_ctc_carte_drept(${x}, true), false) OR NOT ${acces(x)}) THEN`,
  `    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`,
  '  END IF;'])
// FINAL: imediat înaintea rezultatului, DUPĂ toate lock-urile, așteptările și scrierile funcției (și ale celor chemate): dreptul retras oricând în timpul
// cererii = 42501 și tot ce a scris cererea se anulează (review r1 P1: un lock luat după o verificare intermediară lăsa o fereastră)
const FINAL = (x, msg) => bloc('înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)', [
  `  IF NOT coalesce(public.fn_ctc_carte_drept(${x}, true), false) OR NOT ${acces(x)} THEN`,
  `    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`,
  '  END IF;'])
// INCEPUT (doar unde o validare stă înaintea dreptului): dreptul pe cartea țintei și accesul, ÎNAINTEA oricărei validări (review r1 P2)
const INCEPUT = (expr, msg) => bloc('la început, înaintea validărilor: dreptul pe cartea țintei și accesul la proiectul ei', [
  `  IF NOT coalesce(public.fn_ctc_carte_drept(${expr}, true), false) OR NOT ${acces(expr)} THEN`,
  `    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`,
  '  END IF;'])

const M_CFG = 'ctc: configurația cărții cere dreptul de scriere în modulul CTC', M_UNI = 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC'
const M_PCC = 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC', M_REG = 'ctc: registrul cere dreptul de scriere în modulul CTC'
const M_SRS = 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC'
// [funcție, migrare, X, mesaj, expresia cărții pentru blocul INCEPUT (sau null), cu cheie de intenție]
const TINTE = [
  ['fn_ctc_config_noua', M_S0A, 'p_carte', M_CFG, null, false],
  ['fn_ctc_unitate_adauga', M_S0A, 'p_carte', M_UNI, null, false],
  ['fn_ctc_unitate_retrage', M_S0A, 'v_carte', M_UNI, '(SELECT u.carte_id FROM public.ctc_carte_unitati u WHERE u.id = p_unitate)', false],
  ['fn_ctc_pccvi_rand_salveaza', M_S0A, 'p_carte', M_PCC, null, false],
  ['fn_ctc_pccvi_confirma', M_S0A, 'p_carte', M_PCC, null, false],
  ['fn_ctc_registru_emite', M_S0B, 'p_carte', M_REG, null, true],
  ['fn_ctc_registru_tipareste', M_S0B, 'v_carte', M_REG, null, true],
  ['fn_ctc_registru_versiune_noua', M_S0B, 'v_carte', M_REG, null, true],
  ['fn_ctc_registru_anuleaza', M_S0B, 'v_carte', M_REG, null, true],
  ['fn_ctc_registru_scan', M_S0B, 'v_carte', M_REG, null, true],
  ['fn_ctc_registru_avanseaza', M_S0B, 'v_carte', M_REG, null, true],
  ['fn_ctc_registru_bifa', M_S0B, 'v_carte', M_REG, null, true],
  ['fn_ctc_registru_bifa_retrage', M_S0B, 'v_carte', M_REG, null, true],
  ['fn_ctc_registru_serie_istorica', M_S0B, 'p_carte', M_REG, null, true],
  ['fn_ctc_registru_import_istoric', M_S0B, 'v_carte', M_REG, null, true],
]

// blocul VERBATIM al funcției: de la „CREATE FUNCTION public.<fn>(” la „$f$;” + liniile REVOKE / GRANT / COMMENT de după (nu se repun: CREATE OR REPLACE
// păstrează proprietarul, drepturile și comentariul)
function blocVechi (mig, fn) {
  const t = citeste(`supabase/migrations/${mig}.sql`)
  const i = t.indexOf(`CREATE FUNCTION public.${fn}(`)
  if (i < 0 || t.indexOf(`CREATE FUNCTION public.${fn}(`, i + 1) >= 0) throw new Error(`${fn}: lipsește sau apare de două ori în ${mig}`)
  const j = t.indexOf('$f$;\n', t.indexOf('AS $f$', i))
  return t.slice(i, j + 4)
}
const unic = (linii, l, fn, ce) => {
  const k = linii.reduce((a, x, n) => (x === l ? a.concat(n) : a), [])
  if (k.length !== 1) throw new Error(`${fn}: ancora ${ce} apare de ${k.length} ori: ${l}`)
  return k[0]
}
function corpNou (fn, vechi, x, msg, inceput, cuCheie) {
  const L = vechi.split('\n')
  const ins = [] // [după linia n, linii]
  // PRE: după „END IF;”-ul primului IF cu fn_ctc_carte_drept
  const d = L.findIndex(l => /^  IF .*fn_ctc_carte_drept\(/.test(l))
  if (d < 0) throw new Error(fn + ': lipsește verificarea dreptului')
  const e = L.findIndex((l, n) => n > d && l === '  END IF;')
  ins.push([e, PRE(x, msg)])
  if (cuCheie) {
    const v = L.findIndex(l => l.startsWith('  v_rez := public.fn_ctc_registru_intentie('))
    const f = L.findIndex((l, n) => n >= v && /\)\);$/.test(l))
    if (v < 0 || f < 0 || !L[f + 1].startsWith('  IF v_rez IS NOT NULL THEN')) throw new Error(fn + ': cheia de intenție nu are forma așteptată')
    ins.push([f, RETRY(x, msg)])
  }
  // FINAL: înaintea ULTIMEI instrucțiuni (RETURN-ul rezultatului); singurul alt RETURN permis = cel al reîncercării (imediat după IF v_rez IS NOT NULL)
  const fin = L.length - 2
  if (L[fin + 1] !== 'END $f$;' || !/^  RETURN v_\w+;$/.test(L[fin])) throw new Error(fn + ': corpul nu se termină cu RETURN-ul rezultatului')
  const iRez = L.findIndex(l => l.startsWith('  IF v_rez IS NOT NULL THEN'))
  const alte = L.map((l, n) => [l, n]).filter(([l, n]) => /\bRETURN\b/.test(l) && !/RETURNS|RETURNING/.test(l) && n !== fin && !(cuCheie && n >= iRez && n <= iRez + 2))
  if (alte.length) throw new Error(fn + ': alt RETURN în afara rezultatului / reîncercării: ' + alte.map(a => a[0].trim()).join(' | '))
  ins.push([fin - 1, FINAL(x, msg)])
  if (inceput) {
    const b0 = L.indexOf('BEGIN')
    if (b0 < 0) throw new Error(fn + ': BEGIN')
    ins.push([b0, INCEPUT(inceput, msg)])
  }
  const ord = ins.sort((a, b) => b[0] - a[0])
  for (const [n, linii] of ord) L.splice(n + 1, 0, ...linii)
  return L.join('\n')
}
function garda (vechi) {
  const L = vechi.split('\n')
  const k = unic(L, "    RAISE EXCEPTION 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';", 'fn_ctc_doc_sursa_garda', 'drept')
  if (L[k + 1] !== '  END IF;') throw new Error('garda: forma')
  L.splice(k + 2, 0, ...bloc('și accesul la proiectul cărții (rândul vechi și cel nou) în Execuție, pe orice scriere care atinge o sursă nouă', [
    `  IF (v_vechi_nou AND NOT ${acces('OLD.carte_id')})`,
    `     OR (TG_OP <> 'DELETE' AND NOT ${acces('NEW.carte_id')}) THEN`,
    `    RAISE EXCEPTION '${M_SRS}' USING ERRCODE = '42501';`,
    '  END IF;']))
  const fin = L.length - 2
  if (L[fin + 1] !== 'END $f$;' || L[fin] !== '  RETURN NEW;') throw new Error('garda: nu se termină cu RETURN NEW')
  // FINAL înaintea FIECĂREI ieșiri cu RETURN NEW de după PRE (review r2): trigger-ul e BEFORE, deci după el mai vin verificările cheilor străine ale
  // rândului (FOR KEY SHARE pe țintele lor) — le ia AICI, ca ele să nu mai aștepte după reverificare (aceeași ordine ca verificarea FK de azi: sursa, apoi
  // cartea); apoi dreptul și accesul pe cartea VECHE (la mutarea unei legături de pe o sursă nouă) și pe cea NOUĂ. Ieșirea pe DELETE (RETURN OLD) nu are
  // nicio verificare FK după ea. Singura țintă FK nelocată aici: auth.users (uploadat_de / verificat_de, schema auth).
  const iPre = L.findIndex(l => l.startsWith('  -- >>> 20270130b: și accesul'))
  const iesiri = L.map((l, n) => [l, n]).filter(([l, n]) => n > iPre && /^ +RETURN NEW;$/.test(l)).map(([, n]) => n)
  if (iesiri.length !== 3) throw new Error('garda: astepta 3 iesiri RETURN NEW dupa PRE, are ' + iesiri.length)
  for (const n of iesiri.sort((a, b) => b - a)) {
    L.splice(n, 0, ...bloc('înaintea ieșirii, după lock-urile pe sursă: țintele cheilor străine ale rândului FOR KEY SHARE (verificarea FK de după trigger nu mai așteaptă), apoi dreptul și accesul REVERIFICATE pe cartea veche și pe cea nouă', [
      '  PERFORM 1 FROM public.ctc_carti c WHERE c.id = NEW.carte_id FOR KEY SHARE;',
      '  PERFORM 1 FROM public.ctc_template_pozitii z WHERE z.id = NEW.template_pozitie_id FOR KEY SHARE;',
      '  PERFORM 1 FROM public.comenzi_furnizor_documente f WHERE f.id = NEW.cfd_id FOR KEY SHARE;',
      `  IF (v_vechi_nou AND (NOT coalesce(public.fn_ctc_carte_drept(OLD.carte_id, true), false) OR NOT ${acces('OLD.carte_id')}))`,
      `     OR NOT coalesce(public.fn_ctc_carte_drept(NEW.carte_id, true), false) OR NOT ${acces('NEW.carte_id')} THEN`,
      `    RAISE EXCEPTION '${M_SRS}' USING ERRCODE = '42501';`,
      '  END IF;']))
  }
  return L.join('\n')
}
const sauReplace = b => b.replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION ')
const md5 = s => require('crypto').createHash('md5').update(s, 'utf8').digest('hex')
const corpDin = b => b.slice(b.indexOf('AS $f$') + 'AS $f$'.length, b.lastIndexOf('$f$;'))
// rândul DETALII al funcției din revenirea migrării care a creat-o (sursa independentă a „stării aplicate”)
const DET = { [M_S0A]: citeste(`supabase/revenire/${M_S0A}_ROLLBACK.sql`), [M_S0B]: citeste(`supabase/revenire/${M_S0B}_ROLLBACK.sql`) }
function randDetalii (mig, fn) {
  const k = DET[mig].split('\n').filter(l => l.trimStart().startsWith(`('${fn}(`) && l.includes("'corp_md5', '"))
  if (k.length !== 1) throw new Error(`${fn}: rândul DETALII apare de ${k.length} ori în revenirea ${mig}`)
  return k[0].trimStart().replace(/\),?$/, ')')
}
let noi = [], vechi = [], detVechi = [], detNoi = []
const TOATE = TINTE.concat([['fn_ctc_doc_sursa_garda', M_S0B]])
for (const [fn, mig, x, msg, inceput, cheie] of TOATE) {
  const b = blocVechi(mig, fn)
  const n = fn === 'fn_ctc_doc_sursa_garda' ? garda(b) : corpNou(fn, b, x, msg, inceput, cheie)
  // invariantul generatorului: corpul nou fără blocurile 20270130b = corpul vechi; corpul vechi = amprenta din DETALII
  const fara = n.split('\n').reduce((a, l) => { if (l === '  -- <<< 20270130b') { a.in = false; return a } if (l.startsWith('  -- >>> 20270130b')) a.in = true; if (!a.in) a.l.push(l); return a }, { in: false, l: [] }).l.join('\n')
  if (fara !== b) throw new Error(fn + ': corpul nou fără blocuri ≠ corpul vechi')
  const rd = randDetalii(mig, fn)
  if (!rd.includes(`'corp_md5', '${md5(corpDin(b))}'`)) throw new Error(fn + ': amprenta corpului vechi ≠ DETALII')
  detVechi.push(rd)
  detNoi.push(rd.replace(/'corp_md5', '[0-9a-f]{32}'/, `'corp_md5', '${md5(corpDin(n))}'`))
  noi.push(sauReplace(n))
  vechi.push(sauReplace(b))
}
const linii = rs => rs.map((r, i) => '      ' + r + (i < rs.length - 1 ? ',' : '')).join('\n') + '\n'
const pune = (sablon, bucati) => {
  let t = citeste(sablon)
  for (const [loc, val] of [['-- @@FUNCTII@@\n', bucati.join('\n\n') + '\n'], ['-- @@DETALII_VECHI@@\n', linii(detVechi)], ['-- @@DETALII_NOI@@\n', linii(detNoi)]]) {
    if (t.split(loc).length !== 2) throw new Error(sablon + ': ' + loc.trim() + ' lipsește sau e dublu')
    t = t.replace(loc, () => val)
  }
  return t
}
const MIG = pune(S_MIG, noi), REV = pune(S_REV, vechi)
if (process.argv.includes('--verifica')) {
  const ok = citeste(F_MIG) === MIG && citeste(F_REV) === REV
  console.log(ok ? 'GENERATOR: fisierele din repo = iesirea generatorului' : 'GENERATOR: DIFERA (rulati fara --verifica)')
  process.exit(ok ? 0 : 1)
}
fs.writeFileSync(path.join(ROOT, F_MIG), MIG)
fs.writeFileSync(path.join(ROOT, F_REV), REV)
console.log('scris', F_MIG, MIG.length, F_REV, REV.length)
