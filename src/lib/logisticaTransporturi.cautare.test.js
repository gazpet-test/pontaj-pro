import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { cautaTransporturi, textCautareTransport } from './logisticaTransporturi.js'

// TKT-2026-0420: căsuța de căutare din Transporturi (mașină, șofer, repere, dată).
// Așteptările sunt scrise de mână din cererea tichetului (L25): ce id-uri trebuie să iasă, în ce ordine.
const T1 = {
  id: 11, numar_transport: 'TR-2026-0101', data_transport: '2026-12-05', status: 'aprobat',
  masina: { cod_intern: 'CAP-03', marca: 'MAN', model: 'TGS', nr_inmatriculare: 'PH 12 GZP' },
  remorca: { cod_intern: 'REM-07', marca: 'Schwarzmüller', model: 'Trailer', nr_inmatriculare: 'PH-34-REM' },
  activ_transportat: { cod_intern: 'EXC-21', nr_inventar: 'INV-5521', marca: 'Caterpillar', model: '320', nr_inmatriculare: null, serie_sasiu: 'CAT0320XABC123' },
  sofer: null, sofer_employee: { name: 'POPESCU ȘTEFĂNIȚĂ' }, sofer_extern_nume: null,
  solicitant: { name: 'IONESCU MARIA' },
  plecare_site: { name: 'Sediu Ploiești' }, destinatie_site: { name: 'Lot 1 Prunișor' },
  plecare_locatie_text: null, destinatie_locatie_text: null,
  continut_descriere: null, observatii: 'Atenție la podul de la km 12',
}
const T2 = {
  id: 12, numar_transport: 'TR-2026-0102', data_transport: '2026-12-09', status: 'livrat',
  masina: { cod_intern: 'CAP-05', marca: 'Volvo', model: 'FH', nr_inmatriculare: 'B 101 XYZ' },
  remorca: null, activ_transportat: null,
  sofer: { name: 'GEORGESCU ANDREI' }, sofer_employee: null, sofer_extern_nume: null,
  solicitant: { name: 'POPESCU ION' },
  plecare_site: null, destinatie_site: null,
  plecare_locatie_text: 'Depozit Brazi', destinatie_locatie_text: 'Șantier Domnești',
  continut_descriere: 'Țeavă PE 110 și fitinguri', observatii: null,
}
const T3 = {
  id: 13, numar_transport: 'TR-2026-0103', data_transport: null, status: 'cerut',
  masina: null, remorca: null, activ_transportat: null,
  sofer: null, sofer_employee: null, sofer_extern_nume: 'Transport Extern Ţepeş SRL',
  solicitant: null, plecare_site: { name: 'Sediu Ploiești' }, destinatie_site: { name: 'Lot 2 Jupa' },
  continut_descriere: 'Cofraje', observatii: null,
}
const LISTA = [T2, T1, T3]
const ids = r => r.map(t => t.id)

describe('cautaTransporturi (TKT-2026-0420)', () => {
  it('text gol / doar spații / lipsă = lista neschimbată, aceeași ordine', () => {
    for (const q of ['', '   ', '\t \n', null, undefined]) {
      assert.deepEqual(ids(cautaTransporturi(LISTA, q)), [12, 11, 13])
    }
    assert.deepEqual(cautaTransporturi(null, 'x'), [])
  })

  it('nr. auto: cu și fără spațiu, cu majuscule sau mici', () => {
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'PH 12 GZP')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'ph12gzp')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'Ph12Gzp')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'B101XYZ')), [12])
    // remorca, scrisă cu cratimă în BD, găsită lipit
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'ph34rem')), [11])
  })

  it('șofer cu diacritice căutat fără diacritice (și invers, și cu sedilă)', () => {
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'stefanita')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'Ștefăniță')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'tepes')), [13])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'georgescu')), [12])
  })

  it('mai multe cuvinte = toate trebuie să apară (ȘI), în câmpuri diferite', () => {
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'popescu')), [12, 11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'popescu prunisor')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'popescu domnesti')), [12])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'popescu jupa')), [])
    assert.deepEqual(ids(cautaTransporturi(LISTA, '  sediu   ploiesti ')), [11, 13])
  })

  it('data în ambele forme: AAAA-LL-ZZ și ZZ.LL.AAAA', () => {
    assert.deepEqual(ids(cautaTransporturi(LISTA, '2026-12-05')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, '05.12.2026')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, '09.12')), [12])
    assert.deepEqual(ids(cautaTransporturi(LISTA, '12.2026')), [12, 11])
    // data cu oră (timestamp) se citește tot din primele 10 caractere
    assert.deepEqual(ids(cautaTransporturi([{ id: 1, data_transport: '2026-12-31T22:30:00+00:00' }], '31.12.2026')), [1])
  })

  it('reperele: număr transport, activ transportat, serie șasiu, conținut, observații', () => {
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'tr-2026-0103')), [13])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'inv-5521')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'cat0320x')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'teava pe 110')), [12])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'podul')), [11])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'brazi')), [12])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'schwarzmuller')), [11])
  })

  it('câmpurile null / lipsă se ignoră (nu apare „null” / „undefined” în text)', () => {
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'null')), [])
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'undefined')), [])
    assert.deepEqual(ids(cautaTransporturi([{ id: 5 }], 'object')), [])
    assert.equal(textCautareTransport({ id: 5 }), '')
    assert.equal(textCautareTransport(null), '')
  })

  it('ordinea primită se păstrează, lista originală nu se modifică', () => {
    const inainte = ids(LISTA)
    assert.deepEqual(ids(cautaTransporturi(LISTA, 'tr-2026')), [12, 11, 13])
    assert.deepEqual(ids(cautaTransporturi([T3, T1, T2], 'tr-2026')), [13, 11, 12])
    assert.deepEqual(ids(LISTA), inainte)
  })
})
