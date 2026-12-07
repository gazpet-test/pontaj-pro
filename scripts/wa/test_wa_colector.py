# Teste pentru colector (fara WhatsApp, fara BD): clasificarea randurilor (numitorul complet; sistem doar recunoscut pozitiv; id + ora fara continut =
# nerecunoscut), textul fidel (regula comuna), identitatea (JID-ul conversatiei fixat, randurile altei conversatii), imbinarea COMPLETA a instantaneelor
# (nimic dupa ancora nu se pierde; conflicte; discontinuitate), reperul pastrat pe citiri necurate (si pe doua treceri), recitirea adaugata, progresul
# verificat, codul de iesire (0 / 4 / 1 / 3), cititorul real pe o pagina falsa (captura atomica, limita derularii, inceputul confirmat), lacatul obligatoriu.
# Extractorul JS din browser: scripts/wa/test_wa_extrage_rand.mjs (jsdom).
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_colector as C

NUMAR = "40710000001"
CRIPTARE = "Mesajele și apelurile sunt criptate integral."


def rand(k, **extra):
    return dict({"id": f"false_{NUMAR}@c.us_{k:04d}", "pre": f"[10:{k % 60:02d}, 06.12.2026] Contact: ", "out": False, "parti": [f"mesaj {k}"], "doc": ""}, **extra)


def sistem(text):
    return {"id": "", "pre": "", "out": False, "parti": [], "doc": "", "brut": text}


