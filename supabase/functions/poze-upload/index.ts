// poze-upload — entrypoint (migrarea 20270307c; decizia owner-ului 20.12.2026: varianta A = URL semnat, FĂRĂ drepturi Storage pentru rolul teren).
// NEPUBLICATĂ: publicarea, variabilele și pornirea = decizie separată, cu „da” (DUPĂ aplicarea migrării 20270307c; fără ea RPC-urile lipsesc
// și răspunsul e 503 POZE_NEACTIVAT). Publicare cu verify_jwt = true (implicit; NU în lista NO_JWT): orice cerere are JWT-ul unui utilizator,
// iar poarta reală e în BD (verify_jwt nu e poarta: cheia anon e și ea un JWT valid).
// Logica și contractul: ../_shared/pozeUpload.mjs (testată cu vitest: src/pozeUpload.test.js).
// Variabile (DOAR nume): SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (puse de platformă), POZE_UPLOAD_ACTIV ('da' = pornit;
//   orice altceva / lipsă = 503, edge inert), POZE_UPLOAD_ORIGINE (originea aplicației, pentru CORS; listă separată prin virgulă).
//
// FIȘA DE SECURITATE (CLAUDE.md pct. 7; detaliată în docs/portal_angajat/POZE_UPLOAD_RAPORT.md):
//  (a) conținut EXTERN citit: poza urcată de utilizator (NU e interpretată: doar mărimea, semnătura JPEG și SHA-256) și câmpurile cererii
//      (validate strict: tip, id-ul probei, cheia, mărimea; nicio cale, niciun bucket de la client);
//  (b) ce scrie: (1) prin RPC-uri, ca utilizatorul: o intrare în jurnalul pozelor (poze_upload_jurnal); (2) cu service_role: un URL semnat de
//      încărcare pe calea de așteptare din poze-incarcare (un singur fișier, fără suprascriere), copia verificată pe calea finală (probe-citiri
//      teren/<proba>/<poza>.jpg sau portal-observatii observatii/<fișa>/<poza>.jpg; fără suprascriere), ștergerea obiectului de așteptare DUPĂ
//      încheierea scrisă, încheierea în jurnal (fn_poze_upload_incheie, EXECUTE doar service_role). Nu leagă poza de nimic: legarea o fac
//      RPC-urile existente (Probe / observația), cu JWT-ul utilizatorului. Fără mail / SMS, fără bani, fără drepturi;
//  (c) identități: RPC-urile cere / verifica cu JWT-ul UTILIZATORULUI (cheia anon + Authorization): auth.uid() + rolul real decid poarta în BD
//      (Probe: probe_teren_acces(true); observația: fn_portal_angajat_curent). service_role DOAR pentru Storage (bucket-urile noi sunt închise
//      clienților prin politici restrictive; rolul teren nu are deloc Storage) și pentru încheiere, DUPĂ verificarea octeților;
//  (d) cine o poate porni: orice cont logat poate face cererea, dar fără dreptul Probe (sau fără identitatea portalului) primește 403 din BD
//      ÎNAINTEA oricărei semnări; cheia anon singură = refuz în BD; comutatorul POZE_UPLOAD_ACTIV oprit = 503 pentru toți;
//  (e) confirmare umană: acțiunea e a omului (poza aleasă în ecran); nu pornește nimic automat și nu citește conținut extern în fundal.
//  Acțiunea „vezi_observatie” (22.12.2026, HR -> Observații, „Vezi poza”): NU scrie nimic. Poarta: fn_concediu_este_hr = true ca utilizatorul
//  (owner sau 'hr' editor / admin; aceeași funcție e politica SELECT a tabelului), apoi rândul citit ca utilizatorul (RLS). service_role
//  semnează un URL de DESCĂRCARE de 5 minute DOAR pe poza_path a acelui rând (forma CHECK-ului tabelului reverificată); clientul trimite
//  doar id-ul observației. Contul teren / cheia anon / alt utilizator ERP = 403 înaintea oricărei atingeri a Storage-ului.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { trateaza, esteDuplicat } from '../_shared/pozeUpload.mjs'

const URL_SB = Deno.env.get('SUPABASE_URL') || ''
const ANON = Deno.env.get('SUPABASE_ANON_KEY') || ''
const SERVICIU = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const optiuni = { auth: { persistSession: false, autoRefreshToken: false } }
const sb = URL_SB && SERVICIU ? createClient(URL_SB, SERVICIU, optiuni) : null

const server = {
  rpc: (nume: string, argumente: Record<string, unknown>) => sb!.rpc(nume, argumente),
  semneaza: (bucket: string, cale: string) => sb!.storage.from(bucket).createSignedUploadUrl(cale),
  descarca: async (bucket: string, cale: string) => {
    const { data, error } = await sb!.storage.from(bucket).download(cale)
    return error || !data ? { data: null, error: error ?? new Error('fara continut') } : { data: new Uint8Array(await data.arrayBuffer()), error: null }
  },
  urca: async (bucket: string, cale: string, octeti: Uint8Array) => {
    const { error } = await sb!.storage.from(bucket).upload(cale, octeti, { contentType: 'image/jpeg', upsert: false })
    return esteDuplicat(error) ? { error: null, exista: true } : { error }
  },
  sterge: (bucket: string, cale: string) => sb!.storage.from(bucket).remove([cale]),
  // URL semnat de DESCĂRCARE (doar acțiunea vezi_observatie, pe calea rândului citit ca utilizatorul)
  semneazaCitire: (bucket: string, cale: string, secunde: number) => sb!.storage.from(bucket).createSignedUrl(cale, secunde),
}

Deno.serve((req: Request) => {
  if (!sb || !ANON) return new Response(JSON.stringify({ ok: false, eroare: 'POZE_CONFIGURARE' }), { status: 500, headers: { 'content-type': 'application/json' } })
  return trateaza(req, {
    env: (k: string) => Deno.env.get(k),
    caUtilizator: (auth: string) => {
      const c = createClient(URL_SB, ANON, { ...optiuni, global: { headers: { Authorization: auth } } })
      return {
        rpc: (nume: string, argumente: Record<string, unknown>) => c.rpc(nume, argumente),
        // citirea CA UTILIZATORUL (RLS portal_observatii_sel_hr): un rând pe care nu-l vede = null
        citesteObservatie: (id: number) => c.from('portal_observatii').select('id, employee_id, poza_path').eq('id', id).maybeSingle(),
      }
    },
    server,
  })
})
