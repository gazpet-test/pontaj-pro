// Răspunsul la un mesaj: logica PURĂ (chatRaspuns.js). Valorile așteptate sunt scrise de mână din cerință (prag 64 px, margine 24 px,
// direcția decisă la începutul gestului, „Tu” la ale mele, „Mesaj șters” fără conținutul vechi), nu calculate cu codul testat.
import { describe, it, expect } from 'vitest'
import {
  incepeGest, miscaGest, terminaGest, deplasareDin, originalCitat, raspunsPermis, descrieCitat, citateDeAdus, eCitatRefuzat,
  MARGINE_ECRAN, PRAG_RASPUNS, LIMITA_GLISARE,
} from './chatRaspuns.js'

const U1 = '00000000-0000-4000-8000-000000000001'
const U2 = '00000000-0000-4000-8000-000000000002'
// un gest întreg: degetul pus la (x0, y0), apoi pașii [x, y, t]
const gest = (x0, y0, pasi, extra = {}) => {
  let g = incepeGest({ x: x0, y: y0, t: 0, latime: 400, ...extra })
  const urme = []
  for (const [x, y, t = 50] of pasi) { g = miscaGest(g, { x, y, t }); urme.push(g) }
  return { g, urme }
}

describe('glisarea spre dreapta: pragul și limita', () => {
  it('peste prag (64 px) = răspuns; sub prag = revine', () => {
    expect(terminaGest(gest(100, 300, [[120, 302], [170, 303]]).g)).toBe('raspunde')      // 70 px
    expect(terminaGest(gest(100, 300, [[120, 302], [163, 303]]).g)).toBe('revine')        // 63 px
    expect(terminaGest(gest(100, 300, [[120, 302], [164, 303]]).g)).toBe('raspunde')      // exact 64 px
  })
  it('bula urmează degetul până la prag, apoi mai greu, cel mult 96 px; spre stânga nu se mișcă', () => {
    expect(deplasareDin(40)).toBe(40)
    expect(deplasareDin(64)).toBe(64)
    expect(deplasareDin(74)).toBe(68)              // 64 + 10 × 0,4
    expect(deplasareDin(500)).toBe(96)
    expect(deplasareDin(-30)).toBe(0)
    expect(LIMITA_GLISARE).toBe(96)
    expect(PRAG_RASPUNS).toBe(64)
  })
  it('trecut de prag și adus înapoi sub prag înainte de eliberare = revine (omul s-a răzgândit)', () => {
    expect(terminaGest(gest(100, 300, [[130, 300], [190, 300], [140, 300]]).g)).toBe('revine')
  })
  it('vibrația: o singură dată, la prima trecere a pragului', () => {
    const { urme } = gest(100, 300, [[130, 300], [170, 300], [180, 300], [130, 300], [175, 300]])
    expect(urme.map(u => u.vibreaza)).toEqual([false, true, false, false, false])
  })
})

describe('direcția se decide la începutul gestului (derularea verticală rămâne a browserului)', () => {
  it('mișcare mai mult verticală = abandonat, apoi nicio glisare oricât s-ar mișca orizontal', () => {
    const { g, urme } = gest(100, 300, [[105, 330], [300, 330]])
    expect(urme[0].faza).toBe('abandonat')
    expect(g.faza).toBe('abandonat')
    expect(terminaGest(g)).toBe('revine')
  })
  it('sub 10 px direcția nu e decisă (tremurul degetului nu abandonează gestul)', () => {
    const { urme } = gest(100, 300, [[104, 306], [180, 306]])
    expect(urme[0].faza).toBe('nehotarat')
    expect(urme[1].faza).toBe('orizontal')
  })
  it('diagonală exactă (|dy| = |dx|) = verticală; spre stânga = abandonat', () => {
    expect(gest(100, 300, [[120, 320]]).g.faza).toBe('abandonat')
    expect(gest(200, 300, [[150, 302]]).g.faza).toBe('abandonat')
  })
  it('apăsare lungă (selecția textului) înainte de mișcare = abandonat', () => {
    expect(gest(100, 300, [[180, 300, 600]]).g.faza).toBe('abandonat')
    expect(gest(100, 300, [[180, 300, 300]]).g.faza).toBe('orizontal')
  })
})

