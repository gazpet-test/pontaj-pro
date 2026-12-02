// ctcRegistru.js — logica PURĂ a filei „🔢 Registru” din „🧱 Schelet carte” (CTC S0b, migrarea 20270123a; contractul: docs/ctc/S0_SCHELET_CARTE.md §3).
// Fără React și fără Supabase direct: testată cu vitest (ctcRegistru.test.js); fluxul acțiunilor stă în ctcRegistruControler.js.
//   * listele vin DOAR din BD (fn_ctc_registru_optiuni): forma minimă se verifică, nu se inventează valori (L19);
//   * gruparea documentelor pe identitate (document_uid) cu istoricul versiunilor și al anulărilor (D13);
//   * pozițiile care se pot emite = piese GENERATE ale profilului configurației active, din lista pozitii_tip, în volumele configurației,
//     fără tipurile dezactivate (decizia) — serverul verifică oricum totul;
//   * L05: registrul local al intențiilor (localStorage): o intrare pe cheie, PE CONT, scrisă și recitită ÎNAINTE de apel; iese doar la un rezultat
//     dovedit; tabelul de decizie e decizieIntentie (Jakarinos ecran r1 P1).
import { eticheta, ETICHETE_TIPURI_DOC } from './ctcSchelet.js'

export const ETICHETE_STARE_DOC = { ciorna: 'ciornă', tiparit: 'tipărit', semnat: 'semnat', in_carte: 'în carte', anulat: 'anulat' }
export const CULOARE_STARE_DOC = { ciorna: 'muted', tiparit: 'yellow', semnat: 'green', in_carte: 'green', anulat: 'red' }
export const ETICHETE_POLITICA = {
  serie_pe_tip_proiect: 'serie pe tip de document × proiect', serie_comuna_proiect_volum: 'serie comună pe proiect × volum', numerotare_proprie: 'numerotare proprie (n)',
  registrul_constructorului: 'registrul constructorului (pe proiect)', fara_numar: 'fără număr (identitate internă)', dezactivat: 'dezactivat', necunoscut: 'necunoscut',
}
export const ETICHETE_ROL = {
  ctc: 'CTC', sef_santier: 'șef șantier', rte: 'RTE', rts: 'RTS', diriginte: 'diriginte', proiectant: 'proiectant', isc: 'ISC', examinator_vt: 'examinator VT',
  controlor: 'controlor', subcontractor: 'subcontractor',
}
// codul propriu al conflictului de cheie (20270123a, fn_ctc_registru_intentie): cheia există pe server pentru altă cerere / alt cont
export const COD_CONFLICT_CHEIE = 'CT409'

// ── listele din BD (fn_ctc_registru_optiuni): forma minimă; altfel ecranul nu pornește (nu inventăm valori) ──
export function optiuniRegistruValide(o) {
  if (!o || typeof o !== 'object') return false
  const lista = (x) => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === 'string')
  if (!lista(o.stari) || !lista(o.roluri) || !lista(o.politici_emitere) || !Array.isArray(o.tipuri_dezactivate)) return false
  if (!o.tranzitii || typeof o.tranzitii !== 'object' || !o.stari.every(s => Array.isArray(o.tranzitii[s]))) return false
  if (!o.pozitii_tip || typeof o.pozitii_tip !== 'object' || !Object.keys(o.pozitii_tip).length || !Object.values(o.pozitii_tip).every(v => typeof v === 'string')) return false
  return true
}

