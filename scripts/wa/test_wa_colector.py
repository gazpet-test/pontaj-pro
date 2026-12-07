# Teste pentru colector (fara WhatsApp, fara BD): clasificarea randurilor (numitorul complet: nicio categorie nu dispare; randurile de sistem recunoscute
# POZITIV, restul = nerecunoscut), textul pastrat fidel (regula comuna text_canonic; compus / trunchiat semnalate), randurile altei conversatii (id-ul), imbinarea
# instantaneelor unui DOM virtualizat dupa cheie, recitirea imbinata cu prima citire, progresul DOAR dupa persistare si VERIFICAT, erorile izolate pe conversatie,
# codul de iesire al trecerii, identitatea conversatiei din antet. Extractorul JS din browser: scripts/wa/test_wa_extrage_rand.mjs (jsdom).
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_colector as C

NUMAR = "40710000001"


def rand(k, **extra):
    return dict({"id": f"false_{NUMAR}@c.us_{k:04d}", "pre": f"[10:{k % 60:02d}, 06.12.2026] Contact: ", "out": False, "parti": [f"mesaj {k}"], "doc": ""}, **extra)


def sistem(text):
    return {"id": "", "pre": "", "out": False, "parti": [], "doc": "", "brut": text}


class FakeBaza:
    def __init__(self, lista=None, scrie=None, esec_scrie=None, progres=None, esec_lista=None):
        self.apeluri = []; self.lista = lista or []; self.scrie = scrie or {"ok": True, "inserate": 1, "existente": 0, "diferite": []}; self.esec_scrie = esec_scrie
        self.raspuns_progres = progres; self.esec_lista = esec_lista
    def set_json(self, functie):
        self.apeluri.append((functie, None))
        if self.esec_lista: raise self.esec_lista
        return self.lista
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
    def lot(self):
        return [a for f, a in self.apeluri if f == "wa.srv_mesaje_scrie"][0][2][0]


class FakeCititor:
    """Citiri pregatite: lista de raspunsuri (lista de randuri / dict {randuri, incomplet, motiv} / Exception), cate unul pe apel mesaje()."""
    def __init__(self, *citiri, esec_deschidere=None):
        self.citiri = list(citiri); self.esec = esec_deschidere; self.cereri = []; self.deschise = []
    def deschide(self, cont, numar, eticheta=None):
        if self.esec: raise self.esec
        self.deschise.append((cont, numar, eticheta)); return eticheta or numar
    def mesaje(self, n):
        self.cereri.append(n)
        r = self.citiri.pop(0) if self.citiri else []
        if isinstance(r, Exception): raise r
        return r


LISTA = [{"contact_id": 1, "cont": "asistent", "employee_id": 1, "eticheta_wa": "Contact Unu", "numar": NUMAR, "fire_deschise": 1, "reper_cheie": None, "reper_ora": None}]
CU_REPER = [dict(LISTA[0], reper_cheie=f"false_{NUMAR}@c.us_0003", reper_ora="2026-12-06T08:03:00Z")]
TACUT = lambda s: None


