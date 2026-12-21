// HR → 🖋️ Semnături → „📱 Invitații pe telefon” (21.12.2026): fiecare angajat primește prin SMS un link PERSONAL (7 zile) spre pagina de semnat;
// semnătura primită apare aici „De verificat” și o aprobă / respinge HR-ul, cu imaginea în față.
// Trimiterea: previzualizare → lotul SMS (ciornă, lista fixată) → „Aprobă și trimite” (regulile modulului SMS: nivel, plafoane, opt-out, comutator).
// Tokenul NU trece prin acest ecran: îl generează BD-ul în momentul trimiterii fiecărui SMS (migrarea 20270308a, edge sms-trimite).
// L24: fiecare încărcare / acțiune are token de generație; rezultatul vechi nu suprascrie unul nou. L05: o trimitere cu răspuns pierdut = „necunoscut”,
// fără reîncercare automată (se verifică lotul în pagina SMS).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { creeazaApi } from './semnaturiInvitatiiApi.js'
import {
  STARI, FILTRE, FILTRU_IMPLICIT, filtreaza, numarPeStari, motivNebifabil, poateFiBifat, deRetrimis,
  textAfisat, rezumatPrevizualizare, rezumatTrimitere, mesajEroare,
} from './semnaturiInvitatiiLogica.js'

