// Generatorul migrării 20270201a (CTC: citirea datelor cărții S0a / S0b după accesul la proiect + garda surselor la COMMIT) și al revenirii ei — NU atinge
// nicio bază.
// Corpurile SCHIMBATE = corpurile aplicate (VERBATIM, din migrarea care le-a creat) + DOAR blocuri inserate, fiecare între liniile „-- >>> 20270201a …” și
//   „-- <<< 20270201a” (cu indentarea locului); un singur rând ÎNLOCUIT (jurnalul cheilor S4a), într-un bloc „înlocuiește …” care păstrează rândul vechi în
//   comentariu („-- 20270131a: <rândul>”). Proba PGlite verifică: corpul nou fără blocuri, cu rândurile vechi repuse = corpul aplicat, octet cu octet.
//   Revenirea repune corpurile vechi VERBATIM (CREATE OR REPLACE).
// Șabloanele (antet, $stare$, $post$, politicile) sunt fișierele *.sablon din supabase/tests/. Amprentele deparsate (politicile, vederea) sunt constante
//   în CONST de mai jos, calculate și verificate de proba PGlite (scripts/pglite/test_ctc_citire_proiect_local.mjs --scrie-amprente le rescrie aici).
// Rulare (din rădăcina repo-ului): node scripts/pglite/genereaza_20270201a.cjs [--verifica]   (--verifica: nu scrie, doar compară cu fișierele din repo)
'use strict'
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '..', '..')
const NUME = '20270201a_ctc_citire_proiect_carte'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const S_MIG = `supabase/tests/${NUME}_migrare.sablon`, S_REV = `supabase/tests/${NUME}_revenire.sablon`
const citeste = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => require('crypto').createHash('md5').update(s, 'utf8').digest('hex')
const M_S0A = '20270122a_ctc_carte_schelet', M_S0B = '20270123a_ctc_registru_documente', M_S6 = '20270129a_ctc_subtraversari'
const M_S6C = '20270130a_ctc_subtraversari_tcf_planse', M_S4A = '20270131a_ctc_pvla_catalog'

// amprentele deparsate (PG: pg_get_expr / pg_get_viewdef) — calculate pe PGlite cu lanțul real, verificate de proba la fiecare rulare
const CONST = {
  POLITICI_MD5_VECHI: '9eea162116bb9b39b7bcd9c338e105ce',
  POLITICI_MD5_NOI: 'c37e558dcc0a7b962d2329b1261e4606',
  VIEW_MD5_VECHI: '650bc90d0438de66c2eee5e0fe66a166',
  VIEW_MD5_NOU: '0925f19ebfc0d93272ad378789472dae',
}

// ── blocurile ──
const BL = '20270201a'
const bloc = (ind, titlu, linii) => [`${ind}-- >>> ${BL}: ${titlu}`, ...linii.map(l => ind + l), `${ind}-- <<< ${BL}`]
const acces = x => `coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = ${x}), false), false)`
const T_RETRY = 'reîncercare (cheia există, poate după așteptarea unei cereri necomise): dreptul pe carte și accesul REVERIFICATE înainte de rezultat'
const T_FINAL = 'înaintea rezultatului, după toate lock-urile și scrierile: dreptul pe carte și accesul REVERIFICATE (retrase oricând în timpul cererii = 42501, totul anulat)'
const RETRY = (drept, acc, msg) => bloc('  ', T_RETRY, [
  `IF v_rez IS NOT NULL AND (NOT coalesce(${drept}, false) OR NOT ${acc}) THEN`,
  `  RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`,
  'END IF;'])
const FINAL = (drept, acc, msg) => bloc('  ', T_FINAL, [
  `IF NOT coalesce(${drept}, false) OR NOT ${acc} THEN`,
  `  RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`,
  'END IF;'])
// ÎNCADRARE (Jakarinos #1268 r7: aceeași clasă ca P1 din 20270130b r6, aici P1 pentru S6 / coloanele S4a): de imediat după verificarea de la început a
// dreptului + accesului până la rezultat, corpul stă într-un bloc cu handler; ORICE eroare de acolo (stare / versiune după lock, „deja anulată”, codul
// deja folosit, indexul unic al instrucțiunii însăși, cheia CT409, lock) se întoarce doar dacă dreptul și accesul sunt încă valabile în momentul erorii,
// altfel 42501 generic. Aceeași expresie ca FINAL. Înaintea începutului: nicio instrucțiune care poate aștepta / scrie / revendica o cheie (verificat).
const T_INC_START = 'ÎNCADRARE: de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)'
const T_INC_HANDLER = 'ÎNCADRARE, handlerul: o eroare de după verificarea de la început (și după așteptarea unui lock) se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile; altfel 42501 generic'
const INC_START = () => bloc('  ', T_INC_START, ['BEGIN'])
const INC_HANDLER = (drept, acc, msg) => bloc('  ', T_INC_HANDLER, [
  'EXCEPTION WHEN OTHERS THEN',
  `  IF NOT coalesce(${drept}, false) OR NOT ${acc} THEN`,
  `    RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`,
  '  END IF;',
  '  RAISE;',
  'END;'])
