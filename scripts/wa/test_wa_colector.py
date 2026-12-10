# Teste pentru colector (fara WhatsApp, fara BD): clasificarea randurilor pe forma DOM-ului real din 08.12.2026 (data-id = doar id-ul hex; schelete
# virtualizate; mesaje de sistem cu id; directia din semnale; ora dedusa pentru documente), identitatea (antetul verificat la FIECARE instantaneu, numarul
# verificat la deschidere, eticheta expeditorului), imbinarea COMPLETA a instantaneelor, reperul pastrat pe citiri necurate, recitirea adaugata, progresul
# verificat, codul de iesire (0 / 4 / 1 / 3), cititorul real pe o pagina falsa (captura atomica, „Detalii contact”, derularea, limita, inceputul confirmat),
# lacatul obligatoriu. Fixture-urile sunt SINTETICE (forma reala, continut inventat). Extractorul JS din browser: scripts/wa/test_wa_extrage_rand.mjs (jsdom).
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import datetime, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_colector as C

NUMAR = "40710000001"
T = "Contact Unu"
EU = "Asistent Firma"
# forma reala a anuntului: „ş” / „ţ” CU SEDILA (U+015F / U+0163), nu cu virgula
CRIPTARE = "Mesajele " + chr(0x15F) + "i apelurile sunt criptate integral. Doar participan" + chr(0x163) + "ii la aceast" + chr(0x103) + " conversa" + chr(0x163) + "ie le pot citi"
CRIPTARE_VIRGULA = "Mesajele " + chr(0x219) + "i apelurile sunt criptate integral."
UTC = datetime.timezone.utc
ACUM = datetime.datetime(2026, 12, 6, 14, 0, tzinfo=UTC)          # 16:00 ora Romaniei


def cheie(k):
    return f"3EB0{k:018X}"                                             # forma reala: hex majuscule, 22 de caractere


def rand(k, out=False, **extra):
    """Un mesaj INCARCAT, cu toate semnalele concordante (forma reala, continut inventat)."""
    base = {"id": cheie(k), "idTest": cheie(k), "incarcat": True, "sistem": False, "pre": f"[10:{k % 60:02d}, 06.12.2026] {EU if out else T}: ",
            "parti": [f"mesaj {k}"], "doc": "", "restrans": False, "eticheta": "Tu:" if out else f"{T}:", "stare": ["Citit"] if out else [], "meta": True,
            "ora_meta": f"10:{k % 60:02d}", "coada": "", "poz": 300 if out else -300, "brut": ""}
    return dict(base, **extra)


def doc(k, ora, out=False, **extra):
    """Document fara text: fara data-pre-plain-text, fara eticheta de expeditor (mijlocul unui grup), ora doar din msg-meta."""
    return rand(k, out, pre="", parti=[], doc=f"Fisa {k}.pdf", eticheta="", ora_meta=ora, **extra)


def schelet(k):
    return {"id": cheie(k), "idTest": cheie(k), "incarcat": False, "sistem": False, "pre": "", "parti": [], "doc": "", "restrans": False, "eticheta": "",
            "stare": [], "meta": False, "ora_meta": "", "coada": "", "poz": None, "brut": ""}


def criptare(k=999):
    return {"id": f"AC{k:030X}", "idTest": f"AC{k:030X}", "incarcat": True, "sistem": True, "pre": "", "parti": [], "doc": "", "restrans": False,
            "eticheta": "", "stare": [], "meta": False, "ora_meta": "", "coada": "", "poz": None, "brut": CRIPTARE}


def sistem(text):
    """Rand vechi fara id (ex. separator de data)."""
    return {"id": "", "pre": "", "parti": [], "doc": "", "brut": text}


NUMERE = [chr(0x202A) + "+40 710 000 001" + chr(0x202C)]           # „Detalii contact” deschis: numarul contactului (cu marcaje de directie)
NUMERE_B = ["+40 710 000 002"]                                       # alt contact cu ACELASI nume salvat


def inst(randuri, titlu=T, numere=NUMERE, panou=True):
    return {"titlu": titlu, "panou": panou, "numere": numere, "randuri": randuri}


def ids(lot):
    return [int(m["cheie_sursa"][4:], 16) for m in lot]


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
    """Citiri pregatite, cate una pe apel mesaje(): lista de randuri (= un instantaneu cu titlul confirmat) / {instantanee, incomplet, motiv} / Exception."""
    def __init__(self, *citiri, esec_deschidere=None, titlu=T, numar_verificat=True, numere=NUMERE):
        self.citiri = list(citiri); self.esec = esec_deschidere; self.cereri = []; self.deschise = []; self.titlu = titlu; self.numar_verificat = numar_verificat
        self.numere = numere
    def deschide(self, cont, numar, eticheta=None):
        if self.esec: raise self.esec
        self.deschise.append((cont, numar, eticheta)); return self.titlu
    def mesaje(self, n):
        self.cereri.append(n)
        r = self.citiri.pop(0) if self.citiri else []
        if isinstance(r, Exception): raise r
        return inst(r, self.titlu, self.numere) if isinstance(r, list) else r


LISTA = [{"contact_id": 1, "cont": "asistent", "tip": "persoana", "employee_id": 1, "eticheta_wa": T, "numar": NUMAR, "grup_jid": None, "fire_deschise": 1,
          "reper_cheie": None, "reper_ora": None, "secunde_de_la_colectare": None}]       # forma wa.srv_lista_colectare (20270216a)
CU_REPER = [dict(LISTA[0], reper_cheie=cheie(3), reper_ora="2026-12-06T08:03:00Z")]
TACUT = lambda s: None


def plan(instantanee, reper=None, titlu=T):
    return C.planifica([inst(s) if isinstance(s, list) else s for s in instantanee], reper, titlu, ACUM, NUMAR)


def cls(r, titlu=T):
    return C.clasifica_rand(r, titlu)


class Clasificare(unittest.TestCase):
    def test_categorii(self):
        cat, m, s, k = cls(rand(5, out=True))
        self.assertEqual((cat, s["trunchiat"], s["compus"], k), ("persistabile", False, False, cheie(5))); self.assertRegex(s["amprenta"], r"^[0-9a-f]{64}$")
        self.assertEqual(m, {"cheie_sursa": cheie(5), "directie": "trimis", "ora_mesaj": "2026-12-06T08:05:00Z", "tip": "text", "text": "mesaj 5"})
        self.assertEqual(cls(rand(5))[1]["directie"], "primit")
        m = cls(rand(6, doc="Fisa.pdf", parti=[]))[1]
        self.assertEqual((m["tip"], m["atasament_ref"]), ("document", "Fisa.pdf"))
        self.assertEqual(cls(rand(6, img=True, parti=[]))[1]["tip"], "poza")
        self.assertEqual(cls({"eroare": "EVALUARE: Error"})[0], "eroare_dom")
        self.assertEqual(cls(None)[0], "eroare_dom")

    def test_cheia_doar_forma_reala(self):
        # id-ul de azi = hex majuscule 16..64; forma veche cu JID (doua forme pentru acelasi mesaj = doua chei), minuscule, prefixul rezervat = cheie_invalida
        self.assertEqual(cls(rand(7, id="AC" + "0" * 26 + "7E57", idTest="AC" + "0" * 26 + "7E57"))[0], "persistabile")   # forma de telefon (32), sintetica
        for gresit in ("", f"false_{NUMAR}@c.us_{cheie(7)}", f"true_123456789012345@lid_{cheie(7)}", cheie(7).lower(), "ABCDEF", "3EB0-" + "A" * 20,
                       "trimitere:b0000000-0000-4000-8000-000000000001", "G" * 22, "A" * 65):
            self.assertEqual(cls(rand(7, id=gresit, idTest=gresit))[0], "cheie_invalida", gresit)   # chiar cu conv-msg-<acelasi id>: forma refuzata
        self.assertEqual(cls(rand(7, idTest=cheie(8)))[0], "cheie_invalida")                     # data-testid conv-msg-<alt id>
        for lipsa in (None, "", "msg-" + cheie(7)):                                               # jak r1 P2: conv-msg-<id> absent / alt prefix = refuz
            self.assertEqual(cls(rand(7, idTest=lipsa))[0], "cheie_invalida", lipsa)
        r = rand(7); del r["idTest"]
        self.assertEqual(cls(r)[0], "cheie_invalida")

    def test_ora(self):
        self.assertEqual(cls(rand(7, pre="[03:30, 29.03.2026] X: "))[0], "fara_ora")              # ora inexistenta (saltul de primavara)
        self.assertEqual(cls(rand(7, pre="ceva"))[0], "fara_ora")
        self.assertEqual(cls(doc(7, ""))[0], "fara_ora")
        self.assertEqual(cls(doc(7, "25:00"))[0], "fara_ora")
        cat, m, s, _ = cls(doc(7, "10:07"))
        self.assertEqual((cat, s["ora_meta"], s["moment"], "ora_mesaj" in m), ("ora_de_dedus", (10, 7), None, False))

    def test_schelet_si_sistem_cu_id(self):
        self.assertEqual(cls(schelet(3))[:2], ("neincarcat", None)); self.assertEqual(cls(schelet(3))[3], cheie(3))
        r = rand(3); del r["incarcat"]
        self.assertEqual(cls(r)[0], "neincarcat")                                                 # forma necunoscuta = fail-closed, nu „persistabil”
        self.assertEqual(cls(criptare())[:2], ("nemesaj", None)); self.assertIsNotNone(cls(criptare())[3])
        self.assertEqual(cls(dict(criptare(), brut="Ion si-a schimbat numarul"))[0], "nerecunoscut")

    def test_restrans_si_fara_continut(self):
        self.assertEqual(cls(rand(8, restrans=True))[0], "restrans")                              # „Citeste mai mult”: textul din DOM e incomplet, NU se persista
        self.assertEqual(cls(rand(8, parti=[]))[0], "nerecunoscut")
        self.assertEqual(cls(rand(8, parti=[], brut="Acest mesaj a fost sters"))[0], "nerecunoscut")

    def test_randuri_de_sistem_fara_id_doar_recunoscute_pozitiv(self):
        for t in ("AZI", "Ieri", "Today", "Marți", "06.12.2026", "6/12/26", "6 decembrie 2026", "12 December", "3 mesaje necitite", "1 UNREAD MESSAGE", CRIPTARE, CRIPTARE_VIRGULA,
                  "Mar" + chr(0x163) + "i"):
            self.assertEqual(cls(sistem(t))[0], "nemesaj", t)
        for t in ("Salut", "", None, "AZI la 10", "Ion a schimbat numarul", "06.12.2026 ora 10"):
            self.assertEqual(cls(sistem(t))[0], "nerecunoscut", t)

    def test_text_fidel_regula_comuna(self):
        em, nbsp = chr(0x2003), chr(0xA0)
        for parti, asteptat in ((["  x" + em], "  x" + em), (["linia 1\nlinia 2\n"], "linia 1\nlinia 2"), (["a\r\nb  \t"], "a\nb"), ([" " + nbsp + "y" + nbsp], " " + nbsp + "y" + nbsp),
                                (["Titlu\n* unu\n* doi\n"], "Titlu\n* unu\n* doi")):
            m, s = cls(rand(9, parti=parti))[1:3]
            self.assertEqual((m["text"], s["compus"]), (asteptat, False), parti)
        m, s = cls(rand(9, parti=["citat", "raspuns"]))[1:3]
        self.assertEqual((m["text"], s["compus"]), ("citat\nraspuns", True))

    def test_trunchiere_semnalata(self):
        cat, m, s, _ = cls(rand(8, parti=["x" * 30000]))
        self.assertEqual((cat, s["trunchiat"], len(m["text"])), ("persistabile", True, 20000))
        cat, m, s, _ = cls(rand(8, doc="d" * 400, parti=[]))
        self.assertEqual((s["trunchiat"], len(m["atasament_ref"])), (True, 300))

    def test_identitate_expeditor(self):
        self.assertEqual(cls(rand(5, eticheta="Altcineva:"))[0], "straina")                       # alt expeditor intr-o conversatie 1:1
        self.assertEqual(cls(rand(5), None)[0], "straina")                                        # conversatia neconfirmata
        self.assertEqual(cls(rand(5, eticheta=""), None)[0], "straina")
        self.assertEqual(cls(rand(5, eticheta=chr(0x202A) + T + ":" + chr(0x202C)))[0], "persistabile")
        self.assertEqual(cls(rand(5, eticheta=""))[0], "persistabile")                            # mijlocul grupului: fara eticheta


class Directie(unittest.TestCase):
    """Tabelul asteptat vine din forma reala sondata (08.12.2026), nu din cod: trimis = bife „Citit” + bula la dreapta (+ „Tu:” / coada la primul din grup);
    primit = msg-meta fara stare + bula la stanga (+ „<titlu>:” / expeditorul = titlul)."""

    def test_semnalele_reale(self):
        self.assertEqual(C.directie_rand(rand(1, out=True), T), "trimis")
        self.assertEqual(C.directie_rand(rand(1), T), "primit")
        self.assertEqual(C.directie_rand(doc(2, "10:02", out=True), T), "trimis")                 # document trimis: doar bifele + pozitia
        self.assertEqual(C.directie_rand(doc(2, "10:02"), T), "primit")                           # document primit: msg-meta fara stare + pozitia
        self.assertEqual(C.directie_rand(rand(1, out=True, coada="out", stare=["Livrat"]), T), "trimis")
        self.assertEqual(C.directie_rand(rand(1, coada="in"), T), "primit")
        self.assertEqual(C.semnale_directie(rand(1, out=True, coada="out"), T), (["eticheta", "expeditor", "stare", "coada", "pozitie"], []))
        self.assertEqual(C.semnale_directie(rand(1, coada="in"), T), ([], ["eticheta", "expeditor", "fara_stare", "coada", "pozitie"]))

    def test_semnale_contrare_sau_insuficiente_refuza(self):
        for r in (rand(1, out=True, coada="in"), rand(1, stare=["Citit"]), rand(1, poz=300), rand(1, out=True, poz=-300), rand(1, eticheta="Tu:"),
                  rand(1, out=True, pre=f"[10:01, 06.12.2026] {T}: "), rand(1, coada="inout"),
                  doc(1, "10:01", poz=None),                                                      # un singur semnal (fara_stare)
                  doc(1, "10:01", out=True, poz=None),                                            # un singur semnal (stare)
                  doc(1, "10:01", stare=["Cu stea"], poz=-300)):                                  # eticheta de stare necunoscuta: nu e semnal -> unul singur
            self.assertIsNone(C.directie_rand(r, T), r); self.assertEqual(cls(r)[0], "directie_incerta")
        self.assertEqual(C.directie_rand(rand(1, poz=-10), T), "primit")                          # pozitia sub prag nu conteaza, restul ajunge
        self.assertEqual(C.directie_rand(rand(1, stare=["Cu stea"]), T), "primit")                # eticheta de stare necunoscuta nu e semnal (nici contrar)
        self.assertEqual(C.semnale_directie(rand(1, poz=True), T)[1], ["eticheta", "expeditor", "fara_stare"])   # bool nu e pozitie

    def test_alinierea_bulei_independenta_de_latimea_ferestrei(self):
        # DOM-ul real 08.12 seara (fereastra de 945 px, „Detalii contact” deschis): documentele trimise la +12 px de centru, cele primite la -22 px — sub prag;
        # alinierea calculata a containerului (flex-end / flex-start) ramane: bifele / msg-meta fara stare + alinierea = doua semnale
        self.assertEqual(C.directie_rand(doc(2, "10:02", out=True, poz=12, aliniere="flex-end"), T), "trimis")
        self.assertEqual(C.directie_rand(doc(2, "10:02", poz=-22, aliniere="flex-start"), T), "primit")
        self.assertEqual(C.directie_rand(doc(2, "10:02", out=True, poz=12, aliniere="end"), T), "trimis")
        for r in (doc(2, "10:02", out=True, poz=12), doc(2, "10:02", out=True, poz=12, aliniere="center"), doc(2, "10:02", out=True, poz=12, aliniere=""),
                  doc(2, "10:02", out=True, poz=12, aliniere="flex-start"),                       # alinierea contrazice bifele
                  doc(2, "10:02", out=True, poz=300, aliniere="flex-start"),                      # alinierea contrazice pozitia: asezarea pe ambele parti
                  doc(2, "10:02", poz=-300, aliniere="flex-end")):
            self.assertIsNone(C.directie_rand(r, T), r)
        # pozitia si alinierea = UN singur semnal (aceeasi cauza): fara alt semnal, nu ajung
        self.assertEqual(C.semnale_directie(doc(2, "10:02", out=True, poz=300, aliniere="flex-end"), T), (["stare", "pozitie"], []))
        self.assertEqual(C.semnale_directie(doc(2, "10:02", out=True, poz=300, aliniere="flex-end", stare=[], meta=False), T), (["pozitie"], []))
        self.assertIsNone(C.directie_rand(doc(2, "10:02", out=True, poz=300, aliniere="flex-end", stare=[], meta=False), T))