class Clasificare(unittest.TestCase):
    def test_categorii(self):
        cat, m, s = C.clasifica_rand(rand(5, out=True), NUMAR)
        self.assertEqual((cat, s), ("persistabile", {"trunchiat": False, "compus": False}))
        self.assertEqual(m, {"cheie_sursa": f"false_{NUMAR}@c.us_0005", "directie": "trimis", "ora_mesaj": "2026-12-06T08:05:00Z", "tip": "text", "text": "mesaj 5"})
        self.assertEqual(C.clasifica_rand(rand(6, doc="Fisa.pdf", parti=[]), NUMAR)[1]["atasament_ref"], "Fisa.pdf")
        self.assertEqual(C.clasifica_rand(rand(6, doc="Fisa.pdf", parti=[]), NUMAR)[1]["tip"], "document")
        self.assertNotIn("text", C.clasifica_rand(rand(6, img=True, parti=[]), NUMAR)[1])
        self.assertEqual(C.clasifica_rand(rand(7, id=""), NUMAR)[0], "cheie_invalida")                   # are ora / text, dar nu are id
        self.assertEqual(C.clasifica_rand(rand(7, id="abc"), NUMAR)[0], "cheie_invalida")
        self.assertEqual(C.clasifica_rand(rand(7, id="trimitere:b0000000-0000-4000-8000-000000000001"), NUMAR)[0], "cheie_invalida")
        self.assertEqual(C.clasifica_rand(rand(7, pre=""), NUMAR)[0], "fara_ora")
        self.assertEqual(C.clasifica_rand(rand(7, pre="[03:30, 29.03.2026] X: "), NUMAR)[0], "fara_ora")     # ora inexistenta
        self.assertEqual(C.clasifica_rand({"eroare": "EVALUARE: Error"}, NUMAR)[0], "eroare_dom")
        self.assertEqual(C.clasifica_rand(None, NUMAR)[0], "eroare_dom")

    def test_randuri_de_sistem_doar_recunoscute_pozitiv(self):
        for t in ("AZI", "Ieri", "Today", "Marți", "06.12.2026", "6/12/26", "6 decembrie 2026", "12 December", "3 mesaje necitite", "1 UNREAD MESSAGE",
                  "Mesajele și apelurile sunt criptate integral. Nimeni din afara acestui chat nu le poate citi."):
            self.assertEqual(C.clasifica_rand(sistem(t), NUMAR)[0], "nemesaj", t)
        # nimic de citit si nerecunoscut = nerecunoscut (r2 P1-1): un mesaj ale carui atribute nu se mai gasesc NU dispare ca „sistem”
        for t in ("Salut", "", None, "AZI la 10", "Ion a schimbat numarul", "06.12.2026 ora 10"):
            self.assertEqual(C.clasifica_rand(sistem(t), NUMAR)[0], "nerecunoscut", t)
        self.assertEqual(C.clasifica_rand({"id": "", "pre": "", "parti": ["Salut"]}, NUMAR)[0], "cheie_invalida")

    def test_text_fidel_regula_comuna(self):
        em, nbsp = chr(0x2003), chr(0xA0)
        cazuri = [(["  x" + em], "  x" + em), (["linia 1\nlinia 2\n"], "linia 1\nlinia 2"), (["a\r\nb  \t"], "a\nb"), ([" " + nbsp + "y" + nbsp], " " + nbsp + "y" + nbsp)]
        for parti, asteptat in cazuri:
            cat, m, s = C.clasifica_rand(rand(9, parti=parti), NUMAR)
            self.assertEqual((m["text"], s["compus"]), (asteptat, False), parti)
            self.assertEqual(m["text"], J.text_canonic("\n".join(parti)))
        cat, m, s = C.clasifica_rand(rand(9, parti=["citat", "raspuns"]), NUMAR)
        self.assertEqual((m["text"], s["compus"]), ("citat\nraspuns", True))                            # mai multe elemente = semnalat, nu lipit cu spatii

    def test_trunchiere_semnalata(self):
        cat, m, s = C.clasifica_rand(rand(8, parti=["x" * 30000]), NUMAR)
        self.assertEqual((cat, s["trunchiat"], len(m["text"])), ("persistabile", True, 20000))
        cat, m, s = C.clasifica_rand(rand(8, doc="d" * 400, parti=[]), NUMAR)
        self.assertEqual((s["trunchiat"], len(m["atasament_ref"])), (True, 300))
        self.assertFalse(C.clasifica_rand(rand(8, parti=["x" * 20000]), NUMAR)[2]["trunchiat"])

    def test_rand_al_altei_conversatii(self):
        self.assertEqual(C.numar_din_cheie(f"false_{NUMAR}@c.us_ABCD"), NUMAR)
        self.assertEqual(C.numar_din_cheie("true_40710000002@c.us_ABCD"), "40710000002")
        self.assertIsNone(C.numar_din_cheie("false_123456789@lid_ABCD"))
        self.assertEqual(C.clasifica_rand(rand(5, id="false_40710000002@c.us_0005"), NUMAR)[0], "straina")
        self.assertEqual(C.clasifica_rand(rand(5, id="false_123456789@lid_0005"), NUMAR)[0], "persistabile")   # format neverificabil din id: ramane antetul

    def test_planifica_numitor_complet(self):
        randuri = [rand(1), sistem("AZI"), sistem("??"), rand(2, id=""), {"eroare": "EVALUARE: x"}, rand(3), rand(3), rand(4, pre=""), rand(5, parti=["y" * 20001]),
                   rand(6, parti=["a", "b"]), rand(7, id="false_40799999999@c.us_0007")]
        p = C.planifica(randuri, None, NUMAR)
        self.assertEqual([m["cheie_sursa"][-4:] for m in p["lot"]], ["0001", "0003", "0005", "0006"])
        n = p["numar"]
        self.assertEqual({k: n[k] for k in C.CATEGORII}, {"persistabile": 5, "nemesaj": 1, "nerecunoscut": 1, "fara_ora": 1, "cheie_invalida": 1, "straina": 1, "eroare_dom": 1})
        self.assertEqual((n["dubluri"], n["trunchiate"], n["compuse"]), (1, 1, 1))
        self.assertEqual(sum(n[c] for c in C.CATEGORII), len(randuri))
        self.assertFalse(p["complet"])
        p = C.planifica([rand(1), sistem("AZI"), rand(3)], f"false_{NUMAR}@c.us_0003", NUMAR)
        self.assertTrue(p["complet"]); self.assertTrue(p["reper_gasit"])
        self.assertFalse(C.planifica([], None, NUMAR)["complet"])                  # zero randuri nu dovedesc nimic
        self.assertFalse(C.planifica([], None, NUMAR)["confirmat_gol"])
        self.assertTrue(C.planifica([sistem("Mesajele și apelurile sunt criptate integral.")], None, NUMAR)["confirmat_gol"])