describe('gestul nu pornește', () => {
  it('din primii 24 px de la margini (gestul „înapoi” al telefonului)', () => {
    expect(MARGINE_ECRAN).toBe(24)
    expect(incepeGest({ x: 10, y: 300, latime: 400 })).toBeNull()
    expect(incepeGest({ x: 23.9, y: 300, latime: 400 })).toBeNull()
    expect(incepeGest({ x: 24, y: 300, latime: 400 })).not.toBeNull()
    expect(incepeGest({ x: 390, y: 300, latime: 400 })).toBeNull()             // marginea dreaptă (Android)
  })
  it('cu două degete, cu mouse-ul, cu text selectat', () => {
    expect(incepeGest({ x: 100, y: 300, latime: 400, pointeri: 2 })).toBeNull()
    expect(incepeGest({ x: 100, y: 300, latime: 400, tip: 'mouse' })).toBeNull()
    expect(incepeGest({ x: 100, y: 300, latime: 400, selectie: true })).toBeNull()
    expect(incepeGest({ x: 100, y: 300, latime: 400, tip: 'pen' })).not.toBeNull()
  })
  it('fără gest: miscaGest / terminaGest nu fac nimic', () => {
    expect(miscaGest(null, { x: 1, y: 1 })).toBeNull()
    expect(terminaGest(null)).toBe('revine')
  })
})

describe('citatul: ce se arată (citit din original, live)', () => {
  const nume = id => (id === U2 ? 'IONESCU DAN' : 'Necunoscut')
  it('text: autorul + un rând (rândurile noi și spațiile în plus se strâng); „Tu” la ale mele', () => {
    expect(descrieCitat({ id: 5, chat_id: 1, sender_id: U2, content: 'salut\n  vezi   asta' }, { uid: U1, numeAutor: nume }))
      .toEqual({ stare: 'ok', autor: 'IONESCU DAN', rand: 'salut vezi asta', fel: 'text' })
    expect(descrieCitat({ id: 5, chat_id: 1, sender_id: U1, content: 'al meu' }, { uid: U1, numeAutor: nume }).autor).toBe('Tu')
  })
  it('poză (cu / fără text), document (numele), locație', () => {
    expect(descrieCitat({ sender_id: U2, content: '', imagine_path: '1/a.jpg' }, { uid: U1, numeAutor: nume }).rand).toBe('📷 Poză')
    expect(descrieCitat({ sender_id: U2, content: 'fațada', imagine_path: '1/a.jpg' }, { uid: U1, numeAutor: nume }).rand).toBe('📷 fațada')
    expect(descrieCitat({ sender_id: U2, content: String.fromCodePoint(0x1F4CE) + ' Raport.pdf' }, { uid: U1, numeAutor: nume }))
      .toMatchObject({ rand: '📄 Raport.pdf', fel: 'document' })
    const loc = String.fromCodePoint(0x1F4CD) + ' Locație (' + String.fromCharCode(0xB1) + '12 m): https://www.google.com/maps?q=44.900000,26.000000'
    expect(descrieCitat({ sender_id: U2, content: loc }, { uid: U1, numeAutor: nume })).toMatchObject({ rand: '📍 Locație', fel: 'locatie' })
  })
  it('original șters / indisponibil / eroare / încă necitit: fără conținutul vechi și fără autor', () => {
    const sters = descrieCitat({ id: 5, sender_id: U2, content: 'secret vechi', deleted: true }, { uid: U1, numeAutor: nume })
    expect(sters).toEqual({ stare: 'sters', autor: '', rand: 'Mesaj șters', fel: null })
    expect(JSON.stringify(sters)).not.toContain('secret')
    expect(descrieCitat(null)).toEqual({ stare: 'indisponibil', autor: '', rand: 'Mesajul nu mai e disponibil', fel: null })
    expect(descrieCitat('eroare').stare).toBe('eroare')
    expect(descrieCitat(undefined).stare).toBe('necitit')
  })
  it('conținutul cu HTML rămâne text (nicio interpretare)', () => {
    expect(descrieCitat({ sender_id: U2, content: '<img src=x onerror=alert(1)>' }, { uid: U1, numeAutor: nume }).rand).toBe('<img src=x onerror=alert(1)>')
  })
})

