// Paleta și stilurile comune ale ecranelor portalului (aceleași culori ca aplicația mobilă /m)
export const G = {
  bg: '#0D1117', surface: '#161B22', surface2: '#1C2230', border: '#21262D', border2: '#30363D',
  text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681',
  blue: '#58A6FF', green: '#3FB950', red: '#F85149', yellow: '#D29922', purple: '#BC8CFF', orange: '#F0883E', hr: '#EC6CB9',
}
export const S = {
  input: { background: G.bg, border: `1px solid ${G.border2}`, color: G.text, borderRadius: 10, padding: '12px 14px', fontFamily: 'inherit', fontSize: 16, outline: 'none', width: '100%', boxSizing: 'border-box' },
  label: { fontSize: 13, color: G.muted, marginBottom: 6, display: 'block', fontWeight: 600 },
  card: { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 14, padding: 14, marginBottom: 12 },
  btnP: { background: G.blue, color: '#0D1117', border: 0, borderRadius: 12, padding: '14px 16px', fontSize: 16, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', width: '100%' },
  btnS: { background: 'transparent', color: G.muted, border: `1px solid ${G.border2}`, borderRadius: 10, padding: '10px 14px', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' },
  inapoi: { background: 'transparent', border: 'none', color: G.blue, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', padding: '6px 0', marginBottom: 10 },
  eroare: { background: '#F8514918', border: '1px solid #F8514966', color: '#F85149', borderRadius: 10, padding: '10px 12px', fontSize: 14, marginBottom: 12 },
  info: { background: '#58A6FF14', border: '1px solid #58A6FF44', color: '#E6EDF3', borderRadius: 10, padding: '10px 12px', fontSize: 14, marginBottom: 12 },
}
export const culoare = nume => G[nume] || G.muted
