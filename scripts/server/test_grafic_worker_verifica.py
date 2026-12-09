# Teste pentru verificarea independentă a workerului grafic (P2-8): python -B -X utf8 scripts/server/test_grafic_worker_verifica.py
import json, os, sys, tempfile, unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from grafic_worker_verifica import evalueaza, main  # noqa: E402

ACUM = datetime(2026, 12, 9, 20, 0, 0, tzinfo=timezone(timedelta(hours=2)))
F = '%Y-%m-%dT%H:%M:%S%z'


def st(rezultat='ok', rulare_min=1, ok_min=1, **x):
    d = {'ultima_rulare': (ACUM - timedelta(minutes=rulare_min)).strftime(F), 'rezultat': rezultat, 'detaliu': '', 'commit': 'abc',
         'ultimul_ok': (ACUM - timedelta(minutes=ok_min)).strftime(F) if ok_min is not None else None}
    d.update(x)
    return d


class Evalueaza(unittest.TestCase):
    def test_ok(self):
        self.assertEqual(evalueaza(st(), False, ACUM)[0], 'OK')

    def test_oprit_e_informativ_chiar_cu_stare_veche_sau_lipsa(self):
        self.assertEqual(evalueaza(None, True, ACUM)[0], 'OPRIT')
        self.assertEqual(evalueaza(st(rulare_min=500), True, ACUM)[0], 'OPRIT')

    def test_lipsa_sau_ilizibil(self):
        self.assertEqual(evalueaza(None, False, ACUM)[0], 'ALERTĂ')
        self.assertEqual(evalueaza([], False, ACUM)[0], 'ALERTĂ')
        self.assertEqual(evalueaza(st(ultima_rulare='ieri'), False, ACUM)[0], 'ALERTĂ')

    def test_task_oprit_din_scheduler(self):
        n, m = evalueaza(st(rulare_min=11), False, ACUM)
        self.assertEqual(n, 'ALERTĂ'); self.assertIn('nu mai rulează', m)
        self.assertEqual(evalueaza(st(rulare_min=9), False, ACUM)[0], 'OK')

    def test_rezultate_de_eroare(self):
        for r in ('refuz', 'fara_jurnal', 'eroare_worker', 'timeout', 'eroare_lansator', 'necunoscut_xyz', None):
            self.assertEqual(evalueaza(st(rezultat=r), False, ACUM)[0], 'ALERTĂ', r)

    def test_fara_ok_recent(self):
        self.assertEqual(evalueaza(st(ok_min=31), False, ACUM)[0], 'ALERTĂ')
        self.assertEqual(evalueaza(st(ok_min=None), False, ACUM)[0], 'ALERTĂ')
        # „oprit” scris de lansator, dar fișierul a fost șters între timp și n-a mai urmat niciun ok → alertă după 30 min
        self.assertEqual(evalueaza(st(rezultat='oprit', ok_min=45), False, ACUM)[0], 'ALERTĂ')


    def test_rulare_in_lucru(self):
        # o rulare legitimă de 40 de minute NU e alertă, chiar dacă ultimul ok e vechi; peste 50 de minute e
        self.assertEqual(evalueaza(st(rezultat='in_lucru', rulare_min=40, ok_min=200), False, ACUM)[0], 'OK')
        self.assertEqual(evalueaza(st(rezultat='in_lucru', rulare_min=51), False, ACUM)[0], 'ALERTĂ')

    def test_ore_din_viitor(self):
        self.assertEqual(evalueaza(st(rulare_min=-60), False, ACUM)[0], 'ALERTĂ')
        self.assertEqual(evalueaza(st(ok_min=-60), False, ACUM)[0], 'ALERTĂ')
        self.assertEqual(evalueaza(st(rezultat='in_lucru', rulare_min=-60), False, ACUM)[0], 'ALERTĂ')
        self.assertEqual(evalueaza(st(rulare_min=-1, ok_min=-1), False, ACUM)[0], 'OK')   # mică diferență de ceas: tolerată


class Main(unittest.TestCase):
    def test_cod_iesire_si_fisiere(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(main([d]), 1)                                  # fără stare.json
            acum = datetime.now(timezone.utc).astimezone().strftime(F)
            with open(os.path.join(d, 'stare.json'), 'w', encoding='utf-8') as f:
                json.dump({'ultima_rulare': acum, 'rezultat': 'ok', 'ultimul_ok': acum, 'commit': 'abc'}, f)
            self.assertEqual(main([d]), 0)
            open(os.path.join(d, 'OPRIT'), 'w').close()
            self.assertEqual(main([d, '--json']), 0)


if __name__ == '__main__':
    unittest.main()
