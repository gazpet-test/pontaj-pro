// Generatorul migrării 20270205a (CTC S4b: registrul PVLA + extinderile S0b a / b / c / d din docs/ctc/S4_PVLA.md §2.9) și al revenirii ei —
// NU atinge nicio bază.
// Corpurile S0b SCHIMBATE = corpurile APLICATE (VERBATIM: fn_ctc_registru_optiuni și fn_ctc_registru_serie_garda din 20270123a; fn_ctc_registru_emite /
//   _tipareste / _versiune_noua / _import_istoric din 20270130b) + DOAR blocuri inserate, fiecare între liniile „-- >>> 20270205a: …” și „-- <<< 20270205a”
//   (cu indentarea locului); rândurile ÎNLOCUITE stau într-un bloc „înlocuiește …” care păstrează rândul vechi în comentariu („-- <migrarea>: <rândul>”).
//   Proba PGlite verifică: corpul nou fără blocuri, cu rândurile vechi repuse = corpul aplicat, octet cu octet.
// Extinderea (d): cele 4 RPC-uri S0b devin funcții INTERNE (…_intern, EXECUTE revocat de la toți clienții; corpul aplicat + blocurile a / c), iar funcțiile
//   publice rămân cu aceeași semnătură ca AMBALAJE (dreptul + accesul → pozițiile pozitii_ruta_s4 refuzate cu 23514 → funcția internă → FINAL; handler).
// Șabloanele (antet, $pre$ / $stare$, obiectele noi S4b, $post$; revenirea) sunt fișierele *.sablon din supabase/tests/; marcajul „-- @@S0B_INLOCUIRI@@”
//   primește corpurile generate, „-- @@S0B_VERBATIM@@” (revenire) primește corpurile vechi VERBATIM (CREATE OR REPLACE) + DROP-urile funcțiilor interne.
// Rulare (din rădăcina repo-ului): node scripts/pglite/genereaza_20270205a.cjs [--verifica]   (--verifica: nu scrie, doar compară cu fișierele din repo)
'use strict'
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '..', '..')
const NUME = '20270205a_ctc_pvla_registru'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const S_MIG = `supabase/tests/${NUME}_migrare.sablon`, S_REV = `supabase/tests/${NUME}_revenire.sablon`
const citeste = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r/g, '')
const M_S0B = '20270123a_ctc_registru_documente', M_ACC = '20270130b_ctc_acces_proiect_carte'
const BL = '20270205a'
const MSG = 'ctc: registrul cere dreptul de scriere în modulul CTC'
const MSG_RUTA = 'ctc: PVLA se emit / corectează / importă din fila PVLA'

const bloc = (ind, titlu, linii) => [`${ind}-- >>> ${BL}: ${titlu}`, ...linii.map(l => (l === '' ? '' : ind + l)), `${ind}-- <<< ${BL}`]
// înlocuirea rândului n (păstrat în comentariu) cu rândurile noi
const inlocuire = (L, n, mig, titlu, noi) => [n, bloc(L[n].match(/^\s*/)[0], 'înlocuiește rândul ' + mig + ' de mai jos (păstrat în comentariu): ' + titlu,
  [`-- ${mig}: ${L[n].trim()}`, ...noi.map(x => x.replace(/^ {2}/, ''))]), true]
const unic = (L, pred, ce) => { const k = L.map((l, n) => [l, n]).filter(([l]) => pred(l)); if (k.length !== 1) throw new Error(`${ce}: găsit de ${k.length} ori (cerut 1)`); return k[0][1] }

