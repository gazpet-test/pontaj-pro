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
const POST = (x, msg) => bloc('după lock, dreptul pe carte și accesul REVERIFICATE (retrase între timp = același 42501; nimic scris)', [
  `  IF NOT coalesce(public.fn_ctc_carte_drept(${x}, true), false) OR NOT ${acces(x)} THEN`,
  `    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`,
  '  END IF;'])

const M_CFG = 'ctc: configurația cărții cere dreptul de scriere în modulul CTC', M_UNI = 'ctc: unitățile cărții cer dreptul de scriere în modulul CTC'
const M_PCC = 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC', M_REG = 'ctc: registrul cere dreptul de scriere în modulul CTC'
const M_SRS = 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC'
const DOC_LOCK = '  SELECT d.* INTO v_d FROM public.ctc_registru_documente d WHERE d.id = p_document FOR UPDATE;'
// [funcție, migrare, X, mesaj, ancora POST (linie exactă după care se inserează), cu cheie de intenție]
const TINTE = [
  ['fn_ctc_config_noua', M_S0A, 'p_carte', M_CFG, `  IF NOT FOUND THEN RAISE EXCEPTION '${M_CFG}' USING ERRCODE = '42501'; END IF;`, false],
  ['fn_ctc_unitate_adauga', M_S0A, 'p_carte', M_UNI, `  IF NOT FOUND THEN RAISE EXCEPTION '${M_UNI}' USING ERRCODE = '42501'; END IF;`, false],
  ['fn_ctc_unitate_retrage', M_S0A, 'v_carte', M_UNI, '  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR UPDATE;', false],
  ['fn_ctc_pccvi_rand_salveaza', M_S0A, 'p_carte', M_PCC, `  IF NOT FOUND THEN RAISE EXCEPTION '${M_PCC}' USING ERRCODE = '42501'; END IF;`, false],
  ['fn_ctc_pccvi_confirma', M_S0A, 'p_carte', M_PCC, `  IF NOT FOUND THEN RAISE EXCEPTION '${M_PCC}' USING ERRCODE = '42501'; END IF;`, false],
  ['fn_ctc_registru_emite', M_S0B, 'p_carte', M_REG, `  IF NOT FOUND THEN RAISE EXCEPTION '${M_REG}' USING ERRCODE = '42501'; END IF;`, true],
  ['fn_ctc_registru_tipareste', M_S0B, 'v_carte', M_REG, '  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;', true],
  ['fn_ctc_registru_versiune_noua', M_S0B, 'v_carte', M_REG, '  PERFORM 1 FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;', true],
  ['fn_ctc_registru_anuleaza', M_S0B, 'v_carte', M_REG, DOC_LOCK, true],
  ['fn_ctc_registru_scan', M_S0B, 'v_carte', M_REG, DOC_LOCK, true],
  ['fn_ctc_registru_avanseaza', M_S0B, 'v_carte', M_REG, DOC_LOCK, true],
  ['fn_ctc_registru_bifa', M_S0B, 'v_carte', M_REG, DOC_LOCK, true],
  ['fn_ctc_registru_bifa_retrage', M_S0B, 'v_carte', M_REG, '  SELECT z.* INTO v_z FROM public.ctc_registru_semnaturi z WHERE z.id = p_semnatura FOR UPDATE;', true],
  ['fn_ctc_registru_serie_istorica', M_S0B, 'p_carte', M_REG, `  IF NOT FOUND THEN RAISE EXCEPTION '${M_REG}' USING ERRCODE = '42501'; END IF;`, true],
  ['fn_ctc_registru_import_istoric', M_S0B, 'v_carte', M_REG, '  SELECT c.proiect_id INTO v_proiect FROM public.ctc_carti c WHERE c.id = v_carte FOR KEY SHARE;', true],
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
function corpNou (fn, vechi, x, msg, ancoraPost, cuCheie) {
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
  ins.push([unic(L, ancoraPost, fn, 'POST'), POST(x, msg)])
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
for (const [fn, mig, x, msg, post, cheie] of TOATE) {
  const b = blocVechi(mig, fn)
  const n = fn === 'fn_ctc_doc_sursa_garda' ? garda(b) : corpNou(fn, b, x, msg, post, cheie)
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