class Imbinare(unittest.TestCase):
    """DOM virtualizat (r2 P1-3): numarul de randuri randate ramane constant, identitatile se schimba."""
    def test_fereastra_care_aluneca(self):
        toate = [rand(k) for k in range(1, 101)]
        acum, noi, cont = C.imbina([], toate[60:100])
        self.assertEqual((noi, cont), (40, True))
        for start in (40, 20, 0):                                                 # fiecare instantaneu = 40 de randuri (acelasi numar), mai vechi
            acum, noi, cont = C.imbina(acum, toate[start:start + 40])
            self.assertTrue(cont); self.assertEqual(noi, 20)
        self.assertEqual([r["id"] for r in acum], [r["id"] for r in toate])       # nimic pierdut, ordinea pastrata
        self.assertEqual(C.imbina(acum, toate[:40])[1], 0)                        # fara progres dupa identitate

    def test_instantaneu_disjunct_nu_dovedeste_acoperirea(self):
        toate = [rand(k) for k in range(1, 101)]
        acum, _, _ = C.imbina([], toate[60:100])
        acum2, noi, cont = C.imbina(acum, toate[0:40])
        self.assertEqual((noi, cont), (0, False)); self.assertEqual(acum2, acum)

    def test_randurile_fara_cheie_vin_cu_partea_veche(self):
        a = [rand(5), rand(6)]
        acum, noi, cont = C.imbina(a, [sistem("IERI"), rand(4), rand(5)])
        self.assertEqual([r.get("brut") or r["id"][-4:] for r in acum], ["IERI", "0004", "0005", "0006"]); self.assertEqual(noi, 1)