// blocul VERBATIM al funcției: de la „CREATE [OR REPLACE] FUNCTION public.<fn>(” la „$f$;” (fără REVOKE / GRANT / COMMENT)
function blocVechi (mig, fn) {
  const t = citeste(`supabase/migrations/${mig}.sql`)
  const re = new RegExp(`^CREATE (?:OR REPLACE )?FUNCTION public\\.${fn}\\(`, 'gm')
  const m = [...t.matchAll(re)]
  if (m.length !== 1) throw new Error(`${fn}: apare de ${m.length} ori în ${mig} (cerut 1)`)
  const i = m[0].index
  const j = t.indexOf('$f$;\n', t.indexOf('AS $f$', i))
  return t.slice(i, j + 4)
}
const corpDin = b => b.slice(b.indexOf('AS $f$') + 'AS $f$'.length, b.lastIndexOf('$f$;'))
const antetDin = b => b.slice(0, b.indexOf('AS $f$') + 'AS $f$'.length)
const sauReplace = b => b.replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION ')
// corpul nou: inserările (după rândul n) și înlocuirile (rândul n înlocuit), aplicate de jos în sus
function corpNou (vechi, ins) {
  const L = vechi.split('\n')
  const lista = ins(L).sort((a, b) => b[0] - a[0] || (a[2] ? 1 : 0) - (b[2] ? 1 : 0))
  for (const [n, linii, inloc] of lista) {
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
    if (new RegExp(`^\\s*-- <<< ${BL}$`).test(l)) { in_ = false; continue }
    const m = new RegExp(`^(\\s*)-- >>> ${BL}: (.*)$`).exec(l)
    if (m) { in_ = true; inloc = m[2].startsWith('înlocuiește'); continue }
    if (!in_) { out.push(l); continue }
    const v = inloc && /^(\s*)-- (20270123a|20270130b): (.*)$/.exec(l)
    if (v) out.push(v[1] + v[3])
  }
  return out.join('\n')
}

