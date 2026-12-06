# Teste pentru colector (fara WhatsApp, fara BD): conversia randurilor, planificarea lotului, golul, progresul DOAR dupa persistare, izolarea erorilor,
# maturarea lacatelor la fiecare trecere. Cititorul si baza sunt false (functii pure + obiecte care inregistreaza apelurile).
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import json, os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_colector as C


def rand(k, **extra):
    return dict({"id": f"false_4071000000@c.us_{k:04d}", "pre": f"[10:{k % 60:02d}, 06.12.2026] Contact: ", "out": False, "tip": "text", "text": f"mesaj {k}", "doc": ""}, **extra)


class FakeBaza:
    def __init__(self, lista=None, scrie=None, esec_scrie=None):
        self.apeluri = []; self.lista = lista or []; self.scrie = scrie or {"ok": True, "inserate": 1, "existente": 0, "diferite": []}; self.esec_scrie = esec_scrie
    def set_json(self, functie):
        self.apeluri.append((functie, None)); return self.lista
    def apel(self, functie, argumente):
        self.apeluri.append((functie, argumente))
        if functie == "wa.srv_mesaje_scrie":
            if self.esec_scrie: raise self.esec_scrie
            return self.scrie
        if functie == "wa.srv_lacate_expirate": return {"ok": True, "incerte": 0, "ids": []}
        return {"ok": True}
    def progres(self):
        return [a for f, a in self.apeluri if f == "wa.srv_colectare_stare"]


class FakeCititor:
    def __init__(self, randuri, esec_deschidere=None):
        self.randuri = randuri; self.esec = esec_deschidere; self.cereri = []; self.deschise = []
    def deschide(self, cont, numar, eticheta=None):
        if self.esec: raise self.esec
        self.deschise.append((cont, numar, eticheta)); return [eticheta or numar]
    def mesaje(self, n):
        self.cereri.append(n); return self.randuri[-n:]


LISTA = [{"contact_id": 1, "cont": "asistent", "employee_id": 1, "eticheta_wa": "Contact Unu", "numar": "40710000001", "fire_deschise": 1, "reper_cheie": None, "reper_ora": None}]
CU_REPER = [dict(LISTA[0], reper_cheie="false_4071000000@c.us_0003", reper_ora="2026-12-06T08:03:00Z")]


class Conversie(unittest.TestCase):
    def test_rand_spre_mesaj(self):
        m = C.rand_spre_mesaj(rand(5, out=True))
        self.assertEqual(m, {"cheie_sursa": "false_4071000000@c.us_0005", "directie": "trimis", "ora_mesaj": "2026-12-06T08:05:00Z", "tip": "text", "text": "mesaj 5"})
        self.assertEqual(C.rand_spre_mesaj(rand(6, tip="document", doc="Fisa.pdf", text=""))["atasament_ref"], "Fisa.pdf")
        self.assertNotIn("text", C.rand_spre_mesaj(rand(6, tip="poza", text="")))
        self.assertIsNone(C.rand_spre_mesaj(rand(7, id="")))
        self.assertIsNone(C.rand_spre_mesaj(rand(7, id="abc")))
        self.assertIsNone(C.rand_spre_mesaj(rand(7, id="trimitere:b0000000-0000-4000-8000-000000000001")))
        self.assertIsNone(C.rand_spre_mesaj(rand(7, pre="")))
        self.assertEqual(C.rand_spre_mesaj(rand(7, tip="necunoscut"))["tip"], "altul")
        self.assertEqual(len(C.rand_spre_mesaj(rand(8, text="x" * 30000))["text"]), 20000)

    def test_planifica(self):
        randuri = [rand(1), rand(2, id=""), rand(3), rand(4)]
        lot, sarite, reper_nou, gasit = C.planifica(randuri, None)
        self.assertEqual([m["cheie_sursa"][-4:] for m in lot], ["0001", "0003", "0004"]); self.assertEqual(sarite, 1); self.assertTrue(gasit); self.assertEqual(reper_nou["cheie_sursa"][-4:], "0004")
        self.assertTrue(C.planifica(randuri, "false_4071000000@c.us_0003")[3])
        self.assertFalse(C.planifica(randuri, "false_4071000000@c.us_0000")[3])
        self.assertEqual(C.planifica([], None)[2], None)


