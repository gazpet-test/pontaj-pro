// „🦺 Instruiri zilnice” — Execuție (E3). Ecranul MP-ului: lista oamenilor pontați (sau din ultima zi lucrătoare), tronson / echipă, bifat „prezent”,
// apoi „Confirmă și generează PDF” (prezența confirmată în masă → numere rezervate fără goluri → PDF unic permis → utilaje → PV → încărcat → dosar confirmat).
// Toate scrierile prin RPC-urile migrării 20270223a (src/instruiriZilnice/instruiriApi.js). Eroarea NU e „listă goală”; încărcările au token de generație.
// Trimiterea pe mail și salvarea pe NAS sunt automatizări separate (E4). Semnăturile electronice (E3b / S3): coloana „Semnătură” (✓ activă / ⏳ în așteptare → „Vezi și confirmă” /
// — lipsă → „Trimite link” (copiat și trimis de MP, NU automat) sau „Pe tabletă”); în PDF intră doar semnăturile ACTIVE ale celor prezenți și confirmați. Cine nu are semnătură
// electronică rămâne cu rubrica liberă de semnat de mână, iar scanul semnat se încarcă aici.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { ziBucuresti } from '../lib/izoTeren.js'
import { G, S } from '../NodCuplareVizualizare.jsx'
import { esteZiLucratoare, formatData, imagineSigura } from '../lib/instruiriZilnice/instruiriDocs.js'
import { listaDeLucru, valideaza, planDocumente, compareTronson } from './instruiriPlan.js'
import { genereazaSiConfirma } from './instruiriFlux.js'
import * as api from './instruiriApi.js'
import UtilajePanel from './UtilajePanel.jsx'
import { ultimulCastiga } from './utilajeMpApi.js'
import { esteTarziu, mesajTrimitere, TEXT_STARE } from './instruiriTrimitere.js'

const Sx = {
  card: { background: G.surface, border: `1px solid ${G.border2}`, borderRadius: 12, padding: '10px 12px', marginBottom: 12 },
  eroare: { background: G.red + '18', border: `1px solid ${G.red}66`, color: G.text, borderRadius: 10, padding: '10px 12px', fontSize: 13, marginBottom: 10 },
  ok: { background: G.green + '18', border: `1px solid ${G.green}66`, color: G.text, borderRadius: 10, padding: '8px 12px', fontSize: 13, marginBottom: 10 },
  mic: { fontSize: 12, color: G.muted },
  th: { textAlign: 'left', fontSize: 11, color: G.muted, padding: '4px 6px', borderBottom: `1px solid ${G.border2}` },
  td: { padding: '4px 6px', fontSize: 13, borderBottom: `1px solid ${G.border2}33` },
  inp: { background: G.bg, color: G.text, border: `1px solid ${G.border2}`, borderRadius: 6, padding: '4px 6px', fontSize: 13 },
}
const ECHIPE = ['', 'A', 'B', 'C', 'D', 'E', 'F']
const STARE = { ciorna: ['Ciornă', G.yellow], confirmat: ['Confirmat', G.green], trimis: ['Trimis', G.blue], anulat: ['Anulat', G.muted] }
const ZILE = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă']
const ziSapt = d => ZILE[new Date(d + 'T12:00:00Z').getUTCDay()]
const mutaZi = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const textEroare = e => {
  const m = e?.message || String(e || 'eroare necunoscută')
  return api.MIGRARE_LIPSA.test(m) ? 'Instruirile zilnice nu sunt disponibile încă (baza de date nu are migrarea 20270223a aplicată).' : m
}