// ── (d) + (a) + (c): corpurile interne ──
const INTERNE = {
  // (d): corpul 20270130b VERBATIM, redenumit; nimic schimbat în corp
  fn_ctc_registru_emite: { sig: 'uuid, bigint, text, bigint, bigint, text[], boolean', ins: () => [] },
  fn_ctc_registru_tipareste: { sig: 'uuid, bigint', ins: () => [] },
  // (c): rolurile versiunii noi se RECALCULEAZĂ din participarea corectată: rolurile de bază ale poziției ∪ rolurile condiționate date (NULL = copiate, ca azi)
  fn_ctc_registru_versiune_noua: {
    sig: 'uuid, bigint, text, text[]',
    semnatura: 'p_cheie uuid, p_document bigint, p_motiv text, p_roluri_extra text[]',
    ins: L => {
      const a = unic(L, l => l.startsWith("  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'versiune_noua', md5(jsonb_build_array(p_document, btrim(p_motiv))::text));"), 'versiune_noua: cheia')
      const r = unic(L, l => l.startsWith("      v_v.serie_id, v_v.numar, v_v.numar_tiparit, v_v.numar_canonic, v_v.versiune + 1, v_v.id, btrim(p_motiv), 'tiparit', v_v.roluri_cerute, auth.uid(), auth.uid())"), 'versiune_noua: INSERT-ul rolurilor')
      const v = unic(L, l => l.startsWith("  IF p_motiv IS NULL OR btrim(p_motiv) = '' OR length(p_motiv) > 450 THEN"), 'versiune_noua: validarea motivului')
      return [
        [v - 1, bloc('  ', '(c) rolurile condiționate: doar din lista rolurilor S0b; rolurile de bază ale poziției nu se pot scoate (ele sunt mereu reunite mai jos)', [
          'IF p_roluri_extra IS NOT NULL AND (array_position(p_roluri_extra, NULL) IS NOT NULL',
          "   OR NOT (p_roluri_extra <@ ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri')))) THEN",
          "  RAISE EXCEPTION 'ctc: rolurile în plus nu sunt din lista rolurilor de semnătură' USING ERRCODE = '22023';",
          'END IF;'])],
        inlocuire(L, a, '20270130b', 'amprenta cheii cuprinde rolurile recalculate (NULL = formula de azi, cheile vechi rămân valabile)', [
          "  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'versiune_noua', md5(CASE WHEN p_roluri_extra IS NULL THEN jsonb_build_array(p_document, btrim(p_motiv))::text",
          '             ELSE jsonb_build_array(p_document, btrim(p_motiv), (SELECT coalesce(jsonb_agg(DISTINCT r ORDER BY r), \'[]\'::jsonb) FROM unnest(p_roluri_extra) r))::text END));']),
        inlocuire(L, r, '20270130b', 'rolurile versiunii noi = rolurile de bază ale poziției ∪ cele condiționate date (NULL = copiate din versiunea veche, ca azi)', [
          "      v_v.serie_id, v_v.numar, v_v.numar_tiparit, v_v.numar_canonic, v_v.versiune + 1, v_v.id, btrim(p_motiv), 'tiparit',",
          '      CASE WHEN p_roluri_extra IS NULL THEN v_v.roluri_cerute',
          '           ELSE ARRAY(SELECT DISTINCT r FROM public.ctc_profil_pozitii z, unnest(z.roluri_semnatari || p_roluri_extra) r WHERE z.id = v_v.pozitie_id ORDER BY r) END,',
          '      auth.uid(), auth.uid())']),
      ]
    },
  },
  // (a) + (c): importul istoric primește cartea (seria poate lipsi: PV istoric fără număr) și rolurile condiționate (proiectantul a semnat actul vechi)
  fn_ctc_registru_import_istoric: {
    sig: 'uuid, bigint, text, bigint, bigint, text, text, bigint, text[]',
    semnatura: 'p_cheie uuid, p_serie bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint,\n                                                     p_numar_tiparit text, p_numar_canonic text, p_carte bigint, p_roluri_extra text[]',
    ins: L => {
      const c = unic(L, l => l === '  SELECT s.carte_id INTO v_carte FROM public.ctc_registru_serii s WHERE s.id = p_serie;', 'import: cartea din serie')
      const v1 = unic(L, l => l.startsWith("  IF p_pozitie_cod IS NULL OR p_numar_tiparit IS NULL OR btrim(p_numar_tiparit) = '' OR length(p_numar_tiparit) > 60"), 'import: validarea 1')
      const v2 = unic(L, l => l.startsWith("     OR p_numar_canonic IS NULL OR btrim(p_numar_canonic) = '' OR length(btrim(p_numar_canonic)) > 60 THEN"), 'import: validarea 2')
      const k = unic(L, l => l.startsWith("  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'import_istoric', md5(jsonb_build_array(p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic))::text));"), 'import: cheia')
      const s = unic(L, l => l === "  IF NOT v_s.istorica THEN RAISE EXCEPTION 'ctc: importul istoric cere o serie istorică confirmată (nu o serie a emiterilor noi)' USING ERRCODE = '23514'; END IF;", 'import: seria istorică')
      const p = unic(L, l => l === '  IF v_tip IS NULL OR v_poz.id IS NULL OR v_poz.volum <> v_s.volum THEN', 'import: volumul poziției')
      const u = unic(L, l => l === '    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = v_carte AND u.stare = \'activa\' AND u.volum = v_s.volum FOR KEY SHARE;', 'import: unitatea')
      const i1 = unic(L, l => l === "  VALUES (v_carte, v_s.volum, v_tip, v_poz.id, p_unitate, p_proba, 'import_istoric', v_s.id,", 'import: INSERT 1')
      const i2 = unic(L, l => l === "          p_numar_tiparit, btrim(p_numar_canonic), 1, 'tiparit', v_poz.roluri_semnatari, auth.uid(), auth.uid())", 'import: INSERT 2')
      return [
        inlocuire(L, c, '20270130b', '(a) cartea vine ca parametru (seria poate lipsi la PV-urile istorice fără număr); o serie dată trebuie să fie a cărții', [
          '  v_carte := p_carte;',
          '  IF p_serie IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_serii s WHERE s.id = p_serie AND s.carte_id = p_carte) THEN v_carte := NULL; END IF;']),
        inlocuire(L, v1, '20270130b', '(a) fără serie: niciun număr (identitate doar internă); cu serie: numărul tipărit integral + forma canonică confirmată. (c) rolurile condiționate din lista S0b', [
          "  IF p_roluri_extra IS NOT NULL AND (array_position(p_roluri_extra, NULL) IS NOT NULL",
          "     OR NOT (p_roluri_extra <@ ARRAY(SELECT jsonb_array_elements_text(public.fn_ctc_registru_optiuni() -> 'roluri')))) THEN",
          "    RAISE EXCEPTION 'ctc: rolurile în plus nu sunt din lista rolurilor de semnătură' USING ERRCODE = '22023';",
          '  END IF;',
          '  IF p_pozitie_cod IS NULL OR NOT ((p_serie IS NULL AND p_numar_tiparit IS NULL AND p_numar_canonic IS NULL)',
          "     OR (p_serie IS NOT NULL AND p_numar_tiparit IS NOT NULL AND btrim(p_numar_tiparit) <> '' AND length(p_numar_tiparit) <= 60"]),
        inlocuire(L, v2, '20270130b', '(a) continuarea validării de mai sus', [
          "         AND p_numar_canonic IS NOT NULL AND btrim(p_numar_canonic) <> '' AND length(btrim(p_numar_canonic)) <= 60)) THEN"]),
        inlocuire(L, k, '20270130b', 'amprenta cheii cuprinde cartea și rolurile (cu serie și fără roluri în plus = formula de azi, cheile vechi rămân valabile)', [
          "  v_rez := public.fn_ctc_registru_intentie(p_cheie, 'import_istoric', md5(CASE WHEN p_serie IS NOT NULL AND p_roluri_extra IS NULL",
          '             THEN jsonb_build_array(p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic))::text',
          '             ELSE jsonb_build_array(p_carte, p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, btrim(p_numar_canonic),',
          "                                    (SELECT coalesce(jsonb_agg(DISTINCT r ORDER BY r), '[]'::jsonb) FROM unnest(coalesce(p_roluri_extra, '{}')) r))::text END));"]),
        inlocuire(L, s, '20270130b', '(a) seria istorică se cere doar când e dată', [
          "  IF p_serie IS NOT NULL AND v_s.istorica IS NOT TRUE THEN RAISE EXCEPTION 'ctc: importul istoric cere o serie istorică confirmată (nu o serie a emiterilor noi)' USING ERRCODE = '23514'; END IF;"]),
        inlocuire(L, p, '20270130b', '(a) volumul poziției: al seriei (dacă e dată) și al configurației active', [
          "  IF v_tip IS NULL OR v_poz.id IS NULL OR (p_serie IS NOT NULL AND v_poz.volum <> v_s.volum) OR NOT (v_poz.volum = ANY (v_cfg.volume)) THEN"]),
        inlocuire(L, u, '20270130b', '(a) volumul unității = volumul poziției (seria poate lipsi)', [
          "    PERFORM 1 FROM public.ctc_carte_unitati u WHERE u.id = p_unitate AND u.carte_id = v_carte AND u.stare = 'activa' AND u.volum = v_poz.volum FOR KEY SHARE;"]),
        inlocuire(L, i1, '20270130b', '(a) volumul din poziție; seria poate lipsi', [
          "  VALUES (v_carte, v_poz.volum, v_tip, v_poz.id, p_unitate, p_proba, 'import_istoric', p_serie,"]),
        inlocuire(L, i2, '20270130b', '(c) rolurile = rolurile de bază ale poziției ∪ cele condiționate (proiectantul a semnat actul vechi)', [
          "          p_numar_tiparit, btrim(p_numar_canonic), 1, 'tiparit', ARRAY(SELECT DISTINCT r FROM unnest(v_poz.roluri_semnatari || coalesce(p_roluri_extra, '{}')) r ORDER BY r), auth.uid(), auth.uid())"]),
      ]
    },
  },
}

