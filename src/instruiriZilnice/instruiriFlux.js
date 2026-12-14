// instruiriFlux.js — „Generează și confirmă”: pașii în ORDINEA care nu lasă goluri de numere (rezervarea e idempotentă: la o reluare se refolosesc aceleași numere).
// 1. valideaza → 2. prezența (confirmată în masă) → 3. setul de documente → 4. numerele → 5. PDF-ul → 6. încărcarea → 7. confirmarea dosarului.
import { valideaza, planDocumente, contextZi } from './instruiriPlan.js'
import { paginiZi } from '../lib/instruiriZilnice/instruiriDocs.js'
import { genereazaPdfInstruiri } from '../lib/instruiriZilnice/instruiriPdf.js'
import * as api from './instruiriApi.js'
import { amprentaPrezenta } from './instruiriAmprenta.js'

export async function genereazaSiConfirma({ client, proiect, setari, data, ziId, randuri, utilaje, roluri, pdf = genereazaPdfInstruiri, citesteSemnaturi = api.semnaturiZi, citestePrezenta = api.prezentaZiBd, pas = () => {} }) {
  const probleme = valideaza(randuri)
  if (probleme.length) throw Object.assign(new Error(probleme.join(' ')), { validare: true })
  pas('Salvez prezența…'); await api.salveazaPrezenta(client, ziId, randuri, true)
  // semnăturile ACTIVE ale persoanelor prezente ȘI confirmate (lista vine din BD, după confirmarea prezenței); cele în așteptare NU intră. Eroare = oprire (nu un PDF tăcut fără semnături).
  pas('Citesc semnăturile…')
  const semnaturi = {}
  const raspuns = await citesteSemnaturi(client, ziId)
  // acoperirea: orice persoană prezentă (cu tronson) din prezența tocmai confirmată TREBUIE să aibă intrare în răspuns (o intrare lipsă = răspuns incomplet, nu „fără semnătură”)
  const lipsa = randuri.filter(r => r.prezent && r.tronson_cod && !(raspuns && typeof raspuns === 'object' && raspuns[r.employee_id] && typeof raspuns[r.employee_id] === 'object'))
  if (lipsa.length) throw new Error(`Răspunsul serviciului de semnături nu acoperă toate persoanele prezente (${lipsa.slice(0, 3).map(r => r.nume).join(', ')}${lipsa.length > 3 ? '…' : ''}). Reîncearcă.`)
  for (const [id, s] of Object.entries(raspuns)) if (s && typeof s.activa === 'string' && s.activa) semnaturi[id] = s.activa
  pas('Pregătesc documentele…'); await api.seteazaDocumente(client, ziId, planDocumente(randuri))
  pas('Rezerv numerele…'); const docsRezervate = await api.rezervaNumere(client, ziId)
  pas('Generez PDF-ul…')
  const blob = await pdf(paginiZi(contextZi({ proiect, setari, data, randuri, docsRezervate, utilaje, roluri, semnaturi })))
  pas('Încarc PDF-ul…'); const path = await api.incarcaPdf(client, proiect.id, data, blob)
  // ultima verificare înainte de confirmare: prezența din BD trebuie să fie EXACT cea din care s-au generat documentele și semnăturile (altcineva a putut-o schimba între timp).
  // Nu e atomică cu confirmarea (ar cere o verificare în RPC); reduce fereastra la cererea de confirmare.
  pas('Verific prezența…')
  const bd = await citestePrezenta(client, proiect.id, data)
  const cheie = r => `${r.employee_id}|${r.tronson_cod || ''}|${r.echipa || ''}`
  // starea COMPLETĂ a prezenței: orice rând prezent din BD (și neconfirmat, și în plus) trebuie să corespundă exact unui rând dorit, confirmat
  const dorite = randuri.filter(r => r.prezent).map(r => cheie(r) + '|c').sort()
  const reale = bd.filter(r => r.prezent).map(r => cheie(r) + (r.confirmata ? '|c' : '|n')).sort()
  if (dorite.length !== reale.length || dorite.some((x, i) => x !== reale[i])) throw new Error('Prezența a fost schimbată de altcineva în timpul generării. Documentele NU au fost confirmate: reîncarcă lista și reia.')
  pas('Confirm…'); await api.confirmaZi(client, ziId, path, await amprentaPrezenta(randuri))   // BD refuză dacă prezența s-a schimbat față de cea din care s-a generat PDF-ul (atomic, sub lock)
  return path
}
