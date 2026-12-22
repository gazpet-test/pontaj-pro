// ofertare-ocrl v1 (21.12.2026, Faza 2 „OCR local implicit”, migrarea 20270310a; design docs/ofertare/OCR_LOCAL_IMPLICIT.md) — singura
// legătură a pasului `erp-local` de pe serverul AI cu cererile de citire locală ale documentelor scanate din Ofertare.
// DEPLOY cu verify_jwt = false: poarta e secretul din Vault (ca edge-urile pilotului ofertare-pdf-link / ofertare-ocr-scrie).
//
// Cerere:  POST { "op": <operație>, "args": { …EXACT cheile operației… } } cu antetul x-ocr-local-secret = Vault OCR_LOCAL_SECRET.
// Operații (fiecare = EXACT un RPC service_role din 20270310a, parametrii validați aici și reverificați în BD):
//   preia      { lucrator }                                                      → fn_ofertare_ocrl_preia
//   pdf        { cerere_id, token }                                              → fn_ofertare_ocrl_pdf + URL semnat 300 s (bucket ofertare)
//   heartbeat  { cerere_id, token, faza }                                        → fn_ofertare_ocrl_heartbeat
//   rezerva    { cerere_id, token, cheie, suma, scop }                           → fn_ofertare_ocrl_rezerva
//   deconteaza { cheie, cost }                     (cost = null: necunoscut)     → fn_ofertare_ocrl_deconteaza
//   text_scrie { cerere_id, token, text, pagini_necitite, producator, rezumat }  → fn_ofertare_ocrl_text_scrie
//   esec       { cerere_id, token, motiv }                                       → fn_ofertare_ocrl_esec
// Răspuns: 200 { rezultat: <jsonb-ul RPC-ului> } (pdf: { url, expira_in_sec, pdf_sha256 }) · 400 corp / parametri invalizi (nimic chemat) ·
//   401 neautorizat · 403 / 409 / 422 = refuz CERT al BD (cod Postgres 42501 / 55000 / 22023 în `cod`) · 429 limită de descărcări ·
//   502 semnare · 500 = eroare internă sau răspuns neașteptat (pentru apelant: rezultat NECUNOSCUT, L05 — reia cu aceeași cheie / același text).
//
// FIȘA DE SECURITATE (CLAUDE.md pct. 7):
//  (a) conținut EXTERN citit: doar corpul cererii de la serverul AI (id-uri, UUID-uri, sume, textul OCR al documentului = DATE, nu
//      instrucțiuni; nu e interpretat aici, doar validat ca formă și trecut RPC-ului care îl scrie ca text „OCR local neverificat”) și
//      fisier_path din BD (validat cu caleSigura înainte de semnare). PDF-ul NU e citit aici;
//  (b) scrie DOAR prin RPC-urile 20270310a: starea cererii de citire locală, rezervările / decontările de cost pe plafonul licitației
//      (+ plafonul lunar ai_plafon 'ofertare-ocr-local'), textul documentului prin garda de citire + proveniența 'ocr_local_neverificat'.
//      Emite un URL semnat de CITIRE, 300 s, pe bucketul ofertare. Nu trimite mail / mesaje, nu atinge drepturi; banii doar ca rezervare
//      înaintea unui apel Claude, sub plafonul aprobat de om în ERP (fn_ofertare_ocrl_porneste, poarta pe cheltuială);
//  (c) service_role: apelantul n-are cont Supabase; RPC-urile au EXECUTE doar pentru service_role, iar createSignedUrl îl cere.
//      Identitatea utilizatorului NU vine de aici (cerut_de / aprobat_de se citesc din BD, L08);
//  (d) cine pornește: doar deținătorul OCR_LOCAL_SECRET (fn_verifica_secret, fail closed: antet lipsă / formă greșită / BD căzută = 401);
//      fiecare operație pe o cerere cere tokenul preluării (CAS în BD), iar cererile le creează doar workerul NAS după ce un om a pornit
//      citirea licitației din ERP;
//  (e) confirmare umană: pornirea citirii + plafonul verificării Claude (ecranul Ofertare, ownerul sau responsabilul licitației);
//      oprirea verificării Claude oricând din ecran (fn_ofertare_ocrl_plafon_opreste); cifrele din text rămân „neverificate” până le
//      confirmă omul (cantitățile nu folosesc textul fără confirmare).
import { caleSigura } from '../_shared/poartaContractePdf.ts'
import { citesteCorp, esteApelOcrLocal, esteId, esteObiect, mesajEroare, raspuns, statusDinEroare } from '../_shared/ocrLocal.ts'

