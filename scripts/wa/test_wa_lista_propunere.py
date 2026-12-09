# Teste pentru propunerea listei de urmarire (wa_lista_propunere.py), fara WhatsApp si fara BD. Fixture-urile urmeaza FORMA sondata pe contul asistentului
# la 09.12.2026 (doar tipare si numaratori): 28 de conversatii in stocare = 16 individuale @lid (contact cu acelasi id, nume salvat = titlul din bara,
# phoneNumber „<11 cifre>@c.us”) + 12 grupuri @g.us (numele in chat.name si / sau group-metadata.subject); bara laterala virtualizata (randuri de 76 px,
# ~24 randate din 28); last-wid-md = „"<cifre>:<dispozitiv>@c.us"”. Numele si numerele de aici sunt INVENTATE.
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import csv, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_lista_propunere as L

PROPRIU = '"40733000000:12@c.us"'


def ind(k, nume, numar="4071000%04d", srv="lid", pn=True):
    """Conversatie individuala + contactul ei (forma reala: id @lid, phoneNumber „<cifre>@c.us”)."""
    i = f"{100000000000000 + k}@{srv}"
    nr = (numar % k) if "%" in numar else numar
    return {"id": i, "name": None}, {"id": i, "name": nume, "phoneNumber": (nr + "@c.us") if pn and nr else None}


def grup(k, nume=None, subiect=None):
    i = f"1203630000000000{k:02d}@g.us"
    return {"id": i, "name": nume}, ({"id": i, "subject": subiect} if subiect else None)


def stocare(individuale=(), grupuri=(), alte=(), propriu=PROPRIU):
    chat, contact, gm = [], [], []
    for c, ct in individuale: chat.append(c); ct and contact.append(ct)
    for c, g in grupuri: chat.append(c); g and gm.append(g)
    chat += list(alte)
    return {"chat": chat, "contact": contact, "gm": gm, "propriu": propriu}


REAL = stocare(individuale=[ind(1, "Popescu Ion - Firma"), ind(2, "Ionescu Ana"), ind(3, "Vasile Dan")],
               grupuri=[grup(1, "Firma - Raport zilnic", "Firma - Raport zilnic"), grup(2, None, "Firma - Paza"), grup(3, "Ofertare Firma")])