def ids(lot):
    return [m["cheie_sursa"][-4:] for m in lot]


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
    """Citiri pregatite, cate una pe apel mesaje(): lista de randuri (un instantaneu) / {instantanee, incomplet, motiv} / Exception."""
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
        cat, m, s, jid = C.clasifica_rand(rand(5, out=True), NUMAR)
        self.assertEqual((cat, s["trunchiat"], s["compus"], jid), ("persistabile", False, False, f"{NUMAR}@c.us")); self.assertRegex(s["amprenta"], r"^[0-9a-f]{64}$")
        self.assertEqual(m, {"cheie_sursa": f"false_{NUMAR}@c.us_0005", "directie": "trimis", "ora_mesaj": "2026-12-06T08:05:00Z", "tip": "text", "text": "mesaj 5"})
        m = C.clasifica_rand(rand(6, doc="Fisa.pdf", parti=[]), NUMAR)[1]
        self.assertEqual((m["tip"], m["atasament_ref"]), ("document", "Fisa.pdf"))
        self.assertEqual(C.clasifica_rand(rand(6, img=True, parti=[]), NUMAR)[1]["tip"], "poza")
        self.assertEqual(C.clasifica_rand(rand(7, id=""), NUMAR)[0], "cheie_invalida")
        self.assertEqual(C.clasifica_rand(rand(7, id="abcdefgh"), NUMAR)[0], "cheie_invalida")                 # id fara conversatie citibila
        self.assertEqual(C.clasifica_rand(rand(7, id="trimitere:b0000000-0000-4000-8000-000000000001"), NUMAR)[0], "cheie_invalida")
        self.assertEqual(C.clasifica_rand(rand(7, pre=""), NUMAR)[0], "fara_ora")
        self.assertEqual(C.clasifica_rand(rand(7, pre="[03:30, 29.03.2026] X: "), NUMAR)[0], "fara_ora")
        self.assertEqual(C.clasifica_rand({"eroare": "EVALUARE: Error"}, NUMAR)[0], "eroare_dom")
        self.assertEqual(C.clasifica_rand(None, NUMAR)[0], "eroare_dom")

    def test_mesaj_fara_continut_extras_e_nerecunoscut(self):
        # id + ora valide, dar niciun text / media extras (selector rupt, mesaj neincarcat): NU e persistabil complet (r3 P1-2)
        self.assertEqual(C.clasifica_rand(rand(8, parti=[]), NUMAR)[0], "nerecunoscut")
        self.assertEqual(C.clasifica_rand(rand(8, parti=[], brut="Acest mesaj a fost sters"), NUMAR)[0], "nerecunoscut")

    def test_randuri_de_sistem_doar_recunoscute_pozitiv(self):
        for t in ("AZI", "Ieri", "Today", "Marți", "06.12.2026", "6/12/26", "6 decembrie 2026", "12 December", "3 mesaje necitite", "1 UNREAD MESSAGE", CRIPTARE + " Nimeni altcineva."):
            self.assertEqual(C.clasifica_rand(sistem(t), NUMAR)[0], "nemesaj", t)
        for t in ("Salut", "", None, "AZI la 10", "Ion a schimbat numarul", "06.12.2026 ora 10"):
            self.assertEqual(C.clasifica_rand(sistem(t), NUMAR)[0], "nerecunoscut", t)

    def test_text_fidel_regula_comuna(self):
        em, nbsp = chr(0x2003), chr(0xA0)
        for parti, asteptat in ((["  x" + em], "  x" + em), (["linia 1\nlinia 2\n"], "linia 1\nlinia 2"), (["a\r\nb  \t"], "a\nb"), ([" " + nbsp + "y" + nbsp], " " + nbsp + "y" + nbsp)):
            m, s = C.clasifica_rand(rand(9, parti=parti), NUMAR)[1:3]
            self.assertEqual((m["text"], s["compus"]), (asteptat, False), parti)
        m, s = C.clasifica_rand(rand(9, parti=["citat", "raspuns"]), NUMAR)[1:3]
        self.assertEqual((m["text"], s["compus"]), ("citat\nraspuns", True))

    def test_trunchiere_semnalata(self):
        cat, m, s, _ = C.clasifica_rand(rand(8, parti=["x" * 30000]), NUMAR)
        self.assertEqual((cat, s["trunchiat"], len(m["text"])), ("persistabile", True, 20000))
        cat, m, s, _ = C.clasifica_rand(rand(8, doc="d" * 400, parti=[]), NUMAR)
        self.assertEqual((s["trunchiat"], len(m["atasament_ref"])), (True, 300))

    def test_identitate_jid(self):
        self.assertEqual(C.jid_din_cheie(f"false_{NUMAR}@c.us_ABCD"), f"{NUMAR}@c.us")
        self.assertEqual(C.jid_din_cheie("true_123456789012345@lid_3EB0AB"), "123456789012345@lid")
        self.assertIsNone(C.jid_din_cheie("ceva_fara_jid"))
        self.assertEqual(C.clasifica_rand(rand(5, id="false_40710000002@c.us_0005"), NUMAR)[0], "straina")         # alt numar
        self.assertEqual(C.clasifica_rand(rand(5, id="false_111111111@lid_0005"), NUMAR, "222222222@lid")[0], "straina")   # alt @lid decat cel fixat
        self.assertEqual(C.clasifica_rand(rand(5, id="false_111111111@lid_0005"), NUMAR, "111111111@lid")[0], "persistabile")