// politica tipului în configurația activă + ce înseamnă pentru emitere (serverul decide; aici doar explicăm înainte)
export function politicaTip(activa, tip, optiuniRegistru) {
  const politica = activa?.numerotare?.[tip] ?? null
  if (optiuniRegistru?.tipuri_dezactivate?.includes(tip)) return { politica, poateTipari: false, motiv: 'tipul nu intră în registru până la decizia owner-ului' }
  if (!politica || politica === 'necunoscut') return { politica, poateTipari: false, motiv: 'configurația nu spune cum se numerotează tipul (necunoscut)' }
  if (politica === 'dezactivat') return { politica, poateTipari: false, motiv: 'numerotarea tipului e dezactivată în configurație' }
  if (!optiuniRegistru?.politici_emitere?.includes(politica)) return { politica, poateTipari: false, motiv: 'politică necunoscută registrului' }
  return { politica, poateTipari: true, motiv: null }
}

// pozițiile care se pot emite: piese GENERATE ale versiunii de profil a configurației active, din pozitii_tip, în volumele configurației, fără tipurile
// dezactivate; ordonate ca în profil. Fără configurație = nimic (serverul ar refuza oricum).
export function pozitiiEmitibile({ optiuniRegistru, pozitii, activa }) {
  if (!activa || !optiuniRegistru || !Array.isArray(pozitii)) return []
  return pozitii
    .filter(p => p.profil_versiune_id === activa.profil_versiune_id && p.tip === 'generat' && Object.prototype.hasOwnProperty.call(optiuniRegistru.pozitii_tip, p.cod))
    .filter(p => (activa.volume || []).includes(p.volum))
    .map(p => ({ cod: p.cod, denumire: p.denumire, volum: p.volum, tip: optiuniRegistru.pozitii_tip[p.cod], roluri: p.roluri_semnatari || [], ordine: p.ordine }))
    .filter(p => !optiuniRegistru.tipuri_dezactivate.includes(p.tip))
    .sort((a, b) => a.ordine - b.ordine || a.cod.localeCompare(b.cod))
}

// numărul afișat: emis cu serie = numărul; fără număr = identitate internă; import istoric = textul tipărit; ciornă = încă fără număr
export function numarAfisat(d) {
  if (!d) return '—'
  if (d.origine === 'import_istoric') return d.numar_tiparit ? `${d.numar_tiparit} (istoric${d.serie_eticheta ? ' · seria ' + d.serie_eticheta : ''})` : '—'
  if (d.numar == null && d.politica == null) return d.stare === 'anulat' ? 'ciornă anulată (fără număr)' : 'ciornă (fără număr încă)'
  if (d.politica === 'fara_numar') return `fără număr · #${d.id}`
  return d.numar != null ? `nr. ${d.numar}` : '—'
}
export const etichetaSerie = (d) => {
  if (!d?.serie_cheie) return d?.politica === 'fara_numar' ? '—' : ''
  if (d.serie_istorica) return `istorică ${d.serie_eticheta || ''}`.trim()
  const k = d.serie_cheie
  if (k === 'comuna') return `comună · ${eticheta(d.volum)}`
  if (k === 'constructor') return 'registrul constructorului'
  if (k.startsWith('tip:')) return `pe tip · ${ETICHETE_TIPURI_DOC[k.slice(4)] || k.slice(4)}`
  if (k.startsWith('proprie:')) return `proprie · ${ETICHETE_TIPURI_DOC[k.slice(8)] || k.slice(8)} · ${eticheta(d.volum)}`
  return k
}

// grupare pe identitate (D13): o grupă = un document cu versiunile lui (cea vie întâi, apoi istoricul descrescător)
export function grupeazaRegistru(randuri) {
  const m = new Map()
  for (const r of randuri || []) {
    if (!m.has(r.document_uid)) m.set(r.document_uid, [])
    m.get(r.document_uid).push(r)
  }
  const grupe = []
  for (const [uid, versiuni] of m) {
    versiuni.sort((a, b) => b.versiune - a.versiune || b.id - a.id)
    const vie = versiuni.find(v => v.stare !== 'anulat') || null
    grupe.push({ document_uid: uid, curent: vie || versiuni[0], vie: !!vie, versiuni })
  }
  const cheie = (g) => [ETICHETE_TIPURI_DOC[g.curent.tip_document] || g.curent.tip_document, g.curent.volum, g.curent.serie_cheie || '', g.curent.numar ?? Number.MAX_SAFE_INTEGER, g.curent.numar_canonic || '', g.curent.id]
  grupe.sort((a, b) => {
    const x = cheie(a), y = cheie(b)
    for (let i = 0; i < x.length; i++) {
      if (x[i] === y[i]) continue
      if (typeof x[i] === 'number' && typeof y[i] === 'number') return x[i] - y[i]
      return String(x[i]).localeCompare(String(y[i]), 'ro')
    }
    return 0
  })
  return grupe
}

