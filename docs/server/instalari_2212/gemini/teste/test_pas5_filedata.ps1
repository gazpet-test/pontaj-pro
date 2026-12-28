# test_pas5_filedata.ps1 - testele deciziei A (Razvan, 22.12.2026) din pas5_test_canal.ps1: la 5b / 5c se accepta si refuzul
# ciorna_necunoscuta, DOAR cand singura cauza e campul de fisier Filedata al incarcatorului. NE-elevat, DOAR CITIRE, nu porneste nimic
# (nici Python, nici Edge, nici jurnalul pasilor):
#   powershell -NoProfile -ExecutionPolicy Bypass -File gemini\teste\test_pas5_filedata.ps1 -IesiriPaza <dosar> [-GemPw <gemini_pw.py v4.6.7c>]
# Functiile si constantele se iau EXACT din pas5_test_canal.ps1 (parserul PowerShell, nu copii). Iesirile `stare` / `trimite` sunt scrise
# aici din surse independente de pas5: jurnalul real 5b (22.12, v4.6.7) + liniile v4.6.7b din testul PR #1493 r2
# (test_5b_real_ramane_necunoscuta: "user-agent in cardul de atasament: 0" si gazda Filedata; REFUZ_5B_V467).
# r2 (Jakarinos NO-GO a688e3ae P3): -IesiriPaza = dosarul scris INAINTE de iesiri_paza_5b.py (iesirile REALE ale lui stare() din paza
# c637bdcb, fara browser, pe fixture-urile testului pazei); fiecare trece prin validatorul din pas5, cu rezultatul asteptat scris de mana
# aici. Fara -IesiriPaza (sau cu un dosar incomplet / alt manifest) testul PICA, nu sare cazurile.
# -GemPw (implicit gemini_pw.py instalat in bin): paritatea formatului liniilor cu paza v4.6.7c (hash-ul trebuie sa fie 6208C95C...;
# inainte de instalare se da copia din commit-ul c637bdcb). v4.6.7c (22.12): paza si testul pazei din c637bdcb; formatul liniilor si
# iesirile reale ale celor 11 scenarii sunt identice cu v4.6.7b r2 (ef3d511f) - se schimba doar hash-urile cerute.
# Iesire: 0 + "OK test_pas5_filedata (N cazuri)" / 1 + "EROARE test_pas5_filedata (K din N picate: ...)". Fisier ASCII.
param([string]$GemPw = 'C:\ProgramData\Gazpet\Paw\bin\gemini_pw.py', [string]$IesiriPaza = '')
$ErrorActionPreference = 'Stop'
$GemHashV467c = '6208C95C149DB71A44778F7FB44B1F403DCA25B1ED40655BCA1450F5BA540998'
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
foreach ($n in @('LinieRefuz5c', 'LiniePazaFiledata', 'LinieRefuz5cFiledata', 'LinieGazdaFiledata', 'TiparZonaFiledata', 'TiparZonaFiledata2', 'LinieNecunoscutInaltime', 'LinieSursaInaltime')) {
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
$NecH = '  necunoscut token_upload:input-area-v2{ui-improvements-phase-1 with-toolbox-drawer input-box-shadow discovery-feed-theme single-line-input lm-input-redesign style trace}'   # jurnal 5b
$SurH = '    sursa valoare_atribut:style=--uploader-height: 112px;'                                                             # jurnal 5b
$Nec1 = 'necunoscute in zona: 1'
$Av1 = 'avertismente in zona (stare, nu blocheaza): 1'
$Av1L = '  avertisment necunoscut atribut_valoare:div{style}'
$Av1S = '    sursa atribut_valoare:style=--initial-input-half-height: 32px;'
$Ce0 = 'contenteditable in pagina in afara zonei: 0'
$Inc = 'incarcator ascuns in zona: 1 | user-agent pe campurile lui de fisier: 3 | campuri de fisier cu fisiere selectate: 0'
$Sh0 = 'shadow root: pagina 0 / zona 0 | custom inregistrate: pagina 0 / zona 0'
$Url = 'URL: https://gemini.google.com/app/0123456789abcdef'
# 5b real (jurnalul pas5_5b din 22.12, iesirea v4.6.7) + cele doua linii pe care v4.6.7b le adauga dupa "incarcator ascuns" (URL anonimizat)
$Baza = @(
  $Url
  'model: Automat'
  $Gen1
  $Zone1
  $Sh0
  $CdpZ1
  $Inc
  $Card0
  $G
  $Ce0
  $Nec1
  $NecH
  $SurH
  $Av1
  $Av1L
  $Av1S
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
Caz 'constante: necunoscutul --uploader-height = liniile reale din jurnalul 5b' {
  Egal $NecH $LinieNecunoscutInaltime 'LinieNecunoscutInaltime'
  Egal $SurH $LinieSursaInaltime 'LinieSursaInaltime'
}
Caz 'constante: tiparul zonei = linia reala 5b (pozitiv) si nimic din jur (negativ)' {
  if ($Zone1 -cnotmatch $TiparZonaFiledata) { throw 'linia reala a zonei nu se potriveste' }
  $zonaCardGol = 'zone compunere: 1 | semne atasament: zona 2 / locator 5 | detalii: div.text-input-field x1, uploader-file-preview x1'   # cardul gol (Jakarinos)
  foreach ($x in @('zone compunere: 1 |', 'zone compunere: 1', ($Zone1 + ' '), (' ' + $Zone1), ($Zone1 + ', x x1'), $zonaCardGol, $Zone1.Replace('locator 5', 'locator 0'),
                   $Zone1.Replace('zona 4', 'zona 5'), $Zone1.Replace('file-preview-chip x1', 'file-preview-chip x2'), $Zone1.ToUpperInvariant(),
                   $Zone1.Replace('div.mat-mdc', 'divXmat-mdc'), $Zone1.Replace('locator 5', 'locator 1000'))) {
    if ($x -cmatch $TiparZonaFiledata) { throw "tiparul accepta: '$x'" }
  }
}
Caz 'pas5: -PermiteFiledata la 5b, 5c-stare si 5d (decizia A extinsa 28.12)' {
  $c = @($ast.FindAll({ param($x) $x -is [Management.Automation.Language.CommandAst] -and $x.GetCommandName() -ceq 'Assert-StareCuFisiere' }, $true) | ForEach-Object { $_.Extent.Text } | Sort-Object)
  Egal ("Assert-StareCuFisiere (Invoke-Gem @('stare') '5b') 1 -PermiteFiledata|Assert-StareCuFisiere (Invoke-Gem @('stare') '5c-stare') 1 -PermiteFiledata|Assert-StareCuFisiere (Invoke-Gem @('stare') '5d') 2 -PermiteFiledata") ($c -join '|') 'apelurile'
}

# ---- 5d: doua fisiere (jurnalul real pas5_5d din 28.12.2026, URL anonimizat, fara avertismentele de decor in plus) ----
$Gen2 = 'genereaza: False | editor: 1 | raspunsuri: 4 | atasamente in ciorna: 2'
$Zone2 = 'zone compunere: 1 | semne atasament: zona 6 / locator 8 | detalii: div.mat-mdc-tooltip-trigger x2, div.text-input-field x1, uploader-file-preview-container.uploader-file-preview-contai x1, uploader-file-preview.file-preview-chip x2'
$Baza2 = @(Cu (Cu $Baza $Gen1 @($Gen2)) $Zone1 @($Zone2))
Caz 'pozitiv 5d: doua fisiere, Filedata singura cauza -> filedata' {
  Egal '' (Get-MotivFiledata $Baza2 2) 'motiv'
  Egal 'filedata' (Assert-StareCuFisiere (Iesire $Baza2) 2 -PermiteFiledata) 'varianta'
}
Caz 'pozitiv 5d: ciorna_cu_atasamente ramane acceptat' {
  $l = @(Cu (Cu (Cu $Baza2 $CdpZ1 @($CdpZ0)) $G @()) $PazaF @('paza ciorna: REFUZ ciorna_cu_atasamente stare: 2 atasament(e) in ciorna - nu trimit'))
  Egal 'cu_atasamente' (Assert-StareCuFisiere (Iesire $l) 2 -PermiteFiledata) 'varianta'
}
# iesirea 5d reala, INTREAGA (28.12.2026, cele 7 avertismente cu sursele lor; doar URL-ul anonimizat)
$Real5d = @(
  'URL: https://gemini.google.com/app/0123456789abcdef'
  'model: Automat'
  'genereaza: False | editor: 1 | raspunsuri: 4 | atasamente in ciorna: 2'
  'zone compunere: 1 | semne atasament: zona 6 / locator 8 | detalii: div.mat-mdc-tooltip-trigger x2, div.text-input-field x1, uploader-file-preview-container.uploader-file-preview-contai x1, uploader-file-preview.file-preview-chip x2'
  'shadow root: pagina 0 / zona 0 | custom inregistrate: pagina 0 / zona 0'
  'shadow root CDP: deschise 0 / inchise 0 / alt tip 0 | user-agent: pagina 5 / zona 1 | documente iframe: 3'
  'incarcator ascuns in zona: 1 | user-agent pe campurile lui de fisier: 3 | campuri de fisier cu fisiere selectate: 0'
  'user-agent in cardul de atasament: 0'
  '  user-agent zona pe input[type=file][name=filedata][tabindex]{aria-hidden multiple style}'
  'contenteditable in pagina in afara zonei: 0'
  'necunoscute in zona: 1'
  '  necunoscut token_upload:input-area-v2{ui-improvements-phase-1 with-toolbox-drawer input-box-shadow discovery-feed-theme single-line-input lm-input-redesign style trace}'
  '    sursa valoare_atribut:style=--uploader-height: 112px;'
  'avertismente in zona (stare, nu blocheaza): 7'
  '  avertisment necunoscut atribut_valoare:input-container{class}'
  '    sursa atribut_valoare:class=hide-on-print input-gradient-overlay edge-to-edge lm-input-redesign grow-input-downwards ng-tns-c994061088-2 input-gradient'
  '  avertisment necunoscut atribut_valoare:button[aria-label=deruleaza in jos][type=button][tabindex]{class}'
  '    sursa atribut_valoare:class=back-to-bottom-fab visible'
  '  avertisment necunoscut atribut_valoare:prompt-flow-bar{class}'
  '    sursa atribut_valoare:class=in-conv-flow-bar ng-tns-c994061088-2 in-conversation ng-star-inserted'
  '  avertisment necunoscut atribut_valoare:div{style}'
  '    sursa atribut_valoare:style=--initial-input-half-height: 32px;'
  '  avertisment necunoscut atribut_valoare:auto-suggest{class}'
  '    sursa atribut_valoare:class=ng-tns-c2774663599-5 ng-tns-c2862290310-4 ng-star-inserted open-upward'
  '  avertisment necunoscut atribut_necunoscut:a[data-test-id=footer-privacy-notice-link][href]{target}'
  '    sursa atribut_necunoscut:target=_blank'
  '  avertisment necunoscut atribut_valoare:span[data-test-id=content]{class}'
  '    sursa atribut_valoare:class=link-content ng-star-inserted'
  'paza ciorna: REFUZ ciorna_necunoscuta stare: shadow DOM in pagina (CDP: deschise 0, inchise 0, alt tip 0; user-agent in zona 1) - nu trimit'
)
Caz 'pozitiv 5d: iesirea reala intreaga din 28.12 -> filedata' {
  Egal '' (Get-MotivFiledata $Real5d 2) 'motiv'
  Egal 'filedata' (Assert-StareCuFisiere (Iesire $Real5d) 2 -PermiteFiledata) 'varianta'
}
Caz 'negativ 5d: numar gresit, zona de la alt numar, alta gazda, alta cauza, linie in plus / lipsa, fara switch, N = 3' {
  Arunca { Assert-StareCuFisiere (Iesire $Baza) 2 -PermiteFiledata } "atasamente = '1'"
  Arunca { Assert-StareCuFisiere (Iesire $Baza2) 1 -PermiteFiledata } "atasamente = '2'"
  $nd = 'nici refuz DOAR din campul Filedata'
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza2 $Zone2 @($Zone1))) 2 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Zone1 @($Zone2))) 1 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza2 $Zone2 @($Zone2.Replace('chip x2', 'chip x3')))) 2 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza2 $Zone2 @($Zone2 + ', video x1'))) 2 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza2 $G @($G, $G))) 2 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza2 $G @('  user-agent zona pe video{}'))) 2 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza2 $Card0 @('user-agent in cardul de atasament: 1'))) 2 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza2 $Nec1 @('necunoscute in zona: 2'))) 2 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire @($Baza2 | Select-Object -SkipLast 1)) 2 -PermiteFiledata } $nd
  Arunca { Assert-StareCuFisiere (Iesire $Baza2) 2 } 'asteptat REFUZ ciorna_cu_atasamente'
  Egal 'decizia A acopera doar 1 sau 2 fisiere in ciorna (N = 3)' (Get-MotivFiledata $Baza2 3) 'N = 3'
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

