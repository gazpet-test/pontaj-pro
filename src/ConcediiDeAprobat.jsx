// ═══════════════════════════════════════════════════════════════════════════
// ConcediiDeAprobat.jsx — tabul „Concedii de aprobat” al managerului de proiect (spec 4.1, F1b; RPC-urile 20270305a).
// FĂRĂ drept nou: nicio cheie de modul, nimic în user_module_access. Apare doar dacă serverul spune că utilizatorul e aprobator desemnat
// (fn_concediu_mp_este_aprobator); lista vine din fn_concediu_mp_lista (DOAR cererile atribuite lui, coloane explicite), decizia prin
// fn_concediu_mp_decide cu starea și versiunea văzute (CAS). Un om din HR nu decide aici (serverul îl trimite pe calea HR).
// Montat în ERP (ruta /concedii-aprobare, cartea de pe pagina principală) și în aplicația mobilă /m.
// L01 / L03: la conflict (cererea s-a schimbat, a fost reasignată) lista se reîncarcă și ecranul spune ce s-a schimbat.
// L05: rezultat necunoscut (rețea) = reîncarci și verifici, nu repeți orb. L18: eroarea de citire se arată. L23: toate paginile.
// L24: generația încărcării; nimic după demontare.
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useRef, useState } from 'react'
import { G, S, culoare } from './portal/portalStil.js'
import { STARI_CONCEDIU, fmtZi, toatePaginile } from './portal/portalLogica.js'
import { mesajConcedii, rezultatActiune, descrieSchimbare } from './concediiHr.js'

const MOTIVE_RUTARE = {
  mp_din_pontaj: 'pontat azi pe un șantier al tău', mp_ultimul_pontaj: 'ultimul pontaj pe un șantier al tău', hr_reasignat: 'atribuită de HR',
}
const apel = async (p) => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA'), status: 0 } } }

