// instruiriTrimite.mjs — logica PURA (fără Deno / fără rețea) a funcției edge „instruiri-trimite” (Instruiri zilnice, E4): trimiterea PDF-ului confirmat pe mail (Resend) și alertele de dimineață.
// Dependențele (RPC, Storage, Resend) se INJECTEAZĂ; testată cu vitest (src/instruiriTrimiteEdge.test.js). Regulile de TIMP stau în SQL (migrarea 20270226a), nu aici:
// funcția doar cere „ce e de făcut acum”, REVENDICĂ atomic fiecare dosar / alertă și raportează rezultatul. Planul și fișa a–e: docs/executie/INSTRUIRI_E4.md.
export const MAX_PDF = 10 * 1024 * 1024
export const EXPEDITOR = 'PontajPRO <rapoarte@gazpet.ro>'
const RE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
export const esteEmail = s => typeof s === 'string' && s.length <= 254 && RE_EMAIL.test(s)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
// aceeași regulă ca în SQL (ziua dosarului, înainte de 09:00 ora României): a doua verificare, chiar înainte de apelul Resend (revendicarea a putut fi făcută cu câteva secunde în urmă)
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export function inFereastra(acum, data) {
  const p = Object.fromEntries(FMT.formatToParts(acum).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}` === data && Number(p.hour) * 60 + Number(p.minute) < 9 * 60
}
// fereastra alertei (aceeași ca în SQL, ziua alertei, ora României): „0830” = [08:30, 08:50), „0850” = [08:50, 09:00); verificată din nou chiar înainte de Resend
export function inFereastraAlerta(acum, data, tip) {
  const p = Object.fromEntries(FMT.formatToParts(acum).map(x => [x.type, x.value])), m = Number(p.hour) * 60 + Number(p.minute)
  const [de, pana] = tip === '0830' ? [8 * 60 + 30, 8 * 60 + 50] : tip === '0850' ? [8 * 60 + 50, 9 * 60] : [1, 0]
  return `${p.year}-${p.month}-${p.day}` === data && m >= de && m < pana
}
export const BUGET_MS = 90_000   // timpul maxim al unei rulări cron pe dosare (cronul rulează în fiecare minut; ce rămâne se reia)
export const dataRo = d => { const [a, l, z] = String(d).split('-'); return `${z}.${l}.${a}` }

// aceeași formă ca fn_instruiri_cale_pdf_ok din SQL (a doua verificare, la consumator): <proiect>/instruiri/<data>/instruiri_<data>_<sufix>.pdf
export function caleOk(proiectId, data, cale) {
  if (!Number.isInteger(Number(proiectId)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(data)) || typeof cale !== 'string') return false
  return new RegExp(`^${Number(proiectId)}/instruiri/${data}/instruiri_${data}_[a-z0-9]+\\.pdf$`).test(cale)
}
export const numeFisier = (data, proiectId) => `instruiri_zilnice_${data}_proiect${Number(proiectId)}.pdf`
export const pdfValid = b => b instanceof Uint8Array && b.length > 100 && b.length <= MAX_PDF && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d   // „%PDF-”

export function emailDosar({ proiectNume, data }) {
  const d = dataRo(data)
  return {
    subject: `Instruiri zilnice ${d} — ${proiectNume}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px"><p>Bună,</p><p>În atașament: permisul de lucru cu foc, lista de echipamente și procesul-verbal de instruire SSM pentru <b>${esc(d)}</b>, proiectul <b>${esc(proiectNume)}</b> (PDF-ul confirmat în ERP).</p><p style="color:#666;font-size:12px">Mesaj automat din PontajPRO. Nu răspunde la acest mesaj.</p></div>`,
  }
}
export function emailAlerta({ proiectNume, data, tip }) {
  const d = dataRo(data)
  const urgent = tip === '0850'
  return {
    subject: `${urgent ? 'URGENT — ' : ''}Instruirea zilnică ${d} nu e confirmată — ${proiectNume}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px"><p>Bună,</p><p>Pentru <b>${esc(proiectNume)}</b>, ${esc(d)}, instruirea zilnică <b>nu e încă confirmată</b> în ERP (Execuție → Instruiri zilnice). ${urgent ? 'Mai sunt <b>10 minute</b> până la 09:00: după această oră PDF-ul nu se mai trimite automat.' : 'Documentele se trimit automat la 5 minute după confirmare, dar nu după 09:00.'}</p><p style="color:#666;font-size:12px">Mesaj automat din PontajPRO. Nu răspunde la acest mesaj.</p></div>`,
  }
}

function binarBase64(b) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }

