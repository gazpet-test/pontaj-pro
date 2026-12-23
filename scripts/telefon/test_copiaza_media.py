# Teste copiaza_media.py cu adb-ul FALS (adb_fals.py): niciun telefon real, niciun adb.exe.
#   python -X utf8 -m unittest discover -s scripts/telefon -p "test_*.py" -v
# Asteptarile sunt scrise de mana / calculate independent (shlex POSIX, hashlib), nu din functiile testate (L25).
import os, io, sys, json, shlex, hashlib, tempfile, datetime, unittest, contextlib

AICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AICI)
import copiaza_media as cm  # noqa: E402
import telefon_comun as tc  # noqa: E402

ADB_FALS = os.path.join(AICI, "adb_fals.py")
M = cm.MEDIA
UTC = datetime.timezone.utc


def ts(*a):
    return int(datetime.datetime(*a, tzinfo=UTC).timestamp())


T0 = ts(2026, 12, 20, 10, 0)   # 20.12.2026 12:00 ora Romaniei


def sha(b):
    return hashlib.sha256(b).hexdigest()


class Baza(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        self.spec = os.path.join(self.dir, "telefon.json")
        self.jurnal = os.path.join(self.dir, "jurnal.jsonl")
        self.dest = os.path.join(self.dir, "dest")
        self._env = {k: os.environ.get(k) for k in ("ADB_FALS_TELEFON", "ADB_FALS_JURNAL", "TELEFON_ADB")}
        os.environ["ADB_FALS_TELEFON"] = self.spec
        os.environ["ADB_FALS_JURNAL"] = self.jurnal
        os.environ.pop("TELEFON_ADB", None)
        self.telefon([])
        self.legaturi = []

    def tearDown(self):
        for k, v in self._env.items():
            if v is None: os.environ.pop(k, None)
            else: os.environ[k] = v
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

    def telefon(self, fisiere, **alte):
        s = {"stare": "device", "fisiere": fisiere}
        s.update(alte)
        with open(self.spec, "w", encoding="utf-8") as f: json.dump(s, f, ensure_ascii=False)

    def spec_curent(self):
        with open(self.spec, encoding="utf-8") as f: return json.load(f)

    def ruleaza(self, *extra, de_la="2026-12-01", dest=None, reverifica="0"):
        # implicit --reverifica-zile 0: rezultatul nu depinde de ziua in care ruleaza testul; testele de reverificare dau valoarea explicit
        argv = ["--adb", ADB_FALS, "--dest", dest or self.dest, "--timeout-adb", "30", "--reverifica-zile", reverifica]
        if de_la: argv += ["--de-la", de_la]
        out = io.StringIO()
        with contextlib.redirect_stdout(out): cod = cm.ruleaza(argv + list(extra))
        self.iesire = [json.loads(l) for l in out.getvalue().splitlines() if l.strip()]
        return cod

    def apeluri(self):
        if not os.path.exists(self.jurnal): return []
        with open(self.jurnal, encoding="utf-8") as f: return [json.loads(l)["argv"] for l in f if l.strip()]

    def manifest(self, dest=None):
        p = os.path.join(dest or self.dest, cm.MANIFEST)
        if not os.path.exists(p): return []
        rez = []
        with open(p, encoding="utf-8") as f:
            for l in f:
                try: rez.append(json.loads(l))
                except json.JSONDecodeError: rez.append({"rand": "nevalid"})   # randul taiat intentionat in test_rand_incomplet_la_final
        return rez

    def fisiere_manifest(self, dest=None):
        return [r for r in self.manifest(dest) if r["rand"] == "fisier"]

    def citeste(self, cale):
        with open(cale, "rb") as f: return f.read()


def F(rel, continut="x", mtime=T0):
    return {"cale": f"{M}/{rel}", "continut": continut, "mtime": mtime}


# ----------------------------------------------------------------------------------------------------------------------- doar citire
FS = "'%s %Y %Z %i %y|%z'"   # formatul stat asteptat, scris de mana


class TestDoarCitire(Baza):
    PERMISE = [
        ["get-state"],
        ["pull", f"{M}/WhatsApp Images/a.jpg", r"C:\x\y.part"],
        ["shell", f"find '{M}' -type f -print0"],
        ["shell", f"stat -c {FS} -- '{M}/WhatsApp Images/a.jpg' '{M}/WhatsApp Video/it'\\''s.mp4'"],
        ["shell", f"sha256sum -- '{M}/WhatsApp Images/a.jpg'"],
    ]
    REFUZATE = [
        ["push", r"C:\x", f"{M}/WhatsApp Images/a.jpg"],
        ["shell", f"rm '{M}/WhatsApp Images/a.jpg'"],
        ["shell", f"mv '{M}/a' '{M}/b'"],
        ["shell", "input tap 1 1"],
        ["shell", "am start -a android.intent.action.VIEW"],
        ["shell", f"find '{M}' -type f -print0 -delete"],
        ["shell", f"find '{M}' -type f -exec rm {{}} +"],
        ["shell", f"find '{M}' -type f -print0; rm -rf /sdcard"],
        ["shell", f"stat -c {FS} -- '{M}/a'; rm '{M}/a'"],
        ["shell", f"stat -c {FS} -- '{M}/a' > '{M}/b'"],
        ["shell", f"sha256sum -- '{M}/a' && rm '{M}/a'"],
        ["shell", f"sha256sum -- '{M}/a'\nrm '{M}/a'"],
        ["shell", "sha256sum -- '/sdcard/DCIM/a.jpg'"],
        ["shell", f"stat -c {FS} -- '/sdcard/DCIM/a.jpg'"],
        ["shell", f"stat -c {FS} -- '{M}/a' '/sdcard/DCIM/b.jpg'"],
        ["shell", f"stat -c {FS} -- $(rm -rf /sdcard)"],
        ["shell", f"stat -c '%s %Y' -- '{M}/a'"],                                     # alt format decat cel al scriptului
        ["shell", f"stat -c '%s %Y %Z %i %y; rm x' -- '{M}/a'"],
        ["pull", "/sdcard/DCIM/a.jpg", r"C:\x"],
        ["shell", f"find '{M}' -type f -print0", "extra"],
        ["install", "x.apk"], ["uninstall", "com.whatsapp"], ["reboot"], ["root"], ["exec-out", "screencap"], [],
    ]

    def test_poarta_permite_doar_formele_de_citire(self):
        for a in self.PERMISE: cm.verifica_doar_citire(a)
        for a in self.REFUZATE:
            with self.assertRaises(tc.AdbRefuzat, msg=repr(a)): cm.verifica_doar_citire(a)

    def test_apel_refuzat_nu_porneste_adb(self):
        adb = tc.Adb(ADB_FALS, None, 10, verifica=cm.verifica_doar_citire)
        for a in self.REFUZATE[:6]:
            with self.assertRaises(tc.AdbRefuzat): adb.ruleaza(a)
        self.assertEqual(self.apeluri(), [])

    def test_rulare_completa_foloseste_doar_citiri(self):
        self.telefon([F("WhatsApp Images/a.jpg", "A"), F("WhatsApp Documents/d.pdf", "D"), F("WhatsApp Video/v.mp4", "V"),
                      F("WhatsApp Voice Notes/202651/PTT-1.opus", "P")])
        self.assertEqual(self.ruleaza(), 0)
        apeluri = self.apeluri()
        self.assertTrue(apeluri)
        for a in apeluri:   # asteptare independenta de poarta: verbele adb si primul cuvant al comenzii shell
            self.assertIn(a[0], ("get-state", "shell", "pull"), a)
            if a[0] == "shell": self.assertIn(shlex.split(a[1])[0], ("find", "stat", "sha256sum"), a)
        self.assertEqual(len(self.fisiere_manifest()), 4)


# ----------------------------------------------------------------------------------------------------------------------- surse
class TestSurse(Baza):
    def test_doar_cele_patru_surse_fara_sent_private_ascunse(self):
        self.telefon([
            F("WhatsApp Images/IMG-1.jpg", "i1"), F("WhatsApp Images/Sent/IMG-2.jpg", "i2"), F("WhatsApp Images/Private/IMG-3.jpg", "i3"),
            F("WhatsApp Images/.nomedia", ""), F("WhatsApp Video/.ascuns/v.mp4", "v0"), F("WhatsApp Video/VID-1.mp4", "v1"),
            F("WhatsApp Video/Sent/VID-2.mp4", "v2"), F("WhatsApp Documents/doc.pdf", "d1"), F("WhatsApp Documents/Sent/doc2.pdf", "d2"),
            F("WhatsApp Voice Notes/202651/PTT-1.opus", "p1"), F("WhatsApp Voice Notes/202652/Sent/PTT-2.opus", "p2"),
            F("WhatsApp Stickers/s.webp", "s"), F("WhatsApp Audio/a.mp3", "a"), F(".Statuses/st.jpg", "st"), F("WhatsApp Animated Gifs/g.mp4", "g"),
        ])
        self.assertEqual(self.ruleaza(), 0)
        surse = sorted(r["sursa"][len(M) + 1:] for r in self.fisiere_manifest())
        self.assertEqual(surse, ["WhatsApp Documents/doc.pdf", "WhatsApp Images/IMG-1.jpg", "WhatsApp Video/VID-1.mp4",
                                 "WhatsApp Voice Notes/202651/PTT-1.opus"])
        tipuri = {r["sursa"].rsplit("/", 1)[1]: r["tip"] for r in self.fisiere_manifest()}
        self.assertEqual(tipuri, {"doc.pdf": "documente", "IMG-1.jpg": "imagini", "VID-1.mp4": "video", "PTT-1.opus": "vocale"})
        self.assertEqual(self.citeste(os.path.join(self.dest, "2026-12-20", "vocale", "PTT-1.opus")), b"p1")

    def test_ziua_dupa_ora_romaniei_iarna_si_vara(self):
        self.telefon([F("WhatsApp Images/iarna.jpg", "a", ts(2026, 12, 22, 22, 30)),    # 23.12 00:30 (+2)
                      F("WhatsApp Images/vara.jpg", "b", ts(2026, 7, 1, 21, 30)),       # 02.07 00:30 (+3)
                      F("WhatsApp Images/inainte.jpg", "c", ts(2026, 6, 30, 20, 59))])  # 30.06 23:59 (+3) < de_la
        self.assertEqual(self.ruleaza(de_la="2026-07-01"), 0)
        self.assertTrue(os.path.isfile(os.path.join(self.dest, "2026-12-23", "imagini", "iarna.jpg")))
        self.assertTrue(os.path.isfile(os.path.join(self.dest, "2026-07-02", "imagini", "vara.jpg")))
        self.assertEqual(len(self.fisiere_manifest()), 2)


# ----------------------------------------------------------------------------------------------------------------------- nume
class TestNume(Baza):
    def test_citare_shell_corecta(self):
        for s in ["a b", "it's", "$(rm -rf /)", "`id`", "a;b", "a\nb", "\\", "''", "'", "a\"b", "*", "~x", "-rf", "", "ă î ș ț 😀"]:
            self.assertEqual(shlex.split("x " + tc.citeaza_sh(s), posix=True), ["x", s], repr(s))
        with self.assertRaises(ValueError): tc.citeaza_sh("a\x00b")

    def test_nume_sigur_windows(self):
        cazuri = {"a:b?.jpg": "a_b_.jpg", "x<>|\"*.pdf": "x_____.pdf", "CON": "_CON", "con.txt": "_con.txt", "NUL .txt": "_NUL .txt",
                  "COM1.jpg": "_COM1.jpg", "LPT9": "_LPT9", "COM\u00b9.x": "_COM\u00b9.x", "COM10.jpg": "COM10.jpg", "x.": "x", "x . ": "x",
                  "..": "_", ".": "_", "": "_", "a\tb\nc": "a_b_c", "a/..\\b": "a_.._b", "CONSOLE.txt": "CONSOLE.txt", "conin$": "_conin$"}
        for intrare, asteptat in cazuri.items(): self.assertEqual(cm.nume_sigur(intrare), asteptat, repr(intrare))

    def test_nume_periculoase_copiate_intact(self):
        nume = ["it's $(rm -rf x).jpg", "a`id`;b.jpg", "linie\nnoua.jpg", "CON.jpg", "a:b?.jpg", "punct.", "ăîșț 😀.jpg", "-rf.jpg"]
        self.telefon([F(f"WhatsApp Images/{n}", f"c{i}") for i, n in enumerate(nume)])
        self.assertEqual(self.ruleaza(), 0)
        locale = {r["sursa"].rsplit("/", 1)[1]: r["cale_locala"] for r in self.fisiere_manifest()}
        asteptat = {"it's $(rm -rf x).jpg": "it's $(rm -rf x).jpg", "a`id`;b.jpg": "a`id`;b.jpg", "linie\nnoua.jpg": "linie_noua.jpg",
                    "CON.jpg": "_CON.jpg", "a:b?.jpg": "a_b_.jpg", "punct.": "punct", "ăîșț 😀.jpg": "ăîșț 😀.jpg", "-rf.jpg": "-rf.jpg"}
        dosar = os.path.join(self.dest, "2026-12-20", "imagini")
        self.assertEqual(locale, {k: os.path.join(dosar, v) for k, v in asteptat.items()})
        for i, n in enumerate(nume): self.assertEqual(self.citeste(locale[n]), f"c{i}".encode())

    def test_cale_peste_260_scurtata_cu_extensia_pastrata(self):
        dest = os.path.join(self.dir, *(["d" * 40] * 4))
        os.makedirs(dest)
        lung = "n" * 120 + ".jpg"
        self.telefon([F(f"WhatsApp Images/{lung}", "L1"), F(f"WhatsApp Images/{'n' * 120}.jpeg", "L2")])
        self.assertEqual(self.ruleaza(dest=dest), 0)
        for r in self.fisiere_manifest(dest):
            self.assertLessEqual(len(r["cale_locala"].encode("utf-16-le")) // 2, 259)
            self.assertTrue(os.path.basename(r["cale_locala"]).startswith("nnnn"))
            self.assertTrue(r["cale_locala"].endswith((".jpg", ".jpeg")))
            self.assertTrue(os.path.isfile(r["cale_locala"]))

    def test_coliziune_sufix_sha8(self):
        self.telefon([F("WhatsApp Voice Notes/202651/PTT-1.opus", "unu", T0), F("WhatsApp Voice Notes/202652/PTT-1.opus", "doi", T0 + 60),
                      F("WhatsApp Images/A.jpg", "mare", T0), F("WhatsApp Images/a.jpg", "mica", T0 + 1)])
        self.assertEqual(self.ruleaza(), 0)
        loc = {r["sursa"][len(M) + 1:]: os.path.basename(r["cale_locala"]) for r in self.fisiere_manifest()}
        self.assertEqual(loc["WhatsApp Voice Notes/202651/PTT-1.opus"], "PTT-1.opus")
        self.assertEqual(loc["WhatsApp Voice Notes/202652/PTT-1.opus"], f"PTT-1_{sha(b'doi')[:8]}.opus")
        self.assertEqual(loc["WhatsApp Images/A.jpg"], "A.jpg")
        self.assertEqual(loc["WhatsApp Images/a.jpg"], f"a_{sha(b'mica')[:8]}.jpg")   # NTFS nu deosebeste majusculele
        self.assertEqual(self.citeste(os.path.join(self.dest, "2026-12-20", "imagini", "A.jpg")), b"mare")

    def test_nume_ne_utf8_eroare_partiala_restul_copiat(self):
        rau = (M + "/WhatsApp Images/").encode() + b"\xff\xfe.jpg"
        self.telefon([{"cale_hex": rau.hex(), "continut": "z", "mtime": T0}, F("WhatsApp Images/bun.jpg", "b")])
        self.assertEqual(self.ruleaza(), cm.COD_PARTIAL)
        self.assertEqual([r["sursa"].rsplit("/", 1)[1] for r in self.fisiere_manifest()], ["bun.jpg"])


# ----------------------------------------------------------------------------------------------------------------------- manifest si verificare
class TestManifest(Baza):
    def test_campuri_si_a_doua_rulare_sare(self):
        self.telefon([F("WhatsApp Documents/d.pdf", "continut")])
        self.assertEqual(self.ruleaza(), 0)
        (r,) = self.fisiere_manifest()
        self.assertEqual(r["sursa"], f"{M}/WhatsApp Documents/d.pdf")
        self.assertEqual((r["tip"], r["marime"], r["mtime"], r["sha256"]), ("documente", 8, T0, sha(b"continut")))
        self.assertEqual(r["cale_locala"], os.path.join(self.dest, "2026-12-20", "documente", "d.pdf"))
        self.assertRegex(r["copiat_la"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+0[23]:00$")
        self.assertEqual((r["conversatie"], r["legare"]), (None, "necunoscuta"))
        n = len(self.manifest())
        os.remove(self.jurnal)
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertEqual(len(self.manifest()), n)
        self.assertFalse([a for a in self.apeluri() if a[0] == "pull" or "sha256sum" in a[-1]])

    def test_fisier_modificat_pe_telefon_recopiat(self):
        self.telefon([F("WhatsApp Documents/d.pdf", "v1", T0)])
        self.assertEqual(self.ruleaza(), 0)
        self.telefon([F("WhatsApp Documents/d.pdf", "v2", T0 + 30)])
        self.assertEqual(self.ruleaza(de_la=None), 0)
        rs = self.fisiere_manifest()
        self.assertEqual([r["sha256"] for r in rs], [sha(b"v1"), sha(b"v2")])
        self.assertEqual(os.path.basename(rs[1]["cale_locala"]), f"d_{sha(b'v2')[:8]}.pdf")

    def test_append_only(self):
        self.telefon([F("WhatsApp Documents/a.pdf", "a")])
        self.assertEqual(self.ruleaza(), 0)
        p = os.path.join(self.dest, cm.MANIFEST)
        inainte = self.citeste(p)
        self.telefon([F("WhatsApp Documents/a.pdf", "a"), F("WhatsApp Documents/b.pdf", "b")])
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertTrue(self.citeste(p).startswith(inainte))

    def test_transfer_corupt_nu_intra_in_manifest(self):
        c = f"{M}/WhatsApp Video/v.mp4"
        self.telefon([F("WhatsApp Video/v.mp4", "video123")], efecte={"pull_corupt": [c]})
        self.assertEqual(self.ruleaza(), 0)
        self.assertEqual(self.fisiere_manifest(), [])
        self.assertFalse(os.path.exists(os.path.join(self.dest, "2026-12-20", "video", "v.mp4")))
        self.assertFalse(os.path.exists(os.path.join(self.dest, cm.PARTI)))
        self.assertTrue(any("reluat_data_viitoare" in o for o in self.iesire))

    def test_schimbat_in_timpul_copierii_reluat_la_rularea_urmatoare(self):
        c = f"{M}/WhatsApp Video/v.mp4"
        self.telefon([F("WhatsApp Video/v.mp4", "abc")], efecte={"pull_schimba": [c]})
        self.assertEqual(self.ruleaza(), 0)
        self.assertEqual(self.fisiere_manifest(), [])
        s = self.spec_curent(); s["efecte"] = {}
        with open(self.spec, "w", encoding="utf-8") as f: json.dump(s, f)
        self.assertEqual(self.ruleaza(de_la=None), 0)
        (r,) = self.fisiere_manifest()
        self.assertEqual((r["sha256"], r["mtime"]), (sha(b"abc+"), T0 + 7))

    def test_rand_incomplet_la_final(self):
        os.makedirs(self.dest)
        p = os.path.join(self.dest, cm.MANIFEST)
        sursa_a = f"{M}/WhatsApp Documents/a.pdf"
        bun = {"rand": "fisier", "sursa": sursa_a, "marime": 1, "mtime": T0, "mtime_ns": 0, "ctime": T0, "ctime_ns": 0, "sha256": sha(b"a"), "tip": "documente",
               "inode": int(sha(sursa_a.encode())[:8], 16) | 1}                    # identitatea pe care o raporteaza telefonul fals
        with open(p, "wb") as f:
            f.write((json.dumps({"rand": "pornire", "de_la": "2026-12-01"}) + "\n" + json.dumps(bun) + "\n").encode() + b'{"rand": "fisier", "sur')
        self.telefon([F("WhatsApp Documents/a.pdf", "a"), F("WhatsApp Documents/b.pdf", "b")])
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertTrue(any("incomplet" in o.get("avertisment", "") for o in self.iesire))
        self.assertEqual([r["sursa"].rsplit("/", 1)[1] for r in self.fisiere_manifest()], ["a.pdf", "b.pdf"])   # a.pdf NU recopiat
        with open(p, "rb") as f: linii = f.read().split(b"\n")
        json.loads(linii[-2])   # ultimul rand adaugat e intreg, nu lipit de cel taiat

    def test_manifest_cu_cheia_veche_nevalid_dar_spus(self):
        os.makedirs(self.dest)
        vechi = {"rand": "fisier", "sursa": f"{M}/WhatsApp Documents/a.pdf", "marime": 1, "mtime": T0, "sha256": sha(b"a"), "tip": "documente"}
        with open(os.path.join(self.dest, cm.MANIFEST), "w", encoding="utf-8") as f:
            f.write(json.dumps({"rand": "pornire", "de_la": "2026-12-01"}) + "\n" + json.dumps(vechi) + "\n")
        self.telefon([F("WhatsApp Documents/a.pdf", "a")])
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertTrue(any("rand 2 din manifest nevalid" in o.get("avertisment", "") for o in self.iesire))
        self.assertEqual(self.fisiere_manifest()[-1]["plasare"], "nou")

    def test_rulare_intrerupta_dupa_redenumire_refoloseste_fisierul(self):
        d = os.path.join(self.dest, "2026-12-20", "imagini")
        os.makedirs(d)
        with open(os.path.join(d, "x.jpg"), "wb") as f: f.write(b"same")
        self.telefon([F("WhatsApp Images/x.jpg", "same")])
        self.assertEqual(self.ruleaza(), 0)
        (r,) = self.fisiere_manifest()
        self.assertEqual((r["cale_locala"], r["plasare"]), (os.path.join(d, "x.jpg"), "exista_identic"))
        self.assertEqual(sorted(os.listdir(d)), ["x.jpg"])


# ----------------------------------------------------------------------------------------------------------------------- rulare
class TestRulare(Baza):
    def test_o_singura_instanta(self):
        os.makedirs(self.dest)
        self.telefon([F("WhatsApp Images/a.jpg")])
        with tc.Lacat(os.path.join(self.dest, cm.LACAT)):
            self.assertEqual(self.ruleaza(), cm.COD_OCUPAT)
        self.assertEqual(self.apeluri(), [])
        self.assertEqual(self.ruleaza(), 0)

    def test_telefon_absent(self):
        for stare in ("unauthorized", "offline", "no device"):
            self.telefon([F("WhatsApp Images/a.jpg")], stare=stare)
            self.assertEqual(self.ruleaza(), cm.COD_TELEFON_ABSENT, stare)
        self.assertTrue(all(a == ["get-state"] for a in self.apeluri()))

    def test_adb_lipsa_telefon_absent(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            cod = cm.ruleaza(["--adb", os.path.join(self.dir, "nu_exista_adb.exe"), "--dest", self.dest, "--de-la", "2026-12-01"])
        self.assertEqual(cod, cm.COD_TELEFON_ABSENT)

    def test_timeout_pe_apel(self):
        self.telefon([F("WhatsApp Video/lent.mp4", "x"), F("WhatsApp Images/b.jpg", "b")], efecte={"pull_dormi": 8})
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            cod = cm.ruleaza(["--adb", ADB_FALS, "--dest", self.dest, "--de-la", "2026-12-01", "--timeout-adb", "2"])
        self.assertEqual(cod, cm.COD_PARTIAL)
        self.assertEqual(self.fisiere_manifest(), [])
        self.assertFalse(os.path.exists(os.path.join(self.dest, cm.PARTI)))

    def test_eroare_partiala(self):
        c = f"{M}/WhatsApp Images/rau.jpg"
        self.telefon([F("WhatsApp Images/rau.jpg", "r"), F("WhatsApp Images/bun.jpg", "b")], efecte={"sha_esueaza": [c]})
        self.assertEqual(self.ruleaza(), cm.COD_PARTIAL)
        self.assertEqual([r["sursa"] for r in self.fisiere_manifest()], [f"{M}/WhatsApp Images/bun.jpg"])

    def test_listare_esuata_eroare_partiala(self):
        self.telefon([F("WhatsApp Images/a.jpg")], efecte={"find_rc": 2})
        self.assertEqual(self.ruleaza(), cm.COD_PARTIAL)

    def test_stat_pe_lot_esuat_cade_pe_rand(self):
        self.telefon([F("WhatsApp Images/a.jpg", "a"), F("WhatsApp Images/b.jpg", "b")], efecte={"stat_lot_rc": 1})
        self.assertEqual(self.ruleaza(), 0)
        self.assertEqual(len(self.fisiere_manifest()), 2)

    def test_limita_pe_rulare(self):
        k = 600 * 1024
        self.telefon([F("WhatsApp Video/1.mp4", {"repeta": "a", "ori": k}, T0), F("WhatsApp Video/2.mp4", {"repeta": "b", "ori": k}, T0 + 1),
                      F("WhatsApp Video/3.mp4", {"repeta": "c", "ori": k}, T0 + 2)])
        self.assertEqual(self.ruleaza("--limita-mb", "1"), cm.COD_LIMITA)
        self.assertEqual([r["sursa"][-5:] for r in self.fisiere_manifest()], ["1.mp4"])
        self.assertEqual(self.ruleaza("--limita-mb", "1", de_la=None), cm.COD_LIMITA)
        self.assertEqual(self.ruleaza("--limita-mb", "1", de_la=None), 0)
        self.assertEqual([r["sursa"][-5:] for r in self.fisiere_manifest()], ["1.mp4", "2.mp4", "3.mp4"])

    def test_fisier_peste_limita_sarit_restul_copiat(self):
        self.telefon([F("WhatsApp Video/mare.mp4", {"repeta": "m", "ori": 2 * 1024 * 1024}, T0), F("WhatsApp Images/mic.jpg", "m", T0 + 1)])
        self.assertEqual(self.ruleaza("--limita-mb", "1"), cm.COD_LIMITA)
        self.assertEqual([r["sursa"][-7:] for r in self.fisiere_manifest()], ["mic.jpg"])

    def test_eroare_are_prioritate_fata_de_limita(self):
        c = f"{M}/WhatsApp Images/rau.jpg"
        self.telefon([F("WhatsApp Images/rau.jpg", "r", T0), F("WhatsApp Video/mare.mp4", {"repeta": "m", "ori": 2 * 1024 * 1024}, T0 + 1)],
                     efecte={"sha_esueaza": [c]})
        self.assertEqual(self.ruleaza("--limita-mb", "1"), cm.COD_PARTIAL)

    def test_prima_rulare_cere_de_la(self):
        self.telefon([F("WhatsApp Images/a.jpg")])
        self.assertEqual(self.ruleaza(de_la=None), cm.COD_ARGUMENTE)
        self.assertEqual(self.apeluri(), [])
        self.assertEqual(self.ruleaza(de_la="20261201"), cm.COD_ARGUMENTE)
        self.assertEqual(self.ruleaza(de_la="2026-02-30"), cm.COD_ARGUMENTE)

    def test_de_la_retinut_din_manifest(self):
        self.telefon([F("WhatsApp Images/nou.jpg", "n", ts(2026, 12, 10, 10))])
        self.assertEqual(self.ruleaza(de_la="2026-12-05"), 0)
        self.telefon([F("WhatsApp Images/nou.jpg", "n", ts(2026, 12, 10, 10)), F("WhatsApp Images/vechi.jpg", "v", ts(2026, 12, 1, 10)),
                      F("WhatsApp Images/nou2.jpg", "n2", ts(2026, 12, 11, 10))])
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertEqual(sorted(r["sursa"].rsplit("/", 1)[1] for r in self.fisiere_manifest()), ["nou.jpg", "nou2.jpg"])

    def test_proba_nu_scrie_nimic(self):
        self.telefon([F("WhatsApp Images/a.jpg", "a"), F("WhatsApp Video/b.mp4", "b")])
        self.assertEqual(self.ruleaza("--proba"), 0)
        self.assertFalse(os.path.exists(self.dest))
        self.assertEqual(sorted(o["ar_copia"].rsplit("/", 1)[1] for o in self.iesire if "ar_copia" in o), ["a.jpg", "b.mp4"])
        self.assertFalse([a for a in self.apeluri() if a[0] == "pull"])
        # si cu destinatia existenta: niciun octet schimbat
        self.assertEqual(self.ruleaza(), 0)
        self.telefon([F("WhatsApp Images/a.jpg", "a"), F("WhatsApp Video/b.mp4", "b"), F("WhatsApp Images/c.jpg", "c")])
        inainte = self._instantaneu()
        self.assertEqual(self.ruleaza("--proba", de_la=None), 0)
        self.assertEqual(self._instantaneu(), inainte)
        self.assertEqual([o["ar_copia"].rsplit("/", 1)[1] for o in self.iesire if "ar_copia" in o], ["c.jpg"])

    def _instantaneu(self):
        rez = {}
        for r, ds, fs in os.walk(self.dest):
            for d in ds: rez[os.path.join(r, d)] = "dir"
            for f in fs: rez[os.path.join(r, f)] = self.citeste(os.path.join(r, f))
        return rez


# ----------------------------------------------------------------------------------------------------------------------- identitate (P1 r1)
T_VECHI = ts(2020, 6, 1, 10, 0)   # mult mai vechi decat orice fereastra de reverificare
D = "WhatsApp Documents/d.pdf"


class TestIdentitate(Baza):
    """Fisier inlocuit pe telefon cu alt continut, de aceeasi marime si cu acelasi mtime: NU e sarit tacit."""

    def shauri(self):
        return [r["sha256"] for r in self.fisiere_manifest()]

    def apeluri_sha_pull(self):
        return [a for a in self.apeluri() if a[0] == "pull" or "sha256sum" in a[-1]]

    def test_stat_identitate_parsata(self):
        Z = "2026-12-20 10:00:01.752896175 +0200"                                         # forma masurata pe telefonul real (23.12.2026)
        self.assertEqual(cm._stat_linie(f"5 1766 1767 42 2026-12-20 10:00:00.123 +0000|{Z}"), (5, 1766, 123000000, 1767, 752896175, 42))
        self.assertEqual(cm._stat_linie("5 1766 1767 42 2026-12-20 10:00:00.000000001 +0200|2026-12-20 10:00:01.5"), (5, 1766, 1, 1767, 500000000, 42))
        self.assertEqual(cm._stat_linie(f"5 1766 1767 42 2026-12-20 10:00:00 +0000|{Z}"), (5, 1766, None, 1767, 752896175, 42))
        self.assertEqual(cm._stat_linie("5 1766 1767 42 2026-12-20 10:00:00.5|2026-12-20 10:00:01 +0000"), (5, 1766, 500000000, 1767, None, 42))
        for rau in ("5 1766", "5 1766 1767 42", "5 1766 1767 42 ieri", f"-5 1766 1767 42 2026-12-20 10:00:00 +0000|{Z}",
                    "5 1766 1767 42 2026-12-20 10:00:00 +0000",                                # fara ctime lizibil (formatul vechi)
                    f"5 1766 1767 42 2026-12-20 10:00:00.1234567890 +0000|{Z}", f"5 1766 1767 42 2026-12-20 10:00:00 +0000|{Z} x",
                    "5 1766 1767 42 2026-12-20 10:00:00 +0000|2026-12-20 10:00:01.1234567890 +0000"):
            self.assertIsNone(cm._stat_linie(rau), rau)
        self.assertTrue(cm.identitate_completa((5, 1, 0, 1, 0, 1)))
        for slab in ((5, 1, None, 1, 0, 1), (5, 1, 0, 1, None, 1), (5, 1, 0, 0, 0, 1), (5, 1, 0, 1, 0, 0)):
            self.assertFalse(cm.identitate_completa(slab), slab)

    def test_inlocuit_aceeasi_secunda_alt_ctime_ns_recopiat(self):
        # Jakarinos r2: acelasi inode, ctime in aceeasi secunda, aceeasi marime, mtime (si nanosecundele lui) restabilit; difera doar nanosecundele ctime
        self.telefon([dict(F(D, "AAAA", T_VECHI), ctime=T_VECHI + 60, ctime_ns=711000000, inode=4242)])
        self.assertEqual(self.ruleaza(de_la="2020-01-01"), 0)
        os.remove(self.jurnal)
        self.telefon([dict(F(D, "BBBB", T_VECHI), ctime=T_VECHI + 60, ctime_ns=752896175, inode=4242)])
        self.assertEqual(self.ruleaza(de_la=None, reverifica="0"), 0)
        self.assertEqual(self.shauri(), [sha(b"AAAA"), sha(b"BBBB")])
        self.assertEqual(self.fisiere_manifest()[1]["ctime_ns"], 752896175)
        self.assertEqual(self.citeste(self.fisiere_manifest()[1]["cale_locala"]), b"BBBB")

    def test_neschimbat_cu_ctime_ns_sarit_fara_sha(self):
        self.telefon([dict(F(D, "AAAA", T_VECHI), ctime=T_VECHI + 60, ctime_ns=711000000, inode=4242)])
        self.assertEqual(self.ruleaza(de_la="2020-01-01"), 0)
        os.remove(self.jurnal)
        self.assertEqual(self.ruleaza(de_la=None, reverifica="0"), 0)
        self.assertEqual(self.apeluri_sha_pull(), [])
        self.assertEqual(len(self.fisiere_manifest()), 1)

    def test_inlocuit_alt_ctime_recopiat(self):
        self.telefon([F(D, "AAAA", T_VECHI)])
        self.assertEqual(self.ruleaza(de_la="2020-01-01"), 0)
        self.telefon([dict(F(D, "BBBB", T_VECHI), ctime=T_VECHI + 900)])                  # aceeasi marime, acelasi mtime (si nanosecunde), alt ctime
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertEqual(self.shauri(), [sha(b"AAAA"), sha(b"BBBB")])
        self.assertEqual(self.citeste(self.fisiere_manifest()[1]["cale_locala"]), b"BBBB")

    def test_inlocuit_alt_inode_recopiat(self):
        self.telefon([F(D, "AAAA", T_VECHI)])
        self.assertEqual(self.ruleaza(de_la="2020-01-01"), 0)
        self.telefon([dict(F(D, "BBBB", T_VECHI), inode=777)])
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertEqual(self.shauri(), [sha(b"AAAA"), sha(b"BBBB")])

    def test_inlocuit_alte_nanosecunde_recopiat(self):
        self.telefon([F(D, "AAAA", T_VECHI)])
        self.assertEqual(self.ruleaza(de_la="2020-01-01"), 0)
        self.telefon([dict(F(D, "BBBB", T_VECHI), mtime_ns=5)])
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertEqual(self.shauri(), [sha(b"AAAA"), sha(b"BBBB")])

    def test_identitate_identica_recent_prins_prin_sha(self):
        self.telefon([F(D, "AAAA", T0)])
        self.assertEqual(self.ruleaza(reverifica="3650"), 0)
        self.telefon([F(D, "BBBB", T0)])                                                  # TOATA identitatea din stat e aceeasi
        self.assertEqual(self.ruleaza(de_la=None, reverifica="3650"), 0)
        self.assertEqual(self.shauri(), [sha(b"AAAA"), sha(b"BBBB")])
        self.assertTrue(self.fisiere_manifest()[1]["reverificat"])
        self.assertTrue(any("alt continut" in o.get("avertisment", "") for o in self.iesire))

    def test_recent_neschimbat_reverificat_fara_copiere(self):
        self.telefon([F(D, "AAAA", T0)])
        self.assertEqual(self.ruleaza(reverifica="3650"), 0)
        os.remove(self.jurnal)
        self.assertEqual(self.ruleaza(de_la=None, reverifica="3650"), 0)
        self.assertEqual(len(self.fisiere_manifest()), 1)
        self.assertEqual([a[0] for a in self.apeluri_sha_pull()], ["shell"])               # doar sha256sum, fara pull
        (rez,) = [o["rezumat"] for o in self.iesire if "rezumat" in o]
        self.assertEqual(rez["reverificate_neschimbate"], 1)

    def test_vechi_identitate_completa_sarit_fara_sha_limita_documentata(self):
        self.telefon([F(D, "AAAA", T_VECHI)])
        self.assertEqual(self.ruleaza(de_la="2020-01-01"), 0)
        os.remove(self.jurnal)
        self.telefon([F(D, "BBBB", T_VECHI)])                                             # identitate identica, mai vechi de N zile: limita din README
        self.assertEqual(self.ruleaza(de_la=None, reverifica="7"), 0)
        self.assertEqual(self.apeluri_sha_pull(), [])
        self.assertEqual(self.shauri(), [sha(b"AAAA")])

    def _incompleta(self, spec_fis, spec_tel):
        self.telefon([dict(F(D, "AAAA", T_VECHI), **spec_fis)], **spec_tel)
        self.assertEqual(self.ruleaza(de_la="2020-01-01"), 0)
        os.remove(self.jurnal)
        self.assertEqual(self.ruleaza(de_la=None), 0)                                     # neschimbat: sha256sum, fara pull, fara rand nou
        self.assertEqual([a[0] for a in self.apeluri_sha_pull()], ["shell"])
        self.assertEqual(len(self.fisiere_manifest()), 1)
        self.telefon([dict(F(D, "BBBB", T_VECHI), **spec_fis)], **spec_tel)               # inlocuit, aceeasi identitate (incompleta), vechi
        self.assertEqual(self.ruleaza(de_la=None), 0)
        self.assertEqual(self.shauri(), [sha(b"AAAA"), sha(b"BBBB")])

    def test_identitate_fara_nanosecunde_mereu_reverificata(self):
        self._incompleta({}, {"stat_fara_ns": True})

    def test_identitate_ctime_fara_nanosecunde_mereu_reverificata(self):
        self._incompleta({}, {"stat_fara_ns_ctime": True})

    def test_identitate_inode_0_mereu_reverificata(self):
        self._incompleta({"inode": 0}, {})

    def test_identitate_ctime_0_mereu_reverificata(self):
        self._incompleta({"ctime": 0}, {})


# ----------------------------------------------------------------------------------------------------------------------- destinatia reala (P2 r1)
class TestDestinatie(Baza):
    def afara(self):
        return os.path.join(self.dir, "afara")

    def test_junction_la_zi(self):
        os.makedirs(self.dest)
        self.legatura(self.afara(), os.path.join(self.dest, "2026-12-20"))
        self.telefon([F("WhatsApp Images/a.jpg", "a"), F("WhatsApp Documents/b.pdf", "b", T0 + 86400)])
        self.assertEqual(self.ruleaza(), cm.COD_PARTIAL)
        self.assertEqual(os.listdir(self.afara()), [])                                   # nimic creat dincolo (nici dosarul „imagini”)
        self.assertEqual([r["sursa"].rsplit("/", 1)[1] for r in self.fisiere_manifest()], ["b.pdf"])
        self.assertTrue(any("radacinii" in o.get("eroare", "") for o in self.iesire))

    def test_junction_la_tip(self):
        os.makedirs(os.path.join(self.dest, "2026-12-20"))
        self.legatura(self.afara(), os.path.join(self.dest, "2026-12-20", "imagini"))
        self.telefon([F("WhatsApp Images/a.jpg", "a")])
        self.assertEqual(self.ruleaza(), cm.COD_PARTIAL)
        self.assertEqual(os.listdir(self.afara()), [])
        self.assertEqual(self.fisiere_manifest(), [])

    def test_dosar_inlocuit_cu_junction_inainte_de_redenumire(self):
        orig, afara, schimbate = cm.dosar_sigur, self.afara(), []

        def schimba(rad, rad_real, *niv):                                                # dupa verificarea de la creare, inainte de redenumire
            d = orig(rad, rad_real, *niv)
            if niv != (cm.PARTI,):        # doar <zi>\<tip> al fisierului: .parti ramane dosar real (r4: altfel refuzul venea din poarta .parti, nu din plaseaza)
                os.rmdir(d); self.legatura(afara, d); schimbate.append(niv)
            return d
        cm.dosar_sigur = schimba
        try:
            self.telefon([F("WhatsApp Images/a.jpg", "a")])
            cod = self.ruleaza()
        finally:
            cm.dosar_sigur = orig
        self.assertEqual(schimbate, [("2026-12-20", "imagini")])                         # schimbarea chiar s-a facut, intre creare si redenumire
        self.assertEqual(cod, cm.COD_PARTIAL)
        self.assertEqual(os.listdir(afara), [])                                          # nimic in afara radacinii
        self.assertEqual(self.fisiere_manifest(), [])                                    # nimic in manifest
        self.assertTrue(any("radacinii" in o.get("eroare", "") for o in self.iesire))
        self.assertEqual(os.listdir(os.path.join(self.dest, cm.PARTI)) if os.path.isdir(os.path.join(self.dest, cm.PARTI)) else [], [])

    def test_parti_junction_refuzat_inainte_de_orice(self):
        os.makedirs(self.dest)
        self.legatura(self.afara(), os.path.join(self.dest, cm.PARTI))
        with open(os.path.join(self.afara(), "nu_se_atinge.txt"), "wb") as f: f.write(b"x")
        self.telefon([F("WhatsApp Images/a.jpg", "a")])
        self.assertEqual(self.ruleaza(), cm.COD_ARGUMENTE)
        self.assertEqual(os.listdir(self.afara()), ["nu_se_atinge.txt"])
        self.assertEqual(self.apeluri(), [])

    def test_sub_radacina(self):
        rad = os.path.realpath(self.dir)
        self.assertTrue(cm.sub_radacina(rad, os.path.join(self.dir, "a", "b")))
        self.assertFalse(cm.sub_radacina(rad, self.dir))
        self.assertFalse(cm.sub_radacina(rad, os.path.join(self.dir, "..", "x")))
        self.assertFalse(cm.sub_radacina(rad, self.dir + "x"))                            # prefix de text, alt dosar


# ----------------------------------------------------------------------------------------------------------------------- fisiere disparute (P2 r1)
class TestDisparute(Baza):
    def test_disparut_intre_listare_si_stat(self):
        c = f"{M}/WhatsApp Images/dus.jpg"
        self.telefon([F("WhatsApp Images/dus.jpg", "d"), F("WhatsApp Images/ok.jpg", "o")], efecte={"dispare_la_stat": [c]})
        self.assertEqual(self.ruleaza(), cm.COD_PARTIAL)
        self.assertEqual([r["sursa"].rsplit("/", 1)[1] for r in self.fisiere_manifest()], ["ok.jpg"])
        self.assertTrue(any(o.get("sursa") == c and "disparut" in o.get("eroare", "") for o in self.iesire))
        (rez,) = [o["rezumat"] for o in self.iesire if "rezumat" in o]
        self.assertEqual((rez["disparute"], rez["erori"]), (1, 1))

    def test_disparut_in_timpul_copierii(self):
        c = f"{M}/WhatsApp Video/v.mp4"
        self.telefon([F("WhatsApp Video/v.mp4", "vvv")], efecte={"dispare_dupa_pull": [c]})
        self.assertEqual(self.ruleaza(), cm.COD_PARTIAL)
        self.assertEqual(self.fisiere_manifest(), [])
        self.assertFalse(os.path.exists(os.path.join(self.dest, "2026-12-20", "video", "v.mp4")))
        self.assertTrue(any("disparut" in o.get("eroare", "") for o in self.iesire))


# ----------------------------------------------------------------------------------------------------------------------- legare
class TestLeaga(Baza):
    def scrie_arhiva(self, randuri):
        p = os.path.join(self.dir, "arhiva.jsonl")
        with open(p, "w", encoding="utf-8") as f:
            for r in randuri: f.write((r if isinstance(r, str) else json.dumps(r)) + "\n")
        return p

    def test_doar_pe_sha_identic(self):
        arh = self.scrie_arhiva([{"sha256": sha(b"A"), "conversatie": "Grup 1"}, {"sha256": sha(b"B"), "conversatie": "Grup 1"},
                                 {"sha256": sha(b"B"), "conversatie": "Grup 2"}, {"sha256": sha(b"C") , "conversatie": "Grup 3", "nume": "c.jpg"},
                                 {"nume": "d.jpg", "ora": "2026-12-20T12:00:00+02:00", "conversatie": "Grup 4"}, "nu e json"])
        self.telefon([F("WhatsApp Images/a.jpg", "A"), F("WhatsApp Images/b.jpg", "B"), F("WhatsApp Images/c.jpg", "C2"),
                      F("WhatsApp Images/d.jpg", "D")])
        self.assertEqual(self.ruleaza("--leaga", arh), 0)
        leg = {r["sursa"].rsplit("/", 1)[1]: (r["conversatie"], r["legare"]) for r in self.fisiere_manifest()}
        self.assertEqual(leg, {"a.jpg": ("Grup 1", "sha256"), "b.jpg": (None, "necunoscuta_ambigua"), "c.jpg": (None, "necunoscuta"),
                               "d.jpg": (None, "necunoscuta")})
        self.assertTrue(any("2 randuri nevalide" in o.get("avertisment", "") for o in self.iesire))

    def test_arhiva_lipsa_refuz(self):
        self.telefon([F("WhatsApp Images/a.jpg")])
        self.assertEqual(self.ruleaza("--leaga", os.path.join(self.dir, "lipsa.jsonl")), cm.COD_ARGUMENTE)
        self.assertEqual(self.apeluri(), [])


if __name__ == "__main__":
    unittest.main()