class Imbinare(unittest.TestCase):
    def test_imbinarea_completa_a_cheilor(self):
        self.assertEqual(C.imbina_chei(["A", "B"], ["A", "B", "C"]), (["A", "B", "C"], 1, True))
        self.assertEqual(C.imbina_chei(["B", "C"], ["A", "B", "C"]), (["A", "B", "C"], 1, True))
        self.assertEqual(C.imbina_chei(["A", "C"], ["A", "B", "C"]), (["A", "B", "C"], 1, True))
        self.assertEqual(C.imbina_chei(["C", "D"], ["A", "B", "C", "D", "E"]), (["A", "B", "C", "D", "E"], 3, True))
        self.assertEqual(C.imbina_chei(["A", "B"], ["X", "Y"]), (["A", "B"], 0, False))
        self.assertEqual(C.imbina_chei([], ["A", None, "B", "A"]), (["A", "B"], 2, True))

    def test_fereastra_care_aluneca(self):
        toate = [rand(k) for k in range(1, 101)]
        p = plan([toate[60:100], toate[40:80], toate[20:60], toate[0:40]])
        self.assertEqual(ids(p["lot"]), list(range(1, 101))); self.assertTrue(p["curat"]); self.assertEqual(p["citite"], 160)

    def test_scheletele_se_rezolva_din_alt_instantaneu(self):
        # DOM-ul real: in afara ecranului randurile sunt schelete (id fara continut); continutul vine din instantaneul in care sunt randate
        s1 = [schelet(1), schelet(2), rand(3), rand(4), rand(5)]
        s2 = [rand(1), rand(2), rand(3), schelet(4), schelet(5)]
        p = plan([s1, s2])
        self.assertEqual(ids(p["lot"]), [1, 2, 3, 4, 5]); self.assertTrue(p["curat"]); self.assertEqual((p["numar"]["neincarcat"], p["numar"]["nerezolvate"]), (4, 0))

    def test_schelet_nerezolvat_vs_marginea(self):
        p = plan([[schelet(1), schelet(2), rand(3), rand(4)]])                                    # scheletele dinaintea primei chei incarcate = marginea ferestrei
        self.assertEqual((ids(p["lot"]), p["numar"]["margine"], p["numar"]["nerezolvate"], p["curat"]), ([3, 4], 2, 0, True))
        p = plan([[rand(1), schelet(2), rand(3)]])                                                # in mijloc: lipsa
        self.assertEqual((ids(p["lot"]), p["numar"]["nerezolvate"], p["curat"]), ([1, 3], 1, False))
        p = plan([[rand(1), rand(2), schelet(3)]])                                                # la capat (cel mai nou): lipsa
        self.assertEqual((p["numar"]["nerezolvate"], p["curat"], p["reper_nou"]["cheie_sursa"]), (1, False, cheie(2)))
        self.assertEqual(C.lipsa_din(p["numar"]), 1)

    def test_antetul_verificat_la_fiecare_instantaneu(self):
        # mutant „antet schimbat intre instantanee” / „id fara antet verificat”: randurile unui instantaneu fara titlul confirmat nu intra nicaieri
        # + jak r1 P1: ACELASI titlu, dar alt numar in „Detalii contact” (contact omonim) / panoul inchis / fara numere
        for al_doilea in (inst([rand(2), rand(3)], "Alt Contact"), inst([rand(2), rand(3)], None), [rand(2), rand(3)], inst([rand(2), rand(3)], numere=NUMERE_B),
                          inst([rand(2), rand(3)], panou=False), inst([rand(2), rand(3)], numere=[]), inst([rand(2), rand(3)], numere=NUMERE + NUMERE_B)):
            p = C.planifica([inst([rand(1), rand(2)]), al_doilea], None, T, ACUM, NUMAR)
            self.assertEqual((p["numar"]["antet_nepotrivit"], p["numar"]["straina"]), (1, 2), al_doilea); self.assertFalse(p["curat"]); self.assertEqual(ids(p["lot"]), [1, 2])
        p = C.planifica([inst([rand(1)], chr(0x202A) + T + chr(0x202C))], None, T, ACUM, NUMAR)   # marcajele de directie nu schimba identitatea
        self.assertTrue(p["curat"])
        nr_t = "+40 710 000 001"                                                                  # jak r2 P1: titlul numeric NU e dovada numarului
        r1 = rand(1, eticheta=nr_t + ":", pre=f"[10:01, 06.12.2026] {nr_t}: ")
        p = C.planifica([inst([r1], nr_t, numere=[], panou=False)], None, nr_t, ACUM, NUMAR)
        self.assertEqual((p["numar"]["antet_nepotrivit"], p["lot"]), (1, []))
        p = C.planifica([inst([r1], nr_t, numere=NUMERE_B)], None, nr_t, ACUM, NUMAR)          # contactul B numit „+40 710 000 001”, panoul arata B
        self.assertEqual((p["numar"]["antet_nepotrivit"], p["lot"]), (1, []))
        p = C.planifica([inst([r1], nr_t)], None, nr_t, ACUM, NUMAR)                            # panoul arata numarul cerut: ok
        self.assertTrue(p["curat"])
        p = C.planifica([inst([rand(1)], numere=[], panou=False)], None, T, ACUM, NUMAR)          # numele singur nu e identitate
        self.assertEqual((p["numar"]["antet_nepotrivit"], p["lot"]), (1, []))
        for titlu, numar in ((None, NUMAR), (T, None), (T, "abc")):                               # fara titlu confirmat / fara numar: nimic nu se leaga
            p = C.planifica([inst([rand(1)])], None, titlu, ACUM, numar)
            self.assertEqual((p["numar"]["straina"], p["lot"]), (1, []))
        p = C.planifica([inst([rand(1)]), inst([], "Alt Contact")], None, T, ACUM, NUMAR)         # jak r1 P2: instantaneu gol cu alt antet = tot nepotrivit
        self.assertEqual((p["numar"]["antet_nepotrivit"], p["numar"]["straina"]), (1, 0))

    def test_randurile_problematice_dupa_ancora_sunt_numarate(self):
        a = [rand(1), rand(2)]
        for extra, cat in (({"eroare": "EVALUARE: x"}, "eroare_dom"), (rand(3, eticheta="Altcineva:"), "straina"), (sistem("??"), "nerecunoscut"),
                           (rand(3, restrans=True), "restrans"), (rand(3, coada="in", out=True), "directie_incerta")):
            p = plan([a, [rand(1), rand(2), extra]])
            self.assertEqual(p["numar"][cat], 1, cat); self.assertFalse(p["complet"]); self.assertFalse(p["curat"])
        p = plan([a, [rand(1), rand(2), rand(3)]])
        self.assertEqual(ids(p["lot"]), [1, 2, 3])

    def test_semnalele_cumulate_si_amprenta_inainte_de_trunchiere(self):
        p = plan([[rand(1, parti=["x" * 20000])], [rand(1, parti=["x" * 20000 + "Y"])]])
        self.assertEqual(p["numar"]["conflicte"], 1); self.assertFalse(p["complet"])
        p = plan([[rand(1, parti=["a\nb"])], [rand(1, parti=["a", "b"])]])
        self.assertEqual((p["numar"]["conflicte"], p["numar"]["compuse"]), (0, 1)); self.assertFalse(p["complet"])
        p = plan([[rand(1, parti=["y" * 20001])], [rand(1, parti=["y" * 20001])]])
        self.assertEqual((p["numar"]["conflicte"], p["numar"]["trunchiate"]), (0, 1))
        p = plan([[rand(1)], [rand(1, out=True, pre=rand(1)["pre"], eticheta="", coada="")]])        # a doua aparitie are semnale contrare: directie_incerta
        self.assertEqual(p["numar"]["directie_incerta"], 1); self.assertFalse(p["curat"])
        p = plan([[rand(1)], [rand(1, out=True, pre=f"[10:01, 06.12.2026] {EU}: ")]])                # aceeasi cheie, citita o data primit, o data trimis = conflict
        self.assertEqual(p["numar"]["conflicte"], 1)

    def test_conflict_si_discontinuitate(self):
        p = plan([[rand(1), rand(2)], [rand(1), rand(2, parti=["alt text"])]])
        self.assertEqual(p["numar"]["conflicte"], 1); self.assertFalse(p["curat"])
        self.assertEqual(ids(p["lot"]), [1])                                                     # jak r3-r1 P1-2: nicio versiune a cheii in conflict nu se persista
        p = plan([[rand(5), rand(6)], [rand(1), rand(2)]])
        self.assertEqual(p["numar"]["discontinuu"], 1); self.assertFalse(p["curat"])

    def test_numitor_complet(self):
        randuri = [criptare(), rand(1), sistem("AZI"), sistem("??"), rand(2, id="", idTest=None), {"eroare": "EVALUARE: x"}, rand(3), rand(4, pre="", ora_meta=""),
                   rand(5, parti=["y" * 20001]), rand(6, parti=["a", "b"]), rand(7, parti=[]), schelet(8), rand(9, restrans=True), rand(10, poz=300),
                   doc(11, "10:11"), rand(12)]
        p = plan([randuri])
        n = p["numar"]
        self.assertEqual({k: n[k] for k in C.CATEGORII}, {"persistabile": 5, "ora_de_dedus": 1, "nemesaj": 2, "neincarcat": 1, "nerecunoscut": 2, "fara_ora": 1,
                                                          "cheie_invalida": 1, "straina": 0, "directie_incerta": 1, "restrans": 1, "eroare_dom": 1})
        self.assertEqual(sum(n[c] for c in C.CATEGORII), len(randuri)); self.assertEqual((n["trunchiate"], n["compuse"], n["nerezolvate"], n["ore_deduse"]), (1, 1, 1, 1))
        self.assertFalse(plan([])["complet"]); self.assertFalse(plan([])["confirmat_gol"])
        self.assertTrue(plan([[criptare()]])["confirmat_gol"])


class OreDeduse(unittest.TestCase):
    def ora(self, randuri, k, acum=ACUM):
        p = C.planifica([inst(randuri)], None, T, acum, NUMAR)
        return next((m.get("ora_mesaj") for m in p["lot"] if m["cheie_sursa"] == cheie(k)), None), p

    def test_intre_doua_mesaje_datate_din_aceeasi_zi(self):
        o, p = self.ora([rand(1), doc(2, "10:05"), doc(3, "10:06", out=True), rand(7)], 2)
        self.assertEqual(o, "2026-12-06T08:05:00Z"); self.assertTrue(p["curat"]); self.assertEqual(p["numar"]["ore_deduse"], 2)
        self.assertEqual(ids(p["lot"]), [1, 2, 3, 7])
        o, p = self.ora([rand(1), doc(2, "10:01"), rand(61)], 2)                                   # egal cu ambele margini (10:01 .. 10:01): inclus
        self.assertEqual(o, "2026-12-06T08:01:00Z")

    def test_in_afara_marginilor_sau_zi_neunica_nu_se_deduce(self):
        o, p = self.ora([rand(1), doc(2, "10:09"), rand(7)], 2)                                    # 10:09 dupa 10:07 in aceeasi zi: imposibil
        self.assertIsNone(o); self.assertEqual(p["numar"]["ore_nededuse"], 1); self.assertFalse(p["curat"]); self.assertEqual(C.lipsa_din(p["numar"]), 1)
        a = rand(1, pre=f"[10:01, 06.12.2026] {T}: "); b = rand(7, pre=f"[10:07, 08.12.2026] {T}: ")
        o, p = self.ora([a, doc(2, "11:00"), b], 2, acum=datetime.datetime(2026, 12, 8, 12, 0, tzinfo=UTC))   # 06.12 si 07.12 posibile
        self.assertIsNone(o)
        o, p = self.ora([doc(2, "10:05"), rand(7)], 2)                                             # fara mesaj datat inainte
        self.assertIsNone(o)

    def test_trecerea_miezului_noptii_si_capatul(self):
        a = rand(1, pre=f"[23:50, 06.12.2026] {T}: "); b = rand(3, pre=f"[00:20, 07.12.2026] {T}: ")
        o, _ = self.ora([a, doc(2, "00:05"), b], 2, acum=datetime.datetime(2026, 12, 7, 6, 0, tzinfo=UTC))
        self.assertEqual(o, "2026-12-06T22:05:00Z")                                                # 07.12 00:05 ora Romaniei
        o, _ = self.ora([rand(1), doc(2, "10:30")], 2)                                             # la capat: marginea = momentul citirii (16:00)
        self.assertEqual(o, "2026-12-06T08:30:00Z")
        o, _ = self.ora([rand(1), doc(2, "16:30")], 2)                                             # dupa momentul citirii: imposibil
        self.assertIsNone(o)
        o, _ = self.ora([rand(1), doc(2, "09:00")], 2, acum=datetime.datetime(2026, 12, 7, 10, 0, tzinfo=UTC))
        self.assertEqual(o, "2026-12-07T07:00:00Z")                                                # dupa 06.12 10:01 si pana la 07.12 12:00: doar 07.12 09:00

    def test_ora_dublata_la_trecerea_la_ora_de_iarna(self):
        # jak r1 P2: 25.10.2026, ora locala 03:30 exista de doua ori (00:30Z cu +3 si 01:30Z cu +2): ziua unica nu ajunge, momentul trebuie sa fie unic
        a = rand(1, pre=f"[02:50, 25.10.2026] {T}: "); b = rand(3, pre=f"[04:10, 25.10.2026] {T}: ")
        o, p = self.ora([a, doc(2, "03:30"), b], 2)
        self.assertIsNone(o); self.assertEqual(p["numar"]["ore_nededuse"], 1)
        a = rand(1, pre=f"[03:40, 25.10.2026] {T}: ")                                              # prima aparitie a orei 03:40 = 00:40Z: 03:30 cu +3 e inainte
        o, _ = self.ora([a, doc(2, "03:30"), b], 2)
        self.assertEqual(o, "2026-10-25T01:30:00Z")
        self.assertEqual([J.iso(m) for m in C.momente_locale(datetime.datetime(2026, 10, 25, 3, 30))], ["2026-10-25T00:30:00Z", "2026-10-25T01:30:00Z"])
        self.assertEqual(C.momente_locale(datetime.datetime(2026, 3, 29, 3, 30)), [])              # ora inexistenta (primavara)

    def test_ora_dedusa_nu_serveste_drept_margine(self):
        # doar orele din data-pre-plain-text sunt margini: doua documente consecutive se deduc fiecare intre aceleasi mesaje datate
        o, p = self.ora([rand(1), doc(2, "10:03"), doc(3, "10:02"), rand(7)], 3)
        self.assertEqual(o, "2026-12-06T08:02:00Z"); self.assertEqual(p["numar"]["ore_deduse"], 2)


