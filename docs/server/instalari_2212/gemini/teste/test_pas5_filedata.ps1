# test_pas5_filedata.ps1 - testele deciziei A (Razvan, 22.12.2026) din pas5_test_canal.ps1: la 5b / 5c se accepta si refuzul
# ciorna_necunoscuta, DOAR cand singura cauza e campul de fisier Filedata al incarcatorului. NE-elevat, DOAR CITIRE, nu porneste nimic
# (nici Python, nici Edge, nici jurnalul pasilor):
#   powershell -NoProfile -ExecutionPolicy Bypass -File gemini\teste\test_pas5_filedata.ps1 [-GemPw <gemini_pw.py v4.6.7b r2>]
# Functiile si constantele se iau EXACT din pas5_test_canal.ps1 (parserul PowerShell, nu copii). Iesirile `stare` / `trimite` sunt scrise
# aici din surse independente de pas5: jurnalul real 5b (22.12, v4.6.7) + liniile v4.6.7b din testul PR #1493 r2
# (test_5b_real_ramane_necunoscuta: "user-agent in cardul de atasament: 0" si gazda Filedata; REFUZ_5B_V467).
# -GemPw (implicit gemini_pw.py instalat in bin): paritatea formatului liniilor cu paza v4.6.7b r2 (hash-ul trebuie sa fie EEAEB570...;
# inainte de instalare se da copia din commit-ul ef3d511f).
# Iesire: 0 + "OK test_pas5_filedata (N cazuri)" / 1 + "EROARE test_pas5_filedata (K din N picate: ...)". Fisier ASCII.
param([string]$GemPw = 'C:\ProgramData\Gazpet\Paw\bin\gemini_pw.py')
$ErrorActionPreference = 'Stop'
$GemHashV467b = 'EEAEB570AF1AD3C9449C1412A4FB7667AD4076F72E294D5FE8CDE9BF46EA9243'
$Pas5 = Join-Path (Split-Path -Parent $PSScriptRoot) 'pas5_test_canal.ps1'

# ---- functiile si constantele din pas5 ----
$tok = $null; $err = $null
$ast = [Management.Automation.Language.Parser]::ParseFile($Pas5, [ref]$tok, [ref]$err)
if (@($err).Count) { Write-Host ('EROARE test_pas5_filedata: pas5_test_canal.ps1 nu se parseaza: ' + @($err)[0].Message); exit 1 }
foreach ($n in @('Get-Stare', 'Assert-Camp', 'Get-MotivFiledata', 'Assert-StareCuFisiere', 'Get-Refuz5c', 'Assert-Coerent5c')) {
  $f = @($ast.FindAll({ param($x) $x -is [Management.Automation.Language.FunctionDefinitionAst] -and $x.Name -ceq $n }, $true))
  if ($f.Count -ne 1) { Write-Host "EROARE test_pas5_filedata: functia $n apare de $($f.Count) ori in pas5"; exit 1 }
  . ([ScriptBlock]::Create($f[0].Extent.Text))
}
foreach ($n in @('LinieRefuz5c', 'LiniePazaFiledata', 'LinieRefuz5cFiledata', 'LinieGazdaFiledata')) {
  $a = @($ast.EndBlock.Statements | Where-Object { $_ -is [Management.Automation.Language.AssignmentStatementAst] -and $_.Left.Extent.Text -ceq ('$' + $n) })
  # doar un sir constant (nimic executat din pas5 in afara definitiilor)
  if ($a.Count -ne 1 -or $a[0].Right -isnot [Management.Automation.Language.CommandExpressionAst] -or
      $a[0].Right.Expression -isnot [Management.Automation.Language.StringConstantExpressionAst]) { Write-Host "EROARE test_pas5_filedata: `$$n nu e un sir constant unic in pas5"; exit 1 }
  Set-Variable -Name $n -Value $a[0].Right.Expression.Value -Scope Script
}