export const BUCKET = 'ofertare'
export const VALABIL_SEC = 300
export const MAX_TEXT = 900_000
// textul are cel mult 900.000 de caractere (UTF-16, ca length() din Postgres pe BMP); în UTF-8 cel mult 3 octeți pe caracter + restul corpului
export const MAX_CORP = 4 * 1024 * 1024
export const FAZE = ['descarcare', 'plan', 'citire', 'arbitraj', 'transcriere', 'scriere']
export const SCOPURI = ['arbitraj', 'transcriere']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const LUCRATOR = /^[a-z0-9._-]{1,40}$/
const PRODUCATOR = /^ocr-local-[a-z0-9-]{1,50}$/
const INCEPUT_TEXT = /^⟦PAGINA [0-9]+⟧/

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>
export type Mediu = {
  sb: {
    rpc: Rpc
    storage: { from: (b: string) => { createSignedUrl: (cale: string, sec: number) => PromiseLike<{ data: { signedUrl?: string } | null; error: unknown }> } }
  }
}

const esteUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
// sume de bani: număr finit, cel mult 4 zecimale (ca RPC-urile: p_suma = round(p_suma, 4)); se verifică pe reprezentarea zecimală
const zecimale4 = (v: number) => Math.abs(Math.round(v * 1e4) - v * 1e4) < 1e-6
const esteSuma = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1 && zecimale4(v)
const esteCost = (v: unknown): boolean => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 && zecimale4(v))
const esteMotiv = (v: unknown): v is string => typeof v === 'string' && v.length <= 300 && /\S/.test(v)
// Jakarinos r1 P2: numerotarea ORIGINALULUI (bucata unui PDF spart) = pagina_offset (<= 99999 în BD) + pagini (<= 9999); intervalul exact
// (offset + 1 .. offset + pagini) îl verifică fn_ofertare_ocrl_text_scrie. Aici doar forma: cel mult 9999 de pagini, fiecare în 1..109998.
export const MAX_PAGINA_ORIGINAL = 99999 + 9999
const estePagini = (v: unknown): v is number[] => Array.isArray(v) && v.length <= 9999 && v.every((x) => Number.isSafeInteger(x) && x >= 1 && x <= MAX_PAGINA_ORIGINAL)
const esteRezumat = (v: unknown): boolean => v === null || (esteObiect(v) && JSON.stringify(v).length <= 60_000)
const esteText = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TEXT && INCEPUT_TEXT.test(v)

// operația → RPC + validatorul fiecărui argument (EXACT aceste chei, toate prezente)
type Op = { fn: string; arg: Record<string, [string, (v: unknown) => boolean]> }
export const OPERATII: Record<string, Op> = {
  preia: { fn: 'fn_ofertare_ocrl_preia', arg: { lucrator: ['p_lucrator', (v) => typeof v === 'string' && LUCRATOR.test(v)] } },
  pdf: { fn: 'fn_ofertare_ocrl_pdf', arg: { cerere_id: ['p_cerere_id', esteId], token: ['p_token', esteUuid] } },
  heartbeat: {
    fn: 'fn_ofertare_ocrl_heartbeat',
    arg: { cerere_id: ['p_cerere_id', esteId], token: ['p_token', esteUuid], faza: ['p_faza', (v) => typeof v === 'string' && FAZE.includes(v)] },
  },
  rezerva: {
    fn: 'fn_ofertare_ocrl_rezerva',
    arg: {
      cerere_id: ['p_cerere_id', esteId], token: ['p_token', esteUuid], cheie: ['p_cheie', esteUuid], suma: ['p_suma', esteSuma],
      scop: ['p_scop', (v) => typeof v === 'string' && SCOPURI.includes(v)],
    },
  },
  deconteaza: { fn: 'fn_ofertare_ocrl_deconteaza', arg: { cheie: ['p_cheie', esteUuid], cost: ['p_cost', esteCost] } },
  text_scrie: {
    fn: 'fn_ofertare_ocrl_text_scrie',
    arg: {
      cerere_id: ['p_cerere_id', esteId], token: ['p_token', esteUuid], text: ['p_text', esteText], pagini_necitite: ['p_pagini_necitite', estePagini],
      producator: ['p_producator', (v) => typeof v === 'string' && PRODUCATOR.test(v)], rezumat: ['p_rezumat', esteRezumat],
    },
  },
  esec: { fn: 'fn_ofertare_ocrl_esec', arg: { cerere_id: ['p_cerere_id', esteId], token: ['p_token', esteUuid], motiv: ['p_motiv', esteMotiv] } },
}