export default function InstruiriZilniceTab({ proiect, client = supabase, canEdit = false, isOwner = false, azi = ziBucuresti(), bazaUrl = import.meta.env?.VITE_SUPABASE_URL }) {
  const [data, setData] = useState(azi)
  const [ctx, setCtx] = useState(null)
  const [randuri, setRandur] = useState([])
  const [sursa, setSursa] = useState('')
  const [eroare, setEroare] = useState('')
  const [mesaj, setMesaj] = useState('')
  const [lucru, setLucru] = useState('')   // textul pasului în curs (blochează butoanele)
  const [setariOpen, setSetariOpen] = useState(false)
  useEffect(() => { setSetariOpen(false) }, [proiect.id])   // alt proiect = panou închis, formular nou
  const gen = useRef(0)

  // pastreaza = reîncărcare DUPĂ o acțiune: mesajul / eroarea acțiunii rămân vizibile (altfel un refuz ar dispărea imediat)
  // pastreazaRanduri = reîncărcare DUPĂ o acțiune care nu privește lista (setări): lista de lucru locală (bifări / tronson / echipă nesalvate) rămâne neatinsă
  const incarca = useCallback(async (pastreaza = false, pastreazaRanduri = false) => {
    const g = ++gen.current
    utilGen.current?.invalideaza()   // o reluare de utilaje pornită înainte de această încărcare nu mai suprascrie contextul nou
    if (!pastreaza) { setEroare(''); setMesaj('') }
    setCtx(null)
    try {
      const c = await api.incarcaContext(client, proiect, data)
      if (g !== gen.current) return
      const l = listaDeLucru({ pontatiAzi: c.pontatiAzi, pontatiAnterior: c.pontatiAnterior, absentiAzi: c.absentiAzi, prezentaSalvata: c.prezentaSalvata, ultimaPrezenta: c.ultimaPrezenta, angajati: c.angajati, meserii: c.meserii })
      setCtx(c)
      if (!pastreazaRanduri) { setRandur(l.randuri); setSursa(l.sursa) }
    } catch (e) { if (g === gen.current) setEroare(textEroare(e)) }
  }, [client, proiect, data])
  useEffect(() => { incarca() }, [incarca])
  // identitatea ecranului (proiect + zi): o acțiune pornită pentru alta nu mai atinge starea; demontarea oprește orice actualizare
  const cheie = `${proiect.id}|${data}`
  const cheieCurenta = useRef(cheie); cheieCurenta.current = cheie
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  const ocupat = useRef(false)   // gardă SINCRONĂ: o a doua declanșare înainte de rerandare nu pornește a doua acțiune

  // semnăturile persoanelor prezente din dosar (funcția edge): citire SEPARATĂ de lista de lucru — o eroare aici nu strică ecranul și nu e „fără semnături”
  const [semnBrut, setSemn] = useState(null)    // null = necitit; { ziId, date } = citit; { ziId, eroare } = eșuat
  const [invitatie, setInvitatie] = useState(null)   // { employee_id, nume, link, canal, expira_la } — tokenul se vede O SINGURĂ DATĂ
  const [revizuire, setRevizuire] = useState(null)   // { employee_id, nume, id, noua, veche }
  const ziId = ctx?.zi?.id || null
  const semn = semnBrut && semnBrut.ziId === ziId ? semnBrut : null   // rezultatul altui dosar (zi / proiect schimbat) nu se folosește niciodată, nici cât timp se citește cel nou
  const genSem = useRef(0)
  const incarcaSemnaturi = useCallback(async () => {
    const g = ++genSem.current
    if (!ziId) { setSemn(null); return }
    try { const date = await api.semnaturiZi(client, ziId); if (g === genSem.current) setSemn({ ziId, date }) }
    catch (e) { if (g === genSem.current) setSemn({ ziId, eroare: e?.message || String(e) }) }
  }, [client, ziId])
  useEffect(() => { incarcaSemnaturi(); return () => { genSem.current++ } }, [incarcaSemnaturi])
  useEffect(() => { setInvitatie(null); setRevizuire(null) }, [proiect.id, data, ziId])
  // panoul de decizie nu rămâne deschis dacă dosarul s-a înghețat sau dreptul de editare a dispărut
  const poateSemn = canEdit && !!ctx?.zi && ctx.zi.status === 'ciorna'
  useEffect(() => { if (!poateSemn) setRevizuire(null) }, [poateSemn])
  const status = ctx?.zi?.status || null
  const ingheta = !!status && status !== 'ciorna'
  const activ = !!ctx?.setari?.instruiri_active
  const tronsoane = useMemo(() => [...new Set([...(ctx?.tronsoane || []), 'OS', ...randuri.map(r => r.tronson_cod).filter(Boolean)])].sort(compareTronson), [ctx, randuri])
  const probleme = useMemo(() => valideaza(randuri), [randuri])
  const docs = useMemo(() => planDocumente(randuri), [randuri])
  const lucrator = esteZiLucratoare(data)

  const modifica = (id, camp, v) => setRandur(rs => rs.map(r => (r.employee_id === id ? { ...r, [camp]: v, confirmata: false } : r)))
  const ruleaza = async (text, f) => {
    if (ocupat.current) return
    ocupat.current = true
    const k = cheieCurenta.current
    const inca = () => viu.current && cheieCurenta.current === k   // același proiect și aceeași zi, ecran montat
    setEroare(''); setMesaj(''); setLucru(text)
    try { await f(inca); if (inca()) await incarca(true) }
    catch (e) {
      // rezultat necunoscut / refuz: starea reală se recitește din BD, DAR eroarea rămâne vizibilă
      if (inca()) { setEroare(e?.validare ? e.message : textEroare(e)); await incarca(true, true).catch(() => {}) }   // starea dosarului se recitește, lista locală (bifări / tronson / echipă nesalvate) NU se înlocuiește
    } finally { ocupat.current = false; if (viu.current) setLucru('') }
  }
  // după o alocare / mutare din panoul de utilaje: se reia DOAR lista de utilaje din context (lista de lucru, bifările și mesajele rămân); eroarea nu se înghite
  const utilGen = useRef(null); if (!utilGen.current) utilGen.current = ultimulCastiga()   // „ultimul câștigă” pe reluările de utilaje; invalidat la fiecare încărcare de context, la schimbarea ecranului și la demontare
  useEffect(() => { utilGen.current.invalideaza(); return () => utilGen.current.invalideaza() }, [proiect.id, data])
  const reiaUtilaje = async () => {
    const g = utilGen.current.nou()
    try { const u = await api.incarcaUtilaje(client, proiect, data); if (viu.current && utilGen.current.curent(g)) setCtx(c => (c ? { ...c, utilaje: u } : c)) }
    catch (e) { if (viu.current && utilGen.current.curent(g)) setEroare(textEroare(e)) }
  }
  const asiguraZi = async () => ctx.zi?.id || api.deschideZi(client, proiect.id, data)

  const salveaza = () => ruleaza('Salvez ciorna…', async inca => {
    const zi = await asiguraZi(); await api.salveazaPrezenta(client, zi, randuri, false); if (inca()) setMesaj('Ciorna a fost salvată.')
  })
  const confirma = () => ruleaza('Confirm…', async inca => {
    const zi = await asiguraZi()
    await genereazaSiConfirma({ client, proiect: ctx.proiect, setari: ctx.setari, data, ziId: zi, randuri, utilaje: ctx.utilaje, roluri: ctx.roluri, pas: t => { if (inca()) setLucru(t) } })
    if (inca()) setMesaj('Prezența e confirmată, numerele sunt rezervate, PDF-ul e generat și salvat.' + mesajTrimitere(data, new Date(), !!ctx.setari && 'folder_nas' in ctx.setari))
  })
  const anuleaza = () => { if (!window.confirm('Anulezi dosarul zilei? Numerele deja rezervate rămân consumate (document anulat).')) return; return ruleaza('Anulez…', async inca => { await api.anuleazaZi(client, ctx.zi.id); if (inca()) setMesaj('Dosarul a fost anulat.') }) }
  // „Trimite acum”: în fereastra automată nu e nevoie (se trimite singur); după 09:00 / altă zi cere confirmare explicită (decide și serverul)
  const trimiteAcum = () => {
    const tarziu = esteTarziu(data)
    if (tarziu && !window.confirm('Trimiți PDF-ul după 09:00 (sau pentru altă zi decât azi)? Mailul pleacă ACUM către MP și șeful de șantier.')) return
    return ruleaza('Trimit pe mail…', async inca => {
      try { await api.trimiteAcum(client, ctx.zi.id, tarziu) }
      catch (e) {
        if (e?.cereConfirmare && window.confirm('Serverul cere confirmare explicită pentru trimiterea de acum. Trimiți?')) await api.trimiteAcum(client, ctx.zi.id, true)
        else throw e
      }
      if (inca()) setMesaj('Documentele au fost trimise pe mail.')
    })
  }
  const deschidePdf = () => ruleaza('Deschid PDF-ul…', async () => { const u = await api.urlPdf(client, ctx.zi.pdf_path); window.open(u, '_blank') })
  const scan = f => f && ruleaza('Încarc scanul…', async inca => {
    const { data: { user } } = await client.auth.getUser()
    await api.incarcaScan(client, proiect.id, ctx.zi.id, data, f, user?.id); if (inca()) setMesaj('Scanul semnat a fost încărcat.')
  })

  // acțiunile pe semnături NU reîncarcă lista de lucru (ar pierde bifările nesalvate): doar recitesc semnăturile
  const ruleazaSemn = async (text, f) => {
    if (ocupat.current) return
    ocupat.current = true
    const k = cheieCurenta.current
    const inca = () => viu.current && cheieCurenta.current === k
    setEroare(''); setMesaj(''); setLucru(text)
    try { await f(inca); if (inca()) await incarcaSemnaturi() }
    catch (e) { if (inca()) { setEroare(textEroare(e)); await incarcaSemnaturi() } }
    finally { ocupat.current = false; if (viu.current) setLucru('') }
  }
  // salvarea setărilor ține aceeași gardă ca orice acțiune, pe TOATĂ durata ei (inclusiv reîncărcarea): nu se suprapune cu generarea / semnăturile
  const ruleazaSetari = async f => {
    if (ocupat.current) return
    ocupat.current = true; setLucru('Salvez setările…')
    try { await f() } finally { ocupat.current = false; if (viu.current) setLucru('') }
  }
  const trimiteLink = (r, canal) => ruleazaSemn('Creez linkul…', async inca => {
    // fila se deschide SINCRON, în gestul de click (altfel browserul o poate bloca după await), apoi primește linkul; blocată → linkul rămâne în panou
    const fila = canal === 'tableta' ? window.open('', '_blank') : null
    if (fila) { try { fila.opener = null } catch { /* ignorat */ } }
    let inv
    try { inv = await api.creeazaInvitatie(client, r.employee_id, canal) } catch (e) { try { fila?.close() } catch { /* ignorat */ } throw e }
    if (!inca()) { try { fila?.close() } catch { /* ignorat */ } return }
    const link = api.linkSemnatura(bazaUrl, inv.token)
    setInvitatie({ employee_id: r.employee_id, nume: r.nume, link, canal, expira_la: inv.expira_la })
    if (canal === 'tableta') {
      if (fila) fila.location.href = link
      else setMesaj('Browserul a blocat deschiderea ferestrei: copiază linkul de mai jos și deschide-l pe tabletă.')
    }
  })
  const deschideRevizuire = r => { const s = semn?.date?.[r.employee_id]; if (s?.asteptare) { const noua = imagineSigura(s.asteptare.imagine); if (!noua) { setEroare('Imaginea semnăturii noi nu este validă; cere o semnătură nouă.'); return } setRevizuire({ employee_id: r.employee_id, nume: r.nume, id: s.asteptare.id, noua, veche: imagineSigura(s.activa) || null }) } }
  const decide = (tip) => { if (!poateSemn) { setRevizuire(null); return } return ruleazaSemn(tip === 'confirma' ? 'Confirm semnătura…' : 'Resping semnătura…', async inca => {
    const id = revizuire.id
    if (tip === 'confirma') await api.confirmaSemnatura(client, id); else await api.respingeSemnatura(client, id)
    if (inca()) { setRevizuire(null); setMesaj(tip === 'confirma' ? 'Semnătura a fost confirmată și e activă.' : 'Semnătura a fost respinsă.') }
  }) }
  const copiaza = async () => { try { await navigator.clipboard.writeText(invitatie.link); setMesaj('Linkul a fost copiat.') } catch { setMesaj('Nu am putut copia automat: selectează linkul și copiază-l.') } }
  const celulaSemn = r => {
    if (!ziId) return <span style={Sx.mic} title="Salvează ciorna ca să vezi semnăturile">—</span>
    if (!semn) return <span style={Sx.mic}>…</span>
    if (semn.eroare) return <span style={{ ...Sx.mic, color: G.red }} title={semn.eroare}>?</span>
    const s = semn.date[r.employee_id]
    if (!s) return <span style={Sx.mic} data-test="semn-necunoscut" title="Persoana nu e în prezența salvată">? salvează ciorna</span>   // starea nu e cunoscută: nicio acțiune până la sincronizare
    const butoane = canEdit && !ingheta
    const imgActiva = imagineSigura(s?.activa)
    return (
      <span data-test="semn" data-stare={s?.activa ? (s.asteptare ? 'activa+asteptare' : 'activa') : s?.asteptare ? 'asteptare' : 'lipsa'}>
        {s?.activa && !imgActiva && <span style={{ ...Sx.mic, color: G.red }} data-test="imagine-invalida">imagine invalidă </span>}
        {imgActiva && <img src={imgActiva} alt="semnătură activă" style={{ height: 22, verticalAlign: 'middle', background: '#fff', border: `1px solid ${G.border2}`, borderRadius: 4, marginRight: 4 }} />}
        {s?.asteptare && butoane && <button style={{ ...Sx.inp, background: G.yellow + '33' }} disabled={!!lucru} onClick={() => deschideRevizuire(r)} data-test="vezi">⏳ Vezi și confirmă</button>}
        {s?.asteptare && !butoane && <span style={Sx.mic} data-test="asteptare-text">⏳ în așteptare</span>}
        {!s?.activa && !s?.asteptare && <span style={Sx.mic}>— lipsă </span>}
        {!s?.activa && !s?.asteptare && butoane && (
          <>
            <button style={Sx.inp} disabled={!!lucru} onClick={() => trimiteLink(r, 'telefon')} data-test="link">Trimite link</button>{' '}
            <button style={Sx.inp} disabled={!!lucru} onClick={() => trimiteLink(r, 'tableta')} data-test="tableta">Pe tabletă</button>
          </>
        )}
      </span>
    )
  }

  const [stNume, stCuloare] = STARE[status] || ['Neînceput', G.muted]
  return (
    <div data-test="instruiri-zilnice">
      <div style={{ ...S?.row, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <button style={Sx.inp} disabled={!!lucru} onClick={() => setData(mutaZi(data, -1))} aria-label="ziua dinainte">◀</button>
        <input type="date" value={data} disabled={!!lucru} onChange={e => e.target.value && setData(e.target.value)} style={Sx.inp} data-test="data" />
        <button style={Sx.inp} disabled={!!lucru} onClick={() => setData(mutaZi(data, 1))} aria-label="ziua următoare">▶</button>
        <b>{ziSapt(data)} {formatData(data)}</b>
        <span style={{ color: stCuloare, border: `1px solid ${stCuloare}66`, borderRadius: 999, padding: '1px 9px', fontSize: 12, fontWeight: 700 }} data-test="stare">{stNume}</span>
        {canEdit && <button style={Sx.inp} disabled={!!lucru} onClick={() => setSetariOpen(o => !o)} data-test="setari-buton">⚙️ Setări proiect</button>}
      </div>
      {eroare && <div style={Sx.eroare} data-test="eroare">⚠️ {eroare}</div>}
      {mesaj && <div style={Sx.ok} data-test="mesaj">✓ {mesaj}</div>}
      {lucru && <div style={Sx.mic} data-test="lucru">⏳ {lucru}</div>}
      {setariOpen && canEdit && ctx && (
        <SetariPanel key={`${proiect.id}|${ctx.setari?.updated_at || 'nou'}`} proiect={proiect} client={client} setari={ctx.setari} isOwner={isOwner}
          activ={() => viu.current && String(cheieCurenta.current).split('|')[0] === String(proiect.id)}
          lucru={lucru} onRuleaza={ruleazaSetari} onSalvat={async () => { const k = cheieCurenta.current; await incarca(true, true); if (viu.current && cheieCurenta.current === k) setMesaj('Setările au fost salvate.') }} onEroare={e => { if (viu.current) setEroare(textEroare(e)) }} />
      )}
      {!ctx && !eroare && <div style={Sx.mic}>Se încarcă…</div>}
      {ctx && !activ && <div style={Sx.card} data-test="oprit">Instruirile zilnice nu sunt pornite pe acest proiect.{canEdit ? ' Pornește-le din „⚙️ Setări proiect”.' : ' Cere unui responsabil să le pornească.'}</div>}
      {ctx && activ && !lucrator && <div style={Sx.card} data-test="duminica">Duminica nu se face instruire zilnică.</div>}
      {ctx && activ && lucrator && (
        <>
          <div style={Sx.card}>
            <div style={{ ...Sx.mic, marginBottom: 6 }} data-test="sursa">
              {sursa === 'pontaj_azi' && 'Lista vine din pontajul zilei; tronsonul și echipa sunt cele din ultima prezență a fiecăruia.'}
              {sursa === 'ultima_zi' && (ctx.absentiAzi?.length > 0 ? 'Pontajul zilei nu are încă prezenți (doar absențe): lista vine din ultima zi lucrătoare, fără cei cu cod de absență azi. Confirmă și debifează cine lipsește.' : 'Pontajul zilei nu e făcut: lista vine din ultima zi lucrătoare. Confirmă și debifează cine lipsește.')}
              {sursa === 'nimeni' && 'Nu am găsit pe nimeni pontat azi sau în ultima zi lucrătoare.'}
              {ctx.absentiAzi?.length > 0 && <span data-test="absenti"> {ctx.absentiAzi.length} persoane cu cod de absență în pontajul zilei (CO, LL, CFP, IP, BO…) nu sunt adăugate în listă (cele deja salvate în ciornă rămân: debifează-le dacă lipsesc).</span>}
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={Sx.th}>Prezent</th><th style={Sx.th}>Nume</th><th style={Sx.th}>Funcția</th><th style={Sx.th}>Tronson</th><th style={Sx.th}>Echipă</th><th style={Sx.th}>Semnătură</th><th style={Sx.th}>Confirmat</th></tr></thead>
              <tbody>
                {randuri.map(r => (
                  <tr key={r.employee_id} data-test="rand" data-id={r.employee_id} style={r.prezent ? undefined : { opacity: 0.5 }}>
                    <td style={Sx.td}><input type="checkbox" checked={r.prezent} disabled={ingheta || !canEdit || !!lucru} onChange={e => modifica(r.employee_id, 'prezent', e.target.checked)} /></td>
                    <td style={Sx.td}>{r.nume}</td><td style={Sx.td}>{r.functie}</td>
                    <td style={Sx.td}>
                      <select value={r.tronson_cod} disabled={ingheta || !canEdit || !!lucru} onChange={e => modifica(r.employee_id, 'tronson_cod', e.target.value)} style={Sx.inp} data-test="tronson">
                        <option value="">—</option>{tronsoane.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </td>
                    <td style={Sx.td}>
                      <select value={r.echipa} disabled={ingheta || !canEdit || !!lucru} onChange={e => modifica(r.employee_id, 'echipa', e.target.value)} style={Sx.inp} data-test="echipa">
                        {ECHIPE.map(x => <option key={x} value={x}>{x || '—'}</option>)}
                      </select>
                    </td>
                    <td style={Sx.td}>{celulaSemn(r)}</td>
                    <td style={Sx.td}>{r.confirmata ? '✓' : ''}</td>
                  </tr>
                ))}
                {!randuri.length && <tr><td colSpan={7} style={Sx.td}>Nicio persoană în listă.</td></tr>}
              </tbody>
            </table>
          </div>
          {semn?.eroare && <div style={{ ...Sx.mic, color: G.red, marginBottom: 8 }} data-test="semn-eroare">Semnăturile electronice nu s-au putut citi ({semn.eroare}). Generarea PDF-ului cere citirea lor: reîncarcă pagina sau încearcă mai târziu.</div>}
          {invitatie && (
            <div style={Sx.card} data-test="invitatie">
              <b>Link de semnat pentru {invitatie.nume}</b>
              <div style={Sx.mic}>Valabil 48 de ore, folosibil o singură dată. Trimite-l tu (de ex. pe WhatsApp) — nu se trimite automat. Linkul se vede doar acum: dacă îl pierzi, creezi altul.</div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                <input readOnly value={invitatie.link} onFocus={e => e.target.select()} style={{ ...Sx.inp, flex: 1 }} data-test="link-valoare" />
                <button style={Sx.inp} onClick={copiaza} data-test="copiaza">Copiază</button>
                <button style={Sx.inp} onClick={() => setInvitatie(null)} data-test="inchide-link">Închide</button>
              </div>
            </div>
          )}
          {revizuire && (
            <div style={Sx.card} data-test="revizuire">
              <b>Semnătură nouă — {revizuire.nume}</b>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', margin: '8px 0' }}>
                <div><div style={Sx.mic}>Nouă (de confirmat)</div><img src={revizuire.noua} alt="semnătură nouă" style={{ maxWidth: 260, maxHeight: 100, background: '#fff', border: `1px solid ${G.border2}`, borderRadius: 6 }} data-test="img-noua" /></div>
                <div><div style={Sx.mic}>Actuală</div>{revizuire.veche ? <img src={revizuire.veche} alt="semnătură actuală" style={{ maxWidth: 260, maxHeight: 100, background: '#fff', border: `1px solid ${G.border2}`, borderRadius: 6 }} data-test="img-veche" /> : <div style={Sx.mic}>— nu există —</div>}</div>
              </div>
              <div style={Sx.mic}>Confirmă doar dacă ești sigur că semnătura e a persoanei. Cea nouă o înlocuiește pe cea actuală.</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button style={{ ...Sx.inp, background: G.green + '33', fontWeight: 700 }} disabled={!!lucru || !poateSemn} onClick={() => decide('confirma')} data-test="confirma-semn">✅ Confirmă</button>
                <button style={{ ...Sx.inp, color: G.red }} disabled={!!lucru || !poateSemn} onClick={() => decide('respinge')} data-test="respinge-semn">✖ Respinge</button>
                <button style={Sx.inp} disabled={!!lucru} onClick={() => setRevizuire(null)} data-test="inchide-revizuire">Închide</button>
              </div>
            </div>
          )}
          <div style={Sx.card} data-test="documente">
            <b>Documentele zilei</b>
            <div style={Sx.mic}>
              {ingheta
                ? (ctx.docs.length ? ctx.docs.map(d => `${d.tip === 'permis_foc' ? 'Permis foc' : d.tip === 'pv_instruire' ? 'PV instruire' : 'Listă utilaje'}${d.tronson_cod ? ' ' + d.tronson_cod : ''}${d.echipa ? ' ' + d.echipa : ''}${d.numar_text ? ' nr. ' + d.numar_text : ''}`).join(' · ') : 'Fără documente.')
                : docs.map(d => `${d.tip === 'permis_foc' ? 'Permis foc' : d.tip === 'pv_instruire' ? 'PV instruire' : 'Listă utilaje (' + (ctx.utilaje.length) + ' echipamente)'}${d.tronson_cod ? ' ' + d.tronson_cod : ''}${d.echipa ? ' ' + d.echipa : ''}`).join(' · ')}
            </div>
            {!ingheta && probleme.length > 0 && <div style={{ ...Sx.mic, color: G.red, marginTop: 6 }} data-test="probleme">{probleme.join(' ')}</div>}
            {ctx.zi?.trimitere_stare && (status === 'confirmat' || status === 'trimis' || (status === 'anulat' && ctx.zi.trimitere_stare !== 'netrimis')) && (   // și pe dosar ANULAT în timpul trimiterii: mailul poate fi plecat
              <div style={{ ...Sx.mic, marginTop: 6 }} data-test="trimitere">
                Mail: <b>{TEXT_STARE[ctx.zi.trimitere_stare] || ctx.zi.trimitere_stare}</b>
                {ctx.zi.trimitere_stare === 'trimis' && ctx.zi.trimis_la ? ` (${new Date(ctx.zi.trimis_la).toLocaleString('ro-RO')}${ctx.zi.trimis_catre?.length ? ' → ' + ctx.zi.trimis_catre.join(', ') : ''})` : ''}
                {(ctx.zi.trimitere_stare === 'esuat' || ctx.zi.trimitere_stare === 'necunoscut') && ctx.zi.trimitere_eroare ? ` — ${ctx.zi.trimitere_eroare}` : ''}
                {ctx.zi.trimitere_stare === 'necunoscut' ? ' · verifică în Resend / Trimise înainte să retrimiți' : ''}
                {' · '}NAS: <b data-test="nas">{ctx.zi.nas_synced ? 'copiat' : (ctx.setari?.folder_nas ? 'în așteptare' : 'fără folder setat')}</b>{!ctx.zi.nas_synced && ctx.zi.nas_eroare ? <span data-test="nas-eroare"> — ultima încercare: {ctx.zi.nas_eroare}</span> : ''}
              </div>
            )}
            {!ctx.setari?.cod_transgaz && <div style={{ ...Sx.mic, color: G.yellow, marginTop: 6 }}>Codul Transgaz din subsol nu e setat (⚙️ Setări proiect).</div>}
          </div>
          {ctx.setari?.instruiri_active && proiect.site_id ? <UtilajePanel client={client} proiect={proiect} data={data} canEdit={canEdit && !ingheta} onSchimbat={reiaUtilaje} /> : null}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canEdit && !ingheta && <button style={Sx.inp} disabled={!!lucru} onClick={salveaza} data-test="salveaza">💾 Salvează ciorna</button>}
            {canEdit && !ingheta && <button style={{ ...Sx.inp, background: G.green + '33', fontWeight: 700 }} disabled={!!lucru || probleme.length > 0} onClick={confirma} data-test="confirma">✅ Confirmă prezența și generează PDF</button>}
            {canEdit && status === 'confirmat' && ['netrimis', 'esuat'].includes(ctx.zi?.trimitere_stare) && <button style={Sx.inp} disabled={!!lucru} onClick={trimiteAcum} data-test="trimite-acum">✉️ Trimite acum</button>}
            {ctx.zi?.pdf_path && <button style={Sx.inp} disabled={!!lucru} onClick={deschidePdf} data-test="pdf">📄 Deschide PDF</button>}
            {canEdit && (status === 'confirmat' || status === 'trimis') && <label style={Sx.inp}>📎 Încarcă scan semnat <input type="file" accept="application/pdf,image/*" style={{ display: 'none' }} onChange={e => { scan(e.target.files?.[0]); e.target.value = '' }} data-test="scan" /></label>}
            {canEdit && (status === 'ciorna' || status === 'confirmat') && ctx.zi && <button style={{ ...Sx.inp, color: G.red }} disabled={!!lucru} onClick={anuleaza} data-test="anuleaza">🗑️ Anulează dosarul</button>}
          </div>
        </>
      )}
    </div>
  )
}

const FOLDER_NAS_OK = /^[A-Za-z0-9ĂÂÎȘȚăâîșț][A-Za-z0-9ĂÂÎȘȚăâîșț ._()+&,-]{0,119}$/   // aceeași formă ca CHECK-ul din BD (20270226a), fără „..” (verificat separat mai jos)
// rol (supraveghetor / „ajutat de”) = angajat SAU persoană externă: în select valoarea e „e:<id angajat>” / „x:<id extern>”, în BD două coloane (cel mult una setată)
const codRol = (emp, ext) => (ext ? 'x:' + ext : emp ? 'e:' + emp : '')
const decodRol = cod => (String(cod).startsWith('x:') ? { emp: null, ext: Number(String(cod).slice(2)) } : String(cod).startsWith('e:') ? { emp: Number(String(cod).slice(2)), ext: null } : { emp: null, ext: null })

function SetariPanel({ proiect, client, setari, isOwner, activ, lucru, onRuleaza, onSalvat, onEroare }) {
  const [v, setV] = useState({ instruiri_active: !!setari?.instruiri_active, supraveghetor: codRol(setari?.supraveghetor_employee_id, setari?.supraveghetor_extern_id), ajutor: codRol(setari?.ajutor_permis_employee_id, setari?.ajutor_permis_extern_id), cod_transgaz: setari?.cod_transgaz || '', isu_text: setari?.isu_text || '', folder_nas: setari?.folder_nas || '' })
  const [angajati, setAngajati] = useState([])
  // coloana „ajutat de” există doar după migrarea 20270224a: select-ul apare când rândul de setări o conține
  const [coloane, setColoane] = useState(setari ? null : undefined)   // fără rând de setări: coloanele se află dintr-o interogare minimă (altfel un proiect nou n-ar putea alege persoana externă din prima)
  const coloanaAjutor = setari ? 'ajutor_permis_employee_id' in setari : !!coloane?.ajutor
  // persoana externă (coloanele vin cu 20270225a): listele „Personal extern — <firmă>” apar doar când rândul de setări le conține
  const coloanaExtern = setari ? 'supraveghetor_extern_id' in setari : !!coloane?.extern
  useEffect(() => { if (setari) return; api.coloaneSetari(client).then(c => { if (montat.current && activ()) setColoane(c) }).catch(e => { if (montat.current && activ()) onEroare(e) }) }, [client, !!setari]) // eslint-disable-line react-hooks/exhaustive-deps
  const coloanaNas = setari ? 'folder_nas' in setari : !!coloane?.nas
  const [externi, setExterni] = useState([])
  const [doarContract, setDoarContract] = useState(false)   // implicit oprit: contractul EUROTEAM e pe alt șantier decât Lot 1, deci filtrul ar ascunde firma tocmai acolo
  const [firmeContract, setFirmeContract] = useState(null)
  const [contor, setContor] = useState({ permis_foc: '', pv_instruire: '' })
  const montat = useRef(true)
  useEffect(() => { montat.current = true; api.listaAngajati(client).then(l => { if (montat.current && activ()) setAngajati(l) }).catch(e => { if (montat.current && activ()) onEroare(e) }); return () => { montat.current = false } }, [client]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!coloanaExtern) return; api.listaExterni(client, [setari?.supraveghetor_extern_id, setari?.ajutor_permis_extern_id].filter(Boolean)).then(l => { if (montat.current && activ()) setExterni(l) }).catch(e => { if (montat.current && activ()) onEroare(e) }) }, [client, coloanaExtern]) // eslint-disable-line react-hooks/exhaustive-deps
  const comutaContract = async on => {
    if (!on) { setDoarContract(false); return }
    try { const f = await api.firmeCuContractPeSantier(client, proiect.site_id); if (montat.current && activ()) { setFirmeContract(f); setDoarContract(true) } }
    catch (e) { if (montat.current && activ()) { setDoarContract(false); onEroare(e) } }
  }
  const salveaza = () => onRuleaza(async () => { try {
      const sup = decodRol(v.supraveghetor), aj = decodRol(v.ajutor)
      const date = { instruiri_active: v.instruiri_active, cod_transgaz: v.cod_transgaz, isu_text: v.isu_text, supraveghetor_employee_id: sup.emp }
      if (coloanaAjutor) date.ajutor_permis_employee_id = aj.emp
      if (coloanaNas) {
        const f = v.folder_nas.trim()
        if (f && (!FOLDER_NAS_OK.test(f) || f.includes('..'))) throw Object.assign(new Error('Folderul NAS nu e valid: un singur nivel, fără bare, două puncte consecutive sau caractere speciale.'), { validare: true })
        date.folder_nas = f
      }
      if (coloanaExtern) { date.supraveghetor_extern_id = sup.ext; date.ajutor_permis_extern_id = aj.ext }
      await api.salveazaSetari(client, proiect.id, !!setari, date); if (montat.current && activ()) await onSalvat() } catch (e) { if (montat.current && activ()) onEroare(e) } })
  const seteaza = tip => onRuleaza(async () => { try { await api.seteazaContor(client, proiect.id, tip, Number(contor[tip])); if (montat.current && activ()) await onSalvat() } catch (e) { if (montat.current && activ()) onEroare(e) } })
  const alese = new Set([decodRol(v.supraveghetor).ext, decodRol(v.ajutor).ext].filter(Boolean))   // persoana deja aleasă rămâne în listă chiar dacă filtrul ar ascunde-o
  const externVizibili = externi.filter(x => alese.has(x.id) || !doarContract || (firmeContract && firmeContract.has(api.normalizeazaFirma(x.firma))))
  const grupe = [...externVizibili.reduce((m, x) => m.set(x.firma || 'fără firmă', [...(m.get(x.firma || 'fără firmă') || []), x]), new Map())]
  const optiuniRol = (
    <>
      <option value="">— (linie)</option>
      <optgroup label="Angajați">{angajati.map(a => <option key={'e' + a.id} value={'e:' + a.id}>{a.name}</option>)}</optgroup>
      {coloanaExtern && grupe.map(([firma, lista]) => <optgroup key={firma} label={'Personal extern — ' + firma}>{lista.map(x => <option key={'x' + x.id} value={'x:' + x.id}>{x.nume}{x.functie ? ' — ' + x.functie : ''}{x.activ === false ? ' (inactiv)' : ''}</option>)}</optgroup>)}
    </>
  )
  return (
    <div style={Sx.card} data-test="setari">
      <label><input type="checkbox" disabled={!!lucru} checked={v.instruiri_active} onChange={e => setV({ ...v, instruiri_active: e.target.checked })} data-test="activ" /> Instruiri zilnice pornite pe acest proiect</label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, marginTop: 8 }}>
        <label style={Sx.mic}>Supraveghetor șantier<select disabled={!!lucru} value={v.supraveghetor} onChange={e => setV({ ...v, supraveghetor: e.target.value })} style={{ ...Sx.inp, width: '100%' }} data-test="supraveghetor">{optiuniRol}</select></label>
        {coloanaAjutor && <label style={Sx.mic}>Permis foc: „ajutat de”<select disabled={!!lucru} value={v.ajutor} onChange={e => setV({ ...v, ajutor: e.target.value })} style={{ ...Sx.inp, width: '100%' }} data-test="ajutor">{optiuniRol}</select></label>}
        {coloanaExtern && <label style={{ ...Sx.mic, display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" disabled={!!lucru} checked={doarContract} onChange={e => comutaContract(e.target.checked)} data-test="doar-contract" /> doar firme cu contract activ pe acest șantier</label>}
        <label style={Sx.mic}>Cod Transgaz (subsol)<input disabled={!!lucru} value={v.cod_transgaz} onChange={e => setV({ ...v, cod_transgaz: e.target.value })} style={{ ...Sx.inp, width: '100%' }} placeholder="29-30-TGN-HSE-DOC-00001" data-test="cod" /></label>
        {coloanaNas && <label style={Sx.mic}>Folder NAS (în Proiecte_in_Executie; gol = fără copiere)<input disabled={!!lucru} value={v.folder_nas} onChange={e => setV({ ...v, folder_nas: e.target.value })} style={{ ...Sx.inp, width: '100%' }} placeholder="numele folderului proiectului" data-test="folder-nas" /></label>}
        <label style={Sx.mic}>ISU la care se anunță<input disabled={!!lucru} value={v.isu_text} onChange={e => setV({ ...v, isu_text: e.target.value })} style={{ ...Sx.inp, width: '100%' }} placeholder="ISU DR.TR.SEVERIN" data-test="isu" /></label>
      </div>
      <button style={{ ...Sx.inp, marginTop: 8 }} disabled={!!lucru} onClick={salveaza} data-test="salveaza-setari">Salvează setările</button>
      {isOwner && (
        <div style={{ marginTop: 10 }} data-test="contoare">
          <div style={Sx.mic}>Număr de pornire (owner): următorul număr de ordine. Curent: permis {setari?.nr_permis ?? 1}, PV {setari?.nr_pv ?? 1}. Se poate seta doar înainte de primul număr emis.</div>
          {[['permis_foc', 'Permis'], ['pv_instruire', 'PV']].map(([tip, nume]) => (
            <span key={tip} style={{ marginRight: 12 }}>{nume}: <input type="number" min="1" disabled={!!lucru} value={contor[tip]} onChange={e => setContor({ ...contor, [tip]: e.target.value })} style={{ ...Sx.inp, width: 80 }} data-test={'contor-' + tip} /> <button style={Sx.inp} onClick={() => seteaza(tip)} disabled={!contor[tip] || !!lucru}>Setează</button></span>
          ))}
        </div>
      )}
    </div>
  )
}