class Propunere(unittest.TestCase):
    def p(self, bara, s):
        try: return L.propune(bara, s)
        except L.Ilizibil as e: self.fail(f"refuz neasteptat: {e}")             # refuzul pe o stocare buna = verificare picata (nu eroare)

    def test_forma_reala_individualele_cu_numar(self):
        bara = ["Firma - Raport zilnic", "Popescu Ion - Firma", "Firma - Paza", "Ionescu Ana", "Ofertare Firma", "Vasile Dan"]
        prop, rez = self.p(bara, REAL)
        self.assertEqual([(p["nume_afisat"], p["numar"], p["sursa_numar"]) for p in prop],
                         [("Popescu Ion - Firma", "40710000001", "stocare_wa"), ("Ionescu Ana", "40710000002", "stocare_wa"), ("Vasile Dan", "40710000003", "stocare_wa")])
        self.assertEqual((rez["individuale"], rez["cu_numar"], rez["fara_numar"], rez["grupuri"], rez["neclare_total"]), (3, 3, 0, 3, 0))

    def test_numar_nedeterminat(self):
        for nume, ct in (("fara phoneNumber", ind(1, "A", pn=False)), ("forma necunoscuta", ind(1, "A", numar="abc")), ("prea scurt", ind(1, "A", numar="0712")),
                         ("cu plus", ind(1, "A", numar="+40710000001")), ("prea lung", ind(1, "A", numar="4071000000123456"))):
            prop, rez = self.p(["A"], stocare(individuale=[ct]))
            self.assertEqual((prop[0]["numar"], prop[0]["sursa_numar"], rez["fara_numar"]), (L.NEDETERMINAT, "", 1), nume)
        # contactul lipseste din stocare: individuala fara nume -> titlul nu se leaga de ea (neclar), nimic ghicit
        c, _ct = ind(1, "A")
        prop, rez = self.p(["A"], stocare(individuale=[(c, None)]))
        self.assertEqual((prop, rez["neclare"]), ([], {"fara_pereche_in_stocare": 1}))
        # conversatie @c.us (forma veche): numarul din id; numele din perechea <cifre>@s.whatsapp.net
        prop, _ = self.p(["B"], {"chat": [{"id": "40710000009@c.us"}], "contact": [{"id": "40710000009@s.whatsapp.net", "name": "B"}], "gm": [], "propriu": PROPRIU})
        self.assertEqual((prop[0]["numar"], prop[0]["sursa_numar"]), ("40710000009", "stocare_wa"))

    def test_grupurile_canalele_si_contul_propriu_nu_se_propun(self):
        s = stocare(individuale=[ind(1, "Eu Insumi", numar="40733000000"), ind(2, "Persoana")], grupuri=[grup(1, "Grup")],
                    alte=[{"id": "1203630000000099@newsletter", "name": "Canal"}, {"id": "status@broadcast", "name": "Stare"}])
        prop, rez = self.p(["Eu Insumi", "Persoana", "Grup", "Canal", "Stare", "Asistent (Tu)"], s)
        self.assertEqual([p["nume_afisat"] for p in prop], ["Persoana"])
        self.assertEqual((rez["eu"], rez["grupuri"], rez["canale"], rez["alt"], rez["individuale"]), (2, 1, 1, 1, 1))
        # un grup fara avatar si fara „Expeditor:” in bara (vazut pe DOM-ul real) e tot grup: tipul vine din stocare, nu din bara
        prop, rez = self.p(["Firma - Paza"], REAL)
        self.assertEqual((prop, rez["grupuri"]), ([], 1))

    def test_neclare_nimic_ghicit_nimic_pierdut(self):
        s = stocare(individuale=[ind(1, "Dublu"), ind(2, "Dublu"), ind(3, "Comun"), ind(4, "Unic")], grupuri=[grup(1, "Comun")])
        bara = ["Dublu", "Comun", "Unic", "Unic2", None, "", "Unic3", "Unic3"]
        prop, rez = self.p(bara, s)
        self.assertEqual([p["nume_afisat"] for p in prop], ["Unic"])
        self.assertEqual(rez["neclare"], {"nume_ambiguu": 2, "fara_pereche_in_stocare": 1, "fara_titlu": 2, "nume_dublat_in_bara": 2})
        self.assertEqual(rez["individuale"] + rez["neclare_total"], len(bara))
        # numele din bara apare de doua ori (doua contacte cu acelasi nume salvat): niciunul nu se propune, chiar daca stocarea are unul singur
        prop, rez = self.p(["Unic", "Unic"], s)
        self.assertEqual((prop, rez["neclare"]), ([], {"nume_dublat_in_bara": 2}))

    def test_titlul_numeric(self):
        # contact nesalvat: bara arata numarul; conversatia individuala FARA nume salvat cu acelasi numar
        s = stocare(individuale=[ind(5, None, numar="40710000005"), ind(6, "+40 710 000 006", numar="40710000007")])
        prop, rez = self.p(["+40 710 000 005", "+40 710 000 006"], s)
        self.assertEqual([(p["numar"], p["sursa_numar"]) for p in prop], [("40710000005", "titlu+stocare_wa"), ("40710000007", "stocare_wa")])
        # titlul numeric se leaga DOAR de conversatiile fara nume salvat (bara ar arata numele): un contact salvat cu acelasi numar (alta conversatie,
        # ex. perechea veche @c.us) nu face titlul ambiguu
        s2 = stocare(individuale=[ind(5, None, numar="40710000005"), ind(9, "Alt Nume", numar="40710000005", srv="c.us")])
        prop, rez = self.p(["+40 710 000 005", "Alt Nume"], s2)
        self.assertEqual([(p["nume_afisat"], p["numar"], p["sursa_numar"]) for p in prop],
                         [("+40 710 000 005", "40710000005", "titlu+stocare_wa"), ("Alt Nume", "40710000005", "stocare_wa")])
        # un nume salvat care arata ca un numar NU e dovada numarului (numarul ramane cel din contact); fara pereche = neclar
        prop, rez = self.p(["+40 710 000 008"], s)
        self.assertEqual((prop, rez["neclare"]), ([], {"fara_pereche_in_stocare": 1}))

    def test_stocarea_ilizibila_refuza(self):
        for rau in (None, {"eroare": "FARA_MODEL_STORAGE"}, {"chat": [], "contact": [], "propriu": PROPRIU}, {"chat": "x", "contact": [], "gm": [], "propriu": PROPRIU},
                    {"chat": [{"id": None}], "contact": [], "gm": [], "propriu": PROPRIU}, {"chat": [{"id": "fara-server"}], "contact": [], "gm": [], "propriu": PROPRIU},
                    stocare(propriu=None), stocare(propriu="necunoscut"), stocare(propriu='"0712:1@c.us"')):
            with self.assertRaises(L.Ilizibil, msg=rau): L.propune(["A"], rau)

    def test_cont_propriu_si_masca(self):
        self.assertEqual(L.cont_propriu(PROPRIU), "40733000000"); self.assertEqual(L.cont_propriu("40733000000@c.us"), "40733000000")
        self.assertIsNone(L.cont_propriu(None)); self.assertIsNone(L.cont_propriu("abc"))
        self.assertEqual(L.mascheaza("40710000001"), "4071*****01"); self.assertEqual(L.mascheaza("123"), "***")


