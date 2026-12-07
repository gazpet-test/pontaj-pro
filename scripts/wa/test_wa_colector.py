# Teste pentru colector (fara WhatsApp, fara BD): clasificarea randurilor (numitorul complet: nicio categorie nu dispare), trunchierea semnalata, planificarea
# lotului, golul, progresul DOAR dupa persistare si VERIFICAT (SALVAT / REPER_VECHI / NESALVAT), erorile la deschidere / citire / recitire / scriere izolate pe
# conversatie, plasa de siguranta a trecerii, maturarea lacatelor, identitatea conversatiei din antet (numarul canonic complet).
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import json, os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_colector as C


def rand(k, **extra):
    return dict({"id": f"false_4071000000@c.us_{k:04d}", "pre": f"[10:{k % 60:02d}, 06.12.2026] Contact: ", "out": False, "tip": "text", "text": f"mesaj {k}", "doc": ""}, **extra)


SISTEM = {"id": "", "pre": "", "out": False, "tip": "altul", "text": "", "doc": ""}


class FakeBaza:
    def __init__(self, lista=None, scrie=None, esec_scrie=None, progres=None):
        self.apeluri = []; self.lista = lista or []; self.scrie = scrie or {"ok": True, "inserate": 1, "existente": 0, "diferite": []}; self.esec_scrie = esec_scrie
        self.raspuns_progres = progres
    def set_json(self, functie):
        self.apeluri.append((functie, None)); return self.lista
    def apel(self, functie, argumente):
        self.apeluri.append((functie, argumente))
        if functie == "wa.srv_mesaje_scrie":
            if self.esec_scrie: raise self.esec_scrie
            return self.scrie
        if functie == "wa.srv_lacate_expirate": return {"ok": True, "incerte": 0, "ids": []}
        if functie == "wa.srv_colectare_stare" and self.raspuns_progres is not None:
            if isinstance(self.raspuns_progres, Exception): raise self.raspuns_progres
            return self.raspuns_progres
        return {"ok": True}
    def progres(self):
        return [a for f, a in self.apeluri if f == "wa.srv_colectare_stare"]
    def functii(self):
        return [f for f, _ in self.apeluri]


class FakeCititor:
    def __init__(self, randuri, esec_deschidere=None, esec_citire=None, esec_recitire=None, randuri_mari=None):
        self.randuri = randuri; self.esec = esec_deschidere; self.esec_citire = esec_citire; self.esec_recitire = esec_recitire
        self.randuri_mari = randuri_mari; self.cereri = []; self.deschise = []
    def deschide(self, cont, numar, eticheta=None):
        if self.esec: raise self.esec
        self.deschise.append((cont, numar, eticheta)); return eticheta or numar
    def mesaje(self, n):
        self.cereri.append(n)
        if len(self.cereri) == 1 and self.esec_citire: raise self.esec_citire
        if len(self.cereri) == 2 and self.esec_recitire: raise self.esec_recitire
        sursa = self.randuri_mari if (len(self.cereri) == 2 and self.randuri_mari is not None) else self.randuri
        return sursa[-n:]


LISTA = [{"contact_id": 1, "cont": "asistent", "employee_id": 1, "eticheta_wa": "Contact Unu", "numar": "40710000001", "fire_deschise": 1, "reper_cheie": None, "reper_ora": None}]
CU_REPER = [dict(LISTA[0], reper_cheie="false_4071000000@c.us_0003", reper_ora="2026-12-06T08:03:00Z")]
TACUT = lambda s: None


