# Replica Python = funcția SQL, pe cazurile din cazuri_cod_sql.json (ieșirea reală a SQL-ului, verificată cu PGlite).
# Rulare: python -m unittest discover -s scripts/ctc/ndt_import -p "test_*.py" -v
import json
import os
import unittest

from cod_sudura import afisare_cod, normalizeaza_cod, tronson_nr

AICI = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(AICI, 'cazuri_cod_sql.json'), encoding='utf-8') as f:
    CAZURI = json.load(f)


class TestParitateSql(unittest.TestCase):
    def test_cazurile_au_asteptatul_din_sql(self):
        self.assertGreaterEqual(len(CAZURI['cazuri']), 30)
        self.assertTrue(all('asteptat' in c for c in CAZURI['cazuri'] + CAZURI['tronsoane']))
        # acoperire: fiecare ramură a funcției SQL are cel puțin un caz
        motive = {c['asteptat'].get('motiv') for c in CAZURI['cazuri']}
        self.assertTrue({None, 'gol', 'format', 'fara_tronson', 'tronson', 'numar', 'alt_tronson', 'remediere_ambigua',
                         'prefix_td_neclar', 'serie_ambigua'} <= motive, motive)
        # v3 (20270124a): fiecare serie, BIS / NOU, cheia canonică citită înapoi; seria în sufix ca „#S?” (cheia ≠ seria S)
        serii = {c['asteptat'].get('serie') for c in CAZURI['cazuri'] if c['asteptat'].get('stare') == 'ok'}
        self.assertEqual(serii, {'S', 'SA', 'SW', 'SR'})
        self.assertTrue(any(c['asteptat'].get('inlocuieste') for c in CAZURI['cazuri']))
        self.assertTrue(any(c['asteptat'].get('refacuta') for c in CAZURI['cazuri']))
        # remedierea numerotată (20270120a): R → 1, R2…R9 → n, pe aceeași cheie ca originalul; alt_tronson poartă și el remedierea
        self.assertTrue(any(c['asteptat'].get('remediere') == 1 for c in CAZURI['cazuri']))
        self.assertTrue(any(c['asteptat'].get('remediere', 0) >= 2 and c['asteptat'].get('stare') == 'ok' for c in CAZURI['cazuri']))
        self.assertTrue(any(c['asteptat'].get('motiv') == 'alt_tronson' and c['asteptat'].get('remediere', 0) >= 2 for c in CAZURI['cazuri']))
        chei = {c['asteptat'].get('cheie') for c in CAZURI['cazuri'] if c['in'] in ('GAZPET TR9 S438', 'GAZPET TR9 S438R', 'GAZPET TR9 S438R2')}
        self.assertEqual(chei, {'T9S438'})

    def test_normalizeaza_cod(self):
        for c in CAZURI['cazuri']:
            with self.subTest(raw=c['in'], tronson=c['tronson']):
                self.assertEqual(normalizeaza_cod(c['in'], c['tronson']), c['asteptat'])

    def test_tronson_nr(self):
        for c in CAZURI['tronsoane']:
            with self.subTest(cod=c['in']):
                self.assertEqual(tronson_nr(c['in']), c['asteptat'])

    def test_serii_bis_nou_v3(self):
        # decizia proprietarului (01.12.2026), valorile scrise de mână (L25): SA1 ≠ S1, SSR20 = seria SR, BIS / NOU înlocuiesc sudura tăiată
        a = normalizeaza_cod('T10SA1', 10)
        self.assertEqual((a['stare'], a['cheie'], a['nr'], a['sufix'], a['serie'], a['inlocuieste']), ('ok', 'T10S1#SA', 1, '#SA', 'SA', None))
        self.assertNotEqual(a['cheie'], normalizeaza_cod('T10S1', 10)['cheie'])
        self.assertEqual(normalizeaza_cod('T10S1', 10)['serie'], 'S')
        self.assertEqual(normalizeaza_cod('T7SSR20', 7)['cheie'], 'T7S20#SR')
        self.assertEqual(normalizeaza_cod('T10 SA 6', 10)['cheie'], 'T10S6#SA')
        self.assertEqual(normalizeaza_cod('T10S1#SA', 10)['cheie'], 'T10S1#SA')
        b = normalizeaza_cod('T3S191BIS', 3)
        self.assertEqual((b['cheie'], b['sufix'], b['inlocuieste']), ('T3S191BIS', 'BIS', 'T3S191'))
        self.assertEqual(normalizeaza_cod('TR9 S210NOU', 9)['inlocuieste'], 'T9S210')
        c = normalizeaza_cod('S191BISR2', 3)
        self.assertEqual((c['cheie'], c['remediere'], c['refacuta']), ('T3S191BIS', 2, True))
        self.assertEqual(normalizeaza_cod('T10SA1AR3', 10)['cheie'], 'T10S1#SAA')
        self.assertEqual(normalizeaza_cod('TD10SW5', 10)['motiv'], 'prefix_td_neclar')
        self.assertEqual(normalizeaza_cod('T10SA1#SA', 10)['motiv'], 'serie_ambigua')
        self.assertEqual(normalizeaza_cod('T10SA1R1', 10)['motiv'], 'remediere_ambigua')
        self.assertEqual(afisare_cod('T10S1#SA'), 'T10 SA1')
        self.assertEqual(afisare_cod('T10S1#SAA'), 'T10 SA1A')
        self.assertEqual(afisare_cod('T3S191BIS'), 'T3S191BIS')

    def test_rr_refuzat_si_cheia_canonica_idempotenta(self):
        # Jakarinos r3 P2: T10SA1RR / T10SA1RR2 dădeau cheia T10S1#SAR, recitită T10S1#SA → refuz explicit, pe serii și pe seria S
        for c in ('T10SA1RR', 'T10SA1RR2', 'T10S1RR', 'T10S1RR2', 'T10S1/RR', 'SA1RR', 'T10S1#SARR', 'T7SSR20RR'):
            self.assertEqual(normalizeaza_cod(c, 10 if not c.startswith('T7') else 7), {'stare': 'nepotrivit', 'motiv': 'remediere_ambigua'}, c)
        # forme vecine care rămân acceptate (R în interior / prima remediere)
        self.assertEqual(normalizeaza_cod('T10S1#SAR', 10)['cheie'], 'T10S1#SA')
        self.assertEqual(normalizeaza_cod('T10S1RA', 10)['cheie'], 'T10S1RA')
        # idempotența: pentru TOATE codurile acceptate din tabelul comun, cheia canonică recitită dă aceeași cheie, fără remediere
        n = 0
        for c in CAZURI['cazuri']:
            a = c['asteptat']
            if a.get('stare') != 'ok':
                continue
            n += 1
            b = normalizeaza_cod(a['cheie'], a['tronson'])
            with self.subTest(raw=c['in'], cheie=a['cheie']):
                self.assertEqual((b['stare'], b['cheie'], b['nr'], b['serie'], b['inlocuieste'], b['remediere']),
                                 ('ok', a['cheie'], a['nr'], a['serie'], a['inlocuieste'], 0))
        self.assertGreater(n, 50)

    def test_nbsp_nu_e_spatiu_pentru_regex(self):
        # \s din SQL = spațiile ASCII; extractorul curăță NBSP înainte (tabel_html.curata), replica nu-l ghicește
        self.assertEqual(normalizeaza_cod('GAZPET\u00a0TR1 S5', 1)['stare'], 'nepotrivit')


if __name__ == '__main__':
    unittest.main()