class Csv(unittest.TestCase):
    def test_csv_numere_intregi_formule_neutralizate_scriere_atomica(self):
        d = tempfile.mkdtemp(prefix="wa_lista_"); cale = os.path.join(d, "propunere.csv")
        prop = [{"nume_afisat": "Ionescu Ana", "numar": "40710000002", "sursa_numar": "stocare_wa", "observatii": []},
                {"nume_afisat": "=HYPERLINK(\"x\")", "numar": L.NEDETERMINAT, "sursa_numar": "", "observatii": []},
                {"nume_afisat": "+40 710 000 005", "numar": "40710000005", "sursa_numar": "titlu+stocare_wa", "observatii": []}]
        L.scrie_csv(cale, prop)
        self.assertEqual(os.listdir(d), ["propunere.csv"])                                              # fara fisier temporar ramas
        with open(cale, "rb") as f: self.assertTrue(f.read().startswith(b"\xef\xbb\xbf"))               # BOM (Excel)
        with open(cale, encoding="utf-8-sig", newline="") as f: r = list(csv.reader(f))
        self.assertEqual(r[0], ["nume_afisat", "numar", "sursa_numar", "deja_in_lista", "observatii"])
        self.assertEqual(r[1], ["Ionescu Ana", "40710000002", "stocare_wa", "", ""])                  # deja_in_lista gol = necunoscut
        self.assertEqual(r[2], ["'=HYPERLINK(\"x\")", L.NEDETERMINAT, "", "", "neutralizat_formula"])
        self.assertEqual(r[3], ["'+40 710 000 005", "40710000005", "titlu+stocare_wa", "", "neutralizat_formula"])


