'use strict'
// ═══════════════════════════════════════════════════════
// nas_instruiri_sync.cjs — Gazpet NAS Sync „Instruiri zilnice” (E4)
// Rulează în containerul de pe NAS (ca gazpet-facturi-sync / gazpet-corespondenta), cu volumul Proiecte_in_Executie montat :rw. Ia din BD dosarele confirmate / trimise
// cu PDF necopiat (fn_instruiri_nas_de_facut, service_role) și scrie PDF-ul în <folder proiect>/instruiri zilnice/ (subfolderul se creează dacă lipsește; folderul PROIECTULUI trebuie să existe).
// Folderul vine DOAR din setarea proiectului (instruiri_proiect_setari.folder_nas, validată în BD și aici): nu se ghicește. Marcarea (nas_synced) o face fn_instruiri_nas_marcheaza.
// Env necesare: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Opționale: NAS_BASE_PATH (default /data/Proiecte_in_Executie), MAX_DOCS_PER_RUN (20), DRY_RUN=1.
// Citirea PDF-ului din Storage: doar la o cale verificată (<proiect>/instruiri/<data>/instruiri_<data>_<sufix>.pdf). Nimic din ce e în PDF / nume nu ajunge în comenzi sau în căi.
// ═══════════════════════════════════════════════════════
const SUPABASE_URL = process.env.SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
const NAS_BASE = process.env.NAS_BASE_PATH || '/data/Proiecte_in_Executie'
const MAX_DOCS = Math.max(1, Math.min(100, parseInt(process.env.MAX_DOCS_PER_RUN || '20', 10) || 20))
const DRY_RUN = process.env.DRY_RUN === '1'
if (!SUPABASE_URL || !SUPABASE_KEY) { console.error('Lipsesc SUPABASE_URL sau SUPABASE_SERVICE_ROLE_KEY'); process.exit(1) }

const fs = require('fs')
const { createClient } = require('@supabase/supabase-js')
const { proceseaza } = require('./nas_instruiri_lib.cjs')
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } })

async function main() {
  console.log(`\nNAS Sync Instruiri zilnice — ${new Date().toISOString()} · NAS: ${NAS_BASE} · max ${MAX_DOCS}${DRY_RUN ? ' · DRY RUN' : ''}`)
  const { data: rows, error } = await supabase.rpc('fn_instruiri_nas_de_facut', { p_limit: MAX_DOCS })
  if (error) { console.error('Eroare fn_instruiri_nas_de_facut:', error.message); process.exit(1) }
  if (!Array.isArray(rows) || !rows.length) { console.log('Nimic de copiat.'); return }
  const descarca = async cale => {
    const { data, error: e } = await supabase.storage.from('executie-contracte').download(cale)
    if (e || !data) throw new Error('download storage: ' + (e && e.message))
    return Buffer.from(await data.arrayBuffer())
  }
  const r = await proceseaza({ rows, rpc: (n, a) => supabase.rpc(n, a), descarca, fs, base: NAS_BASE, dryRun: DRY_RUN, log: m => console.log('  ' + m) })
  console.log(`Gata: ${r.copiate} copiate, ${r.sarite} sărite, ${r.esuate} eșuate.`)
  if (r.esuate) process.exitCode = 2
}
main().catch(e => { console.error('Eroare fatală:', e); process.exit(1) })
