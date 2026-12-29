// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: pagina de alegere după „Partajare” din telefon (/chat/partajare?id=<id>; logica în chatPartajare.js).
// Arată ce se trimite (nume, mărime, miniatura pozelor, motivul pe rândul fișierelor care nu se pot trimite), un câmp de mesaj
// opțional (textul / linkul partajat, editabil), căutarea și lista conversațiilor (cele recente primele). Omul alege O conversație;
// confirmarea e apăsarea pe Trimite, niciodată trimitere automată. Trimiterea = căile existente ale motorului (trimiteText,
// trimiteImagine, trimiteDocument: validare, 25 MB, progres, reluare), apoi se deschide conversația. Renunță = depozitul se șterge.
// Trimite = întâi EXPEDIEREA scrisă în depozit (conversația, textul, cheile stabile), apoi motorul (chatPartajare.js: ruleazaExpediere);
// depozitul rămâne până la confirmarea serverului, iar o reîncărcare / închidere o reia cu aceleași chei (fără dublură). Dublu-clic,
// a doua filă, reîncărcarea după Trimite: expedierea există deja → „deja trimisă”, nimic nu pleacă a doua oară. Conversația o alege
// DOAR omul: nimic din adresă sau din conținutul partajat nu o preselectează.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef } from 'react'
import {
  citestePartajare, textPropus, clasificaFisier, partajareValabila, idPartajareValid, PARTAJARE_MAX_FISIERE,
  renuntaPartajare, ruleazaExpediere, expediereNoua,
} from './chatPartajare.js'
import { verificaContinut, formatMarime, iconitaDocument, extensieDin, numeCurat } from './chatDocumente.js'
import { verificaText, LUNGIME_MAXIMA, potrivesteCautarea, dubluriDirecte } from './chatLogica.js'
import { AvatarChat } from './ChatComponente.jsx'

const MESAJE_STARE = {
  'fara-sw': 'Partajarea nu a ajuns în aplicație. Deschide o dată Chat Gazpet (cu internet), apoi încearcă din nou din meniul Partajare.',
  spatiu: 'Ce ai partajat nu a încăput pe telefon. Încearcă din nou, cu mai puține fișiere.',
  citire: 'Ce ai partajat nu s-a putut citi. Încearcă din nou din meniul Partajare.',
  lipsa: 'Nu mai e nimic de trimis: partajarea a fost deja trimisă sau anulată, ori a trecut mai mult de o oră. Partajează din nou.',
  expirat: 'Nu mai e nimic de trimis: partajarea a fost deja trimisă sau anulată, ori a trecut mai mult de o oră. Partajează din nou.',
  incomplet: 'Partajarea nu a ajuns întreagă. Încearcă din nou din meniul Partajare.',
  eroare: 'Fișierele partajate nu s-au putut citi pe acest dispozitiv. Încearcă din nou din meniul Partajare.',
  cadru: 'Pagina aceasta nu se poate folosi în interiorul altui site.',
  deja: 'Ce ai partajat a fost deja trimis (din altă fereastră a aplicației). Nu se trimite a doua oară.',
  strain: 'Partajarea nu a venit din meniul Partajare al telefonului, așa că nu s-a păstrat nimic. Partajează din nou din aplicația în care e fișierul.',
  // fără Web Locks (chatPartajare.js: 'fara_lacat'): nimic scris, nimic trimis, nimic șters
  fara_lacat: 'Telefonul acesta nu poate trimite în siguranță ce ai partajat, pentru că browserul e prea vechi. Nu s-a trimis nimic. Actualizează Google Chrome (din Magazin Play), apoi partajează din nou.',
}

const inAltSite = () => { try { return window.top !== window.self } catch { return true } }