export default function ConcediiDeAprobat({ client, mobil = false, onBack }) {
  const [lista, setLista] = useState({ stare: 'incarcare', randuri: [] })
  const [busy, setBusy] = useState(null)
  const [mesaj, setMesaj] = useState(null)
  const [respins, setRespins] = useState(null)       // { cerere, motiv } — formularul de respingere deschis
  const [istoric, setIstoric] = useState(false)
  const gen = useRef(0)
  const viuRef = useRef(true)
  useEffect(() => { viuRef.current = true; return () => { viuRef.current = false; gen.current++ } }, [])

  // întoarce lista nouă (sau null dacă încărcarea a fost abandonată / a eșuat), ca o decizie pierdută să poată spune ce s-a schimbat
  const incarca = useCallback(async () => {
    const g = ++gen.current
    const viu = () => viuRef.current && g === gen.current
    setLista(l => ({ stare: 'incarcare', randuri: l.randuri }))
    try {
      const r = await toatePaginile((dupa, lim) => apel(client.rpc('fn_concediu_mp_lista', { p_dupa_id: dupa, p_limita: lim })), viu)
      if (r === null || !viu()) return null
      setLista({ stare: 'ok', randuri: r })
      return r
    } catch (e) { if (viu()) setLista({ stare: 'eroare', randuri: [], eroare: mesajConcedii(e) }); return null }
  }, [client])
  useEffect(() => { incarca() }, [incarca])

  const decide = async (c, decizie, motiv) => {
    if (busy) return
    setBusy(c.id); setMesaj(null)
    const res = await apel(client.rpc('fn_concediu_mp_decide', {
      p_cerere: c.id, p_decizie: decizie, p_motiv: motiv || null, p_stare_asteptata: c.stare, p_versiune_asteptata: c.versiune,
    }))
    if (!viuRef.current) return
    const r = rezultatActiune(res)
    if (r === 'ok') {
      setRespins(null)
      setMesaj({ tip: 'ok', text: decizie === 'aproba' ? 'Cererea a fost aprobată și a trecut la HR.' : 'Cererea a fost respinsă.' })
      incarca()
    } else if (r === 'refuz' && res.error?.message === 'CONCEDIU_MOTIV') {
      setMesaj({ tip: 'eroare', text: mesajConcedii(res.error) })          // motivul lipsă: formularul rămâne deschis
    } else {
      // conflict, refuz (ex. 42501 după o reasignare: cererea nu mai e a lui; nimic scris) sau rezultat necunoscut: lista se reîncarcă și
      // mesajul spune ce s-a schimbat la cererea respectivă (undefined = reîncărcarea a eșuat; null = cererea nu mai e în listă)
      setRespins(null)
      const noua = await incarca()
      if (!viuRef.current) return
      const dupa = noua ? (noua.find(x => x.id === c.id) ?? null) : undefined
      setMesaj({ tip: 'eroare', text: (r === 'necunoscut' ? mesajConcedii({ message: 'RETEA' }) : mesajConcedii(res.error))
        + (dupa === undefined ? '' : ' ' + descrieSchimbare(c, dupa)) })
    }
    setBusy(null)
  }

  const deDecis = lista.randuri.filter(c => c.stare === 'depusa')
  const altele = lista.randuri.filter(c => c.stare !== 'depusa')
  const card = mobil ? S.card : { ...S.card, maxWidth: 760 }
  return (
    <div style={mobil ? {} : { padding: 20, color: G.text }}>
      {onBack && <button onClick={onBack} style={S.inapoi}>← Înapoi</button>}
      <div style={{ fontSize: 22, fontWeight: 800, color: G.text, marginBottom: 6 }}>🌴 Concedii de aprobat</div>
      <div style={{ fontSize: 13, color: G.muted, marginBottom: 12 }}>Cererile de concediu ale oamenilor de pe șantierele tale. După aprobarea ta, cererea merge la HR.</div>
      {mesaj && <div style={mesaj.tip === 'eroare' ? S.eroare : S.info}>{mesaj.text}</div>}
      {lista.stare === 'eroare' && <div style={S.eroare}>{lista.eroare} <button onClick={incarca} style={{ ...S.btnS, marginLeft: 8, padding: '4px 10px' }}>Reîncearcă</button></div>}
      {lista.stare === 'incarcare' && lista.randuri.length === 0 && <div style={{ color: G.dim }}>Se încarcă…</div>}
      {lista.stare === 'ok' && deDecis.length === 0 && <div style={{ color: G.dim, marginBottom: 12 }}>Nicio cerere de decis acum.</div>}
      {lista.stare !== 'eroare' && deDecis.map(c => (
        <div key={c.id} style={card}>
          <div style={{ color: G.text, fontWeight: 800, fontSize: 16 }}>{c.angajat_nume}</div>
          <div style={{ color: G.text, marginTop: 4 }}>{fmtZi(c.data_start)} – {fmtZi(c.data_sfarsit)} · <b>{c.nr_zile_lucratoare} zile lucrătoare</b></div>
          <div style={{ color: G.muted, fontSize: 13, marginTop: 4 }}>Depusă {c.depusa_la ? new Date(c.depusa_la).toLocaleDateString('ro-RO') : '—'}{MOTIVE_RUTARE[c.motiv_rutare] ? ` · ${MOTIVE_RUTARE[c.motiv_rutare]}` : ''}</div>
          {respins?.cerere === c.id ? (
            <div style={{ marginTop: 10 }}>
              <label style={S.label}>Motivul respingerii (îl vede angajatul)</label>
              <textarea rows={3} maxLength={500} value={respins.motiv} onChange={e => setRespins({ cerere: c.id, motiv: e.target.value })} style={{ ...S.input, resize: 'vertical' }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button disabled={busy != null || !respins.motiv.trim()} onClick={() => decide(c, 'respinge', respins.motiv.trim())}
                  style={{ ...S.btnS, color: G.red, borderColor: G.red + '66', flex: 1 }}>{busy === c.id ? 'Se trimite…' : 'Respinge'}</button>
                <button disabled={busy != null} onClick={() => setRespins(null)} style={{ ...S.btnS, flex: 1 }}>Renunț</button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button disabled={busy != null} onClick={() => decide(c, 'aproba', null)} style={{ ...S.btnP, background: G.green, flex: 2, padding: '12px 14px' }}>
                {busy === c.id ? 'Se trimite…' : '✅ Aprob'}</button>
              <button disabled={busy != null} onClick={() => setRespins({ cerere: c.id, motiv: '' })} style={{ ...S.btnS, color: G.red, borderColor: G.red + '66', flex: 1 }}>Resping</button>
            </div>
          )}
        </div>
      ))}
      {lista.stare === 'ok' && altele.length > 0 && (
        <button onClick={() => setIstoric(v => !v)} style={{ ...S.btnS, marginTop: 6, marginBottom: 10 }}>{istoric ? 'Ascunde istoricul' : `Istoric (${altele.length})`}</button>
      )}
      {istoric && altele.map(c => {
        const st = STARI_CONCEDIU[c.stare] || { label: c.stare, culoare: 'muted' }
        return (
          <div key={c.id} style={{ ...card, padding: 10 }}>
            <div style={{ color: G.text, fontWeight: 700 }}>{c.angajat_nume}</div>
            <div style={{ color: G.muted, fontSize: 13 }}>{fmtZi(c.data_start)} – {fmtZi(c.data_sfarsit)} · {c.nr_zile_lucratoare} z · <span style={{ color: culoare(st.culoare) }}>{st.label}</span></div>
            {c.motiv_respingere && <div style={{ color: G.red, fontSize: 13, whiteSpace: 'pre-wrap' }}>Motiv: {c.motiv_respingere}</div>}
          </div>
        )
      })}
    </div>
  )
}
