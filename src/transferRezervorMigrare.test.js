// Verificări STATICE ale migrării 20270230a (transfer între rezervoare) și ale revenirii ei: gărzile runnerului, ordinea lock-urilor (NOWAIT, în
// ordinea id-ului), preflight-ul md5 sub lock, drepturile, revenirea refuzată cu date (L14), paritatea JS ↔ SQL (codurile de refuz, limitele,
// parametrii RPC-ului). Comportamentul (aplicare, cazuri, revenire, mutanți): scripts/pglite/test_logistica_transfer_rezervor_local.mjs;
// concurența reală: scripts/probe/proba_20270230a_transfer_rezervor.sh (pe clonă).
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as T from './lib/transferRezervoare.js'

const cale = p => fileURLToPath(new URL('../' + p, import.meta.url))
const citeste = p => readFileSync(cale(p), 'utf8').replace(/\r/g, '')
const NUME = '20270230a_logistica_transfer_rezervor'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`
const F_PROBA = 'scripts/probe/proba_20270230a_transfer_rezervor.sh', F_DOC = 'docs/logistica/TRANSFER_REZERVOARE.md'
const MIG = citeste(F_MIG), REV = citeste(F_REV)
const MD5_VECHI = '5c058f5aa1417af9a3b500279151b7c0'
// ce vede validatorul la nivel superior: fără comentarii, literali și corpuri $tag$…$tag$
const nivelSuperior = t => {
  let s = '', i = 0
  while (i < t.length) {
    if (t.startsWith('--', i)) { const j = t.indexOf('\n', i); i = j < 0 ? t.length : j; continue }
    const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(t.slice(i))
    if (m) { const j = t.indexOf(m[0], i + m[0].length); i = j + m[0].length; s += ' $corp$ '; continue }
    if (t[i] === "'") { const j = t.indexOf("'", i + 1); i = j + 1; s += " 'lit' "; continue }
    s += t[i++]
  }
  return s
}
const corp = (t, semnatura) => { const i = t.indexOf(semnatura); const a = t.indexOf('$fn$', i) + 4; return t.slice(a, t.indexOf('$fn$', a)) }
const fnT = corp(MIG, 'CREATE FUNCTION public.fn_logistica_transfer_rezervor(')
const fnA = corp(MIG, 'CREATE FUNCTION public.fn_logistica_transfer_rezervor_anuleaza(')
const poz = (t, s) => { const i = t.indexOf(s); if (i < 0) throw new Error('lipsește: ' + s); return i }

describe('20270230a — gărzile runnerului, tranzacția, preflight-ul sub lock', () => {
  it('fără BEGIN / COMMIT / ROLLBACK la nivel superior (tranzacția o deschide runnerul); antet NEAPLICAT', () => {
    for (const t of [MIG, REV]) {
      expect(nivelSuperior(t)).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION|SAVEPOINT)\b\s*;/i)
      expect(t.split('\n')[0]).toMatch(/NEAPLICAT\. Runner: scripts\/livrare_migrare\.sh/)
    }
  })
  it('marcajul runnerului legat de txid: prima și ultima verificare, în migrare și în revenire', () => {
    const m = `current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${NUME}:' || txid_current()`
    const r = `current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${NUME}_ROLLBACK:' || txid_current()`
    expect(MIG.split(m).length - 1).toBe(2)
    expect(REV.split(r).length - 1).toBe(2)
    expect(poz(MIG, m)).toBeLessThan(poz(MIG, 'CREATE TABLE'))
    expect(MIG.lastIndexOf(m)).toBeGreaterThan(poz(MIG, 'DO $post$'))
    expect(MIG).toContain("IF current_user IS DISTINCT FROM 'postgres'")
    expect(MIG).toContain("lower(c) LIKE 'gazpet.livrare_migrare=%'")
  })
  it('preflight md5 al view-ului = valoarea din producție, DUPĂ lock-ul doar pe view (ALTER VIEW … OWNER), înainte de orice obiect nou', () => {
    const lock = poz(MIG, 'ALTER VIEW public.v_rezervor_consistenta OWNER TO postgres;')
    const md5 = poz(MIG, `md5(pg_get_viewdef('public.v_rezervor_consistenta'::regclass, true)) IS DISTINCT FROM '${MD5_VECHI}'`)
    expect(lock).toBeLessThan(md5)
    expect(md5).toBeLessThan(poz(MIG, 'CREATE TABLE'))
    expect(nivelSuperior(MIG)).not.toMatch(/LOCK\s+TABLE\s+public\.v_rezervor_consistenta/i)   // ar bloca recursiv tabelele view-ului
    expect(MIG).toContain("o.option_name = 'security_invoker'")
    // funcția de drept: corpul revizuit (md5 pe prosrc fără CR) + DEFINER + search_path + proprietar
    expect(MIG).toContain("md5(replace(p.prosrc, chr(13), '')) = '4372f65347dd0c73abe769ea148afc09'")
    expect(MIG).toContain('logistica_rezervoare are trigger-e nerevizuite')
  })
})