// Trimite prin Resend. `fetchFn` injectat. Rezultat: { stare: 'trimis' | 'esuat' | 'necunoscut', id?, eroare? }
//  trimis    = Resend a răspuns 2xx cu id;  esuat = Resend a REFUZAT clar (4xx) sau cererea nici n-a plecat;  necunoscut = 5xx / timeout / rețea după ce cererea putea pleca (NU se retrimite orbește).
export async function trimiteResend({ fetchFn, cheie, to, subject, html, atasament, cheieIdempotenta }) {
  if (!cheie) return { stare: 'esuat', eroare: 'RESEND_API_KEY lipseste' }
  const corp = { from: EXPEDITOR, to, subject, html }
  if (atasament) corp.attachments = [{ filename: atasament.nume, content: binarBase64(atasament.bytes) }]
  let r
  try {
    r = await fetchFn('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${cheie}`, 'Content-Type': 'application/json', ...(cheieIdempotenta ? { 'Idempotency-Key': cheieIdempotenta } : {}) }, body: JSON.stringify(corp) })
  } catch (e) { return { stare: 'necunoscut', eroare: 'retea / timeout la Resend: ' + String(e?.message || e).slice(0, 200) } }
  let j = null
  try { j = await r.json() } catch { /* corp ilizibil */ }
  if (r.ok && j && typeof j.id === 'string' && j.id) return { stare: 'trimis', id: j.id }
  if (r.ok) return { stare: 'necunoscut', eroare: 'Resend a raspuns 2xx fara id' }
  if (r.status >= 400 && r.status < 500) return { stare: 'esuat', eroare: `Resend ${r.status}: ${String(j?.message || j?.name || '').slice(0, 200)}` }
  return { stare: 'necunoscut', eroare: `Resend ${r.status}` }
}

const dupa = (x, n) => (Array.isArray(x) ? x : []).slice(0, n)

// ── modul „cron”: expirare → dosare de trimis → alerte. `rpc(nume, args)` = client service_role; `descarca(cale)` → Uint8Array | null; `trimite(args)` = trimiteResend legat de fetch + cheie.
export async function proceseazaCron({ acum, rpc, descarca, trimite, jurnal = () => {} }) {
  const acumFn = typeof acum === 'function' ? acum : () => acum   // ora se CITEȘTE din nou la fiecare revendicare / înainte de trimitere (o rulare lungă nu lucrează cu o oră veche)
  const iso = acumFn().toISOString()
  const rez = { expirate: 0, dosare: [], alerte: [] }
  const t0 = acumFn().getTime()
  const apel = async (nume, args) => { const r = await rpc(nume, args); if (r.error) throw new Error(`${nume}: ${r.error.message || r.error}`); return r.data }
  rez.expirate = Number(await apel('fn_instruiri_trimitere_expira', { p_acum: iso })) || 0
  // ALERTELE întâi (ferestre scurte de 20 / 10 minute, puține la număr), apoi dosarele (descărcări + Resend, mai lungi): o rulare lungă pe dosare nu mai poate scăpa fereastra alertei
  for (const a of dupa(await apel('fn_instruiri_alerte_de_facut', { p_acum: acumFn().toISOString() }), 50)) {
    const intrare = { proiect_id: a.proiect_id, tip: a.tip, rezultat: null }
    rez.alerte.push(intrare)
    try {
      // revendicarea întoarce rândul CITIT DUPĂ revendicare (destinatari / roluri lipsă): alerta pleacă către MP-ul de ACUM, nu către cel din lista veche
      const rev = await apel('fn_instruiri_alerta_revendica', { p_proiect: a.proiect_id, p_data: a.data, p_tip: a.tip, p_acum: acumFn().toISOString() })
      const ar = Array.isArray(rev) ? rev[0] : rev
      if (!ar || !Number.isInteger(Number(ar.alerta_id))) { intrare.rezultat = 'deja_revendicata'; continue }
      const id = Number(ar.alerta_id)
      const destinatari = dupa(ar.destinatari, 5).filter(esteEmail)
      const rezultat = async (stare, catre, eroare) => {
        const scris = await apel('fn_instruiri_alerta_rezultat', { p_id: id, p_stare: stare, p_catre: catre, p_eroare: eroare || null })
        if (typeof scris !== 'string' || !scris) { intrare.rezultat = 'rezultat_pierdut'; jurnal('alerta_rezultat_pierdut', a.proiect_id, stare); return }   // expirat între timp: NU se raportează „trimis”
        intrare.rezultat = scris
      }
      if (!destinatari.length || dupa(ar.lipsa, 5).length) { await rezultat('esuat', null, 'MP-ul nu are profil cu email valid'); continue }
      if (!inFereastraAlerta(acumFn(), a.data, a.tip)) { await rezultat('esuat', null, 'fereastra alertei a trecut intre revendicare si trimitere: nu se mai trimite'); continue }
      const mail = emailAlerta({ proiectNume: ar.proiect_nume, data: a.data, tip: a.tip })
      const r = await trimite({ to: destinatari, subject: mail.subject, html: mail.html, cheieIdempotenta: `instruiri-alerta-${a.proiect_id}-${a.data}-${a.tip}` })
      await rezultat(r.stare, r.stare === 'trimis' ? destinatari : null, r.eroare)
    } catch (e) { intrare.rezultat = 'eroare: ' + String(e?.message || e).slice(0, 200); jurnal('alerta', a.proiect_id, intrare.rezultat) }
  }
  for (const cand of dupa(await apel('fn_instruiri_trimitere_de_facut', { p_acum: acumFn().toISOString() }), 50)) {
    if (acumFn().getTime() - t0 > BUGET_MS) { rez.oprit = 'buget'; jurnal('buget', cand.zi_id, 'bugetul de timp al rularii a fost epuizat: dosarele ramase (netrimise) se preiau la urmatoarea rulare'); break }   // rularea nu depaseste bugetul: ce a ramas „netrimis” se reia la minutul urmator (revendicarea e atomica)
    const intrare = { zi_id: cand.zi_id, rezultat: null }
    rez.dosare.push(intrare)
    try {
      // revendicarea întoarce datele CITITE DUPĂ revendicare (cale PDF, proiect, destinatari): se trimite exact ce a validat ea, nu lista veche de la listare
      const rev = await apel('fn_instruiri_trimitere_revendica', { p_zi: cand.zi_id, p_acum: acumFn().toISOString() })
      const z = Array.isArray(rev) ? rev[0] : rev
      if (!z || Number(z.zi_id) !== Number(cand.zi_id)) { intrare.rezultat = 'deja_revendicat'; continue }
      const destinatari = dupa(z.destinatari, 10).filter(esteEmail)
      const rezultat = async (stare, catre, id, eroare) => {
        const scris = await apel('fn_instruiri_trimitere_rezultat', { p_zi: z.zi_id, p_stare: stare, p_catre: catre, p_id_extern: id || null, p_eroare: eroare || null })
        if (typeof scris !== 'string' || !scris) { intrare.rezultat = 'rezultat_pierdut'; jurnal('rezultat_pierdut', z.zi_id, `${stare} ${id || ''}`); return }   // BD a refuzat rezultatul (ex.: expirat între timp în „necunoscut”): NU se raportează „trimis”
        if (scris !== stare) jurnal('rezultat_diferit', z.zi_id, `cerut ${stare}, scris ${scris} ${id || ''}`)   // ex.: dosar anulat în timpul trimiterii: BD a scris „necunoscut”, nu „trimis”
        intrare.rezultat = scris
      }
      if (!z.cale_ok || !caleOk(z.proiect_id, z.data, z.pdf_path)) { await rezultat('esuat', null, null, 'calea PDF-ului nu respecta forma <proiect>/instruiri/<data>/…: nu se ataseaza'); continue }
      if (!destinatari.length || dupa(z.lipsa, 5).length) { await rezultat('esuat', null, null, `lipsesc adrese de mail valide pentru: ${dupa(z.lipsa, 5).join(', ') || 'MP / sef de santier'} (profiles.email)`); continue }
      let bytes = null
      try { bytes = await descarca(z.pdf_path) } catch (e) { await rezultat('esuat', null, null, 'descarcare PDF: ' + String(e?.message || e).slice(0, 200)); continue }
      if (!pdfValid(bytes)) { await rezultat('esuat', null, null, 'PDF lipsa / prea mare / nu e PDF'); continue }
      if (!inFereastra(acumFn(), z.data)) { await rezultat('esuat', null, null, 'termenul de 09:00 a trecut intre revendicare si trimitere: nu se mai trimite automat'); continue }
      const mail = emailDosar({ proiectNume: z.proiect_nume, data: z.data })
      const r = await trimite({ to: destinatari, subject: mail.subject, html: mail.html, atasament: { nume: numeFisier(z.data, z.proiect_id), bytes }, cheieIdempotenta: `instruiri-zi-${z.zi_id}` })
      await rezultat(r.stare, r.stare === 'trimis' ? destinatari : null, r.id, r.eroare)
    } catch (e) {
      intrare.rezultat = 'eroare: ' + String(e?.message || e).slice(0, 200)
      jurnal('dosar', cand.zi_id, intrare.rezultat)   // dosarul rămâne „in_curs”: fn_instruiri_trimitere_expira îl trece în „necunoscut” după 15 minute (nu se retrimite orbește)
    }
  }
  return rez
}

// ── modul „manual” („Trimite acum”): utilizatorul cere; dreptul și revendicarea sunt în BD (rpcUser = JWT-ul lui); rezultatul se scrie cu service_role (rpc)
export async function proceseazaManual({ ziId, confirmaTarziu, rpcUser, rpc, descarca, trimite }) {
  if (!Number.isInteger(ziId) || ziId <= 0) return { status: 400, corp: { ok: false, mesaj: 'Cerere invalida.' } }
  const c = await rpcUser('fn_instruiri_trimite_manual_revendica', { p_zi: ziId, p_confirma_tarziu: confirmaTarziu === true })
  if (c.error) {
    const cod = String(c.error.code || '')
    if (cod === '42501') return { status: 403, corp: { ok: false, mesaj: 'Fara drept pe acest dosar.' } }
    if (cod === '23514') return { status: 409, corp: { ok: false, mesaj: String(c.error.message || 'Trimiterea nu e permisa acum.'), cere_confirmare: /confirmare explicita/.test(String(c.error.message || '')) } }
    return { status: 502, corp: { ok: false, mesaj: 'Serviciul nu e disponibil momentan.' } }
  }
  const z = Array.isArray(c.data) ? c.data[0] : c.data
  if (!z || !Number.isInteger(Number(z.zi_id))) return { status: 502, corp: { ok: false, mesaj: 'Raspuns neasteptat.' } }
  const rezultat = async (stare, catre, id, eroare) => { const r = await rpc('fn_instruiri_trimitere_rezultat', { p_zi: z.zi_id, p_stare: stare, p_catre: catre, p_id_extern: id || null, p_eroare: eroare || null }); if (r.error) throw new Error(r.error.message || String(r.error)); return typeof r.data === 'string' && r.data ? r.data : null }   // starea EFECTIV scrisă sau null (refuzat)
  try {
    const destinatari = dupa(z.destinatari, 10).filter(esteEmail)
    if (!z.cale_ok || !caleOk(z.proiect_id, z.data, z.pdf_path)) { await rezultat('esuat', null, null, 'calea PDF-ului nu respecta forma asteptata: nu se ataseaza'); return { status: 422, corp: { ok: false, mesaj: 'Calea PDF-ului nu e valida: nu se trimite.' } } }
    if (!destinatari.length || dupa(z.lipsa, 5).length) { await rezultat('esuat', null, null, `lipsesc adrese de mail valide pentru: ${dupa(z.lipsa, 5).join(', ') || 'MP / sef de santier'}`); return { status: 422, corp: { ok: false, mesaj: 'MP-ul / șeful de șantier nu au toți email pe profil: nu se trimite.' } } }
    let bytes = null
    try { bytes = await descarca(z.pdf_path) } catch (e) { await rezultat('esuat', null, null, 'descarcare PDF: ' + String(e?.message || e).slice(0, 200)); return { status: 502, corp: { ok: false, mesaj: 'Nu am putut citi PDF-ul.' } } }
    if (!pdfValid(bytes)) { await rezultat('esuat', null, null, 'PDF lipsa / prea mare / nu e PDF'); return { status: 422, corp: { ok: false, mesaj: 'PDF-ul lipsește sau nu e valid.' } } }
    const mail = emailDosar({ proiectNume: z.proiect_nume, data: z.data })
    const r = await trimite({ to: destinatari, subject: mail.subject, html: mail.html, atasament: { nume: numeFisier(z.data, z.proiect_id), bytes }, cheieIdempotenta: `instruiri-zi-${z.zi_id}` })
    const scris = await rezultat(r.stare, r.stare === 'trimis' ? destinatari : null, r.id, r.eroare)
    if (!scris || (r.stare === 'trimis' && scris !== 'trimis')) return { status: 409, corp: { ok: false, stare: 'necunoscut', mesaj: `Starea dosarului s-a schimbat între timp (expirat / anulat): mailul poate fi plecat${r.id ? ' (id Resend ' + r.id + ')' : ''}. Verifică în Resend / Trimise înainte să retrimiți.` } }
    if (r.stare === 'trimis') return { status: 200, corp: { ok: true, mesaj: 'Documentele au fost trimise.', catre: destinatari } }
    return { status: r.stare === 'esuat' ? 502 : 504, corp: { ok: false, stare: r.stare, mesaj: r.stare === 'esuat' ? 'Trimiterea a eșuat: ' + (r.eroare || '') : 'Rezultat necunoscut: verifică în Resend / Trimise înainte să retrimiți.' } }
  } catch (e) {
    return { status: 500, corp: { ok: false, mesaj: 'Eroare la trimitere; starea rămâne „în curs” și se reconciliază automat.' } }
  }
}
