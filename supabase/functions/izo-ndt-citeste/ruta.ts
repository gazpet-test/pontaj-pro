// izo-ndt-citeste / ruta.ts — alegerea modului după corpul cererii: { mod: 'imparte', … } = împărțirea PDF-ului (imparte.ts);
// orice alt corp = citirea unui buletin, EXACT ca înainte (handler.ts primește cererea originală, neatinsă: corpul se citește pe o copie).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import { citesteCorp } from '../_shared/ocrLocal.ts'
import { type ConfigNdt, citesteBuletinNdt } from './handler.ts'
import { type DepsImparte, imparteBuletineNdt, MESAJE_IMPARTE } from './imparte.ts'

export const MAX_CORP_RUTA = 8192

export async function ruteazaNdt(req: Request, caller: SupabaseClient, ledger: SupabaseClient, cfg: ConfigNdt, cors: Record<string, string>,
  depsImparte: DepsImparte = {}): Promise<Response> {
  if (req.method !== 'POST' || !req.body) return await citesteBuletinNdt(req, caller, ledger, cfg, cors)
  const corp = await citesteCorp(req.clone(), MAX_CORP_RUTA)
  if (corp.ok && corp.corp && typeof corp.corp === 'object' && !Array.isArray(corp.corp) && (corp.corp as Record<string, unknown>).mod === 'imparte') {
    return await imparteBuletineNdt(req, corp.corp, caller, ledger, { apiKey: cfg.apiKey }, cors, depsImparte)
  }
  // corp ilizibil / prea mare / fără mod: calea veche decide (aceleași refuzuri ca până acum)
  if (!corp.ok && corp.status === 413) {
    return new Response(JSON.stringify({ success: false, eroare: 'cerere_invalida', mesaj: MESAJE_IMPARTE.cerere_invalida }),
      { status: 413, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  }
  return await citesteBuletinNdt(req, caller, ledger, cfg, cors)
}