# ---- r2 (Jakarinos P1 / P2): iesirea INTREAGA, linii ancorate, nimic in plus / lipsa / taiat ----
Caz 'r2 pozitiv: fara necunoscute si fara avertismente (forma din fixture-urile pazei)' {
  Egal 'filedata' (Assert-StareCuFisiere (Iesire @(Cu (Cu (Cu (Cu (Cu $Baza $NecH @()) $SurH @()) $Nec1 @('necunoscute in zona: 0')) $Av1L @()) $Av1S @() | ForEach-Object { if ($_ -ceq $Av1) { 'avertismente in zona (stare, nu blocheaza): 0' } else { $_ } })) 1 -PermiteFiledata) 'varianta'
}
Caz 'r2 pozitiv: avertisment fara linie de sursa / doua avertismente' {
  Egal 'filedata' (Assert-StareCuFisiere (Iesire @(Cu $Baza $Av1S @())) 1 -PermiteFiledata) 'fara sursa'
  Egal 'filedata' (Assert-StareCuFisiere (Iesire @(Cu (Cu $Baza $Av1 @('avertismente in zona (stare, nu blocheaza): 2')) $Av1S @($Av1S, '  avertisment necunoscut atribut_valoare:span{class}'))) 1 -PermiteFiledata) 'doua'
}
Caz 'r2 negativ: linia zonei taiata / fara detalii / cardul gol (Jakarinos)' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Zone1 @('zone compunere: 1 |'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Zone1 @('zone compunere: 1 | semne atasament: zona 4 / locator 5 | detalii: -'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Zone1 @('zone compunere: 1 | semne atasament: zona 2 / locator 5 | detalii: div.text-input-field x1, uploader-file-preview x1'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Zone1 @($Zone1.Replace('locator 5', 'locator 0')))) 1 -PermiteFiledata } $NuDoar
}
Caz 'r2 negativ: Filedata + alt necunoscut (contorul lasat pe 1 / urcat la 2 / in locul inaltimii)' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $SurH @($SurH, '  necunoscut media:video'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu (Cu $Baza $Nec1 @('necunoscute in zona: 2')) $SurH @($SurH, '  necunoscut media:video'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu (Cu $Baza $NecH @('  necunoscut media:video')) $SurH @())) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $SurH @('    sursa valoare_atribut:style=--uploader-height: 224px;'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Nec1 @('necunoscute in zona: 0'))) 1 -PermiteFiledata } $NuDoar
}
Caz 'r2 negativ: o linie de diagnostic lipsa (fiecare pe rand)' {
  foreach ($x in @($Url, 'model: Automat', $Gen1, $Zone1, $Sh0, $CdpZ1, $Inc, $Ce0, $Nec1, $Av1, $PazaF)) {
    $m = $null
    try { $null = Assert-StareCuFisiere (Iesire @(Cu $Baza $x @())) 1 -PermiteFiledata } catch { $m = $_.Exception.Message }
    if ($null -eq $m) { throw "acceptat fara linia: $x" }
  }
}
Caz 'r2 negativ: linie in plus (goala / la final / dublata / necunoscuta)' {
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Ce0 @($Ce0, ''))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @($Baza + @('GEM_CHAT_URL https://gemini.google.com/app/0123456789abcdef'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Sh0 @($Sh0, $Sh0))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Inc @($Inc, 'linie noua: 1'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $Baza $Av1L @($Av1L, $Av1S, $Av1L))) 1 -PermiteFiledata } $NuDoar
}
Caz 'r2 negativ: valori schimbate pe liniile fixe' {
  foreach ($p in @(@($Url, 'URL: https://gemini.google.com.evil/app/0123'), @('model: Automat', 'model: Neon'),
                   @($Gen1, 'genereaza: True | editor: 1 | raspunsuri: 2 | atasamente in ciorna: 1'),
                   @($Sh0, 'shadow root: pagina 1 / zona 0 | custom inregistrate: pagina 0 / zona 0'),
                   @($Inc, 'incarcator ascuns in zona: 1 | user-agent pe campurile lui de fisier: 3 | campuri de fisier cu fisiere selectate: 1'),
                   @($Inc, 'incarcator ascuns in zona: 2 | user-agent pe campurile lui de fisier: 3 | campuri de fisier cu fisiere selectate: 0'),
                   @($Ce0, 'contenteditable in pagina in afara zonei: 1'), @($CdpZ1, $CdpZ1.Replace('documente iframe: 3', 'documente iframe: 3 x')),
                   @($Zone1, ($Zone1 + "`n")), @($Zone1, $Zone1.Replace('x1, uploader-file-preview.', ('x1, uploader-file-preview' + [char]0x2024))),
                   @($PazaF, ($PazaF + ' ')), @($Av1, 'avertismente in zona (stare, nu blocheaza): 2'))) {
    $m = $null
    try { $null = Assert-StareCuFisiere (Iesire @(Cu $Baza $p[0] @($p[1]))) 1 -PermiteFiledata } catch { $m = $_.Exception.Message }
    if ($null -eq $m) { throw "acceptat: $($p[1])" }
  }
}
Caz 'r2 negativ: decizia A doar cu un fisier' {
  if ((Get-MotivFiledata (@(Cu $Baza $Gen1 @('genereaza: False | editor: 1 | raspunsuri: 2 | atasamente in ciorna: 2'))) 2) -ceq '') { throw 'acceptat cu N = 2' }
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

# ---- r2 (Jakarinos P3): iesirile REALE ale pazei c637bdcb (v4.6.7c; iesiri_paza_5b.py, fara browser) prin validatorul din pas5 ----
# Rezultatul asteptat e scris de mana din scenariu (ce s-a pus in pagina), nu din validator: 'filedata' / 'cu_atasamente' = acceptat,
# 'refuz' = Assert-StareCuFisiere -PermiteFiledata arunca (cu fragmentul dat). LIMITE = iesirea identica octet cu octet cu cazul bun.
$TestHashV467c = '3F6F81EB2590D03B03202E3BE789E0BE2913B722DEF68FB207F3F2C3266AF770'      # teste/test_gemini_pw.py din c637bdcb
$Scenarii = [ordered]@{
  'bun_filedata'                    = 'filedata'
  'bun_filedata_inaltime'           = 'filedata'
  'fara_filedata'                   = 'cu_atasamente'
  'card_gol_filedata'               = 'refuz'
  'filedata_plus_necunoscut'        = 'refuz'
  'filedata_plus_necunoscut_singur' = 'refuz'
  'filedata_plus_ua_card'           = 'refuz'
  'filedata_card_imitat'            = 'refuz'
  'ciorna_goala_filedata'           = 'refuz0'
  'limita_card_modificat'           = 'identic:bun_filedata'
  'limita_element_in_zona_drop'     = 'identic:bun_filedata_inaltime'
}
$script:Reale = $null
Caz 'iesiri reale: dosarul + manifestul (paza c637bdcb, toate scenariile, hash-uri)' {
  if (-not $IesiriPaza) { throw 'lipseste -IesiriPaza <dosar> (ruleaza intai teste\iesiri_paza_5b.py)' }
  $man = Join-Path $IesiriPaza 'manifest.txt'
  if (-not (Test-Path -LiteralPath $man)) { throw "lipseste $man" }
  $l = @(Get-Content -LiteralPath $man -Encoding UTF8)
  Egal ('gemini_pw.py ' + $GemHashV467c) $l[0] 'manifest, paza'
  Egal ('test_gemini_pw.py ' + $TestHashV467c) $l[1] 'manifest, testul pazei'
  $asteptat = @($Scenarii.Keys | ForEach-Object { $_ + '.txt' })
  $vazut = @($l | Select-Object -Skip 2 | ForEach-Object { ($_ -split ' ')[0] })
  Egal ($asteptat -join '|') ($vazut -join '|') 'scenariile din manifest'
  $r = @{}
  foreach ($x in @($l | Select-Object -Skip 2)) {
    if (-not ($x -cmatch '^([a-z0-9_]+)\.txt ([0-9A-F]{64})$')) { throw "rand de manifest invalid: $x" }
    $nume, $h = $Matches[1], $Matches[2]
    $f = Join-Path $IesiriPaza ($nume + '.txt')
    Egal $h ((Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToUpperInvariant()) "hash $nume"
    # citite ca in pas5 (Invoke-Proces: Get-Content -Encoding UTF8)
    $r[$nume] = [pscustomobject]@{ hash = $h; out = @(Get-Content -LiteralPath $f -Encoding UTF8) }
  }
  $script:Reale = $r
}
# (Caz ruleaza corpul imediat, deci $scenariu / $ce din bucla sunt cele curente; NU $nume: Caz are parametrul $Nume, iar PowerShell nu tine cont de majuscule - corpul ar vedea eticheta cazului)
foreach ($scenariu in @($Scenarii.Keys)) {
  $ce = $Scenarii[$scenariu]
  Caz ("iesiri reale: $scenariu -> $ce") {
    if ($null -eq $script:Reale) { throw 'iesirile reale nu s-au incarcat (vezi cazul manifestului)' }
    $out = $script:Reale[$scenariu].out
    switch -CaseSensitive -Regex ($ce) {
      '^(filedata|cu_atasamente)$' {
        Egal $ce (Assert-StareCuFisiere (Iesire $out) 1 -PermiteFiledata) 'cu -PermiteFiledata'
        if ($ce -ceq 'filedata') { Arunca { Assert-StareCuFisiere (Iesire $out) 1 } 'asteptat REFUZ ciorna_cu_atasamente' }   # 5d
        else { Egal $ce (Assert-StareCuFisiere (Iesire $out) 1) 'fara -PermiteFiledata' }
      }
      '^refuz$' { Arunca { Assert-StareCuFisiere (Iesire $out) 1 -PermiteFiledata } $NuDoar }
      '^refuz0$' { Arunca { Assert-StareCuFisiere (Iesire $out) 1 -PermiteFiledata } "atasamente = '0'" }
      '^identic:(.+)$' {
        # LIMITA documentata: `stare` v4.6.7b r2 nu deosebeste scenariul de cazul bun -> niciun validator pe `stare` nu-l poate refuza
        Egal ($script:Reale[$Matches[1]].hash) ($script:Reale[$scenariu].hash) "hash fata de $($Matches[1])"
      }
      default { throw "rezultat necunoscut in tabel: $ce" }
    }
  }
}
Caz 'iesiri reale: linia zonei TAIATA in iesirea buna (Jakarinos P2)' {
  if ($null -eq $script:Reale) { throw 'iesirile reale nu s-au incarcat' }
  $b = @($script:Reale['bun_filedata'].out)
  $z = @($b | Where-Object { $_ -clike 'zone compunere:*' })
  if ($z.Count -ne 1) { throw 'iesirea buna nu are exact o linie a zonei' }
  Arunca { Assert-StareCuFisiere (Iesire @(Cu $b $z[0] @('zone compunere: 1 |'))) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @($b | Select-Object -SkipLast 1)) 1 -PermiteFiledata } $NuDoar
  Arunca { Assert-StareCuFisiere (Iesire @($b | Select-Object -First 4)) 1 -PermiteFiledata } $NuDoar
}

# ---- paritatea cu paza v4.6.7c (formatul liniilor + ordinea verificarilor pe care se sprijina decizia A) ----
Caz 'paritate: gemini_pw.py v4.6.7c' {
  if (-not (Test-Path -LiteralPath $GemPw)) { throw "lipseste $GemPw (da -GemPw <gemini_pw.py din commit-ul c637bdcb>)" }
  $h = (Get-FileHash -LiteralPath $GemPw -Algorithm SHA256).Hash.ToUpperInvariant()
  if ($h -cne $GemHashV467c) { throw "$GemPw are $h, nu v4.6.7c (da -GemPw <gemini_pw.py din commit-ul c637bdcb>)" }
  $src = [IO.File]::ReadAllText($GemPw).Replace("`r`n", "`n")
  foreach ($t in @(
      'raise GemEroare("ciorna_necunoscuta", "%s: shadow DOM in pagina (CDP: deschise %d, inchise %d, alt tip %d; user-agent in zona %d)"',
      'spune("shadow root CDP: deschise", umbre["deschise"], "/ inchise", umbre["inchise"], "/ alt tip", umbre["alt_tip"],',
      'spune("user-agent in cardul de atasament:", umbre["ua_atasament"])',
      'spune("  user-agent", loc, "pe", sem)',
      'spune("paza ciorna: REFUZ", e.cod, e.detaliu)',
      'spune("GEM_EROARE", e.cod, e.detaliu)',
      '_paza_ciorna(pg, "inainte_de_chat_nou")',
      '        if n.tag == CHIP or _e_semn(n):',      # r2: de aici LIMITA (zona de drop cu fisier = semn, sarita la necunoscute)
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
