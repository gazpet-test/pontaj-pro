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
                         'serie_ambigua', 'td_fara_numar', 'td_numar', 'td_format', 'localizare_ambigua'} <= motive, motive)
        # v3.1 (20270125a): motivul v3 „prefix_td_neclar” nu mai există (sensul lui TD e confirmat); traversările au 'localizare'
        self.assertNotIn('prefix_td_neclar', motive)
        self.assertTrue(any(c['asteptat'].get('localizare') and c['asteptat'].get('stare') == 'ok' for c in CAZURI['cazuri']))
        self.assertTrue(any(c['asteptat'].get('localizare') and c['asteptat'].get('motiv') == 'alt_tronson' for c in CAZURI['cazuri']))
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
        self.assertEqual(normalizeaza_cod('T10SA1#SA', 10)['motiv'], 'serie_ambigua')
        self.assertEqual(normalizeaza_cod('T10SA1R1', 10)['motiv'], 'remediere_ambigua')
        self.assertEqual(afisare_cod('T10S1#SA'), 'T10 SA1')
        self.assertEqual(afisare_cod('T10S1#SAA'), 'T10 SA1A')
        self.assertEqual(afisare_cod('T3S191BIS'), 'T3S191BIS')
        self.assertEqual(afisare_cod('T7S20#SR'), 'T7 SR20')

    def test_traversare_td_v31(self):
        # răspunsul CTC (01.12.2026): „TD” = traversare de drum; pe T10, „TR10 TD14 SW1…SW10” (buletinele 442 / 443) sunt ALTE suduri decât
        # „TR10 SW1…SW10” de pe traseu (buletinele 395 / 396). Valorile scrise de mână din decizie (L25).
        for i in range(1, 11):
            td, traseu = normalizeaza_cod('GAZPET TR10 TD14 SW%d' % i, 10), normalizeaza_cod('GAZPET TR10 SW%d' % i, 10)
            self.assertEqual((td['stare'], td['cheie'], td['nr'], td['sufix'], td['serie'], td['localizare'], td['inlocuieste']),
                             ('ok', 'T10S%d#SW@TD14' % i, i, '#SW@TD14', 'SW', 'TD14', None))
            self.assertEqual((traseu['stare'], traseu['cheie'], 'localizare' in traseu), ('ok', 'T10S%d#SW' % i, False))
        self.assertEqual(normalizeaza_cod('TR10 TD14 SW1A', 10)['cheie'], 'T10S1#SW@TD14A')
        self.assertEqual(normalizeaza_cod('TR10 TD14 S5', 10)['cheie'], 'T10S5@TD14')
        self.assertEqual(normalizeaza_cod('TD14 SW1', 10)['cheie'], 'T10S1#SW@TD14')
        self.assertEqual(normalizeaza_cod('TD10SW5', 10)['cheie'], 'T10S5#SW@TD10')
        self.assertEqual(normalizeaza_cod('TR10 TD014 SW1', 10)['cheie'], 'T10S1#SW@TD14')
        self.assertEqual(normalizeaza_cod('T10S1#SW@TD14', 10)['cheie'], 'T10S1#SW@TD14')
        b = normalizeaza_cod('TR10 TD14 SW1BISR2', 10)
        self.assertEqual((b['cheie'], b['inlocuieste'], b['remediere']), ('T10S1#SW@TD14BIS', 'T10S1#SW@TD14', 2))
        self.assertEqual(normalizeaza_cod('TR11 TD14 SW1', 10), {'stare': 'nepotrivit', 'motiv': 'alt_tronson', 'tronson': 11, 'nr': 1, 'sufix': '#SW@TD14',
                                                                 'refacuta': False, 'remediere': 0, 'serie': 'SW', 'inlocuieste': None, 'localizare': 'TD14'})
        for c, motiv in (('TR10 TD SW1', 'td_fara_numar'), ('TR10 TD0 SW1', 'td_numar'), ('TR10 TD1234 SW1', 'td_numar'), ('TR10 TD14.5 SW1', 'td_numar'),
                         ('TR10 SW1 TD14', 'td_format'), ('TR10 TD14 SW1RR', 'remediere_ambigua'), ('TR10 TD14 SW1R1', 'remediere_ambigua'),
                         ('T10S1#SW@', 'localizare_ambigua'), ('T10S1@TD14@TD14', 'td_format')):
            self.assertEqual(normalizeaza_cod(c, 10), {'stare': 'nepotrivit', 'motiv': motiv}, c)
        self.assertEqual(normalizeaza_cod('TD14 SW1', None), {'stare': 'nepotrivit', 'motiv': 'fara_tronson'})
        self.assertEqual(afisare_cod('T10S1#SW@TD14'), 'T10 TD14 SW1')
        self.assertEqual(afisare_cod('T10S1#SW@TD14A'), 'T10 TD14 SW1A')
        self.assertEqual(afisare_cod('T10S5@TD14'), 'T10 TD14 S5')
        # forma afișată se recitește în aceeași cheie
        for k in ('T10S1#SW@TD14', 'T10S1#SW@TD14A', 'T10S5@TD14', 'T10S1#SW@TD14BIS', 'T10S1#SA', 'T7S20#SR'):
            self.assertEqual(normalizeaza_cod(afisare_cod(k), int(k[1:k.index('S')]))['cheie'], k)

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
