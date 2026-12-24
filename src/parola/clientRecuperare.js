// „Am uitat parola”: clientul Supabase al recuperării, SEPARAT de cel al aplicației (src/lib/supabase.js).
// Sesiunea de recuperare stă doar în memoria paginii: fără localStorage (altă filă, reîncărcarea sau tasta înapoi nu o văd și nu deschid
// ERP-ul / chat-ul cu ea), fără reîmprospătare automată, fără citirea adresei (linkul îl preia parolaLogica.js înaintea tuturor clienților).
// Fluxul „implicit” (nu PKCE): linkul trebuie să meargă și pe alt dispozitiv decât cel de pe care s-a cerut.
import { createClient } from '@supabase/supabase-js'
import { optiuniClient } from '../lib/sesiuneCereri.js'

export const CHEIE_STOCARE_RECUPERARE = 'gazpet-parola-noua'

export const optiuniRecuperare = cheiePublica => ({
  ...optiuniClient(cheiePublica),
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'implicit', storageKey: CHEIE_STOCARE_RECUPERARE },
})

export function creeazaClientRecuperare(url = import.meta.env.VITE_SUPABASE_URL, cheiePublica = import.meta.env.VITE_SUPABASE_ANON_KEY) {
  return createClient(url, cheiePublica, optiuniRecuperare(cheiePublica))
}
