// instruiriFlux.js — „Generează și confirmă”: pașii în ORDINEA care nu lasă goluri de numere (rezervarea e idempotentă: la o reluare se refolosesc aceleași numere).
// 1. valideaza → 2. prezența (confirmată în masă) → 3. setul de documente → 4. numerele → 5. PDF-ul → 6. încărcarea → 7. confirmarea dosarului.
import { valideaza, planDocumente, contextZi } from './instruiriPlan.js'
import { paginiZi } from '../lib/instruiriZilnice/instruiriDocs.js'
import { genereazaPdfInstruiri } from '../lib/instruiriZilnice/instruiriPdf.js'
import * as api from './instruiriApi.js'

export async function genereazaSiConfirma({ client, proiect, setari, data, ziId, randuri, utilaje, roluri, pdf = genereazaPdfInstruiri, citesteSemnaturi = api.semnaturiZi, pas = () => {} }) {
  const probleme = valideaza(randuri)
  if (probleme.length) throw Object.assign(new Error(probleme.join(' ')), { validare: true })
  pas('Salvez prezența…'); await api.salveazaPrezenta(client, ziId, randuri, true)
  // semnăturile ACTIVE ale persoanelor prezente ȘI confirmate (lista vine din BD, după confirmarea prezenței); cele în așteptare NU intră. Eroare = oprire (nu un PDF tăcut fără semnături).
  pas('Citesc semnăturile…')
  const semnaturi = {}
  for (const [id, s] of Object.entries(await citesteSemnaturi(client, ziId))) if (s && typeof s.activa === 'string' && s.activa) semnaturi[id] = s.activa
  pas('Pregătesc documentele…'); await api.seteazaDocumente(client, ziId, planDocumente(randuri))
  pas('Rezerv numerele…'); const docsRezervate = await api.rezervaNumere(client, ziId)
  pas('Generez PDF-ul…')
  const blob = await pdf(paginiZi(contextZi({ proiect, setari, data, randuri, docsRezervate, utilaje, roluri, semnaturi })))
  pas('Încarc PDF-ul…'); const path = await api.incarcaPdf(client, proiect.id, data, blob)
  pas('Confirm…'); await api.confirmaZi(client, ziId, path)
  return path
}
