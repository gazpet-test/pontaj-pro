// Administrativ → Contracte cu terți: avertisment la un contract NOU cu același număr ca un contract ACTIV existent.
// Nu blochează salvarea: utilizatorul vede contractul existent (denumire, dată) și confirmă sau renunță.
// Numărul se compară normalizat exact ca în Execuție (normNrContract: fără „nr.”, spații, diacritice, litere mici),
// ca „Nr. 686 / 2024” și „686/2024” să fie același contract.
// Fără client Supabase importat: citirea primește clientul ca parametru (testată cu un client fals).
import { normNrContract } from '../executieContractLegatura.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'

// Contractele active cu același număr normalizat (numărul gol nu se potrivește cu nimic)
export function contracteCuAcelasiNumar(numar, contracte) {
  const cheie = normNrContract(numar)
  if (!cheie) return []
  return (contracte || []).filter(c => c?.status === 'activ' && normNrContract(c.numar_contract) === cheie)
}

// 'YYYY-MM-DD…' → 'ZZ.LL.AAAA' din text (fără new Date: data nu se mută cu fusul orar)
const dataRo = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? ''))
  return m ? `${m[3]}.${m[2]}.${m[1]}` : 'fără dată de semnare'
}

const MAX_AFISATE = 5

// Textul avertismentului (dialogul de confirmare)
export function mesajDuplicat(numar, potriviri) {
  const randuri = potriviri.slice(0, MAX_AFISATE).map(c =>
    `• ${c.numar_contract || '—'} · ${c.denumire || '(fără denumire)'} · ${dataRo(c.data_semnare)}`)
  if (potriviri.length > MAX_AFISATE) randuri.push(`• … și încă ${potriviri.length - MAX_AFISATE}`)
  const cate = potriviri.length === 1 ? 'un contract activ' : `${potriviri.length} contracte active`
  return `⚠ Există deja ${cate} cu numărul „${String(numar).trim()}”:\n\n${randuri.join('\n')}\n\n` +
    'Salvezi totuși contractul nou? (OK = salvează, Cancel = mă întorc la formular)'
}

export const MESAJ_VERIFICARE_ESUATA =
  'Nu am putut verifica dacă există deja un contract activ cu acest număr.\n\n' +
  'Salvezi totuși contractul nou? (OK = salvează, Cancel = mă întorc la formular)'

// Citește TOATE contractele active cu număr (keyset pe id, peste plafonul de 1000 al serverului) și le compară.
// Rezultat: { potriviri } sau { eroare } — o citire eșuată NU înseamnă „niciun duplicat”.
export async function cautaContracteCuAcelasiNumar(client, numar, esteValid = () => true) {
  if (!normNrContract(numar)) return { potriviri: [] }
  try {
    const active = await paginareKeyset((ultim, pas) => {
      if (!esteValid()) throw Object.assign(new Error('verificare abandonată'), { abandonat: true })   // formularul închis: nu mai citim
      let q = client.from('contracte_terti')
        .select('id, numar_contract, denumire, data_semnare, status')
        .eq('status', 'activ')
        .not('numar_contract', 'is', null)
      if (ultim != null) q = q.gt('id', ultim)
      // un răspuns fără eroare dar și fără listă NU e „pagina goală”: e citire invalidă → verificare eșuată (L18)
      return q.order('id', { ascending: true }).limit(pas).then(r => {
        if (!r?.error && !Array.isArray(r?.data)) throw new Error('răspuns invalid de la server')
        return r
      })
    })
    return { potriviri: contracteCuAcelasiNumar(numar, active) }
  } catch (e) {
    if (e?.abandonat) return { abandonat: true }
    return { eroare: e?.message || String(e) }
  }
}

// Pasul dinaintea salvării unui contract nou: true = continuă salvarea, false = utilizatorul a renunțat.
// confirma = window.confirm (sau o funcție falsă în teste).
// esteValid() = formularul e încă deschis și neschimbat: altfel nu se mai întreabă nimic și nu se salvează (false).
export async function confirmaNrContractNou(client, numar, confirma, esteValid = () => true) {
  const rez = await cautaContracteCuAcelasiNumar(client, numar, esteValid)
  if (rez.abandonat || !esteValid()) return false
  if (rez.eroare) return !!confirma(MESAJ_VERIFICARE_ESUATA)
  if (!rez.potriviri.length) return true
  return !!confirma(mesajDuplicat(numar, rez.potriviri))
}
