// Teste pe trimiterea fișierului exportat din fila „👥 Echipe” (echipeTrimitere.js): partajarea din telefon, legăturile mail / WhatsApp,
// cheile stabile ale trimiterii în chat și citirea stării din motorul chat-ului. Fără rețea, fără DOM real.
import { describe, it, expect } from 'vitest'
import {
  poatePartajaFisier, partajeazaFisier, descarcaFisier, subiectMesaj, textMesaj, legaturaMail, legaturaWhatsApp, idFisier, cheiChat, stareDocChat, stareTextChat,
} from './echipeTrimitere.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const fisier = (octeti = [1, 2, 3], nume = 'Echipe_P-TEST_2027-03-22.xlsx') => new File([new Uint8Array(octeti)], nume, { type: 'application/octet-stream' })

describe('partajarea din telefon', () => {
  it('disponibilă doar cu share + canShare({files}) adevărat; canShare care aruncă = indisponibilă', () => {
    const f = fisier()
    expect(poatePartajaFisier(f, undefined)).toBe(false)
    expect(poatePartajaFisier(f, {})).toBe(false)
    expect(poatePartajaFisier(f, { share: () => {} })).toBe(false)                     // fără canShare: nu știm dacă primește fișiere
    expect(poatePartajaFisier(f, { share: () => {}, canShare: () => false })).toBe(false)
    expect(poatePartajaFisier(f, { share: () => {}, canShare: () => { throw new Error('x') } })).toBe(false)
    expect(poatePartajaFisier(null, { share: () => {}, canShare: () => true })).toBe(false)
    let primit = null
    expect(poatePartajaFisier(f, { share: () => {}, canShare: d => { primit = d; return true } })).toBe(true)
    expect(primit.files).toEqual([f])
  })
  it('trimis / anulat de om (AbortError = nu e eroare) / altă eroare aruncată; share chemat sincron, cu fișierul, titlul și textul', async () => {
    const f = fisier(); const apeluri = []
    let rez = () => Promise.resolve()
    const nav = { share: d => { apeluri.push(d); return rez() } }
    const p = partajeazaFisier(f, { titlu: 'T', text: 'X' }, nav)
    expect(apeluri.length).toBe(1)                                                    // înainte de orice așteptare
    expect(await p).toBe('trimis'); expect(apeluri[0]).toEqual({ files: [f], title: 'T', text: 'X' })
    rez = () => Promise.reject(Object.assign(new Error('închis'), { name: 'AbortError' }))
    expect(await partajeazaFisier(f, { titlu: 'T' }, nav)).toBe('anulat'); expect(apeluri[1]).toEqual({ files: [f], title: 'T' })
    rez = () => Promise.reject(Object.assign(new Error('blocat'), { name: 'NotAllowedError' }))
    await expect(partajeazaFisier(f, {}, nav)).rejects.toThrow('blocat')
  })
  it('descărcarea: o legătură temporară cu numele fișierului, apăsată și scoasă imediat', () => {
    const ev = []
    const a = { click: () => ev.push('click') }
    const doc = { createElement: t => { ev.push('create:' + t); return a }, body: { appendChild: x => ev.push(x === a ? 'add' : '?'), removeChild: x => ev.push(x === a ? 'remove' : '?') } }
    const url = { createObjectURL: () => 'blob:sintetic', revokeObjectURL: () => {} }
    descarcaFisier(fisier(), doc, url)
    expect(ev).toEqual(['create:a', 'add', 'click', 'remove']); expect(a.download).toBe('Echipe_P-TEST_2027-03-22.xlsx'); expect(a.href).toBe('blob:sintetic')
  })
})

