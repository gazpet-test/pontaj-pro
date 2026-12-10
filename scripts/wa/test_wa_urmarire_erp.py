# Teste pentru urmarirea din ERP (wa_urmarire_erp.py, 20270216a; fara BD, fara WhatsApp): configurarea stricta, linia de baza la prima pornire, mesajele
# noi pe fire (mapare + contact nemapat), deduplicarea pe id (si cu fereastra suprapusa / commit intarziat), autorii ignorati, paginarea keyset, formatul
# liniilor (contractul poll_fire_v2.sh), contextul, oprirea de noapte, re-armarea, erorile de BD (5 la rand = iesire), reperul atomic si cel stricat.
#   python -m unittest discover -s scripts/wa -p "test_*.py"
import datetime, json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wa_jurnal as J
import wa_urmarire_erp as U

UTC = datetime.timezone.utc
ZI = datetime.datetime(2026, 12, 10, 9, 0, tzinfo=UTC)               # 11:00 ora Romaniei
CFG = {"fire": [{"cheie": "paza", "contact_id": 12, "cont": "asistent"}, {"cheie": "titi", "contact_id": 3, "cont": "asistent"}],
       "autori_ignorati": ["Owner Firma"], "context": 3, "tick_s": 180}


def mesaj(i, contact=12, autor="Ion Pop", text=None, tip="text", grup=True, colectat=None, **extra):
    m = {"id": i, "contact_id": contact, "cont": "asistent", "tip_contact": "grup" if grup else "persoana", "eticheta_wa": "Grup X" if grup else "Titi",
         "fir_id": None, "tip": tip, "ora_mesaj": "2026-12-10T08:%02d:00+00:00" % (i % 60), "colectat_la": J.iso(colectat or ZI - datetime.timedelta(minutes=1)),
         "text": text if text is not None else f"mesaj {i}", "atasament_ref": None, "autor_nume": autor if grup else None, "autor_numar": None, "sters_la": None}
    m.update(extra); return m


class _Bucla(Exception):
    pass


class BazaFalsa:
    """wa.cit_mesaje_noi: mesajele cu colectat_la >= din si id > dupa, paginate; wa.cit_context: lista pregatita. esec = exceptii pe rand."""
    def __init__(self, mesaje=(), acum=ZI, context=None, esecuri=0, raspuns=None):
        self.mesaje = list(mesaje); self.acum = acum; self.context = context; self.esecuri = esecuri; self.apeluri = []; self.raspuns = raspuns
    def apel(self, functie, arg):
        self.apeluri.append((functie, arg))
        if len(self.apeluri) > 5000: raise _Bucla()             # paginare fara capat = verificare picata, nu test blocat
        if self.esecuri: self.esecuri -= 1; raise J.EroareBaza("BD: OperationalError: conexiune")
        if self.raspuns is not None: return self.raspuns
        if functie == "wa.cit_mesaje_noi":
            din, dupa, lim = arg[0][0], arg[1][0], arg[2][0]
            sel = sorted([m for m in self.mesaje if datetime.datetime.fromisoformat(m["colectat_la"].replace("Z", "+00:00")) >= din and m["id"] > dupa], key=lambda m: m["id"])
            return {"ok": True, "mesaje": sel[:lim], "numar": len(sel[:lim]), "mai_multe": len(sel) > lim, "acum": J.iso(self.acum)}
        if functie == "wa.cit_context":
            return {"ok": True, "mesaje": self.context if self.context is not None else [{"id": 1, "directie": "trimis", "tip": "text", "ora_mesaj": "2026-12-10T07:59:00+00:00", "text": "intrebare"}]}
        raise AssertionError(functie)
    def ferestre(self): return [a[0][0] for f, a in self.apeluri if f == "wa.cit_mesaje_noi"]