describe('20270230a — RPC-urile: ordinea lock-urilor (L06), identitatea (L08), idempotența (L04)', () => {
  it('transferul: advisory pe cheie → contor FOR UPDATE → rezervoarele în ordinea id-ului FOR UPDATE NOWAIT → scrieri', () => {
    const a = poz(fnT, "pg_advisory_xact_lock(hashtextextended('logistica_transfer_rezervor:' || p_cheie::text, 0))")
    const c = poz(fnT, 'FROM public.logistica_transferuri_rezervor_contor c WHERE c.an = v_an FOR UPDATE;')
    const r = poz(fnT, 'SELECT r.id FROM public.logistica_rezervoare r WHERE r.id IN (p_sursa, p_destinatie) ORDER BY r.id FOR UPDATE NOWAIT')
    const w = poz(fnT, 'INSERT INTO public.logistica_transferuri_rezervor (')
    expect(a).toBeLessThan(c); expect(c).toBeLessThan(r); expect(r).toBeLessThan(w)
    expect(poz(fnT, 'UPDATE public.logistica_rezervoare r SET stoc_curent_litri')).toBeGreaterThan(r)
    // după lock: nicio altă așteptare pe rezervoare (singurul FOR UPDATE pe rezervoare e cel cu NOWAIT)
    expect(fnT.match(/logistica_rezervoare r WHERE[^;]*FOR (UPDATE|SHARE|NO KEY UPDATE|KEY SHARE)/g)).toHaveLength(1)
    expect(fnT).toContain("EXCEPTION WHEN lock_not_available THEN\n    RAISE EXCEPTION 'REZERVOR_OCUPAT' USING ERRCODE = 'PT409'")
  })
  it('anularea: advisory pe transfer → advisory pe cheia anulării → verificarea cheii → rezervoarele NOWAIT → rândul transferului (r2: fără așteptare pe indexul unic ținând rezervoare)', () => {
    const a = poz(fnA, "pg_advisory_xact_lock(hashtextextended('logistica_transfer_rezervor_anulare:' || p_transfer::text, 0))")
    const k = poz(fnA, "pg_advisory_xact_lock(hashtextextended('logistica_transfer_rezervor_cheie_anulare:' || p_cheie::text, 0))")
    const e = poz(fnA, 'IF EXISTS (SELECT 1 FROM public.logistica_transferuri_rezervor t WHERE t.cheie_anulare = p_cheie) THEN')
    const r = poz(fnA, 'WHERE r.id IN (v_t.rezervor_sursa_id, v_t.rezervor_destinatie_id) ORDER BY r.id FOR UPDATE NOWAIT')
    const t = poz(fnA, 'FROM public.logistica_transferuri_rezervor t WHERE t.id = p_transfer FOR UPDATE;')
    expect(a).toBeLessThan(k); expect(k).toBeLessThan(e); expect(e).toBeLessThan(r); expect(r).toBeLessThan(t)
    expect(poz(fnA, 'SELECT * INTO v_t FROM public.logistica_transferuri_rezervor t WHERE t.id = p_transfer;')).toBeGreaterThan(k)
    // singurele scrieri în indexul unic al cheii de anulare sunt în acest RPC (după advisory-ul cheii)
    expect(fnT).not.toContain('cheie_anulare')
    expect(fnA).not.toContain('logistica_transferuri_rezervor_contor')
  })
  it('identitatea doar din auth.uid(); dreptul = fn_logistica_alocari_poate_scrie(); refuzul de drept înaintea oricărei citiri', () => {
    for (const f of [fnT, fnA]) {
      expect(f).toContain('v_uid uuid := auth.uid();')
      expect(poz(f, 'IF v_uid IS NULL THEN RAISE EXCEPTION')).toBeLessThan(poz(f, 'pg_advisory_xact_lock'))
      expect(poz(f, 'IF public.fn_logistica_alocari_poate_scrie() IS NOT TRUE THEN')).toBeLessThan(poz(f, 'pg_advisory_xact_lock'))
      expect(f).not.toMatch(/request\.jwt|set_config|current_user|session_user|\bexecute\b/i)   // GATE 0e + L08
    }
    expect(MIG).not.toMatch(/p_user|p_uid|p_profil/)
  })
  it('idempotența: aceeași cheie compară TOATE câmpurile intenției + contul', () => {
    for (const c of ['v_ex.rezervor_sursa_id = p_sursa', 'v_ex.rezervor_destinatie_id = p_destinatie', 'v_ex.cantitate_litri = p_cantitate', 'v_ex.data_transfer = p_data',
      'v_ex.observatii IS NOT DISTINCT FROM v_obs', 'v_ex.motiv_stoc IS NOT DISTINCT FROM v_motiv', 'v_ex.creat_de = v_uid']) expect(fnT).toContain(c)
    expect(MIG).toContain('CREATE UNIQUE INDEX ux_ltr_cheie ON public.logistica_transferuri_rezervor (cheie);')
    expect(MIG).toContain('CREATE UNIQUE INDEX ux_ltr_numar_aviz ON public.logistica_transferuri_rezervor (numar_aviz);')
    expect(MIG).toContain('CREATE UNIQUE INDEX ux_ltr_cheie_anulare ON public.logistica_transferuri_rezervor (cheie_anulare) WHERE cheie_anulare IS NOT NULL;')
  })
  it('numărul avizului: TR-<an>-<minim 4 cifre>, fără tăiere peste 9999 (aceeași formulă în RPC și în CHECK)', () => {
    const f = "lpad(v_secv::text, greatest(4, length(v_secv::text)), '0')"
    expect(fnT).toContain(`v_numar := 'TR-' || v_an::text || '-' || ${f};`)
    expect(MIG).toContain("numar_aviz = 'TR-' || an::text || '-' || lpad(secventa::text, greatest(4, length(secventa::text)), '0')")
  })
})

