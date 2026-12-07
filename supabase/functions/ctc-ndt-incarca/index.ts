// ctc-ndt-incarca v1 (decizia owner-ului 07.12.2026, migrarea 20270212a) — încărcarea scanului unei autorizații a unei FIRME de control
// nedistructiv DIRECT din CTC (document nou sau fișier înlocuit), FĂRĂ acces la modulul Ofertare și fără să deschidă bucket-ul ofertare.
// Funcție SEPARATĂ de ctc-autorizatie-fisier (care rămâne doar citire: fișa ei „nu scrie nimic” e neschimbată).
// NEDEPLOYATĂ: o publică coordonatorul DUPĂ migrarea 20270212a (fără ea răspunde 503 „încă neactivă”) și ÎNAINTE de merge
// (docs/ctc/AUTORIZATII_CARTE_TEHNICA.md). Deploy cu verify_jwt = true; poarta reală e verificarea din BD.
//
// Cerere:  POST multipart/form-data cu EXACT două câmpuri: `cerere` (text JSON: { cheie, partener_id, date } pentru un document nou SAU
//          { cheie, document_id, versiune } pentru fișierul înlocuit) și `fisier` (PDF, 1 B – 20 MiB); Authorization: Bearer <JWT-ul utilizatorului>.
// Răspuns: 200 { stare: 'aplicat', document_id } · 400 cerere invalidă · 401 fără JWT · 403 fără scriere CTC · 404 firmă / document inexistent ·
//          409 cheie folosită / document modificat între timp / încărcare abandonată (cu motiv) · 413 prea mare · 415 nu e PDF · 422 PDF invalid ·
//          502 urcarea eșuată · 503 migrarea neaplicată sau fișierul încă negăsit în stocare · 500 configurare / BD. `necunoscut: true` = nu știm
//          dacă s-a scris: se reia IDENTIC (aceeași cheie), nu cu o cheie nouă (L05).
//
// FIȘA DE SECURITATE (CLAUDE.md pct. 7):
//  (a) conținut EXTERN citit: fișierul trimis de utilizator (NU e interpretat: doar tipul declarat, mărimea, semnătura %PDF- și SHA-256) și
//      câmpurile cererii (validate strict aici; forma datelor o decide BD-ul). Nimic din fișier nu devine instrucțiune;
//  (b) ce scrie: (1) un singur obiect NOU în bucket-ul ofertare, pe EXACT calea rezervată de BD pentru cererea utilizatorului
//      (parteneri/<firmă>/ndt/<cheie>.pdf, verificată aici înainte de urcare); (2) prin RPC-uri, ca utilizatorul: un rând
//      ofertare_parteneri_documente cu categoria FORȚATĂ autorizatie_ndt (sau doar calea fișierului pe un rând NDT existent) + jurnalul.
//      NU șterge și NU suprascrie nimic (nici fișierul înlocuit, nici unul urcat pentru o încărcare neterminată; urcarea e fără upsert, iar un
//      obiect deja existent pe cale e acceptat doar cu același SHA-256), nu trimite mailuri, nu atinge bani / drepturi;
//  (c) identități: (1) RPC-urile fn_ndt_aut_rezerva / fn_ndt_aut_finalizeaza rulează cu JWT-ul UTILIZATORULUI (cheia anon + Authorization),
//      deci auth.uid() = utilizatorul și dreptul de scriere CTC (fn_ctc_drept(true): owner sau ctc / ctc.* editor / admin) se verifică în BD
//      (L07, L08, L09); (2) service_role DOAR pentru storage.upload pe calea rezervată — necesar fiindcă bucket-ul ofertare nu primește politici
//      pentru CTC (decizia: fără acces la Ofertare); și download DOAR pe aceeași cale, la reluare, pentru compararea SHA-256; (3) r3: RPC-ul
//      fn_ndt_aut_confirma cu service_role (EXECUTE doar pentru el) — confirmă rezervarea DOAR după verificarea conținutului; nu scrie documente.
//      Finalizarea (scrierea documentului) rămâne cu JWT-ul utilizatorului și refuză o rezervare neconfirmată. Fără rezervare reușită nu se
//      urcă nimic;
//  (d) cine o poate porni: orice cont logat poate face cererea, dar fără scriere CTC primește 403 din BD ÎNAINTE de orice urcare; cheia anon
//      singură (fără sub) = 403; verify_jwt nu e poarta (cheia anon e un JWT valid);
//  (e) confirmare umană: acțiunea însăși e a omului (butonul din CTC); nu pornește nimic automat și nu citește conținut extern în fundal.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { PLAFON_CORP, citesteCorpLimitat, esteDuplicat, trateazaIncarcare } from '../_shared/ctcNdtIncarca.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function raspuns(status: number, corp: Record<string, unknown>): Response {
  return new Response(JSON.stringify(corp), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return raspuns(405, { error: 'Doar POST' })
  const url = Deno.env.get('SUPABASE_URL')
  const anon = Deno.env.get('SUPABASE_ANON_KEY')
  const cheie = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !cheie) return raspuns(500, { error: 'Configurare lipsă' })

  const auth = req.headers.get('Authorization') || ''
  if (!/^Bearer\s+\S+$/i.test(auth)) return raspuns(401, { error: 'Neautorizat' })
  if (!/^multipart\/form-data;/i.test(req.headers.get('Content-Type') || '')) return raspuns(415, { error: 'Se așteaptă multipart/form-data' })
  // corpul mare se refuză înainte de citire (antetul, dacă există) ȘI în timpul citirii (plafon de octeți, independent de antet; r3 P2)
  const lungime = Number(req.headers.get('Content-Length') || 'NaN')
  if (Number.isFinite(lungime) && lungime > PLAFON_CORP) return raspuns(413, { error: 'Fișierul depășește 20 MB' })
  let octetiCorp: Uint8Array | null
  try { octetiCorp = await citesteCorpLimitat(req.body, PLAFON_CORP) } catch (_) { return raspuns(400, { error: 'Corpul cererii nu a putut fi citit' }) }
  if (octetiCorp === null) return raspuns(413, { error: 'Fișierul depășește 20 MB' })

  let form: FormData
  try {
    form = await new Response(new Uint8Array(octetiCorp), { headers: { 'Content-Type': req.headers.get('Content-Type') || '' } }).formData()
  } catch (_) { return raspuns(400, { error: 'Formular invalid' }) }
  const chei = [...new Set([...form.keys()])].sort().join(',')
  if (chei !== 'cerere,fisier' || form.getAll('cerere').length !== 1 || form.getAll('fisier').length !== 1) {
    return raspuns(400, { error: 'Se așteaptă exact câmpurile cerere și fisier' })
  }
  const cerere = form.get('cerere')
  const f = form.get('fisier')
  if (typeof cerere !== 'string' || !(f instanceof File)) return raspuns(400, { error: 'Câmpurile cerere / fisier au alt tip' })

  // RPC-urile: în BD, CA UTILIZATORUL (auth.uid() din JWT-ul lui) — nu cu service_role
  const caUtilizator = createClient(url, anon, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  // urcarea: service_role DOAR pentru calea rezervată (verificată în trateazaIncarcare înainte de apel)
  const sb = createClient(url, cheie, { auth: { persistSession: false, autoRefreshToken: false } })
  const r = await trateazaIncarcare(cerere, { type: f.type, size: f.size, bytes: async () => new Uint8Array(await f.arrayBuffer()) }, {
    rpc: async (nume, argumente) => await caUtilizator.rpc(nume, argumente),
    // FĂRĂ suprascriere (r2): obiectul deja existent se raportează ca `exista`, iar logica îl acceptă doar cu același SHA-256
    urca: async (bucket, cale, octeti, tip) => {
      const { error } = await sb.storage.from(bucket).upload(cale, new Uint8Array(octeti), { contentType: tip, upsert: false })
      return esteDuplicat(error) ? { error: null, exista: true } : { error }
    },
    // r3: confirmarea conținutului verificat — fn_ndt_aut_confirma are EXECUTE DOAR pentru service_role (autorul nu o poate emite singur)
    confirma: async (cheie, sha256) => await sb.rpc('fn_ndt_aut_confirma', { p_cheie: cheie, p_sha256: sha256 }),
    descarca: async (bucket, cale) => {
      const { data, error } = await sb.storage.from(bucket).download(cale)
      return error || !data ? { data: null, error: error ?? new Error('fără conținut') } : { data: new Uint8Array(await data.arrayBuffer()), error: null }
    },
  })
  return raspuns(r.status, r.corp)
})
