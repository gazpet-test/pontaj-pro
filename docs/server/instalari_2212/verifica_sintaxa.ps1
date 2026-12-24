# verifica_sintaxa.ps1 - verificarea pachetului install_2212 (NE-elevat, DOAR CITIRE; nu ruleaza niciun pas). De rulat de coordonatoare
# INAINTE de ziua instalarii (Rocky nu a putut rula PowerShell in sesiunea lui) si din nou dimineata:
#   1. fiecare .ps1 se parseaza fara erori (parserul PowerShell 5.1) si e ASCII curat, fara BOM;
#   2. blocul comun ADMIN e identic in toate *_ADMIN.ps1;
#   3. aceeasi variabila de hash ($Nume = '<64 hex>') are aceeasi valoare in toate fisierele;
#   4. SHA-256 al fiecarui *_ADMIN.ps1 = valoarea din ORDINE.md (cea data lui lanseaza_admin -Sha256);
#   5. componente.json trece validarea REALA (Test-ConfigPornire din pornire_lib.ps1 din livrare, daca pasul 1 a fost facut).
# Iesire: 0 + "OK verifica_sintaxa" / 1 + "EROARE verifica_sintaxa <lista>". Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'comun\comun_N.ps1')
Start-Jurnal $PSScriptRoot 'verifica_sintaxa'
$erori = New-Object System.Collections.Generic.List[string]
try {
  $fis = @(Get-ChildItem -LiteralPath $PSScriptRoot -Recurse -File -Filter '*.ps1' | Where-Object { $_.FullName -notmatch '\\(livrare|jurnal|_lucru)\\' })
  # r4 (Jakarinos r3 P1): lista EXPLICITA a scripturilor elevate (-like nu deosebeste majusculele: lanseaza_admin.ps1 nu e unul dintre ele)
  $Admin = @('gemini\pas3_inlocuire_ADMIN.ps1', 'gemini\rollback_ADMIN.ps1', 'pornire\instaleaza_pornire_ADMIN.ps1', 'pornire\dezinstaleaza_pornire_ADMIN.ps1',
    'pornire\autologon_ADMIN.ps1', 'pornire\autologon_DEZACTIVEAZA_ADMIN.ps1', 'pornire\sarcini_vechi_ADMIN.ps1')
  $gasiteAdmin = @($fis | Where-Object { $_.Name -clike '*_ADMIN.ps1' } | ForEach-Object { $_.FullName.Substring($PSScriptRoot.Length + 1) } | Sort-Object)
  if (($gasiteAdmin -join '|') -cne (@($Admin | Sort-Object) -join '|')) { $erori.Add('scripturile *_ADMIN.ps1 gasite difera de lista: ' + ($gasiteAdmin -join ', ')) }
  J ("{0} scripturi .ps1" -f $fis.Count)
  $hashuri = @{}
  $blocuri = @{}
  foreach ($f in $fis) {
    $rel = $f.FullName.Substring($PSScriptRoot.Length + 1)
    $b = [IO.File]::ReadAllBytes($f.FullName)
    if ($b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF) { $erori.Add("$rel`: are BOM") }
    $rau = @($b | Where-Object { $_ -gt 126 -or ($_ -lt 32 -and $_ -ne 9 -and $_ -ne 10 -and $_ -ne 13) })
    if ($rau.Count) { $erori.Add("$rel`: $($rau.Count) octeti ne-ASCII / de control") }
    $tok = $null; $err = $null
    [void][Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$tok, [ref]$err)
    foreach ($e in @($err)) { $erori.Add(("{0}:{1}: {2}" -f $rel, $e.Extent.StartLineNumber, $e.Message)) }
    $text = [Text.Encoding]::ASCII.GetString($b)
    foreach ($m in [regex]::Matches($text, "(?m)^\s*\`$([A-Za-z]\w*)\s*=\s*'([A-Fa-f0-9]{64})'")) {
      $n = $m.Groups[1].Value; $v = $m.Groups[2].Value.ToUpperInvariant()
      if ($hashuri.ContainsKey($n) -and $hashuri[$n][0] -ne $v) { $erori.Add("`$$n difera: $($hashuri[$n][1]) vs $rel") } elseif (-not $hashuri.ContainsKey($n)) { $hashuri[$n] = @($v, $rel) }
    }
    if ($Admin -ccontains $rel) {
      if ($text.Contains('#@@BLOC_ADMIN@@')) { $erori.Add("$rel`: blocul ADMIN nu a fost inserat") }
      $i = $text.IndexOf('# ---- bloc comun ADMIN'); $j = $text.IndexOf('# ---- sfarsit bloc comun ----')
      if ($i -lt 0 -or $j -lt $i) { $erori.Add("$rel`: fara bloc comun ADMIN") } else { $blocuri[$rel] = $text.Substring($i, $j - $i).Replace("`r`n", "`n") }
      if ($text -match '(?m)^\s*exit\b') { $erori.Add("$rel`: contine exit (ar inchide fereastra ADMIN)") }
      if ($text -match '\$PSScriptRoot') { $erori.Add("$rel`: foloseste `$PSScriptRoot (gol cand ruleaza din memorie)") }
    }
    J ("  {0,-55} parsat, {1} octeti" -f $rel, $b.Length)
  }
  $bl = @($blocuri.Values | Select-Object -Unique)
  if ($bl.Count -gt 1) { $erori.Add("blocul comun ADMIN difera intre fisiere ($($blocuri.Count) fisiere, $($bl.Count) variante)") } else { J "blocul comun ADMIN identic in $($blocuri.Count) fisiere" }
  J ("{0} variabile de hash, fiecare cu o singura valoare" -f $hashuri.Count)
  # 4. hash-urile *_ADMIN.ps1 fata de ORDINE.md
  $ordine = Join-Path $PSScriptRoot 'ORDINE.md'
  $txtO = if (Test-Path -LiteralPath $ordine) { Get-Content -LiteralPath $ordine -Raw } else { '' }
  # lansatorul, verificat separat: garda -File, modulele doar din sistem, fara -NoExit
  $la = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'comun\lanseaza_admin.ps1'))
  foreach ($must in @('if ($MyInvocation.MyCommand.Path) { throw', '`$PSModuleAutoLoadingPreference = ''None''', '`$env:PSModulePath = `$sys', 'ReadAllBytes(''$Script'')')) { if (-not $la.Contains($must)) { $erori.Add("lanseaza_admin.ps1: lipseste '$must'") } }
  if ($la.Contains('-NoExit''')) { $erori.Add('lanseaza_admin.ps1: -NoExit') }
  foreach ($f in @($fis | Where-Object { $Admin -ccontains $_.FullName.Substring($PSScriptRoot.Length + 1) })) {
    $h = Get-Sha $f.FullName
    J ("  SHA-256 {0,-38} {1}" -f $f.Name, $h)
    if (-not $txtO.Contains($f.Name + '` | `' + $h)) { $erori.Add("$($f.Name): hash-ul nu e cel din ORDINE.md ($h)") }
  }
  # 5. configuratia, cu validarea reala
  $lib = 'C:\Users\Public\livrare\pornire_1466\scripts\server\pornire\pornire_lib.ps1'
  if (Test-Path -LiteralPath $lib) {
    if ((Get-Sha $lib) -ne 'D541A363FF56324A093409B5654050782BAA0B77FB82A1FE2A661C9A2A2AFD9E') { $erori.Add('pornire_lib.ps1 din livrare nu e cel revizuit') }
    else {
      . $lib
      try { $cfg = Read-ConfigPornire (Join-Path $PSScriptRoot 'pornire\componente.json'); J ("componente.json VALID (Test-ConfigPornire): {0} componente" -f @($cfg.componente).Count) }
      catch { $erori.Add('componente.json: ' + $_.Exception.Message) }
    }
  } else { J 'componente.json: validarea reala sare (ruleaza intai pornire\pas1_livrare.ps1)' }
  if ($erori.Count) { J-Linii $erori '  X '; throw ("{0} probleme" -f $erori.Count) }
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
