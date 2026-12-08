// CtcNdtFormular.jsx — CTC · „Firme de control nedistructiv”: încărcarea unei autorizații NDT direct din CTC (decizia owner-ului 07.12.2026,
// migrarea 20270212a) și corectarea / înlocuirea fișierului pe o autorizație existentă. Fără acces la Ofertare: totul trece prin RPC-urile
// fn_ndt_aut_* și funcția edge ctc-ndt-incarca (logica în ctcNdtIncarcareUtil.js). NU există ștergere de aici (rămâne la Ofertare).
// L04 / L05: fiecare acțiune are cheia ei (UUID), creată ÎNAINTEA primului await și scrisă în registrul local înainte de trimitere; un
// rezultat necunoscut blochează formularul pe „Reîncearcă identic” (aceeași cheie, aceeași cerere), nu pe o cerere nouă.
// L24: încărcările (firme, detalii) și acțiunile au tokenuri de generație, invalidate la închidere.
import { useEffect, useRef, useState } from 'react'
import { G, inputSt, btn, Modal, Camp } from './ctcUi.jsx'
import { generatii } from './ctcAutorizatiiUtil.js'
import { METODE, valideazaDate, cuiValid, verificaPdf, cheieNoua, registru, stocareLocala, incarcaFirme, firmaNoua, detalii, corecteaza, incarcaFisier, textMotiv, rezultatScriere, clasificaEroareRpc } from './ctcNdtIncarcareUtil.js'