// ── (d): ambalajele publice ──
const AMBALAJE = [
  ['fn_ctc_registru_emite', 'p_cheie uuid, p_carte bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint, p_roluri_extra text[], p_tipareste boolean',
    'uuid, bigint, text, bigint, bigint, text[], boolean', '  v_carte := p_carte;', 'p_pozitie_cod',
    'public.fn_ctc_registru_emite_intern(p_cheie, p_carte, p_pozitie_cod, p_unitate, p_proba, p_roluri_extra, p_tipareste)'],
  ['fn_ctc_registru_tipareste', 'p_cheie uuid, p_document bigint', 'uuid, bigint',
    '  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;',
    '(SELECT z.cod FROM public.ctc_registru_documente d JOIN public.ctc_profil_pozitii z ON z.id = d.pozitie_id WHERE d.id = p_document)',
    'public.fn_ctc_registru_tipareste_intern(p_cheie, p_document)'],
  ['fn_ctc_registru_versiune_noua', 'p_cheie uuid, p_document bigint, p_motiv text', 'uuid, bigint, text',
    '  SELECT d.carte_id INTO v_carte FROM public.ctc_registru_documente d WHERE d.id = p_document;',
    '(SELECT z.cod FROM public.ctc_registru_documente d JOIN public.ctc_profil_pozitii z ON z.id = d.pozitie_id WHERE d.id = p_document)',
    'public.fn_ctc_registru_versiune_noua_intern(p_cheie, p_document, p_motiv, NULL)'],
  ['fn_ctc_registru_import_istoric', 'p_cheie uuid, p_serie bigint, p_pozitie_cod text, p_unitate bigint, p_proba bigint,\n                                                     p_numar_tiparit text, p_numar_canonic text',
    'uuid, bigint, text, bigint, bigint, text, text',
    '  SELECT s.carte_id INTO v_carte FROM public.ctc_registru_serii s WHERE s.id = p_serie;', 'p_pozitie_cod',
    'public.fn_ctc_registru_import_istoric_intern(p_cheie, p_serie, p_pozitie_cod, p_unitate, p_proba, p_numar_tiparit, p_numar_canonic, v_carte, NULL)'],
]
const ACCES = c => `coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = ${c}), false), false)`
function ambalaj ([fn, semn, , carte, poz, apel]) {
  return `-- (d) AMBALAJ ${fn}: aceeași semnătură, aceleași drepturi (CREATE OR REPLACE le păstrează); corpul 20270130b e în ${fn}_intern. Pozițiile din
-- pozitii_ruta_s4 (p2_pvla, c_pvla; O definiție, fn_ctc_registru_optiuni) = 23514 „din fila PVLA”; restul pozițiilor = comportament neschimbat.
-- Verificarea de la început (dreptul pe carte + accesul la proiect) → ÎNCADRARE: ruta → funcția internă → FINAL; handlerul reverifică (20270130b).
CREATE OR REPLACE FUNCTION public.${fn}(${semn})
RETURNS public.ctc_registru_documente
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_carte bigint; v_d public.ctc_registru_documente%ROWTYPE;
BEGIN
${carte}
  IF v_carte IS NULL OR NOT public.fn_ctc_carte_drept(v_carte, true) OR NOT ${ACCES('v_carte')} THEN
    RAISE EXCEPTION '${MSG}' USING ERRCODE = '42501';
  END IF;
  -- >>> ÎNCADRARE ${fn} (20270205a): de aici până la rezultat, orice eroare trece prin reverificarea dreptului și a accesului (handlerul de la final)
  BEGIN
    IF public.fn_ctc_registru_optiuni() -> 'pozitii_ruta_s4' ? ${poz} THEN
      RAISE EXCEPTION '${MSG_RUTA}' USING ERRCODE = '23514';
    END IF;
    v_d := ${apel};
    -- FINAL ${fn}: înaintea rezultatului, după toate lock-urile și scrierile funcției interne: dreptul pe carte și accesul REVERIFICATE
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT ${ACCES('v_carte')} THEN
      RAISE EXCEPTION '${MSG}' USING ERRCODE = '42501';
    END IF;
    RETURN v_d;
  -- ÎNCADRARE ${fn}, handlerul: o eroare de după verificarea de la început se întoarce doar dacă dreptul pe carte și accesul sunt încă valabile;
  -- altfel 42501 generic (nimic din starea cărții)
  EXCEPTION WHEN OTHERS THEN
    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT ${ACCES('v_carte')} THEN
      RAISE EXCEPTION '${MSG}' USING ERRCODE = '42501';
    END IF;
    RAISE;
  END;
  -- <<< ÎNCADRARE ${fn}
END $f$;`
}