# ---- unelte ----
$script:N = 0
$script:Picate = New-Object System.Collections.Generic.List[string]
function Caz([string]$Nume, [scriptblock]$Corp) {
  $script:N++
  try { $null = & $Corp; Write-Host ('  OK    ' + $Nume) }
  catch { $script:Picate.Add($Nume); Write-Host ('  PICA  ' + $Nume + ': ' + $_.Exception.Message) }
}
function Egal($Asteptat, $Vazut, [string]$Ce) { if ([string]$Vazut -cne [string]$Asteptat) { throw "$Ce = '$Vazut', asteptat '$Asteptat'" } }
# refuzul cerut: arunca, iar mesajul contine fragmentul (ca sa nu treaca un refuz venit din alta parte)
function Arunca([scriptblock]$Corp, [string]$Fragment) {
  $mesaj = $null
  try { $null = & $Corp } catch { $mesaj = $_.Exception.Message }
  if ($null -eq $mesaj) { throw 'nu a refuzat' }
  if ($Fragment -and -not $mesaj.Contains($Fragment)) { throw "a refuzat, dar cu alt motiv: $mesaj" }
}
function Iesire([string[]]$L, [int]$Cod = 0) { [pscustomobject]@{ cod = $Cod; out = $L; err = @() } }
# copia lui $L cu linia $Vechi (care trebuie sa apara EXACT o data) inlocuita cu $Noi (gol = stearsa)
function Cu([string[]]$L, [string]$Vechi, [string[]]$Noi) {
  $k = @($L | Where-Object { $_ -ceq $Vechi }).Count
  if ($k -ne 1) { throw "fixture: '$Vechi' apare de $k ori" }
  $o = New-Object System.Collections.Generic.List[string]
  foreach ($x in $L) { if ($x -ceq $Vechi) { foreach ($y in $Noi) { $o.Add($y) } } else { $o.Add($x) } }
  $o.ToArray()
}

# ---- iesirile (surse independente de pas5) ----
$G = '  user-agent zona pe input[type=file][name=filedata][tabindex]{aria-hidden multiple style}'      # #1493 r2, testul 5b real
$CdpZ1 = 'shadow root CDP: deschise 0 / inchise 0 / alt tip 0 | user-agent: pagina 5 / zona 1 | documente iframe: 3'
$CdpZ0 = 'shadow root CDP: deschise 0 / inchise 0 / alt tip 0 | user-agent: pagina 4 / zona 0 | documente iframe: 3'
$Card0 = 'user-agent in cardul de atasament: 0'
$Gen1 = 'genereaza: False | editor: 1 | raspunsuri: 2 | atasamente in ciorna: 1'
$Zone1 = 'zone compunere: 1 | semne atasament: zona 4 / locator 5 | detalii: div.mat-mdc-tooltip-trigger x1, div.text-input-field x1, uploader-file-preview-container.uploader-file-preview-contai x1, uploader-file-preview.file-preview-chip x1'
$PazaF = 'paza ciorna: REFUZ ciorna_necunoscuta stare: shadow DOM in pagina (CDP: deschise 0, inchise 0, alt tip 0; user-agent in zona 1) - nu trimit'
$PazaCu = 'paza ciorna: REFUZ ciorna_cu_atasamente stare: 1 atasament(e) in ciorna - nu trimit'
$Refuz5B = 'inainte_de_chat_nou: shadow DOM in pagina (CDP: deschise 0, inchise 0, alt tip 0; user-agent in zona 1) - nu trimit'   # REFUZ_5B_V467 (#1493 r2)
$Refuz5C = 'inainte_de_chat_nou: 1 atasament(e) in ciorna - nu trimit'                                                              # REFUZ_5C (#1493 r2)
# 5b real (jurnalul pas5_5b din 22.12, iesirea v4.6.7) + cele doua linii pe care v4.6.7b le adauga dupa "incarcator ascuns" (URL anonimizat)
$Baza = @(
  'URL: https://gemini.google.com/app/0123456789abcdef'
  'model: Automat'
  $Gen1
  $Zone1
  'shadow root: pagina 0 / zona 0 | custom inregistrate: pagina 0 / zona 0'
  $CdpZ1
  'incarcator ascuns in zona: 1 | user-agent pe campurile lui de fisier: 3 | campuri de fisier cu fisiere selectate: 0'
  $Card0
  $G
  'contenteditable in pagina in afara zonei: 0'
  'necunoscute in zona: 1'
  '  necunoscut token_upload:input-area-v2{ui-improvements-phase-1 with-toolbox-drawer input-box-shadow discovery-feed-theme single-line-input lm-input-redesign style trace}'
  '    sursa valoare_atribut:style=--uploader-height: 112px;'
  'avertismente in zona (stare, nu blocheaza): 1'
  '  avertisment necunoscut atribut_valoare:div{style}'
  '    sursa atribut_valoare:style=--initial-input-half-height: 32px;'
  $PazaF
)
# forma asteptata initial (fara user-agent in zona): refuz ciorna_cu_atasamente
$BazaCu = @(Cu (Cu (Cu $Baza $CdpZ1 @($CdpZ0)) $G @()) $PazaF @($PazaCu))
# iesirea v4.6.7 reala (fara liniile v4.6.7b)
$BazaV467 = @(Cu (Cu $Baza $Card0 @()) $G @())