class Mediu(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="wa_urm_")
        self.cfg_cale = os.path.join(self.d, "fire.json")
        with open(self.cfg_cale, "w", encoding="utf-8") as f: json.dump(CFG, f)
        self.cfg = U.citeste_config(self.cfg_cale); self.stare = os.path.join(self.d, U.FISIER_REPER); self.out = []

    def runda(self, b, acum=ZI, goleste=lambda: None, scrie=None):
        """Rezultatul rundei; o exceptie neasteptata = „EXCEPTIE” (o verificare picata, nu o eroare a testului: mutantii se numara pe asertiuni)."""
        self.out = []
        try: return U.o_runda_completa(b, self.cfg, self.stare, scrie or self.out.append, acum, goleste)
        except U.EroareConfigurare: raise
        except Exception as e: return "EXCEPTIE " + type(e).__name__

    def reper(self):
        with open(self.stare, encoding="utf-8") as f: return f.read()


class Configurare(Mediu):
    def test_forma_stricta(self):
        self.assertEqual(self.cfg["fire"], {(12, "asistent"): "paza", (3, "asistent"): "titi"}); self.assertEqual(self.cfg["autori_ignorati"], {"owner firma"})
        rele = [{"fire": "x"}, {"fire": [{"cheie": "A", "contact_id": 1}]}, {"fire": [{"cheie": "a", "contact_id": 0}]}, {"fire": [{"cheie": "a", "contact_id": True}]},
                {"fire": [{"cheie": "a", "contact_id": 1, "cont": "altul"}]}, {"fire": [{"cheie": "a", "contact_id": 1}, {"cheie": "a", "contact_id": 2}]},
                {"fire": [{"cheie": "a", "contact_id": 1}, {"cheie": "b", "contact_id": 1}]}, {"fire": [], "tick_s": 60}, {"fire": [], "context": 11},
                {"fire": [], "autori_ignorati": [""]}, {"fire": [], "alta": 1}, {"fire": [{"cheie": "a", "contact_id": 1, "x": 1}]}, []]
        for r in rele:
            with open(self.cfg_cale, "w", encoding="utf-8") as f: json.dump(r, f)
            with self.subTest(r=r), self.assertRaises(U.EroareConfigurare): U.citeste_config(self.cfg_cale)
        self.assertEqual(U.citeste_config(os.path.join(os.path.dirname(os.path.abspath(U.__file__)), "wa_urmarire_fire.exemplu.json"))["chei"], ["exemplu_persoana", "exemplu_grup"])

    def test_main_configurare(self):
        out = []
        self.assertEqual(U.main(["--config", os.path.join(self.d, "lipsa.json")], baza_factory=lambda: BazaFalsa(), scrie=out.append), 2)
        self.assertTrue(out[0].startswith("EROARE_CONFIGURARE"))
        out = []
        self.assertEqual(U.main(["--config", self.cfg_cale, "--tick", "60"], baza_factory=lambda: BazaFalsa(), scrie=out.append), 2)
        out = []
        old = os.environ.pop("WA_URMARIRE_DSN", None)
        try: self.assertEqual(U.main(["--config", self.cfg_cale], scrie=out.append), 2)
        finally:
            if old is not None: os.environ["WA_URMARIRE_DSN"] = old
        self.assertIn("WA_URMARIRE_DSN", out[0]); self.assertNotIn("WA_DB_DSN", out[0])
        out = []
        with open(os.environ.get("WA_TMP_DUMMY", os.path.join(self.d, "x")), "w") as f: f.write("")
        os.environ["WA_URMARIRE_DSN"] = "postgresql://wa_cititor:secret@h:5432/postgres"
        try: self.assertEqual(U.main(["--config", self.cfg_cale], scrie=out.append), 2)
        finally: del os.environ["WA_URMARIRE_DSN"]
        self.assertNotIn("secret", " ".join(out))