class Imbinare(unittest.TestCase):
    def test_imbinarea_completa_a_cheilor(self):
        self.assertEqual(C.imbina_chei(["A", "B"], ["A", "B", "C"]), (["A", "B", "C"], 1, True))           # dupa ancora: nu se pierde (r3 P1-1)
        self.assertEqual(C.imbina_chei(["B", "C"], ["A", "B", "C"]), (["A", "B", "C"], 1, True))           # inainte de ancora
        self.assertEqual(C.imbina_chei(["A", "C"], ["A", "B", "C"]), (["A", "B", "C"], 1, True))           # intre ancore
        self.assertEqual(C.imbina_chei(["C", "D"], ["A", "B", "C", "D", "E"]), (["A", "B", "C", "D", "E"], 3, True))
        self.assertEqual(C.imbina_chei(["A", "B"], ["X", "Y"]), (["A", "B"], 0, False))
        self.assertEqual(C.imbina_chei([], ["A", None, "B", "A"]), (["A", "B"], 2, True))

    def test_fereastra_care_aluneca(self):
        toate = [rand(k) for k in range(1, 101)]
        inst = [toate[60:100], toate[40:80], toate[20:60], toate[0:40]]                     # 40 de randuri randate mereu, identitati diferite
        p = C.planifica(inst, None, NUMAR)
        self.assertEqual(ids(p["lot"]), [f"{k:04d}" for k in range(1, 101)]); self.assertTrue(p["curat"]); self.assertEqual(p["citite"], 160)

    def test_randurile_problematice_dupa_ancora_sunt_numarate(self):
        a = [rand(1), rand(2)]
        for extra, cat in (({"eroare": "EVALUARE: x"}, "eroare_dom"), (rand(3, id="false_40799999999@c.us_0003"), "straina"), (sistem("??"), "nerecunoscut")):
            p = C.planifica([a, [rand(1), rand(2), extra]], None, NUMAR)
            self.assertEqual(p["numar"][cat], 1, cat); self.assertFalse(p["complet"]); self.assertFalse(p["curat"])
        p = C.planifica([a, [rand(1), rand(2), rand(3)]], None, NUMAR)
        self.assertEqual(ids(p["lot"]), ["0001", "0002", "0003"])                              # mesajul nou de dupa ancora intra in lot

    def test_semnalele_cumulate_si_amprenta_inainte_de_trunchiere(self):
        # r4 P1-2: aceeasi cheie, continut integral diferit dar identic dupa trunchiere = conflict; textul compus intr-un singur instantaneu ramane semnalat
        p = C.planifica([[rand(1, parti=["x" * 20000])], [rand(1, parti=["x" * 20000 + "Y"])]], None, NUMAR)
        self.assertEqual(p["numar"]["conflicte"], 1); self.assertFalse(p["complet"])
        p = C.planifica([[rand(1, parti=["a\nb"])], [rand(1, parti=["a", "b"])]], None, NUMAR)
        self.assertEqual((p["numar"]["conflicte"], p["numar"]["compuse"]), (0, 1)); self.assertFalse(p["complet"])
        p = C.planifica([[rand(1, parti=["y" * 20001])], [rand(1, parti=["y" * 20001])]], None, NUMAR)
        self.assertEqual((p["numar"]["conflicte"], p["numar"]["trunchiate"]), (0, 1))

    def test_conflict_si_discontinuitate(self):
        p = C.planifica([[rand(1), rand(2)], [rand(1), rand(2, parti=["alt text"])]], None, NUMAR)
        self.assertEqual(p["numar"]["conflicte"], 1); self.assertFalse(p["curat"])
        p = C.planifica([[rand(5), rand(6)], [rand(1), rand(2)]], None, NUMAR)
        self.assertEqual(p["numar"]["discontinuu"], 1); self.assertFalse(p["curat"])

    def test_jid_fixat_de_primul_instantaneu(self):
        a = [rand(1, id="false_111111111@lid_0001"), rand(2, id="false_111111111@lid_0002")]
        b = [rand(1, id="false_111111111@lid_0001"), rand(3, id="false_222222222@lid_0003")]   # rand al altei conversatii @lid in al doilea instantaneu
        p = C.planifica([a, b], None, NUMAR)
        self.assertEqual(p["jid"], "111111111@lid"); self.assertEqual(p["numar"]["straina"], 1)

    def test_numitor_complet(self):
        randuri = [rand(1), sistem("AZI"), sistem("??"), rand(2, id=""), {"eroare": "EVALUARE: x"}, rand(3), rand(4, pre=""), rand(5, parti=["y" * 20001]), rand(6, parti=["a", "b"]), rand(7, parti=[])]
        p = C.planifica(randuri, None, NUMAR)
        n = p["numar"]
        self.assertEqual({k: n[k] for k in C.CATEGORII}, {"persistabile": 4, "nemesaj": 1, "nerecunoscut": 2, "fara_ora": 1, "cheie_invalida": 1, "straina": 0, "eroare_dom": 1})
        self.assertEqual(sum(n[c] for c in C.CATEGORII), len(randuri)); self.assertEqual((n["trunchiate"], n["compuse"]), (1, 1))
        self.assertFalse(C.planifica([], None, NUMAR)["complet"]); self.assertFalse(C.planifica([], None, NUMAR)["confirmat_gol"])
        self.assertTrue(C.planifica([sistem(CRIPTARE)], None, NUMAR)["confirmat_gol"])


