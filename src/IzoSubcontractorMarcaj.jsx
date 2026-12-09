import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'

export default function IzoSubcontractorMarcaj({ marcaj, onChanged }) {
  const [motiv, setMotiv] = useState(null), [mesaj, setMesaj] = useState(''), [busy, setBusy] = useState(false)
  const gen = useRef(0), pending = useRef(false)
  useEffect(() => { gen.current++; setMotiv(null); setMesaj(''); return () => { gen.current++ } }, [marcaj.id, marcaj.versiune])
  async function retrage(e) {
    e.stopPropagation()
    if (pending.current) return
    pending.current = true; setBusy(true); const token = gen.current
    try {
      const { error } = await supabase.rpc('fn_sud_subcontr_retrage', { p_id:marcaj.id, p_versiune:marcaj.versiune, p_motiv:motiv })
      if (token !== gen.current) return
      if (error) setMesaj('Retragerea nu este confirmată: ' + error.message)
      else { setMotiv(null); onChanged() }
    } catch { if (token === gen.current) setMesaj('Retragere cu rezultat necunoscut; reîncarcă lista înainte de reluare.') }
    finally { if (token === gen.current) { pending.current = false; setBusy(false) } }
  }
  return <div onClick={e => e.stopPropagation()}>
    <strong style={{ color:'#2EA043' }}>Subcontractor · PDF aprobat · {marcaj.subcontractor}</strong>
    {motiv === null ? <button onClick={() => setMotiv('')}>Retrage marcajul</button> : <>
      <input aria-label="Motiv retragere marcaj" value={motiv} disabled={busy} onChange={e => setMotiv(e.target.value)} />
      <button disabled={busy || motiv.trim().length < 3} onClick={retrage}>Confirmă retragerea</button>
      <button disabled={busy} onClick={() => setMotiv(null)}>Renunță</button>
    </>}
    {mesaj && <><span role="status">{mesaj}</span><button disabled={busy} onClick={onChanged}>Reîncarcă marcajul</button></>}
  </div>
}