Write-Host ('test_pas5_filedata: functiile din ' + $Pas5)

# ---- constantele din pas5 = sursele independente ----
Caz 'constante: gazda Filedata = linia din testul #1493 r2' { Egal $G $LinieGazdaFiledata 'LinieGazdaFiledata' }
Caz 'constante: refuzul 5c Filedata = GEM_EROARE + REFUZ_5B_V467' { Egal ('GEM_EROARE ciorna_necunoscuta ' + $Refuz5B) $LinieRefuz5cFiledata 'LinieRefuz5cFiledata' }
Caz 'constante: paza Filedata = linia reala din jurnalul 5b' { Egal $PazaF $LiniePazaFiledata 'LiniePazaFiledata' }
Caz 'constante: refuzul 5c clasic = GEM_EROARE + REFUZ_5C' { Egal ('GEM_EROARE ciorna_cu_atasamente ' + $Refuz5C) $LinieRefuz5c 'LinieRefuz5c' }
Caz 'pas5: -PermiteFiledata doar la 5b si 5c-stare, nu la 5d' {
  $c = @($ast.FindAll({ param($x) $x -is [Management.Automation.Language.CommandAst] -and $x.GetCommandName() -ceq 'Assert-StareCuFisiere' }, $true) | ForEach-Object { $_.Extent.Text } | Sort-Object)
  Egal ("Assert-StareCuFisiere (Invoke-Gem @('stare') '5b') 1 -PermiteFiledata|Assert-StareCuFisiere (Invoke-Gem @('stare') '5c-stare') 1 -PermiteFiledata|Assert-StareCuFisiere (Invoke-Gem @('stare') '5d') 2") ($c -join '|') 'apelurile'
}

# ---- POZITIV: Filedata singur ----
Caz 'pozitiv 5b: Filedata singura cauza -> filedata' {
  Egal '' (Get-MotivFiledata $Baza 1) 'motiv'
  Egal 'filedata' (Assert-StareCuFisiere (Iesire $Baza) 1 -PermiteFiledata) 'varianta'
}
Caz 'pozitiv 5b: user-agent pagina / iframe alte numere (nefixate)' {
  $l = @(Cu $Baza $CdpZ1 @('shadow root CDP: deschise 0 / inchise 0 / alt tip 0 | user-agent: pagina 7 / zona 1 | documente iframe: 0'))
  Egal 'filedata' (Assert-StareCuFisiere (Iesire $l) 1 -PermiteFiledata) 'varianta'
}
Caz 'pozitiv: ciorna_cu_atasamente ramane acceptat (cu si fara -PermiteFiledata)' {
  Egal 'cu_atasamente' (Assert-StareCuFisiere (Iesire $BazaCu) 1 -PermiteFiledata) 'cu switch'
  Egal 'cu_atasamente' (Assert-StareCuFisiere (Iesire $BazaCu) 1) 'fara switch'
}
Caz 'pozitiv 5c: trimite refuzat (ambele forme) + coerenta cu stare' {
  Egal 'filedata' (Get-Refuz5c (Iesire @('ceva', ('GEM_EROARE ciorna_necunoscuta ' + $Refuz5B)) 3)) 'trimite Filedata'
  Egal 'cu_atasamente' (Get-Refuz5c (Iesire @(('GEM_EROARE ciorna_cu_atasamente ' + $Refuz5C)) 3)) 'trimite clasic'
  Assert-Coerent5c 'filedata' 'filedata'
  Assert-Coerent5c 'cu_atasamente' 'cu_atasamente'
  Assert-Coerent5c 'cu_atasamente' 'filedata'
}