class Colectare(unittest.TestCase):
    def test_normal_progres_dupa_persistare(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(1, 6)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertTrue(r["complet"]); self.assertEqual(r["progres"], "SALVAT"); self.assertTrue(r["reper_mutat"])
        self.assertEqual(b.functii(), ["wa.srv_mesaje_scrie", "wa.srv_colectare_stare"])
        prog = b.progres()[0]
        self.assertEqual(prog[2], (f"false_{NUMAR}@c.us_0005", "text")); self.assertEqual(prog[3], (True, "bool")); self.assertEqual(prog[4], (False, "bool"))

    def test_recitirea_se_adauga_la_prima_citire(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(1, 13)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertEqual(c.cereri, [40, 120]); self.assertFalse(r["gol"]); self.assertTrue(r["complet"])
        self.assertEqual(ids(b.lot()), [f"{k:04d}" for k in range(1, 16)])

    def test_gol_reciteste_si_semnaleaza(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(5, 16)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
        self.assertTrue(r["gol"]); self.assertFalse(r["complet"]); self.assertTrue(r["ok"])
        prog = b.progres()[0]
        self.assertEqual(prog[4], (True, "bool")); self.assertIn("GOL:", prog[5][0]); self.assertEqual(prog[2], (f"false_{NUMAR}@c.us_0015", "text"))

    def test_recitire_disjuncta_sau_picata_nu_muta_reperul(self):
        for a_doua in ([rand(k) for k in range(1, 5)], RuntimeError("Target closed")):
            b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], a_doua)
            r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT)
            self.assertFalse(r["gol"]); self.assertFalse(r["complet"]); self.assertFalse(r["reper_mutat"])
            self.assertTrue(set(f"{k:04d}" for k in range(10, 16)) <= set(ids(b.lot())))
            prog = b.progres()[0]
            self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool")); self.assertEqual(prog[4], (False, "bool"))

    def test_citire_incompleta_semnalata_de_cititor(self):
        for motiv in ("DERULARE_DISCONTINUA", "LIMITA_DERULARE", "INCEPUT_NECONFIRMAT"):
            b = FakeBaza(); c = FakeCititor({"instantanee": [[rand(k) for k in range(1, 4)]], "incomplet": True, "motiv": motiv})
            r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
            self.assertFalse(r["complet"]); self.assertFalse(r["reper_mutat"]); self.assertIn(f"CITIRE_INCOMPLETA ({motiv})", b.progres()[0][5][0])

    def test_lipsa_semnalata_durabil_starea_transportata_intre_treceri(self):
        # BD falsa CU STARE: progresul salvat la trecerea 1 e cel citit de lista alba la trecerea 2 (r4 P1-1: fara reper introdus artificial)
        class BazaCuStare(FakeBaza):
            def __init__(self):
                super().__init__(); self.stare = {"reper": None, "gol_semnalat": False, "gol_nota": None, "reusita": False}
            def set_json(self, functie):
                self.apeluri.append((functie, None)); return [dict(LISTA[0], reper_cheie=self.stare["reper"])]
            def apel(self, functie, argumente):
                if functie == "wa.srv_colectare_stare":
                    self.apeluri.append((functie, argumente))
                    reper, reusita, gol, nota = argumente[2][0], argumente[3][0], argumente[4][0], argumente[5][0]
                    if reper is not None: self.stare["reper"] = reper                    # coalesce, ca in BD
                    if gol: self.stare["gol_semnalat"] = True; self.stare["gol_nota"] = nota
                    if reusita: self.stare["reusita"] = True
                    return {"ok": True}
                return super().apel(functie, argumente)
        b = BazaCuStare()
        t1 = C.o_trecere(b, {"asistent": FakeCititor([rand(1), sistem("??"), rand(3)])}, n=40, log=TACUT)
        r1 = t1["rezultate"][0]
        self.assertFalse(r1["reper_mutat"]); self.assertEqual(r1["lipsa_semnalata"], 1); self.assertTrue(r1["gol"])
        self.assertTrue(b.stare["gol_semnalat"]); self.assertIn("LIPSA_SEMNALATA: 1", b.stare["gol_nota"]); self.assertIsNone(b.stare["reper"])
        self.assertEqual(C.cod_iesire(t1), 4)
        # trecerea 2: randul problematic a disparut din fereastra; lipsa e DEJA semnalata durabil in BD (nu poate fi ascunsa de o trecere curata)
        t2 = C.o_trecere(b, {"asistent": FakeCititor([sistem(CRIPTARE), rand(3), rand(4)])}, n=40, log=TACUT)
        self.assertTrue(t2["rezultate"][0]["complet"]); self.assertTrue(b.stare["gol_semnalat"]); self.assertIn("LIPSA_SEMNALATA", b.stare["gol_nota"])
        for problema in ([rand(1), rand(2, pre=""), rand(3)], [rand(1), rand(2, id="x" * 8), rand(3)], [rand(1), {"eroare": "x"}, rand(3)], [rand(1), rand(2, parti=[]), rand(3)]):
            b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor(problema), LISTA[0], n=40, log=TACUT)
            self.assertFalse(r["reper_mutat"]); self.assertEqual(b.progres()[0][2], (None, "text")); self.assertEqual(b.progres()[0][4], (True, "bool"))
            self.assertIn("LIPSA_SEMNALATA: 1", b.progres()[0][5][0])

    def test_lid_confirmat_doar_prin_titlul_numeric(self):
        lid = [rand(1, id="false_111111111@lid_0001"), rand(2, id="false_111111111@lid_0002")]
        class Cit(FakeCititor):
            titlu_numeric = False
        b = FakeBaza(); r = C.colecteaza_conversatia(b, Cit(list(lid)), LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())
        Cit.titlu_numeric = True
        b = FakeBaza(); r = C.colecteaza_conversatia(b, Cit(list(lid)), LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertIn("wa.srv_mesaje_scrie", b.functii())

    def test_trunchierea_si_textul_compus_nu_blocheaza_reperul_dar_sunt_semnalate(self):
        b = FakeBaza(); c = FakeCititor([rand(1, parti=["z" * 25000]), rand(2, parti=["citat", "raspuns"])])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertEqual((r["trunchiate"], r["compuse"]), (1, 1)); self.assertFalse(r["complet"]); self.assertTrue(r["reper_mutat"])
        self.assertIn("trunchiate 1", b.progres()[0][5][0]); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_randuri_ale_altei_conversatii_anuleaza_citirea(self):
        b = FakeBaza(); c = FakeCititor([rand(1), rand(2, id="false_40710000009@c.us_0002"), rand(3)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())

    def test_prima_citire_picata_sau_invalida(self):
        for prima in (TimeoutError("tab"), None, {"fara": "instantanee"}, {"instantanee": []}):
            b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor(prima), CU_REPER[0], n=40, log=TACUT)
            self.assertFalse(r["ok"]); self.assertIn("CITIRE", r["eroare"]); self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])

    def test_goala_confirmata_vs_zero_randuri_vs_nepersistabile(self):
        b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor([sistem(CRIPTARE)]), LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["complet"]); self.assertTrue(b.progres()[0][5][0].startswith("FARA_MESAJE"))
        b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor([]), LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["complet"]); self.assertTrue(b.progres()[0][5][0].startswith("ZERO_RANDURI"))
        b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor([rand(1, pre=""), {"eroare": "x"}]), LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["complet"]); self.assertTrue(b.progres()[0][5][0].startswith("NIMIC_PERSISTABIL: 2 randuri"))

    def test_scriere_picata_sau_refuzata_nu_misca_progresul(self):
        for b in (FakeBaza(esec_scrie=J.EroareBaza("conexiune")), FakeBaza(scrie={"ok": False, "cod": "CONFLICT_CHEIE", "pozitie": 1})):
            r = C.colecteaza_conversatia(b, FakeCititor([rand(1)]), CU_REPER[0], n=40, log=TACUT)
            self.assertFalse(r["ok"]); self.assertIn("SCRIERE", r["eroare"]); self.assertEqual(b.progres()[0][2], (None, "text"))

    def test_progres_refuzat_nu_e_succes(self):
        for raspuns in ({"ok": False, "cod": "REPER_NEPERSISTAT"}, J.EroareBaza("conexiune cazuta"), {"nimic": 1}, {"ok": "da"}):
            b = FakeBaza(progres=raspuns); r = C.colecteaza_conversatia(b, FakeCititor([rand(k) for k in range(1, 4)]), LISTA[0], n=40, log=TACUT)
            self.assertFalse(r["ok"]); self.assertTrue(r["progres"].startswith("NESALVAT")); self.assertFalse(r["reper_mutat"])
        b = FakeBaza(progres=J.EroareBaza("x")); r = C.colecteaza_conversatia(b, FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(5, 16)]), CU_REPER[0], n=40, log=TACUT)
        self.assertTrue(r["gol_nesemnalat"])
        b = FakeBaza(progres={"ok": False, "cod": "REPER_VECHI"}); r = C.colecteaza_conversatia(b, FakeCititor([rand(1)]), LISTA[0], n=40, log=TACUT)
        self.assertTrue(r["ok"]); self.assertEqual(r["progres"], "REPER_VECHI")

    def test_deschidere_picata(self):
        b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor([rand(1)], esec_deschidere=RuntimeError("ABORT_WRONG_CHAT")), LISTA[0], n=40, log=TACUT)
        self.assertFalse(r["ok"]); self.assertIn("ABORT_WRONG_CHAT", r["eroare"]); self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])