// filtrele (pe grupă = pe versiunea curentă); text = în număr / poziție / seria
export function filtreazaGrupe(grupe, { volum = '', tip = '', stare = '', doarVii = false, text = '' } = {}) {
  const t = String(text || '').trim().toLowerCase()
  return (grupe || []).filter(g => {
    const d = g.curent
    if (volum && d.volum !== volum) return false
    if (tip && d.tip_document !== tip) return false
    if (stare && d.stare !== stare) return false
    if (doarVii && !g.vie) return false
    if (t && ![numarAfisat(d), d.pozitie_denumire, d.pozitie_cod, etichetaSerie(d), d.numar_canonic].some(x => String(x || '').toLowerCase().includes(t))) return false
    return true
  })
}

// rezumatul pe carte (antetul): documente vii / anulate, coliziuni istorice, tipărite fără toate bifele
export function rezumatRegistru(grupe) {
  const r = { documente: 0, vii: 0, anulate: 0, coliziuni: 0, faraBife: 0, peStare: {} }
  for (const g of grupe || []) {
    r.documente++
    if (g.vie) r.vii++; else r.anulate++
    r.peStare[g.curent.stare] = (r.peStare[g.curent.stare] || 0) + 1
    if (g.vie && g.curent.coliziune_istorica) r.coliziuni++
    if (g.vie && g.curent.stare === 'tiparit' && (g.curent.roluri_lipsa || []).length) r.faraBife++
  }
  return r
}