# ---- NEGATIV: Filedata + altceva ----
$NuDoar = 'nici ciorna_cu_atasamente, nici refuz DOAR din campul Filedata'
Caz 'negativ: Filedata + a doua gazda in zona (zona 2)' {
  $l = @(Cu (Cu (Cu $Baza $CdpZ1 @('shadow root CDP: deschise 0 / inchise 0 / alt tip 0 | user-agent: pagina 6 / zona 2 | documente iframe: 3')) $G @($G, '  user-agent zona pe input[type=file]{}')) $PazaF @('paza ciorna: REFUZ ciorna_necunoscuta stare: shadow DOM in pagina (CDP: deschise 0, inchise 0, alt tip 0; user-agent in zona 2) - nu trimit'))
  Arunca { Assert-StareCuFisiere (Iesire $l) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: Filedata + a doua gazda, numaratorile lasate pe 1' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $G @($G, '  user-agent zona pe video{}'))) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: Filedata + user-agent in cardul de atasament' {
  $l = @(Cu (Cu $Baza $Card0 @('user-agent in cardul de atasament: 1')) $G @($G, '  user-agent atasament pe uploader-file-preview{file-preview-chip}'))
  Arunca { Assert-StareCuFisiere (Iesire $l) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: Filedata + shadow root deschis (paza si CDP)' {
  $l = @(Cu (Cu $Baza $CdpZ1 @('shadow root CDP: deschise 1 / inchise 0 / alt tip 0 | user-agent: pagina 5 / zona 1 | documente iframe: 3')) $PazaF @('paza ciorna: REFUZ ciorna_necunoscuta stare: shadow DOM in pagina (CDP: deschise 1, inchise 0, alt tip 0; user-agent in zona 1) - nu trimit'))
  Arunca { Assert-StareCuFisiere (Iesire $l) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: Filedata + shadow root inchis doar in linia CDP' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $CdpZ1 @('shadow root CDP: deschise 0 / inchise 1 / alt tip 0 | user-agent: pagina 5 / zona 1 | documente iframe: 3'))) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: alt camp de fisier in loc de Filedata' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $G @('  user-agent zona pe input[type=file][name=altceva][tabindex]{aria-hidden multiple style}'))) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: Filedata cu un atribut in plus' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $G @('  user-agent zona pe input[type=file][name=filedata][tabindex]{aria-hidden multiple style title}'))) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: linia de gazda cu spatiu la final / dublata / lipsa' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $G @($G + ' '))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $G @($G, $G))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $G @())) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: iesirea v4.6.7 (fara liniile de gazda) nu dovedeste nimic' {
  Arunca { Assert-StareCuFisiere (Iesire $BazaV467) 1 -PermiteFiledata } 'paza instalata nu e v4.6.7b r2'
}
Caz 'negativ: Filedata + doua zone / doua editoare' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Zone1 @($Zone1.Replace('zone compunere: 1 |', 'zone compunere: 2 |')))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Gen1 @('genereaza: False | editor: 2 | raspunsuri: 2 | atasamente in ciorna: 1'))) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: Filedata cu 2 atasamente cand se cer 1 / cu 0 atasamente' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Gen1 @('genereaza: False | editor: 1 | raspunsuri: 2 | atasamente in ciorna: 2'))) 1 -PermiteFiledata } "atasamente = '2'"
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Gen1 @('genereaza: False | editor: 1 | raspunsuri: 2 | atasamente in ciorna: 0'))) 1 -PermiteFiledata } "atasamente = '0'"
}
Caz 'negativ: doua linii de paza' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $PazaF @($PazaF, $PazaF))) 1 -PermiteFiledata } $NuDoar
}
Caz 'negativ: Filedata fara -PermiteFiledata (5d) ramane EROARE' {
  Arunca { Assert-StareCuFisiere (Iesire $Baza) 1 } 'asteptat REFUZ ciorna_cu_atasamente'
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Gen1 @('genereaza: False | editor: 1 | raspunsuri: 2 | atasamente in ciorna: 2'))) 2 } 'asteptat REFUZ ciorna_cu_atasamente'
}
Caz 'negativ 5c: trimite Filedata, dar stare de dupa nu dovedeste Filedata' {
  Arunca { Assert-Coerent5c 'filedata' 'cu_atasamente' } 'nu dovedeste campul Filedata'
}