const G = {
  bg: '#0D1117', surface: '#161B22', text: '#E6EDF3', muted: '#8B949E', border: '#30363D', border2: '#21262D',
  green: '#2EA043', red: '#F85149', yellow: '#D29922', blue: '#1F6FEB', hr: '#EC6CB9',
}
const S = {
  card: { background: G.surface, borderRadius: 12, border: `1px solid ${G.border}` },
  btnP: { padding: '9px 16px', background: G.hr, color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600 },
  btnS: { padding: '8px 14px', background: G.surface, color: G.text, border: `1px solid ${G.border}`, borderRadius: 8, cursor: 'pointer', fontSize: 13 },
  input: { background: G.bg, border: `1px solid ${G.border}`, borderRadius: 8, padding: '8px 12px', color: G.text, fontSize: 12, outline: 'none' },
  th: { padding: '9px 10px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: G.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  td: { padding: '8px 10px', verticalAlign: 'middle', fontSize: 13 },
  fundal: { position: 'fixed', inset: 0, background: '#000a', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 },
  modal: { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 20, width: 'min(620px, 100%)', maxHeight: '90vh', overflowY: 'auto', color: G.text },
}
const fmt = v => (v ? new Date(v).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')
const Eticheta = ({ stare }) => {
  const s = STARI[stare]
  return <span title={s.descriere} style={{ display: 'inline-block', padding: '2px 9px', borderRadius: 6, fontSize: 11, fontWeight: 700, background: s.culoare + '22', color: s.culoare }}>{s.eticheta}</span>
}
const Eroare = ({ children }) => children ? <div role="alert" data-test="eroare" style={{ marginTop: 10, padding: '9px 12px', borderRadius: 8, background: '#3F1A1F', color: G.red, fontSize: 13 }}>{children}</div> : null

// ── fereastra de trimitere: previzualizare → lot (lista fixată) → rezultat ──
function ModalTrimitere({ api, ids, onClose, onSchimbat }) {
  const [pas, setPas] = useState('previzualizare')   // previzualizare | lot | rezultat
  const [lucru, setLucru] = useState(true)
  const [eroare, setEroare] = useState('')
  const [prev, setPrev] = useState(null)
  const [lot, setLot] = useState(null)
  const [rez, setRez] = useState(null)
  const [reluat, setReluat] = useState(false)
  // cheia intenției (L04): UNA pe fereastră = o trimitere deliberată; „Creează lotul” reîncercat după un răspuns pierdut o refolosește → același lot
  const [cheie] = useState(() => crypto.randomUUID())
  const viu = useRef(true)
  // „viu” se armează în efect (nu doar la creare): StrictMode demontează și remontează o dată
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  const sigur = f => (...a) => { if (viu.current) f(...a) }

  useEffect(() => {
    api.previzualizeaza(ids).then(sigur(p => setPrev(p)), sigur(e => setEroare(mesajEroare(e)))).finally(sigur(() => setLucru(false)))
  }, [api, ids])   // eslint-disable-line react-hooks/exhaustive-deps

  // garda SINCRONĂ la dublu-click (starea React se aplică abia la rerandare): o singură acțiune în zbor
  const ocupat = useRef(false)
  const creeaza = async () => {
    if (ocupat.current) return
    ocupat.current = true
    setLucru(true); setEroare('')
    try {
      // o creare cu răspuns pierdut, reîncercată, întoarce ACELAȘI lot (aceeași cheie); o fereastră nouă = intenție nouă, refuzată de BD
      // dacă omul are deja un SMS în coadă / în trimitere / neconfirmat
      const c = await api.creeazaLot(ids, cheie)
      onSchimbat()
      const d = await api.destinatariLot(c.lot_id)
      if (!viu.current) return
      setReluat(c.reluat === true); setLot(d); setPas('lot')
    } catch (e) { if (viu.current) setEroare(mesajEroare(e)) } finally { ocupat.current = false; if (viu.current) setLucru(false) }
  }
  const aprobaSiTrimite = async () => {
    if (ocupat.current) return
    ocupat.current = true
    setLucru(true); setEroare('')
    try {
      try {
        await api.aprobaLot(lot.lot_id, lot.versiune)
        onSchimbat()
      } catch (e) { if (viu.current) setEroare(mesajEroare(e)); return }
      try {
        const r = await api.trimiteLot(lot.lot_id)
        if (viu.current) { setRez({ sigur: true, ...rezumatTrimitere(r) }); setPas('rezultat') }
      } catch (e) {
        // L05: răspuns pierdut după pornire = NECUNOSCUT (unele SMS-uri pot fi plecat); fără reîncercare automată
        if (viu.current) { setRez({ sigur: false, detaliu: mesajEroare(e) }); setPas('rezultat') }
      }
      onSchimbat()
    } finally { ocupat.current = false; if (viu.current) setLucru(false) }
  }

  return (
    <div style={S.fundal} onClick={() => { if (!lucru) onClose() }}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Trimite invitații prin SMS">
        <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 10 }}>📱 Invitații de semnătură prin SMS</div>
        {pas === 'previzualizare' && (
          <>
            {lucru && !prev && <div style={{ color: G.muted, fontSize: 13 }}>⏳ Se pregătește previzualizarea…</div>}
            {prev && (
              <>
                <div style={{ fontSize: 12, color: G.muted, marginBottom: 4 }}>Textul SMS-ului (fiecare primește linkul LUI, valabil 7 zile):</div>
                <div style={{ background: G.bg, border: `1px solid ${G.border2}`, borderRadius: 8, padding: 10, fontSize: 13, marginBottom: 10 }}>{textAfisat(prev.text_final)}</div>
                <ul style={{ margin: '0 0 10px 18px', padding: 0, fontSize: 13, lineHeight: 1.6 }}>
                  {rezumatPrevizualizare(prev).map(l => <li key={l}>{l}</li>)}
                </ul>
                <div style={{ fontSize: 12, color: G.muted }}>Pasul următor creează lotul SMS (încă nu pleacă nimic) și îți arată lista exactă.</div>
              </>
            )}
            <Eroare>{eroare}</Eroare>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" style={S.btnS} onClick={onClose} disabled={lucru}>Renunță</button>
              <button type="button" style={{ ...S.btnP, opacity: lucru || !prev ? 0.5 : 1 }} onClick={creeaza} disabled={lucru || !prev} data-test="creeaza-lot">Creează lotul</button>
            </div>
          </>
        )}
        {pas === 'lot' && lot && (
          <>
            <div style={{ fontSize: 13, marginBottom: 8 }}>
              {reluat ? 'Lotul fusese deja creat la încercarea anterioară (nu s-a creat altul). ' : 'Lotul e creat (ciornă). '}Lista exactă a celor care primesc SMS-ul:
            </div>
            <div style={{ maxHeight: 260, overflowY: 'auto', border: `1px solid ${G.border2}`, borderRadius: 8, marginBottom: 10 }}>
              {(lot.destinatari || []).map(d => (
                <div key={d.mesaj_id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderBottom: `1px solid ${G.border2}`, fontSize: 13 }}>
                  <span>{d.nume}</span><span style={{ color: G.muted }}>{d.telefon_mascat}</span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 12, color: G.muted }}>
              „Aprobă și trimite” pornește trimiterea acum. „Închide” lasă lotul în ciornă în pagina SMS (acolo se poate aproba mai târziu sau anula).
            </div>
            <Eroare>{eroare}</Eroare>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14, flexWrap: 'wrap' }}>
              <button type="button" style={S.btnS} onClick={onClose} disabled={lucru}>Închide (lotul rămâne în pagina SMS)</button>
              <button type="button" style={{ ...S.btnP, background: G.green, opacity: lucru ? 0.5 : 1 }} onClick={aprobaSiTrimite} disabled={lucru} data-test="aproba-trimite">
                {lucru ? 'Se trimite…' : `Aprobă și trimite (${lot.nr_destinatari})`}
              </button>
            </div>
          </>
        )}
        {pas === 'rezultat' && rez && (
          <div data-test="rezultat">
            {rez.sigur ? (
              <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                <div>✅ Trimise: <b>{rez.trimise}</b></div>
                {rez.esuate > 0 && <div style={{ color: G.red }}>✕ Eșuate: <b>{rez.esuate}</b> (apar „SMS netrimis”; se pot retrimite)</div>}
                {rez.necunoscute > 0 && <div style={{ color: G.yellow }}>? Fără confirmare: <b>{rez.necunoscute}</b> (nu le retrimite până nu verifici în pagina SMS)</div>}
                <div style={{ color: G.muted }}>Stare: {rez.motiv}</div>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: G.yellow, lineHeight: 1.6 }}>
                Nu am primit răspuns de la trimitere, deci NU știm dacă SMS-urile au plecat. Nu retrimite acum: verifică lotul în pagina SMS.
                <div style={{ color: G.muted, marginTop: 6 }}>{rez.detaliu}</div>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
              <button type="button" style={S.btnP} onClick={onClose}>Închide</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ── verificarea unei semnături primite: imaginea + Aprobă / Respinge ──
function ModalVerificare({ api, rand, onClose, onSchimbat }) {
  const [url, setUrl] = useState(null)
  const [eroare, setEroare] = useState('')
  const [lucru, setLucru] = useState(false)
  // r2 (Jakarinos P2-3): aprobarea / respingerea abia după ce imaginea s-a ÎNCĂRCAT efectiv (onLoad), nu doar după ce există URL-ul;
  // eșecul încărcării = eroare vizibilă, butoanele rămân oprite (verificarea vizuală e chiar decizia)
  const [imagineVazuta, setImagineVazuta] = useState(false)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  useEffect(() => {
    setUrl(null); setImagineVazuta(false)
    api.urlSemnatura(rand.asteptare.cale).then(u => { if (viu.current) setUrl(u) }, e => { if (viu.current) setEroare(mesajEroare(e)) })
  }, [api, rand.asteptare.cale])
  const ocupat = useRef(false)
  const decide = async aproba => {
    if (ocupat.current || !imagineVazuta) return
    ocupat.current = true
    setLucru(true); setEroare('')
    try {
      // confirmarea e legată de rândul EXACT previzualizat (BD-ul refuză dacă între timp a venit alta semnătură)
      await (aproba ? api.confirma(rand.asteptare.id) : api.respinge(rand.asteptare.id))
      onSchimbat(); onClose()
    } catch (e) { if (viu.current) setEroare(mesajEroare(e)) } finally { ocupat.current = false; if (viu.current) setLucru(false) }
  }
  return (
    <div style={S.fundal} onClick={() => { if (!lucru) onClose() }}>
      <div style={S.modal} onClick={e => e.stopPropagation()} role="dialog" aria-label="Verifică semnătura">
        <div style={{ fontSize: 16, fontWeight: 800 }}>🖋️ {rand.nume}</div>
        <div style={{ fontSize: 12, color: G.muted, marginBottom: 10 }}>Semnată pe telefon la {fmt(rand.asteptare.la)}. Verifică dacă e o semnătură reală și lizibilă.</div>
        <div style={{ background: '#fff', borderRadius: 8, padding: 10, minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {url && (
            <img src={url} alt={`Semnătura lui ${rand.nume}`} style={{ maxWidth: '100%', maxHeight: 220, display: imagineVazuta ? 'block' : 'none' }}
              onLoad={() => { if (viu.current) setImagineVazuta(true) }}
              onError={() => { if (viu.current) { setImagineVazuta(false); setEroare('Imaginea semnăturii nu s-a putut încărca. Nu o aproba fără s-o vezi; încearcă din nou mai târziu.') } }} />
          )}
          {!imagineVazuta && !eroare && <span style={{ color: '#666', fontSize: 13 }}>⏳ Se încarcă imaginea…</span>}
        </div>
        {rand.activa_din_link === false && rand.stare === 'asteptare' && (
          <div style={{ fontSize: 12, color: G.muted, marginTop: 8 }}>La aprobare, semnătura nouă devine cea activă (o eventuală semnătură veche se dezactivează).</div>
        )}
        <Eroare>{eroare}</Eroare>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" style={S.btnS} onClick={onClose} disabled={lucru}>Închide</button>
          <button type="button" style={{ ...S.btnS, color: G.red, borderColor: G.red }} onClick={() => decide(false)} disabled={lucru || !imagineVazuta} data-test="respinge-semnatura">Respinge</button>
          <button type="button" style={{ ...S.btnP, background: G.green, opacity: lucru || !imagineVazuta ? 0.5 : 1 }} onClick={() => decide(true)} disabled={lucru || !imagineVazuta} data-test="aproba-semnatura">Aprobă</button>
        </div>
      </div>
    </div>
  )
}

export default function SemnaturiInvitatiiPanel({ client = supabase }) {
  const api = useMemo(() => creeazaApi(client), [client])
  const [randuri, setRanduri] = useState(null)
  const [eroare, setEroare] = useState('')
  const [incarcare, setIncarcare] = useState(true)
  const [filtru, setFiltru] = useState(FILTRU_IMPLICIT)
  const [cautare, setCautare] = useState('')
  const [bifati, setBifati] = useState(() => new Set())
  const [trimitere, setTrimitere] = useState(null)   // lista de id-uri pentru fereastra de trimitere
  const [verificare, setVerificare] = useState(null) // rândul de verificat
  const [reload, setReload] = useState(0)
  // nivelul SMS (r2, Jakarinos P2-4): null = fără acces SMS → nu poate crea lotul (BD-ul refuză oricum); eroare la citire = necunoscut (BD-ul decide)
  const [nivelSms, setNivelSms] = useState(undefined)
  const [nivelEroare, setNivelEroare] = useState(false)
  const gen = useRef(0)

  useEffect(() => {
    let activ = true
    // eroarea la citire NU înseamnă „fără acces” (butonul rămâne activ, BD-ul decide), dar se spune (L18)
    api.nivelSms().then(n => { if (activ) { setNivelEroare(false); setNivelSms(typeof n === 'string' ? n : null) } },
      () => { if (activ) { setNivelEroare(true); setNivelSms(undefined) } })
    return () => { activ = false }
  }, [api])
  const faraSms = nivelSms === null

  useEffect(() => {
    const g = ++gen.current
    setIncarcare(true); setEroare('')
    api.lista().then(r => {
      if (g !== gen.current) return
      setRanduri(r)
      // bifele rămân doar pe cei care se pot bifa încă (starea s-a putut schimba)
      setBifati(b => new Set([...b].filter(id => r.some(x => x.id === id && poateFiBifat(x)))))
    }, e => { if (g === gen.current) { setRanduri(null); setEroare(mesajEroare(e)) } })
      .finally(() => { if (g === gen.current) setIncarcare(false) })
  }, [api, reload])
  const reincarca = useCallback(() => setReload(x => x + 1), [])

  const vizibili = useMemo(() => (randuri ? filtreaza(randuri, filtru, cautare) : []), [randuri, filtru, cautare])
  const numere = useMemo(() => (randuri ? numarPeStari(randuri) : null), [randuri])
  const bifabiliVizibili = vizibili.filter(poateFiBifat)
  const totiBifati = bifabiliVizibili.length > 0 && bifabiliVizibili.every(r => bifati.has(r.id))
  const comuta = id => setBifati(b => { const n = new Set(b); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const comutaToti = () => setBifati(b => {
    const n = new Set(b)
    if (totiBifati) bifabiliVizibili.forEach(r => n.delete(r.id)); else bifabiliVizibili.forEach(r => n.add(r.id))
    return n
  })
  const deschideTrimitere = ids => { if (ids.length) setTrimitere([...ids].sort((a, b) => a - b)) }

  return (
    <div>
      <div style={{ ...S.card, padding: '12px 16px', marginBottom: 12, fontSize: 13, lineHeight: 1.55 }}>
        Fiecare om bifat primește un SMS cu un link <b>personal</b>, valabil 7 zile. Își desenează semnătura pe telefon, iar ea apare aici la <b>„De verificat”</b>;
        devine activă doar după ce o aprobi. Oamenii fără mobil valid în fișă nu pot fi bifați.
        {nivelEroare && <div data-test="nivel-eroare" style={{ marginTop: 6, color: G.yellow }}>Nu am putut verifica accesul tău în modulul SMS; se verifică la previzualizarea trimiterii.</div>}
        {faraSms && <div data-test="fara-sms" style={{ marginTop: 6, color: G.yellow }}>Contul tău nu are acces în modulul SMS: poți verifica și aproba semnăturile, dar trimiterea invitațiilor o face cineva cu acces SMS.</div>}
      </div>
      {numere && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {Object.keys(STARI).filter(k => numere[k] > 0).map(k => (
            <span key={k} style={{ ...S.card, padding: '6px 10px', fontSize: 12 }}><Eticheta stare={k} /> <b style={{ marginLeft: 4 }}>{numere[k]}</b></span>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        {FILTRE.map(f => (
          <button key={f.id} type="button" onClick={() => setFiltru(f.id)}
            style={{ ...S.btnS, fontSize: 12, fontWeight: 600, background: filtru === f.id ? G.hr : G.surface, color: filtru === f.id ? '#fff' : G.text, borderColor: filtru === f.id ? G.hr : G.border }}>
            {f.eticheta}
          </button>
        ))}
        <input style={{ ...S.input, minWidth: 200 }} placeholder="🔍 Caută angajat…" value={cautare} onChange={e => setCautare(e.target.value)} aria-label="Caută angajat" />
        <button type="button" style={S.btnS} onClick={reincarca} disabled={incarcare}>↻ Reîncarcă</button>
        <button type="button" style={{ ...S.btnP, marginLeft: 'auto', opacity: bifati.size && !faraSms ? 1 : 0.5 }} disabled={!bifati.size || faraSms} onClick={() => deschideTrimitere([...bifati])} data-test="trimite"
          title={faraSms ? 'Trimiterea SMS cere acces în modulul SMS (nivel utilizator).' : ''}>
          📱 Trimite invitații prin SMS ({bifati.size})
        </button>
      </div>
      <Eroare>{eroare}</Eroare>
      <div style={{ ...S.card, overflow: 'hidden', marginTop: eroare ? 10 : 0 }}>
        {incarcare && !randuri ? <div style={{ padding: 50, textAlign: 'center', color: G.muted, fontSize: 13 }}>⏳ Se încarcă…</div>
          : !randuri ? <div style={{ padding: 50, textAlign: 'center', color: G.muted, fontSize: 13 }}>Lista nu s-a putut încărca.</div>
          : vizibili.length === 0 ? <div style={{ padding: 50, textAlign: 'center', color: G.muted, fontSize: 13 }}>Niciun angajat în filtrul curent.</div>
          : (
            <div style={{ maxHeight: '60vh', overflowY: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead style={{ position: 'sticky', top: 0, background: G.surface, zIndex: 1 }}>
                  <tr style={{ borderBottom: `1px solid ${G.border}` }}>
                    <th style={{ ...S.th, width: 36 }}><input type="checkbox" checked={totiBifati} onChange={comutaToti} disabled={!bifabiliVizibili.length} aria-label="Bifează toți cei vizibili" /></th>
                    <th style={S.th}>Angajat</th>
                    <th style={S.th}>Telefon</th>
                    <th style={S.th}>Stare</th>
                    <th style={S.th}>Detalii</th>
                    <th style={{ ...S.th, textAlign: 'right' }}>Acțiuni</th>
                  </tr>
                </thead>
                <tbody>
                  {vizibili.map(r => {
                    const motiv = motivNebifabil(r)
                    return (
                      <tr key={r.id} data-test={`rand-${r.id}`} style={{ borderBottom: `1px solid ${G.border2}` }}>
                        <td style={S.td}><input type="checkbox" data-test={`bifa-${r.id}`} checked={bifati.has(r.id)} disabled={!!motiv} title={motiv || ''} onChange={() => comuta(r.id)} aria-label={`Bifează ${r.nume}`} /></td>
                        <td style={S.td}><div style={{ fontWeight: 600 }}>{r.nume}</div><div style={{ fontSize: 11, color: G.muted }}>{r.departament || ''}</div></td>
                        <td style={{ ...S.td, color: r.mobil && !r.optout ? G.text : G.red, fontSize: 12 }}>{r.mobil ? r.telefon_mascat : 'fără mobil'}{r.optout ? ' (blocat la SMS)' : ''}</td>
                        <td style={S.td}><Eticheta stare={r.stare} /></td>
                        <td style={{ ...S.td, fontSize: 11, color: G.muted }}>
                          {r.stare === 'asteptare' && `semnată ${fmt(r.asteptare.la)}`}
                          {r.stare === 'invitat' && r.invitatie && `valabil până ${fmt(r.invitatie.expira_la)}`}
                          {r.stare === 'expirat' && r.invitatie && `expirat ${fmt(r.invitatie.expira_la)}`}
                          {/* detaliul ultimului mesaj doar dacă el e chiar cel din coadă (un mesaj mai vechi poate fi cel blocant) */}
                          {r.stare === 'sms_in_coada' && r.sms?.stare === 'in_coada' && `lot SMS: ${r.sms.lot_stare}`}
                        </td>
                        <td style={{ ...S.td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {r.stare === 'asteptare' && <button type="button" style={{ ...S.btnP, padding: '6px 12px', fontSize: 12, background: G.yellow }} onClick={() => setVerificare(r)} data-test={`verifica-${r.id}`}>Verifică</button>}
                          {deRetrimis(r) && !faraSms && <button type="button" style={{ ...S.btnS, padding: '6px 12px', fontSize: 12 }} onClick={() => deschideTrimitere([r.id])} data-test={`retrimite-${r.id}`}>Retrimite</button>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
      </div>
      {trimitere && <ModalTrimitere api={api} ids={trimitere} onClose={() => { setTrimitere(null); reincarca() }} onSchimbat={reincarca} />}
      {verificare && <ModalVerificare api={api} rand={verificare} onClose={() => setVerificare(null)} onSchimbat={reincarca} />}
    </div>
  )
}
