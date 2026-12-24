// Legătura React ↔ motorul chat-ului (chatMotor.js): un motor pe utilizator logat, pornit la montare și oprit la demontare / schimbarea
// contului; starea se citește cu useSyncExternalStore (fără copii locale care să rămână în urmă).
import { useEffect, useState, useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase.js'
import { creeazaMotorChat, STARE_GOALA } from './chatMotor.js'

const faraAbonare = () => () => {}
const stareGoala = () => STARE_GOALA

export function useMotorChat(userId, { client = supabase, mediu } = {}) {
  const [motor, setMotor] = useState(null)
  useEffect(() => {
    if (!userId) { setMotor(null); return undefined }
    const m = creeazaMotorChat({ client, userId, mediu })
    m.porneste()
    setMotor(m)
    return () => { m.opreste(); setMotor(cur => (cur === m ? null : cur)) }
  }, [userId, client, mediu])
  const st = useSyncExternalStore(motor ? motor.aboneaza : faraAbonare, motor ? motor.stare : stareGoala)
  return { motor, st }
}

// cine are aplicația deschisă acum (prezență Realtime; doar informativ)
export function usePrezenta(userId, client = supabase) {
  const [online, setOnline] = useState(() => new Set())
  useEffect(() => {
    if (!userId || !client?.channel) return undefined
    let ch = null
    try {
      ch = client.channel('gazpet-online', { config: { presence: { key: userId } } })
      ch.on('presence', { event: 'sync' }, () => { try { setOnline(new Set(Object.keys(ch.presenceState()))) } catch { /* fără stare */ } })
        .subscribe(status => { try { if (status === 'SUBSCRIBED') ch.track({ online_din: new Date().toISOString() }) } catch { /* prezența e doar informativă */ } })
    } catch { /* fără prezență: nu e esențială */ }
    return () => { try { if (ch) client.removeChannel(ch) } catch { /* nimic */ } }
  }, [userId, client])
  return online
}