const POATE_ASTEPTA = /\bFOR (UPDATE|SHARE|KEY SHARE|NO KEY UPDATE)\b|^\s*(LOCK|INSERT|UPDATE|DELETE)\b|_intentie\(|pg_advisory/
// începutul (după rândul `dupa`, un „  END IF;” al verificării de la început) + handlerul (după RETURN-ul rezultatului, înaintea „END $f$;”)
function incadrare (L, dupa, drept, acc, msg, fn) {
  if (L[dupa] !== '  END IF;') throw new Error(fn + ': începutul încadrării nu e după un „END IF;” de nivel superior')
  const inainte = L.slice(0, dupa + 1).filter(l => POATE_ASTEPTA.test(l.replace(/--.*$/, '')))
  if (inainte.length) throw new Error(fn + ': instrucțiune care poate aștepta / scrie ÎNAINTEA încadrării: ' + inainte.map(l => l.trim()).join(' | '))
  const b0 = L.indexOf('BEGIN')
  if (b0 < 0 || L.slice(b0 + 1).some(l => /^\s*(BEGIN|EXCEPTION|DECLARE)\b/.test(l))) throw new Error(fn + ': corpul vechi are deja blocuri imbricate / handler')
  const fin = L.length - 2
  if (L[fin + 1] !== 'END $f$;' || !/^  RETURN v_\w+;$/.test(L[fin])) throw new Error(fn + ': corpul nu se termină cu RETURN-ul rezultatului')
  return [[dupa, INC_START()], [fin, INC_HANDLER(drept, acc, msg)]]
}
const M_SUB = 'ctc: subtraversările cer dreptul de scriere în modulul CTC', M_PCC = 'ctc: PCCVI-ul cărții cere dreptul de scriere în modulul CTC'
const M_SURSA = 'ctc: legarea unei surse din arhive cere dreptul de scriere în modulul CTC'

// blocul VERBATIM al funcției: de la „CREATE FUNCTION public.<fn>(” la „$f$;” (fără REVOKE / GRANT / COMMENT: CREATE OR REPLACE le păstrează)
function blocVechi (mig, fn) {
  const t = citeste(`supabase/migrations/${mig}.sql`)
  const i = t.indexOf(`CREATE FUNCTION public.${fn}(`)
  if (i < 0 || t.indexOf(`CREATE FUNCTION public.${fn}(`, i + 1) >= 0) throw new Error(`${fn}: lipsește sau apare de două ori în ${mig}`)
  const j = t.indexOf('$f$;\n', t.indexOf('AS $f$', i))
  return t.slice(i, j + 4)
}
const unic = (L, pred, ce) => { const k = L.map((l, n) => [l, n]).filter(([l]) => pred(l)); if (k.length !== 1) throw new Error(`${ce}: găsit de ${k.length} ori (cerut 1)`); return k[0][1] }
// RETURN-urile din corp (în afara RETURNS / RETURNING)
const iesiri = L => L.map((l, n) => [l, n]).filter(([l]) => /\bRETURN\b/.test(l) && !/RETURNS|RETURNING/.test(l)).map(([, n]) => n)

// [funcție, migrarea care a creat corpul aplicat, revenirea cu rândul DETALII, construcția corpului nou]
const TINTE = [
  ['fn_ctc_doc_sursa_garda', M_S0B, `supabase/revenire/${M_S0B}_ROLLBACK.sql`, L => {
    // PRE: imediat după IF-ul dreptului pe carte (cartea veche la mutare / întoarcere / ștergere, cartea nouă la scriere)
    const d = unic(L, l => l.startsWith('  IF auth.uid() IS NULL OR (v_vechi_nou AND NOT public.fn_ctc_carte_drept(OLD.carte_id, true))'), 'garda: IF-ul dreptului')
    const e = L.findIndex((l, n) => n > d && l === '  END IF;')
    return [[e, bloc('  ', 'accesul la proiectul cărții (citire în Execuție), imediat după dreptul pe carte: cartea veche (mutare / întoarcere / ștergere) și cartea nouă; id-ul unui rând pe o sursă nouă (înainte sau după) nu se schimbă (garda de la sfârșitul instrucțiunii împerechează rândurile după id)', [
      `IF (v_vechi_nou AND NOT ${acces('OLD.carte_id')}) OR (TG_OP <> 'DELETE' AND NOT ${acces('NEW.carte_id')}) THEN`,
      `  RAISE EXCEPTION '${M_SURSA}' USING ERRCODE = '42501';`,
      'END IF;',
      "IF TG_OP = 'UPDATE' AND NEW.id IS DISTINCT FROM OLD.id THEN",
      "  RAISE EXCEPTION 'ctc: id-ul unui rând legat de o sursă din arhive nu se schimbă' USING ERRCODE = '23514';",
      'END IF;'])]]
  }],
  ['fn_ctc_subtraversare_salveaza', M_S6C, `supabase/revenire/${M_S6C}_ROLLBACK.sql`, L => {
    const drept = 'public.fn_ctc_carte_drept(p_carte, true)', acc = acces('p_carte')
    // încadrarea: după dreptul + accesul de la început și după refuzul „carte fără proiect” (ambele înaintea oricărei așteptări)
    const a = unic(L, l => l === "    RAISE EXCEPTION 'ctc: cartea nu e legată de un proiect din Execuție' USING ERRCODE = '23514';", 'S6: cartea fără proiect')
    if (L[a + 1] !== '  END IF;' || !/fn_executie_proiect_permis\(v_proiect, false\)/.test(L[a - 4])) throw new Error('S6 salveaza: verificarea de la început nu are forma așteptată')
    if (L.some(l => /^\s*p_carte\s*:=/.test(l))) throw new Error('S6 salveaza: p_carte reatribuit')
    return [...s6(L, drept, acc), ...incadrare(L, a + 1, drept, acc, M_SUB, 'fn_ctc_subtraversare_salveaza')]
  }],
  ['fn_ctc_subtraversare_anuleaza', M_S6, `supabase/revenire/${M_S6C}_ROLLBACK.sql`, L => {
    const drept = 'public.fn_ctc_carte_drept(v_s.carte_id, true)', acc = 'coalesce(public.fn_executie_proiect_permis(v_s.proiect_id, false), false)'
    // încadrarea: după verificarea de la început (subtraversarea + dreptul + accesul pe proiectul ei); handlerul = expresia FINAL-ului (v_s recitit sub lock)
    const a = unic(L, l => l.startsWith('  IF v_s.id IS NULL OR NOT public.fn_ctc_carte_drept(v_s.carte_id, true) OR NOT public.fn_executie_proiect_permis(v_s.proiect_id, false) THEN'), 'S6 anuleaza: verificarea de la început')
    return [...s6(L, drept, acc), ...incadrare(L, L.findIndex((l, n) => n > a && l === '  END IF;'), drept, acc, M_SUB, 'fn_ctc_subtraversare_anuleaza')]
  }],
  ['fn_ctc_pccvi_coloane_salveaza', M_S4A, `supabase/revenire/${M_S4A}_ROLLBACK.sql`, L => {
    const ins = []
    // reîncercarea: rezultatul PRIMEI salvări din jurnal (după reverificarea dreptului / accesului deja existentă în corpul S4a)
    const r = unic(L, l => l === '    SELECT k.* INTO v_k FROM public.ctc_pccvi_coloane k WHERE k.rand_id = p_rand; RETURN v_k;', 'S4a: întoarcerea reîncercării')
    if (L[r - 1] !== '    END IF;' || !/fn_executie_proiect_permis/.test(L[r - 3])) throw new Error('S4a: reîncercarea nu are reverificarea dreptului înainte')
    ins.push([r - 1, bloc('    ', 'reîncercarea întoarce rezultatul PRIMEI salvări (rândul scris atunci, păstrat în jurnal), nu starea de acum; o cheie scrisă înainte de 20270201a (doar rand_id + versiune): rândul de acum, citit O SINGURĂ dată, DOAR dacă e aceeași versiune (deci același conținut), altfel 40001; rândul de după bloc nu mai e atins', [
      "IF v_rez ? 'rand' THEN",
      "  v_k := jsonb_populate_record(NULL::public.ctc_pccvi_coloane, v_rez -> 'rand');",
      '  RETURN v_k;',
      'END IF;',
      'SELECT k.* INTO v_k FROM public.ctc_pccvi_coloane k WHERE k.rand_id = p_rand;',
      "IF v_k.versiune IS DISTINCT FROM (v_rez ->> 'versiune')::integer THEN",
      "  RAISE EXCEPTION 'ctc: salvarea cu această cheie s-a făcut (v%), dar coloanele s-au schimbat după ea (acum %); reîncarcă', v_rez ->> 'versiune', coalesce('v' || v_k.versiune, 'fără coloane') USING ERRCODE = '40001';",
      'END IF;',
      'RETURN v_k;'])])
    // rândul jurnalului ÎNLOCUIT: rezultatul păstrează și rândul scris
    const vechi = "  UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('rand_id', v_k.rand_id, 'versiune', v_k.versiune), proiect_id = v_proiect WHERE i.cheie = p_cheie;"
    const j = unic(L, l => l === vechi, 'S4a: rândul jurnalului')
    ins.push([j, bloc('  ', 'înlocuiește rândul 20270131a de mai jos (păstrat în comentariu): jurnalul păstrează și rândul scris = rezultatul primei salvări (reîncercarea îl întoarce)', [
      '-- 20270131a: ' + vechi.trim(),
      "UPDATE public.ctc_pvla_intentii i SET rezultat = jsonb_build_object('rand_id', v_k.rand_id, 'versiune', v_k.versiune, 'rand', to_jsonb(v_k)), proiect_id = v_proiect WHERE i.cheie = p_cheie;"]), true])
    ins.push(final(L, 'public.fn_ctc_carte_drept(v_carte, true)', acces('v_carte'), M_PCC, r))
    // încadrarea: după accesul la proiect de la început (înaintea validărilor și a cheii); v_carte nu se mai schimbă după
    const a = unic(L, l => l === "  IF NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN", 'S4a: accesul de la început')
    const ea = L.findIndex((l, n) => n > a && l === '  END IF;')
    if (L.slice(ea + 1).some(l => /^\s*v_carte\s*:=|\bINTO\s+v_carte\b/.test(l))) throw new Error('S4a: v_carte se schimbă după verificarea de la început')
    ins.push(...incadrare(L, ea, 'public.fn_ctc_carte_drept(v_carte, true)', acces('v_carte'), M_PCC, 'fn_ctc_pccvi_coloane_salveaza'))
    return ins
  }],
]
// FINAL: înaintea ULTIMEI instrucțiuni (RETURN-ul rezultatului); singurele alte ieșiri permise = cele ale reîncercării (de la `IF v_rez IS NOT NULL` până la
// rândul dat ca limită)
function final (L, drept, acc, msg, limitaRetry) {
  const fin = L.length - 2
  if (L[fin + 1] !== 'END $f$;' || !/^  RETURN v_\w+;$/.test(L[fin])) throw new Error('corpul nu se termină cu RETURN-ul rezultatului')
  const iRez = L.findIndex(l => l.startsWith('  IF v_rez IS NOT NULL THEN'))
  const alte = iesiri(L).filter(n => n !== fin && !(iRez >= 0 && n >= iRez && n <= limitaRetry))
  if (alte.length) throw new Error('alt RETURN în afara rezultatului / reîncercării: ' + alte.map(n => L[n].trim()).join(' | '))
  return [fin - 1, FINAL(drept, acc, msg)]
}
function s6 (L, drept, acc) {
  const v = unic(L, l => l.startsWith('  v_rez := public.fn_ctc_subtraversare_intentie('), 'S6: cheia de intenție')
  const f = L.findIndex((l, n) => n >= v && /\)\);$/.test(l))
  if (f < 0 || !L[f + 1].startsWith('  IF v_rez IS NOT NULL THEN') || !/RETURN v_s; END IF;$/.test(L[f + 1])) throw new Error('S6: cheia de intenție nu are forma așteptată')
  return [[f, RETRY(drept, acc, M_SUB)], final(L, drept, acc, M_SUB, f + 1)]
}
// corpul nou: inserările (după rândul n) și înlocuirile (rândul n înlocuit), de jos în sus
function corpNou (vechi, construieste) {
  const L = vechi.split('\n')
  // de jos în sus; pe același rând, întâi inserarea DUPĂ el, apoi înlocuirea lui (altfel inserarea ar cădea în blocul înlocuirii)
  const ins = construieste(L).sort((a, b) => b[0] - a[0] || (a[2] ? 1 : 0) - (b[2] ? 1 : 0))
  for (const [n, linii, inloc] of ins) {
    if (inloc) L.splice(n, 1, ...linii)
    else L.splice(n + 1, 0, ...linii)
  }
  return L.join('\n')
}
// corpul nou fără blocuri, cu rândurile vechi repuse (aceeași definiție ca în proba PGlite)
function faraBlocuri (t) {
  const out = []
  let in_ = false, inloc = false
  for (const l of t.split('\n')) {
    if (/^\s*-- <<< 20270201a$/.test(l)) { in_ = false; continue }
    const m = /^(\s*)-- >>> 20270201a: (.*)$/.exec(l)
    if (m) { in_ = true; inloc = m[2].startsWith('înlocuiește'); continue }
    if (!in_) { out.push(l); continue }
    const v = inloc && /^(\s*)-- 20270131a: (.*)$/.exec(l)
    if (v) out.push(v[1] + v[2])
  }
  return out.join('\n')
}
const sauReplace = b => b.replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION ')
const corpDin = b => b.slice(b.indexOf('AS $f$') + 'AS $f$'.length, b.lastIndexOf('$f$;'))
// rândul DETALII al funcției din blocul „DETALII <migrare>” al revenirii (o revenire poate avea și blocul STARE al migrării dinainte)
function randDetalii (rev, fn) {
  const t = citeste(rev), mig = rev.match(/\/(\d{8}[a-z])_/)[1]
  const a = t.indexOf(`      -- >>> DETALII ${mig}`), b = t.indexOf(`      -- <<< DETALII ${mig}`, a)
  const k = (a >= 0 && b > a ? t.slice(a, b) : t).split('\n').filter(l => l.trimStart().startsWith(`('${fn}(`) && l.includes("'corp_md5', '"))
  if (k.length !== 1) throw new Error(`${fn}: rândul DETALII apare de ${k.length} ori în ${rev}`)
  return k[0].trimStart().replace(/\),?$/, ')')
}

