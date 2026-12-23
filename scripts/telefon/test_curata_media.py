# Teste curata_media.py pe DOSARE TEMPORARE (radacinile si lista de folosite se dau prin parametrii functiei ruleaza; ceasul e fix).
#   python -X utf8 -m unittest discover -s scripts/telefon -p "test_curata_media.py" -v
# Asteptarile sunt scrise de mana / calculate independent (hashlib, zile numarate in test), nu din functiile testate (L25).
import os, io, sys, json, stat, hashlib, tempfile, datetime, unittest, contextlib
from unittest import mock

AICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AICI)
import curata_media as cc  # noqa: E402
import copiaza_media as cm  # noqa: E402
import telefon_comun as tc  # noqa: E402

UTC = datetime.timezone.utc
ZI = 86400
O_ZI = datetime.timedelta(days=1)
A0 = datetime.datetime(2027, 3, 1, 10, 0, tzinfo=UTC)   # 01.03.2027 12:00 ora Romaniei
AZI = "2027-03-01"
ADB_FALS = os.path.join(AICI, "adb_fals.py")


def sha(b):
    return hashlib.sha256(b).hexdigest()


class Baza(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        self.rad = os.path.join(self.dir, "telefon_miloi")
        os.makedirs(self.rad)
        self.rad2 = os.path.join(self.dir, "wa_descarcari")          # lipsa, cat timp testul nu o creeaza
        self.folosite = os.path.join(self.dir, "claude-tasks", "telefon", "folosite.txt")
        self.afara = os.path.join(self.dir, "afara")
        self.legaturi, self.doar_citire = [], []

    def tearDown(self):
        for p in self.doar_citire:
            try: os.chmod(p, stat.S_IWRITE | stat.S_IREAD)
            except OSError: pass
        for l in reversed(self.legaturi):                     # legaturile se scot INAINTE de stergerea dosarului (nu se urmeaza la curatare)
            try: os.rmdir(l) if os.name == "nt" else os.unlink(l)
            except OSError: pass
        self.tmp.cleanup()

    def legatura(self, tinta, cale):
        """Junction (Windows, fara drepturi speciale) sau legatura simbolica (in rest) de la `cale` spre dosarul `tinta`."""
        os.makedirs(tinta, exist_ok=True)
        os.makedirs(os.path.dirname(cale), exist_ok=True)
        if os.name == "nt":
            import _winapi
            _winapi.CreateJunction(tinta, cale)
        else:
            os.symlink(tinta, cale, target_is_directory=True)
        self.legaturi.append(cale)

    def scrie(self, rel, continut=b"x", zile=None, mtime=None, baza=None):
        """Fisier `rel` (cu /) sub `baza` (implicit prima radacina), cu mtime = A0 - zile (sau mtime explicit)."""
        p = os.path.join(baza or self.rad, *rel.split("/"))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f: f.write(continut if isinstance(continut, bytes) else continut.encode("utf-8"))
        if zile is not None: mtime = A0.timestamp() - zile * ZI
        if mtime is not None: os.utime(p, (mtime, mtime))
        return p

    def scrie_text(self, cale, text):
        os.makedirs(os.path.dirname(cale), exist_ok=True)
        with open(cale, "wb") as f: f.write(text if isinstance(text, bytes) else text.encode("utf-8"))

    def manifest(self, randuri, rad=None):
        with open(os.path.join(rad or self.rad, "manifest.jsonl"), "a", encoding="utf-8") as f:
            for cale, zile in randuri:
                f.write(json.dumps({"rand": "fisier", "cale_locala": cale, "copiat_la": (A0 - zile * O_ZI).isoformat()}) + "\n")

    def jurnal_rulare(self, ora, rad=None):
        with open(os.path.join(rad or self.rad, cc.JURNAL), "a", encoding="utf-8") as f:
            f.write(json.dumps({"rand": "rulare", "ora": ora.isoformat()}) + "\n")

    def ruleaza(self, *argv, acum=A0, dupa_plan=None, radacini=None):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            cod = cc.ruleaza(list(argv), radacini=radacini or [self.rad, self.rad2], folosite=self.folosite, acum=acum, dupa_plan=dupa_plan)
        self.iesire = [json.loads(l) for l in out.getvalue().splitlines() if l.strip()]
        return cod

    def rezumat(self):
        r = [o["rezumat"] for o in self.iesire if "rezumat" in o]
        self.assertEqual(len(r), 1, self.iesire)
        return r[0]

    def cu(self, cheie):
        return [o for o in self.iesire if cheie in o]

    def cos(self, rel, zi=AZI, rad=None):
        return os.path.join(rad or self.rad, ".cos", zi, *rel.split("/"))

    def citeste(self, cale):
        self.assertTrue(os.path.isfile(cale), cale)                           # lipsa = esec de asertiune, nu exceptie (mutant prins corect)
        with open(cale, "rb") as f: return f.read()

    def jurnal(self, rad=None):
        p = os.path.join(rad or self.rad, cc.JURNAL)
        if not os.path.exists(p): return []
        with open(p, encoding="utf-8") as f: return [json.loads(l) for l in f if l.strip()]

    def instantaneu(self):
        rez = {}
        for d, dosare, fisiere in os.walk(self.dir):
            for n in dosare: rez[os.path.relpath(os.path.join(d, n), self.dir)] = "dosar"
            for n in fisiere:
                p = os.path.join(d, n)
                st = os.stat(p)
                rez[os.path.relpath(p, self.dir)] = (st.st_size, st.st_mtime_ns, self.citeste(p))
        return rez


# ----------------------------------------------------------------------------------------------------------------------- termene
class TestTermene(Baza):
    def test_media_30_documente_90_necunoscut_ca_document(self):
        p = {
            "poza31": self.scrie("2027-01-01/imagini/a.jpg", b"a", 31),
            "poza29": self.scrie("2027-01-01/imagini/b.jpg", b"b", 29),
            "pozaJPG": self.scrie("2027-01-01/documente/SCAN.JPG", b"c", 31),
            "film": self.scrie("2027-01-01/video/v.mp4", b"v", 31),
            "vocal": self.scrie("2027-01-01/vocale/p.opus", b"p", 31),
            "pdf89": self.scrie("2027-01-01/documente/d.pdf", b"d", 89),
            "pdf91": self.scrie("2027-01-01/documente/e.pdf", b"e", 91),
            "nec31": self.scrie("x/f.abc", b"f", 31),
            "nec91": self.scrie("x/g.abc", b"g", 91),
            "fara_ext31": self.scrie("x/h", b"h", 31),
        }
        self.assertEqual(self.ruleaza("--aplica"), 0)
        mutate = {"poza31", "pozaJPG", "film", "vocal", "pdf91", "nec91"}
        for k, cale in p.items():
            rel = os.path.relpath(cale, self.rad)
            self.assertEqual(os.path.isfile(os.path.join(self.rad, ".cos", AZI, rel)), k in mutate, k)
            self.assertEqual(os.path.isfile(cale), k not in mutate, k)
        rez = self.rezumat()
        self.assertEqual((rez["treapta1"]["fisiere"], rez["treapta1"]["efectuate"], rez["treapta1"]["octeti"]), (6, 6, 6))
        self.assertEqual({t: rez["pe_tip"][t]["treapta1"]["efectuate"] for t in ("poze", "filme", "vocale", "documente")},
                         {"poze": 2, "filme": 1, "vocale": 1, "documente": 2})
        self.assertEqual(rez["in_termen"], 4)

    def test_limita_exacta_pe_moment(self):
        t = A0.timestamp()
        la = self.scrie("z/la_limita.jpg", b"a", mtime=t - 30 * ZI)
        peste = self.scrie("z/peste.jpg", b"b", mtime=t - 30 * ZI - 1)
        dla = self.scrie("z/la_limita.pdf", b"c", mtime=t - 90 * ZI)
        dpeste = self.scrie("z/peste.pdf", b"d", mtime=t - 90 * ZI - 1)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertTrue(os.path.isfile(la)); self.assertTrue(os.path.isfile(dla))
        self.assertFalse(os.path.exists(peste)); self.assertFalse(os.path.exists(dpeste))

    def test_varsta_cea_mai_recenta_dintre_copiere_si_mtime(self):
        a = self.scrie("2026-10-01/imagini/a.jpg", b"a", 100)       # mtime vechi (al telefonului), copiat acum 10 zile
        b = self.scrie("2026-10-01/imagini/b.jpg", b"b", 100)       # copiat acum 40 de zile
        c = self.scrie("2026-10-01/imagini/c.jpg", b"c", 5)         # copiat acum 40 de zile, modificat local acum 5 zile
        d = self.scrie("2026-10-01/imagini/d.jpg", b"d", 100)       # fara rand in manifest: doar mtime
        self.manifest([(a, 10), (b, 40), (c, 40)])
        with open(os.path.join(self.rad, "manifest.jsonl"), "a", encoding="utf-8") as f:
            f.write('{"rand": "fisier", "cale_locala": "x"}\n{nu e json\n')
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertTrue(os.path.isfile(a)); self.assertTrue(os.path.isfile(c))
        self.assertFalse(os.path.exists(b)); self.assertFalse(os.path.exists(d))
        self.assertEqual(self.rezumat()["manifest_randuri_nevalide"], 2)


# ----------------------------------------------------------------------------------------------------------------------- cos
class TestCos(Baza):
    def test_doua_trepte_fara_stergere_directa(self):
        p = self.scrie("2026-01-01/imagini/a.jpg", b"AAA", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        c = self.cos("2026-01-01/imagini/a.jpg")
        self.assertFalse(os.path.exists(p))
        self.assertEqual(self.citeste(c), b"AAA")
        rez = self.rezumat()
        self.assertEqual((rez["treapta1"]["efectuate"], rez["treapta2"]["fisiere"]), (1, 0))
        # 7 zile in cos: inca acolo
        self.assertEqual(self.ruleaza("--aplica", acum=A0 + 7 * O_ZI), 0)
        self.assertEqual(self.citeste(c), b"AAA")
        self.assertEqual(self.rezumat()["cos_in_asteptare"], {"fisiere": 1, "octeti": 3})
        # a 8-a zi: sters definitiv; dosarele goale ale zilei din cos scoase
        self.assertEqual(self.ruleaza("--aplica", acum=A0 + 8 * O_ZI), 0)
        self.assertFalse(os.path.exists(c))
        self.assertFalse(os.path.exists(os.path.join(self.rad, ".cos", AZI)))
        rez = self.rezumat()
        self.assertEqual((rez["treapta2"]["efectuate"], rez["pe_tip"]["poze"]["treapta2"]["efectuate"]), (1, 1))
        j = self.jurnal()
        self.assertEqual([(r["rand"], r.get("stare"), r.get("treapta")) for r in j if r["rand"] != "rulare"],
                         [("mutare", "inceput", 1), ("mutare", "gata", 1), ("stergere", "inceput", 2), ("stergere", "gata", 2)])
        for r in j:
            if r["rand"] != "rulare":
                self.assertEqual((r["sha256"], r["marime"], r["cale"]), (sha(b"AAA"), 3, os.path.join("2026-01-01", "imagini", "a.jpg")))
        self.assertEqual(sum(1 for r in j if r["rand"] == "rulare"), 3)

    def test_jurnal_doar_adaugare(self):
        self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        p = os.path.join(self.rad, cc.JURNAL)
        inainte = self.citeste(p)
        self.scrie("z/b.jpg", b"b", 400)
        self.assertEqual(self.ruleaza("--aplica", acum=A0 + O_ZI), 0)
        dupa = self.citeste(p)
        self.assertTrue(dupa.startswith(inainte) and len(dupa) > len(inainte))

    def test_jurnal_cu_rand_taiat_continua(self):
        self.scrie_text(os.path.join(self.rad, cc.JURNAL), '{"rand": "rulare", "ora": "2027-02-28T10:00:00+00:00"}\n{"rand": "mut')
        self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual(self.rezumat()["jurnal_randuri_taiate"], 1)
        self.assertEqual(self.ruleaza("--aplica", acum=A0 + O_ZI), 0)          # dupa reparare randul taiat e in mijloc: tot tolerat

    def test_jurnal_cu_rand_strain_refuz(self):
        self.scrie_text(os.path.join(self.rad, cc.JURNAL), '{"rand": "altceva", "ora": "2027-02-28T10:00:00+00:00"}\n')
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 2)
        self.assertTrue(os.path.isfile(p))


# ----------------------------------------------------------------------------------------------------------------------- neatinse
class TestNeatinse(Baza):
    def test_fisierele_scripturilor_radacina_si_ascunsele_neatinse(self):
        neatinse = [self.scrie(r, b"s", 400) for r in (
            "manifest.jsonl", ".copiaza_media.lacat", ".parti/x.part", "alarma_sms_stare.json", "radacina.jpg", "pastreaza.txt",
            "2026-01-01/imagini/manifest.jsonl", "2026-01-01/imagini/y.lacat", "2026-01-01/imagini/z.part", "2026-01-01/imagini/.ascuns.jpg",
            ".alt/poza.jpg")]
        p = self.scrie("2026-01-01/imagini/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        for n in neatinse: self.assertEqual(self.citeste(n), b"s", n)
        self.assertFalse(os.path.exists(p))
        self.assertEqual(self.rezumat()["treapta1"]["efectuate"], 1)


# ----------------------------------------------------------------------------------------------------------------------- proba implicita
class TestProba(Baza):
    def test_implicit_proba_nu_schimba_nimic(self):
        p = self.scrie("2026-01-01/imagini/a.jpg", b"a", 400)
        c = self.scrie(".cos/2027-02-01/2026-01-01/imagini/q.jpg", b"q")
        self.scrie("2027-02-20/imagini/nou.jpg", b"n", 5)
        inainte = self.instantaneu()
        self.assertEqual(self.ruleaza(), 0)
        self.assertEqual(self.instantaneu(), inainte)                       # nici jurnal, nici lacat, nici cos nou
        self.assertEqual([o["ar_muta"] for o in self.cu("ar_muta")], [p])
        self.assertEqual([o["ar_sterge"] for o in self.cu("ar_sterge")], [c])
        rez = self.rezumat()
        self.assertTrue(rez["proba"])
        self.assertEqual((rez["treapta1"]["fisiere"], rez["treapta1"]["efectuate"], rez["treapta2"]["fisiere"], rez["treapta2"]["efectuate"]),
                         (1, 0, 1, 0))


# ----------------------------------------------------------------------------------------------------------------------- radacini
class TestRadacini(Baza):
    def test_radacinile_si_lista_fixe_in_cod(self):
        self.assertEqual(cc.RADACINI, (r"C:\Users\Public\paw-data\telefon_miloi", r"C:\Users\Public\paw-data\wa_descarcari"))
        self.assertEqual(cc.FOLOSITE, r"C:\Users\Gazpet-Ai\claude-tasks\telefon\folosite.txt")

    def test_fara_argument_pentru_radacina(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        for argv in (["--radacina", self.rad], ["--dest", self.rad], [self.rad], ["--folosite", self.folosite], ["--apl"]):
            self.assertEqual(self.ruleaza(*argv, "--aplica"), 2, argv)
        self.assertTrue(os.path.isfile(p))

    def test_radacina_lipsa_spusa_cealalta_curatata(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual(self.rezumat()["radacini"], {os.path.abspath(self.rad): "ok", os.path.abspath(self.rad2): "lipsa"})
        self.assertFalse(os.path.exists(p))
        self.assertFalse(os.path.exists(self.rad2))                          # radacina lipsa nu e creata

    def test_ambele_radacini(self):
        p2 = self.scrie("descarcari/b.pdf", b"b", 100, baza=self.rad2)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertTrue(os.path.isfile(self.cos("descarcari/b.pdf", rad=self.rad2)))
        self.assertFalse(os.path.exists(p2))

    def test_radacina_legatura_refuz(self):
        f = self.scrie("descarcari/f.jpg", b"f", 400, baza=self.afara)
        self.legatura(self.afara, self.rad2)
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 2)
        self.assertTrue(os.path.isfile(f)); self.assertTrue(os.path.isfile(p))


# ----------------------------------------------------------------------------------------------------------------------- legaturi
class TestLegaturi(Baza):
    def test_junction_in_arbore_sarit_si_raportat(self):
        f = self.scrie("f.jpg", b"f", 400, baza=self.afara)
        self.legatura(self.afara, os.path.join(self.rad, "2026-01-01", "leg"))
        p = self.scrie("2026-01-01/imagini/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual(self.citeste(f), b"f")
        self.assertFalse(os.path.exists(p))
        self.assertEqual(self.rezumat()["legaturi_sarite"], 1)
        self.assertEqual(len(self.cu("legatura_sarita")), 1)

    def test_junction_in_cos_nu_e_urmat(self):
        f = self.scrie("f.jpg", b"f", 400, baza=self.afara)
        self.legatura(self.afara, os.path.join(self.rad, ".cos", "2027-01-01", "leg"))
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual(self.citeste(f), b"f")
        self.assertEqual(self.rezumat()["legaturi_sarite"], 1)

    def test_zi_din_cos_ca_junction_nu_e_urmata(self):
        f = self.scrie("z/f.jpg", b"f", 400, baza=self.afara)
        self.legatura(self.afara, os.path.join(self.rad, ".cos", "2027-01-01"))
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual(self.citeste(f), b"f")
        self.assertEqual(self.rezumat()["legaturi_sarite"], 1)

    def test_cos_ca_junction_refuz(self):
        f = self.scrie("2027-01-01/z/f.jpg", b"f", 400, baza=self.afara)
        self.legatura(self.afara, os.path.join(self.rad, ".cos"))
        self.assertEqual(self.ruleaza("--aplica"), 2)
        self.assertEqual(self.citeste(f), b"f")

    def test_dosar_inlocuit_cu_junction_inainte_de_mutare(self):
        self.scrie("2026-01-01/imagini/a.jpg", b"a", 400)
        d = os.path.join(self.rad, "2026-01-01", "imagini")

        def intre(plan):
            self.assertEqual(len(plan), 1)
            os.rename(d, d + "_v"); self.legatura(d + "_v", d)             # junction SUB radacina: calea rezolvata ramane sub ea
        self.assertEqual(self.ruleaza("--aplica", dupa_plan=intre), 4)
        self.assertEqual(self.citeste(os.path.join(d + "_v", "a.jpg")), b"a")
        self.assertFalse(os.path.exists(self.cos("2026-01-01/imagini/a.jpg")))
        self.assertEqual(self.rezumat()["treapta1"]["erori"], 1)

    def test_dosar_din_cos_inlocuit_cu_junction_inainte_de_stergere(self):
        self.scrie(".cos/2027-02-01/2026-01-01/imagini/a.jpg", b"a")
        d = os.path.join(self.rad, ".cos", "2027-02-01", "2026-01-01")

        def intre(plan):
            self.assertEqual([x["treapta"] for x in plan], [2])
            os.rename(d, d + "_v"); self.legatura(d + "_v", d)
        self.assertEqual(self.ruleaza("--aplica", dupa_plan=intre), 4)
        self.assertEqual(self.citeste(os.path.join(d + "_v", "imagini", "a.jpg")), b"a")
        self.assertEqual(self.rezumat()["treapta2"]["erori"], 1)

    def test_fisier_schimbat_intre_plan_si_mutare_neatins(self):
        p = self.scrie("z/a.jpg", b"a", 400)

        def intre(plan):
            self.scrie("z/a.jpg", b"altul", 400)
        self.assertEqual(self.ruleaza("--aplica", dupa_plan=intre), 0)
        self.assertEqual(self.citeste(p), b"altul")
        self.assertEqual(self.rezumat()["schimbate"], 1)


# ----------------------------------------------------------------------------------------------------------------------- liste de pastrat
class TestPastrare(Baza):
    def test_marcaj_pastreaza_protejeaza_tot_dosarul(self):
        a = self.scrie("proiect/2026-01-01/imagini/a.jpg", b"a", 400)
        b = self.scrie("proiect/sub/b.pdf", b"b", 400)
        m = self.scrie("proiect/Pastreaza.TXT", b"", 400)
        c = self.scrie("altul/c.jpg", b"c", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        for x in (a, b, m): self.assertTrue(os.path.isfile(x), x)
        self.assertFalse(os.path.exists(c))
        self.assertEqual(self.rezumat()["protejate"]["dosar_pastreaza"], 2)

    def test_lista_din_radacina(self):
        self.scrie_text(os.path.join(self.rad, "pastreaza.txt"), "# comentariu\n2026-01-01/imagini/a.jpg\r\n\"2026-01-02\\documente\"\n\n")
        a = self.scrie("2026-01-01/imagini/a.jpg", b"a", 400)
        a2 = self.scrie("2026-01-01/imagini/a2.jpg", b"a2", 400)
        d = self.scrie("2026-01-02/documente/x.pdf", b"d", 400)
        d2 = self.scrie("2026-01-02/documente/sub/y.pdf", b"d2", 400)
        e = self.scrie("2026-01-02/documentele/z.pdf", b"e", 400)              # nume care incepe la fel: NU e protejat
        self.assertEqual(self.ruleaza("--aplica"), 0)
        for x in (a, d, d2): self.assertTrue(os.path.isfile(x), x)
        for x in (a2, e): self.assertFalse(os.path.exists(x), x)
        self.assertEqual(self.rezumat()["protejate"]["lista_pastreaza"], 3)

    def test_lista_cu_cale_nerelativa_refuz(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        for text in ("C:\\x\\a.jpg\n", "..\\afara\\a.jpg\n", "a/../../b\n", "\\a.jpg\n", "..\n"):
            self.scrie_text(os.path.join(self.rad, "pastreaza.txt"), text)
            self.assertEqual(self.ruleaza("--aplica"), 2, text)
        self.assertTrue(os.path.isfile(p))

    def test_lista_ilizibila_refuz(self):
        self.scrie_text(os.path.join(self.rad, "pastreaza.txt"), b"z/\xc3\x28.jpg\n")
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 2)
        self.assertTrue(os.path.isfile(p))

    def test_marcaj_in_dosarul_original_pastreaza_si_cosul(self):
        self.scrie("proiect/PASTREAZA.txt", b"")
        c = self.scrie(".cos/2027-02-01/proiect/a.jpg", b"a")
        c2 = self.scrie(".cos/2027-02-01/altul/b.jpg", b"b")
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertTrue(os.path.isfile(c))
        self.assertFalse(os.path.exists(c2))


class TestFolosite(Baza):
    def test_cale_completa_si_sha_protejeaza(self):
        a = self.scrie("z/a.jpg", b"AAA", 400)
        b = self.scrie("z/b.jpg", b"BBB", 400)
        c = self.scrie("z/c.jpg", b"CCC", 400)
        self.scrie_text(self.folosite, f'"{a}"\n{sha(b"BBB").upper()}\n# comentariu\n\n')
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertTrue(os.path.isfile(a)); self.assertTrue(os.path.isfile(b)); self.assertFalse(os.path.exists(c))
        rez = self.rezumat()
        self.assertEqual(rez["protejate"]["folosite"], 2)
        self.assertEqual(rez["folosite"], "2 randuri")

    def test_utf16_cu_bom(self):
        a = self.scrie("z/a.jpg", b"AAA", 400)
        self.scrie_text(self.folosite, ("\ufeff" + a + "\r\n").encode("utf-16-le"))
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertTrue(os.path.isfile(a))

    def test_lista_lipsa_spusa(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual(self.rezumat()["folosite"], "lipsa")
        self.assertTrue(any("folosite lipseste" in o.get("avertisment", "") for o in self.iesire))
        self.assertFalse(os.path.exists(p))

    def test_lista_ilizibila_refuz(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        self.scrie_text(self.folosite, b"C:\\x\\\xc3\x28.jpg\n")
        self.assertEqual(self.ruleaza("--aplica"), 2)
        self.assertTrue(os.path.isfile(p))

    def test_rand_nevalid_refuz(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        for text in ("z/a.jpg\n", "abc123\n", sha(b"x")[:63] + "\n"):
            self.scrie_text(self.folosite, text)
            self.assertEqual(self.ruleaza("--aplica"), 2, text)
        self.assertTrue(os.path.isfile(p))

    def test_lista_dosar_refuz(self):
        os.makedirs(self.folosite)
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 2)
        self.assertTrue(os.path.isfile(p))

    def test_folosit_dupa_mutare_nu_se_sterge_din_cos(self):
        c = self.scrie(".cos/2027-02-01/z/a.jpg", b"QQ")
        c2 = self.scrie(".cos/2027-02-01/z/b.jpg", b"RR")
        c3 = self.scrie(".cos/2027-02-01/z/c.jpg", b"SS")
        self.scrie_text(self.folosite, sha(b"QQ") + "\n" + os.path.join(self.rad, "z", "b.jpg") + "\n")   # SHA / calea ORIGINALA
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertTrue(os.path.isfile(c)); self.assertTrue(os.path.isfile(c2)); self.assertFalse(os.path.exists(c3))
        self.assertEqual(self.rezumat()["protejate"]["folosite"], 2)


# ----------------------------------------------------------------------------------------------------------------------- plafon
class TestPlafon(Baza):
    def test_constantele_regulii(self):
        self.assertEqual((cc.PLAFON_FISIERE, cc.PLAFON_OCTETI), (500, 2_000_000_000))
        self.assertEqual((cc.ZILE_MEDIA, cc.ZILE_DOCUMENTE, cc.ZILE_COS, cc.SALT_CEAS_MAX), (30, 90, 7, 45 * ZI))

    def test_501_de_mutat_refuz_cu_cifre(self):
        for i in range(501): self.scrie(f"z/{i:03d}.jpg", b"x", 400)
        self.assertEqual(self.ruleaza("--aplica"), 3)
        self.assertFalse(os.path.exists(os.path.join(self.rad, ".cos")))
        self.assertEqual(len(os.listdir(os.path.join(self.rad, "z"))), 501)
        (m,) = self.rezumat()["refuz"]["motive"]
        self.assertEqual(m, {"motiv": "plafon_treapta1", "fisiere": 501, "octeti": 501, "plafon_fisiere": 500, "plafon_octeti": 2_000_000_000})
        self.assertEqual(self.jurnal(), [])

    def test_500_trec(self):
        for i in range(500): self.scrie(f"z/{i:03d}.jpg", b"x", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual(self.rezumat()["treapta1"]["efectuate"], 500)

    def test_501_de_sters_refuz(self):
        for i in range(501): self.scrie(f".cos/2027-02-01/z/{i:03d}.jpg", b"x")
        self.assertEqual(self.ruleaza("--aplica"), 3)
        self.assertEqual(len(os.listdir(os.path.join(self.rad, ".cos", "2027-02-01", "z"))), 501)
        self.assertEqual([m["motiv"] for m in self.rezumat()["refuz"]["motive"]], ["plafon_treapta2"])

    def test_plafon_pe_octeti(self):
        p = self.scrie(".cos/2027-02-01/z/a.pdf", b"12345678901")
        with mock.patch.object(cc, "PLAFON_OCTETI", 10):
            self.assertEqual(self.ruleaza("--aplica"), 3)
            self.assertTrue(os.path.isfile(p))
            self.scrie(".cos/2027-02-01/z/a.pdf", b"1234567890")
            self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertFalse(os.path.exists(p))

    def test_confirmare_doar_cu_amprenta_exacta(self):
        for i in range(501): self.scrie(f"z/{i:03d}.jpg", b"x", 400)
        self.assertEqual(self.ruleaza(), 3)                                    # proba: arata refuzul si amprenta
        amp = self.rezumat()["refuz"]["amprenta"]
        self.assertEqual(self.ruleaza("--aplica", "--confirma", "0" * 16), 3)
        self.assertEqual(self.ruleaza("--aplica", "--confirma", amp, acum=A0 + O_ZI), 3)   # alta zi = alta amprenta
        self.assertFalse(os.path.exists(os.path.join(self.rad, ".cos")))
        self.assertEqual(self.ruleaza("--aplica", "--confirma", amp), 0)
        self.assertEqual(self.rezumat()["treapta1"]["efectuate"], 501)
        self.assertEqual(self.jurnal()[0]["confirmat"], amp)


# ----------------------------------------------------------------------------------------------------------------------- ceas
class TestCeas(Baza):
    def test_ceas_in_urma_fata_de_ultima_rulare(self):
        self.jurnal_rulare(A0 + datetime.timedelta(hours=1))
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 5)
        self.assertTrue(os.path.isfile(p))
        self.assertEqual([m["motiv"] for m in self.rezumat()["refuz"]["motive"]], ["ceas_in_urma_fata_de_ultima_rulare"])

    def test_ceas_sarit_peste_45_de_zile(self):
        self.jurnal_rulare(A0 - 46 * O_ZI)
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 5)
        self.assertTrue(os.path.isfile(p))
        self.assertEqual([m["motiv"] for m in self.rezumat()["refuz"]["motive"]], ["ceas_sarit_peste_45_de_zile"])

    def test_44_de_zile_trec(self):
        self.jurnal_rulare(A0 - 44 * O_ZI)
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertFalse(os.path.exists(p))

    def test_zi_de_cos_din_viitor(self):
        c = self.scrie(".cos/2027-03-05/z/a.jpg", b"a")
        p = self.scrie("z/b.jpg", b"b", 400)
        self.assertEqual(self.ruleaza("--aplica"), 5)
        self.assertTrue(os.path.isfile(c)); self.assertTrue(os.path.isfile(p))

    def test_copiere_din_viitor(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        self.manifest([(p, -1)])
        self.assertEqual(self.ruleaza("--aplica"), 5)
        self.assertTrue(os.path.isfile(p))

    def test_proba_nu_scrie_ceasul_aplica_da(self):
        self.assertEqual(self.ruleaza(), 0)
        self.assertEqual(self.jurnal(), [])
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual([(r["rand"], r["ora"]) for r in self.jurnal()], [("rulare", tc.iso_ro(A0))])

    def test_confirmare_ceas(self):
        self.jurnal_rulare(A0 - 50 * O_ZI)
        p = self.scrie("z/a.jpg", b"a", 400)
        self.assertEqual(self.ruleaza(), 5)
        amp = self.rezumat()["refuz"]["amprenta"]
        self.assertEqual(self.ruleaza("--aplica", "--confirma", amp), 0)
        self.assertFalse(os.path.exists(p))


# ----------------------------------------------------------------------------------------------------------------------- lacat, erori
class TestLacatSiErori(Baza):
    def test_o_singura_instanta(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        with tc.Lacat(os.path.join(self.rad, cc.LACAT)):
            self.assertEqual(self.ruleaza("--aplica"), 6)
        self.assertTrue(os.path.isfile(p))

    def test_copierea_in_curs(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        with tc.Lacat(os.path.join(self.rad, cm.LACAT)):
            self.assertEqual(self.ruleaza("--aplica"), 6)
        self.assertTrue(os.path.isfile(p))

    @unittest.skipUnless(os.name == "nt", "fisierul doar-citire nu poate fi sters doar pe Windows")
    def test_fisier_care_nu_poate_fi_sters_numarat_restul_continua(self):
        a = self.scrie(".cos/2027-02-01/z/a.jpg", b"a")
        b = self.scrie(".cos/2027-02-01/z/b.jpg", b"b")
        os.chmod(a, stat.S_IREAD); self.doar_citire.append(a)
        self.assertEqual(self.ruleaza("--aplica"), 4)
        self.assertTrue(os.path.isfile(a)); self.assertFalse(os.path.exists(b))
        rez = self.rezumat()
        self.assertEqual((rez["treapta2"]["erori"], rez["treapta2"]["efectuate"], rez["erori"]), (1, 1, 1))

    def test_coliziune_in_cos_nesuprascrisa(self):
        p = self.scrie("z/a.jpg", b"a", 400)
        q = self.scrie("z/b.jpg", b"b", 400)
        c = self.scrie(f".cos/{AZI}/z/a.jpg", b"ALT")
        self.assertEqual(self.ruleaza("--aplica"), 4)
        self.assertEqual(self.citeste(p), b"a"); self.assertEqual(self.citeste(c), b"ALT")
        self.assertFalse(os.path.exists(q))


# ----------------------------------------------------------------------------------------------------------------------- restaurare
class TestRestaurare(Baza):
    def muta(self, rel="2026-01-01/imagini/a.jpg", continut=b"a"):
        p = self.scrie(rel, continut, 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        c = self.cos(rel)
        self.assertTrue(os.path.isfile(c))
        return p, c

    def test_proba_implicita_apoi_aplica_si_termen_nou(self):
        p, c = self.muta()
        self.assertEqual(self.ruleaza("--restaureaza", c), 0)
        self.assertTrue(os.path.isfile(c)); self.assertFalse(os.path.exists(p))
        self.assertEqual([o["ar_restaura"] for o in self.cu("ar_restaura")], [c])
        self.assertEqual(self.ruleaza("--restaureaza", c, "--aplica"), 0)
        self.assertEqual(self.citeste(p), b"a"); self.assertFalse(os.path.exists(c))
        self.assertEqual([(r["rand"], r["stare"]) for r in self.jurnal() if r["rand"] == "restaurare"], [("restaurare", "inceput"), ("restaurare", "gata")])
        # restaurat = termen nou de la restaurare (nu se muta iar a doua zi), dupa 30 de zile da
        self.assertEqual(self.ruleaza("--aplica", acum=A0 + O_ZI), 0)
        self.assertTrue(os.path.isfile(p))
        self.assertEqual(self.ruleaza("--aplica", acum=A0 + 31 * O_ZI), 0)
        self.assertFalse(os.path.exists(p))

    def test_fara_suprascriere(self):
        p, c = self.muta()
        self.scrie("2026-01-01/imagini/a.jpg", b"NOU")
        self.assertEqual(self.ruleaza("--restaureaza", c, "--aplica"), 4)
        self.assertEqual(self.citeste(p), b"NOU"); self.assertEqual(self.citeste(c), b"a")

    def test_toata_ziua_din_cos(self):
        p = self.scrie("2026-01-01/imagini/a.jpg", b"a", 400)
        q = self.scrie("2026-01-02/documente/b.pdf", b"b", 400)
        self.assertEqual(self.ruleaza("--aplica"), 0)
        self.assertEqual(self.ruleaza("--restaureaza", os.path.join(self.rad, ".cos", AZI), "--aplica"), 0)
        self.assertEqual((self.citeste(p), self.citeste(q)), (b"a", b"b"))

    def test_cale_in_afara_cosului_refuz(self):
        p = self.scrie("z/a.jpg", b"a")
        f = self.scrie("x.jpg", b"f", baza=self.afara)
        n = self.scrie(".cos/nu-e-zi/a/b.jpg", b"n")
        for cale in (p, f, n, os.path.join(self.rad, ".cos")):
            self.assertEqual(self.ruleaza("--restaureaza", cale, "--aplica"), 2, cale)
        self.assertFalse(os.path.exists(os.path.join(self.rad, "a", "b.jpg")))
        self.assertTrue(os.path.isfile(n))


# ----------------------------------------------------------------------------------------------------------------------- copierea nu reface ce s-a sters
class TestNuSeRecopiaza(Baza):
    def copiaza(self, *extra):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            cod = cm.ruleaza(["--adb", ADB_FALS, "--dest", self.rad, "--timeout-adb", "30"] + list(extra))
        return cod, [json.loads(l) for l in out.getvalue().splitlines() if l.strip()]

    def test_sters_prin_curatare_nu_e_recopiat_nici_in_fereastra_de_reverificare(self):
        spec, jadb = os.path.join(self.dir, "telefon.json"), os.path.join(self.dir, "adb.jsonl")
        T = int(datetime.datetime(2026, 12, 20, 10, 0, tzinfo=UTC).timestamp())
        M = cm.MEDIA
        with open(spec, "w", encoding="utf-8") as f:
            json.dump({"stare": "device", "fisiere": [{"cale": f"{M}/WhatsApp Images/IMG-1.jpg", "continut": "poza", "mtime": T},
                                                      {"cale": f"{M}/WhatsApp Documents/d.pdf", "continut": "doc", "mtime": T}]}, f)
        with mock.patch.dict(os.environ, {"ADB_FALS_TELEFON": spec, "ADB_FALS_JURNAL": jadb}):
            cod, _ = self.copiaza("--de-la", "2026-12-01", "--reverifica-zile", "0")
            self.assertEqual(cod, 0)
            poza = os.path.join(self.rad, "2026-12-20", "imagini", "IMG-1.jpg")
            self.assertTrue(os.path.isfile(poza))
            # curatarea: poza expira la 30 de zile de la COPIERE (azi, ceasul real), documentul nu; apoi 8 zile in cos
            a1 = tc.acum_utc() + 31 * O_ZI
            self.assertEqual(self.ruleaza("--aplica", acum=a1), 0)
            self.assertFalse(os.path.exists(poza))
            self.assertTrue(os.path.isfile(self.cos("2026-12-20/imagini/IMG-1.jpg", zi=tc.zi_ro(a1).isoformat())))
            self.assertTrue(os.path.isfile(os.path.join(self.rad, "2026-12-20", "documente", "d.pdf")))
            self.assertEqual(self.ruleaza("--aplica", acum=a1 + 8 * O_ZI), 0)
            self.assertEqual(self.rezumat()["treapta2"]["efectuate"], 1)
            randuri = len([r for r in open(os.path.join(self.rad, "manifest.jsonl"), encoding="utf-8")])
            for reverifica in ("0", "3650"):                                   # 3650: ambele fisiere in fereastra de reverificare (sha256 pe telefon)
                os.remove(jadb)
                cod, iesire = self.copiaza("--reverifica-zile", reverifica)
                self.assertEqual(cod, 0, iesire)
                with open(jadb, encoding="utf-8") as f: apeluri = [json.loads(l)["argv"] for l in f if l.strip()]
                self.assertFalse([a for a in apeluri if a[0] == "pull"], reverifica)
                (rez,) = [o["rezumat"] for o in iesire if "rezumat" in o]
                self.assertEqual(rez["copiate"], 0)
                if reverifica == "3650": self.assertEqual(rez["reverificate_neschimbate"], 2)
                self.assertFalse(os.path.exists(poza))
                self.assertEqual(len([r for r in open(os.path.join(self.rad, "manifest.jsonl"), encoding="utf-8")]), randuri)


if __name__ == "__main__":
    unittest.main()