class Trecere(unittest.TestCase):
    def test_coduri_de_iesire(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, cont="owner", numar="40710000002")]
        jurnal = []
        t = C.o_trecere(FakeBaza(lista=lista), {"asistent": FakeCititor([rand(1)])}, n=40, log=jurnal.append)
        self.assertTrue(t["lista_ok"]); self.assertIn("FARA_CITITOR", t["rezultate"][1]["eroare"]); self.assertEqual(C.cod_iesire(t), 1)
        self.assertFalse(any("mesaj 1" in l for l in jurnal))
        t = C.o_trecere(FakeBaza(lista=[dict(LISTA[0])]), {"asistent": FakeCititor([sistem(CRIPTARE), rand(1)])}, n=40, log=TACUT)
        self.assertEqual(C.cod_iesire(t), 0)
        t = C.o_trecere(FakeBaza(lista=[dict(LISTA[0])]), {"asistent": FakeCititor([])}, n=40, log=TACUT)     # ZERO_RANDURI: ok (diagnostic salvat), neconcludent
        self.assertTrue(t["rezultate"][0]["ok"]); self.assertEqual(C.cod_iesire(t), 4)
        t = C.o_trecere(FakeBaza(lista=[dict(LISTA[0])]), {"asistent": FakeCititor([rand(1, pre="")])}, n=40, log=TACUT)
        self.assertEqual(C.cod_iesire(t), 4)
        self.assertEqual(C.cod_iesire(C.o_trecere(FakeBaza(esec_lista=J.EroareBaza("x")), {}, log=TACUT)), 3)
        self.assertEqual(C.cod_iesire(C.o_trecere(FakeBaza(lista=[]), {}, log=TACUT)), 0)

    def test_exceptie_neasteptata_nu_opreste_trecerea(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, numar="40710000002")]
        class CititorRau(FakeCititor):
            def deschide(self, cont, numar, eticheta=None):
                if numar == NUMAR: raise SystemError("neasteptat")
                return numar
        t = C.o_trecere(FakeBaza(lista=lista), {"asistent": CititorRau([rand(1, id="false_40710000002@c.us_0001")])}, n=40, log=TACUT)
        self.assertFalse(t["rezultate"][0]["ok"]); self.assertTrue(t["rezultate"][1]["ok"])