class PaginaBara:
    """Bara laterala falsa, virtualizata: randuri (pozitie, titlu) din 76 in 76 px, vizibile doar cele din fereastra [pozitie, pozitie + inaltime)."""
    def __init__(self, titluri, inaltime=300, stare=None, schimba_la=None, pozitie=152, intarziere_jos=0, total=None, stare_dupa=None, refacere=None,
                 stocare=None, titluri_dupa_stocare=None):
        """intarziere_jos = de cate ori, dupa ce panoul ajunge jos, ultimele randuri NU sunt inca randate (forma vazuta pe DOM-ul real: la derularea rapida
        ultimele 4 randuri lipseau); total = numitorul (aria-rowcount), implicit numarul randurilor; stare_dupa = starea la a doua citire (reverificarea);
        refacere = raspunsul derularii inapoi la pozitia initiala (implicit corect); titluri_dupa_stocare = lista vazuta DUPA citirea stocarii."""
        self.randuri = [(i * 76, t) for i, t in enumerate(titluri)]; self.h = inaltime; self.poz = pozitie; self.max = max(0, len(titluri) * 76 - inaltime)
        self.stare = stare; self.schimba_la = schimba_la; self.citiri = 0; self.derulari = []; self.asteptari = 0; self.intarziere = intarziere_jos
        self.total = len(titluri) if total is None else total; self.stare_dupa = stare_dupa; self.stari = 0; self.refacere = refacere; self.poz0 = pozitie
        self.stocare = stocare; self.titluri_dupa = titluri_dupa_stocare; self.stocari = 0
    def evaluate(self, js, arg=None):
        if js == L._JS_BARA_STARE:
            self.stari += 1
            if self.stare_dupa is not None and self.stari % 2 == 0: return self.stare_dupa
            return self.stare if self.stare is not None else {"pozitie": self.poz, "toate": True, "cautare_goala": True, "total": self.total}
        if js == L._JS_STOCARE:
            self.stocari += 1
            if self.titluri_dupa is not None: self.randuri = [(i * 76, t) for i, t in enumerate(self.titluri_dupa)]
            return self.stocare
        if js == L._JS_BARA_DERULEAZA:
            self.derulari.append(arg); a = self.poz
            if arg == self.poz0 and arg != 0 and self.refacere is not None: return self.refacere
            self.poz = min(self.max, self.poz + int(self.h * 0.5)) if arg is None else arg
            return {"inainte": a, "dupa": self.poz}
        if js == L._JS_BARA_CITESTE:
            self.citiri += 1
            if self.schimba_la == self.citiri: self.randuri = [(p, t + " (nou)") for p, t in self.randuri]       # lista reordonata (mesaj nou)
            vizibile = [(p, t) for p, t in self.randuri if self.poz - 76 < p < self.poz + self.h]
            if self.intarziere > 0:                                                                         # ultimele 4 randuri inca nerandate
                vizibile = [(p, t) for p, t in vizibile if p < self.randuri[-4][0]]
                if self.poz == self.max: self.intarziere -= 1
            return [{"titlu": t, "pozitie": p} for p, t in vizibile]
        raise AssertionError("JS neasteptat")
    def wait_for_timeout(self, ms): self.asteptari += 1