class Runde(Mediu):
    def test_linia_de_baza_apoi_doar_cele_noi(self):
        b = BazaFalsa([mesaj(1), mesaj(2, contact=3, grup=False)])
        self.assertEqual(self.runda(b), "NIMIC"); self.assertEqual(self.out, [])                  # prima pornire: nimic raportat
        st = json.load(open(self.stare, encoding="utf-8"))
        self.assertEqual(sorted(st["vazute"]), ["1", "2"]); self.assertEqual(st["fire"]["paza"]["ultim_id"], 1); self.assertEqual(st["fire"]["titi"]["ultim_id"], 2)
        self.assertEqual(b.ferestre()[0], ZI - datetime.timedelta(hours=24))
        b.mesaje += [mesaj(3, text="linia 1\nlinia 2"), mesaj(4, contact=3, grup=False), mesaj(5, contact=99, autor="Ana")]
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=3)), "NOU")
        self.assertEqual(self.out[0], "=== NOU paza (1 mesaje straine noi)")
        self.assertEqual(self.out[1], "[10:03, 10.12.2026] Ion Pop: mesaj 3".replace("mesaj 3", "linia 1 " + chr(0x23CE) + " linia 2"))
        self.assertEqual(self.out[2], "--- context:"); self.assertEqual(self.out[3], "[09:59, 10.12.2026] Tu: intrebare")
        self.assertIn("=== NOU titi (1 mesaje straine noi)", self.out); self.assertIn("[10:04, 10.12.2026] Titi: mesaj 4", self.out)
        self.assertIn("=== NOU contact_99 (1 mesaje straine noi)", self.out)                    # contactul nemapat se raporteaza oricum
        self.assertEqual(self.out[-1], "MESAJ_NOU: paza titi contact_99")
        # fereastra = ultima runda (ceasul BD) minus 15 minute
        self.assertEqual(b.ferestre()[-1], ZI - U.SUPRAPUNERE)
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=6)), "NIMIC")            # nimic nou: deduplicat

    def test_commit_intarziat_si_autori_ignorati(self):
        b = BazaFalsa([mesaj(10)])
        self.runda(b)
        b.acum = ZI + datetime.timedelta(minutes=3)
        # un id MAI MIC, colectat (inceputul tranzactiei) inainte de runda trecuta, comis dupa ea: in fereastra suprapusa, nevazut -> raportat
        b.mesaje += [mesaj(9, colectat=ZI - datetime.timedelta(minutes=5)), mesaj(11, autor="Owner Firma"), mesaj(12, autor=" owner firma ")]
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=3)), "NOU")
        self.assertEqual(self.out[0], "=== NOU paza (1 mesaje straine noi)"); self.assertIn("mesaj 9", self.out[1])
        st = json.load(open(self.stare, encoding="utf-8"))
        self.assertTrue({"9", "10", "11", "12"} <= set(st["vazute"]))                       # ignorate = vazute, nu raportate mai tarziu

    def test_paginarea(self):
        b = BazaFalsa([mesaj(i) for i in range(1, 6)])
        self.runda(b)
        b.mesaje += [mesaj(i) for i in range(100, 100 + 1200)]
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=3)), "NOU")
        self.assertEqual(self.out[0], "=== NOU paza (1200 mesaje straine noi)")
        # keyset pe id: pagina 1 = id-urile 1..5 (vazute) + 100..594, pagina 2 de la 594, pagina 3 de la 1094 (fiecare de la ultimul id citit)
        self.assertEqual([a[1][0] for f, a in b.apeluri if f == "wa.cit_mesaje_noi"][-3:], [0, 594, 1094])
        self.assertEqual([a[2][0] for f, a in b.apeluri if f == "wa.cit_mesaje_noi"][-1], 500)

    def test_peste_10000_intr_o_runda(self):
        """Jakarinos #1357 r1 P2: cu plafonul de 10.000, mesajul 10.001 ramanea necitit (fiecare runda reincepea de la 0). Acum o runda citeste PANA LA CAPAT,
        fiecare pagina de la ultimul id citit: toate cele 10.050 raportate o data, runda urmatoare = nimic."""
        b = BazaFalsa([mesaj(1)])
        self.runda(b)
        b.mesaje += [mesaj(i) for i in range(2, 2 + 10050)]; b.acum = ZI + datetime.timedelta(minutes=3)
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=3)), "NOU")
        self.assertEqual(self.out[0], "=== NOU paza (10050 mesaje straine noi)")
        noi = self.out[1:self.out.index("--- context:")]
        self.assertEqual(len(noi), 10050); self.assertTrue(noi[10000].endswith(": mesaj 10002"), noi[10000])             # al 10.001-lea mesaj nou e raportat
        self.assertEqual(self.out[-1], "MESAJ_NOU: paza")
        dupa = [a[1][0] for f, a in b.apeluri if f == "wa.cit_mesaje_noi"][1:]
        self.assertEqual(dupa[0], 0); self.assertEqual(len(dupa), 21)                                     # 10.051 mesaje in fereastra / 500 pe pagina
        self.assertTrue(all(y == x + 500 for x, y in zip(dupa, dupa[1:])))                                # fiecare pagina de la ultimul id citit, fara reluare
        st = json.load(open(self.stare, encoding="utf-8"))
        self.assertEqual(len(st["vazute"]), 10051); self.assertEqual(st["fire"]["paza"]["ultim_id"], 10051)
        self.assertEqual(st["ultima_runda"], J.iso(ZI + datetime.timedelta(minutes=3)))
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=6)), "NIMIC"); self.assertEqual(self.out, [])

    def test_iesirea_completa_inaintea_reperului(self):
        """Jakarinos #1357 r1 P1: blocurile === NOU si MESAJ_NOU se scriu si se golesc INAINTE de salvarea reperului; reperul se muta doar dupa."""
        b = BazaFalsa([mesaj(1)]); self.runda(b)
        b.mesaje += [mesaj(2), mesaj(3, contact=3, grup=False)]
        ev = []
        vechi = U.scrie_stare
        def scrie_stare(cale, st): ev.append(("STARE", self.reper())); vechi(cale, st)
        U.scrie_stare = scrie_stare
        try: rez = self.runda(b, ZI + datetime.timedelta(minutes=3), goleste=lambda: ev.append(("FLUSH",)), scrie=lambda l: ev.append(("L", l)))
        finally: U.scrie_stare = vechi
        self.assertEqual(rez, "NOU")
        tipuri = [e[0] for e in ev]
        self.assertEqual(tipuri[-2:], ["FLUSH", "STARE"]); self.assertNotIn("STARE", tipuri[:-1]); self.assertEqual(tipuri.count("FLUSH"), 1)
        linii = [e[1] for e in ev if e[0] == "L"]
        self.assertEqual(linii[-1], "MESAJ_NOU: paza titi"); self.assertIn("=== NOU paza (1 mesaje straine noi)", linii); self.assertIn("=== NOU titi (1 mesaje straine noi)", linii)
        self.assertNotIn('"2"', ev[-1][1])                                                                # la salvare, reperul de pe disc era tot cel vechi
        self.assertIn('"2"', self.reper())

    def test_cadere_inainte_de_reper_raporteaza_din_nou(self):
        """O cadere oriunde inainte de salvarea reperului (la scrierea unei linii, la golire) = reperul vechi ramane: aceleasi mesaje se raporteaza din nou."""
        b = BazaFalsa([mesaj(1)]); self.runda(b)
        st0 = self.reper()
        b.mesaje.append(mesaj(2))
        def pica_la_mesaj_nou(l):
            if l.startswith("MESAJ_NOU"): raise BrokenPipeError()
        def pica(): raise BrokenPipeError()
        for nume, kw in (("scriere", {"scrie": pica_la_mesaj_nou}), ("golire", {"goleste": pica})):
            with self.subTest(nume=nume):
                self.assertTrue(self.runda(b, ZI + datetime.timedelta(minutes=3), **kw).startswith("EXCEPTIE"))
                self.assertEqual(self.reper(), st0)                                                       # reperul NU s-a mutat
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=4)), "NOU"); self.assertEqual(self.out[-1], "MESAJ_NOU: paza")
        # cadere DUPA iesire (la salvare): iesirea era deja completa; runda urmatoare raporteaza din nou (cel putin o data)
        b.mesaje.append(mesaj(3)); st1 = self.reper()
        vechi = U.scrie_stare
        def cade(cale, st): raise KeyboardInterrupt()
        U.scrie_stare = cade; self.out = []
        try:
            with self.assertRaises(KeyboardInterrupt): U.o_runda_completa(b, self.cfg, self.stare, self.out.append, ZI + datetime.timedelta(minutes=5), lambda: None)
        finally: U.scrie_stare = vechi
        self.assertEqual(self.out[-1], "MESAJ_NOU: paza"); self.assertEqual(self.reper(), st1)
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=6)), "NOU"); self.assertIn("mesaj 3", " ".join(self.out))

    def test_reperul_nesalvat_semnalat_dupa_iesire(self):
        b = BazaFalsa([mesaj(1)]); self.runda(b); b.mesaje.append(mesaj(2))
        vechi = U.scrie_stare
        def pica(cale, st): raise OSError("disc plin")
        U.scrie_stare = pica
        try: rez = self.runda(b, ZI + datetime.timedelta(minutes=3))
        finally: U.scrie_stare = vechi
        self.assertEqual(rez, "NOU"); self.assertEqual(self.out[-2], "MESAJ_NOU: paza"); self.assertTrue(self.out[-1].startswith("EROARE_STARE: "))

    def test_format_media_si_sters(self):
        self.assertEqual(U.linie_mesaj(mesaj(1, tip="vocal", text="")), "[10:01, 10.12.2026] Ion Pop: [vocal]")
        self.assertEqual(U.linie_mesaj(mesaj(1, tip="document", text="", atasament_ref="Fisa.pdf")), "[10:01, 10.12.2026] Ion Pop: [document: Fisa.pdf]")
        self.assertEqual(U.linie_mesaj(mesaj(1, tip="poza", text="vezi")), "[10:01, 10.12.2026] Ion Pop: [poză] vezi")
        self.assertEqual(U.linie_mesaj(mesaj(1, autor=None, autor_numar="40712345678")), "[10:01, 10.12.2026] +40712345678: mesaj 1")
        self.assertEqual(U.linie_mesaj(mesaj(1, autor=None)), "[10:01, 10.12.2026] ?: mesaj 1")
        self.assertEqual(U.linie_mesaj(mesaj(1, text=None, sters_la="2027-03-01T00:00:00Z")), "[10:01, 10.12.2026] Ion Pop: [continut sters (retentie)]")
        self.assertEqual(len(U.linie_mesaj(mesaj(1, text="x" * 1000))), 300)
        self.assertNotIn(chr(7), U.linie_mesaj(mesaj(1, text="a" + chr(7) + "b")))
        # ora de vara / iarna din regula fara tzdata (iulie = +3)
        self.assertTrue(U.linie_mesaj(mesaj(1, ora_mesaj="2026-07-10T08:01:00+00:00")).startswith("[11:01, 10.07.2026]"))

    def test_raspuns_invalid_si_erori(self):
        b = BazaFalsa([mesaj(1)]); self.runda(b)
        st0 = open(self.stare, encoding="utf-8").read()
        for r in ({"ok": False, "cod": "CERERE_INVALIDA"}, {"ok": True, "mesaje": "x", "mai_multe": False}, {"ok": True, "mesaje": [{"id": "1"}], "mai_multe": False, "acum": J.iso(ZI)},
                  {"ok": True, "mesaje": [], "mai_multe": False}, "text", [1],
                  {"ok": True, "mesaje": [], "mai_multe": True, "acum": J.iso(ZI)}):                    # „mai multe” fara progres = invalid, nu bucla
            with self.subTest(r=r):
                self.assertEqual(self.runda(BazaFalsa(raspuns=r)), "EROARE"); self.assertTrue(self.out[0].startswith("EROARE_BD: "))
                self.assertEqual(open(self.stare, encoding="utf-8").read(), st0)                    # reperul neatins

    def test_reper_stricat_nu_reporneste_de_la_zero(self):
        with open(self.stare, "w", encoding="utf-8") as f: f.write("{jumatate")
        with self.assertRaises(U.EroareConfigurare): self.runda(BazaFalsa([mesaj(1)]))
        with open(self.stare, "w", encoding="utf-8") as f: json.dump({"versiune": 2}, f)
        with self.assertRaises(U.EroareConfigurare): self.runda(BazaFalsa([mesaj(1)]))

    def test_scrierea_atomica(self):
        U.scrie_stare(self.stare, U.stare_noua())
        self.assertFalse(os.path.exists(self.stare + ".tmp"))
        with open(self.stare, encoding="utf-8") as f: self.assertEqual(json.load(f)["versiune"], 1)

    def test_pauza_lunga(self):
        b = BazaFalsa([mesaj(1)]); self.runda(b)
        b.acum = ZI + datetime.timedelta(hours=60)
        self.runda(b, ZI + datetime.timedelta(hours=60))
        self.assertTrue(self.out[0].startswith("AVERTISMENT: pauza peste 47"))
        self.assertEqual(b.ferestre()[-1], ZI + datetime.timedelta(hours=60) - U.FEREASTRA_MAX)

    def test_contextul_ilizibil_nu_opreste(self):
        class B(BazaFalsa):
            def apel(self, f, a):
                if f == "wa.cit_context": raise J.EroareBaza("x")
                return super().apel(f, a)
        b = B([mesaj(1)]); self.runda(b); b.mesaje.append(mesaj(2))
        self.assertEqual(self.runda(b, ZI + datetime.timedelta(minutes=3)), "NOU"); self.assertIn("(contextul nu s-a putut citi)", self.out)


