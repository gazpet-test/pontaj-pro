# variabile_v467.ps1 - pasul 1 din RUNBOOK (docs/paw/run_paw_v464/RUNBOOK_RAZVAN.md), cu hash-urile COMPLETATE din raportul de review
# (paw-data\out\rocky_paw_canale_raport.md, sectiunea 5; Jakarinos r3 GO pe head-ul 1d38b18b). Se incarca DOAR de pasii ne-elevati.
# Scripturile *_ADMIN.ps1 au aceleasi valori scrise in ele (nu incarca nimic din dosare scriibile de utilizator);
# verifica_sintaxa.ps1 compara valorile intre fisiere (acelasi nume = aceeasi valoare). Fisier ASCII.
$Commit = '1d38b18bef82c4860e7b098105ca85b932ea549f'          # head-ul aprobat al PR #1467
$TarLivrare = Join-Path $PSScriptRoot 'livrare\run_paw_v467_1d38b18b.tar'
$TarHashV467 = '200B9ABDA038151B998E96581E9857D63C7DF7E67FC6081C22A3F48B3F36DD7B'   # git archive 1d38b18b -- docs/paw/run_paw_v464
$Livrare = 'C:\Users\Public\livrare\run_paw_v467'
$Source = 'C:\Users\Public\livrare\run_paw_v467\docs\paw\run_paw_v464'
$PawRoot = 'C:\ProgramData\Gazpet\Paw'
$Bin = 'C:\ProgramData\Gazpet\Paw\bin'
$Audit = 'C:\ProgramData\Gazpet\Paw\operator-v467'
$SufNou = '.v467'
$SufVechi = '.v466'
$GemMarker = 'C:\Users\Public\paw-data\gem_canal_validat'
$Python = 'C:\Program Files\Python313\python.exe'
$ManifestHash = '5457CA74FF2DC3B44C92EE31581F310FA06A2013F69E1ACB7363F40E5314CDE8'
$GemHashNou = '095A85561525908EC4EEE0804561300630173E51C46F6ACDB4CE2D1928D1D317'
$CgptHashNou = 'F2356E7C491C5D0C239AFAAAA481AB1EBD49C1957F000B22B20BDE6F7E0C51D2'
$DiagHash = 'C3E940C638C16E01EEE62EB91C11D93B4D67609C2DA12E7800EA127B626D0CF9'
$GemHashVechi = 'AC8773B830D30A43181DD8CC5D9BC100E6EEF0B627E207ED09876149ABCA092F'    # v4.6.6, instalat acum
$CgptHashVechi = 'F451BBFD03191406236028350EB4BB6C299EDB4128D718CE1C7CA73B68AC3FBF'   # cgpt_pw.py din bin (20.12.2026)
$ManifestHashVechi = 'F8C4EFCE761B49DFFA4F529AC6E001F77AD64DF8CF4322A1041BB6F0152F3E3E'  # SHA256.json din bin acum (v4.6.6), citit 21.12.2026
$CdxSecHash = 'C2319A28641FCCF863FEF5DBA58245248636394D2E38EA9077AA80ABEE6EE8DA'     # cdx_security.ps1 (neschimbat, in manifest)
# Hash-urile celorlalte fisiere din pachet (verificate la pasul 1, dupa dezarhivare)
$TesteGemHash = '6241C21D3DF6122009AF014336F189EDF72054E9D9A702CE3CECB04F018655A8'
$TesteCgptHash = '8AF1A0A586FECBCD2FD2F43B56AFA5F92EBE8F78DD9C249EA9B7577F0E17B54E'
$RunbookHash = 'B9ECC524DE7AD11D89CBCDF36FEF2D539851B3689FEAC4C7F7B0CE3D4E64518B'
# v4.6.7b r2 (22.12.2026): gemini_pw.py din PR #1493, head ef3d511f (= SHA256.json din acel commit), instalat PESTE v4.6.7 dupa RUNBOOK-ul din
# PR (pasii 1-4 de acolo). Il cer DOAR pas5_test_canal.ps1 (testul de canal, decizia A la 5b / 5c) si pas6_smoke.ps1 (markerul Razvan-v467b);
# pasii 1-4 / rollback-ul de aici raman pe v4.6.7 ($GemHashNou).
$GemHashV467b = 'EEAEB570AF1AD3C9449C1412A4FB7667AD4076F72E294D5FE8CDE9BF46EA9243'
# v4.6.7c (22.12.2026): gemini_pw.py din PR #1493, head c637bdcb (= SHA256.json din acel commit), instalat PESTE v4.6.7b r2 dupa
# RUNBOOK-ul din PR (pasii 1-4 de acolo; testul de canal pe v4.6.7b r2 a picat la 5a: butoanele meniului cu _mat-animation-noopable).
# Il cer DOAR pas5_test_canal.ps1 si pas6_smoke.ps1 (markerul Razvan-v467c); $GemHashV467b ramane ca istoric (versiunea de dinainte).
# r2 (Jakarinos r1 NO-GO pe 1b8721be / 791F6D77..., neinstalat): clasele stricte in incarcator + unicitatea pe toata zona; head c637bdcb.
$GemHashV467c = '6208C95C149DB71A44778F7FB44B1F403DCA25B1ED40655BCA1450F5BA540998'