class FakePage:
    """Pagina Playwright falsa: evaluate() intoarce capturile pregatite (titlu + randuri), in ordine; derularea doar se inregistreaza."""
    def __init__(self, capturi):
        self.capturi = list(capturi); self.derulari = 0
        pg = self
        class _Loc:
            first = None
            def scroll_into_view_if_needed(self): pass
            def wait_for(self, timeout=None): pass
        class _Mouse:
            def wheel(self, x, y): pg.derulari += 1
        self._loc = _Loc(); _Loc.first = self._loc; self.mouse = _Mouse()
    def evaluate(self, js): return self.capturi.pop(0) if len(self.capturi) > 1 else self.capturi[0]
    def locator(self, s): return self._loc
    def wait_for_timeout(self, ms): pass
    def goto(self, url, **k): self.url = url


def cititor_fals(capturi, n_max=None):
    d = tempfile.mkdtemp(prefix="wa_lacat_")
    c = C.CititorCdp("9999", "asistent", d); c.page = FakePage(capturi); c._titlu = "Contact Unu"; c._numar = NUMAR; c._eticheta = "Contact Unu"
    if n_max: c.MAX_PASI = n_max
    return c


class CititorReal(unittest.TestCase):
    T = "Contact Unu"

    def test_derulare_pana_la_n_chei(self):
        toate = [rand(k) for k in range(1, 101)]
        c = cititor_fals([{"titlu": self.T, "randuri": toate[60:]}, {"titlu": self.T, "randuri": toate[20:65]}])
        r = c.mesaje(70)
        self.assertFalse(r["incomplet"]); self.assertEqual(len(r["instantanee"]), 2)

    def test_inceput_confirmat_vs_neconfirmat(self):
        c = cititor_fals([{"titlu": self.T, "randuri": [sistem(CRIPTARE), rand(1), rand(2)]}])
        self.assertFalse(c.mesaje(40)["incomplet"])
        c = cititor_fals([{"titlu": self.T, "randuri": [rand(1), rand(2)]}])                   # fara progres si fara anuntul de criptare
        r = c.mesaje(40)
        self.assertEqual((r["incomplet"], r["motiv"]), (True, "INCEPUT_NECONFIRMAT"))

    def test_limita_derularii_e_incompleta(self):
        capt = [{"titlu": self.T, "randuri": [rand(k) for k in range(195 - 10 * i, 210 - 10 * i)]} for i in range(10)]   # fiecare derulare aduce chei noi (cu suprapunere)
        r = cititor_fals(capt, n_max=3).mesaje(500)
        self.assertEqual((r["incomplet"], r["motiv"]), (True, "LIMITA_DERULARE"))

    def test_discontinuitate(self):
        r = cititor_fals([{"titlu": self.T, "randuri": [rand(50), rand(51)]}, {"titlu": self.T, "randuri": [rand(1), rand(2)]}]).mesaje(40)
        self.assertEqual((r["incomplet"], r["motiv"]), (True, "DERULARE_DISCONTINUA"))

    def test_captura_de_la_deschidere_intra_in_citire(self):
        # r4 P1-3: deschiderea vede conversatia @lid 111, primul instantaneu (acelasi titlu) vede @lid 222 → randurile 222 sunt straine
        d = tempfile.mkdtemp(prefix="wa_lacat_")
        c = C.CititorCdp("9999", "asistent", d)
        c.page = FakePage([{"titlu": "+40 710 000 001", "randuri": [rand(1, id="false_111111111@lid_0001")]},
                           {"titlu": "+40 710 000 001", "randuri": [rand(1, id="false_111111111@lid_0001"), rand(2, id="false_222222222@lid_0002")]},
                           {"titlu": "+40 710 000 001", "randuri": [sistem(CRIPTARE), rand(1, id="false_111111111@lid_0001"), rand(2, id="false_222222222@lid_0002")]}])
        c.deschide("asistent", NUMAR, "Contact Unu")
        self.assertTrue(c.titlu_numeric); self.assertEqual(c.page.url, f"https://web.whatsapp.com/send?phone={NUMAR}")
        r = c.mesaje(40)
        self.assertEqual(r["instantanee"][0], [rand(1, id="false_111111111@lid_0001")])           # captura de la deschidere = primul instantaneu
        p = C.planifica(r["instantanee"], None, NUMAR)
        self.assertEqual(p["jid"], "111111111@lid"); self.assertGreaterEqual(p["numar"]["straina"], 1)
        # titlul = eticheta (nu numarul): titlu_numeric False → colectarea @lid e refuzata in colecteaza_conversatia
        c2 = C.CititorCdp("9999", "asistent", d); c2.page = FakePage([{"titlu": "Contact Unu", "randuri": []}])
        c2.deschide("asistent", NUMAR, "Contact Unu"); self.assertFalse(c2.titlu_numeric)

    def test_titlul_schimbat_intre_instantanee_opreste_citirea(self):
        c = cititor_fals([{"titlu": self.T, "randuri": [rand(5)]}, {"titlu": "Alt Contact", "randuri": [rand(4)]}])
        with self.assertRaises(RuntimeError) as cm: c.mesaje(40)
        self.assertIn("ABORT_CONVERSATIA_SCHIMBATA", str(cm.exception))
        with self.assertRaises(RuntimeError): cititor_fals([{"titlu": None, "randuri": []}]).mesaje(40)
        c = cititor_fals([{"titlu": self.T, "randuri": []}]); c._titlu = None
        with self.assertRaises(RuntimeError): c.mesaje(40)                                       # conversatia nedeschisa / neconfirmata


