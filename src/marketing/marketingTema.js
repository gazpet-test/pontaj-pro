// Marketing — paleta (G) și stilurile comune (S), în două teme: întunecată (cum era) și luminoasă.
// Obiectele G și S rămân aceleași (le citește tot ecranul la randare); aplicaTema le rescrie valorile pe loc.
const TEME = {
  intunecata: {
    bg:'#0D1117', surface:'#161B22', card:'#1C2128', border:'#30363D', border2:'#21262D',
    text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', umbra:'#000a',
    accent:'#1877F2', green:'#3FB950', blue:'#58A6FF', orange:'#F0883E', yellow:'#E3B341', red:'#F85149', purple:'#A371F7', teal:'#2DD4BF',
  },
  luminoasa: {
    bg:'#F6F8FA', surface:'#FFFFFF', card:'#FFFFFF', border:'#D0D7DE', border2:'#D8DEE4',
    text:'#1F2328', muted:'#59636E', dim:'#6E7781', umbra:'#0003',
    accent:'#1877F2', green:'#1A7F37', blue:'#0969DA', orange:'#BC4C00', yellow:'#9A6700', red:'#CF222E', purple:'#8250DF', teal:'#0E7C70',
  },
}
export const NUME_TEME = Object.keys(TEME)
export const G = { ...TEME.intunecata }
export const S = {}
function refaStiluri() {
  Object.assign(S, {
    input: { boxSizing:'border-box', background:G.bg, border:`1px solid ${G.border2}`, borderRadius:6, padding:'6px 9px', color:G.text, fontSize:12.5, outline:'none', width:'100%', maxWidth:'100%' },
    btnP: { padding:'8px 16px', background:G.accent, color:'#fff', border:'none', borderRadius:7, cursor:'pointer', fontSize:13, fontWeight:700 },
    btnS: { padding:'7px 13px', background:G.surface, color:G.text, border:`1px solid ${G.border2}`, borderRadius:7, cursor:'pointer', fontSize:12.5 },
    card: { background:G.card, border:`1px solid ${G.border}`, borderRadius:10 },
  })
}
refaStiluri()
export const CHEIE_TEMA = 'mk_tema'
export function temaSalvata(stocare) {
  try { const t = stocare?.getItem(CHEIE_TEMA); return TEME[t] ? t : 'intunecata' } catch { return 'intunecata' }
}
export function aplicaTema(nume) {
  Object.assign(G, TEME[nume] || TEME.intunecata)
  refaStiluri()
}