class Colectare(unittest.TestCase):
    def test_normal_progres_dupa_persistare(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(1, 6)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertTrue(r["ok"]); self.assertTrue(r["complet"]); self.assertEqual(r["progres"], "SALVAT"); self.assertTrue(r["reper_mutat"])
        self.assertEqual(b.functii(), ["wa.srv_mesaje_scrie", "wa.srv_colectare_stare"])
        prog = b.progres()[0]
        self.assertEqual(prog[2], (cheie(5), "text")); self.assertEqual(prog[3], (True, "bool")); self.assertEqual(prog[4], (False, "bool"))

    def test_numarul_neverificat_refuza_inainte_de_citire(self):
        # id-urile nu mai contin JID-ul: fara numar verificat la deschidere (titlu numeric / Detalii contact) nimic nu se citeste si nimic nu se scrie
        for c in (FakeCititor([rand(1)], numar_verificat=False), FakeCititor([rand(1)], titlu=None), FakeCititor([rand(1)], titlu="  ")):
            b = FakeBaza(); r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["ok"]); self.assertIn("IDENTITATE", r["eroare"]); self.assertEqual(c.cereri, []); self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])

    def test_antet_schimbat_anuleaza_citirea(self):
        for al_doilea in (inst([rand(2), rand(3)], "Alt Contact"), inst([rand(2), rand(3)], numere=NUMERE_B), inst([], "Alt Contact"), inst([], None)):
            b = FakeBaza(); c = FakeCititor({"instantanee": [inst([rand(1), rand(2)]), al_doilea], "incomplet": False})
            r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["ok"]); self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())

    def test_recitirea_se_adauga_la_prima_citire(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(1, 13)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT, acum=ACUM)
        self.assertEqual(c.cereri, [40, 120]); self.assertFalse(r["gol"]); self.assertTrue(r["complet"])
        self.assertEqual(ids(b.lot()), list(range(1, 16)))

    def test_gol_reciteste_si_semnaleaza(self):
        b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(5, 16)])
        r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT, acum=ACUM)
        self.assertTrue(r["gol"]); self.assertFalse(r["complet"]); self.assertTrue(r["ok"])
        prog = b.progres()[0]
        self.assertEqual(prog[4], (True, "bool")); self.assertIn("GOL:", prog[5][0]); self.assertEqual(prog[2], (cheie(15), "text"))

    def test_recitire_disjuncta_sau_picata_nu_muta_reperul(self):
        for a_doua in ([rand(k) for k in range(1, 5)], RuntimeError("Target closed")):
            b = FakeBaza(); c = FakeCititor([rand(k) for k in range(10, 16)], a_doua)
            r = C.colecteaza_conversatia(b, c, CU_REPER[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["gol"]); self.assertFalse(r["complet"]); self.assertFalse(r["reper_mutat"])
            self.assertTrue(set(range(10, 16)) <= set(ids(b.lot())))
            prog = b.progres()[0]
            self.assertEqual(prog[2], (None, "text")); self.assertEqual(prog[3], (False, "bool")); self.assertEqual(prog[4], (False, "bool"))

    def test_citire_incompleta_semnalata_de_cititor(self):
        for motiv in ("DERULARE_DISCONTINUA", "LIMITA_DERULARE", "INCEPUT_NECONFIRMAT", "DERULARE_IMPOSIBILA"):
            b = FakeBaza(); c = FakeCititor({"instantanee": [inst([rand(k) for k in range(1, 4)])], "incomplet": True, "motiv": motiv})
            r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["complet"]); self.assertFalse(r["reper_mutat"]); self.assertIn(f"CITIRE_INCOMPLETA ({motiv})", b.progres()[0][5][0])

    def test_lipsa_semnalata_durabil_starea_transportata_intre_treceri(self):
        class BazaCuStare(FakeBaza):
            def __init__(self):
                super().__init__(); self.stare = {"reper": None, "gol_semnalat": False, "gol_nota": None, "reusita": False}
            def set_json(self, functie):
                self.apeluri.append((functie, None)); return [dict(LISTA[0], reper_cheie=self.stare["reper"])]
            def apel(self, functie, argumente):
                if functie == "wa.srv_colectare_stare":
                    self.apeluri.append((functie, argumente))
                    reper, reusita, gol, nota = argumente[2][0], argumente[3][0], argumente[4][0], argumente[5][0]
                    if reper is not None: self.stare["reper"] = reper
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
        t2 = C.o_trecere(b, {"asistent": FakeCititor([criptare(), rand(3), rand(4)])}, n=40, log=TACUT)
        self.assertTrue(t2["rezultate"][0]["complet"]); self.assertTrue(b.stare["gol_semnalat"]); self.assertIn("LIPSA_SEMNALATA", b.stare["gol_nota"])
        for problema in ([rand(1), rand(2, pre="", ora_meta=""), rand(3)], [rand(1), rand(2, id="x" * 8, idTest=None), rand(3)], [rand(1), {"eroare": "x"}, rand(3)],
                         [rand(1), rand(2, parti=[]), rand(3)], [rand(1), rand(2, restrans=True), rand(3)], [rand(1), rand(2, poz=300), rand(3)],
                         [rand(1), schelet(2), rand(3)], [rand(1), doc(2, "10:59"), rand(3)]):
            b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor(problema), LISTA[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["reper_mutat"]); self.assertEqual(b.progres()[0][2], (None, "text")); self.assertEqual(b.progres()[0][4], (True, "bool"))
            self.assertIn("LIPSA_SEMNALATA: 1", b.progres()[0][5][0])

    def test_trunchierea_si_textul_compus_nu_blocheaza_reperul_dar_sunt_semnalate(self):
        b = FakeBaza(); c = FakeCititor([rand(1, parti=["z" * 25000]), rand(2, parti=["citat", "raspuns"])])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertEqual((r["trunchiate"], r["compuse"]), (1, 1)); self.assertFalse(r["complet"]); self.assertTrue(r["reper_mutat"])
        self.assertIn("trunchiate 1", b.progres()[0][5][0]); self.assertEqual(b.progres()[0][3], (False, "bool"))

    def test_randuri_ale_altui_expeditor_anuleaza_citirea(self):
        b = FakeBaza(); c = FakeCititor([rand(1), rand(2, eticheta="Altcineva:"), rand(3)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertFalse(r["ok"]); self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())

    def test_prima_citire_picata_sau_invalida(self):
        for prima in (TimeoutError("tab"), None, {"fara": "instantanee"}, {"instantanee": []}):
            b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor(prima), CU_REPER[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["ok"]); self.assertIn("CITIRE", r["eroare"]); self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])

    def test_goala_confirmata_vs_zero_randuri_vs_nepersistabile(self):
        b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor([criptare()]), LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertTrue(r["complet"]); self.assertTrue(b.progres()[0][5][0].startswith("FARA_MESAJE"))
        b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor([]), LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertFalse(r["complet"]); self.assertTrue(b.progres()[0][5][0].startswith("ZERO_RANDURI"))
        b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor([rand(1, pre="", ora_meta=""), {"eroare": "x"}]), LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertFalse(r["complet"]); self.assertTrue(b.progres()[0][5][0].startswith("NIMIC_PERSISTABIL: 2 randuri"))

    def test_scriere_picata_sau_refuzata_nu_misca_progresul(self):
        for b in (FakeBaza(esec_scrie=J.EroareBaza("conexiune")), FakeBaza(scrie={"ok": False, "cod": "CONFLICT_CHEIE", "pozitie": 1})):
            r = C.colecteaza_conversatia(b, FakeCititor([rand(1)]), CU_REPER[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["ok"]); self.assertIn("SCRIERE", r["eroare"]); self.assertEqual(b.progres()[0][2], (None, "text"))

    def test_progres_refuzat_nu_e_succes(self):
        for raspuns in ({"ok": False, "cod": "REPER_NEPERSISTAT"}, J.EroareBaza("conexiune cazuta"), {"nimic": 1}, {"ok": "da"}):
            b = FakeBaza(progres=raspuns); r = C.colecteaza_conversatia(b, FakeCititor([rand(k) for k in range(1, 4)]), LISTA[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["ok"]); self.assertTrue(r["progres"].startswith("NESALVAT")); self.assertFalse(r["reper_mutat"])
        b = FakeBaza(progres=J.EroareBaza("x")); r = C.colecteaza_conversatia(b, FakeCititor([rand(k) for k in range(10, 16)], [rand(k) for k in range(5, 16)]), CU_REPER[0], n=40, log=TACUT, acum=ACUM)
        self.assertTrue(r["gol_nesemnalat"])
        b = FakeBaza(progres={"ok": False, "cod": "REPER_VECHI"}); r = C.colecteaza_conversatia(b, FakeCititor([rand(1)]), LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertTrue(r["ok"]); self.assertEqual(r["progres"], "REPER_VECHI")

    def test_deschidere_picata(self):
        b = FakeBaza(); r = C.colecteaza_conversatia(b, FakeCititor([rand(1)], esec_deschidere=RuntimeError("ABORT_WRONG_CHAT")), LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertFalse(r["ok"]); self.assertIn("ABORT_WRONG_CHAT", r["eroare"]); self.assertEqual(b.functii(), ["wa.srv_colectare_stare"])


class Trecere(unittest.TestCase):
    def test_coduri_de_iesire(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, cont="owner", numar="40710000002")]
        jurnal = []
        t = C.o_trecere(FakeBaza(lista=lista), {"asistent": FakeCititor([rand(1)])}, n=40, log=jurnal.append)
        self.assertTrue(t["lista_ok"]); self.assertIn("FARA_CITITOR", t["rezultate"][1]["eroare"]); self.assertEqual(C.cod_iesire(t), 1)
        self.assertFalse(any("mesaj 1" in l for l in jurnal))
        t = C.o_trecere(FakeBaza(lista=[dict(LISTA[0])]), {"asistent": FakeCititor([criptare(), rand(1)])}, n=40, log=TACUT)
        self.assertEqual(C.cod_iesire(t), 0)
        t = C.o_trecere(FakeBaza(lista=[dict(LISTA[0])]), {"asistent": FakeCititor([])}, n=40, log=TACUT)
        self.assertTrue(t["rezultate"][0]["ok"]); self.assertEqual(C.cod_iesire(t), 4)
        t = C.o_trecere(FakeBaza(lista=[dict(LISTA[0])]), {"asistent": FakeCititor([rand(1, pre="", ora_meta="")])}, n=40, log=TACUT)
        self.assertEqual(C.cod_iesire(t), 4)
        self.assertEqual(C.cod_iesire(C.o_trecere(FakeBaza(esec_lista=J.EroareBaza("x")), {}, log=TACUT)), 3)
        self.assertEqual(C.cod_iesire(C.o_trecere(FakeBaza(lista=[]), {}, log=TACUT)), 0)

    def test_exceptie_neasteptata_nu_opreste_trecerea(self):
        lista = [dict(LISTA[0]), dict(LISTA[0], contact_id=2, numar="40710000002")]
        class CititorRau(FakeCititor):
            def deschide(self, cont, numar, eticheta=None):
                if numar == NUMAR: raise SystemError("neasteptat")
                return T
        t = C.o_trecere(FakeBaza(lista=lista), {"asistent": CititorRau([rand(1)], numere=NUMERE_B)}, n=40, log=TACUT)
        self.assertFalse(t["rezultate"][0]["ok"]); self.assertTrue(t["rezultate"][1]["ok"])


EFECTE = {"adresa": "https://web.whatsapp.com/", "dialoguri": 0, "meniuri": 0, "popup": 0}


class FakePage:
    """Pagina Playwright falsa: evaluate() intoarce capturile pregatite (titlu + numerele din panou + randuri), in ordine; derularea are raspuns separat;
    butoane = cate butoane „Inchide” vizibile intoarce locator().all()."""
    def __init__(self, capturi, derulare="miscare", butoane=1, panou_ramane=True, dispare=True, aduce=True, extinde=None, efecte=None,
                 rezultate=None, casete=1, caseta="", caseta_blocata=False, aplicatie=True, incarcare_ok=True, main_inainte=None, main_dupa=None,
                 panou_initial=False, rand_schimbat=False, info_schimbat=None, caseta_blocata_dupa=0, capat=None):
        """butoane = cate butoane de inchidere vizibile IN containerul panoului; panou_ramane = panoul inca exista la termina(); dispare = dupa click panoul dispare;
        aduce = raspunsul pasului de completare (randul gasit unic si adus in ecran); extinde = raspunsurile lui _JS_EXTINDE, in ordine (ultimul se repeta);
        efecte = raspunsurile lui _JS_EFECTE dupa apasare (implicit aceleasi ca inainte).
        Cautarea (deschiderea fara reincarcare): rezultate = ce arata lista cand caseta contine textul cautat ({sectiuni, rezultate}; implicit un singur
        rezultat in „Conversatii” cu titlul T; None = interfata fara antete recunoscute); casete = cate casete de cautare in #side (0 = interfata lipsa);
        caseta = textul initial; caseta_blocata = caseta nu se goleste (fill("") ignorat); aplicatie = #side + #pane-side prezente; incarcare_ok = dupa
        incarcarea paginii lista apare; main_inainte / main_dupa = {titlu, ids} din #main inainte / dupa clicul pe rezultat; panou_initial = „Detalii contact”
        ramas deschis inainte de deschidere; rand_schimbat = la cererea randului (clic) lista s-a schimbat (null)."""
        self.capturi = list(capturi); self.derulari = 0; self.clickuri = []; self.butoane = butoane; self.panou_prezent = panou_initial
        self.panou_ramane = panou_ramane; self.dispare = dispare; self.aduce = aduce; self.aduse = []; self.argumente = []; self.asteptari = 0
        self.extinde = list(extinde or [{"apasat": True, "efecte": dict(EFECTE)}]); self.efecte = list(efecte or [dict(EFECTE)]); self.extinse = []; self.ordine = []
        self.derulare = {"miscare": {"inainte": 5000, "dupa": 4000}, "sus": {"inainte": 0, "dupa": 0}, None: None}[derulare]
        # starile listei de rezultate, in ordine: fiecare citire cu caseta completata o consuma pe prima (ultima se repeta)
        st = {"sectiuni": ["conv"], "rezultate": [{"sectiune": "conv", "titlu": T}]} if rezultate is None else rezultate
        self.stari = list(st) if isinstance(st, list) else [st]
        self.casete = casete; self.caseta = caseta; self.caseta_blocata = caseta_blocata; self.aplicatie = aplicatie; self.incarcare_ok = incarcare_ok
        # #main dupa fiecare clic: implicit conversatia contactului, cu randuri NOI la fiecare clic (alta conversatie decat cea de dinainte)
        self.main_inainte = main_inainte or {"titlu": None, "ids": []}; self.main_dupa = main_dupa
        # info_schimbat = functie (info -> info) pentru lista recitita la alegerea randului; caseta_blocata_dupa = primele N goliri ignorate (apoi merg)
        self.info_schimbat = info_schimbat; self.caseta_blocata_dupa = caseta_blocata_dupa; self.pauze = []
        # capat = raspunsurile derularii la capat (_JS_LA_CAPAT), in ordine (ultimul se repeta); implicit: deja jos, inaltimea constanta
        self.capat = list(capat or [{"derulabil": True, "sus": 4000, "vizibil": 1000, "inaltime": 5000}])
        self.rand_schimbat = rand_schimbat; self.url = None; self.adrese = []; self.umpleri = []; self.clic_rezultat = []; self.deschisa = False
        pg = self
        class _Loc:
            def __init__(self, sel): self.sel = sel
            @property
            def first(self): return self
            def count(self):
                if self.sel == C.CititorCdp.SEL_PANOU: return 1 if pg.panou_prezent and pg.panou_ramane else 0
                if self.sel == C.CititorCdp.SEL_CAUTARE: return pg.casete
                return 1
            def fill(self, text, timeout=None):
                assert self.sel == C.CititorCdp.SEL_CAUTARE, self.sel                       # nicio alta caseta nu e completata
                pg.umpleri.append(text); pg.ordine.append("fill")
                if text == "" and pg.caseta_blocata_dupa > 0: pg.caseta_blocata_dupa -= 1; return
                if not (pg.caseta_blocata and text == ""): pg.caseta = text
            def click(self, timeout=None):
                pg.clickuri.append(self.sel); pg.ordine.append("click " + self.sel)
                if self.sel == '#main header [data-testid="conversation-info-header-button"]': pg.panou_prezent = True
                if self.sel == C.CititorCdp.SEL_INCHIDE and pg.dispare: pg.panou_prezent = False
            def wait_for(self, timeout=None, state=None):
                if self.sel == C.CititorCdp.SEL_PANOU and state == "detached" and pg.panou_prezent and pg.panou_ramane: raise TimeoutError("panoul nu a disparut")
                if self.sel == "#pane-side" and not pg.aplicatie: raise TimeoutError("lista conversatiilor nu a aparut")
            def all(self): return [self] * (pg.butoane if self.sel == C.CititorCdp.SEL_INCHIDE else 1)
            def is_visible(self): return True
        self._Loc = _Loc
    def evaluate(self, js, arg=None):
        if js == C._JS_DERULARE: self.derulari += 1; return self.derulare
        if js == C._JS_ADUCE: self.aduse.append(arg["id"]); self.argumente.append(arg); self.ordine.append("aduce"); return self.aduce
        if js == C._JS_EXTINDE:
            self.extinse.append(arg); self.ordine.append("extinde")
            return self.extinde.pop(0) if len(self.extinde) > 1 else self.extinde[0]
        if js == C._JS_EFECTE: self.ordine.append("efecte"); return self.efecte.pop(0) if len(self.efecte) > 1 else self.efecte[0]
        if js == C._JS_APLICATIE: self.ordine.append("aplicatie"); return self.aplicatie
        if js == C._JS_LA_CAPAT:
            self.ordine.append("capat"); v = self.capat.pop(0) if len(self.capat) > 1 else self.capat[0]
            return dict(v) if isinstance(v, dict) else v
        if js == C._JS_MAIN:
            if not self.deschisa: return dict(self.main_inainte)
            return dict(self.main_dupa) if self.main_dupa else {"titlu": T, "ids": [cheie(1000 + len(self.clic_rezultat))]}
        if js == C._JS_CAUTARE:
            assert arg == {"index": None}, arg                                              # citirea; randul de apasat vine doar prin evaluate_handle
            if not self.casete: return None
            if not self.caseta: return {"caseta": "", "sectiuni": [], "rezultate": []}
            st = self.stari.pop(0) if len(self.stari) > 1 else self.stari[0]
            return {"caseta": self.caseta, "sectiuni": list(st["sectiuni"]), "rezultate": [dict(x) for x in st["rezultate"]]}
        self.ordine.append("captura")
        c = self.capturi.pop(0) if len(self.capturi) > 1 else self.capturi[0]
        # browserul real intoarce si fusul IANA; capturile pregatite fara el = Europe/Bucharest (testele de fus il pun explicit)
        return dict(c, fus=C.FUS_ROMANIA) if isinstance(c, dict) and "fus" not in c else c
    def deschideri_panou(self): return self.clickuri.count('#main header [data-testid="conversation-info-header-button"]')
    def inchideri_panou(self): return self.clickuri.count(C.CititorCdp.SEL_INCHIDE)
    def locator(self, s): return self._Loc(s)
    def wait_for_timeout(self, ms): self.asteptari += 1; self.pauze.append(ms)
    def goto(self, url, **k):
        self.url = url; self.adrese.append(url); self.ordine.append("goto")
        self.caseta = ""                                                                    # pagina reincarcata: cautarea goala
        if url == C.CititorCdp.URL_APLICATIE and self.incarcare_ok: self.aplicatie = True
    def evaluate_handle(self, js, arg=None):
        assert js == C._JS_CAUTARE and isinstance(arg.get("index"), int), arg
        pg = self
        st = self.stari[0]
        # lista recitita in acelasi apel: starea curenta (sau cea „schimbata” de test, ex. un rezultat in plus aparut intre citire si clic)
        info = {"caseta": self.caseta, "sectiuni": list(st["sectiuni"]), "rezultate": [dict(x) for x in st["rezultate"]]}
        if self.info_schimbat: info = self.info_schimbat(info)
        x = st["rezultate"][arg["index"]] if arg["index"] < len(st["rezultate"]) else None
        # aceeasi verificare ca in JS: caseta = cautarea, rezultatul din „Conversatii” cu acel titlu, unic
        bun = (not self.rand_schimbat and self.caseta == arg["caseta"] and x is not None and x["sectiune"] == "conv" and x["titlu"] == arg["titlu"]
               and sum(1 for y in st["rezultate"] if y["sectiune"] == "conv" and y["titlu"] == arg["titlu"]) == 1)
        class _El:
            def click(self, timeout=None): pg.clic_rezultat.append(dict(arg)); pg.ordine.append("clic rezultat"); pg.deschisa = True
        class _H:
            def __init__(self, nume=None): self.nume = nume
            def get_property(self, nume): return _H(nume)
            def as_element(self): return _El() if self.nume == "rand" and bun else None
            def json_value(self): return info if self.nume == "info" else None
            def dispose(self): pg.ordine.append("dispose" + (" " + self.nume if self.nume else ""))
        self.ordine.append("handle")
        return _H()


def cititor_fals(capturi, n_max=None, **k):
    d = tempfile.mkdtemp(prefix="wa_lacat_")
    c = C.CititorCdp("9999", "asistent", d); c.page = FakePage(capturi, **k); c._titlu = T; c._numar = NUMAR; c._eticheta = T
    if n_max: c.MAX_PASI = n_max
    return c


class CititorReal(unittest.TestCase):
    def test_derulare_pana_la_n_chei_incarcate(self):
        toate = [rand(k) for k in range(1, 101)]
        c = cititor_fals([inst(toate[60:]), inst(toate[20:65])])
        r = c.mesaje(70)
        self.assertFalse(r["incomplet"]); self.assertEqual(len(r["instantanee"]), 2); self.assertEqual(c.page.derulari, 1)
        # scheletele NU se numara la n: cu 40 de schelete + 10 incarcate se mai deruleaza
        c = cititor_fals([inst([schelet(k) for k in range(1, 41)] + [rand(k) for k in range(41, 51)]), inst([rand(k) for k in range(1, 46)] + [schelet(k) for k in range(46, 51)])])
        r = c.mesaje(40)
        self.assertFalse(r["incomplet"]); self.assertEqual(c.page.derulari, 1)

    def test_derularea_fara_chei_noi_dar_cu_pozitie_schimbata_continua(self):
        # DOM-ul real (08.12.2026): derularea randeaza scheletele existente fara sa adauge chei; „nicio cheie noua” NU inseamna „sus de tot”
        c = cititor_fals([inst([schelet(k) for k in range(1, 6)] + [rand(k) for k in range(6, 11)]), inst([rand(k) for k in range(1, 11)])])
        r = c.mesaje(8)
        self.assertEqual((r["incomplet"], c.page.derulari), (False, 1))

    def test_sus_de_tot_se_asteapta_mesajele_mai_vechi(self):
        # panoul e sus, iar WhatsApp aduce mesajele mai vechi cu intarziere: dupa o asteptare apare inceputul conversatiei
        c = cititor_fals([inst([rand(k) for k in range(5, 9)]), inst([rand(k) for k in range(5, 9)]), inst([criptare()] + [rand(k) for k in range(1, 9)])], derulare="sus")
        r = c.mesaje(40)
        self.assertFalse(r["incomplet"]); self.assertEqual(sorted(C.chei_incarcate(r["instantanee"]) - {criptare()["id"]}), [cheie(k) for k in range(1, 9)])

    def test_inceput_confirmat_vs_neconfirmat(self):
        c = cititor_fals([inst([criptare(), rand(1), rand(2)])])
        self.assertFalse(c.mesaje(40)["incomplet"])
        c = cititor_fals([inst([sistem(CRIPTARE), rand(1), rand(2)])])                            # forma veche (fara id) ramane recunoscuta
        self.assertFalse(c.mesaje(40)["incomplet"])
        for primul in (schelet(0), rand(0, parti=[], brut=CRIPTARE)):                            # schelet / mesaj (nu sistem) cu textul anuntului: neconfirmat
            r = cititor_fals([inst([primul, rand(1), rand(2)])], derulare="sus").mesaje(40)
            self.assertEqual((r["incomplet"], r["motiv"]), (True, "INCEPUT_NECONFIRMAT"))
        r = cititor_fals([inst([schelet(0), rand(1), rand(2)])], n_max=4).mesaje(40)            # panoul se tot misca fara nimic nou: limita, nu „gata”
        self.assertEqual((r["incomplet"], r["motiv"]), (True, "LIMITA_DERULARE"))

    def test_limita_derularii_e_incompleta(self):
        capt = [inst([rand(k) for k in range(195 - 10 * i, 210 - 10 * i)]) for i in range(10)]
        r = cititor_fals(capt, n_max=3).mesaje(500)
        self.assertEqual((r["incomplet"], r["motiv"]), (True, "LIMITA_DERULARE"))

    def test_derulare_imposibila_si_discontinuitate(self):
        r = cititor_fals([inst([rand(5), rand(6)])], derulare=None).mesaje(40)
        self.assertEqual((r["incomplet"], r["motiv"]), (True, "DERULARE_IMPOSIBILA"))
        r = cititor_fals([inst([rand(50), rand(51)]), inst([rand(1), rand(2)])]).mesaje(40)
        self.assertEqual((r["incomplet"], r["motiv"]), (True, "DERULARE_DISCONTINUA"))

    def deschide(self, capturi, **k):
        d = tempfile.mkdtemp(prefix="wa_lacat_")
        c = C.CititorCdp("9999", "asistent", d); c.page = FakePage(capturi, **k)
        return c

    def test_deschiderea_tine_detalii_contact_deschis_si_verifica_numarul(self):
        fara = dict(numere=[], panou=False)
        c = self.deschide([inst([rand(1)], **fara), inst([rand(1), rand(2)]), inst([criptare(), rand(1), rand(2)])])
        self.assertEqual(c.deschide("asistent", NUMAR, T), T)
        self.assertTrue(c.numar_verificat)
        # fara reincarcare (09.12.2026): deschisa prin cautare (numarul scris in caseta, apoi golita), nicio navigare
        self.assertEqual((c.page.adrese, c.page.umpleri, c.mod_deschidere), ([], [NUMAR, ""], "cautare"))
        self.assertEqual((c.page.deschideri_panou(), c.page.inchideri_panou()), (1, 0))                # panoul RAMANE deschis pe toata citirea
        r = c.mesaje(40)
        self.assertEqual(r["instantanee"][0], C._instantaneu_norm(inst([rand(1), rand(2)])))           # captura cu panoul deschis = primul instantaneu
        c.termina(); c.termina()
        self.assertEqual(c.page.inchideri_panou(), 1)                                                   # inchis o singura data
        for gresit in (dict(numere=NUMERE_B), dict(numere=NUMERE + NUMERE_B), dict(numere=[]), dict(panou=False), dict(titlu="Alt Contact")):
            c = self.deschide([inst([rand(1)], **fara), inst([rand(1)], **gresit)])
            c.deschide("asistent", NUMAR, T); self.assertFalse(c.numar_verificat, gresit)
        # jak r2 P1: titlul arata ca numarul cerut, dar poate fi NUMELE salvat al altui contact -> panoul se deschide si aici, numarul se ia doar din el
        nr_t = "+40 710 000 001"
        c = self.deschide([inst([rand(1)], nr_t, **fara), inst([rand(1)], nr_t)])
        c.deschide("asistent", NUMAR, T); self.assertTrue(c.numar_verificat); self.assertEqual(c.page.deschideri_panou(), 1)
        for alt in (dict(numere=NUMERE_B), fara):                                                   # contactul B numit „+40 710 000 001”
            c = self.deschide([inst([rand(1)], nr_t, **fara), inst([rand(1)], nr_t, **alt)])
            c.deschide("asistent", NUMAR, T); self.assertFalse(c.numar_verificat, alt)

    def test_inchiderea_panoului_doar_in_panou(self):
        for butoane in (0, 2):
            c = self.deschide([inst([rand(1)], numere=[], panou=False), inst([rand(1)])], butoane=butoane)
            c.deschide("asistent", NUMAR, T)
            with self.assertRaises(RuntimeError) as cm: c.termina()
            self.assertIn("ABORT_DETALII_NEINCHISE", str(cm.exception)); self.assertEqual(c.page.inchideri_panou(), 0)
        # jak r2 P2: panoul a disparut (alt chat selectat) si a aparut alt dialog cu „Close”: nimic apasat
        c = self.deschide([inst([rand(1)], numere=[], panou=False), inst([rand(1)])], panou_ramane=False)
        c.deschide("asistent", NUMAR, T); c.termina()
        self.assertEqual(c.page.inchideri_panou(), 0); self.assertEqual(c.SEL_INCHIDE.count('[data-testid="drawer-right"]:has([data-testid="chat-info-drawer"])'), 2)
        # click facut, dar panoul nu dispare: eroare raportata
        c = self.deschide([inst([rand(1)], numere=[], panou=False), inst([rand(1)])], dispare=False)
        c.deschide("asistent", NUMAR, T)
        with self.assertRaises(RuntimeError) as cm: c.termina()
        self.assertIn("nu a disparut", str(cm.exception))

    def test_contact_omonim_dupa_verificare_opreste_citirea(self):
        # jak r1 P1: dupa verificarea numarului lui A, un om selecteaza B (ACELASI nume salvat): captura urmatoare are titlul identic, dar alt numar
        c = self.deschide([inst([rand(1)], numere=[], panou=False), inst([rand(1), rand(2)]), inst([rand(50), rand(51)], numere=NUMERE_B)])
        c.deschide("asistent", NUMAR, T)
        with self.assertRaises(RuntimeError) as cm: c.mesaje(40)
        self.assertIn("ABORT_CONVERSATIA_SCHIMBATA", str(cm.exception))
        # B selectat INAINTEA primei capturi: numarul neverificat -> colectarea refuza IDENTITATE (nimic citit, nimic scris)
        c = self.deschide([inst([rand(1)], numere=[], panou=False), inst([rand(50)], numere=NUMERE_B)])
        b = FakeBaza(); r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii()); self.assertEqual(c.page.inchideri_panou(), 1)
        # panoul inchis intre capturi (alt chat selectat): la fel
        c = self.deschide([inst([rand(1)], numere=[], panou=False), inst([rand(1)]), inst([rand(1)], numere=[], panou=False)])
        c.deschide("asistent", NUMAR, T)
        with self.assertRaises(RuntimeError): c.mesaje(40)

    def test_deschiderea_refuza_antet_gresit(self):
        c = self.deschide([inst([rand(1)], "Alt Contact")])
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_WRONG_CHAT", str(cm.exception))

    def test_titlul_schimbat_intre_instantanee_opreste_citirea(self):
        for alt in ("Alt Contact", "+40 710 000 001"):                                            # si un titlu care ar trece singur de antet_confirma
            c = cititor_fals([inst([rand(5)]), inst([rand(4)], alt)])
            with self.assertRaises(RuntimeError) as cm: c.mesaje(40)
            self.assertIn("ABORT_CONVERSATIA_SCHIMBATA", str(cm.exception))
        with self.assertRaises(RuntimeError): cititor_fals([inst([], None)]).mesaje(40)
        c = cititor_fals([inst([])]); c._titlu = None
        with self.assertRaises(RuntimeError): c.mesaje(40)

    def test_numar_din_detalii(self):
        self.assertTrue(C.numar_din_detalii(["+40 710 000 001"], NUMAR))
        self.assertTrue(C.numar_din_detalii(["0710 000 001", "+40 710 000 001"], NUMAR))
        for gresit in ([], None, ["+40 710 000 002"], ["+40 710 000 001", "+40 710 000 002"], ["+40 710 000 001", "123"], [5]):
            self.assertFalse(C.numar_din_detalii(gresit, NUMAR), gresit)
        self.assertFalse(C.numar_din_detalii(["+40 710 000 001"], "abc"))


# ------------------------------------------------------------------------------------------- deschiderea fara reincarcarea paginii (decizia owner-ului 09.12.2026)
DESCHISA = [inst([rand(1)], numere=[], panou=False), inst([rand(1), rand(2)])]     # captura de dupa deschidere (fara panou) + cea cu „Detalii contact”


def conv(titlu=T, sectiune="conv"):
    return {"sectiune": sectiune, "titlu": titlu}


def pagina_cautare(capturi=None, **k):
    c = C.CititorCdp("9999", "asistent", tempfile.mkdtemp(prefix="wa_lacat_"))
    c.page = FakePage(capturi or list(DESCHISA), **k)
    return c


def ultima(o, eveniment):
    return len(o) - 1 - o[::-1].index(eveniment)


class DeschidereFaraReincarcare(unittest.TestCase):
    NAV = f"https://web.whatsapp.com/send?phone={NUMAR}"

    def ok(self, c, eticheta=T):
        """Deschiderea asteptata reusita: un refuz = asertiune picata (nu eroare: mutantii se numara doar pe asertiuni)."""
        try: return c.deschide("asistent", NUMAR, eticheta)
        except RuntimeError as e: self.fail(f"deschiderea a refuzat: {e}")

    def test_textul_cautat_si_alegerea_rezultatului(self):
        self.assertEqual((C.text_cautare(NUMAR), C.text_cautare("+40 710 000 001"), C.text_cautare("abc")), (NUMAR, NUMAR, None))
        self.assertEqual(C.alege_rezultat([conv("Alt"), conv()], NUMAR, T), (1, None))
        self.assertEqual(C.alege_rezultat([conv("+40 710 000 001")], NUMAR, None), (0, None))                # contact nesalvat: titlul = numarul
        for rez in ([], [conv("Alt")], [conv(T, "mesaje")], [conv(T, "contacte")], [conv(T, None)], [conv(T, "necunoscuta")], [conv("+40 710 000 002")],
                    [conv(T), conv(T)], [conv(T), conv("+40 710 000 001")], [{"sectiune": "conv", "titlu": None}], "x"):
            self.assertIsNone(C.alege_rezultat(rez, NUMAR, T)[0], rez)
        self.assertIn("ambiguu", C.alege_rezultat([conv(T), conv(T)], NUMAR, T)[1])
        self.assertTrue(C.rezultate_citite({"caseta": NUMAR, "sectiuni": ["mesaje"], "rezultate": []}, NUMAR))
        for r in (None, {"caseta": NUMAR + "1", "sectiuni": ["conv"], "rezultate": []}, {"caseta": NUMAR, "sectiuni": [], "rezultate": [conv()]},
                  {"caseta": NUMAR, "sectiuni": ["necunoscuta"], "rezultate": [conv()]}, {"caseta": NUMAR, "sectiuni": ["conv"]}):
            self.assertFalse(C.rezultate_citite(r, NUMAR), r)

    def test_deschiderea_prin_cautare(self):
        c = pagina_cautare()
        self.assertEqual(self.ok(c), T)
        self.assertTrue(c.numar_verificat)
        self.assertEqual((c.page.adrese, c.page.umpleri, c.page.caseta), ([], [NUMAR, ""], ""))                  # nicio reincarcare; caseta golita
        self.assertEqual(c.page.clic_rezultat, [{"index": 0, "titlu": T, "caseta": NUMAR}])
        self.assertEqual((c.mod_deschidere, c.deschideri), ("cautare", {"cautare": 1, "rezerva": 0, "incarcari": 0}))
        o = c.page.ordine
        # clic pe rezultat -> caseta golita -> abia apoi captura de identitate si „Detalii contact”
        self.assertLess(o.index("clic rezultat"), ultima(o, "fill")); self.assertLess(ultima(o, "fill"), o.index("captura"))
        self.assertEqual(sorted(x for x in o if x.startswith("dispose")), ["dispose", "dispose info", "dispose rand"]); self.assertEqual(c.page.deschideri_panou(), 1)
        # contact nesalvat (titlul = numarul), fara eticheta: rezultatul numeric e cel apasat
        nr_t = "+40 710 000 001"
        c = pagina_cautare([inst([rand(1)], nr_t, numere=[], panou=False), inst([rand(1)], nr_t)],
                           rezultate={"sectiuni": ["conv", "mesaje"], "rezultate": [conv("Alt Contact"), conv(nr_t), conv(nr_t, "mesaje")]},
                           main_dupa={"titlu": nr_t, "ids": [cheie(1)]})
        self.assertEqual(self.ok(c, None), nr_t); self.assertTrue(c.numar_verificat)
        self.assertEqual([x["index"] for x in c.page.clic_rezultat], [1])

    def test_rezultatele_se_citesc_pana_la_doua_citiri_identice(self):
        # prima citire = lista inca nefiltrata (alt rezultat pe pozitia 0, contactul pe 1); dupa filtrare contactul e singurul: se apasa pozitia din lista STABILA
        c = pagina_cautare(rezultate=[{"sectiuni": ["conv"], "rezultate": [conv("Alt Contact"), conv()]}, {"sectiuni": ["conv"], "rezultate": [conv()]}])
        self.ok(c)
        self.assertEqual([x["index"] for x in c.page.clic_rezultat], [0]); self.assertEqual(c.mod_deschidere, "cautare")

    def test_rezultat_ambiguu_sau_lipsa_abandon_fara_scriere(self):
        cazuri = (({"sectiuni": ["conv"], "rezultate": [conv(), conv()]}, "ambiguu"),
                  ({"sectiuni": ["conv"], "rezultate": [conv("Alt Contact")]}, "niciun rezultat"),
                  ({"sectiuni": ["conv"], "rezultate": []}, "niciun rezultat"),
                  # contactul doar in „Mesaje” / „Contacte” / dupa un antet necunoscut: nu se apasa (ar deschide conversatia la un mesaj vechi)
                  ({"sectiuni": ["conv", "mesaje"], "rezultate": [conv("Alt Contact"), conv(T, "mesaje")]}, "niciun rezultat"),
                  ({"sectiuni": ["contacte"], "rezultate": [conv(T, "contacte")]}, "niciun rezultat"),
                  ({"sectiuni": ["conv", "necunoscuta"], "rezultate": [conv(T, "necunoscuta")]}, "niciun rezultat"))
        for st, motiv in cazuri:
            c = pagina_cautare(rezultate=st)
            with self.assertRaises(RuntimeError, msg=st) as cm: c.deschide("asistent", NUMAR, T)
            self.assertIn("ABORT_CAUTARE", str(cm.exception)); self.assertIn(motiv, str(cm.exception))
            # nimic apasat, nicio navigare, caseta golita, „Detalii contact” neatins
            self.assertEqual((c.page.clic_rezultat, c.page.adrese, c.page.umpleri, c.page.caseta, c.page.deschideri_panou()), ([], [], [NUMAR, ""], "", 0), st)
            b = FakeBaza(); r = C.colecteaza_conversatia(b, pagina_cautare(rezultate=st), LISTA[0], n=40, log=TACUT, acum=ACUM)
            self.assertFalse(r["ok"]); self.assertIn("ABORT_CAUTARE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())
        # rezultatul s-a schimbat intre citire si clic (verificat iar in acelasi apel cu alegerea randului): nimic apasat
        c = pagina_cautare(rand_schimbat=True)
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_CAUTARE", str(cm.exception)); self.assertEqual((c.page.clic_rezultat, c.page.caseta), ([], ""))
        self.assertEqual(sorted(x for x in c.page.ordine if x.startswith("dispose")), ["dispose", "dispose info", "dispose rand"])
        # jak r1 P2-3: lista recitita la alegere are in plus un rezultat cu numarul complet (doua potriviri dupa antet_confirma, desi titlul ales e unic)
        c = pagina_cautare(info_schimbat=lambda i: dict(i, rezultate=i["rezultate"] + [conv("+40 710 000 001")]))
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_CAUTARE (rezultatul s-a schimbat", str(cm.exception)); self.assertEqual((c.page.clic_rezultat, c.page.caseta), ([], ""))
        # sau orice alta schimbare a listei (alt antet, alt titlu): nimic apasat
        c = pagina_cautare(info_schimbat=lambda i: dict(i, sectiuni=i["sectiuni"] + ["mesaje"]))
        with self.assertRaises(RuntimeError): c.deschide("asistent", NUMAR, T)
        self.assertEqual(c.page.clic_rezultat, [])

    def test_conversatie_gresita_dupa_cautare(self):
        for main_inainte, main_dupa in (
                (None, {"titlu": "Alt Contact", "ids": [cheie(50)]}),                                       # clicul a deschis alt contact
                ({"titlu": "Alt Contact", "ids": [cheie(50), cheie(51)]}, {"titlu": T, "ids": [cheie(51), cheie(52)]}),  # antetul nou, randurile vechi raman
                ({"titlu": "Alt Contact", "ids": [cheie(50)]}, {"titlu": T, "ids": []})):                              # nimic nou incarcat
            # (acelasi titlu INAINTE de clic = conversatia tinta poate fi deja deschisa: decide panoul, vezi test_conversatia_tinta_deja_deschisa)
            c = pagina_cautare(main_inainte=main_inainte, main_dupa=main_dupa)
            with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
            self.assertIn("ABORT_WRONG_CHAT", str(cm.exception)); self.assertEqual((c.page.caseta, c.page.deschideri_panou()), ("", 0))
            self.assertEqual(c.page.ordine.count("captura"), 0)                                        # nimic capturat
        # conversatia anterioara a altui contact: schimbarea e dovedita (titlu + randuri noi) -> deschisa
        c = pagina_cautare(main_inainte={"titlu": "Alt Contact", "ids": [cheie(50)]})
        self.assertEqual(self.ok(c), T)
        # antetul capturii de identitate nu e al contactului -> ABORT_WRONG_CHAT (verificarea de dupa deschidere, neschimbata)
        c = pagina_cautare([inst([rand(1)], "Alt Contact")])
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_WRONG_CHAT", str(cm.exception))
        # contact omonim: „Detalii contact” arata alt numar -> IDENTITATE prin colectare, nimic scris
        b = FakeBaza(); c = pagina_cautare([inst([rand(1)], numere=[], panou=False), inst([rand(50)], numere=NUMERE_B)])
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii()); self.assertTrue(r["deschis_prin_cautare"])

    def test_rezerva_navigarea_o_singura_data(self):
        for k, motiv, umpleri in ((dict(casete=0), "CAUTARE_LIPSA", []), (dict(casete=2), "CAUTARE_LIPSA", []),
                                  (dict(rezultate={"sectiuni": [], "rezultate": [conv()]}), "CAUTARE_NERECUNOSCUTA", [NUMAR, ""]),
                                  (dict(rezultate={"sectiuni": ["necunoscuta"], "rezultate": [conv(T, "necunoscuta")]}), "CAUTARE_NERECUNOSCUTA", [NUMAR, ""]),
                                  (dict(caseta="Ion", caseta_blocata=True), "CAUTARE_NEGOLITA_LA_INCEPUT", [""])):
            c = pagina_cautare(**k)
            self.assertEqual(self.ok(c), T, motiv); self.assertTrue(c.numar_verificat)
            # o singura navigare (ca inainte), cautarea nu se reia, nimic apasat in lista
            self.assertEqual((c.page.adrese, c.page.clic_rezultat, c.page.umpleri), ([self.NAV], [], umpleri), motiv)
            self.assertEqual((c.mod_deschidere, c.deschideri), ("rezerva: " + motiv, {"cautare": 0, "rezerva": 1, "incarcari": 0}))
            self.assertEqual(c.page.ordine.count("goto"), 1)
        # numaratorile ajung in rezultatul conversatiei (booleene: trec de filtrul jurnalului lansatorului)
        b = FakeBaza(); r = C.colecteaza_conversatia(b, pagina_cautare(casete=0), LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertEqual((r["deschidere_rezerva"], r["deschis_prin_cautare"], r["deschidere"]), (True, False, "rezerva: CAUTARE_LIPSA"))
        r = C.colecteaza_conversatia(FakeBaza(), pagina_cautare(), LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertEqual((r["deschidere_rezerva"], r["deschis_prin_cautare"]), (False, True))

    def test_caseta_golita(self):
        # un text ramas in caseta: golit INAINTE de cautare
        c = pagina_cautare(caseta="Ion")
        self.ok(c)
        self.assertEqual((c.page.umpleri, c.page.caseta, c.mod_deschidere), (["", NUMAR, ""], "", "cautare"))
        # caseta nu se goleste dupa deschidere: refuz inainte de orice citire
        c = pagina_cautare(caseta_blocata=True)
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_CAUTARE_NEGOLITA", str(cm.exception))
        self.assertEqual((c.page.deschideri_panou(), c.page.ordine.count("captura"), c.page.adrese), (0, 0, []))

    def test_pagina_incarcata_o_singura_data_pe_trecere(self):
        c = pagina_cautare(DESCHISA * 2, aplicatie=False)
        self.ok(c); c.termina(); self.ok(c)
        self.assertEqual(c.page.adrese, [C.CititorCdp.URL_APLICATIE])                                 # o singura incarcare, apoi doar cautari
        self.assertEqual(c.deschideri, {"cautare": 2, "rezerva": 0, "incarcari": 1})
        self.assertEqual(c.page.ordine.count("aplicatie"), 1)                                         # verificata o data pe trecere
        c = pagina_cautare(DESCHISA * 2)
        self.ok(c); c.termina(); self.ok(c)
        self.assertEqual((c.page.adrese, c.deschideri["incarcari"]), ([], 0))                          # deja incarcata: nimic reincarcat
        c = pagina_cautare(aplicatie=False, incarcare_ok=False)                                         # ecranul de conectare: refuz, nimic cautat
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_WHATSAPP_NEINCARCAT", str(cm.exception)); self.assertEqual(c.page.umpleri, [])

    def test_detalii_contact_ramas_deschis_se_inchide_inainte(self):
        c = pagina_cautare(panou_initial=True)
        self.ok(c)
        o = c.page.ordine
        self.assertIn("click " + C.CititorCdp.SEL_INCHIDE, o)                                         # panoul ramas a fost inchis
        self.assertLess(o.index("click " + C.CititorCdp.SEL_INCHIDE), o.index("fill"))
        self.assertEqual((c.page.inchideri_panou(), c.page.deschideri_panou()), (1, 1))
        c = pagina_cautare(panou_initial=True, butoane=2)                                               # nu se poate inchide sigur: refuz, nimic cautat
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_DETALII_NEINCHISE", str(cm.exception)); self.assertEqual((c.page.umpleri, c.page.inchideri_panou()), ([], 0))
        # doua conversatii la rand fara termina() intre ele: panoul primei e inchis inainte de cautarea celei de-a doua
        c = pagina_cautare(DESCHISA * 2)
        self.ok(c); self.ok(c)
        self.assertEqual((c.page.inchideri_panou(), c.page.deschideri_panou(), c.deschideri["cautare"]), (1, 2, 2))
        o = c.page.ordine
        self.assertLess(o.index("click " + C.CititorCdp.SEL_INCHIDE), o.index("fill", o.index("click " + C.CititorCdp.SEL_INCHIDE)))

    def test_conversatia_tinta_deja_deschisa(self):
        # jak r1 P1-1: tinta e chiar conversatia afisata (un singur contact urmarit / lasata deschisa): randurile nu se schimba dupa clic -> acceptata dupa
        # cateva verificari; identitatea o decide numarul din „Detalii contact”, ca la orice deschidere
        acelasi = {"titlu": T, "ids": [cheie(1), cheie(2)]}
        c = pagina_cautare(main_inainte=acelasi, main_dupa=acelasi)
        self.assertEqual(self.ok(c), T); self.assertTrue(c.numar_verificat); self.assertEqual(c.mod_deschidere, "cautare")
        self.assertEqual(c.page.adrese, [])
        # contact omonim afisat (acelasi titlu), clicul nu schimba nimic: panoul arata alt numar -> numar_verificat False, colectarea refuza, nimic scris
        b = FakeBaza()
        c = pagina_cautare([inst([rand(1)], numere=[], panou=False), inst([rand(50)], numere=NUMERE_B)], main_inainte=acelasi, main_dupa=acelasi)
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertIn("IDENTITATE", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())
        # alt titlu inainte si randuri neschimbate dupa: tot ABORT_WRONG_CHAT (nu e „deja deschisa”)
        c = pagina_cautare(main_inainte={"titlu": "Alt Contact", "ids": [cheie(1)]}, main_dupa={"titlu": T, "ids": [cheie(1)]})
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_WRONG_CHAT", str(cm.exception))

    def test_citirea_porneste_de_la_mesajele_recente(self):
        # jak r2 P1: conversatia tinta deja deschisa, ramasa derulata in istoric: inainte de prima captura cu panoul, panoul e adus la capat pana la doua
        # citiri consecutive (CITIRI_CAPAT) la capat cu aceeasi inaltime (WhatsApp incarca mesajele noi: inaltimea creste, numaratoarea reincepe)
        acelasi = {"titlu": T, "ids": [cheie(1), cheie(2)]}
        sus = {"derulabil": True, "sus": 0, "vizibil": 1000, "inaltime": 5000}
        jos5, jos6_nu, jos6 = dict(sus, sus=4000), dict(sus, sus=4000, inaltime=6000), dict(sus, sus=5000, inaltime=6000)
        c = pagina_cautare(main_inainte=acelasi, main_dupa=acelasi, capat=[sus, jos5, jos5, jos6_nu, jos6, jos6, jos6])
        self.assertEqual(self.ok(c), T); self.assertTrue(c.numar_verificat)
        o = c.page.ordine
        self.assertEqual(o.count("capat"), 7)                                                           # doua citiri egale NU ajung (r3): trei
        self.assertLess(ultima(o, "capat"), ultima(o, "captura"))                                      # la capat INAINTEA capturii cu panoul
        self.assertLess(o.index("click #main header [data-testid=\"conversation-info-header-button\"]"), o.index("capat"))
        # nici un panou derulabil (totul in ecran): o singura verificare
        c = pagina_cautare(capat=[{"derulabil": False}]); self.ok(c)
        self.assertEqual(c.page.ordine.count("capat"), 1)
        # nu ajunge niciodata la capat / raspuns ilizibil: refuz, nimic citit / scris (si pe calea de rezerva)
        for capat, k in (([sus], {}), ([None], {}), ([sus], {"casete": 0})):
            b = FakeBaza(); c = pagina_cautare(capat=capat, **k)
            r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
            self.assertIn("ABORT_CAPAT_NECONFIRMAT", r.get("eroare") or ""); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())
            self.assertEqual(c.page.ordine.count("capat"), C.CititorCdp.PASI_CAPAT)

    def test_capatul_recent_verificat_dupa_citire(self):
        # jak r3 P1: la deschidere capatul parea stabil, dar mesajele mai noi se incarca mai tarziu; citirea s-a terminat imediat (>= n chei incarcate)
        vechi = [rand(k) for k in range(1, 51)]
        c = cititor_fals([inst(vechi), inst([rand(k) for k in range(45, 56)])])
        r = c.mesaje(40)
        self.assertFalse(r["incomplet"]); self.assertEqual(c.capat_final, {"chei_noi": 5})
        p = C.planifica(r["instantanee"], None, T, ACUM, NUMAR)
        self.assertEqual(ids(p["lot"]), list(range(1, 56))); self.assertTrue(p["curat"])                 # mesajele noi citite, legate de restul
        self.assertIn(int(C.CititorCdp.MIN_CAPAT_S * 1000), c.page.pauze)                               # verificarea la cel putin MIN_CAPAT_S
        o = c.page.ordine
        self.assertEqual(o[-4:], ["capat", "capat", "capat", "captura"])
        # mesajele noi NU se leaga de ce s-a citit (alt capat): citirea e incompleta, semnalata, reperul ramane
        c = cititor_fals([inst(vechi), inst([rand(k) for k in range(60, 66)])])
        r = c.mesaje(40)
        self.assertEqual((r["incomplet"], r["motiv"]), (True, "CAPAT_MUTAT"))
        b = FakeBaza(); rz = C.colecteaza_conversatia(b, FakeCititor(r), LISTA[0], n=40, log=TACUT, acum=ACUM)     # citirea aceasta, prin colectare
        self.assertFalse(rz["complet"]); self.assertFalse(rz["reper_mutat"]); self.assertTrue(any("CITIRE_INCOMPLETA (CAPAT_MUTAT)" in str(x) for x in b.progres()[-1]))
        # jak r4 P1: captura de la capat are un SCHELET nou (mesaj aparut, neincarcat): captura se adauga -> nerezolvat, lipsa semnalata, reperul ramane
        c = cititor_fals([inst(vechi), inst([rand(k) for k in range(45, 51)] + [schelet(51)])])
        r = c.mesaje(40)
        self.assertEqual((len(r["instantanee"]), c.capat_final), (2, {"chei_noi": 1}))
        p = C.planifica(r["instantanee"], None, T, ACUM, NUMAR)
        self.assertEqual(p["numar"]["nerezolvate"], 1); self.assertFalse(p["curat"]); self.assertFalse(p["complet"])
        b = FakeBaza(); rz = C.colecteaza_conversatia(b, FakeCititor(r), LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertEqual((rz["complet"], rz["reper_mutat"], rz["lipsa_semnalata"]), (False, False, 1))
        # o cheie vazuta pana acum doar ca schelet, incarcata abia in captura de la capat: adaugata (continutul ei e citit)
        c = cititor_fals([inst(vechi[:-1] + [schelet(50)]), inst([rand(k) for k in range(45, 51)])], aduce=False)    # completarea nu l-a putut aduce
        r = c.mesaje(40)
        self.assertEqual(c.capat_final, {"chei_noi": 1}); self.assertEqual(ids(C.planifica(r["instantanee"], None, T, ACUM, NUMAR)["lot"]), list(range(1, 51)))
        # nimic nou la capat: captura nu se adauga, citirea ramane cum era
        c = cititor_fals([inst(vechi)])
        r = c.mesaje(40)
        self.assertEqual((len(r["instantanee"]), c.capat_final, r["incomplet"]), (1, {"chei_noi": 0}, False))
        # capatul nu mai poate fi confirmat dupa citire / alta conversatie la capat: refuz (nimic scris)
        c = cititor_fals([inst(vechi)], capat=[{"derulabil": True, "sus": 0, "vizibil": 1000, "inaltime": 5000}])
        with self.assertRaises(RuntimeError) as cm: c.mesaje(40)
        self.assertIn("ABORT_CAPAT_NECONFIRMAT", str(cm.exception))
        c = cititor_fals([inst(vechi), inst([rand(k) for k in range(45, 56)], numere=NUMERE_B)])
        with self.assertRaises(RuntimeError) as cm: c.mesaje(40)
        self.assertIn("ABORT_CONVERSATIA_SCHIMBATA", str(cm.exception))

    def test_rezultate_recunoscute_dar_instabile_abandon(self):
        # jak r1 P2-5: antetul „Conversaţii” recunoscut la fiecare citire, dar lista se schimba mereu -> ABORT_CAUTARE (nu rezerva)
        a, b_ = {"sectiuni": ["conv"], "rezultate": [conv("A")]}, {"sectiuni": ["conv"], "rezultate": [conv("B")]}
        c = pagina_cautare(rezultate=[a, b_] * 20)
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_CAUTARE (rezultatele nu s-au stabilizat)", str(cm.exception))
        self.assertEqual((c.page.adrese, c.page.clic_rezultat, c.page.caseta, c.deschideri["rezerva"]), ([], [], "", 0))

    def test_incarcarea_esuata_nu_se_repeta_in_aceeasi_trecere(self):
        # jak r1 P2-4: ecranul de conectare -> o singura incercare de incarcare pe trecere, apoi refuz imediat la fiecare conversatie
        c = pagina_cautare(aplicatie=False, incarcare_ok=False)
        for _ in range(3):
            with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
            self.assertIn("ABORT_WHATSAPP_NEINCARCAT", str(cm.exception))
        self.assertEqual((c.page.adrese, c.deschideri["incarcari"], c.page.umpleri), ([C.CititorCdp.URL_APLICATIE], 1, []))

    def test_golirea_esuata_dupa_abandon_e_raportata(self):
        # jak r1 P2-6: rezultat ambiguu SI caseta care nu se goleste: refuzul spune ambele; termina() mai incearca o data golirea si raporteaza esecul
        amb = {"sectiuni": ["conv"], "rezultate": [conv(), conv()]}
        c = pagina_cautare(rezultate=amb, caseta_blocata=True)
        with self.assertRaises(RuntimeError) as cm: c.deschide("asistent", NUMAR, T)
        self.assertIn("ABORT_CAUTARE_NEGOLITA", str(cm.exception)); self.assertIn("dupa: ABORT_CAUTARE (2 rezultate", str(cm.exception))
        with self.assertRaises(RuntimeError) as cm: c.termina()
        self.assertIn("ABORT_CAUTARE_NEGOLITA", str(cm.exception)); self.assertEqual(c.page.caseta, NUMAR)
        # golirea merge la a doua incercare (in termina): caseta goala la final, prin colectare (nimic scris)
        b = FakeBaza(); c = pagina_cautare(rezultate=amb, caseta_blocata_dupa=1)
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertIn("ABORT_CAUTARE_NEGOLITA", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii()); self.assertEqual(c.page.caseta, "")
        # deschidere reusita: termina() nu mai atinge caseta (deja goala, nescrisa)
        c = pagina_cautare(); self.ok(c); n = len(c.page.umpleri); c.termina()
        self.assertEqual(len(c.page.umpleri), n)

    def test_caseta_doar_in_bara_laterala_si_codul_js(self):
        self.assertTrue(all(s.strip().startswith("#side ") for s in C.CititorCdp.SEL_CAUTARE.split(",")))
        for t in (C._JS_CAUTARE, C._JS_MAIN, C._JS_APLICATIE, C._JS_LA_CAPAT):
            self.assertFalse(any(0x200B <= ord(ch) <= 0x200F or 0x202A <= ord(ch) <= 0x202E or 0x2060 <= ord(ch) <= 0x206F or ch == chr(0xFEFF) for ch in t))
            self.assertNotIn(".click(", t); self.assertNotIn("Enter", t)                               # JS-ul doar citeste / alege; clicul il da cititorul


# ------------------------------------------------------------------------------------------- runda 2 pe DOM-ul real (08.12.2026 seara): zilele, marginile, completarea
ZI_08 = datetime.date(2026, 12, 8)                                        # marti
ACUM_08 = datetime.datetime(2026, 12, 8, 17, 19, tzinfo=UTC)              # 19:19 ora Romaniei (ora probei coordonatorului)
D6, D7, D8 = "06.12.2026", "07.12.2026", "08.12.2026"


def datat(k, hhmm, zi, out=False, **extra):
    """Mesaj cu data-pre-plain-text „[HH:MM, ZZ.LL.AAAA]” si ora din msg-meta."""
    return rand(k, out, pre=f"[{hhmm}, {zi}] {EU if out else T}: ", ora_meta=hhmm, **extra)


def m(r, *marcaje):
    """Randul r cu marcajele dintre el si randul anterior din ACELASI instantaneu (ce intoarce extractorul: lista, eventual goala)."""
    return dict(r, marcaje=list(marcaje))


def inst_zi(randuri, zi="2026-12-08", **k):
    return dict(inst(randuri, **k), zi=zi)


def ora_k(p, k):
    return next((x.get("ora_mesaj") for x in p["lot"] if x["cheie_sursa"] == cheie(k)), None)


def conversatia_de_proba(separatoare=True, ultimul="restrans", eticheta_ieri="Ieri"):
    """Forma sondata pe conversatia de proba (08.12.2026 23:20, contul asistent, doar structura; continutul si id-urile INVENTATE, orele si zilele cele vazute):
    22 de randuri; separatoarele „duminică” / „Ieri” / „Azi” intre randuri, randate si langa schelete (inaintea primului rand PREZENT al zilei); cinci
    instantanee de la capat spre inceput, fiecare cu alte schelete (S0: 1..12 schelete; S1: 1..5; S2: 1 si 17..19; S3: 14..19, plus anuntul si primul
    mesaj; S4: 13..19); documentele / media fara data-pre-plain-text; ultimul mesaj (Azi 07:48) e restrans („Citeste mai mult”). ultimul: "restrans" / "doc" (document fara pre: nu e margine) / None (lipseste)."""
    video = dict(doc(18, "16:55", out=True), doc="", video=True)
    pl = {22: datat(22, "15:21", D6), 1: datat(1, "16:48", D6, out=True, img=True), 2: doc(2, "16:49", out=True), 3: datat(3, "16:53", D6, out=True),
          4: datat(4, "16:53", D6, out=True, img=True), 5: doc(5, "16:54", out=True), 6: datat(6, "21:28", D6, out=True), 7: doc(7, "21:34", out=True),
          8: doc(8, "21:35", out=True), 9: datat(9, "21:36", D6), 10: doc(10, "21:39", out=True), 11: doc(11, "21:47", out=True), 12: doc(12, "21:49", out=True),
          13: datat(13, "07:47", D7, out=True), 14: datat(14, "07:50", D7), 15: doc(15, "08:58", out=True), 16: datat(16, "08:58", D7, out=True),
          17: doc(17, "15:36", out=True), 18: video, 19: doc(19, "18:20", out=True),
          20: datat(20, "07:48", D8, out=True, restrans=True) if ultimul == "restrans" else doc(20, "07:48", out=True)}
    zi_de = lambda k: "duminică" if k in (0, 22) or k <= 12 else (eticheta_ieri if k <= 19 else "Azi")
    def instantaneu(prezente):
        out, ultima = [], None
        for k, incarcat in prezente:
            if k == 20 and ultimul is None: continue
            r = criptare() if k == 0 else (pl[k] if incarcat else schelet(k))
            if k and incarcat:                                                   # geometria reala (fereastra ingusta, „Detalii contact” deschis)
                iesit = bool(r["stare"]); r = dict(r, poz=12 if iesit else -22, aliniere="flex-end" if iesit else "flex-start")
            out.append(m(r, *([zi_de(k)] if separatoare and zi_de(k) != ultima else []))); ultima = zi_de(k)
        return inst_zi(out)
    toate = range(1, 21)
    return [instantaneu([(k, k >= 13) for k in toate]), instantaneu([(k, k >= 6) for k in toate]), instantaneu([(k, 2 <= k <= 16 or k == 20) for k in toate]),
            instantaneu([(0, True), (22, True)] + [(k, k <= 13 or k == 20) for k in toate]), instantaneu([(0, True), (22, True)] + [(k, k <= 12 or k == 20) for k in toate])]


class Separatoare(unittest.TestCase):
    def test_tabelul_zilelor(self):
        # asteptat din calendar: 08.12.2026 = marti; WhatsApp scrie ziua saptamanii pentru 2..6 zile in urma (02..06.12), „Ieri” pentru 07.12
        Z = lambda z: datetime.date(2026, 12, z)
        for t, z in (("Azi", Z(8)), ("AZI", Z(8)), ("Today", Z(8)), ("Ieri", Z(7)), ("yesterday", Z(7)), ("duminică", Z(6)), ("Duminica", Z(6)), ("sâmbătă", Z(5)),
                     ("SAMBATA", Z(5)), ("vineri", Z(4)), ("joi", Z(3)), ("miercuri", Z(2)), ("sunday", Z(6)), ("06.12.2026", Z(6)), ("6.12.2026", Z(6)),
                     ("6 decembrie 2026", Z(6)), ("6 December 2026", Z(6)), ("30.11.2026", datetime.date(2026, 11, 30)), (chr(0x202A) + "Ieri" + chr(0x202C), Z(7)),
                     ("  ieri ", Z(7)), ("1 mai 2026", datetime.date(2026, 5, 1))):
            self.assertEqual(C.zi_separator(t, ZI_08), z, t)
        # marti (azi / acum 7 zile), luni (= ieri; acum 8 zile), viitorul, data inexistenta, „/” (ordinea zi / luna ambigua), fara an, alt text = necunoscut
        for t in ("marți", "marţi", "Marti", "tuesday", "luni", "monday", "09.12.2026", "31.11.2026", "6/12/2026", "12/6/2026", "6 decembrie", "Salut", "",
                  None, 5, "Ieri 10:00", "2026-12-06", "<lung>", "<multe>", "Mesaj fixat"):
            self.assertIsNone(C.zi_separator(t, ZI_08), t)
        for t in ("3 mesaje necitite", "1 mesaj necitit", "2 UNREAD MESSAGES"):
            self.assertIs(C.zi_separator(t, ZI_08), C.NEUTRU, t)
        for t in ("Azi", "Ieri", "duminică"):                                                 # fara ziua citirii: doar datele absolute
            self.assertIsNone(C.zi_separator(t, None), t)
        self.assertEqual(C.zi_separator("06.12.2026", None), Z(6))

    def test_ziua_citirii(self):
        self.assertEqual(C.zi_citire({"zi": "2026-12-08"}), ZI_08)
        for z in (None, "", "08.12.2026", "2026-13-01", "2026-12-8", 20261208, "2026-12-08T10:00"):
            self.assertIsNone(C.zi_citire({"zi": z}), z)
        self.assertIsNone(C.zi_citire(None))

    def plan_zi(self, *instantanee, acum=ACUM_08):
        return C.planifica([inst_zi(s) if isinstance(s, list) else s for s in instantanee], None, T, acum, NUMAR)

    def test_intervalul_zilei_din_separatoarele_prezente(self):
        # documentul de dupa ultimul mesaj datat (07.12 08:58), citit pe 08.12 19:19: ziua = intre separatorul dinainte („Ieri”) si cel de dupa („Azi”)
        a = datat(1, "08:58", D7, out=True)
        p = self.plan_zi([m(a, "Ieri"), m(doc(2, "15:36", out=True)), m(doc(3, "09:00", out=True), "Azi")])
        self.assertEqual((ora_k(p, 2), ora_k(p, 3)), ("2026-12-07T13:36:00Z", "2026-12-08T07:00:00Z"))
        self.assertEqual((p["numar"]["ore_din_separator"], p["numar"]["ore_nededuse"]), (2, 0)); self.assertTrue(p["curat"])
        # jak r1 P1-1: separatorul „Azi” LIPSESTE (documentul poate fi de azi) -> intervalul [07.12, ?] nu decide: nededus, nu ziua precedenta
        p = self.plan_zi([m(a, "Ieri"), m(doc(2, "15:36", out=True))])
        self.assertIsNone(ora_k(p, 2)); self.assertEqual(p["numar"]["ore_nededuse"], 1); self.assertFalse(p["curat"])
        p = self.plan_zi([m(a), m(doc(2, "15:36", out=True))])
        self.assertIsNone(ora_k(p, 2))
        # un separator lipsa intr-un instantaneu, prezent in altul: intersectia intervalelor
        p = self.plan_zi([m(a, "Ieri"), m(doc(2, "15:36", out=True))], [m(a, "Ieri"), m(doc(2, "15:36", out=True)), m(doc(3, "09:00", out=True), "Azi")])
        self.assertEqual(ora_k(p, 2), "2026-12-07T13:36:00Z")

    def test_primul_mesaj_fara_margine_jos(self):
        # inainte nu exista niciun mesaj datat: marginea de jos vine doar din separator (fara el = nededus)
        p = self.plan_zi([m(criptare(), "duminică"), m(doc(2, "16:49", out=True)), m(datat(3, "08:00", D7, out=True), "Ieri")])
        self.assertEqual(ora_k(p, 2), "2026-12-06T14:49:00Z")
        p = self.plan_zi([m(criptare()), m(doc(2, "16:49", out=True)), m(datat(3, "08:00", D7, out=True), "Ieri")])
        self.assertIsNone(ora_k(p, 2))

    def test_marcajele_nerecunoscute_nu_dau_margini_iar_lipsa_listei_rupe_ordinea(self):
        a = datat(1, "08:58", D7, out=True)
        for marcaj in ("Mesaj fixat", "2 mesaje necitite", "6 decembrie"):                    # nu sunt margini, dar nici nu le sterg pe celelalte
            p = self.plan_zi([m(a, "Ieri"), m(doc(2, "15:36", out=True), marcaj), m(doc(3, "09:00", out=True), "Azi")])
            self.assertEqual(ora_k(p, 2), "2026-12-07T13:36:00Z", marcaj)
        # rand fara lista de marcaje (neatins de parcurgere): nicio margine din separatoare peste el, in niciun sens
        p = self.plan_zi([m(a, "Ieri"), doc(2, "15:36", out=True), m(doc(3, "09:00", out=True), "Azi")])
        self.assertIsNone(ora_k(p, 2))
        p = self.plan_zi([m(criptare(), "duminică"), doc(2, "16:49", out=True), m(datat(3, "08:00", D7, out=True), "Ieri")])
        self.assertIsNone(ora_k(p, 2))
        # un rand stricat (eroare) intre separator si document rupe doar marginea de jos din separator; cea de sus ramane (pozitia e dovedita)
        p = self.plan_zi([m(a, "Ieri"), {"eroare": "EVALUARE: x"}, m(doc(2, "15:36", out=True)), m(doc(3, "09:00", out=True), "Azi")])
        self.assertEqual(ora_k(p, 2), "2026-12-07T13:36:00Z")

    def test_separator_contrazis_le_anuleaza_pe_toate(self):
        # eticheta veche („Azi” randat ieri) / alta forma: un rand datat in afara intervalului lui -> NICIUN separator nu se foloseste
        a = datat(1, "08:58", D7, out=True)
        rest = [m(doc(2, "15:36", out=True)), m(doc(3, "09:00", out=True), "Azi")]
        p = self.plan_zi([m(a, "Azi")] + rest)
        self.assertIsNone(ora_k(p, 2)); self.assertGreater(p["numar"]["separatoare_contrazise"], 0)
        p = self.plan_zi([m(a, "Ieri")] + rest, [m(a, "Azi")] + rest)                        # contrazis in alt instantaneu
        self.assertIsNone(ora_k(p, 2)); self.assertGreater(p["numar"]["separatoare_contrazise"], 0)
        p = self.plan_zi([m(doc(2, "15:36", out=True), "Azi"), m(datat(3, "16:00", D7, out=True, restrans=True))])   # si un rand restrans contrazice
        self.assertIsNone(ora_k(p, 2)); self.assertGreater(p["numar"]["separatoare_contrazise"], 0)
        p = self.plan_zi([m(a, "Ieri")] + [m(doc(2, "15:36", out=True), "Azi")] + [m(datat(4, "09:00", D7, out=True))])   # randul datat de DUPA „Azi” e de ieri
        self.assertGreater(p["numar"]["separatoare_contrazise"], 0)
        # separatoarele in ordine necrescatoare in acelasi instantaneu = forma necunoscuta
        p = self.plan_zi([m(a, "Azi", "Ieri")] + rest)
        self.assertIsNone(ora_k(p, 2)); self.assertGreater(p["numar"]["separatoare_contrazise"], 0)

    def test_separator_dintr_o_captura_data_sigura_din_alta(self):
        # jak r2 P1: captura 1 = separatoarele langa SCHELETE (A sub „Ieri”, C sub „Azi”); captura 2 = aceleasi randuri incarcate, datate (A 06.12, C 08.12),
        # fara separatoare. Data sigura a lui A contrazice „Ieri” din cealalta captura -> separatoarele ignorate; B (12:00, fara data) ramane nededus.
        for extra in ({}, {"restrans": True}, {"poz": -300}):                                   # ancore persistabile / restranse / cu directie incerta
            a, c = datat(1, "10:00", D6, out=True, **extra), datat(3, "14:00", D8, out=True, **extra)
            s1 = [m(schelet(1), "Ieri"), m(doc(2, "12:00", out=True)), m(schelet(3), "Azi")]
            s2 = [m(a), m(doc(2, "12:00", out=True)), m(c)]
            for ordine in ((s1, s2), (s2, s1)):
                p = self.plan_zi(*ordine)
                self.assertIsNone(ora_k(p, 2), (extra, ordine is s1)); self.assertGreater(p["numar"]["separatoare_contrazise"], 0)
                self.assertFalse(p["curat"])
        # aceeasi forma, dar datele sigure CONFIRMA separatoarele (A 07.12 sub „Ieri”): B se deduce pe 07.12, in ambele ordini
        s1 = [m(schelet(1), "Ieri"), m(doc(2, "12:00", out=True)), m(schelet(3), "Azi")]
        s2 = [m(datat(1, "10:00", D7, out=True)), m(doc(2, "12:00", out=True)), m(datat(3, "14:00", D8, out=True))]
        for ordine in ((s1, s2), (s2, s1)):
            p = self.plan_zi(*ordine)
            self.assertEqual((ora_k(p, 2), p["numar"]["separatoare_contrazise"]), ("2026-12-07T10:00:00Z", 0))

    def test_intervale_disjuncte_pe_instantanee(self):
        # un instantaneu pune documentul intre „Ieri” si „Azi” (07.12), altul dupa „Azi” (08.12): intersectia e goala -> contradictie, nimic ghicit
        a = datat(1, "08:58", D7, out=True)
        p = self.plan_zi([m(a, "Ieri"), m(doc(2, "10:00", out=True)), m(doc(3, "11:00", out=True), "Azi")],
                         [m(a, "Ieri"), m(doc(2, "10:00", out=True), "Azi"), m(doc(3, "11:00", out=True))])
        self.assertIsNone(ora_k(p, 2)); self.assertGreater(p["numar"]["separatoare_contrazise"], 0)

    def test_separatorul_nu_trece_peste_margini(self):
        p = self.plan_zi([m(datat(1, "09:00", D7, out=True), "Ieri"), m(doc(2, "08:30", out=True)), m(doc(3, "09:00", out=True), "Azi")])
        self.assertIsNone(ora_k(p, 2))                                                         # inaintea mesajului datat anterior din aceeasi zi
        p = self.plan_zi([m(datat(1, "09:00", D8, out=True), "Azi"), m(doc(2, "20:30", out=True))])    # dupa momentul citirii (19:19)
        self.assertIsNone(ora_k(p, 2))
        p = self.plan_zi([m(doc(2, "03:30", out=True), "25.10.2026"), m(doc(3, "10:00", out=True), "26.10.2026")],
                         acum=datetime.datetime(2026, 10, 26, 10, 0, tzinfo=UTC))                       # ora dublata, chiar cu ziua sigura
        self.assertIsNone(ora_k(p, 2))

    def test_fara_ziua_citirii_doar_datele_absolute(self):
        a = datat(1, "08:58", D7, out=True)
        p = C.planifica([inst([m(a, "Ieri"), m(doc(2, "15:36", out=True)), m(doc(3, "09:00", out=True), "Azi")])], None, T, ACUM_08, NUMAR)
        self.assertIsNone(ora_k(p, 2))
        p = C.planifica([inst([m(a, D7), m(doc(2, "15:36", out=True)), m(doc(3, "09:00", out=True), D8)])], None, T, ACUM_08, NUMAR)
        self.assertEqual(ora_k(p, 2), "2026-12-07T13:36:00Z")

    def test_marginea_din_ora_dublata_e_intervalul_intreg(self):
        # jak r1 P1-3: 25.10.2026, „03:40” din pre poate fi 00:40Z SAU 01:40Z; documentul „03:30” intre 02:50 si 03:40: 00:30Z sau 01:30Z -> nededus
        a = datat(1, "02:50", "25.10.2026", out=True); b = datat(5, "03:40", "25.10.2026", out=True, restrans=True)
        p = C.planifica([inst([a, doc(2, "03:30", out=True), b])], None, T, datetime.datetime(2026, 10, 25, 12, 0, tzinfo=UTC), NUMAR)
        self.assertIsNone(ora_k(p, 2)); self.assertEqual(p["numar"]["ore_nededuse"], 1)
        self.assertEqual([J.iso(x) for x in C.interval_pre(b["pre"])], ["2026-10-25T00:40:00Z", "2026-10-25T01:40:00Z"])
        self.assertEqual(C.interval_pre(a["pre"])[0], C.interval_pre(a["pre"])[1])             # ora obisnuita: un singur moment
        self.assertIsNone(C.interval_pre("[03:30, 29.03.2026] X: "))                           # ora inexistenta
        # marginea de jos in ora dublata: se ia cel mai devreme moment posibil
        a2 = datat(1, "03:10", "25.10.2026", out=True); b2 = datat(5, "05:00", "25.10.2026", out=True)
        p = C.planifica([inst([a2, doc(2, "04:00", out=True), b2])], None, T, datetime.datetime(2026, 10, 25, 12, 0, tzinfo=UTC), NUMAR)
        self.assertEqual(ora_k(p, 2), "2026-10-25T02:00:00Z")

    def test_mesajul_restrans_sau_cu_directie_incerta_e_margine(self):
        # proba reala 08.12: ultimul mesaj datat (Azi 07:48) era restrans; ora lui e sigura -> documentele de ieri se deduc si fara separatoare
        a = datat(1, "08:58", D7, out=True)
        for b in (datat(5, "07:48", D8, out=True, restrans=True), datat(5, "07:48", D8, out=True, poz=-300)):
            p = self.plan_zi([a, doc(2, "15:36", out=True), doc(3, "18:20", out=True), b])
            self.assertEqual((ora_k(p, 2), ora_k(p, 3)), ("2026-12-07T13:36:00Z", "2026-12-07T16:20:00Z"), b)
            self.assertEqual(p["numar"]["ore_nededuse"], 0); self.assertFalse(p["curat"]); self.assertEqual(ids(p["lot"]), [1, 2, 3])
        # aceeasi cheie cu doua momente diferite pe instantanee: nu e margine
        b = datat(5, "07:48", D8, out=True, restrans=True)
        p = self.plan_zi([a, doc(2, "15:36", out=True), b], [a, doc(2, "15:36", out=True), dict(b, pre=f"[07:49, {D8}] {EU}: ")])
        self.assertIsNone(ora_k(p, 2))
        # un rand strain nu e margine (citirea e oricum anulata)
        p = self.plan_zi([a, doc(2, "15:36", out=True), datat(5, "07:48", D8, eticheta="Altcineva:")])
        self.assertIsNone(ora_k(p, 2))


class ConversatiaDeProba(unittest.TestCase):
    """Cap-coada pe forma reala (fixture-ul conversatia_de_proba): asteptarile vin din sonda (zilele separatoarelor, orele din msg-meta), nu din cod."""

    def test_trecerea_completa_mai_putin_mesajul_restrans(self):
        p = C.planifica(conversatia_de_proba(), None, T, ACUM_08, NUMAR)
        n = p["numar"]
        self.assertEqual(ids(p["lot"]), [22] + list(range(1, 20)))                            # 20 de mesaje: tot, mai putin anuntul si mesajul restrans
        self.assertEqual({k: ora_k(p, k) for k in (2, 15, 17, 18, 19)}, {2: "2026-12-06T14:49:00Z", 15: "2026-12-07T06:58:00Z", 17: "2026-12-07T13:36:00Z",
                                                                          18: "2026-12-07T14:55:00Z", 19: "2026-12-07T16:20:00Z"})
        self.assertEqual((n["ore_deduse"], n["ore_din_separator"], n["ore_nededuse"], n["separatoare_contrazise"]), (11, 11, 0, 0))
        self.assertEqual((n["nerezolvate"], n["schelete_rezolvate"], n["neincarcat"], n["restrans"], n["discontinuu"]), (0, 19, 34, 5, 0))
        # doar mesajul restrans ramane lipsa: 5 aparitii restranse, O cheie neextinsa (runda 3: lipsa pe chei, extinse_esuat)
        self.assertEqual((C.lipsa_din(n), n["extinse_esuat"], n["extinse_ok"]), (1, 1, 0)); self.assertFalse(p["curat"])

    def test_fiecare_reparatie_singura_ajunge(self):
        # fara separatoare: marginea de sus = ora mesajului restrans
        p = C.planifica(conversatia_de_proba(separatoare=False), None, T, ACUM_08, NUMAR)
        self.assertEqual((p["numar"]["ore_nededuse"], p["numar"]["ore_din_separator"], ora_k(p, 19)), (0, 0, "2026-12-07T16:20:00Z"))
        # ultimul mesaj = document fara pre (nu e margine): doar separatoarele „Ieri” .. „Azi” decid ziua documentelor de ieri
        p = C.planifica(conversatia_de_proba(ultimul="doc"), None, T, ACUM_08, NUMAR)
        self.assertEqual((p["numar"]["ore_nededuse"], ora_k(p, 17), ora_k(p, 19), ora_k(p, 20)), (0, "2026-12-07T13:36:00Z", "2026-12-07T16:20:00Z", "2026-12-08T05:48:00Z"))
        self.assertTrue(p["curat"])
        # ... iar fara separatoare = esecul probei reale (3 documente de ieri nededuse; cel de azi 07:48 e unic: ieri 07:48 < 08:58)
        p = C.planifica(conversatia_de_proba(separatoare=False, ultimul="doc"), None, T, ACUM_08, NUMAR)
        self.assertEqual((p["numar"]["ore_nededuse"], ora_k(p, 17), ora_k(p, 18), ora_k(p, 19)), (3, None, None, None))
        # jak r1 P1-1: fara mesajul de azi nu exista separatorul „Azi”: documentele de dupa „Ieri” pot fi si de azi -> nededuse, nu ghicite
        p = C.planifica(conversatia_de_proba(ultimul=None), None, T, ACUM_08, NUMAR)
        self.assertEqual((p["numar"]["ore_nededuse"], ora_k(p, 17), ora_k(p, 19)), (3, None, None))
        # eticheta veche („Azi” pe ziua de ieri): contrazisa de mesajele datate de ieri -> separatoarele ignorate, nimic ghicit
        p = C.planifica(conversatia_de_proba(ultimul="doc", eticheta_ieri="Azi"), None, T, ACUM_08, NUMAR)
        self.assertEqual((p["numar"]["separatoare_contrazise"] > 0, ora_k(p, 17)), (True, None))

    def test_colectarea_pe_forma_reala(self):
        b = FakeBaza(); c = FakeCititor({"instantanee": conversatia_de_proba(), "incomplet": False})
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM_08)
        self.assertTrue(r["ok"]); self.assertEqual(r["valide"], 20); self.assertEqual(r["lipsa_semnalata"], 1); self.assertFalse(r["reper_mutat"])
        self.assertIn("ore_din_separator 11", b.progres()[0][5][0]); self.assertIn("schelete_rezolvate 19", b.progres()[0][5][0])


class CititorZiSiCompletare(unittest.TestCase):
    SEARA = datetime.datetime(2026, 12, 8, 17, 0, tzinfo=UTC)                 # 19:00 ora Romaniei

    def ceas(self, *momente):
        rest = list(momente)
        return lambda: rest.pop(0) if len(rest) > 1 else rest[0]

    def captura(self, zb, zi0=ZI_08, ceas=None, **extra):
        c = cititor_fals([dict(inst([rand(1)]), zi_browser=zb, **extra)]); c._zi0 = zi0; c.ceas = ceas or (lambda: self.SEARA)
        return c._captura()["zi"]

    def test_ziua_citirii_doar_daca_browserul_si_romania_coincid(self):
        self.assertEqual(self.captura("2026-12-08"), "2026-12-08")
        for zb in ("2026-12-07", None, "08.12.2026", 20261208):                                  # alt fus in browser / forma necunoscuta
            self.assertIsNone(self.captura(zb), zb)
        self.assertIsNone(self.captura("2026-12-08", zi0=None))                                  # nedeschis prin deschide()
        miezul = self.ceas(datetime.datetime(2026, 12, 8, 21, 59, 59, tzinfo=UTC), datetime.datetime(2026, 12, 8, 22, 0, 1, tzinfo=UTC))
        self.assertIsNone(self.captura("2026-12-08", ceas=miezul))                               # miezul noptii intre inainte si dupa captura
        dupa = lambda: datetime.datetime(2026, 12, 8, 22, 30, tzinfo=UTC)                         # 00:30 pe 09.12: pagina incarcata ieri
        self.assertIsNone(self.captura("2026-12-09", ceas=dupa))
        self.assertIsNone(self.captura(None, zi="2026-12-08"))                                  # „zi” venita din pagina nu trece: doar zi_browser verificat

    def test_fusul_browserului_trebuie_sa_fie_romania(self):
        # jak r1 P1-2: browser in UTC la 12:00 = aceeasi zi ca Romania, dar orele si etichetele sunt in alt fus -> citirea se opreste, nimic scris
        self.assertEqual(self.captura("2026-12-08", fus="Europe/Bucharest"), "2026-12-08")
        for fus in ("UTC", "Europe/Chisinau", "Europe/Athens", "", None, 3):
            with self.assertRaises(RuntimeError, msg=fus) as cm: self.captura("2026-12-08", fus=fus)
            self.assertIn("ABORT_FUS_BROWSER", str(cm.exception))
        c = self.deschide_fus("UTC"); b = FakeBaza()
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertFalse(r["ok"]); self.assertIn("ABORT_FUS_BROWSER", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())

    def deschide_fus(self, fus):
        c = C.CititorCdp("9999", "asistent", tempfile.mkdtemp(prefix="wa_lacat_"))
        c.page = FakePage([dict(inst([rand(1)], numere=[], panou=False), fus=fus), dict(inst([rand(1), rand(2)]), fus=fus)]); c.ceas = lambda: self.SEARA
        return c

    def test_deschiderea_retine_ziua(self):
        c = C.CititorCdp("9999", "asistent", tempfile.mkdtemp(prefix="wa_lacat_"))
        c.page = FakePage([dict(inst([rand(1)], numere=[], panou=False), zi_browser="2026-12-08"), dict(inst([rand(1), rand(2)]), zi_browser="2026-12-08")])
        c.ceas = lambda: self.SEARA
        c.deschide("asistent", NUMAR, T)
        self.assertEqual(c._zi0, ZI_08); self.assertEqual(c.mesaje(40)["instantanee"][0]["zi"], "2026-12-08")

    def test_completarea_aduce_scheletele_ramase(self):
        c = cititor_fals([inst([criptare(), rand(1), rand(2), schelet(3), rand(4)]), inst([criptare(), rand(1), rand(2), rand(3), rand(4)])])
        r = c.mesaje(40)
        self.assertEqual(c.page.aduse, [cheie(3)]); self.assertEqual(c.completari, {"aduse": 1, "incarcate": 1})
        self.assertEqual(c.page.argumente, [{"id": cheie(3), "titlu": T, "cifre": NUMAR}])       # identitatea verificata in ACELASI apel cu derularea
        p = C.planifica(r["instantanee"], None, T, ACUM, NUMAR)
        self.assertEqual((ids(p["lot"]), p["numar"]["nerezolvate"], p["numar"]["schelete_rezolvate"]), ([1, 2, 3, 4], 0, 1)); self.assertTrue(p["curat"])

    def test_completarea_are_limite(self):
        s = inst([criptare(), rand(1), schelet(2), rand(3)])
        c = cititor_fals([s]); r = c.mesaje(40)                                                  # nu se incarca niciodata: ASTEPTARI_INCARCARE capturi, apoi lipsa
        self.assertEqual((c.page.aduse, len(r["instantanee"]), c.completari), ([cheie(2)], 1 + c.ASTEPTARI_INCARCARE, {"aduse": 1, "incarcate": 0}))
        self.assertEqual(C.planifica(r["instantanee"], None, T, ACUM, NUMAR)["numar"]["nerezolvate"], 1)
        c = cititor_fals([s], aduce=False); r = c.mesaje(40)                                     # randul negasit / gasit de mai multe ori: nicio captura in plus
        self.assertEqual((c.page.aduse, len(r["instantanee"]), c.completari["aduse"]), ([cheie(2)], 1, 0))
        c = cititor_fals([inst([criptare()] + [rand(k) if k % 2 else schelet(k) for k in range(1, 21)])]); c.MAX_COMPLETARI = 3
        c.mesaje(40)
        self.assertEqual(c.page.aduse, [cheie(2), cheie(4), cheie(6)])                          # cel mult MAX_COMPLETARI, fiecare o singura data
        c = cititor_fals([inst([schelet(80), rand(1), schelet(2), rand(3)])], n_max=2)          # marginea (inaintea primei chei incarcate) nu se aduce
        r = c.mesaje(40)
        self.assertEqual((r["motiv"], c.page.aduse), ("LIMITA_DERULARE", [cheie(2)]))

    def test_completarea_nu_ruleaza_dupa_discontinuitate_si_verifica_identitatea(self):
        c = cititor_fals([inst([rand(50), schelet(51), rand(52)]), inst([rand(1), rand(2)])])
        r = c.mesaje(40)
        self.assertEqual((r["motiv"], c.page.aduse), ("DERULARE_DISCONTINUA", []))
        c = cititor_fals([inst([criptare(), rand(1), schelet(2), rand(3)]), inst([criptare(), rand(1), rand(2), rand(3)], numere=NUMERE_B)])
        with self.assertRaises(RuntimeError) as cm: c.mesaje(40)
        self.assertIn("ABORT_CONVERSATIA_SCHIMBATA", str(cm.exception))


# ------------------------------------------------------------------------------------------- runda 3 (09.12.2026): „Afiseaza mai mult” apasat de colector
# Forma sondata pe conversatia de proba (09.12.2026, doar lungimi / booleene): textul restrans se termina cu „…” (U+2026), dupa apasare butonul dispare in
# < 600 ms, textul creste (762 -> 1235 de caractere), textul restrans fara „…” e prefixul celui intreg, aceeasi data-pre-plain-text; continutul de aici e INVENTAT.
EL = chr(0x2026)
PARTIAL = "Raport lung: punctul unu, punctul doi" + EL
INTREG = "Raport lung: punctul unu, punctul doi, punctul trei\n* final"


def restr(k, partial=PARTIAL, **extra):
    return rand(k, out=True, parti=[partial], restrans=True, **extra)


def intreg(k, text=INTREG, **extra):
    return rand(k, out=True, parti=[text], **extra)


class Extindere(unittest.TestCase):
    def test_cheia_restransa_rezolvata_de_aparitia_intreaga(self):
        for ordinea in ((restr(2), intreg(2)), (intreg(2), restr(2))):                         # ordinea instantaneelor nu conteaza
            p = plan([[rand(1), ordinea[0], rand(3)], [rand(1), ordinea[1], rand(3)]])
            n = p["numar"]
            self.assertEqual(ids(p["lot"]), [1, 2, 3]); self.assertEqual(p["lot"][1]["text"], INTREG)
            self.assertEqual((n["restrans"], n["extinse_ok"], n["extinse_esuat"], n["extinse_nepotrivite"], C.lipsa_din(n)), (1, 1, 0, 0, 0))
            self.assertTrue(p["curat"]); self.assertTrue(p["complet"])
        # restrans in toate instantaneele: lipsa pe CHEIE (o data), nu pe aparitii; nepersistat
        p = plan([[rand(1), restr(2), rand(3)], [rand(1), restr(2), rand(3)]])
        n = p["numar"]
        self.assertEqual((ids(p["lot"]), n["restrans"], n["extinse_ok"], n["extinse_esuat"], n["extinse_nepotrivite"], C.lipsa_din(n)), ([1, 3], 2, 0, 1, 0, 1))
        self.assertFalse(p["curat"])

    def test_textul_extins_trebuie_sa_continue_textul_restrans(self):
        cazuri = [
            ("textul nu a crescut (acelasi text, fara „…”)", restr(2), intreg(2, "Raport lung: punctul unu, punctul doi")),
            ("textul intreg mai scurt", restr(2), intreg(2, "Raport lung")),
            ("alt inceput", restr(2), intreg(2, "Alt raport: punctul unu, punctul doi, punctul trei")),
            ("alta ora (data-pre-plain-text)", restr(2), intreg(2, pre="[10:59, 06.12.2026] " + EU + ": ")),
            ("restrans fara „…” si acelasi text", restr(2, partial="abc"), intreg(2, "abc")),
        ]
        for nume, a, b in cazuri:
            p = plan([[rand(1), a, rand(3)], [rand(1), b, rand(3)]])
            n = p["numar"]
            self.assertEqual((ids(p["lot"]), n["extinse_ok"], n["extinse_esuat"], n["extinse_nepotrivite"], C.lipsa_din(n)), ([1, 3], 0, 1, 1, 1), nume)
            self.assertFalse(p["curat"], nume)
        # o singura aparitie restransa nepotrivita ajunge (a doua se potriveste)
        p = plan([[rand(1), restr(2), rand(3)], [rand(1), restr(2, partial="Alt text" + EL), rand(3)], [rand(1), intreg(2), rand(3)]])
        self.assertEqual((ids(p["lot"]), p["numar"]["extinse_nepotrivite"]), ([1, 3], 1))
        # jak r3-r1 P1-1: butonul disparut, dar textul NESCHIMBAT („Raport…” recitit identic) nu e extindere
        for acelasi in (PARTIAL, PARTIAL[:-1]):
            p = plan([[rand(1), restr(2), rand(3)], [rand(1), intreg(2, acelasi), rand(3)]])
            self.assertEqual((ids(p["lot"]), p["numar"]["extinse_ok"], p["numar"]["extinse_nepotrivite"]), ([1, 3], 0, 1), acelasi)
            self.assertFalse(p["complet"])
        # jak r3-r1 P1-2: doua continuari diferite ale aceluiasi text restrans = conflict, nicio versiune salvata, nicio extindere reusita
        p = plan([[rand(1), restr(2), rand(3)], [rand(1), intreg(2), rand(3)], [rand(1), intreg(2, INTREG + " altceva"), rand(3)]])
        n = p["numar"]
        self.assertEqual((ids(p["lot"]), n["conflicte"], n["extinse_ok"], n["extinse_esuat"]), ([1, 3], 1, 0, 1)); self.assertFalse(p["curat"])
        # jak r3-r1 P1-3: textul extins peste limita contractului (20.000) NU se salveaza trunchiat; reperul ramane
        lung = PARTIAL[:-1] + "x" * 20010
        p = plan([[rand(1), restr(2), rand(3)], [rand(1), intreg(2, lung), rand(3)]])
        n = p["numar"]
        self.assertEqual((ids(p["lot"]), n["extinse_ok"], n["extinse_esuat"], n["extinse_prea_lungi"], C.lipsa_din(n)), ([1, 3], 0, 1, 1, 1))
        self.assertFalse(p["curat"])
        # taietura dupa un spatiu pe care DOM-ul nu il mai arata: prefixul fara albul final
        p = plan([[rand(1), restr(2, partial="Raport lung " + EL), rand(3)], [rand(1), intreg(2, "Raport lung\ncontinuare"), rand(3)]])
        self.assertEqual((ids(p["lot"]), p["numar"]["extinse_ok"]), ([1, 2, 3], 1))

    def test_conversatia_de_proba_extinsa_e_completa(self):
        inst_ = conversatia_de_proba()
        ultim = inst_[-1]
        r20 = next(r for r in ultim["randuri"] if r.get("id") == cheie(20))
        ext = dict(r20, restrans=False, parti=[r20["parti"][0] + " si restul mesajului"])
        inst_.append(dict(ultim, randuri=[ext if r.get("id") == cheie(20) else r for r in ultim["randuri"]]))
        p = C.planifica(inst_, None, T, ACUM_08, NUMAR)
        n = p["numar"]
        self.assertEqual(ids(p["lot"]), [22] + list(range(1, 21)))                                # 21 de mesaje: si cel restrans, intreg
        self.assertEqual((n["restrans"], n["extinse_ok"], n["extinse_esuat"], C.lipsa_din(n), n["ore_nededuse"]), (5, 1, 0, 0, 0))
        self.assertTrue(p["curat"]); self.assertTrue(p["complet"])
        b = FakeBaza(); c = FakeCititor({"instantanee": inst_, "incomplet": False, "extinderi": {"apasate": 1, "extinse": 1}})
        r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM_08)
        self.assertTrue(r["ok"]); self.assertTrue(r["complet"]); self.assertTrue(r["reper_mutat"]); self.assertEqual((r["valide"], r["lipsa_semnalata"]), (21, 0))
        self.assertEqual(r["apasari"], {"apasate": 1, "extinse": 1}); self.assertIn("extinse_ok 1", b.progres()[0][5][0])
        self.assertNotIn("INCOMPLET", b.progres()[0][5][0])

    # --- cititorul real pe pagina falsa
    BAZA = [criptare(), rand(1), restr(2), rand(3)]
    EXTINS = [criptare(), rand(1), intreg(2), rand(3)]

    def test_extinderea_apasa_butonul_mesajului_si_reciteste(self):
        c = cititor_fals([inst(self.BAZA), inst(self.EXTINS)])
        r = c.mesaje(40)
        pg = c.page
        self.assertEqual(pg.aduse, [cheie(2)]); self.assertEqual(pg.extinse, [{"id": cheie(2), "titlu": T, "cifre": NUMAR}])   # identitatea in ACELASI apel
        i = pg.ordine.index("aduce")
        self.assertEqual(pg.ordine[i:i + 4], ["aduce", "extinde", "captura", "efecte"])                 # adus in ecran -> apasat -> recitit -> efectele verificate
        self.assertEqual(pg.ordine[-4:], ["capat", "capat", "capat", "captura"])                        # apoi verificarea capatului recent (jak r3 P1)
        self.assertEqual(r["extinderi"], {"incercate": 1, "negasite": 0, "refuzate": 0, "apasate": 1, "extinse": 1})
        p = C.planifica(r["instantanee"], None, T, ACUM, NUMAR)
        self.assertEqual((ids(p["lot"]), p["numar"]["extinse_ok"]), ([1, 2, 3], 1)); self.assertTrue(p["curat"])
        r2 = c.mesaje(40)                                                                              # o citire noua: mesajul e deja intreg, nimic apasat
        self.assertEqual((len(c.page.extinse), r2["extinderi"]), (1, C.CititorCdp._extinderi_zero()))

    def test_butonul_negasit_sau_nesigur_nu_apasa_nimic(self):
        for raspuns, incercari in (({"apasat": False, "motiv": "FARA_BUTON"}, C.CititorCdp.INCERCARI_BUTON), ({"apasat": False, "motiv": "BUTON"}, 1),
                                   ({"apasat": False, "motiv": "FORMA"}, 1), ({"apasat": False, "motiv": "ETICHETA"}, 1), (None, 1), ({"apasat": True}, 1)):
            c = cititor_fals([inst(self.BAZA)], extinde=[raspuns])
            r = c.mesaje(40)
            self.assertEqual((len(c.page.extinse), len(r["instantanee"])), (incercari, 1), raspuns)            # nicio captura in plus, nicio verificare de efecte
            self.assertNotIn("efecte", c.page.ordine, raspuns)
            self.assertEqual((r["extinderi"]["refuzate"], r["extinderi"]["apasate"]), (1, 0), raspuns)
            self.assertEqual(C.planifica(r["instantanee"], None, T, ACUM, NUMAR)["numar"]["extinse_esuat"], 1)
        # butonul apare la a doua cautare (randul randat cu intarziere)
        c = cititor_fals([inst(self.BAZA), inst(self.EXTINS)], extinde=[{"apasat": False, "motiv": "FARA_BUTON"}, {"apasat": True, "efecte": dict(EFECTE)}])
        r = c.mesaje(40)
        self.assertEqual((len(c.page.extinse), r["extinderi"]["extinse"]), (2, 1))
        # randul nu poate fi adus in ecran: nicio apasare
        c = cititor_fals([inst(self.BAZA)], aduce=False); r = c.mesaje(40)
        self.assertEqual((c.page.extinse, r["extinderi"]["negasite"]), ([], 1))

    def test_textul_care_nu_creste_si_limita_de_timp(self):
        c = cititor_fals([inst(self.BAZA)])                                                          # dupa apasare ramane restrans
        r = c.mesaje(40)
        self.assertEqual(len(r["instantanee"]), 1 + C.CititorCdp.ASTEPTARI_EXTINDERE)                    # limita: atatea capturi, apoi renunta
        self.assertEqual((r["extinderi"]["apasate"], r["extinderi"]["extinse"]), (1, 0)); self.assertEqual(len(c.page.extinse), 1)   # o singura apasare
        self.assertEqual(C.planifica(r["instantanee"], None, T, ACUM, NUMAR)["numar"]["extinse_esuat"], 1)
        # randul re-randat ca schelet dupa apasare: nu e „extins”
        c = cititor_fals([inst(self.BAZA), inst([criptare(), rand(1), schelet(2), rand(3)])]); r = c.mesaje(40)
        self.assertEqual(r["extinderi"]["extinse"], 0)
        # jak r3-r1 P1-1: butonul dispare inaintea textului — captura cu textul neschimbat NU e dovada; se mai asteapta pana creste
        acelasi = [criptare(), rand(1), intreg(2, PARTIAL), rand(3)]
        c = cititor_fals([inst(self.BAZA), inst(acelasi), inst(self.EXTINS)]); r = c.mesaje(40)
        self.assertEqual((len(r["instantanee"]), r["extinderi"]["extinse"]), (3, 1))
        # aparitia „intreaga” cu textul neschimbat + cea extinsa = doua versiuni = conflict: nimic salvat (lipsa semnalata, nu text trunchiat)
        self.assertEqual(C.planifica(r["instantanee"], None, T, ACUM, NUMAR)["numar"]["extinse_ok"], 0)
        c = cititor_fals([inst(self.BAZA), inst(acelasi)]); r = c.mesaje(40)                      # textul nu creste niciodata: limita, neextins
        self.assertEqual((len(r["instantanee"]), r["extinderi"]["extinse"]), (1 + C.CititorCdp.ASTEPTARI_EXTINDERE, 0))
        # textul a crescut, dar mesajul e TOT restrans (butonul inca acolo): nu e extindere
        mai_mult = [criptare(), rand(1), restr(2, partial=PARTIAL[:-1] + ", punctul trei" + EL), rand(3)]
        c = cititor_fals([inst(self.BAZA), inst(mai_mult)]); r = c.mesaje(40)
        self.assertEqual((len(r["instantanee"]), r["extinderi"]["extinse"]), (1 + C.CititorCdp.ASTEPTARI_EXTINDERE, 0))
        self.assertEqual(C.planifica(r["instantanee"], None, T, ACUM, NUMAR)["numar"]["extinse_esuat"], 1)

    def test_limita_de_mesaje_si_o_singura_incercare_pe_mesaj(self):
        c = cititor_fals([inst([criptare()] + [restr(k) for k in range(1, 16)])]); c.MAX_EXTINDERI = 3
        r = c.mesaje(40)
        self.assertEqual([a["id"] for a in c.page.extinse], [cheie(1), cheie(2), cheie(3)])
        self.assertEqual(r["extinderi"]["incercate"], 3)
        self.assertEqual(C.planifica(r["instantanee"], None, T, ACUM, NUMAR)["numar"]["extinse_esuat"], 15)

    def test_efect_secundar_opreste_citirea(self):
        for alt in ({**EFECTE, "dialoguri": 1}, {**EFECTE, "meniuri": 1}, {**EFECTE, "popup": 1}, {**EFECTE, "adresa": "https://web.whatsapp.com/#altceva"}, None):
            c = cititor_fals([inst(self.BAZA), inst(self.EXTINS)], efecte=[alt])
            with self.assertRaises(RuntimeError, msg=alt) as cm: c.mesaje(40)
            self.assertIn("ABORT_EXTINDERE_EFECT", str(cm.exception))
        # in colectare: citirea anulata, nimic scris
        c = C.CititorCdp("9999", "asistent", tempfile.mkdtemp(prefix="wa_lacat_"))
        c.page = FakePage([inst(self.BAZA, numere=[], panou=False), inst(self.BAZA), inst(self.BAZA), inst(self.EXTINS)], efecte=[{**EFECTE, "dialoguri": 1}])
        b = FakeBaza(); r = C.colecteaza_conversatia(b, c, LISTA[0], n=40, log=TACUT, acum=ACUM)
        self.assertEqual(len(c.page.extinse), 1)                                                         # a ajuns la apasare (deschiderea reala, nu scurtatura)
        self.assertFalse(r["ok"]); self.assertIn("ABORT_EXTINDERE_EFECT", r["eroare"]); self.assertNotIn("wa.srv_mesaje_scrie", b.functii())

    def test_identitatea_verificata_dupa_apasare_si_fara_extindere_dupa_discontinuitate(self):
        c = cititor_fals([inst(self.BAZA), inst(self.EXTINS, numere=NUMERE_B)])
        with self.assertRaises(RuntimeError) as cm: c.mesaje(40)
        self.assertIn("ABORT_CONVERSATIA_SCHIMBATA", str(cm.exception))
        c = cititor_fals([inst([rand(50), restr(51), rand(52)]), inst([rand(1), rand(2)])])
        r = c.mesaje(40)
        self.assertEqual((r["motiv"], c.page.extinse, c.page.aduse), ("DERULARE_DISCONTINUA", [], []))

    def test_extractorul_si_apasarea_fara_invizibile(self):
        for t in (C._JS_EXTINDE, C._JS_EFECTE):
            self.assertFalse(any(0x200B <= ord(ch) <= 0x200F or 0x202A <= ord(ch) <= 0x202E or 0x2060 <= ord(ch) <= 0x206F or ch == chr(0xFEFF) for ch in t))
        self.assertIn("x.click()", C._JS_EXTINDE); self.assertEqual(C._JS_EXTINDE.count(".click()"), 1)          # un singur click, pe butonul verificat


class Lacat(unittest.TestCase):
    def test_lacatul_e_obligatoriu_si_exclusiv(self):
        vechi = {k: os.environ.pop(k, None) for k in ("WA_CDP_OWNER", "WA_CDP_ASISTENT", "WA_LACAT_TAB_DIR")}
        try:
            self.assertEqual(C.cititori_din_mediu(), {})
            os.environ["WA_CDP_ASISTENT"] = "9999"
            with self.assertRaises(RuntimeError): C.cititori_din_mediu()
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
        self.assertNotIn("message-out", js)                                                       # clasa nu mai exista in DOM-ul real
        for t in (js, C._JS_DERULARE):
            self.assertFalse(any(0x200B <= ord(ch) <= 0x200F or 0x202A <= ord(ch) <= 0x202E or 0x2060 <= ord(ch) <= 0x206F or ch == chr(0xFEFF) for ch in t))  # fara invizibile


class Antet(unittest.TestCase):
    def test_identitate(self):
        self.assertTrue(C.antet_confirma(T, NUMAR, T))
        self.assertTrue(C.antet_confirma(chr(0x202A) + "+40 710 000 001" + chr(0x202C), NUMAR))
        self.assertFalse(C.antet_confirma("+44 710 000 001", NUMAR))
        self.assertFalse(C.antet_confirma("Contact Unu 0710000001", NUMAR))
        self.assertFalse(C.antet_confirma(T, NUMAR, "Contact Doi"))
        self.assertFalse(C.antet_confirma(None, NUMAR, T))


# ----------------------------------------------------------------------------------------------------------------------- runda 4 (trecerea pe 15 conversatii, 09.12.2026)
S, TS = chr(0x15F), chr(0x163)                                       # „ş” / „ţ” CU SEDILA, ca pe DOM-ul real
STERS_TU = "Ai " + S + "ters acest mesaj"
STERS_EL = "Acest mesaj a fost " + S + "ters"
UNICA = ("Ai primit un mesaj cu afi" + S + "are unic" + chr(0x103) + ". Pentru mai mult" + chr(0x103) + " confiden" + TS + "ialitate, " + chr(0xEE) + "l po" + TS
         + "i deschide doar de pe telefon.")
TEMPORARE = (T + " folose" + S + "te un timer implicit pentru mesajele temporare " + chr(0xEE) + "n conversa" + TS + "iile noi. Mesajele noi vor disp"
             + chr(0x103) + "rea din aceast" + chr(0x103) + " conversa" + TS + "ie")


def fara_text(k, nota, icone, out=False, **extra):
    """Bula fara text / media (forma reala: textul propriu in `nota`, iconitele SVG in `icone`), fara data-pre-plain-text, ora doar din msg-meta."""
    return dict(rand(k, out, pre="", parti=[], ora_meta=f"10:{k % 60:02d}", nota=nota, icone=icone, brut=" ".join(nota)), **extra)


def notificare(k, text):
    """Mesaj de sistem cu id (system_message), textul din span[dir]."""
    return dict(criptare(k), brut=text)


class FormeNoi(unittest.TestCase):
    def test_forma_speciala_doar_cu_ambele_semnale(self):
        self.assertEqual(C.forma_speciala(fara_text(1, [STERS_TU], ["ic-block"])), "sters")
        self.assertEqual(C.forma_speciala(fara_text(1, [STERS_EL], ["tail-in", "ic-block"])), "sters")
        self.assertEqual(C.forma_speciala(fara_text(1, ["Ai " + chr(0x219) + "ters acest mesaj"], ["ic-block"])), "sters")    # cu virgula
        self.assertEqual(C.forma_speciala(fara_text(1, [UNICA], ["wds-ic-view-once"])), "afisare_unica")
        for nume, r in (("fara iconita", fara_text(1, [STERS_TU], [])), ("alta iconita", fara_text(1, [STERS_TU], ["wds-ic-view-once"])),
                        ("text in plus", fara_text(1, [STERS_TU + " azi"], ["ic-block"])), ("doua texte", fara_text(1, [STERS_TU, "x"], ["ic-block"])),
                        ("fara text", fara_text(1, [], ["ic-block"])), ("textul afisarii unice cu iconita stergerii", fara_text(1, [UNICA], ["ic-block"])),
                        ("are text", fara_text(1, [STERS_TU], ["ic-block"], parti=[STERS_TU])), ("are document", fara_text(1, [STERS_TU], ["ic-block"], doc="a.pdf")),
                        ("nota lipsa", rand(1, parti=[], pre="", icone=["ic-block"])), ("forma veche fara icone", rand(1, parti=[], pre="", nota=[STERS_TU]))):
            self.assertIsNone(C.forma_speciala(r), nume)

    def test_clasificarea_formelor_noi(self):
        self.assertEqual(cls(fara_text(1, [STERS_TU], ["ic-block"], out=True))[0], "nemesaj")
        cat, m, semne, k = cls(fara_text(2, [STERS_EL], ["ic-block"]))
        self.assertEqual((cat, m, k, semne["forma"]), ("nemesaj", None, cheie(2), "sters"))
        cat, m, _s, _k = cls(fara_text(3, [UNICA], ["wds-ic-view-once"]))
        self.assertEqual(cat, "ora_de_dedus"); self.assertEqual(m["tip"], "altul"); self.assertNotIn("text", m); self.assertEqual(m["directie"], "primit")
        # fara directie dovedita, afisarea unica nu se salveaza (aceleasi reguli ca orice mesaj)
        self.assertEqual(cls(fara_text(4, [UNICA], ["wds-ic-view-once"], eticheta="", poz=0, meta=False))[0], "directie_incerta")
        # mesajul de sistem al mesajelor temporare: recunoscut pozitiv; acelasi text intr-o bula obisnuita fara continut = nerecunoscut
        self.assertEqual(cls(notificare(5, TEMPORARE))[0], "nemesaj")
        self.assertEqual(cls(notificare(5, TEMPORARE[:150]))[0], "nemesaj")                          # taiat (extractorul: max. 200)
        self.assertEqual(cls(fara_text(6, [TEMPORARE], ["wds-ic-disappearing-messages"]))[0], "nerecunoscut")
        # un mesaj text care CONTINE textul stergerii ramane mesaj
        cat, m, _s, _k = cls(rand(7, parti=[STERS_TU], icone=["ic-block"], nota=[]))
        self.assertEqual((cat, m["text"]), ("persistabile", STERS_TU))
        # o forma neconfirmata ramane nerecunoscut (semnalata)
        self.assertEqual(cls(fara_text(8, ["Apel vocal pierdut"], ["ic-call-missed"]))[0], "nerecunoscut")

    def test_temporare_ancorat(self):
        self.assertTrue(C.este_rand_sistem(TEMPORARE))
        self.assertTrue(C.este_rand_sistem(TEMPORARE.replace(S, chr(0x219)).replace(TS, chr(0x21B))))       # cu virgula
        for t in ("folose" + S + "te un timer implicit pentru mesajele temporare " + chr(0xEE) + "n conversa" + TS + "iile noi.",   # fara nume
                  T + " folose" + S + "te un timer implicit pentru mesajele temporare",                                         # taiat inainte de capat
                  T + " folose" + S + "te un timer implicit pentru mesajele temporare " + chr(0xEE) + "n conversa" + TS + "iile vechi.",
                  T + " a activat mesajele temporare."):
            self.assertFalse(C.este_rand_sistem(t), t)

    def test_planifica_sterse_afisare_unica_si_reperul_sters(self):
        r = [rand(1), rand(2), fara_text(3, [STERS_EL], ["ic-block"]), rand(4), fara_text(5, [UNICA], ["wds-ic-view-once"]), rand(6)]
        p = plan([r], reper=cheie(3))
        self.assertTrue(p["reper_gasit"]); self.assertTrue(p["curat"]); self.assertTrue(p["complet"])
        self.assertEqual(ids(p["lot"]), [1, 2, 4, 5, 6])
        self.assertEqual((p["numar"]["sterse"], p["numar"]["afisare_unica"], p["numar"]["nemesaj"], p["numar"]["ore_deduse"]), (1, 1, 1, 1))
        self.assertEqual(p["lot"][3]["tip"], "altul")
        # cheia stearsa NEVAZUTA nu e reper gasit
        self.assertFalse(plan([[rand(1), rand(2)]], reper=cheie(3))["reper_gasit"])
        # aceeasi cheie cu continut intr-un instantaneu si stearsa in altul = conflict: nicio versiune, reperul nu se muta
        p = plan([[rand(1), rand(2), rand(3)], [rand(2), fara_text(3, [STERS_EL], ["ic-block"])]], reper=cheie(3))
        self.assertEqual(ids(p["lot"]), [1, 2]); self.assertEqual(p["numar"]["conflicte"], 1); self.assertFalse(p["curat"]); self.assertFalse(p["reper_gasit"])
        self.assertEqual(p["numar"]["sterse"], 0)

    def test_numarul_din_panoul_contului_de_afaceri(self):
        # extractorul da numerele si din cardul „despre si numar” al conturilor de afaceri; regula ramane: TOATE = numarul cerut, cel putin unul
        self.assertTrue(C.numar_din_detalii(["+40 710 000 001", chr(0x202A) + "+40 710 000 001" + chr(0x202C)], NUMAR))
        self.assertFalse(C.numar_din_detalii(["+40 710 000 001", "+40 710 000 009"], NUMAR))
        p = plan([inst([rand(1)], numere=["+40 710 000 001", "+40 710 000 001"])])
        self.assertEqual((ids(p["lot"]), p["numar"]["antet_nepotrivit"]), ([1], 0))


class LucruManual(unittest.TestCase):
    """jak r4-r1 P1-2: lucrul manual inceput in timpul trecerii -> colectorul cedeaza tab-ul inainte de conversatia urmatoare (AMANAT_MANUAL, cod 5)."""

    def test_regula_wa_manual(self):
        st = lambda m: (lambda c: type("S", (), {"st_mtime": m})())
        acum = 1_000_000.0
        self.assertEqual(C.manual_activ("x", acum, stat=lambda c: (_ for _ in ()).throw(FileNotFoundError())), (False, None))
        self.assertTrue(C.manual_activ("x", acum, stat=st(acum - 899))[0]); self.assertFalse(C.manual_activ("x", acum, stat=st(acum - 900))[0])
        self.assertEqual(C.manual_activ("x", acum, stat=st(acum + 5)), (True, ".wa_manual cu ora in viitor"))
        self.assertEqual(C.manual_activ("x", acum, stat=st(acum - 10)), (True, "lucru manual pe WhatsApp (.wa_manual proaspat)"))
        self.assertTrue(C.manual_activ("x", acum, stat=lambda c: (_ for _ in ()).throw(PermissionError()))[0])

    def lista(self, k):
        return [dict(LISTA[0], contact_id=i) for i in range(1, k + 1)]

    def test_trecerea_cedeaza_la_lucrul_manual(self):
        raspunsuri = iter([False, True])
        b = FakeBaza(lista=self.lista(3)); c = FakeCititor([rand(1)], [rand(1)], [rand(1)])
        t = C.o_trecere(b, {"asistent": c}, log=TACUT, pauza=lambda: next(raspunsuri))
        r = t["rezultate"]
        self.assertTrue(r[0]["ok"]); self.assertEqual(len(c.deschise), 1)                                       # doar prima conversatie atinsa
        self.assertEqual([(x["contact_id"], x.get("amanat"), x["ok"]) for x in r[1:]], [(2, True, False), (3, True, False)])
        self.assertTrue(r[1]["eroare"].startswith("AMANAT_MANUAL")); self.assertEqual(C.cod_iesire(t), 5)
        self.assertEqual([a[0][0] for a in b.progres()], [1])                                                   # nimic scris pe cele amanate
        # verificarea care pica = lucru manual presupus (fail-closed)
        c2 = FakeCititor([rand(1)])
        t = C.o_trecere(FakeBaza(lista=self.lista(2)), {"asistent": c2}, log=TACUT, pauza=lambda: 1 / 0)
        self.assertTrue(all(x.get("amanat") for x in t["rezultate"])); self.assertEqual(c2.deschise, [])
        # fara pauza = comportamentul vechi
        t = C.o_trecere(FakeBaza(lista=self.lista(2)), {"asistent": FakeCititor([rand(1)], [rand(1)])}, log=TACUT)
        self.assertFalse(any(x.get("amanat") for x in t["rezultate"]))

    def test_codul_de_iesire_cu_amanate(self):
        amanat = {"ok": False, "amanat": True}
        self.assertEqual(C.cod_iesire({"lista_ok": True, "rezultate": [{"ok": True, "complet": True}, amanat]}), 5)
        self.assertEqual(C.cod_iesire({"lista_ok": True, "rezultate": [{"ok": False}, amanat]}), 1)               # o esuata ramane 1
        self.assertEqual(C.cod_iesire({"lista_ok": True, "rezultate": [{"ok": False, "amanat": "da"}]}), 1)       # doar True explicit
        self.assertEqual(C.cod_iesire({"lista_ok": True, "rezultate": [{"ok": True, "complet": False}, amanat]}), 5)


def citire_lunga(ultim, n, pas=12, vizibile=15, vecini=10):
    """Citirea reala pe un istoric lung, virtualizat: derulare in sus cu `pas` chei; in fiecare instantaneu doar `vizibile` chei sunt incarcate, iar
    `vecini` chei de o parte si de alta sunt SCHELETE (neincarcat mare, ca la contactele 6 / 14); oprire la >= n chei incarcate."""
    instantanee, incarcate, vis_sus = [], set(), ultim
    while True:
        vis_jos = max(1, vis_sus - vizibile + 1)
        randuri = [rand(k) if vis_jos <= k <= vis_sus else schelet(k) for k in range(max(1, vis_jos - vecini), min(ultim, vis_sus + vecini) + 1)]
        instantanee.append(inst(randuri)); incarcate |= set(range(vis_jos, vis_sus + 1))
        if len(incarcate) >= n or vis_jos == 1: break
        vis_sus -= pas
    return {"instantanee": instantanee, "incomplet": False, "motiv": None}


class IstoricLung(unittest.TestCase):
    """Brief r4 pct. 3: neincarcat mare (contactele 6: 109, 14: 226) = aparitiile scheletelor pe instantanee, NU lipsa; trecerile urmatoare muta reperul
    fara goluri, inclusiv cand intre doua treceri au venit mai multe mesaje decat fereastra (recitirea de 3 ori mai mare)."""

    def trecere(self, reper, *citiri):
        b = FakeBaza(); c = FakeCititor(*citiri)
        rez = C.colecteaza_conversatia(b, c, dict(LISTA[0], reper_cheie=reper), n=40, log=TACUT, acum=ACUM)
        persistate = ids(b.lot()) if "wa.srv_mesaje_scrie" in b.functii() else []
        reper_nou = b.progres()[-1][2][0]
        return rez, persistate, reper_nou, c.cereri

    def test_trei_treceri_fara_goluri(self):
        # trecerea 1: istoric de 300, fara reper -> ultimele >= 40 chei incarcate, reperul = 300
        rez, lot1, reper, cereri = self.trecere(None, citire_lunga(300, 40))
        self.assertTrue(rez["ok"] and rez["complet"] and rez["reper_mutat"]); self.assertGreater(rez["neincarcat"], 40)
        self.assertEqual((rez["nerezolvate"], rez["gol"], rez["lipsa_semnalata"]), (0, False, 0))
        self.assertEqual(lot1, list(range(lot1[0], 301))); self.assertGreaterEqual(len(lot1), 40)                 # cheile incarcate (>= n), contigue
        self.assertEqual(reper, cheie(300)); self.assertEqual(cereri, [40])
        # trecerea 2: 10 mesaje noi -> reperul gasit in fereastra, toate cele noi persistate, reperul = 310
        rez, lot2, reper, cereri = self.trecere(reper, citire_lunga(310, 40))
        self.assertTrue(rez["complet"] and rez["reper_mutat"]); self.assertFalse(rez["gol"]); self.assertEqual(cereri, [40])
        self.assertTrue(set(range(301, 311)) <= set(lot2)); self.assertEqual(reper, cheie(310))
        # trecerea 3: 90 de mesaje noi (> fereastra de 40) -> reperul nu e in prima citire -> recitire de 120 -> gasit, fara gol, reperul = 400
        rez, lot3, reper, cereri = self.trecere(reper, citire_lunga(400, 40), citire_lunga(400, 120))
        self.assertEqual(cereri, [40, 120]); self.assertTrue(rez["complet"] and rez["reper_mutat"]); self.assertFalse(rez["gol"])
        self.assertEqual(rez["nerezolvate"], 0); self.assertEqual(reper, cheie(400))
        self.assertTrue(set(range(311, 401)) <= set(lot3))
        # nicio gaura intre treceri: tot ce a aparut dupa inceputul primei ferestre e persistat
        self.assertEqual(set(range(lot1[0], 401)) - set(lot1) - set(lot2) - set(lot3), set())

    def test_peste_fereastra_recitirii_golul_e_semnalat(self):
        # 200 de mesaje noi (> 120): reperul nu e nici in recitire -> golul SEMNALAT in BD (nu ascuns); reperul se muta pe citirea curata
        rez, _lot, reper, cereri = self.trecere(cheie(100), citire_lunga(300, 40), citire_lunga(300, 120))
        self.assertEqual(cereri, [40, 120]); self.assertTrue(rez["gol"]); self.assertFalse(rez["complet"]); self.assertEqual(reper, cheie(300))


if __name__ == "__main__":
    unittest.main()