// ── L04 / L05: registrul LOCAL al intențiilor (o intrare pe cheie, în storage; cu contul care a trimis) ──
export const PREFIX_INTENTIE = 'ctc_registru_intentie:'
export function cheieNoua() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  throw new Error('generatorul de chei UUID lipsește în acest browser; acțiunea nu pornește')
}
// storage = un obiect ca localStorage (getItem / setItem / removeItem / length / key(i)); prefix = spațiul de chei (registrul S0b implicit;
// fila „WPS și sudori” din S9a are spațiul ei, ca intențiile unei file să nu apară „de lămurit” în cealaltă)
export function creeazaRegistruIntentii(storage, prefix = PREFIX_INTENTIE) {
  const k = (cheie) => prefix + cheie
  const citeste = (cheie) => { try { const v = storage.getItem(k(cheie)); return v ? JSON.parse(v) : null } catch (_) { return null } }
  return {
    // scrisă și RECITITĂ înainte de apel; dacă nu se poate scrie, apelul NU pornește (L05: altfel un rezultat necunoscut n-ar mai putea fi lămurit)
    adauga(intentie) {
      if (!intentie?.cheie || !intentie.operatie || intentie.carte == null || !intentie.cont) throw new Error('intenție incompletă (cheie / operație / carte / cont)')
      const valoare = JSON.stringify({ ...intentie, la: intentie.la || new Date().toISOString() })
      try { storage.setItem(k(intentie.cheie), valoare) } catch (e) { throw new Error('registrul local al intențiilor nu se poate scrie (' + (e?.message || 'storage') + '); nu trimit') }
      let inapoi = null
      try { inapoi = storage.getItem(k(intentie.cheie)) } catch (_) { inapoi = null }
      if (inapoi !== valoare) throw new Error('registrul local al intențiilor nu păstrează intrarea; nu trimit')
      return JSON.parse(valoare)
    },
    citeste,
    // ștergerea se VERIFICĂ (false = urma a rămas; reconcilierea o reia)
    scoate(cheie) {
      try { storage.removeItem(k(cheie)) } catch (_) { return false }
      try { return storage.getItem(k(cheie)) === null } catch (_) { return false }
    },
    // modificarea unei intrări existente, DOAR a contului și a cărții date (Jakarinos ecran r2 P2), verificată după scriere
    modifica(cheie, { cont, carte }, schimbare, conditie = () => true) {
      const i = citeste(cheie)
      if (!i || i.cont !== cont || Number(i.carte) !== Number(carte) || !conditie(i)) return false
      const v = JSON.stringify({ ...i, ...schimbare })
      try { storage.setItem(k(cheie), v); return storage.getItem(k(cheie)) === v } catch (_) { return false }
    },
    // „Renunță”: fără retrimitere, urma rămâne (verificată); momentul abandonului contează la expirare
    marcheazaAbandonata(cheie, proprietar, la) { return this.modifica(cheie, proprietar, { abandonata: true, abandonata_la: la }) },
    // înaintea FIECĂREI trimiteri (și a retrimiterilor): momentul ultimei încercări care a putut ajunge pe server (expirarea curge de aici);
    // refuzată dacă intrarea a fost între timp abandonată / terminală (alt tab) — atunci nu se mai trimite
    marcheazaIncercare(cheie, proprietar, la) { return this.modifica(cheie, proprietar, { ultima_incercare: la }, i => !i.abandonata && !i.terminala) },
    // rezultat definitiv, dar ștergerea a eșuat: intrarea rămâne doar pentru reconciliere, fără retrimitere
    marcheazaTerminala(cheie, proprietar) { return this.modifica(cheie, proprietar, { terminala: true }) },
    // intențiile rămase pe o carte, ale contului dat (alt cont din același browser nu le vede), cele mai vechi întâi
    pentruCarte(carte, cont) {
      const rez = []
      for (let i = 0; i < storage.length; i++) {
        const cheie = storage.key(i)
        if (!cheie || !cheie.startsWith(prefix)) continue
        try { const v = JSON.parse(storage.getItem(cheie)); if (v && Number(v.carte) === Number(carte) && v.cont === cont) rez.push(v) } catch (_) { /* intrare stricată: ignorată */ }
      }
      return rez.sort((a, b) => String(a.la).localeCompare(String(b.la)))
    },
  }
}

// Ce face registrul local după un apel (L05). Iese DOAR la rezultat dovedit:
//   succes = scoate;
//   refuz de business determinist (HTTP 4xx cu 22023 / 23505 / 23514): tranzacția s-a anulat, cheia NU s-a revendicat, iar aceleași argumente ar fi
//     dat același refuz și prima dată → scoate (o corectură e o cerere nouă);
//   42501: dreptul se verifică ÎNAINTEA cheii → dovedește neexecutarea doar la PRIMA trimitere; la o retrimitere (dreptul s-a putut schimba între
//     timp) nu dovedește nimic → păstrează;
//   CT409 (cheia există pe server pentru altă cerere / alt cont) → păstrează, „conflict” (intenția locală nu e dovedit neexecutată);
//   401 / 403 / 429 / alte 4xx, rețea, 5xx, 408, fără status → păstrează, „necunoscut”.
export function decizieIntentie(error, { trimisaAnterior = false } = {}) {
  if (!error) return { actiune: 'scoate', tip: 'ok' }
  const status = Number(error.status)
  const dovedit = Number.isInteger(status) && status >= 400 && status < 500 && status !== 408
  if (!dovedit) return { actiune: 'pastreaza', tip: 'necunoscut' }
  const cod = error.code || ''
  if (cod === COD_CONFLICT_CHEIE) return { actiune: 'pastreaza', tip: 'conflict' }
  if (['22023', '23505', '23514'].includes(cod)) return { actiune: 'scoate', tip: 'refuz' }
  if (cod === '42501') return trimisaAnterior ? { actiune: 'pastreaza', tip: 'necunoscut' } : { actiune: 'scoate', tip: 'refuz' }
  return { actiune: 'pastreaza', tip: 'necunoscut' }
}

