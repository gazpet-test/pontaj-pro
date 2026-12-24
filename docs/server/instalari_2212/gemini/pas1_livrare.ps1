# pas1_livrare.ps1 - Gemini v4.6.7, pasul 1 (NE-elevat): dosarul de livrare C:\Users\Public\livrare\run_paw_v467 din head-ul aprobat
# (git archive 1d38b18b, pus de Rocky in livrare\run_paw_v467_1d38b18b.tar) + verificarea TUTUROR hash-urilor (raport, sectiunea 5).
# Nu atinge ProgramData si nimic instalat. Daca dosarul exista deja, NU il suprascrie: doar il verifica.
# Iesire: 0 + ultima linie "OK pas1_livrare" / 1 + "EROARE pas1_livrare <motiv>". Jurnal: gemini\jurnal\. Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_v467.ps1')
Start-Jurnal $PSScriptRoot 'pas1_livrare'
# setul EXACT de fisiere din arhiva (cale relativa la $Livrare -> SHA-256); orice fisier lipsa, in plus sau diferit = EROARE
$Asteptat = [ordered]@{
  'docs\paw\run_paw_v464\.gitattributes' = '308A40FA1D89AE5EA4390B4C9B46A0108B09F171F07898F25D451FA0C69C4E9F'
  'docs\paw\run_paw_v464\RUNBOOK_RAZVAN.md' = 'B9ECC524DE7AD11D89CBCDF36FEF2D539851B3689FEAC4C7F7B0CE3D4E64518B'
  'docs\paw\run_paw_v464\SHA256.json' = '5457CA74FF2DC3B44C92EE31581F310FA06A2013F69E1ACB7363F40E5314CDE8'
  'docs\paw\run_paw_v464\cdx.ps1' = '76B2652EEA91A3A9508CF0CFB3356619FB38B8A45D555C4FCD4CC4DE4812287B'
  'docs\paw\run_paw_v464\cdx_security.ps1' = 'C2319A28641FCCF863FEF5DBA58245248636394D2E38EA9077AA80ABEE6EE8DA'
  'docs\paw\run_paw_v464\cdx_wfp.cs' = '53121276EAE598085A49C8881DFE805F75BB0DE6341974698518D95368232D98'
  'docs\paw\run_paw_v464\cdx_wfp.ps1' = '0C095276B0C47A4411632D25F974167DAAE269E103B2E8DC0D226D09B2F0722D'
  'docs\paw\run_paw_v464\cdx_wfp_engine.ps1' = '5EE9DDF68E7892553CECC669348AA238DD05FD967A12FF645561901E09FA519D'
  'docs\paw\run_paw_v464\certifica_cdx.ps1' = 'B366E926A91B5A42A8AABE63D035E540ACD049E1B35ADE76532D5DE1FC3345A3'
  'docs\paw\run_paw_v464\cgpt_pw.py' = 'F2356E7C491C5D0C239AFAAAA481AB1EBD49C1957F000B22B20BDE6F7E0C51D2'
  'docs\paw\run_paw_v464\diag\captura_caseta.py' = 'C3E940C638C16E01EEE62EB91C11D93B4D67609C2DA12E7800EA127B626D0CF9'
  'docs\paw\run_paw_v464\gemini_pw.py' = '095A85561525908EC4EEE0804561300630173E51C46F6ACDB4CE2D1928D1D317'
  'docs\paw\run_paw_v464\install.ps1' = 'A520AB25910146406B770CAD7257AF9403F047C6E254FDE94F5BDABF2948C087'
  'docs\paw\run_paw_v464\jak.ps1' = '89D6EAE913A8873D26314CE4A1CDC4D1DDE534811BE3A4D0DDFC4B90D7166790'
  'docs\paw\run_paw_v464\jak_config_probe.py' = '65CDA0A1B38ECD79A2E4C34D0F528F4DC0354C2BC811355F4AE34B665D83DD26'
  'docs\paw\run_paw_v464\run_paw.cmd' = 'AD2D4FAADECDDFF1010084710321BD45AEC48E0BED7C8ABD7B3223E542E2DB2E'
  'docs\paw\run_paw_v464\run_paw.ps1' = 'F5E31903D30A0A8F14C156AF270B54206837938CAD92503D6CA1483950A9E72F'
  'docs\paw\run_paw_v464\teste\test_cgpt_pw.py' = '8AF1A0A586FECBCD2FD2F43B56AFA5F92EBE8F78DD9C249EA9B7577F0E17B54E'
  'docs\paw\run_paw_v464\teste\test_gemini_pw.py' = '6241C21D3DF6122009AF014336F189EDF72054E9D9A702CE3CECB04F018655A8'
}
try {
  if (-not (Test-Path -LiteralPath $TarLivrare -PathType Leaf)) { throw "lipseste arhiva $TarLivrare" }
  $h = Get-Sha $TarLivrare
  if ($h -ne $TarHashV467) { throw "arhiva are alt hash ($h), asteptat $TarHashV467" }
  J "arhiva OK: $TarLivrare ($TarHashV467, commit $Commit)"
  if (Test-Path -LiteralPath $Livrare) {
    J "dosarul $Livrare exista deja: NU il suprascriu, doar il verific"
  } else {
    [void](New-Item -ItemType Directory -Path $Livrare)
    $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
    $r = Invoke-Proces $tar @('-xf', $TarLivrare, '-C', $Livrare) 'tar'
    J-Linii $r.err
    if ($r.cod -ne 0) { throw "tar a iesit cu codul $($r.cod)" }
    J "dezarhivat in $Livrare"
  }
  # setul exact: fiecare fisier asteptat cu hash-ul lui, niciun fisier in plus
  $gasite = @(Get-ChildItem -LiteralPath $Livrare -Recurse -Force -File | ForEach-Object { $_.FullName.Substring($Livrare.Length + 1) })
  $inPlus = @($gasite | Where-Object { -not $Asteptat.Contains($_) })
  if ($inPlus.Count) { throw ('fisiere in plus in livrare: ' + ($inPlus -join ', ')) }
  foreach ($k in $Asteptat.Keys) {
    $f = Join-Path $Livrare $k
    if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "lipseste din livrare: $k" }
    $hf = Get-Sha $f
    if ($hf -ne $Asteptat[$k]) { throw "hash diferit: $k ($hf)" }
  }
  J ("toate cele {0} fisiere au hash-ul asteptat" -f $Asteptat.Count)
  # cele 4 valori din raport (sectiunea 5), numite explicit
  $Raport = [ordered]@{ 'gemini_pw.py' = $GemHashNou; 'cgpt_pw.py' = $CgptHashNou; 'SHA256.json' = $ManifestHash; 'diag\captura_caseta.py' = $DiagHash }
  foreach ($n in $Raport.Keys) {
    $hf = Get-Sha (Join-Path $Source $n)
    if ($hf -ne $Raport[$n]) { throw "$n nu e cel din raport" }
    J ("{0} = {1} (raport)" -f $n, $hf)
  }
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
