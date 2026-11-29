# Replica Python = funcția SQL, pe cazurile din cazuri_cod_sql.json (ieșirea reală a SQL-ului, verificată cu PGlite).
# Rulare: python -m unittest discover -s scripts/ctc/ndt_import -p "test_*.py" -v
import json
import os
import unittest

from cod_sudura import normalizeaza_cod, tronson_nr

AICI = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(AICI, 'cazuri_cod_sql.json'), encoding='utf-8') as f:
    CAZURI = json.load(f)


class TestParitateSql(unittest.TestCase):
    def test_cazurile_au_asteptatul_din_sql(self):
        self.assertGreaterEqual(len(CAZURI['cazuri']), 30)
        self.assertTrue(all('asteptat' in c for c in CAZURI['cazuri'] + CAZURI['tronsoane']))
        # acoperire: fiecare ramură a funcției SQL are cel puțin un caz
        motive = {c['asteptat'].get('motiv') for c in CAZURI['cazuri']}
        self.assertTrue({None, 'gol', 'format', 'fara_tronson', 'tronson', 'numar', 'alt_tronson'} <= motive, motive)
        self.assertTrue(any(c['asteptat'].get('refacuta') for c in CAZURI['cazuri']))

    def test_normalizeaza_cod(self):
        for c in CAZURI['cazuri']:
            with self.subTest(raw=c['in'], tronson=c['tronson']):
                self.assertEqual(normalizeaza_cod(c['in'], c['tronson']), c['asteptat'])

    def test_tronson_nr(self):
        for c in CAZURI['tronsoane']:
            with self.subTest(cod=c['in']):
                self.assertEqual(tronson_nr(c['in']), c['asteptat'])

    def test_nbsp_nu_e_spatiu_pentru_regex(self):
        # \s din SQL = spațiile ASCII; extractorul curăță NBSP înainte (tabel_html.curata), replica nu-l ghicește
        self.assertEqual(normalizeaza_cod('GAZPET\u00a0TR1 S5', 1)['stare'], 'nepotrivit')


if __name__ == '__main__':
    unittest.main()
