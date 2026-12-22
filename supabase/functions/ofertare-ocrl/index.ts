// ofertare-ocrl — entrypoint. Logica, contractul și fișa de securitate a–e: ./handler.ts. DEPLOY cu verify_jwt = false (poarta în cod:
// x-ocr-local-secret = Vault OCR_LOCAL_SECRET, fn_verifica_secret, fail closed). NEPUBLICAT până la „da”-ul owner-ului (migrarea 20270310a întâi).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { raspuns } from '../_shared/ocrLocal.ts'
import { trateaza } from './handler.ts'

Deno.serve(async (req: Request) => {
  const url = Deno.env.get('SUPABASE_URL'), cheie = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !cheie) return raspuns(500, { error: 'Configurare lipsă' })
  const sb = createClient(url, cheie, { auth: { persistSession: false, autoRefreshToken: false } })
  return await trateaza(req, { sb: sb as any })
})