// ── funcțiile NOI ──
const FN_CITIRE = `-- citirea pe carte = dreptul CTC de citire pe carte ȘI accesul la proiectul cărții în Execuție (aceeași regulă ca S9a / S6 / S4a și ca RPC-urile 20270130b).
-- DEFINER: proiectul cărții se citește ca proprietar (rezultatul nu depinde de steagul vechi al contului); o carte inexistentă / a unui proiect nepermis /
-- fără proiect (cont restrâns) = același „nu” (fără oracol). EXECUTE doar authenticated: politicile o cheamă ca apelantul.
CREATE FUNCTION public.fn_ctc_carte_citire(p_carte bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce(public.fn_ctc_carte_drept(p_carte, false)
                  AND public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = p_carte), false), false)
$f$;
REVOKE ALL ON FUNCTION public.fn_ctc_carte_citire(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_citire(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ctc_carte_citire(bigint) IS 'CTC: citirea datelor unei cărți = dreptul CTC de citire pe carte (fn_ctc_carte_drept) ȘI accesul la proiectul cărții în Execuție (fn_executie_proiect_permis, citire). Singura definiție, folosită de politicile S0a / S0b, vederea scheletului și ecran. 20270201a.';`

// verificarea dreptului pe entitatea referită, pe un set de rânduri „n” (aceeași regulă ca garda BEFORE): <de_unde> = FROM … WHERE … care dă rândurile n
const SURSA = deUnde => [
  ['buletin_ndt', `NOT EXISTS (SELECT 1 FROM public.sud_buletine b JOIN public.ctc_carti c ON c.id = n.carte_id
                   WHERE b.id = n.referinta_id AND b.proiect_id IS NOT NULL AND b.proiect_id = c.proiect_id
                     AND coalesce(public.fn_sud_drept_buletine(b.proiect_id), false) AND coalesce(public.fn_sud_drept(b.proiect_id, 'citire'), false))`,
    'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el', '42501'],
  ['probe', `NOT EXISTS (SELECT 1 FROM public.executie_probe_presiune p JOIN public.ctc_carti c ON c.id = n.carte_id
                   WHERE p.id = n.referinta_id AND p.proiect_id IS NOT NULL AND p.proiect_id = c.proiect_id
                     AND coalesce(public.fn_executie_proiect_permis(p.proiect_id, false), false))`,
    'ctc: proba de presiune nu există, nu e a proiectului cărții sau nu ai dreptul pe ea', '42501'],
  ['registru', `NOT EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.id = n.referinta_id AND d.carte_id = n.carte_id)`,
    'ctc: documentul din registru nu există sau nu e al cărții', '42501'],
].map(([s, cond, msg, cod]) => [
  `    IF EXISTS (SELECT 1 ${deUnde} AND n.sursa = '${s}'`,
  `                 AND ${cond}) THEN`,
  `      RAISE EXCEPTION '${msg}' USING ERRCODE = '${cod}';`,
  '    END IF;']).flat().concat([
  `    IF EXISTS (SELECT 1 ${deUnde} AND n.sursa NOT IN ('buletin_ndt', 'probe', 'registru')) THEN`,
  "      RAISE EXCEPTION 'ctc: sursă necunoscută' USING ERRCODE = '22023';",
  '    END IF;']).join('\n')