function optiuniNoua () {
  const b = blocVechi(M_S0B, 'fn_ctc_registru_optiuni')
  const corp = corpNou(corpDin(b), L => {
    const n = unic(L, l => l.startsWith("    'stari', jsonb_build_array('ciorna', 'tiparit', 'semnat', 'in_carte', 'anulat'),"), 'optiuni: stari')
    return [[n, bloc('    ', '(d) pozițiile emise / corectate / importate DOAR din fila PVLA (ruta S4; O definiție pentru ambalajele S0b, RPC-urile S4b și ecran)', [
      "'pozitii_ruta_s4', jsonb_build_array('p2_pvla', 'c_pvla'),"])]]
  })
  return `-- (d) fn_ctc_registru_optiuni: corpul 20270123a VERBATIM + lista pozitii_ruta_s4 (CREATE OR REPLACE: aceleași drepturi și comentariu)\n${sauReplace(antetDin(b))}${corp}$f$;`
}
function serieGardaNoua () {
  const b = blocVechi(M_S0B, 'fn_ctc_registru_serie_garda')
  const corp = corpNou(corpDin(b), L => {
    const n = unic(L, l => l === "  IF to_jsonb(NEW) - 'ultimul_numar' IS DISTINCT FROM to_jsonb(OLD) - 'ultimul_numar' OR NEW.ultimul_numar IS DISTINCT FROM OLD.ultimul_numar + 1 THEN", 'serie_garda: IF-ul contorului')
    return [inlocuire(L, n, '20270123a', '(b) contorul crește cu 1 (alocarea) SAU, o singură dată, de la 0 la ultimul număr de pe hârtie confirmat (fn_ctc_pvla_serie_pornire), cât seria emiterilor noi nu are niciun document', [
      "  IF to_jsonb(NEW) - 'ultimul_numar' IS DISTINCT FROM to_jsonb(OLD) - 'ultimul_numar'",
      '     OR (NEW.ultimul_numar IS DISTINCT FROM OLD.ultimul_numar + 1',
      '         AND NOT (OLD.ultimul_numar = 0 AND NOT OLD.istorica AND NEW.ultimul_numar > 0',
      '                  AND EXISTS (SELECT 1 FROM public.ctc_registru_serii_continuare k WHERE k.serie_id = OLD.id AND k.ultimul_pe_hartie = NEW.ultimul_numar)',
      '                  AND NOT EXISTS (SELECT 1 FROM public.ctc_registru_documente d WHERE d.serie_id = OLD.id))) THEN'])]
  })
  return `-- (b) fn_ctc_registru_serie_garda: corpul 20270123a VERBATIM + pornirea confirmată a seriei (o dată, de la 0, fără documente pe serie)\n${sauReplace(antetDin(b))}${corp}$f$;`
}
function interna (fn) {
  const d = INTERNE[fn]
  const b = blocVechi(M_ACC, fn)
  let antet = antetDin(b).replace(`public.${fn}(`, `public.${fn}_intern(`)
  if (d.semnatura) {
    const i = antet.indexOf('(') + 1, j = antet.search(/\)\s*RETURNS/)
    if (j < 0) throw new Error(fn + ': semnătura nu are forma așteptată')
    antet = antet.slice(0, i) + d.semnatura + antet.slice(j)
  }
  const corp = corpNou(corpDin(b), d.ins)
  return `-- (d) ${fn}_intern: corpul 20270130b al lui ${fn} (VERBATIM${d.ins.length === 0 ? '' : ' + blocurile ' + fn.replace('fn_ctc_registru_', '')}); EXECUTE doar proprietarul — o cheamă DOAR
-- ambalajul public (pozițiile din afara rutei S4) și RPC-urile S4b (PVLA: tipărirea, corectura, importul), cu același proprietar.
${antet}${corp}$f$;
REVOKE ALL ON FUNCTION public.${fn}_intern(${d.sig}) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.${fn}_intern(${d.sig}) IS 'CTC (intern S4b): corpul 20270130b al lui ${fn}${d.ins.length ? ' + extinderile S4b (docs/ctc/S4_PVLA.md §2.9)' : ''}; chemat doar de ambalajul public și de RPC-urile PVLA. 20270205a.';`
}