class Lacat(unittest.TestCase):
    def test_lacatul_e_obligatoriu_si_exclusiv(self):
        vechi = {k: os.environ.pop(k, None) for k in ("WA_CDP_OWNER", "WA_CDP_ASISTENT", "WA_LACAT_TAB_DIR")}
        try:
            self.assertEqual(C.cititori_din_mediu(), {})
            os.environ["WA_CDP_ASISTENT"] = "9999"
            with self.assertRaises(RuntimeError): C.cititori_din_mediu()                       # fara dosarul lacatului = refuz (r3 P1-4)
            os.environ["WA_LACAT_TAB_DIR"] = tempfile.mkdtemp(prefix="wa_lacat_")
            self.assertEqual(list(C.cititori_din_mediu()), ["asistent"])
            with self.assertRaises(ValueError): C.CititorCdp("nu-e-port", "asistent", "x")
            with self.assertRaises(RuntimeError): C.CititorCdp("9999", "asistent", "")
        finally:
            for k, v in vechi.items():
                if v is None: os.environ.pop(k, None)
                else: os.environ[k] = v
        d = tempfile.mkdtemp(prefix="wa_lacat_")
        with J.LacatTab(d, "asistent", "wa_send"):
            with self.assertRaises(RuntimeError) as cm: J.LacatTab(d, "asistent", "wa_colector").ia()
            self.assertIn("TAB_OCUPAT", str(cm.exception))
            J.LacatTab(d, "owner").ia().elibereaza()
        J.LacatTab(d, "asistent").ia().elibereaza()

    def test_extractorul_js(self):
        js = C._js_extractor()
        self.assertTrue(js.startswith("(radacina) =>")); self.assertNotIn("innerText", js)


class Antet(unittest.TestCase):
    def test_identitate(self):
        self.assertTrue(C.antet_confirma("Contact Unu", NUMAR, "Contact Unu"))
        self.assertTrue(C.antet_confirma(chr(0x202A) + "+40 710 000 001" + chr(0x202C), NUMAR))
        self.assertFalse(C.antet_confirma("+44 710 000 001", NUMAR))
        self.assertFalse(C.antet_confirma("Contact Unu 0710000001", NUMAR))
        self.assertFalse(C.antet_confirma("Contact Unu", NUMAR, "Contact Doi"))
        self.assertFalse(C.antet_confirma(None, NUMAR, "Contact Unu"))


if __name__ == "__main__":
    unittest.main()