const SURSE_VECHI = "('upload', 'arhiva_comenzi')"
const DREPT_ACCES = x => `(auth.uid() IS NULL OR NOT coalesce(public.fn_ctc_carte_drept(${x}, true), false) OR NOT ${acces(x)})`
const FN_FINAL = `-- La SFÂRȘITUL INSTRUCȚIUNII (trigger AFTER … FOR EACH STATEMENT cu tabelele de tranziție), DUPĂ toate așteptările ei — unicitatea cheii primare (un
-- id dat explicit care se ciocnește cu o inserare necomisă), cheile străine (verificate de trigger-ele lor de rând, care rulează înaintea acestuia), lock-urile
-- de rând — și pe TOATE rândurile scrise de instrucțiune deodată: pe fiecare rând pe o sursă nouă (înainte sau după), contul logat, scrierea CTC + accesul la
-- proiect pe cartea veche și pe cea nouă; când legătura s-a schimbat (inserare, sursă / carte / referință / fișier diferite), dreptul pe entitatea referită —
-- aceeași regulă ca garda BEFORE. O schimbare doar de metadate (stare, observații, pagini) nu cere din nou dreptul pe sursă (ca garda BEFORE); starea
-- entității (buletin confirmat, document semnat) o ține lock-ul FOR SHARE al gărzii BEFORE. NU e amânat la COMMIT: runnerul refuză obiectele amânabile
-- într-o livrare cu plafon (cod rulat la COMMIT, după garda de timp); o cerere a unui client (PostgREST) = o instrucțiune, deci sfârșitul ei e ultimul pas
-- înaintea COMMIT-ului. Rândurile UPDATE se împerechează după id (fără pereche = tratat ca legătură nouă). DEFINER: citește cărțile și entitățile referite
-- ca proprietar; refuz generic 42501, fără oracol.
CREATE FUNCTION public.fn_ctc_doc_sursa_garda_final() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    -- rândurile care erau pe o sursă nouă: cartea VECHE
    IF EXISTS (SELECT 1 FROM vechi o WHERE o.sursa NOT IN ${SURSE_VECHI} AND ${DREPT_ACCES('o.carte_id')}) THEN
      RAISE EXCEPTION '${M_SURSA}' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ${SURSE_VECHI} AND ${DREPT_ACCES('n.carte_id')}) THEN
      RAISE EXCEPTION '${M_SURSA}' USING ERRCODE = '42501';
    END IF;
${SURSA(`FROM noi n WHERE n.sursa NOT IN ${SURSE_VECHI}`)}
  ELSIF TG_OP = 'UPDATE' THEN
    -- cartea NOUĂ: rândul e pe o sursă nouă acum sau era înainte. Împerecherea după id e exactă pe rândurile cu o sursă nouă (garda BEFORE refuză
    -- schimbarea id-ului lor); un rând pe surse vechi cu id-ul schimbat rămâne fără pereche și NU e verificat (sursele vechi exact ca azi)
    IF EXISTS (SELECT 1 FROM noi n LEFT JOIN vechi o ON o.id = n.id
                WHERE (n.sursa NOT IN ${SURSE_VECHI} OR (o.id IS NOT NULL AND o.sursa NOT IN ${SURSE_VECHI})) AND ${DREPT_ACCES('n.carte_id')}) THEN
      RAISE EXCEPTION '${M_SURSA}' USING ERRCODE = '42501';
    END IF;
${SURSA(`FROM noi n LEFT JOIN vechi o ON o.id = n.id WHERE n.sursa NOT IN ${SURSE_VECHI}
                 AND (o.id IS NULL OR o.sursa IS DISTINCT FROM n.sursa OR o.carte_id IS DISTINCT FROM n.carte_id OR o.referinta_id IS DISTINCT FROM n.referinta_id
                      OR o.fisier_bucket IS DISTINCT FROM n.fisier_bucket OR o.fisier_path IS DISTINCT FROM n.fisier_path OR o.fisier_nume IS DISTINCT FROM n.fisier_nume)`)}
  END IF;
  RETURN NULL;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ctc_doc_sursa_garda_final() FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ctc_doc_sursa_garda_final() IS 'CTC (trigger-ele de instrucțiune pe ctc_documente_carte, cu tabelele de tranziție): la sfârșitul instrucțiunii, după toate așteptările ei, pe rândurile scrise pe sursele buletin_ndt / probe / registru — contul logat, scrierea CTC + accesul la proiect pe cartea veche și pe cea nouă, dreptul pe entitatea referită când legătura s-a schimbat. Închide fereastra gărzii BEFORE. 20270201a.';
CREATE TRIGGER trg_ctc_doc_sursa_garda_final_ins AFTER INSERT ON public.ctc_documente_carte
  REFERENCING NEW TABLE AS noi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_doc_sursa_garda_final();
CREATE TRIGGER trg_ctc_doc_sursa_garda_final_upd AFTER UPDATE ON public.ctc_documente_carte
  REFERENCING OLD TABLE AS vechi NEW TABLE AS noi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_doc_sursa_garda_final();
CREATE TRIGGER trg_ctc_doc_sursa_garda_final_del AFTER DELETE ON public.ctc_documente_carte
  REFERENCING OLD TABLE AS vechi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_doc_sursa_garda_final();`