function inlocuiriS0b () {
  return [optiuniNoua(), serieGardaNoua(), ...Object.keys(INTERNE).map(interna), ...AMBALAJE.map(ambalaj)].join('\n\n')
}
// revenirea: corpurile vechi VERBATIM (CREATE OR REPLACE păstrează drepturile; comentariile sunt neatinse de migrare), apoi DROP-ul funcțiilor interne
function verbatimS0b () {
  const v = [
    '-- corpurile APLICATE repuse VERBATIM (20270123a: opțiunile, garda seriei; 20270130b: cele 4 RPC-uri), aceeași semnătură, aceleași drepturi',
    sauReplace(blocVechi(M_S0B, 'fn_ctc_registru_optiuni')),
    sauReplace(blocVechi(M_S0B, 'fn_ctc_registru_serie_garda')),
    ...AMBALAJE.map(([fn]) => sauReplace(blocVechi(M_ACC, fn))),
    '-- funcțiile interne (d) se scot după ce ambalajele nu le mai cheamă',
    ...Object.entries(INTERNE).map(([fn, d]) => `DROP FUNCTION public.${fn}_intern(${d.sig});`),
  ]
  return v.join('\n')
}

function genereaza () {
  const mig = citeste(S_MIG), rev = citeste(S_REV)
  if (mig.split('-- @@S0B_INLOCUIRI@@').length !== 2) throw new Error('șablonul migrării nu are exact un marcaj @@S0B_INLOCUIRI@@')
  if (rev.split('-- @@S0B_VERBATIM@@').length !== 2) throw new Error('șablonul revenirii nu are exact un marcaj @@S0B_VERBATIM@@')
  const textMig = mig.replace('-- @@S0B_INLOCUIRI@@', inlocuiriS0b())
  const textRev = rev.replace('-- @@S0B_VERBATIM@@', verbatimS0b())
  // invariantul generatorului: fiecare corp intern / înlocuit fără blocuri = corpul aplicat
  const verif = [['fn_ctc_registru_optiuni', M_S0B, 'fn_ctc_registru_optiuni'], ['fn_ctc_registru_serie_garda', M_S0B, 'fn_ctc_registru_serie_garda'],
    ...Object.keys(INTERNE).map(fn => [fn + '_intern', M_ACC, fn])]
  for (const [nou, mig, vechi] of verif) {
    const m = new RegExp(`^CREATE OR REPLACE FUNCTION public\\.${nou}\\(`, 'm').exec(textMig)
    if (!m) throw new Error(nou + ': lipsește din migrarea generată')
    const j = textMig.indexOf('$f$;\n', textMig.indexOf('AS $f$', m.index))
    const corpNouT = corpDin(textMig.slice(m.index, j + 4))
    if (faraBlocuri(corpNouT) !== corpDin(blocVechi(mig, vechi))) throw new Error(nou + ': corpul fără blocuri ≠ corpul aplicat')
  }
  return { textMig, textRev }
}

module.exports = { NUME, F_MIG, F_REV, S_MIG, S_REV, INTERNE, AMBALAJE, MSG, MSG_RUTA, blocVechi, corpDin, faraBlocuri, genereaza, inlocuiriS0b, verbatimS0b }

if (require.main === module) {
  const { textMig, textRev } = genereaza()
  if (process.argv.includes('--verifica')) {
    const a = citeste(F_MIG) === textMig, b = citeste(F_REV) === textRev
    console.log(`${F_MIG}: ${a ? 'identic' : 'DIFERIT'}; ${F_REV}: ${b ? 'identic' : 'DIFERIT'}`)
    process.exit(a && b ? 0 : 1)
  }
  fs.writeFileSync(path.join(ROOT, F_MIG), textMig)
  fs.writeFileSync(path.join(ROOT, F_REV), textRev)
  console.log(`scrise: ${F_MIG} (${textMig.split('\n').length} linii), ${F_REV} (${textRev.split('\n').length} linii)`)
}