describe('textele și legăturile (fără termeni tehnici; fișierul nu se atașează singur)', () => {
  it('subiect + text: SIMULARE în față doar în simulare; ciornele numărate; numele fișierului', () => {
    const b = { proiect: 'P-TEST — Proiect sintetic', perioadaText: '22.03.2027 – 28.03.2027' }
    expect(subiectMesaj(b)).toBe('Planul echipelor - P-TEST — Proiect sintetic - 22.03.2027 – 28.03.2027')
    expect(subiectMesaj({ ...b, simulare: true })).toMatch(/^SIMULARE - /)
    expect(textMesaj({ ...b, numeFisier: 'f.pdf' })).toBe('Planul echipelor pentru P-TEST — Proiect sintetic, 22.03.2027 – 28.03.2027.\nFișierul: f.pdf')
    expect(textMesaj({ ...b, ciorne: 1 })).toMatch(/O echipă nu e încă completă \(marcată CIORNA\)/)
    expect(textMesaj({ ...b, ciorne: 3, simulare: true })).toMatch(/^SIMULARE \(nu e un plan aprobat\)\. [^]*3 echipe nu sunt încă complete/)
    for (const t of [subiectMesaj(b), textMesaj({ ...b, ciorne: 2, numeFisier: 'f.pdf' })]) expect(t).not.toMatch(/\bAI\b|Claude|automat/i)
  })
  it('mailto fără destinatar, cu subiect și text codate (diacritice, &, ?, linii noi); WhatsApp Web doar cu textul', () => {
    const l = legaturaMail('Planul echipelor & ș?', 'rând 1\nrând 2 = 50%')
    expect(l.startsWith('mailto:?subject=')).toBe(true); expect(l).not.toMatch(/[\s&]rând|\n/)
    const q = new URLSearchParams(l.slice('mailto:?'.length))
    expect(q.get('subject')).toBe('Planul echipelor & ș?'); expect(q.get('body')).toBe('rând 1\nrând 2 = 50%')
    const w = new URL(legaturaWhatsApp('Plan & ț'))
    expect(w.origin).toBe('https://web.whatsapp.com'); expect(w.pathname).toBe('/send'); expect(w.searchParams.get('text')).toBe('Plan & ț')
  })
})

describe('chat ERP: cheile trimiterii și starea din motor', () => {
  it('cheile sunt stabile: același fișier + aceeași conversație = aceleași chei; alt fișier / altă conversație = altele; documentul ≠ textul', async () => {
    const a = new Uint8Array([80, 75, 3, 4, 9, 9, 9]), b = new Uint8Array([80, 75, 3, 4, 9, 9, 8])
    expect(await idFisier(a)).toMatch(UUID); expect(await idFisier(a)).toBe(await idFisier(a.slice())); expect(await idFisier(a)).not.toBe(await idFisier(b))
    const k1 = await cheiChat(a, 11), k2 = await cheiChat(a.slice(), 11)
    expect(k1).toEqual(k2); expect(k1.doc).toMatch(UUID); expect(k1.text).toMatch(UUID); expect(k1.doc).not.toBe(k1.text)
    const k3 = await cheiChat(a, 13), k4 = await cheiChat(b, 11)
    expect(new Set([k1.doc, k1.text, k3.doc, k3.text, k4.doc, k4.text]).size).toBe(6)
    await expect(idFisier(a, null)).rejects.toThrow(/indisponibile/)
  })
  it('starea: nepornit / în curs (cu progres) / trimis (scos din coadă DUPĂ pornire) / refuzat (motiv) / nesigur (rezultat necunoscut sau reluat)', () => {
    const st = { documente: [{ client_id: 'd1', stare: 'asteptare', progres: 0.25, incercari: 1 }, { client_id: 'd2', stare: 'esuat', motiv: 'Prea mare.' },
      { client_id: 'd3', stare: 'asteptare', rpcNecunoscut: true, incercari: 1 }, { client_id: 'd4', stare: 'asteptare', incercari: 2 }, { client_id: 'd5', stare: 'esuat' }],
    coada: [{ client_id: 't1', stare: 'asteptare', incercari: 0 }, { client_id: 't2', stare: 'esuat', motiv: 'Închisă.' }, { client_id: 't3', stare: 'necunoscut' }, { client_id: 't4', stare: 'asteptare', incercari: 2 }] }
    expect(stareDocChat(st, 'd1', false)).toEqual({ stare: 'nepornit' }); expect(stareDocChat(st, null, true)).toEqual({ stare: 'nepornit' })
    expect(stareDocChat(st, 'd1', true)).toEqual({ stare: 'in_curs', progres: 0.25, faza: null })
    expect(stareDocChat(st, 'd2', true)).toEqual({ stare: 'esuat', motiv: 'Prea mare.' }); expect(stareDocChat(st, 'd5', true).motiv).toMatch(/refuzat/)
    expect(stareDocChat(st, 'd3', true).stare).toBe('nesigur'); expect(stareDocChat(st, 'd4', true).stare).toBe('nesigur')
    expect(stareDocChat(st, 'dX', true)).toEqual({ stare: 'trimis' }); expect(stareDocChat({}, 'dX', true)).toEqual({ stare: 'trimis' })
    expect(stareTextChat(st, 't1', true)).toEqual({ stare: 'in_curs' }); expect(stareTextChat(st, 't2', true)).toEqual({ stare: 'esuat', motiv: 'Închisă.' })
    expect(stareTextChat(st, 't3', true).stare).toBe('nesigur'); expect(stareTextChat(st, 't4', true).stare).toBe('nesigur')
    expect(stareTextChat(st, 'tX', true)).toEqual({ stare: 'trimis' }); expect(stareTextChat(st, 't1', false)).toEqual({ stare: 'nepornit' })
  })
})