// ── vederea scheletului: corpul 20270122a VERBATIM (revenirea) și cel nou (doar filtrul de la sfârșit) ──
function vederi () {
  const t = citeste(`supabase/migrations/${M_S0A}.sql`)
  const i = t.indexOf('CREATE VIEW public.v_ctc_carte_schelet WITH (security_invoker = on) AS\n')
  const sf = '\n WHERE public.fn_ctc_drept(false);\n'
  const j = t.indexOf(sf, i)
  if (i < 0 || j < 0 || t.indexOf('CREATE VIEW public.v_ctc_carte_schelet', i + 1) >= 0) throw new Error('vederea scheletului nu are forma așteptată în 20270122a')
  const vechi = t.slice(i, j + sf.length - 1).replace(/^CREATE VIEW /, 'CREATE OR REPLACE VIEW ')
  const comentariu = [
    " -- doar pentru conturile cu dreptul scheletului: un cont doar cu steagul vechi can_access_ctc vede cartea, dar RLS i-ar ascunde configurația și",
    " -- PCCVI-ul, iar rândul ar minți („fără configurație”, „PCCVI lipsă”) — Jakarinos r1 (a). Fără drept = niciun rând (ecranul spune „fără drept”)."]
  if (!vechi.includes(comentariu.join('\n') + '\n WHERE public.fn_ctc_drept(false);')) throw new Error('vederea: comentariul filtrului s-a schimbat')
  const nou = vechi.replace(comentariu.join('\n') + '\n WHERE public.fn_ctc_drept(false);', [
    ' -- 20270201a: doar cărțile pe care contul le poate CITI (fn_ctc_carte_citire = dreptul CTC + accesul la proiectul cărții): altfel politicile i-ar ascunde',
    ' -- configurația / unitățile / PCCVI-ul, iar rândul ar minți („fără configurație”, „PCCVI lipsă”). Fără citire = niciun rând (ecranul spune „fără drept”).',
    ' WHERE public.fn_ctc_carte_citire(c.id);'].join('\n'))
  return { vechi, nou }
}