class Bucla(Mediu):
    def ruleaza(self, b, ceasuri, monoton=None, args=(), ceas=None):
        it = iter(ceasuri); ultim = [None]
        def ceas_lista():
            try: ultim[0] = next(it)
            except StopIteration: pass
            return ultim[0]
        dormiri = []; out = []
        t = [0.0]
        def mono(): return t[0]
        def dormi(s):
            dormiri.append(s); t[0] += s
            if len(dormiri) > 500: raise _Bucla()                    # bucla fara iesire = verificare picata, nu test blocat
        self.t = t
        try: cod = U.main(["--config", self.cfg_cale, *args], baza_factory=lambda: b, ceas=ceas or ceas_lista, dormi=dormi, scrie=out.append, monoton=monoton or mono,
                          goleste=lambda: None)
        except _Bucla: cod = "BUCLA"
        except Exception as e: cod = "EXCEPTIE " + type(e).__name__
        return cod, out, dormiri

    def test_noaptea(self):
        cod, out, _ = self.ruleaza(BazaFalsa(), [datetime.datetime(2026, 12, 10, 19, 56, tzinfo=UTC)])     # 21:56 ora Romaniei
        self.assertEqual(cod, 0); self.assertTrue(out[0].startswith("OPRIRE_NOAPTE"))
        cod, out, _ = self.ruleaza(BazaFalsa(), [datetime.datetime(2026, 12, 10, 4, 59, tzinfo=UTC)])      # 06:59
        self.assertTrue(out[0].startswith("OPRIRE_NOAPTE"))
        # ziua: runda, apoi la 21:55 oprirea
        b = BazaFalsa([mesaj(1)])
        cod, out, d = self.ruleaza(b, [ZI, ZI, datetime.datetime(2026, 12, 10, 19, 55, tzinfo=UTC)])
        self.assertEqual(cod, 0); self.assertTrue(out[-1].startswith("OPRIRE_NOAPTE")); self.assertEqual(d, [180])
        self.assertEqual(len(b.ferestre()), 1)                                                            # o singura runda, cea de la 11:00

    def test_noaptea_fara_nicio_citire(self):
        for ora in (datetime.datetime(2026, 12, 10, 19, 55, tzinfo=UTC), datetime.datetime(2026, 12, 10, 20, 30, tzinfo=UTC), datetime.datetime(2026, 12, 11, 4, 0, tzinfo=UTC)):
            with self.subTest(ora=ora):
                b = BazaFalsa([mesaj(1)])
                cod, out, d = self.ruleaza(b, [ora] * 5)
                self.assertEqual(cod, 0); self.assertEqual(len(out), 1); self.assertTrue(out[0].startswith("OPRIRE_NOAPTE")); self.assertEqual(b.apeluri, []); self.assertEqual(d, [])

    def test_termenul_inaintea_fiecarei_runde(self):
        """Jakarinos #1357 r1 P2 (reprodus): 21:54 + pasul de 300 s dadea o citire la 21:59. Ceasul = pornirea + timpul dormit: somnul e limitat la 21:55, iar
        acolo verificarea de dinaintea rundei opreste; nicio citire la sau dupa 21:55."""
        for start_utc, pas, somn in (((19, 54, 0), "300", [60.0]), ((19, 53, 20), "300", [100.0]), ((19, 50, 0), "120", [120.0, 120.0, 60.0])):
            with self.subTest(start=start_utc, pas=pas):
                t0 = datetime.datetime(2026, 12, 10, *start_utc, tzinfo=UTC)
                momente = []
                class B(BazaFalsa):
                    def apel(s, f, a):
                        if f == "wa.cit_mesaje_noi": momente.append(t0 + datetime.timedelta(seconds=self.t[0]))
                        return super().apel(f, a)
                cod, out, d = self.ruleaza(B([mesaj(1)], acum=t0), [], args=("--tick", pas), ceas=lambda: t0 + datetime.timedelta(seconds=self.t[0]))
                self.assertEqual(cod, 0); self.assertTrue(out[-1].startswith("OPRIRE_NOAPTE")); self.assertEqual(d, somn)
                self.assertTrue(momente and all(U.J.ora_locala(m) < datetime.datetime(2026, 12, 10, 21, 55) for m in momente), [str(m) for m in momente])

    def test_runda_terminata_dupa_termen_nu_mai_doarme(self):
        b = BazaFalsa([mesaj(1)])
        cod, out, d = self.ruleaza(b, [datetime.datetime(2026, 12, 10, 19, 54, 59, tzinfo=UTC), datetime.datetime(2026, 12, 10, 19, 55, 30, tzinfo=UTC)])
        self.assertEqual(cod, 0); self.assertTrue(out[-1].startswith("OPRIRE_NOAPTE")); self.assertEqual(d, []); self.assertEqual(len(b.ferestre()), 1)

    def test_secunde_pana_la_oprire(self):
        self.assertEqual(U.secunde_pana_la_oprire(datetime.datetime(2026, 12, 10, 19, 54, tzinfo=UTC)), 60)          # iarna: +2
        self.assertEqual(U.secunde_pana_la_oprire(datetime.datetime(2026, 7, 10, 18, 50, 30, tzinfo=UTC)), 270)      # vara: +3
        self.assertLess(U.secunde_pana_la_oprire(datetime.datetime(2026, 12, 10, 19, 56, tzinfo=UTC)), 0)

    def test_re_armarea_si_trezirea(self):
        b = BazaFalsa([mesaj(1)])
        cod, out, d = self.ruleaza(b, [ZI] * 200)
        self.assertEqual(cod, 0); self.assertEqual(out[-1], "RE_ARMEAZA"); self.assertTrue(all(x == 180 for x in d)); self.assertLessEqual(sum(d) + 180, U.RE_ARMARE_S + 180)

        class B(BazaFalsa):
            n = 0
            def apel(self, f, a):
                if f == "wa.cit_mesaje_noi":
                    B.n += 1
                    if B.n == 3: self.mesaje.append(mesaj(50))
                return super().apel(f, a)
        cod, out, d = self.ruleaza(B([mesaj(40)]), [ZI] * 50)
        self.assertEqual(cod, 0); self.assertEqual(out[-1], "MESAJ_NOU: paza")

    def test_erori_repetate(self):
        cod, out, d = self.ruleaza(BazaFalsa(esecuri=99), [ZI] * 50)
        self.assertEqual(cod, 3); self.assertTrue(out[-1].startswith("EROARE_BD_REPETATA")); self.assertEqual(sum(1 for x in out if x.startswith("EROARE_BD: ")), 5)
        cod, out, d = self.ruleaza(BazaFalsa([mesaj(1)], esecuri=3), [ZI] * 200)
        self.assertEqual(cod, 0); self.assertEqual(out[-1], "RE_ARMEAZA")                          # 3 erori, apoi revine: nu iese pe eroare

        class Alterneaza(BazaFalsa):
            """3 runde picate, una reusita, iar 3 picate ...: niciodata 5 LA RAND -> nu iese pe eroare (o runda reusita reseteaza numaratoarea)."""
            n = 0
            def apel(self, f, a):
                if f == "wa.cit_mesaje_noi":
                    Alterneaza.n += 1
                    if Alterneaza.n % 4 != 0: raise J.EroareBaza("BD: conexiune")
                return super().apel(f, a)
        cod, out, d = self.ruleaza(Alterneaza([mesaj(1)]), [ZI] * 200)
        self.assertEqual(cod, 0); self.assertEqual(out[-1], "RE_ARMEAZA"); self.assertGreater(sum(1 for x in out if x.startswith("EROARE_BD: ")), 5)


if __name__ == "__main__":
    unittest.main()