export default function PaginaPartajare({ motor, st, uid, T, cautare: search = '', onDeschide, onInapoi, mediu = {} }) {
  const caches = mediu.caches !== undefined ? mediu.caches : globalThis.caches
  const locks = mediu.locks !== undefined ? mediu.locks : undefined           // undefined = Web Locks ale browserului (chatPartajare.js)
  const params = new URLSearchParams(search)
  const id = String(params.get('id') || '').toLowerCase()
  const eroareSw = params.get('eroare')
  const [dep, setDep] = useState({ stare: 'incarca' })
  const [mesaj, setMesaj] = useState('')
  const [ales, setAles] = useState(null)
  const [cauta, setCauta] = useState('')
  const [motive, setMotive] = useState({})          // n -> motiv (conținutul verificat sau refuzul de la trimitere)
  const [lucreaza, setLucreaza] = useState(false)
  const [eroare, setEroare] = useState(null)
  const [dupa, setDupa] = useState(null)            // { chatId }: trimis, dar unele fișiere au fost refuzate
  const [miniaturi, setMiniaturi] = useState({})
  const blocat = useRef(false)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])

  // citirea depozitului (o dată pe id / cont); conținutul documentelor se verifică imediat, ca motivul să se vadă ÎNAINTE de Trimite
  useEffect(() => {
    let activ = true
    setMotive({}); setAles(null); setDupa(null); setEroare(null)
    if (inAltSite()) { setDep({ stare: 'cadru' }); return undefined }
    if (eroareSw) { setDep({ stare: Object.prototype.hasOwnProperty.call(MESAJE_STARE, eroareSw) ? eroareSw : 'citire' }); return undefined }
    if (!idPartajareValid(id)) { setDep({ stare: 'lipsa' }); return undefined }
    setDep({ stare: 'incarca' })
    citestePartajare(id, uid, { caches, acum: Date.now() }).then(async r => {
      if (!activ) return
      setDep(r)
      if (r.stare !== 'ok') return
      setMesaj(textPropus(r))
      for (const el of r.fisiere) {
        const c = clasificaFisier(el)
        if (!c.ok || c.fel !== 'document') continue
        const v = await verificaContinut(c.fisier, extensieDin(numeCurat(c.fisier.name)))
        if (!activ) return
        if (!v.ok) setMotive(m => ({ ...m, [el.n]: v.motiv }))
      }
    }, () => { if (activ) setDep({ stare: 'eroare' }) })
    return () => { activ = false }
  }, [id, uid, eroareSw]) // eslint-disable-line react-hooks/exhaustive-deps

  // colegi cu ACELAȘI nume în conversații în doi: lista nu are funcție / șantier, așa că sub nume apare adresa contului (din profile),
  // ca partajarea să nu plece la omul greșit; citită o singură dată, doar când există dubluri
  const [adrese, setAdrese] = useState({})
  const cheieDubluri = dubluriDirecte(st.chats).size > 0
  useEffect(() => {
    if (!cheieDubluri || !motor?.colegi) return undefined
    let activ = true
    motor.colegi().then(r => {
      if (!activ || !r?.ok) return
      const m = {}
      for (const c of r.colegi || []) if (c.email) m[c.id] = c.email
      setAdrese(m)
    }, () => {})
    return () => { activ = false }
  }, [cheieDubluri, motor])

  // documentele sunt disponibile? (ca la agrafă)
  useEffect(() => { if (motor && st.docSuport !== true) motor.verificaDocumente?.() }, [motor]) // eslint-disable-line react-hooks/exhaustive-deps

  // miniaturile pozelor (eliberate la plecare)
  useEffect(() => {
    if (dep.stare !== 'ok') return undefined
    const m = {}
    for (const el of dep.fisiere) {
      const c = clasificaFisier(el)
      if (c.ok && c.fel === 'poza') { try { m[el.n] = URL.createObjectURL(c.fisier) } catch { /* fără miniatură */ } }
    }
    setMiniaturi(m)
    return () => { for (const u of Object.values(m)) { try { URL.revokeObjectURL(u) } catch { /* nimic */ } } }
  }, [dep])

  const btn = { border: 'none', borderRadius: 10, padding: '10px 18px', fontSize: 14.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }
  const antet = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', paddingTop: 'calc(10px + env(safe-area-inset-top))', background: T.antet, borderBottom: `1px solid ${T.border}` }}>
      <div style={{ fontSize: 17, fontWeight: 800, flex: 1 }}>Trimite în Chat Gazpet</div>
    </div>
  )

  const numeChat = cid => st.chats.find(c => c.id === cid)?.name || ''
  if (dep.stare !== 'ok') {
    return (
      <div data-test="partajare" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, background: T.fundalConv, color: T.text }}>
        {antet}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 30, textAlign: 'center' }}>
          {dep.stare === 'incarca' ? <div role="status" style={{ color: T.muted }}>Se încarcă…</div> : dep.stare === 'trimisa' ? (
            // Trimite a fost deja apăsat (reîncărcare / altă filă): expedierea se reia singură, cu aceleași chei; aici nu se mai trimite nimic
            <>
              <div role="status" data-test="partajare-mesaj" style={{ fontSize: 15, maxWidth: 440, lineHeight: 1.5 }}>
                Ce ai partajat a fost trimis{numeChat(dep.chatId) ? ` în „${numeChat(dep.chatId)}”` : ''} (sau se trimite încă). Nu se trimite a doua oară.
              </div>
              <button type="button" onClick={() => onDeschide(dep.chatId)} style={{ ...btn, background: T.accent, color: T.accentText }}>Deschide conversația</button>
            </>
          ) : (
            <>
              <div role="alert" data-test="partajare-mesaj" style={{ fontSize: 15, maxWidth: 440, lineHeight: 1.5 }}>{MESAJE_STARE[dep.stare] || MESAJE_STARE.citire}</div>
              <button type="button" onClick={onInapoi} style={{ ...btn, background: T.accent, color: T.accentText }}>La conversații</button>
            </>
          )}
        </div>
      </div>
    )
  }

  const randuri = dep.fisiere.map(el => {
    const c = clasificaFisier(el, { docSuport: st.docSuport })
    return { el, c, motiv: motive[el.n] || (c.ok ? null : c.motiv) }
  })
  const deTrimis = randuri.filter(r => !r.motiv)
  // țintele: azi conversațiile din listă; persoanele (conversații în doi) se adaugă aici ca alt `tip`, fără să schimbe restul ecranului
  // conversațiile în doi poartă numele CELUILALT (chatMotor: aplicaDirecte); cele cu un coleg fără cont activ sunt doar de citit
  // (serverul refuză oricum scrierea) și nu se pot alege
  const toate = st.chats.map(c => ({ cheie: `chat-${c.id}`, tip: c.direct ? 'direct' : 'chat', id: c.id, nume: c.name || '', cand: new Date(c.last_message_at || c.created_at || 0).getTime() || 0, chat: c,
    blocat: c.direct === true && c.poate_scrie === false }))
  const dubluri = dubluriDirecte(st.chats)
  const tinte = toate.filter(x => potrivesteCautarea(x.nume, cauta)).sort((a, b) => b.cand - a.cand)
  const tinta = toate.find(x => x.cheie === ales && !x.blocat) || null
  const t = mesaj.trim()
  const peste = t.length > LUNGIME_MAXIMA
  const poateTrimite = !!tinta && !!motor && !lucreaza && !dupa && !peste && (!!t || deTrimis.length > 0)

  // Renunță: doar înainte de Trimite (o expediere deja scrisă, din altă filă, NU se șterge: „deja trimisă”)
  const renunta = async () => {
    if (blocat.current) return
    blocat.current = true
    const r = await renuntaPartajare(id, { caches, locks })
    if (!viu.current) return
    if (r === 'deja' || r === 'ocupat') { setDep({ stare: 'deja' }); return }
    if (r === 'fara_lacat') { setDep({ stare: 'fara_lacat' }); return }
    onInapoi()
  }
  const trimite = async () => {
    if (blocat.current || !poateTrimite) return
    const vt = t ? verificaText(t) : null
    if (vt && !vt.ok) { setEroare(vt.motiv); return }
    blocat.current = true                          // dublu-clic: al doilea apel se oprește aici (și lacătul / expedierea scrisă, între file)
    if (!partajareValabila(dep.creat, Date.now())) {
      const r = await renuntaPartajare(id, { caches, locks })
      if (viu.current) setDep({ stare: r === 'deja' || r === 'ocupat' ? 'deja' : r === 'fara_lacat' ? 'fara_lacat' : 'expirat' })
      return
    }
    setLucreaza(true); setEroare(null)
    const chatId = tinta.id
    let noua = null
    try { noua = await expediereNoua(id, { uid, chatId, text: t, fisiere: deTrimis.map(r => ({ n: r.el.n, fel: r.c.fel })) }) } catch { noua = null }
    if (!noua) {
      blocat.current = false
      if (viu.current) { setLucreaza(false); setEroare('Browserul acestui telefon nu poate pregăti trimiterea în siguranță. Actualizează Chrome și încearcă din nou.') }
      return
    }
    // întâi expedierea în depozit (o singură dată pe partajare), apoi motorul; până la confirmarea serverului depozitul rămâne și o
    // reîncărcare / închidere o reia cu aceleași chei. Așteptăm doar înscrierea în motor, nu trimiterea (merge și fără internet)
    const inscris = await new Promise(res => {
      ruleazaExpediere({ motor, uid, id, noua, caches, locks, laInscriere: x => res(x) }).then(rez => res({ rez }), () => res({ rez: 'eroare' }))
    })
    if (!viu.current) return
    if (inscris.rez) {                             // nimic înscris aici
      if (inscris.rez === 'deja' || inscris.rez === 'ocupat') { setDep({ stare: 'deja' }); return }
      if (inscris.rez === 'lipsa') { setDep({ stare: 'lipsa' }); return }
      if (inscris.rez === 'fara_lacat') { setDep({ stare: 'fara_lacat' }); return }   // nimic scris, nimic trimis; depozitul rămâne
      blocat.current = false
      setLucreaza(false); setEroare('Nu s-a putut trimite. Încearcă din nou.')
      return
    }
    if (!inscris.eroareText && !Object.keys(inscris.picate).length) { onDeschide(chatId); return }
    // unele n-au plecat: motivul rămâne pe rândul lor; restul sunt deja în conversație
    setMotive(m => ({ ...m, ...inscris.picate }))
    if (inscris.eroareText) setEroare(inscris.eroareText)
    setDupa({ chatId }); setLucreaza(false)
  }

  return (
    <div data-test="partajare" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, background: T.fundalLista, color: T.text }}>
      {antet}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {/* ─── ce se trimite ─── */}
        {randuri.length > 0 && (
          <div style={{ padding: '10px 14px 4px' }}>
            <div style={{ fontSize: 12.5, color: T.muted, fontWeight: 700, marginBottom: 6 }}>Ce trimiți</div>
            {randuri.map(({ el, c, motiv }) => (
              <div key={el.n} data-test="partajare-fisier" data-ok={motiv ? 'nu' : 'da'} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: `1px solid ${T.border}` }}>
                {miniaturi[el.n] ? <img src={miniaturi[el.n]} alt="" width={44} height={44} style={{ objectFit: 'cover', borderRadius: 6, flexShrink: 0 }} />
                  : <span aria-hidden="true" style={{ fontSize: 28, width: 44, textAlign: 'center', flexShrink: 0 }}>{c.fel === 'poza' ? '🖼️' : iconitaDocument(extensieDin(numeCurat(el.nume)))}</span>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div data-test="partajare-nume" style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{el.nume || 'fișier fără nume'}</div>
                  <div style={{ fontSize: 12, color: T.muted }}>{formatMarime(el.marime)}</div>
                  {motiv && <div role="alert" data-test="partajare-motiv" style={{ fontSize: 12.5, color: T.red }}>{motiv}</div>}
                </div>
              </div>
            ))}
            {dep.peste > 0 && <div style={{ fontSize: 12.5, color: T.yellow, marginTop: 6 }}>Se trimit cel mult {PARTAJARE_MAX_FISIERE} fișiere odată; celelalte {dep.peste} nu se trimit.</div>}
          </div>
        )}
        {/* ─── unde ─── */}
        <div style={{ padding: '10px 14px 4px' }}>
          <div style={{ fontSize: 12.5, color: T.muted, fontWeight: 700, marginBottom: 6 }}>Alege conversația</div>
          <input value={cauta} onChange={e => setCauta(e.target.value)} placeholder="🔍 Caută" aria-label="Caută conversația"
            style={{ width: '100%', boxSizing: 'border-box', background: T.caseta, border: `1px solid ${T.border}`, color: T.text, borderRadius: 10, padding: '9px 14px', fontSize: 14, fontFamily: 'inherit', outline: 'none' }} />
        </div>
        {st.chatsEroare && (
          <div role="alert" style={{ margin: '6px 14px', fontSize: 13, color: T.red }}>
            Lista conversațiilor nu s-a putut citi: {st.chatsEroare}{' '}
            <button type="button" onClick={() => motor?.incarcaChats()} style={{ background: 'transparent', border: `1px solid ${T.red}88`, color: T.red, borderRadius: 6, padding: '2px 8px', cursor: 'pointer', fontFamily: 'inherit' }}>Reîncearcă</button>
          </div>
        )}
        <div role="radiogroup" aria-label="Conversații">
          {!st.chatsIncarcat && !st.chatsEroare && <div style={{ padding: 16, color: T.muted, fontSize: 13 }}>Se încarcă…</div>}
          {st.chatsIncarcat && !tinte.length && <div style={{ padding: 16, color: T.muted, fontSize: 13 }}>{toate.length ? 'Nicio conversație nu se potrivește.' : 'Niciun chat încă.'}</div>}
          {tinte.map(x => {
            const sel = x.cheie === ales && !x.blocat
            return (
              <button key={x.cheie} type="button" role="radio" aria-checked={sel} data-tinta={x.cheie} disabled={lucreaza || !!dupa || x.blocat} onClick={() => setAles(x.cheie)}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '8px 14px', minHeight: 60, background: sel ? T.selectat : 'transparent', border: 'none',
                  borderLeft: `3px solid ${sel ? T.accent : 'transparent'}`, color: T.text, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
                <AvatarChat chat={x.chat} size={42} T={T} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 15, fontWeight: sel ? 800 : 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.nume}</span>
                  {x.tip === 'direct' && (
                    <span data-test="tinta-direct" style={{ display: 'block', fontSize: 12, color: x.blocat ? T.red : T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {x.blocat ? 'Cont inactiv: nu se mai poate trimite' : 'Conversație în doi'}
                      {dubluri.has(x.cheie) && <span data-test="tinta-dublura">{adrese[x.chat.celalalt] ? ` · ${adrese[x.chat.celalalt]}` : ' · atenție, mai mulți colegi cu acest nume'}</span>}
                    </span>
                  )}
                </span>
                {sel && <span aria-hidden="true" style={{ color: T.accent, fontWeight: 800 }}>✓</span>}
              </button>
            )
          })}
        </div>
      </div>
      {/* ─── mesajul + butoanele ─── */}
      <div style={{ padding: '8px 14px', paddingBottom: 'calc(8px + env(safe-area-inset-bottom))', borderTop: `1px solid ${T.border}`, background: T.antet }}>
        {(eroare || peste) && <div role="alert" style={{ color: T.red, fontSize: 12.5, marginBottom: 6 }}>{eroare || `Mesajul are ${t.length} caractere; se pot trimite cel mult ${LUNGIME_MAXIMA}.`}</div>}
        {dupa ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div role="status" style={{ flex: 1, fontSize: 13, color: T.muted }}>Restul a fost trimis. Ce are motiv mai sus nu s-a trimis.</div>
            <button type="button" onClick={() => onDeschide(dupa.chatId)} style={{ ...btn, background: T.accent, color: T.accentText }}>Deschide conversația</button>
          </div>
        ) : (
          <>
            <textarea value={mesaj} onChange={e => { setMesaj(e.target.value); setEroare(null) }} aria-label="Mesaj (opțional)" placeholder="Adaugă un mesaj (opțional)" rows={2} disabled={lucreaza}
              style={{ width: '100%', boxSizing: 'border-box', background: T.caseta, border: `1px solid ${T.border}`, color: T.text, borderRadius: 10, padding: '9px 12px', fontSize: 15,
                fontFamily: 'inherit', resize: 'none', outline: 'none', marginBottom: 8 }} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {tinta ? `În: ${tinta.nume}` : 'Alege o conversație'}
              </div>
              <button type="button" onClick={renunta} disabled={lucreaza} style={{ ...btn, background: 'transparent', color: T.text, border: `1px solid ${T.border2}` }}>Renunță</button>
              <button type="button" onClick={trimite} disabled={!poateTrimite} aria-label="Trimite"
                style={{ ...btn, background: poateTrimite ? T.accent : T.border, color: T.accentText, cursor: poateTrimite ? 'pointer' : 'default' }}>{lucreaza ? 'Se trimite…' : 'Trimite'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
