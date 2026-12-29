// Logica fără ecran a conversațiilor în doi și a „fără sunet” (etapa 3): numele afișat, filtrul conversațiilor altora, căutarea fără
// diacritice, dublurile de nume, notificarea cu mențiune, refuzul colegului inactiv. Date inventate.
import { describe, it, expect } from 'vitest'
import {
  aplicaDirecte, directeDinRanduri, faraDiacritice, potrivesteCautarea, colegiDinProfile, trebuieNotificat, eColegInactiv, textEroare,
  dubluriDirecte, NUME_TEHNIC_DIRECT, NUME_COLEG_STERS,
} from './chatLogica.js'

const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', C = '00000000-0000-4000-8000-00000000000c'

describe('aplicaDirecte', () => {
  const lista = [
    { id: 1, name: 'Grup test', chat_type: 'group', my_role: 'admin' },
    { id: 2, name: 'Conversație în doi', chat_type: 'direct', my_role: 'member' },
    { id: 3, name: 'Conversație în doi', chat_type: 'direct', my_role: null },       // a altora (vizibilă prin politici)
    { id: 4, name: 'Conversație în doi', chat_type: 'direct', my_role: 'member' },
  ]
  it('numele celuilalt; conversațiile altora scoase; grupurile neatinse', () => {
    const r = aplicaDirecte(lista, { 2: { celalalt: B, nume: 'IONESCU DAN', poate_scrie: true } }, true)
    expect(r.map(c => c.id)).toEqual([1, 2, 4])
    expect(r[0]).toBe(lista[0])
    expect(r[1]).toMatchObject({ direct: true, name: 'IONESCU DAN', nume_tehnic: 'Conversație în doi', celalalt: B, poate_scrie: true })
    expect(r[2]).toMatchObject({ direct: true, name: NUME_COLEG_STERS, poate_scrie: false })      // lista citită, perechea lipsă
  })
  it('lista directelor încă necitită: numele neutru, „poate scrie” necunoscut (nu refuză)', () => {
    const r = aplicaDirecte(lista, {}, false)
    expect(r.find(c => c.id === 2)).toMatchObject({ direct: true, name: NUME_TEHNIC_DIRECT, poate_scrie: null })
  })
  it('idempotentă: aplicată de două ori dă același rezultat (numele tehnic păstrat)', () => {
    const d = { 2: { celalalt: B, nume: 'IONESCU DAN', poate_scrie: false } }
    const o = aplicaDirecte(lista, d, true)
    expect(aplicaDirecte(o, d, true)).toEqual(o)
    expect(aplicaDirecte(o, {}, false).find(c => c.id === 2)).toMatchObject({ name: 'IONESCU DAN', nume_tehnic: 'Conversație în doi' })
  })
})

it('directeDinRanduri: rândurile stricate se ignoră, numele comprimat, poate_scrie doar la true explicit', () => {
  expect(directeDinRanduri([
    { chat_id: 5, celalalt: B, nume: '  IONESCU   DAN ', poate_scrie: true },
    { chat_id: 'x', celalalt: B, nume: 'X', poate_scrie: true },
    { chat_id: 6, celalalt: null, nume: 'Y', poate_scrie: true },
    { chat_id: 7, celalalt: C, nume: '', poate_scrie: 'true' },
  ])).toEqual({ 5: { celalalt: B, nume: 'IONESCU DAN', poate_scrie: true }, 7: { celalalt: C, nume: 'Coleg', poate_scrie: false } })
})

it('căutarea fără diacritice (ș / ş, ț / ţ, ă, â, î), pe cuvinte', () => {
  expect(faraDiacritice('  ŞTEFĂNESCU   Țâră Îon ')).toBe('stefanescu tara ion')
  expect(potrivesteCautarea('ȘTEFĂNESCU MARIA', 'stefanescu')).toBe(true)
  expect(potrivesteCautarea('ȘTEFĂNESCU MARIA', 'maria stef')).toBe(true)
  expect(potrivesteCautarea('ȘTEFĂNESCU MARIA', 'ion')).toBe(false)
  expect(potrivesteCautarea('orice', '   ')).toBe(true)
})

it('colegiDinProfile: fără mine, fără nume gol, dublurile (fără diacritice / majuscule), ordonați în română', () => {
  const r = colegiDinProfile([
    { id: A, name: 'POPESCU ANA' }, { id: B, name: 'Ștefănescu  Maria', email: 'm1@exemplu.test' }, { id: C, name: 'STEFANESCU MARIA', email: 'm2@exemplu.test' },
    { id: 'd', name: '   ' }, { id: 'e', name: 'ABAGIU ION' },
  ], A)
  expect(r.map(x => [x.id, x.nume, x.dublura])).toEqual([['e', 'ABAGIU ION', false], [C, 'STEFANESCU MARIA', true], [B, 'Ștefănescu Maria', true]])
})

it('dubluriDirecte (partajarea): doar conversațiile în doi cu același nume', () => {
  const r = dubluriDirecte([
    { id: 1, direct: true, name: 'ȘTEFĂNESCU MARIA' }, { id: 2, direct: true, name: 'stefanescu maria' },
    { id: 3, direct: true, name: 'IONESCU DAN' }, { id: 4, name: 'IONESCU DAN' },
  ])
  expect([...r].sort()).toEqual(['chat-1', 'chat-2'])
})

describe('trebuieNotificat cu „fără sunet”', () => {
  const m = { id: 1, chat_id: 9, sender_id: B, content: '@POPESCU ANA vino' }
  const baza = { mesaj: m, uid: A, conversatieVizibila: false, chatDeschisId: null, fereastraActiva: false }
  it('fără sunet: doar mențiunea trece; notificările oprite opresc tot', () => {
    expect(trebuieNotificat({ ...baza, chat: { id: 9, muted: true } })).toBe(false)
    expect(trebuieNotificat({ ...baza, chat: { id: 9, muted: true }, mentionat: true })).toBe(true)
    expect(trebuieNotificat({ ...baza, chat: { id: 9, muted: true }, mentionat: 'da' })).toBe(false)
    expect(trebuieNotificat({ ...baza, chat: { id: 9, muted: true, notifications_enabled: false }, mentionat: true })).toBe(false)
    expect(trebuieNotificat({ ...baza, chat: { id: 9, muted: false } })).toBe(true)
  })
})

it('refuzul colegului inactiv: recunoscut exact și tradus', () => {
  const e = { code: 'PT409', message: 'CHAT_DIRECT_CONT_INACTIV' }
  expect(eColegInactiv(e)).toBe(true)
  expect(eColegInactiv({ code: 'PT409', message: 'ALTCEVA' })).toBe(false)
  expect(eColegInactiv({ code: '42501', message: 'CHAT_DIRECT_CONT_INACTIV' })).toBe(false)
  expect(textEroare(e)).toBe('Colegul nu mai are cont activ; conversația rămâne de citit.')
})