class Clasificare(unittest.TestCase):
    def test_categorii(self):
        cat, m, tr = C.clasifica_rand(rand(5, out=True))
        self.assertEqual((cat, tr), ("persistabile", False))
        self.assertEqual(m, {"cheie_sursa": "false_4071000000@c.us_0005", "directie": "trimis", "ora_mesaj": "2026-12-06T08:05:00Z", "tip": "text", "text": "mesaj 5"})
        self.assertEqual(C.clasifica_rand(rand(6, tip="document", doc="Fisa.pdf", text=""))[1]["atasament_ref"], "Fisa.pdf")
        self.assertNotIn("text", C.clasifica_rand(rand(6, tip="poza", text=""))[1])
        self.assertEqual(C.clasifica_rand(SISTEM)[0], "nemesaj")                                       # rand de sistem: fara id si fara ora
        self.assertEqual(C.clasifica_rand(rand(7, id=""))[0], "cheie_invalida")                        # are ora, dar nu are id
        self.assertEqual(C.clasifica_rand(rand(7, id="abc"))[0], "cheie_invalida")
        self.assertEqual(C.clasifica_rand(rand(7, id="trimitere:b0000000-0000-4000-8000-000000000001"))[0], "cheie_invalida")
        self.assertEqual(C.clasifica_rand(rand(7, pre=""))[0], "fara_ora")
        self.assertEqual(C.clasifica_rand(rand(7, pre="[03:30, 29.03.2026] X: "))[0], "fara_ora")      # ora inexistenta (saltul de primavara)
        self.assertEqual(C.clasifica_rand({"eroare": "EVALUARE: Error"})[0], "eroare_dom")
        self.assertEqual(C.clasifica_rand(None)[0], "eroare_dom")
        self.assertEqual(C.clasifica_rand(rand(7, tip="necunoscut"))[1]["tip"], "altul")

    def test_trunchiere_semnalata(self):
        cat, m, tr = C.clasifica_rand(rand(8, text="x" * 30000))
        self.assertEqual((cat, tr, len(m["text"])), ("persistabile", True, 20000))
        cat, m, tr = C.clasifica_rand(rand(8, doc="d" * 400, tip="document"))
        self.assertEqual((tr, len(m["atasament_ref"])), (True, 300))
        self.assertFalse(C.clasifica_rand(rand(8, text="x" * 20000))[2])

    def test_planifica_numitor_complet(self):
        randuri = [rand(1), SISTEM, rand(2, id=""), {"eroare": "EVALUARE: x"}, rand(3), rand(3), rand(4, pre=""), rand(5, text="y" * 20001)]
        p = C.planifica(randuri, None)
        self.assertEqual([m["cheie_sursa"][-4:] for m in p["lot"]], ["0001", "0003", "0005"])
        n = p["numar"]
        self.assertEqual((n["persistabile"], n["nemesaj"], n["cheie_invalida"], n["eroare_dom"], n["fara_ora"], n["dubluri"], n["trunchiate"]), (4, 1, 1, 1, 1, 1, 1))
        self.assertEqual(sum(n[c] for c in C.CATEGORII), len(randuri))
        self.assertFalse(p["complet"]); self.assertTrue(p["reper_gasit"]); self.assertEqual(p["reper_nou"]["cheie_sursa"][-4:], "0005")
        p = C.planifica([rand(1), SISTEM, rand(3)], "false_4071000000@c.us_0003")
        self.assertTrue(p["complet"]); self.assertTrue(p["reper_gasit"])
        self.assertFalse(C.planifica([rand(1)], "false_4071000000@c.us_0000")["reper_gasit"])
        self.assertIsNone(C.planifica([], None)["reper_nou"])


class Antet(unittest.TestCase):
    def test_identitate(self):
        self.assertTrue(C.antet_confirma("Contact Unu", "40710000001", "Contact Unu"))
        self.assertTrue(C.antet_confirma("+40 710 000 001", "40710000001", "Alt nume"))
        self.assertTrue(C.antet_confirma(chr(0x202A) + "+40 710 000 001" + chr(0x202C), "40710000001"))      # marcajele de directie ale WhatsApp
        self.assertFalse(C.antet_confirma("+44 710 000 001", "40710000001"))      # acelasi sufix de 9 cifre, alta tara (r1 P2-4)
        self.assertFalse(C.antet_confirma("+1 710 000 001", "40710000001"))
        self.assertFalse(C.antet_confirma("Contact Unu 0710000001", "40710000001"))   # cifre intr-un nume: neconcludent = refuz
        self.assertFalse(C.antet_confirma("Contact Unu", "40710000001", "Contact Doi"))
        self.assertFalse(C.antet_confirma("", "40710000001", ""))
        self.assertFalse(C.antet_confirma(None, "40710000001", "Contact Unu"))
        self.assertFalse(C.antet_confirma("+40 710 000 001", "nu-e-numar"))