# ---- NEGATIV: alt motiv ----
$Fara = @(Cu (Cu $Baza $CdpZ1 @($CdpZ0)) $G @())
Caz 'alt motiv: elemente nerecunoscute in zona' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Fara $PazaF @('paza ciorna: REFUZ ciorna_necunoscuta stare: 1 element(e) nerecunoscute in zona ciornei - nu trimit (token_upload:x)'))) 1 -PermiteFiledata } $NuDoar
}
Caz 'alt motiv: shadow DOM nevazut de analiza (JS)' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $PazaF @('paza ciorna: REFUZ ciorna_necunoscuta stare: shadow DOM nevazut de analiza (shadow root: pagina 1, zona 1; custom inregistrate in zona 0) - nu trimit'))) 1 -PermiteFiledata } $NuDoar
}
Caz 'alt motiv: ciorna_necitibila / paza OK / fara linie de paza' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $PazaF @('paza ciorna: REFUZ ciorna_necitibila stare: zona de compunere negasita sau editorul principal nu e unic (editoare 2, zone 1) - nu trimit'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $PazaF @('paza ciorna: OK (trimite ar continua)'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $PazaF @())) 1 -PermiteFiledata } $NuDoar
}
Caz 'alt motiv: stare iesita cu cod 1' {
  Arunca { Assert-StareCuFisiere (Iesire $Baza 1) 1 -PermiteFiledata } 'stare a iesit cu codul 1'
}
Caz 'alt motiv 5c: trimite cu 0 / alta linie / linie modificata / iesire goala' {
  Arunca { Get-Refuz5c (Iesire @(('GEM_EROARE ciorna_necunoscuta ' + $Refuz5B)) 0) } 'STOP GRAV'
  Arunca { Get-Refuz5c (Iesire @('GEM_EROARE ciorna_necunoscuta inainte_de_chat_nou: shadow DOM in pagina (CDP: deschise 0, inchise 0, alt tip 0; user-agent in zona 2) - nu trimit') 3) } 'nu e refuzul asteptat'
  Arunca { Get-Refuz5c (Iesire @('GEM_EROARE ciorna_necunoscuta inainte_de_chat_nou: 1 element(e) nerecunoscute in zona ciornei - nu trimit (x)') 3) } 'nu e refuzul asteptat'
  Arunca { Get-Refuz5c (Iesire @(('GEM_EROARE ciorna_necunoscuta ' + $Refuz5B + ' ')) 3) } 'nu e refuzul asteptat'
  Arunca { Get-Refuz5c (Iesire @(('GEM_EROARE ciorna_necunoscuta ' + $Refuz5B), 'GEM_CHAT_URL https://gemini.google.com/app/0123456789abcdef') 3) } 'nu e refuzul asteptat'
  Arunca { Get-Refuz5c (Iesire @() 3) } 'nu e refuzul asteptat'
}

# ---- paritatea cu paza v4.6.7b r2 (formatul liniilor + ordinea verificarilor pe care se sprijina decizia A) ----
Caz 'paritate: gemini_pw.py v4.6.7b r2' {
  if (-not (Test-Path -LiteralPath $GemPw)) { throw "lipseste $GemPw (da -GemPw <gemini_pw.py din commit-ul ef3d511f>)" }
  $h = (Get-FileHash -LiteralPath $GemPw -Algorithm SHA256).Hash.ToUpperInvariant()
  if ($h -cne $GemHashV467b) { throw "$GemPw are $h, nu v4.6.7b r2 (da -GemPw <gemini_pw.py din commit-ul ef3d511f>)" }
  $src = [IO.File]::ReadAllText($GemPw).Replace("`r`n", "`n")
  foreach ($t in @(
      'raise GemEroare("ciorna_necunoscuta", "%s: shadow DOM in pagina (CDP: deschise %d, inchise %d, alt tip %d; user-agent in zona %d)"',
      'spune("shadow root CDP: deschise", umbre["deschise"], "/ inchise", umbre["inchise"], "/ alt tip", umbre["alt_tip"],',
      'spune("user-agent in cardul de atasament:", umbre["ua_atasament"])',
      'spune("  user-agent", loc, "pe", sem)',
      'spune("paza ciorna: REFUZ", e.cod, e.detaliu)',
      'spune("GEM_EROARE", e.cod, e.detaliu)',
      '_paza_ciorna(pg, "inainte_de_chat_nou")',
      ("    verifica_umbre_cdp(umbre, moment)`n    r = verifica_fara_atasamente(info, semn, moment)`n"),
      ('        verifica_umbre_cdp(umbre, "stare")' + "`n" + '        verifica_fara_atasamente(info, semn, "stare")' + "`n"))) {
    if (-not $src.Contains($t)) { throw "lipseste din sursa: $t" }
  }
  # fara campul Filedata paza ar ajunge la numararea atasamentelor (ciorna_cu_atasamente) INAINTEA elementelor nerecunoscute
  $d = $src.IndexOf('def verifica_fara_atasamente(')
  $e = if ($d -ge 0) { $src.IndexOf("`ndef ", $d + 1) } else { -1 }
  $a = if ($d -ge 0) { $src.IndexOf('    if info["atasamente"]:', $d) } else { -1 }
  $b = if ($d -ge 0) { $src.IndexOf('    if info["blocante"]:', $d) } else { -1 }
  if ($d -lt 0 -or $e -lt 0 -or $a -lt $d -or $b -lt $a -or $b -gt $e) { throw 'ordinea din verifica_fara_atasamente nu e atasamente -> blocante' }
}

if ($script:Picate.Count) {
  Write-Host ("EROARE test_pas5_filedata ({0} din {1} picate: {2})" -f $script:Picate.Count, $script:N, ($script:Picate -join '; '))
  exit 1
}
Write-Host ("OK test_pas5_filedata ({0} cazuri)" -f $script:N)
exit 0