class Colectare(unittest.TestCase):
    def test_normal_progres_dupa_persistare(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(1, 6)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertTrue(r["complet"]); self.assertFalse(r["gol"]); self.assertEqual(r["progres"], "SALVAT"); self.assertTrue(r["reper_mutat"])
        self.assertEqual(c.deschise, [("asistent", NUMAR, "Contact Unu")])
        self.assertEqual(b.functii(), ["wa.srv_mesaje_scrie", "wa.srv_colectare_stare"])   # intai mesajele, apoi progresul
        prog = b.progres()[0]
        self.assertEqual(prog[2], (f"false_{NUMAR}@c.us_0005", "text")); self.assertEqual(prog[3], (True, "bool")); self.assertEqual(prog[4], (False, "bool"))

    def test_reper_gasit_fereastra_normala(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(1, 6)])
        C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertEqual(c.cereri, [40]); self.assertEqual(b.progres()[0][4], (False, "bool"))

    def test_recitirea_se_imbina_cu_prima_citire(self):
        # prima citire: mesajele recente 10..15 (reperul 0003 lipseste); recitirea (DOM virtualizat) aduce 1..12 — fara 13..15; lotul le pastreaza pe toate
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(1, 13)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertEqual(c.cereri, [40, 120]); self.assertFalse(r["gol"]); self.assertTrue(r["complet"])
        self.assertEqual([m["cheie_sursa"][-4:] for m in b.lot()], [f"{k:04d}" for k in range(1, 16)])
        self.assertEqual(b.progres()[0][2], (f"false_{NUMAR}@c.us_0015", "text"))

    def test_gol_reciteste_si_semnaleaza(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(5, 16)])   # reperul 0003 nu e nici in recitire
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertEqual(c.cereri, [40, 120]); self.assertTrue(r["gol"]); self.assertFalse(r["complet"]); self.assertTrue(r["ok"])
        prog = b.progres()[0]
        self.assertEqual(prog[3], (False, "bool")); self.assertEqual(prog[4], (True, "bool")); self.assertIn("GOL:", prog[5][0])
        self.assertEqual(prog[2], (f"false_{NUMAR}@c.us_0015", "text"))   # golul e recunoscut si semnalat; lotul e persistat, reperul merge inainte

    def test_recitire_disjuncta_sau_picata_nu_muta_reperul(self):
        for a_doua in ([rand(k) for k in range(1, 5)], RuntimeError("Target closed")):
            b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], a_doua)
            r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
            self.assertTrue(r["recitire_esuata"]); self.assertFalse(r["gol"]); self.assertFalse(r["complet"])
            self.assertEqual([m["cheie_sursa"][-4:] for m in b.lot()], [f"{k:04d}" for k in range(10, 16)])
            prog = b.progres()[0]
            self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool")); self.assertEqual(prog[4], (False, "bool")); self.assertIn("RECITIRE_ESUATA", prog[5][0])

    def test_citire_incompleta_semnalata_de_cititor(self):
        b = FakeBaza(); c = FakeCititor({"randuri": [rand(k) for k in range(1, 4)], "incomplet": True, "motiv": "DERULARE_DISCONTINUA"})
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["citire_incompleta"]); self.assertFalse(r["complet"]); self.assertFalse(r["reper_mutat"])
        prog = b.progres()[0]
        self.assertEqual(prog[2], (None, "text")); self.assertIn("CITIRE_INCOMPLETA (DERULARE_DISCONTINUA)", prog[5][0])

    def test_prima_citire_picata_sau_invalida(self):
        for prima in (TimeoutError("tab"), None, {"fara": "randuri"}):
            b = FakeBaza(); c = FakeCititor(prima)
            r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
            self.assertFalse(r["ok"]); self.assertIn("CITIRE", r["eroare"])
            self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])
            self.assertEqual(b.progres()[0][2], (None, "text")); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_randuri_ale_altei_conversatii_anuleaza_citirea(self):
        b = FakeBaza(); c = FakeCititor([rand(1), rand(2, id="false_40710000009@c.us_0002"), rand(3)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())

    def test_erori_dom_nu_muta_reperul(self):
        b = FakeBaza(); c = FakeCititor([rand(1), {"eroare": "EVALUARE: Error"}, rand(2)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertFalse(r["complet"]); self.assertEqual(r["eroare_dom"], 1)
        prog = b.progres()[0]
        self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool")); self.assertTrue(prog[5][0].startswith("INCOMPLET")); self.assertIn("eroare_dom 1", prog[5][0])

    def test_rand_nerecunoscut_face_citirea_incompleta(self):
        b = FakeBaza(); c = FakeCititor([rand(1), sistem("Salut"), rand(2)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["complet"]); self.assertEqual(r["nerecunoscut"], 1); self.assertIn("nerecunoscut 1", b.progres()[0][5][0]); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_text_compus_si_trunchiat_raportate(self):
        b = FakeBaza(); c = FakeCititor([rand(1, parti=["z" * 25000]), rand(2, parti=["citat", "raspuns"])])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertEqual((r["trunchiate"], r["compuse"]), (1, 1)); self.assertFalse(r["complet"])
        self.assertIn("trunchiate 1", b.progres()[0][5][0]); self.assertIn("compuse 1", b.progres()[0][5][0])
        self.assertEqual(len(b.lot()[0]["text"]), 20000)

    def test_doar_randuri_nepersistabile_nu_e_conversatie_goala(self):
        b = FakeBaza(); c = FakeCititor([rand(1, pre=""), {"eroare": "x"}, rand(2, id="")])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["complet"]); self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])
        nota = b.progres()[0][5][0]
        self.assertTrue(nota.startswith("NIMIC_PERSISTABIL: 3 randuri")); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_zero_randuri_nu_confirma_conversatia_goala(self):
        b = FakeBaza(); c = FakeCititor([])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["complet"]); self.assertTrue(b.progres()[0][5][0].startswith("ZERO_RANDURI")); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_conversatie_goala_confirmata(self):
        b = FakeBaza(); c = FakeCititor([sistem("Mesajele și apelurile sunt criptate integral.")])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertTrue(r["complet"]); self.assertTrue(b.progres()[0][5][0].startswith("FARA_MESAJE")); self.assertEqual(b.progres()[0][3], (True, "bool"))

    def test_scriere_picata_sau_refuzata_nu_misca_progresul(self):
        for b in (FakeBaza(esec_scrie=J.EroareBaza("conexiune")), FakeBaza(scrie={"ok": False, "cod": "CONFLICT_CHEIE", "pozitie": 1})):
            r = C.colecteaza_conversatia(b, FakeCititor([rand(1)]), CU_REPER[0], n=40, log=TACUT)
            self.assertFalse(r["ok"]); self.assertIn("SCRIERE", r["eroare"])
            self.assertEqual(b.progres()[0][2], (None, "text")); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_progres_refuzat_nu_e_succes(self):
        for raspuns in ({"ok": False, "cod": "REPER_NEPERSISTAT"}, {"ok": False, "cod": "CERERE_INVALIDA"}, J.EroareBaza("conexiune cazuta"), {"nimic": 1}, {"ok": "da"}):
            b = FakeBaza(progres=raspuns); c = FakeCititor([rand(k) for k in range(1, 4)])
            r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
            self.assertFalse(r["ok"], raspuns); self.assertTrue(r["progres"].startswith("NESALVAT"), r["progres"]); self.assertFalse(r["reper_mutat"])

    def test_progres_refuzat_cu_gol_semnaleaza_golul_nesemnalat(self):
        b = FakeBaza(progres=J.EroareBaza("conexiune")); c = FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(5, 16)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertTrue(r["gol"]); self.assertTrue(r["gol_nesemnalat"]); self.assertFalse(r["ok"])

    def test_reper_vechi_e_rezultat_concurent_explicit(self):
        b = FakeBaza(progres={"ok": False, "cod": "REPER_VECHI", "reper_cheie": f"false_{NUMAR}@c.us_0099"}); c = FakeCititor([rand(k) for k in range(1, 4)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertEqual(r["progres"], "REPER_VECHI"); self.assertFalse(r["reper_mutat"])

    def test_deschidere_picata(self):
        b = FakeBaza(); c = FakeCititor([rand(1)], esec_deschidere=RuntimeError("ABORT_WRONG_CHAT"))
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("ABORT_WRONG_CHAT", r["eroare"])
        self.assertEqual(b.functii(), ["wa.srv_colectare_stare"]); self.assertEqual(b.progres()[0][3], (False, "bool"))


class Trecere(unittest.TestCase):
    def test_o_trecere_si_codul_de_iesire(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, cont="owner", numar="40710000002")]
        b = FakeBaza(lista=lista); c = FakeCititor([rand(1)])
        jurnal = []
        t = C.o_trecere(b, {"asistent": c}, n=40, log=jurnal.append)
        rez = t["rezultate"]
        self.assertTrue(t["lista_ok"]); self.assertEqual(b.functii()[:2], ["wa.srv_lacate_expirate", "wa.srv_lista_alba"])   # maturarea intai, apoi lista
        self.assertEqual(len(rez), 2); self.assertTrue(rez[0]["ok"]); self.assertFalse(rez[1]["ok"]); self.assertIn("FARA_CITITOR", rez[1]["eroare"])
        self.assertEqual(C.cod_iesire(t), 1)                                       # o conversatie esuata = cod nenul (r2 P2-2)
        self.assertTrue(all(json.loads(l) for l in jurnal))
        self.assertFalse(any("mesaj 1" in l for l in jurnal))   # jurnalul local nu contine textul mesajelor
        t2 = C.o_trecere(b, {"asistent": FakeCititor([rand(1)])}, n=40, doar_cont="asistent", log=TACUT)
        self.assertEqual(len(t2["rezultate"]), 1); self.assertEqual(C.cod_iesire(t2), 0)

    def test_lista_alba_picata_nu_e_lista_goala(self):
        t = C.o_trecere(FakeBaza(esec_lista=J.EroareBaza("x")), {}, log=TACUT)
        self.assertFalse(t["lista_ok"]); self.assertEqual(C.cod_iesire(t), 3)
        t = C.o_trecere(FakeBaza(lista=[]), {}, log=TACUT)
        self.assertTrue(t["lista_ok"]); self.assertEqual(C.cod_iesire(t), 0)        # lista goala VALIDA = nimic de facut
        self.assertEqual(C.cod_iesire({"lista_ok": True, "rezultate": [{"ok": True, "gol_nesemnalat": True}]}), 1)

    def test_exceptie_neasteptata_nu_opreste_trecerea(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, numar="40710000002")]
        class CititorRau(FakeCititor):
            def deschide(self, cont, numar, eticheta=None):
                if numar == NUMAR: raise SystemError("neasteptat")   # nu e Exception „obisnuita” a cititorului, dar e prinsa de plasa
                return numar
        b = FakeBaza(lista=lista); c = CititorRau([rand(1, id="false_40710000002@c.us_0001")])
        t = C.o_trecere(b, {"asistent": c}, n=40, log=TACUT)
        rez = t["rezultate"]
        self.assertEqual(len(rez), 2); self.assertFalse(rez[0]["ok"]); self.assertTrue(rez[1]["ok"])