class Bara(unittest.TestCase):
    TITLURI = [f"Contact {i}" for i in range(28)]

    def citeste_ok(self, pg):
        try: return L.citeste_bara(pg, asteapta=0)
        except L.Ilizibil as e: self.fail(f"refuz neasteptat: {e}")             # refuzul pe o citire buna = verificare picata (nu eroare)

    def test_toate_randurile_virtualizate_si_pozitia_refacuta(self):
        pg = PaginaBara(self.TITLURI)
        self.assertEqual(self.citeste_ok(pg), self.TITLURI)
        self.assertEqual(pg.derulari[0], 0); self.assertEqual(pg.derulari[-1], 152); self.assertEqual(pg.poz, 152)   # de sus, apoi inapoi la pozitia initiala
        self.assertGreater(pg.citiri, 5)

    def test_randurile_de_jos_randate_cu_intarziere_si_numitorul(self):
        pg = PaginaBara(self.TITLURI, intarziere_jos=2)                                                   # proba reala: 24 din 28 la derularea rapida
        self.assertEqual(self.citeste_ok(pg), self.TITLURI)
        pg = PaginaBara(self.TITLURI, intarziere_jos=99)                                                  # nu se randeaza niciodata: refuz, nu lista partiala
        with self.assertRaises(L.Ilizibil) as cm: L.citeste_bara(pg, asteapta=0)
        self.assertIn("BARA_INCOMPLETA", str(cm.exception)); self.assertEqual(pg.derulari[-1], 152)
        for total in (27, 29):                                                                            # mai multe / mai putine decat numitorul
            with self.assertRaises(L.Ilizibil) as cm: L.citeste_bara(PaginaBara(self.TITLURI, total=total), asteapta=0)
            self.assertIn("BARA_INCOMPLETA", str(cm.exception))
        for total in (None, "28", True, -1):
            pg = PaginaBara(self.TITLURI, stare={"pozitie": 0, "toate": True, "cautare_goala": True, "total": total})
            with self.assertRaises(L.Ilizibil) as cm: L.citeste_bara(pg, asteapta=0)
            self.assertIn("BARA_FARA_NUMITOR", str(cm.exception)); self.assertEqual(pg.derulari, [])

    def test_starea_reverificata_si_pozitia_refacuta_verificata(self):
        # jak r3-r1 P2-4: in timpul derularii cineva schimba filtrul / cautarea, sau apare o conversatie noua (numitorul 28 -> 29)
        for dupa in ({"pozitie": 0, "toate": True, "cautare_goala": True, "total": 29}, {"pozitie": 0, "toate": False, "cautare_goala": True, "total": 28},
                     {"pozitie": 0, "toate": True, "cautare_goala": False, "total": 28}, None):
            pg = PaginaBara(self.TITLURI, stare_dupa=dupa if dupa is not None else "invalid")
            with self.assertRaises(L.Ilizibil, msg=dupa) as cm: L.citeste_bara(pg, asteapta=0)
            self.assertIn("BARA_INSTABILA", str(cm.exception)); self.assertEqual(pg.derulari[-1], 152)
        # jak r3-r1 P2-5: pozitia initiala nerefacuta (derularea inapoi intoarce null / alta pozitie) = refuz, nu succes tacut
        for refacere in ({"inainte": 1828, "dupa": 1828}, {"inainte": 1828}, "x"):
            with self.assertRaises(L.Ilizibil, msg=refacere) as cm: L.citeste_bara(PaginaBara(self.TITLURI, refacere=refacere), asteapta=0)
            self.assertIn("BARA_POZITIE_NEREFACUTA", str(cm.exception))
        self.assertEqual(self.citeste_ok(PaginaBara(self.TITLURI, refacere={"inainte": 1828, "dupa": 152.5})), self.TITLURI)   # scrollTop fractionar: 1 px

    def test_bara_reverificata_dupa_stocare(self):
        s = {"chat": [], "contact": [], "gm": [], "propriu": PROPRIU}
        pg = PaginaBara(self.TITLURI, stocare=s, titluri_dupa_stocare=list(reversed(self.TITLURI)))       # ordinea schimbata (mesaj nou): aceleasi nume
        try: t, st = L.citeste_tot(pg, asteapta=0)
        except L.Ilizibil as e: self.fail(f"refuz neasteptat: {e}")
        self.assertEqual((t, st, pg.stocari), (self.TITLURI, s, 1))
        alt = self.TITLURI[:-1] + ["Contact Nou"]                                                        # un nume schimbat intre citiri
        with self.assertRaises(L.Ilizibil) as cm: L.citeste_tot(PaginaBara(self.TITLURI, stocare=s, titluri_dupa_stocare=alt), asteapta=0)
        self.assertIn("BARA_SCHIMBATA", str(cm.exception))

    def test_refuz_lista_partiala_sau_instabila(self):
        for stare, motiv in (({"pozitie": 0, "toate": False, "cautare_goala": True, "total": 28}, "FILTRU_ACTIV"),
                             ({"pozitie": 0, "toate": True, "cautare_goala": False, "total": 28}, "CAUTARE_ACTIVA"), (None, "BARA_LIPSA")):
            pg = PaginaBara(self.TITLURI, stare=stare if stare is not None else {"pozitie": None})
            with self.assertRaises(L.Ilizibil) as cm: L.citeste_bara(pg, asteapta=0)
            self.assertIn(motiv, str(cm.exception)); self.assertEqual(pg.derulari, [])                    # nimic derulat
        pg = PaginaBara(self.TITLURI, schimba_la=3)                                                       # un mesaj nou reordoneaza lista in timpul citirii
        with self.assertRaises(L.Ilizibil) as cm: L.citeste_bara(pg, asteapta=0)
        self.assertIn("BARA_INSTABILA", str(cm.exception)); self.assertEqual(pg.derulari[-1], 152)       # pozitia refacuta si la eroare
        pg = PaginaBara([f"C{i}" for i in range(2000)])
        with self.assertRaises(L.Ilizibil) as cm: L.citeste_bara(pg, asteapta=0)
        self.assertIn("BARA_LIMITA", str(cm.exception)); self.assertEqual(pg.derulari[-1], 152)


