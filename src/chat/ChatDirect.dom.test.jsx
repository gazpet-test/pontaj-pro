// Conversațiile în doi și „fără sunet” în pagina Chat Web REALĂ (jsdom + react-dom), cu serverul Supabase FALS (chatFals.testutil.js,
// nume inventate), CU și FĂRĂ migrarea 20270327a: butonul „Mesaj nou”, căutarea fără diacritice, deschiderea (numele celuilalt în listă
// și în antet), dublurile de nume, colegul dezactivat (doar citire), fără sugestii „@” în doi, fără „Modifică membrii”, textul și
// comutatorul „fără sunet”. Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR).
import { afterEach, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import './domTimpuriu.testutil.js'          // PRIMUL: react-router-dom încarcă react-dom, care trebuie să vadă un DOM
import { MemoryRouter } from 'react-router-dom'
import { stocareMemorie } from './chatMotor.js'
import ChatWebApp from './ChatWebApp.jsx'
import { TEXT_FARA_SUNET_ET3, TEXT_FARA_SUNET_VECHI } from './ChatModale.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, clientFals, U1, U2, U3 } from './chatFals.testutil.js'

afterEach(() => { curataTot() })

const U4 = '00000000-0000-4000-8000-000000000004'
async function scena(s, { cale = '/' } = {}) {
  s.profiles.push({ id: U1, name: 'POPESCU ANA', email: 'ana@exemplu.test' }, { id: U2, name: 'IONESCU DAN', email: 'dan@exemplu.test' },
    { id: U3, name: 'ȘTEFĂNESCU MARIA', email: 'maria1@exemplu.test' }, { id: U4, name: 'STEFANESCU MARIA', email: 'maria2@exemplu.test' })
  const client = clientFals(s, U1)
  client.auth = {
    getSession: async () => ({ data: { session: { user: { id: U1 } } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  }
  Object.defineProperty(globalThis, 'localStorage', { value: stocareMemorie(), configurable: true, writable: true })
  const u = await monteaza(<MemoryRouter initialEntries={[cale]}><ChatWebApp client={client} /></MemoryRouter>)
  Object.defineProperty(u.j.window, 'innerWidth', { value: 1280, configurable: true })
  await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.Event('resize')) })
  await u.asteapta()
  const q = sel => u.d.querySelector(sel)
  const butonNou = () => q('[aria-label="Mesaj nou (conversație în doi)"]')
  const caseta = () => q('textarea[aria-label="Mesaj"]')
  const antet = () => q('[data-test="antet-nume"]')
  const deschideInfo = async () => { await u.apasa(q('button[title="Vezi participanții"]')); await u.asteapta() }
  return { u, q, butonNou, caseta, antet, deschideInfo }
}
const randLista = (u, id) => u.d.querySelector(`[data-chat-id="${id}"]`)

domObligatoriu('Chat Web Gazpet · conversații în doi și „fără sunet” (jsdom + react-dom)', () => {
  it('FĂRĂ migrare: niciun buton „Mesaj nou”; „fără sunet” are textul de azi (nu promite mențiunile)', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Șantier test' })
    const { u, butonNou, deschideInfo, q } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => u.text().includes('Niciun mesaj încă'))
    expect(butonNou()).toBeNull()
    await deschideInfo()
    expect(q('[data-test="text-fara-sunet"]').textContent).toBe(TEXT_FARA_SUNET_VECHI)
    expect(s.rpc.filter(x => x.fn === 'fn_chat_directe_mele')).toHaveLength(1)
  })

  it('CU migrare: „Mesaj nou” → căutare fără diacritice → deschidere; numele colegului în listă și în antet; fără „@” și fără „Modifică membrii”', async () => {
    const s = serverFals({ et3: true })
    const { u, butonNou, caseta, antet, deschideInfo, q } = await scena(s)
    await u.pana(() => !!butonNou())
    await u.apasa(butonNou())
    await u.pana(() => u.d.querySelectorAll('[data-coleg]').length === 3)
    await u.scrie(q('input[aria-label="Caută un coleg"]'), 'ionescu')
    expect([...u.d.querySelectorAll('[data-coleg]')].map(b => b.dataset.coleg)).toEqual([U2])
    await u.apasa(q(`[data-coleg="${U2}"]`))
    await u.pana(() => !!antet() && antet().textContent === 'IONESCU DAN')
    const D = s.chat_directe[0].chat_id
    expect(q('[data-test="mesaj-nou"]')).toBeNull()
    expect(randLista(u, D).textContent).toContain('IONESCU DAN')
    expect(randLista(u, D).textContent).not.toContain('Conversație în doi')
    expect(u.text()).toContain('Conversație în doi')                         // subtitlul antetului
    // fără sugestii „@” între doi
    await u.scrie(caseta(), '@')
    expect(q('[data-test="lista-mentiuni"]')).toBeNull()
    await u.scrie(caseta(), '')
    // info: participanții ficși, „fără sunet” cu textul etapei 3; comutatorul scrie DOAR rândul meu
    await deschideInfo()
    expect(u.text()).not.toContain('Modifică membrii')
    expect(q('[data-test="text-fara-sunet"]').textContent).toBe(TEXT_FARA_SUNET_ET3)
    await u.apasa(q('[data-test="fara-sunet"]'))
    await u.pana(() => s.chat_members.find(m => m.chat_id === D && m.user_id === U1).muted === true)
    expect(s.chat_members.find(m => m.chat_id === D && m.user_id === U2).muted).toBe(false)
    await u.pana(() => q('[data-test="fara-sunet"]').checked === true)
  })

  it('conversația existentă se deschide fără cerere nouă; dubluri de nume = și adresa; colegul inactiv = refuz clar', async () => {
    const s = serverFals({ et3: true })
    const D = s.adaugaDirect(U1, U2)
    s.inactivi.add(U4)
    const { u, butonNou, antet, q } = await scena(s)
    await u.pana(() => !!butonNou())
    await u.apasa(butonNou())
    await u.pana(() => u.d.querySelectorAll('[data-coleg]').length === 3)
    expect([...u.d.querySelectorAll('[data-test="coleg-dublura"]')].map(x => x.textContent).sort()).toEqual(['maria1@exemplu.test', 'maria2@exemplu.test'])
    await u.apasa(q(`[data-coleg="${U2}"]`))
    await u.pana(() => antet()?.textContent === 'IONESCU DAN')
    expect(s.rpc.filter(x => x.fn === 'fn_chat_direct_deschide')).toHaveLength(0)
    expect(s.chat_directe.map(x => x.chat_id)).toEqual([D])
    await u.apasa(butonNou())
    await u.pana(() => u.d.querySelectorAll('[data-coleg]').length === 3)
    await u.apasa(q(`[data-coleg="${U4}"]`))
    await u.pana(() => !!q('[data-test="mesaj-nou-eroare"]'))
    expect(q('[data-test="mesaj-nou-eroare"]').textContent).toBe('Colegul nu mai are cont activ; nu se poate începe o conversație nouă cu el.')
  })

  it('coleg dezactivat într-o conversație existentă: mesajele se citesc, caseta e înlocuită de explicație', async () => {
    const s = serverFals({ et3: true })
    const D = s.adaugaDirect(U1, U2)
    s.adaugaMesaj({ chat_id: D, sender_id: U2, content: 'am predat cheile' })
    s.inactivi.add(U2)
    const { u, caseta, q } = await scena(s, { cale: `/c/${D}` })
    await u.pana(() => u.text().includes('am predat cheile') && !!q('[data-test="direct-doar-citire"]'))
    expect(caseta()).toBeNull()
    expect(q('[data-test="direct-doar-citire"]').textContent).toContain('nu mai are cont activ')
  })

  it('conversațiile în doi ale altora nu apar (cont care le vede prin politici)', async () => {
    const s = serverFals({ et3: true })
    const strain = s.adaugaDirect(U2, U3)
    const G = s.adaugaChat({ name: 'Șantier test', members: [U2, U3] })
    s.vedeTot = true
    const { u } = await scena(s)
    await u.pana(() => !!randLista(u, G))
    expect(randLista(u, strain)).toBeNull()
  })
})
