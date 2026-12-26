# Paw v4.6.9: probele de PROCES ale suitei v4.6 a lansatorului (docs/paw/run_paw_v46/teste/test_run_paw.py), care rulau pe cop,
# rulate acum pe gpt: lansator omorat (copilul moare inainte de eliberarea lock-ului), driver Playwright ramas (asteptat / timeout /
# observator cu bariera), interogarea job-ului esuata la prima citire, copii ramasi in job. Suita v4.6 e luata NESCHIMBATA si
# transformata in memorie (inlocuiri cu numar exact de aparitii), apoi rulata intr-un director temporar langa copia run_paw.ps1 v4.6.9.
# Stub-ul gpt_pw.py = stub-ul gemini_pw.py din suita + linia finala GPT_CHAT_URL ceruta de lansator la succes.
# Rulare: python -I docs\paw\run_paw_v464\teste\test_run_paw_v46_pe_gpt.py   (PowerShell 5.1; fara retea, fara ChatGPT)
import os, shutil, subprocess, sys, tempfile

AICI = os.path.dirname(os.path.abspath(__file__))
V464 = os.path.dirname(AICI)
V46 = os.path.join(os.path.dirname(V464), "run_paw_v46")
TESTE = ["Lansator.test_gpt_lansator_omorat_copilul_moare_inainte_de_lock", "Lansator.test_gpt_driver_ramas_asteptat_apoi_ruleaza",
         "Lansator.test_gpt_driver_ramas_timeout_driver_ramas", "Lansator.test_gpt_observator_lansator_omorat_driver",
         "Lansator.test_gpt_interogare_job_esuata_la_prima_citire", "Lansator.test_gpt_copii_ramasi_fara_succes"]


def inlocuieste(s, a, b, n):
    c = s.count(a)
    if c != n:
        raise SystemExit("suita v4.6 s-a schimbat: asteptat %d aparitii pentru %r, gasit %d" % (n, a, c))
    return s.replace(a, b)


def transforma(src):
    url = "print(\"GPT_CHAT_URL https://chatgpt.com/c/0a1b2c3d-0000-4000-8000-000000000001\"); "
    src = inlocuieste(src, "\nSTUB_COP = STUB_COMUN",
                      "\nSTUB_GPT = STUB.replace('sys.exit(0)', '" + url.replace("'", "\\'") + "sys.exit(0)')\nSTUB_COP = STUB_COMUN", 1)
    src = inlocuieste(src, "        cls.brief_driver = cls.scrie(",
        "        with open(os.path.join(cls.bin, \"gpt_pw.py\"), \"w\", encoding=\"ascii\") as f:\n"
        "            f.write(STUB_GPT.replace(\"@FAKE_CLI@\", cls.fake_cli))\n"
        "        with open(os.path.join(cls.data, \"gpt_canal_validat\"), \"w\", encoding=\"ascii\") as f:\n"
        "            f.write(\"CANAL_VALIDAT %s 2026-12-23T12:00:00 test\\n\" % sha(os.path.join(cls.bin, \"gpt_pw.py\")))\n"
        "        cls.brief_driver = cls.scrie(", 1)
    src = inlocuieste(src, '("cop", "6abc000f", "lock_cop_6abc000f")', '("gpt", None, "lock_gpt")', 3)
    src = inlocuieste(src, '("cop", "6abc000f")', '("gpt", None)', 3)
    return src.replace("def test_cop_", "def test_gpt_")


def main():
    d = tempfile.mkdtemp(prefix="paw_v469_v46_")
    try:
        os.makedirs(os.path.join(d, "teste"))
        for n in ("run_paw.ps1", "cdx.ps1", "cdx_security.ps1", "jak.ps1"):
            shutil.copyfile(os.path.join(V464, n), os.path.join(d, n))
        shutil.copyfile(os.path.join(V46, "teste", "process_fixture.ps1"), os.path.join(d, "teste", "process_fixture.ps1"))
        with open(os.path.join(V46, "teste", "test_run_paw.py"), encoding="utf-8") as f:
            src = transforma(f.read())
        with open(os.path.join(d, "teste", "test_run_paw.py"), "w", encoding="utf-8", newline="\n") as f:
            f.write(src)
        r = subprocess.run([sys.executable, "-I", os.path.join(d, "teste", "test_run_paw.py"), "-v"] + TESTE, cwd=d, timeout=1800)
        return r.returncode
    finally:
        shutil.rmtree(d, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