class Configurare(unittest.TestCase):
    def test_refuzuri_inainte_de_browser(self):
        vechi = {k: os.environ.pop(k, None) for k in ("WA_CDP_ASISTENT", "WA_LACAT_TAB_DIR")}
        d = tempfile.mkdtemp(prefix="wa_lista_")
        try:
            self.assertEqual(L.main(["--iesire", os.path.join(d, "p.csv")]), 2)                             # fara port
            self.assertEqual(L.main(["--iesire", os.path.join(d, "p.txt"), "--port", "9999"]), 2)          # nu e .csv
            self.assertEqual(L.main(["--iesire", os.path.join(d, "nu_exista", "p.csv"), "--port", "9999"]), 2)
            self.assertEqual(L.main(["--iesire", os.path.join(d, "p.csv"), "--port", "9999"]), 2)          # fara lacat
            os.environ["WA_LACAT_TAB_DIR"] = d
            import wa_jurnal as J
            with J.LacatTab(d, "asistent", "wa_send"):
                self.assertEqual(L.main(["--iesire", os.path.join(d, "p.csv"), "--port", "9999"]), 2)      # tab ocupat
            self.assertFalse(os.path.exists(os.path.join(d, "p.csv")))
        finally:
            for k, v in vechi.items():
                if v is None: os.environ.pop(k, None)
                else: os.environ[k] = v

    def test_js_fara_invizibile_si_fara_click(self):
        for t in (L._JS_BARA_STARE, L._JS_BARA_CITESTE, L._JS_BARA_DERULEAZA, L._JS_STOCARE):
            self.assertFalse(any(0x200B <= ord(ch) <= 0x200F or 0x202A <= ord(ch) <= 0x202E or 0x2060 <= ord(ch) <= 0x206F or ch == chr(0xFEFF) for ch in t))
            self.assertNotIn(".click(", t); self.assertNotIn("dispatchEvent", t)
        self.assertIn("'readonly'", L._JS_STOCARE); self.assertNotIn("readwrite", L._JS_STOCARE)
        self.assertIn("onupgradeneeded", L._JS_STOCARE)                                                 # o baza lipsa nu se creeaza
        # jak r3-r1 P2-4: cele trei magazine intr-O SINGURA tranzactie readonly (fotografie coerenta)
        self.assertEqual(L._JS_STOCARE.count("db.transaction("), 1)
        self.assertIn("db.transaction(['chat', 'contact', 'group-metadata'], 'readonly')", L._JS_STOCARE)


if __name__ == "__main__":
    unittest.main()