describe('se poate răspunde doar la un mesaj confirmat al conversației deschise', () => {
  const st = {
    conv: { chatId: 7, mesaje: [{ id: 101, chat_id: 7, sender_id: U2, content: 'a' }, { id: 102, chat_id: 7, sender_id: U1, content: 'b' }] },
    citate: { 50: { id: 50, chat_id: 7, sender_id: U2, content: 'vechi' }, 51: { id: 51, chat_id: 7, deleted: true }, 52: null, 60: { id: 60, chat_id: 8, content: 'alt chat' } },
    citateEroare: { 53: true },
  }
  it('mesaj încărcat sau original adus separat, viu, din același chat: da', () => {
    expect(raspunsPermis(st, 7, 101)).toBe(true)
    expect(raspunsPermis(st, 7, '102')).toBe(true)
    expect(raspunsPermis(st, 7, 50)).toBe(true)
  })
  it('altă conversație, mesaj din alt chat, șters, indisponibil, necitit, local, id invalid: nu', () => {
    expect(raspunsPermis(st, 8, 101)).toBe(false)              // conversația deschisă e 7
    expect(raspunsPermis(st, 7, 60)).toBe(false)               // rândul e din alt chat
    expect(raspunsPermis(st, 7, 51)).toBe(false)
    expect(raspunsPermis(st, 7, 52)).toBe(false)
    expect(raspunsPermis(st, 7, 53)).toBe(false)
    expect(raspunsPermis(st, 7, 999)).toBe(false)
    expect(raspunsPermis({ ...st, conv: { ...st.conv, mesaje: [{ id: 'loc:x', chat_id: 7, local: true }] } }, 7, 'loc:x')).toBe(false)
    expect(raspunsPermis(st, 7, -1)).toBe(false)
    expect(raspunsPermis({ ...st, conv: { chatId: null, mesaje: [] } }, 7, 101)).toBe(false)
  })
  it('originalCitat: rândul / null / „eroare” / undefined', () => {
    expect(originalCitat(st, 101).content).toBe('a')
    expect(originalCitat(st, 52)).toBeNull()
    expect(originalCitat(st, 53)).toBe('eroare')
    expect(originalCitat(st, 54)).toBeUndefined()
  })
})

describe('citatele de adus și refuzul cheii străine', () => {
  it('doar din conversația deschisă, fără cele încărcate / deja știute, fără dubluri, ordonate', () => {
    const mesaje = [
      { id: 1, chat_id: 7, reply_to_id: 30 }, { id: 2, chat_id: 7, reply_to_id: 30 }, { id: 3, chat_id: 7, reply_to_id: 1 },
      { id: 4, chat_id: 7, reply_to_id: 20 }, { id: 5, chat_id: 9, reply_to_id: 40 }, { id: 6, chat_id: 7, reply_to_id: 25 }, { id: 7, chat_id: 7 },
    ]
    expect(citateDeAdus(mesaje, { chatId: 7, incarcate: new Set(['1', '2', '3']), cunoscute: { 25: null } })).toEqual([20, 30])
  })
  it('23503 pe cheia citatului = da; altă cheie străină sau alt cod = nu', () => {
    expect(eCitatRefuzat({ code: '23503', message: 'insert or update on table "chat_messages" violates foreign key constraint "chat_messages_reply_to_fkey"' })).toBe(true)
    expect(eCitatRefuzat({ code: '23503', message: 'violates foreign key constraint "chat_messages_chat_id_fkey"' })).toBe(false)
    expect(eCitatRefuzat({ code: '23505', message: 'chat_messages_reply_to_fkey' })).toBe(false)
    expect(eCitatRefuzat(null)).toBe(false)
  })
})