class Colectare(unittest.TestCase):
    def test_normal_progres_dupa_persistare(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(1, 6)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=lambda s: None)
        self.assertTrue(r["ok"]); self.assertFalse(r["gol"]); self.assertEqual(c.deschise, [("asistent", "40710000001", "Contact Unu")])
        fn = [f for f, _ in b.apeluri]
        self.assertEqual(fn, ["wa.srv_mesaje_scrie", "wa.srv_colectare_stare"])   # intai mesajele, apoi progresul
        prog = b.progres()[0]
        self.assertEqual(prog[2], ("false_4071000000@c.us_0005", "text")); self.assertEqual(prog[3], (True, "bool")); self.assertEqual(prog[4], (False, "bool"))

    def test_reper_gasit_fereastra_normala(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(1, 6)])
        C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=lambda s: None)
        self.assertEqual(c.cereri, [40]); self.assertEqual(b.progres()[0][4], (False, "bool"))

    def test_gol_reciteste_si_semnaleaza(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)])   # reperul 0003 nu mai e in fereastra
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=lambda s: None)
        self.assertEqual(c.cereri, [40, 120]); self.assertTrue(r["gol"])
        prog = b.progres()[0]
        self.assertEqual(prog[4], (True, "bool")); self.assertTrue(prog[5][0].startswith("GOL:"))
        self.assertEqual(prog[2], ("false_4071000000@c.us_0015", "text"))   # progresul merge inainte (lotul e persistat), golul e semnalat

    def test_scriere_picata_nu_misca_progresul(self):
        b = FakeBaza(esec_scrie=J.EroareBaza("conexiune")); c = FakeCititor([rand(1)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=lambda s: None)
        self.assertFalse(r["ok"]); self.assertIn("SCRIERE", r["eroare"])
        prog = b.progres()[0]
        self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool"))   # reperul ramane cel vechi, reusita = false

    def test_raspuns_de_refuz_la_scriere(self):
        b = FakeBaza(scrie={"ok": False, "cod": "CONFLICT_CHEIE", "pozitie": 1}); c = FakeCititor([rand(1)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=lambda s: None)
        self.assertFalse(r["ok"]); self.assertIn("CONFLICT_CHEIE", r["eroare"]); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_deschidere_picata(self):
        b = FakeBaza(); c = FakeCititor([rand(1)], esec_deschidere=RuntimeError("ABORT_WRONG_CHAT"))
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=lambda s: None)
        self.assertFalse(r["ok"]); self.assertIn("ABORT_WRONG_CHAT", r["eroare"])
        self.assertEqual([f for f, _ in b.apeluri], ["wa.srv_colectare_stare"]); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_fara_mesaje(self):
        b = FakeBaza(); c = FakeCititor([])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=lambda s: None)
        self.assertTrue(r["ok"]); self.assertEqual([f for f, _ in b.apeluri], ["wa.srv_colectare_stare"]); self.assertEqual(b.progres()[0][5][0], "FARA_MESAJE")

    def test_o_trecere(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, cont="owner", numar="40710000002")]
        b = FakeBaza(lista=lista); c = FakeCititor([rand(1)])
        jurnal = []
        rez = C.o_trecere(b, {"asistent": c}, n=40, log=jurnal.append)
        self.assertEqual([f for f, _ in b.apeluri][:2], ["wa.srv_lacate_expirate", "wa.srv_lista_alba"])   # maturarea intai, apoi lista
        self.assertEqual(len(rez), 2); self.assertTrue(rez[0]["ok"]); self.assertFalse(rez[1]["ok"]); self.assertIn("FARA_CITITOR", rez[1]["eroare"])
        self.assertTrue(all(json.loads(l) for l in jurnal))
        self.assertFalse(any("mesaj 1" in l for l in jurnal))   # jurnalul local nu contine textul mesajelor
        rez2 = C.o_trecere(b, {"asistent": c}, n=40, doar_cont="asistent", log=lambda s: None)
        self.assertEqual(len(rez2), 1)

    def test_lista_alba_picata(self):
        class B(FakeBaza):
            def set_json(self, functie): raise J.EroareBaza("x")
        self.assertEqual(C.o_trecere(B(), {}, log=lambda s: None), [])


class Cititor(unittest.TestCase):
    def test_porturi_din_mediu(self):
        vechi = {k: os.environ.pop(k, None) for k in ("WA_CDP_OWNER", "WA_CDP_ASISTENT")}
        try:
            self.assertEqual(C.cititori_din_mediu(), {})
            os.environ["WA_CDP_ASISTENT"] = "9999"
            self.assertEqual(list(C.cititori_din_mediu()), ["asistent"])
            with self.assertRaises(ValueError): C.CititorCdp("nu-e-port")
        finally:
            for k, v in vechi.items():
                if v is None: os.environ.pop(k, None)
                else: os.environ[k] = v


if __name__ == "__main__":
    unittest.main()