const FIRMA_NOUA = 'noua'
const gol = { numar_document: '', emitent: '', metoda: '', data_emitere: '', data_valabilitate: '', fara_expirare: false }
// câmpurile formularului → datele cererii (gol = null; aceeași formă pe care o verifică BD-ul)
const dinFormular = f => ({
  numar_document: f.numar_document, emitent: f.emitent === '' ? null : f.emitent, metoda: f.metoda,
  data_emitere: f.data_emitere || null, data_valabilitate: f.fara_expirare ? null : (f.data_valabilitate || null), fara_expirare: !!f.fara_expirare,
})
const ACTIUNI = { incarca_nou: 'încărcată', inlocuieste_fisier: 'fișier înlocuit', corecteaza: 'date corectate', firma_noua: 'firmă adăugată' }
const fmtMoment = v => { try { return new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', dateStyle: 'short', timeStyle: 'short' }).format(new Date(v)) } catch (_) { return '—' } }

// mod = 'nou' (documentId null) sau 'editare' (documentId); stocare = localStorage (injectabil pentru teste)
// uid = contul logat (registrul local e separat pe cont); fără el registrul nu primește nimic, deci formularul nu trimite
export default function CtcNdtFormular({ client, documentId = null, onInchide, onSalvat, stocare, uid }) {
  const editare = documentId != null
  const reg = useRef(null)
  if (!reg.current) reg.current = registru(stocare ?? stocareLocala(), uid)
  // gardă SINCRONĂ (ecran r1 P1): o singură acțiune odată; pusă înaintea oricărui await, deci un dublu-clic nu pornește a doua continuare
  const inCurs = useRef(false)
  const genInc = useRef(null), genAct = useRef(null)
  if (!genInc.current) { genInc.current = generatii(); genAct.current = generatii() }
  const [firme, setFirme] = useState(null)        // null = se încarcă
  const [det, setDet] = useState(null)            // detaliile documentului (editare)
  const [eroareInc, setEroareInc] = useState('')
  const [firma, setFirma] = useState('')
  const [firmaNouaF, setFirmaNouaF] = useState({ nume: '', cui: '' })
  const [f, setF] = useState(gol)
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [mesaj, setMesaj] = useState(null)        // { tip: 'eroare' | 'necunoscut' | 'ok', text }
  // cererea în curs (cheie + conținut + fișier): o reluare trimite EXACT asta; null după un rezultat dovedit
  const cerere = useRef(null)
  // firma creată deja în acest formular (o reluare a încărcării nu o mai creează o dată)
  const firmaCreata = useRef(null)
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const blocat = busy || mesaj?.tip === 'necunoscut'

  useEffect(() => {
    const gi = genInc.current, ga = genAct.current
    const t = gi.nou()
    setEroareInc('')
    const p = editare ? detalii(client, documentId) : incarcaFirme(client, 1000, () => gi.eCurent(t)).then(d => ({ data: d }), e => ({ eroare: { mesaj: e?.code ? clasificaEroareRpc(e).mesaj : 'Firmele nu au putut fi încărcate: ' + (e?.message || 'eroare') } }))
    p.then(r => {
      if (!gi.eCurent(t)) return
      if (r.eroare) { setEroareInc(r.eroare.mesaj); return }
      if (editare) {
        if (!r.data) { setEroareInc('Autorizația NDT nu mai există (sau nu mai e o autorizație NDT).'); return }
        // forma contractului: același document, versiunea md5 (fără ea o corectură n-ar avea CAS)
        if (r.data.id !== Number(documentId) || !/^[0-9a-f]{32}$/.test(String(r.data.versiune || ''))) { setEroareInc('Răspuns neașteptat la citirea autorizației; reîncearcă.'); return }
        setDet(r.data)
        setF({ numar_document: r.data.numar_document || '', emitent: r.data.emitent || '', metoda: r.data.metoda || '', data_emitere: r.data.data_emitere || '',
          data_valabilitate: r.data.data_valabilitate || '', fara_expirare: r.data.fara_expirare === true })
      } else setFirme(r.data || [])
    })
    return () => { gi.invalideaza(); ga.invalideaza() }
  }, [client, documentId, editare])

  // (ecran r1 P1) o acțiune: gardă sincronă + token capturat ÎNAINTEA primului await; fn(t) verifică tokenul înaintea fiecărei trimiteri, deci
  //   după închiderea formularului (token invalidat la demontare) nu mai pleacă nimic, iar un al doilea clic nu pornește a doua acțiune
  const curent = t => genAct.current.eCurent(t)
  async function actiune(fn) {
    if (inCurs.current) return
    inCurs.current = true
    const ga = genAct.current
    const t = ga.nou()
    setBusy(true); setMesaj(null)
    try { await fn(t) }
    catch (e) { if (ga.eCurent(t)) setMesaj({ tip: 'eroare', text: 'Acțiunea nu a putut continua (' + (e?.message || 'eroare') + '); nimic trimis.' }) }
    finally { if (ga.eCurent(t)) { inCurs.current = false; setBusy(false) } }
  }
  // trimite cererea (nouă sau reluată) DOAR dacă acțiunea t e încă cea curentă; rezultatul se aplică doar dacă e încă curentă după răspuns
  async function trimite(c, t) {
    if (!curent(t)) return null
    let r
    try { r = await c.trimite() } catch (e) { r = { eroare: { cert: false, mesaj: 'Rezultat necunoscut: ' + (e?.message || 'eroare') } } }
    return curent(t) ? r : null
  }
  // citirea PDF-ului (await) — respingerea ei = eroare afișată, nimic trimis
  async function eroarePdfDe(fileAles) {
    try { return await verificaPdf(fileAles) } catch (_) { return 'Fișierul nu a putut fi citit.' }
  }
  // pregătește o cerere: cheia (creată la începutul acțiunii, înaintea primului await) intră în registru, verificată, înainte de trimitere
  //   (eșec = nu trimite); doar dacă acțiunea t e încă cea curentă
  function cerereNoua(tip, descriere, fn, t, cheie) {
    if (!curent(t)) return null
    if (!reg.current.adauga(cheie, { tip, descriere, la: new Date().toISOString() })) {
      setMesaj({ tip: 'eroare', text: 'Nu pot ține evidența cererii în browser (spațiu local indisponibil); nu trimit nimic.' })
      return null
    }
    return { cheie, tip, trimite: () => fn(cheie) }
  }
  // rezultatul unei cereri: dovedit (ok / refuz) = iese din registru; necunoscut = rămâne și formularul se blochează pe reluare
  //   (ecran r3 P1) după un rezultat NECUNOSCUT, refuzul unei reluări (ex. dreptul retras între timp = 42501, verificat înaintea jurnalului)
  //   nu dovedește nimic despre încercarea anterioară, care se poate fi comis: cheia RĂMÂNE (se reconciliază la redeschidere). Iese doar la un
  //   succes cu forma contractului sau la starea intenției citită din jurnal (stareIntentie: „abandonat” de la finalizare / rezervare).
  function inchide(c, r, okText) {
    if (r.eroare && !r.eroare.cert) { c.necunoscut = true; setMesaj({ tip: 'necunoscut', text: r.eroare.mesaj }); return false }
    if (r.eroare && c.necunoscut && !r.eroare.stareIntentie) {
      setMesaj({ tip: 'necunoscut', text: r.eroare.mesaj + ' — o încercare anterioară are rezultat necunoscut, deci cererea rămâne în evidență; starea ei se verifică la redeschiderea secțiunii.' })
      return false
    }
    reg.current.scoate(c.cheie)
    cerere.current = null
    if (r.eroare) { setMesaj({ tip: 'eroare', text: r.eroare.mesaj }); return false }
    if (okText) setMesaj({ tip: 'ok', text: okText })
    return true
  }

  // ── încărcarea unui document nou (eventual cu firmă nouă întâi) ──
  const salveazaNou = () => actiune(async t => {
    // cheile acțiunii, create ÎNAINTEA primului await (o reluare le folosește pe aceleași)
    const kFirma = cheieNoua(), kFisier = cheieNoua()
    const v = valideazaDate(dinFormular(f))
    if (!v.ok) { setMesaj({ tip: 'eroare', text: v.eroare }); return }
    if (!firma) { setMesaj({ tip: 'eroare', text: 'Alege firma (sau „firmă nouă”).' }); return }
    if (firma === FIRMA_NOUA && !firmaCreata.current) {
      if (!firmaNouaF.nume.trim()) { setMesaj({ tip: 'eroare', text: 'Numele firmei noi e obligatoriu.' }); return }
      if (!cuiValid(firmaNouaF.cui)) { setMesaj({ tip: 'eroare', text: 'CUI invalid (verifică cifrele și cifra de control).' }); return }
    }
    const fileAles = file, firmaAleasa = firma, nume = firmaNouaF.nume, cui = firmaNouaF.cui
    const eroarePdf = await eroarePdfDe(fileAles)
    if (!curent(t)) return
    if (eroarePdf) { setMesaj({ tip: 'eroare', text: eroarePdf }); return }
    // 1. firma nouă (o singură dată pe formular)
    if (firmaAleasa === FIRMA_NOUA && !firmaCreata.current) {
      const c = cerereNoua('firma_noua', 'Firmă nouă: ' + nume.trim(), k => firmaNoua(client, k, nume, cui).then(r => rezultatScriere(r, 'partener_id')), t, kFirma)
      if (!c) return
      cerere.current = c
      const r = await trimite(c, t)
      if (!r || !inchide(c, r)) return
      firmaCreata.current = Number(r.ok?.partener_id)
    }
    const pid = firmaAleasa === FIRMA_NOUA ? firmaCreata.current : Number(firmaAleasa)
    const date = v.date
    const c = cerereNoua('incarca_nou', `Autorizație NDT ${date.metoda} nr. ${date.numar_document}`,
      k => incarcaFisier(client, { cheie: k, partener_id: pid, date, file: fileAles }).then(r => (r.eroare ? { eroare: { cert: r.cert, mesaj: r.eroare, stareIntentie: r.stareIntentie === true } } : { ok: r })), t, kFisier)
    if (!c) return
    cerere.current = c
    const r = await trimite(c, t)
    if (r && inchide(c, r)) onSalvat?.({ document_id: r.ok.document_id })
  })

  // ── corectarea datelor (fără fișier) ──
  const salveazaCorectura = () => actiune(async t => {
    const cheie = cheieNoua()
    const v = valideazaDate(dinFormular(f))
    if (!v.ok) { setMesaj({ tip: 'eroare', text: v.eroare }); return }
    const versiune = det.versiune, date = v.date
    const c = cerereNoua('corecteaza', `Corectură autorizație NDT nr. ${date.numar_document}`,
      k => corecteaza(client, k, documentId, versiune, date).then(r => rezultatScriere(r, 'document_id', documentId)), t, cheie)
    if (!c) return
    cerere.current = c
    const r = await trimite(c, t)
    if (r && inchide(c, r)) onSalvat?.({ document_id: documentId })
  })

  // ── fișierul înlocuit ──
  const inlocuiesteFisier = () => actiune(async t => {
    const cheie = cheieNoua()
    const fileAles = file, versiune = det.versiune
    const eroarePdf = await eroarePdfDe(fileAles)
    if (!curent(t)) return
    if (eroarePdf) { setMesaj({ tip: 'eroare', text: eroarePdf }); return }
    const c = cerereNoua('inlocuieste_fisier', `Fișier nou pentru autorizația NDT nr. ${det.numar_document || documentId}`,
      k => incarcaFisier(client, { cheie: k, document_id: documentId, versiune, file: fileAles }).then(r => (r.eroare ? { eroare: { cert: r.cert, mesaj: r.eroare, stareIntentie: r.stareIntentie === true } } : { ok: r })), t, cheie)
    if (!c) return
    cerere.current = c
    const r = await trimite(c, t)
    if (r && inchide(c, r)) onSalvat?.({ document_id: documentId })
  })

  // ── reluarea IDENTICĂ a cererii cu rezultat necunoscut (aceeași cheie, același conținut, același fișier) ──
  const reia = () => actiune(async t => {
    const c = cerere.current
    if (!c) return
    const r = await trimite(c, t)
    if (!r || !inchide(c, r)) return
    if (c.tip === 'firma_noua') { firmaCreata.current = Number(r.ok?.partener_id); setMesaj({ tip: 'ok', text: 'Firma a fost adăugată. Apasă din nou „Încarcă” pentru autorizație.' }); return }
    onSalvat?.({ document_id: r.ok?.document_id ?? documentId })
  })

  const titlu = editare ? '✏️ Autorizație NDT — corectură / fișier nou' : '+ Încarcă autorizație NDT'
  return (
    <Modal titlu={titlu} onClose={() => { if (!busy) onInchide?.() }} latime={640}>
      {eroareInc && <div role="alert" style={{ color: G.red, marginBottom: 10 }}>{eroareInc}</div>}
      {!eroareInc && editare && !det && <div style={{ color: G.muted }}>Se încarcă autorizația…</div>}
      {!eroareInc && !editare && firme === null && <div style={{ color: G.muted }}>Se încarcă firmele…</div>}

      {!eroareInc && ((editare && det) || (!editare && firme !== null)) && (
        <div>
          {editare ? (
            <div style={{ marginBottom: 12, fontSize: 13 }}>
              <b>{det.firma}</b>{det.cui ? <span style={{ color: G.muted }}> · {det.cui}</span> : null}
              <div style={{ fontSize: 11, color: G.muted, marginTop: 3 }}>
                Încărcată de {det.creat_de || 'cont necunoscut'}{det.creat_la ? ', ' + fmtMoment(det.creat_la) : ''}
                {det.modificat_la ? ` · ultima modificare ${fmtMoment(det.modificat_la)}` : ''}
              </div>
            </div>
          ) : (
            <Camp label="Firma">
              <select aria-label="Firma" disabled={blocat || !!firmaCreata.current} value={firma} onChange={e => setFirma(e.target.value)} style={inputSt}>
                <option value="">— alege firma —</option>
                {firme.map(x => <option key={x.id} value={String(x.id)}>{x.nume}{x.cui ? ' · ' + x.cui : ''}{x.abandonat ? ' (abandonată)' : x.activ === false ? ' (inactivă)' : ''}</option>)}
                <option value={FIRMA_NOUA}>+ firmă nouă (nume + CUI)</option>
              </select>
            </Camp>
          )}
          {!editare && firma === FIRMA_NOUA && (
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
              <Camp label="Nume firmă nouă"><input aria-label="Nume firmă nouă" disabled={blocat || !!firmaCreata.current} value={firmaNouaF.nume} onChange={e => setFirmaNouaF(x => ({ ...x, nume: e.target.value }))} style={inputSt} /></Camp>
              <Camp label="CUI" hint={firmaNouaF.cui && !cuiValid(firmaNouaF.cui) ? 'CUI invalid' : 'cu sau fără RO'}><input aria-label="CUI" disabled={blocat || !!firmaCreata.current} value={firmaNouaF.cui} onChange={e => setFirmaNouaF(x => ({ ...x, cui: e.target.value }))} style={inputSt} /></Camp>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Camp label="Nr. autorizație"><input aria-label="Nr. autorizație" disabled={blocat} value={f.numar_document} onChange={e => set('numar_document', e.target.value)} style={inputSt} /></Camp>
            <Camp label="Emitent"><input aria-label="Emitent" disabled={blocat} value={f.emitent} onChange={e => set('emitent', e.target.value)} style={inputSt} /></Camp>
            <Camp label="Metoda" hint="RT, UT, PT, MT, VT sau text">
              <input aria-label="Metoda" list="ctc-ndt-metode" disabled={blocat} value={f.metoda} onChange={e => set('metoda', e.target.value)} style={inputSt} />
              <datalist id="ctc-ndt-metode">{METODE.map(m => <option key={m} value={m} />)}</datalist>
            </Camp>
            <Camp label="Data emiterii"><input aria-label="Data emiterii" type="date" disabled={blocat} value={f.data_emitere} onChange={e => set('data_emitere', e.target.value)} style={inputSt} /></Camp>
            <Camp label="Valabilă până la">
              <input aria-label="Valabilă până la" type="date" disabled={blocat || f.fara_expirare} value={f.fara_expirare ? '' : f.data_valabilitate} onChange={e => set('data_valabilitate', e.target.value)} style={inputSt} />
              <label style={{ fontSize: 12, color: G.muted, display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
                <input type="checkbox" aria-label="fără expirare" disabled={blocat} checked={f.fara_expirare} onChange={e => set('fara_expirare', e.target.checked)} /> fără expirare
              </label>
            </Camp>
            <Camp label={editare ? 'Fișier nou (PDF, până la 20 MB)' : 'Fișierul autorizației (PDF, până la 20 MB)'}>
              <input aria-label="Fișier PDF" type="file" accept="application/pdf" disabled={blocat} onChange={e => setFile(e.target.files?.[0] || null)} style={{ fontSize: 12, color: G.muted }} />
            </Camp>
          </div>

          {mesaj && (
            <div role={mesaj.tip === 'ok' ? 'status' : 'alert'} style={{ color: mesaj.tip === 'ok' ? G.green : mesaj.tip === 'necunoscut' ? G.yellow : G.red, fontSize: 12.5, margin: '6px 0 10px' }}>
              {mesaj.text}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            {mesaj?.tip === 'necunoscut' ? (
              <button disabled={busy} onClick={reia} style={btn(G.yellow, true)}>{busy ? 'Se trimite…' : '↻ Reîncearcă identic'}</button>
            ) : editare ? (
              <>
                <button disabled={blocat} onClick={salveazaCorectura} style={btn(G.ctc, true)}>{busy ? 'Se salvează…' : '💾 Salvează corecturile'}</button>
                <button disabled={blocat || !file} onClick={inlocuiesteFisier} style={btn(G.blue)}>{busy ? 'Se încarcă…' : '📄 Înlocuiește fișierul'}</button>
              </>
            ) : (
              <button disabled={blocat} onClick={salveazaNou} style={btn(G.ctc, true)}>{busy ? 'Se încarcă…' : '⬆ Încarcă'}</button>
            )}
            <button disabled={busy} onClick={() => onInchide?.()} style={btn(G.muted)}>Închide</button>
          </div>
          {mesaj?.tip === 'necunoscut' && (
            <div style={{ fontSize: 11, color: G.muted, marginTop: 6 }}>Dacă închizi, cererea se verifică la următoarea deschidere a secțiunii; nu se salvează de două ori.</div>
          )}

          {editare && Array.isArray(det.jurnal) && det.jurnal.length > 0 && (
            <div style={{ marginTop: 14, borderTop: `1px solid ${G.border}`, paddingTop: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: G.muted, marginBottom: 4, textTransform: 'uppercase' }}>Istoric din CTC{Number(det.jurnal_total) > det.jurnal.length ? ` (ultimele ${det.jurnal.length} din ${det.jurnal_total})` : ''}</div>
              {det.jurnal.map((j, i) => (
                <div key={i} style={{ fontSize: 12, color: G.muted }}>
                  {fmtMoment(j.la)} · {j.autor || 'cont necunoscut'} · {ACTIUNI[j.actiune] || j.actiune}
                  {j.stare === 'abandonat' ? ` — neîncheiată (${textMotiv(j.motiv)})` : j.stare === 'rezervat' ? ' — în curs / neterminată' : ''}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