let noi = [], vechiB = [], detVechi = [], detNoi = []
for (const [fn, mig, rev, constr] of TINTE) {
  const b = blocVechi(mig, fn)
  const n = corpNou(b, constr)
  if (faraBlocuri(n) !== b) throw new Error(fn + ': corpul nou fără blocuri (cu rândurile vechi repuse) ≠ corpul vechi')
  const rd = randDetalii(rev, fn)
  if (!rd.includes(`'corp_md5', '${md5(corpDin(b))}'`)) throw new Error(fn + ': amprenta corpului vechi ≠ DETALII ' + rev)
  detVechi.push(rd)
  detNoi.push(rd.replace(/'corp_md5', '[0-9a-f]{32}'/, `'corp_md5', '${md5(corpDin(n))}'`))
  noi.push(sauReplace(n))
  vechiB.push(sauReplace(b))
}
const ATR = (fn, nume, o) => `('${fn}', '${nume}', jsonb_build_object(${Object.entries(o).map(([k, v]) => `'${k}', '${v}'`).join(', ')}))`
const baza = { tip: 'f' }
detNoi.push(ATR('fn_ctc_carte_citire(bigint)', 'fn_ctc_carte_citire', { ...baza, limbaj: 'sql', definer: 'true', volatil: 's', strict: 'false', leakproof: 'false', proprietar: 'postgres',
  config: 'search_path=public, pg_temp', intoarce: 'boolean', acl: 'authenticated:EXECUTE, postgres:EXECUTE', corp_md5: md5(corpDin(FN_CITIRE.slice(FN_CITIRE.indexOf('CREATE FUNCTION')))) }))