class Antet(unittest.TestCase):
    def test_identitate(self):
        self.assertTrue(C.antet_confirma("Contact Unu", NUMAR, "Contact Unu"))
        self.assertTrue(C.antet_confirma("+40 710 000 001", NUMAR, "Alt nume"))
        self.assertTrue(C.antet_confirma(chr(0x202A) + "+40 710 000 001" + chr(0x202C), NUMAR))      # marcajele de directie ale WhatsApp
        self.assertFalse(C.antet_confirma("+44 710 000 001", NUMAR))      # acelasi sufix de 9 cifre, alta tara
        self.assertFalse(C.antet_confirma("+1 710 000 001", NUMAR))
        self.assertFalse(C.antet_confirma("Contact Unu 0710000001", NUMAR))   # cifre intr-un nume: neconcludent = refuz
        self.assertFalse(C.antet_confirma("Contact Unu", NUMAR, "Contact Doi"))
        self.assertFalse(C.antet_confirma("", NUMAR, ""))
        self.assertFalse(C.antet_confirma(None, NUMAR, "Contact Unu"))
        self.assertFalse(C.antet_confirma("+40 710 000 001", "nu-e-numar"))


class Cititor(unittest.TestCase):
    def test_porturi_din_mediu(self):
        vechi = {k: os.environ.pop(k, None) for k in ("WA_CDP_OWNER", "WA_CDP_ASISTENT", "WA_LACAT_TAB_DIR")}
        try:
            self.assertEqual(C.cititori_din_mediu(), {})
            os.environ["WA_CDP_ASISTENT"] = "9999"
            self.assertEqual(list(C.cititori_din_mediu()), ["asistent"])
            with self.assertRaises(ValueError): C.CititorCdp("nu-e-port")
        finally:
            for k, v in vechi.items():
                if v is None: os.environ.pop(k, None)
                else: os.environ[k] = v

    def test_lacatul_tabului(self):
        d = tempfile.mkdtemp(prefix="wa_lacat_")
        a = C.LacatTab(d, "asistent").ia()
        with self.assertRaises(RuntimeError) as cm: C.LacatTab(d, "asistent").ia()
        self.assertIn("TAB_OCUPAT", str(cm.exception))
        C.LacatTab(d, "owner").ia().elibereaza()                                     # alt cont = alt lacat
        a.elibereaza()
        C.LacatTab(d, "asistent").ia().elibereaza()                                  # eliberat = se poate lua din nou
        self.assertIsNone(C.LacatTab(None, "asistent").ia().cale)                    # fara dosar = fara lacat

    def test_extractorul_js_exista_si_e_o_functie(self):
        js = C._js_extractor()
        self.assertTrue(js.startswith("(randuri) =>")); self.assertNotIn("innerText", js)   # textContent: fidel, fara aranjarea vizuala


if __name__ == "__main__":
    unittest.main()