class Colectare(unittest.TestCase):
    def test_normal_progres_dupa_persistare(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(1, 6)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertTrue(r["complet"]); self.assertFalse(r["gol"]); self.assertEqual(r["progres"], "SALVAT"); self.assertTrue(r["reper_mutat"])
        self.assertEqual(c.deschise, [("asistent", "40710000001", "Contact Unu")])
        self.assertEqual(b.functii(), ["wa.srv_mesaje_scrie", "wa.srv_colectare_stare"])   # intai mesajele, apoi progresul
        prog = b.progres()[0]
        self.assertEqual(prog[2], ("false_4071000000@c.us_0005", "text")); self.assertEqual(prog[3], (True, "bool")); self.assertEqual(prog[4], (False, "bool"))

    def test_reper_gasit_fereastra_normala(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(1, 6)])
        C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertEqual(c.cereri, [40]); self.assertEqual(b.progres()[0][4], (False, "bool"))

    def test_gol_reciteste_si_semnaleaza(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)])   # reperul 0003 nu mai e in fereastra
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertEqual(c.cereri, [40, 120]); self.assertTrue(r["gol"]); self.assertFalse(r["complet"]); self.assertTrue(r["ok"])
        prog = b.progres()[0]
        self.assertEqual(prog[3], (False, "bool")); self.assertEqual(prog[4], (True, "bool")); self.assertIn("GOL:", prog[5][0])
        self.assertEqual(prog[2], ("false_4071000000@c.us_0015", "text"))   # golul e recunoscut si semnalat; lotul e persistat, reperul merge inainte

    def test_prima_citire_picata(self):
        b = FakeBaza(); c = FakeCititor([rand(1)], esec_citire=TimeoutError("tab"))
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("CITIRE", r["eroare"])
        self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])
        prog = b.progres()[0]
        self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool"))   # reperul ramane cel vechi

    def test_recitirea_picata_persista_dar_nu_muta_reperul(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], esec_recitire=RuntimeError("Target closed"))
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertEqual(c.cereri, [40, 120]); self.assertTrue(r["recitire_esuata"]); self.assertFalse(r["gol"]); self.assertFalse(r["complet"])
        self.assertEqual(b.functii(), ["wa.srv_mesaje_scrie", "wa.srv_colectare_stare"])
        prog = b.progres()[0]
        self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool")); self.assertEqual(prog[4], (False, "bool"))
        self.assertIn("RECITIRE_ESUATA", prog[5][0]); self.assertFalse(r["reper_mutat"])

    def test_erori_dom_nu_muta_reperul(self):
        b = FakeBaza(); c = FakeCititor([rand(1), {"eroare": "EVALUARE: Error"}, rand(2)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertFalse(r["complet"]); self.assertEqual(r["eroare_dom"], 1)
        prog = b.progres()[0]
        self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool")); self.assertTrue(prog[5][0].startswith("INCOMPLET"))
        self.assertIn("eroare_dom 1", prog[5][0])

    def test_rand_fara_ora_raportat_reperul_merge(self):
        b = FakeBaza(); c = FakeCititor([rand(1), rand(2, pre=""), rand(3)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["complet"]); self.assertEqual(r["fara_ora"], 1)
        prog = b.progres()[0]
        self.assertEqual(prog[2], ("false_4071000000@c.us_0003", "text")); self.assertEqual(prog[3], (False, "bool")); self.assertIn("fara_ora 1", prog[5][0])

    def test_trunchiere_raportata(self):
        b = FakeBaza(); c = FakeCititor([rand(1, text="z" * 25000)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertEqual(r["trunchiate"], 1); self.assertFalse(r["complet"]); self.assertIn("trunchiate 1", b.progres()[0][5][0])
        self.assertEqual(len([a for f, a in b.apeluri if f == "wa.srv_mesaje_scrie"][0][2][0][0]["text"]), 20000)

    def test_doar_randuri_nepersistabile_nu_e_conversatie_goala(self):
        b = FakeBaza(); c = FakeCititor([rand(1, pre=""), {"eroare": "x"}, rand(2, id="")])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["complet"]); self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])
        nota = b.progres()[0][5][0]
        self.assertTrue(nota.startswith("NIMIC_PERSISTABIL: 3 randuri")); self.assertNotIn("FARA_MESAJE", nota); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_conversatie_goala(self):
        b = FakeBaza(); c = FakeCititor([])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertTrue(r["complet"]); self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])
        self.assertTrue(b.progres()[0][5][0].startswith("FARA_MESAJE")); self.assertEqual(b.progres()[0][3], (True, "bool"))

    def test_scriere_picata_nu_misca_progresul(self):
        b = FakeBaza(esec_scrie=J.EroareBaza("conexiune")); c = FakeCititor([rand(1)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("SCRIERE", r["eroare"])
        prog = b.progres()[0]
        self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool"))

    def test_raspuns_de_refuz_la_scriere(self):
        b = FakeBaza(scrie={"ok": False, "cod": "CONFLICT_CHEIE", "pozitie": 1}); c = FakeCititor([rand(1)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("CONFLICT_CHEIE", r["eroare"]); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_progres_refuzat_nu_e_succes(self):
        for raspuns in ({"ok": False, "cod": "REPER_NEPERSISTAT"}, {"ok": False, "cod": "CERERE_INVALIDA"}, J.EroareBaza("conexiune cazuta"), None, {"ok": "da"}):
            b = FakeBaza(progres=raspuns if raspuns is not None else {"nimic": 1}); c = FakeCititor([rand(k) for k in range(1, 4)])
            r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
            self.assertFalse(r["ok"], raspuns); self.assertTrue(r["progres"].startswith("NESALVAT"), r["progres"]); self.assertFalse(r["reper_mutat"])

    def test_progres_refuzat_cu_gol_semnaleaza_golul_nesemnalat(self):
        b = FakeBaza(progres=J.EroareBaza("conexiune")); c = FakeCititor([rand(k) for k in range(10, 16)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertTrue(r["gol"]); self.assertTrue(r["gol_nesemnalat"]); self.assertFalse(r["ok"])

    def test_reper_vechi_e_rezultat_concurent_explicit(self):
        b = FakeBaza(progres={"ok": False, "cod": "REPER_VECHI", "reper_cheie": "false_4071000000@c.us_0099"}); c = FakeCititor([rand(k) for k in range(1, 4)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertEqual(r["progres"], "REPER_VECHI"); self.assertFalse(r["reper_mutat"])

    def test_deschidere_picata(self):
        b = FakeBaza(); c = FakeCititor([rand(1)], esec_deschidere=RuntimeError("ABORT_WRONG_CHAT"))
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("ABORT_WRONG_CHAT", r["eroare"])
        self.assertEqual(b.functii(), ["wa.srv_colectare_stare"]); self.assertEqual(b.progres()[0][3], (False, "bool"))


class Trecere(unittest.TestCase):
    def test_o_trecere(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, cont="owner", numar="40710000002")]
        b = FakeBaza(lista=lista); c = FakeCititor([rand(1)])
        jurnal = []
        rez = C.o_trecere(b, {"asistent": c}, n=40, log=jurnal.append)
        self.assertEqual(b.functii()[:2], ["wa.srv_lacate_expirate", "wa.srv_lista_alba"])   # maturarea intai, apoi lista
        self.assertEqual(len(rez), 2); self.assertTrue(rez[0]["ok"]); self.assertFalse(rez[1]["ok"]); self.assertIn("FARA_CITITOR", rez[1]["eroare"])
        self.assertTrue(all(json.loads(l) for l in jurnal))
        self.assertFalse(any("mesaj 1" in l for l in jurnal))   # jurnalul local nu contine textul mesajelor
        self.assertEqual(len(C.o_trecere(b, {"asistent": c}, n=40, doar_cont="asistent", log=TACUT)), 1)

    def test_exceptie_neasteptata_nu_opreste_trecerea(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, numar="40710000002")]
        class CititorRau(FakeCititor):
            def mesaje(self, n):
                self.cereri.append(n)
                return None if len(self.cereri) == 1 else [rand(1)]     # primul contact: raspuns invalid (nu e lista) → TypeError in planificare
        b = FakeBaza(lista=lista); c = CititorRau([])
        rez = C.o_trecere(b, {"asistent": c}, n=40, log=TACUT)
        self.assertEqual(len(rez), 2); self.assertFalse(rez[0]["ok"]); self.assertIn("NEASTEPTAT", rez[0]["eroare"]); self.assertTrue(rez[1]["ok"])

    def test_lista_alba_picata(self):
        class B(FakeBaza):
            def set_json(self, functie): raise J.EroareBaza("x")
        self.assertEqual(C.o_trecere(B(), {}, log=TACUT), [])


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
