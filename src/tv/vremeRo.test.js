// Descrierea vremii în română (src/lib/vremeRo.js, folosită de Meteo.jsx → fila „📈 Dashboard” și televizorul). #1569 r2 (P4).
// Se testează prin Meteo.jsx (ce folosesc efectiv cardul și slide-ul), nu direct modulul.
import { describe, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: { from: () => { throw new Error('fără rețea în test') } } }))
import { vremeRo } from '../Meteo.jsx'

describe('vremeRo: descrierile compuse ale furnizorului, în română', () => {
  it('textele văzute în engleză pe card / slide', () => {
    expect(vremeRo('Mostly Clear')).toBe('Mai mult senin')
    expect(vremeRo('Cloudy with Showers')).toBe('Înnorat cu averse')
    expect(vremeRo('Cloudy with Chance of Wintry Mix')).toBe('Înnorat, posibil lapoviță')
  })
  it('traducerile vechi rămân aceleași', () => {
    const vechi = { 'Sunny': 'Însorit', 'Clear': 'Senin', 'Mostly Sunny': 'Mai mult soare', 'Partly Cloudy': 'Parțial noros', 'Mostly Cloudy': 'Mai mult noros',
      'Cloudy': 'Înnorat', 'Showers': 'Averse', 'Rain': 'Ploaie', 'Light Rain': 'Ploaie slabă', 'Thunderstorms': 'Furtuni', 'Snow': 'Ninsoare',
      'Fog': 'Ceață', 'Drizzle': 'Burniță', 'Windy': 'Vânt' }
    for (const [en, ro] of Object.entries(vechi)) expect(vremeRo(en)).toBe(ro)
  })
  it('alte combinații: prefixe, „and”, spații / majuscule', () => {
    expect(vremeRo('Partly Cloudy with Light Rain')).toBe('Parțial noros cu ploaie slabă')
    expect(vremeRo('Mostly Cloudy with Slight Chance of Light Snow')).toBe('Mai mult noros, puțin probabil ninsoare slabă')
    expect(vremeRo('Chance of Rain')).toBe('Posibil ploaie')
    expect(vremeRo('Scattered Showers')).toBe('Averse pe alocuri')
    expect(vremeRo('Light Rain and Fog')).toBe('Ploaie slabă și ceață')
    expect(vremeRo('Partly Cloudy and Windy')).toBe('Parțial noros, vânt')
    expect(vremeRo('Rain and Snow')).toBe('Lapoviță')
    expect(vremeRo('Freezing Rain')).toBe('Ploaie care îngheață (polei)')
    expect(vremeRo('  cloudy   WITH  showers ')).toBe('Înnorat cu averse')
  })
  it('text necunoscut (chiar și o singură bucată) = afișat ca atare; gol / null nu cad', () => {
    expect(vremeRo('Volcanic Ash')).toBe('Volcanic Ash')
    expect(vremeRo('Cloudy with Volcanic Ash')).toBe('Cloudy with Volcanic Ash')
    expect(vremeRo('Purple Sky with Showers')).toBe('Purple Sky with Showers')
    expect(vremeRo('Light Rain and Lava')).toBe('Light Rain and Lava')
    expect(vremeRo('Înnorat')).toBe('Înnorat')
    expect(vremeRo('')).toBe('')
    expect(vremeRo(undefined)).toBe('')
    expect(vremeRo(null)).toBe('')
  })
})
