"""Teste pentru orientarea automată (Q2 = C, 21.12.2026). Python simplu: profilul rândurilor e sintetic (fără PIL / numpy); valorile
așteptate sunt scrise de mână din modelul rândului (deasupra / miez / dedesubt), nu calculate cu funcția testată."""
import unittest
from ocr_local import orientare_auto as O


def rand(sus=2, miez=6, jos=2, v_sus=0.03, v_miez=0.15, v_jos=0.01):
    return [v_sus] * sus + [v_miez] * miez + [v_jos] * jos


def pagina(n_randuri=12, **k):
    p = [0.0] * 10
    for _ in range(n_randuri):
        p += rand(**k) + [0.0] * 5
    return p


class Asimetrie(unittest.TestCase):
    def test_pagina_dreapta_raport_peste_1_si_intoarsa_inversul(self):
        r, n = O.asimetrie_profil(pagina())
        self.assertEqual(n, 12)
        self.assertAlmostEqual(r, (12 * 2 * 0.03) / (12 * 2 * 0.01), places=3)    # 0,72 / 0,24 = 3
        r2, n2 = O.asimetrie_profil(list(reversed(pagina())))
        self.assertEqual(n2, 12); self.assertAlmostEqual(r2, 1 / 3, places=3)

    def test_linii_de_tabel_si_blocuri_nu_sunt_randuri(self):
        p = pagina(n_randuri=3) + [0.9] * 2 + [0.0] * 5 + [0.2] * 400   # linie de tabel + un bloc înalt (imagine)
        r, n = O.asimetrie_profil(p)
        self.assertEqual(n, 3)

    def test_rand_fara_banda_centrala_nu_conteaza(self):
        # rând „pătrat” (cifre / majuscule): miezul acoperă tot rândul -> nu spune nimic
        p = [0.0] * 10 + ([0.15] * 10 + [0.0] * 5) * 10
        self.assertEqual(O.asimetrie_profil(p), (None, 0))

    def test_profil_prea_scurt(self):
        self.assertEqual(O.asimetrie_profil([0.1] * 20), (None, 0))


class Decizie(unittest.TestCase):
    def test_axa_0_180(self):
        self.assertEqual(O.decide_cerneala([0, 180], pagina())['grade'], 0)
        self.assertEqual(O.decide_cerneala([0, 180], list(reversed(pagina())))['grade'], 180)

    def test_axa_90_270(self):
        # profilul e al imaginii DEJA rotite 90 în sens orar: dreaptă -> 90, întoarsă -> 270
        self.assertEqual(O.decide_cerneala([90, 270], pagina())['grade'], 90)
        self.assertEqual(O.decide_cerneala([90, 270], list(reversed(pagina())))['grade'], 270)

    def test_sub_prag_si_prea_putine_randuri_nu_se_ghiceste(self):
        slab = pagina(v_sus=0.012, v_jos=0.01)                       # raport 1,2 < 1,35
        d = O.decide_cerneala([0, 180], slab)
        self.assertIsNone(d['grade']); self.assertIn('sub prag', d['motiv'])
        d = O.decide_cerneala([0, 180], pagina(n_randuri=5))         # 5 < 8 rânduri
        self.assertIsNone(d['grade']); self.assertIn('prea putine', d['motiv'])

    def test_axa_nedecisa(self):
        d = O.decide_cerneala([0, 90, 180, 270], pagina())
        self.assertIsNone(d['grade']); self.assertEqual(d['motiv'], 'axa randurilor nedecisa')

    def test_combina_nativ_si_cerneala(self):
        cer0 = O.decide_cerneala([0, 180], pagina())
        cer180 = O.decide_cerneala([0, 180], list(reversed(pagina())))
        ned = O.decide_cerneala([0, 180], pagina(n_randuri=2))
        self.assertEqual(O.combina(0, cer0)['sursa'], 'nativ+cerneala')
        self.assertIsNone(O.combina(0, cer180)['grade'])                              # dezacord = nerezolvată
        self.assertEqual((O.combina(180, ned)['grade'], O.combina(180, ned)['sursa']), (180, 'text_nativ'))
        self.assertIsNone(O.combina(90, ned)['grade'])                                # nativ pe altă axă decât cerneala
        self.assertEqual((O.combina(None, cer180)['grade'], O.combina(None, cer180)['sursa']), (180, 'cerneala'))
        self.assertIsNone(O.combina(None, ned)['grade'])

    def test_orientari_plan_doar_paginile_decise(self):
        dec = {1: {'grade': 0}, 2: {'grade': None}, 3: {'grade': 270}}
        self.assertEqual(O.orientari_plan(dec), {1: 0, 3: 270})


class PaginaFalsa:
    def __init__(self, linii, rotation=0):
        self.rotation, self._l = rotation, linii

    def get_text(self, fel):
        return {'blocks': [{'lines': [{'dir': d, 'spans': [{'text': 'x' * n}]} for d, n in self._l]}]}


class Nativ(unittest.TestCase):
    def test_directii(self):
        self.assertEqual(O.directie_nativa(PaginaFalsa([((1, 0), 300)])), 0)
        self.assertEqual(O.directie_nativa(PaginaFalsa([((-1, 0), 300)])), 180)
        self.assertEqual(O.directie_nativa(PaginaFalsa([((0, -1), 300)])), 90)
        self.assertEqual(O.directie_nativa(PaginaFalsa([((0, 1), 300)])), 270)

    def test_fara_decizie(self):
        self.assertIsNone(O.directie_nativa(PaginaFalsa([((1, 0), 100)])))                    # < 200 caractere
        self.assertIsNone(O.directie_nativa(PaginaFalsa([((1, 0), 300), ((0, 1), 200)])))    # 60% < 80%
        self.assertIsNone(O.directie_nativa(PaginaFalsa([((1, 0), 300)], rotation=90)))      # /Rotate: nu se discută


if __name__ == '__main__':
    unittest.main()