// o intenție abandonată poate ieși din registrul local doar când nicio încercare a ei nu mai poate fi în zbor: 24 h de la ULTIMA încercare
// (scrisă înaintea apelului) și de la abandon (Jakarinos ecran r2 P1 — nu de la prima trimitere)
export function abandonExpirat(i, acumMs, pragMs) {
  if (!i?.abandonata) return false
  const t = Math.max(...[i.la, i.ultima_incercare, i.abandonata_la].map(x => Date.parse(x || '')).filter(Number.isFinite))
  return Number.isFinite(t) && acumMs - t > pragMs
}
// reconcilierea intențiilor locale cu jurnalul serverului (rândurile proprii din ctc_registru_intentii): găsită cu rezultat = înregistrată
export function reconciliazaIntentii(locale, jurnal) {
  const dupaCheie = new Map((jurnal || []).map(j => [j.cheie, j]))
  return (locale || []).map(i => {
    const j = dupaCheie.get(i.cheie)
    if (j && j.rezultat_id != null) return { ...i, rezultat: 'inregistrata', rezultat_id: j.rezultat_id, operatie_server: j.operatie }
    return { ...i, rezultat: 'neconfirmata' }
  })
}
// cheile pe bucăți (transportul unei liste .in()): fiecare bucată ≤ n chei, deci ≤ n rânduri (cheia e unică) — sub plafonul serverului
export function bucatiChei(chei, n = 50) {
  const rez = []
  for (let i = 0; i < (chei || []).length; i += n) rez.push(chei.slice(i, i + n))
  return rez
}

// argumentele RPC-urilor (o singură formă, folosită și la retrimitere: aceeași cerere pe aceeași cheie)
export function argumenteEmitere(i) {
  return { p_cheie: i.cheie, p_carte: Number(i.carte), p_pozitie_cod: i.payload.pozitie_cod, p_unitate: i.payload.unitate ?? null, p_proba: null,
    p_roluri_extra: i.payload.roluri_extra?.length ? i.payload.roluri_extra : null, p_tipareste: !!i.payload.tipareste }
}
export function argumenteAnulare(i) {
  return { p_cheie: i.cheie, p_document: Number(i.payload.document), p_motiv: i.payload.motiv }
}
export function valideazaEmitere(payload, emitibile) {
  const p = (emitibile || []).find(x => x.cod === payload?.pozitie_cod)
  if (!p) return 'Alege piesa (poziția din profil) pentru care se emite documentul.'
  if (payload.roluri_extra && !Array.isArray(payload.roluri_extra)) return 'Rolurile în plus au o formă greșită.'
  return null
}
export function valideazaMotiv(motiv, max = 500) {
  const m = String(motiv ?? '').trim()
  if (!m) return 'Motivul e obligatoriu.'
  if (m.length > max) return `Motivul are peste ${max} de caractere.`
  return null
}

// mesajul refuzului (codurile din contract, §3.5)
export function mesajRefuzRegistru(error) {
  const cod = error?.code || ''
  if (cod === '42501') return 'Nu ai dreptul de scriere în modulul CTC (sau documentul / cartea nu există).'
  if (cod === COD_CONFLICT_CHEIE) return 'Cheia acestei acțiuni există deja pe server pentru altă cerere: nimic executat acum.'
  return error?.message || 'Serverul a refuzat scrierea.'
}
export const etichetaStare = (s) => eticheta(s, ETICHETE_STARE_DOC)
export const etichetaRol = (r) => eticheta(r, ETICHETE_ROL)