detNoi.push(ATR('fn_ctc_doc_sursa_garda_final()', 'fn_ctc_doc_sursa_garda_final', { ...baza, limbaj: 'plpgsql', definer: 'true', volatil: 'v', strict: 'false', leakproof: 'false', proprietar: 'postgres',
  config: 'search_path=public, pg_temp', intoarce: 'trigger', acl: 'postgres:EXECUTE', corp_md5: md5(corpDin(FN_FINAL.slice(FN_FINAL.indexOf('CREATE FUNCTION')))) }))
// STARE 20270131a = blocul DETALII din revenirea 20270131a, VERBATIM
const REV_S4A = citeste(`supabase/revenire/${M_S4A}_ROLLBACK.sql`)
const a4 = '      -- >>> DETALII 20270131a (generate de scripts/pglite/test_ctc_pvla_catalog_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', b4 = '\n      -- <<< DETALII 20270131a'
const ia = REV_S4A.indexOf(a4), ib = REV_S4A.indexOf(b4, ia)
if (ia < 0 || ib < 0) throw new Error('blocul DETALII 20270131a lipsește din revenirea S4a')
const STARE_S4A = REV_S4A.slice(ia + a4.length, ib).replace(/\)\)$/, ')),')
// 26 de rânduri: cele 25 de funcții noi S4a + amprenta PCCVI înlocuită de S4a
if (STARE_S4A.split('\n').length !== 26 || !/^\s*\('fn_ctc_pccvi_amprenta\(bigint\)'/m.test(STARE_S4A)) throw new Error('STARE 20270131a: cerute 26 de rânduri (25 + amprenta)')
const V = vederi()

const linii = rs => rs.map((r, i) => '      ' + r + (i < rs.length - 1 ? ',' : '')).join('\n') + '\n'
const pune = (sablon, bucati) => {
  let t = citeste(sablon)
  for (const [loc, val] of bucati) {
    if (t.split(loc).length !== 2) throw new Error(sablon + ': ' + loc.trim() + ' lipsește sau e dublu')
    t = t.replace(loc, () => val)
  }
  for (const [k, v] of Object.entries(CONST)) t = t.split(`@@${k}@@`).join(v)
  if (/@@[A-Z_]+@@/.test(t)) throw new Error(sablon + ': a rămas un loc neînlocuit: ' + t.match(/@@[A-Z_]+@@/)[0])
  return t
}
const MIG = pune(S_MIG, [['-- @@STARE_S4A@@\n', STARE_S4A + '\n'], ['-- @@DETALII_VECHI@@\n', linii(detVechi)], ['-- @@DETALII_NOI@@\n', linii(detNoi)],
  ['-- @@FUNCTII@@\n', noi.join('\n\n') + '\n'], ['@@FN_CITIRE@@\n', FN_CITIRE + '\n'], ['@@FN_FINAL@@\n', FN_FINAL + '\n'], ['@@VIEW_NOU@@\n', V.nou + '\n']])
const REV = pune(S_REV, [['-- @@DETALII_NOI@@\n', linii(detNoi)], ['-- @@DETALII_VECHI@@\n', linii(detVechi)], ['-- @@FUNCTII@@\n', vechiB.join('\n\n') + '\n'],
  ['@@VIEW_VECHI@@\n', V.vechi + '\n']])
module.exports = { MIG, REV, faraBlocuri, CONST }
if (require.main === module) {
  if (process.argv.includes('--verifica')) {
    const ok = citeste(F_MIG) === MIG && citeste(F_REV) === REV
    console.log(ok ? 'GENERATOR: fisierele din repo = iesirea generatorului' : 'GENERATOR: DIFERA (rulati fara --verifica)')
    process.exit(ok ? 0 : 1)
  }
  fs.writeFileSync(path.join(ROOT, F_MIG), MIG)
  fs.writeFileSync(path.join(ROOT, F_REV), REV)
  console.log('scris', F_MIG, MIG.length, F_REV, REV.length)
}