describe('20270230a — drepturile', () => {
  it('RPC-urile: DEFINER, search_path fix, REVOKE de la PUBLIC / anon / authenticated / service_role, apoi EXECUTE doar pentru authenticated', () => {
    expect(MIG.match(/LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS \$fn\$/g)).toHaveLength(2)
    expect(MIG).toContain('REVOKE ALL ON FUNCTION public.fn_logistica_transfer_rezervor(uuid, integer, integer, numeric, date, text, text),\n  public.fn_logistica_transfer_rezervor_anuleaza(bigint, uuid, text) FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('GRANT EXECUTE ON FUNCTION public.fn_logistica_transfer_rezervor(uuid, integer, integer, numeric, date, text, text),\n  public.fn_logistica_transfer_rezervor_anuleaza(bigint, uuid, text) TO authenticated;')
    expect(nivelSuperior(MIG).match(/GRANT\s+EXECUTE/g)).toHaveLength(1)
  })
  it('tabelele: RLS, doar SELECT pentru authenticated (+ service_role) pe registru, nimic pe contor și pe secvență; nicio politică de scriere', () => {
    expect(MIG).toContain('ALTER TABLE public.logistica_transferuri_rezervor ENABLE ROW LEVEL SECURITY;')
    expect(MIG).toContain('ALTER TABLE public.logistica_transferuri_rezervor_contor ENABLE ROW LEVEL SECURITY;')
    expect(MIG).toContain('REVOKE ALL ON TABLE public.logistica_transferuri_rezervor, public.logistica_transferuri_rezervor_contor FROM PUBLIC, anon, authenticated, service_role;')
    expect(MIG).toContain('REVOKE ALL ON SEQUENCE public.logistica_transferuri_rezervor_id_seq FROM PUBLIC, anon, authenticated, service_role;')
    expect(nivelSuperior(MIG).match(/GRANT\s+[A-Z, ]+\s+ON\s+TABLE[^;]+;/g)).toEqual(['GRANT SELECT ON TABLE public.logistica_transferuri_rezervor TO authenticated, service_role;'])
    expect(nivelSuperior(MIG).match(/CREATE POLICY[^;]+;/g)).toEqual(["CREATE POLICY ltr_select_authenticated ON public.logistica_transferuri_rezervor FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);"])
  })
  it('postcondițiile verifică fiecare drept SEPARAT (has_table_privilege cu listă = oricare)', () => {
    expect(MIG).toContain("FOREACH v_dr IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP")
    expect(MIG.replace(/--[^\n]*/g, '')).not.toMatch(/has_table_privilege\([^)]*'[A-Z]+,[A-Z]/)
  })
})

describe('20270230a — view-ul și revenirea (L14)', () => {
  it('v_rezervor_consistenta: aceleași coloane, transferurile NEANULATE în delta (intrări pe destinație, ieșiri pe sursă), security_invoker', () => {
    expect(MIG).toContain('CREATE OR REPLACE VIEW public.v_rezervor_consistenta WITH (security_invoker = on) AS')
    expect(MIG.match(/WHERE t\.anulat_la IS NULL/g)).toHaveLength(2)
    expect(MIG).toContain('SELECT t.rezervor_destinatie_id AS rezervor_id, t.cantitate_litri::numeric AS intrari, 0::numeric AS iesiri')
    expect(MIG).toContain('SELECT t.rezervor_sursa_id AS rezervor_id, 0::numeric AS intrari, t.cantitate_litri::numeric AS iesiri')
    expect(MIG).toContain('+ COALESCE(tr.total_tr_in, 0::numeric) - COALESCE(tr.total_tr_out, 0::numeric) AS delta_calc')
    // celelalte view-uri de motorină NU se ating
    for (const v of ['v_oscar_inchidere_zi', 'v_activitate_logistica_zilnica', 'v_alimentari_dubluri_oscar', 'v_audit_rompetrol_lunar', 'v_audit_split_detail', 'v_qr_reconciliere_lunara'])
      expect(nivelSuperior(MIG) + fnT + fnA, v).not.toContain(v)
  })
  it('revenirea: lock (view → contor → registru) ÎNAINTEA verificării „fără date”; refuz cu transferuri SAU contor; definiția veche exactă', () => {
    const v = poz(REV, 'ALTER VIEW public.v_rezervor_consistenta OWNER TO postgres;')
    const l = poz(REV, 'LOCK TABLE public.logistica_transferuri_rezervor_contor, public.logistica_transferuri_rezervor IN ACCESS EXCLUSIVE MODE;')
    const d = poz(REV, 'IF v_t > 0 OR v_c > 0 THEN')
    expect(v).toBeLessThan(l); expect(l).toBeLessThan(d)
    expect(d).toBeLessThan(poz(REV, 'DROP TABLE public.logistica_transferuri_rezervor;'))
    expect(poz(REV, 'CREATE OR REPLACE VIEW public.v_rezervor_consistenta')).toBeLessThan(poz(REV, 'DROP TABLE public.logistica_transferuri_rezervor;'))
    expect(REV).toContain(`IS DISTINCT FROM '${MD5_VECHI}'`)
    // textul vechi din revenire = textul din scheletul probei (= extrasul din producție, verificat pe PG17: md5 egal)
    const S = citeste(`supabase/tests/${NUME}_schelet.sql`)
    const vechi = t => t.slice(t.indexOf('AS  WITH ach AS ('), t.indexOf('WHERE r.activ = true;', t.indexOf('AS  WITH ach AS (')))
    expect(vechi(REV).length).toBeGreaterThan(1500)
    expect(vechi(REV)).toBe(vechi(S))
  })
  it('md5 al definiției noi: o singură valoare, aceeași în revenire, în proba pe clonă și în document', () => {
    const m = REV.match(/IS DISTINCT FROM '([0-9a-f]{32})'\n     OR NOT EXISTS/)
    expect(m).not.toBeNull()
    expect(m[1]).not.toBe(MD5_VECHI)
    for (const f of [F_PROBA, F_DOC]) expect(citeste(f), f).toContain(m[1])
  })
})

describe('paritatea JS ↔ SQL (L19)', () => {
  it('fiecare cod de refuz din RPC-uri are text în ecran', () => {
    const coduri = [...MIG.matchAll(/RAISE EXCEPTION '([A-Z_]+)' USING ERRCODE = 'PT\d{3}'/g)].map(x => x[1])
    expect(new Set(coduri).size).toBeGreaterThanOrEqual(15)
    for (const c of coduri) expect(T.MESAJ_COD, c).toHaveProperty(c)
  })
  it('limitele: cantitatea, data minimă, observațiile, motivele', () => {
    expect(fnT).toContain(`p_cantitate > ${T.LITRI_MAX} OR p_cantitate <> round(p_cantitate, 2)`)
    expect(MIG).toContain(`cantitate_litri <= ${T.LITRI_MAX}`)
    expect(fnT).toContain(`p_data < DATE '${T.DATA_MIN}'`)
    expect(MIG).toContain(`data_transfer >= DATE '${T.DATA_MIN}'`)
    expect(fnT).toContain(`length(v_obs) > ${T.OBS_MAX}`)
    expect(fnT).toContain(`length(v_motiv) < ${T.MOTIV_MIN} OR length(v_motiv) > ${T.MOTIV_MAX}`)
    expect(fnA).toContain(`length(v_motiv) < ${T.MOTIV_MIN} OR length(v_motiv) > ${T.MOTIV_MAX}`)
    expect(fnT).toContain(`IS DISTINCT FROM '${T.TIP_PROPRIU}'`)
  })
  it('parametrii RPC-ului = cheile construite de payloadTransfer (aceeași ordine)', () => {
    const sem = MIG.match(/CREATE FUNCTION public\.fn_logistica_transfer_rezervor\(([^)]*)\)/)[1]
    const param = [...sem.matchAll(/\b(p_[a-z_]+)\s/g)].map(x => x[1])
    expect(param).toEqual(Object.keys(T.payloadTransfer('k', { sursa: '1', destinatie: '2', litri: '1', data: '2026-01-01' })))
  })
  it('curățarea textelor: aceleași caractere la capete (spațiu, tab, LF, CR) în SQL și în JS', () => {
    expect(fnT).toContain("btrim(coalesce(p_observatii, ''), ' ' || chr(9) || chr(10) || chr(13))")
    expect(T.payloadTransfer('k', { sursa: 1, destinatie: 2, litri: '1', data: '2026-01-01', observatii: ' \t\r\nx\n\r\t ' }).p_observatii).toBe('x')
  })
})

// validatorul runnerului (Python), dacă există local; pe CI rulează la livrare
const py = ['python3', 'python'].find(p => { try { return spawnSync(p, ['--version'], { encoding: 'utf8' }).status === 0 } catch { return false } })
describe.skipIf(!py || !existsSync(cale('scripts/livrare_validator.py')))('validatorul runnerului', () => {
  it('migrarea și revenirea trec validatorul (fără plafon)', () => {
    for (const f of [F_MIG, F_REV]) {
      const r = spawnSync(py, [cale('scripts/livrare_validator.py'), cale(f), 'reg_0123456789abcdef', '--fara-plafon'], { encoding: 'utf8' })
      expect(r.status, f + ': ' + r.stderr).toBe(0)
    }
  })
})