export type Apel = { ok: true; op: string; fn: string; args: Record<string, unknown> } | { ok: false; error: string }
export function apelDinCorp(corp: unknown): Apel {
  if (!esteObiect(corp) || Object.keys(corp).sort().join(',') !== 'args,op') return { ok: false, error: 'Corp invalid: exact {op, args}' }
  const op = typeof corp.op === 'string' && Object.hasOwn(OPERATII, corp.op) ? OPERATII[corp.op] : null
  if (!op) return { ok: false, error: 'Operație necunoscută' }
  if (!esteObiect(corp.args)) return { ok: false, error: 'args trebuie să fie obiect' }
  const a = corp.args, chei = Object.keys(op.arg)
  if (Object.keys(a).length !== chei.length || chei.some((k) => !Object.hasOwn(a, k))) return { ok: false, error: 'args: exact ' + chei.join(', ') }
  const args: Record<string, unknown> = {}
  for (const k of chei) {
    const [p, valid] = op.arg[k]
    if (!valid(a[k])) return { ok: false, error: `args.${k} invalid` }
    args[p] = a[k]
  }
  return { ok: true, op: String(corp.op), fn: op.fn, args }
}

// refuz cert (cod Postgres) → statusul pilotului; codul trece la apelant ca să deosebească refuzul de necunoscut (L05)
function eroareRpc(e: unknown): Response {
  const cod = esteObiect(e) ? String(e.code || '') : ''
  const st = statusDinEroare(e)
  return raspuns(st, st === 500 ? { error: 'Eroare internă' } : { error: mesajEroare(e), cod })
}

export async function trateaza(req: Request, m: Mediu): Promise<Response> {
  if (req.method !== 'POST') return raspuns(405, { error: 'Doar POST' })
  if (!(await esteApelOcrLocal(req, m.sb))) return raspuns(401, { error: 'Neautorizat' })
  const c = await citesteCorp(req, MAX_CORP)
  if (!c.ok) return raspuns(c.status, { error: c.error })
  const apel = apelDinCorp(c.corp)
  if (!apel.ok) return raspuns(400, { error: apel.error })
  let data: unknown, error: unknown
  try {
    ({ data, error } = await m.sb.rpc(apel.fn, apel.args))
  } catch (_) {
    return raspuns(500, { error: 'Eroare internă' })   // transport căzut: necunoscut pentru apelant
  }
  if (error) return eroareRpc(error)
  if (!esteObiect(data)) return raspuns(500, { error: 'Răspuns neașteptat din BD' })
  if (apel.op !== 'pdf') return raspuns(200, { rezultat: data })
  // pdf: calea doar după „permis” (token + limita de 5 descărcări pe cerere, în BD)
  if (data.rezultat === 'respins') return raspuns(403, { error: 'Cererea nu e a acestui lucrător', cod: 'respins' })
  if (data.rezultat === 'limita') return raspuns(429, { error: 'Limita de descărcări a cererii atinsă', cod: 'limita' })
  if (data.rezultat !== 'permis' || typeof data.pdf_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(data.pdf_sha256)) {
    return raspuns(500, { error: 'Răspuns neașteptat din BD' })
  }
  const cale = caleSigura(data.fisier_path)
  if (!cale) return raspuns(422, { error: 'Cale PDF invalidă', cod: 'cale' })
  try {
    const { data: s, error: eS } = await m.sb.storage.from(BUCKET).createSignedUrl(cale, VALABIL_SEC)
    if (eS || !s?.signedUrl) return raspuns(502, { error: 'Fișierul nu a putut fi semnat' })
    return raspuns(200, { url: s.signedUrl, expira_in_sec: VALABIL_SEC, pdf_sha256: data.pdf_sha256 })
  } catch (_) {
    return raspuns(502, { error: 'Fișierul nu a putut fi semnat' })
  }
}
