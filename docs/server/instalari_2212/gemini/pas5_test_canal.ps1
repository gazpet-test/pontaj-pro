# pas5_test_canal.ps1 - Gemini v4.6.7c (PR #1493, c637bdcb), pasul 5 din RUNBOOK (NE-elevat): testul de canal pe pagina reala,
# sub-pas cu sub-pas, apoi markerul. Fiecare sub-pas e un apel separat (coordonatoarea il ruleaza, Razvan face pe ecran ce scrie la
# "RAZVAN:"), fara Read-Host:
#   -Pas pregatire                      brief-urile de proba (scurt / mediu / lung) + instructiunile de pornire
#   -Pas 5a -Chat nou|existent          `stare` pe chat NOU, apoi pe un chat EXISTENT: ciorna goala, paza OK, incarcator ascuns 1
#   -Pas 5b                             UN fisier pus de mana in ciorna (netrimis): atasamente 1 + REFUZ ciorna_cu_atasamente
#                                       (sau, decizia A, REFUZ ciorna_necunoscuta cand singura cauza e campul Filedata - vezi mai jos)
#   -Pas 5c                             `trimite` cu fisierul in ciorna: GEM_EROARE ciorna_cu_atasamente inainte_de_chat_nou (sau,
#                                       decizia A, ciorna_necunoscuta din campul Filedata, dovedit de `stare` imediat dupa), nimic trimis
#   -Pas 5d                             al doilea fisier: atasamente 2
#   -Pas 5e -Repetare 1|2|3             fisierele scoase + F5 (de 3 ori, cate un `stare` dupa fiecare F5): ciorna goala, paza OK
#   -Pas 5f -Model Neon|Carbon          alt model ales de mana: GEM_EROARE model_gresit, nimic trimis
#   -Pas 5g                             inapoi pe Automat: doua trimiteri reale ale brief-ului scurt (PAW_GEM_TEST_OK)
#   -Pas 5g2a -Lungime scurt|mediu|lung -Faza pregateste|verifica   captura casetei cu text lipit de mana (doar citire)
#   -Pas 5g2b                           trimiterea brief-ului LUNG si a celui MEDIU
#   -Pas rezumat                        ce a trecut / ce lipseste + lista verificarilor pe ecran
#   -Pas marker -ConfirmEcran DA        markerul canalului (DOAR daca toti sub-pasii au OK in aceasta serie si Razvan a confirmat ecranul)
# Fara marker, lansatorul refuza `gem`, deci probele directe nu se suprapun cu o rulare Paw. Orice rezultat diferit = STOP (fara marker),
# liniile ajung in jurnal pentru chat. Iesire: 0 + "OK pas5_<sub-pas>" / 1 + "EROARE pas5_<sub-pas> <motiv>". Fisier ASCII.
param(
  [Parameter(Mandatory = $true)][ValidateSet('pregatire', '5a', '5b', '5c', '5d', '5e', '5f', '5g', '5g2a', '5g2b', 'rezumat', 'marker')][string]$Pas,
  [ValidateSet('nou', 'existent')][string]$Chat = '',
  [ValidateRange(1, 3)][int]$Repetare = 0,
  [ValidateSet('Neon', 'Carbon')][string]$Model = '',
  [ValidateSet('scurt', 'mediu', 'lung')][string]$Lungime = '',
  [ValidateSet('pregateste', 'verifica')][string]$Faza = '',
  [string]$ConfirmEcran = ''
)
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_v467.ps1')
Start-Jurnal $PSScriptRoot ('pas5_' + $Pas)
$FisStare = Join-Path $PSScriptRoot 'jurnal\pas5_stare.txt'     # "<GemId> <sub-pas> <OK|EROARE> <ora>", ultima linie pe sub-pas castiga
$FisGemId = Join-Path $PSScriptRoot 'jurnal\pas5_gemid.txt'
$DirBrief = 'C:\Users\Public\paw-data\brief'
$DirOut = 'C:\Users\Public\paw-data\out'
$Obligatorii = @('5a-nou', '5a-existent', '5b', '5c', '5d', '5e-1', '5e-2', '5e-3', '5f-Neon', '5f-Carbon', '5g', '5g2a-scurt', '5g2a-mediu', '5g2a-lung', '5g2b')
$LinieRefuz5c = 'GEM_EROARE ciorna_cu_atasamente inainte_de_chat_nou: 1 atasament(e) in ciorna - nu trimit'
$RaspunsAsteptat = 'PAW_GEM_TEST_OK'
# Paza testata: v4.6.7c (PR #1493, head c637bdcb), instalata peste v4.6.7b r2 dupa RUNBOOK-ul din PR (5a pe v4.6.7b r2 a picat pe 22.12:
# butoanele meniului cu _mat-animation-noopable). Liniile lui `stare` au aceeasi forma ca in v4.6.7b r2 (inclusiv "user-agent in cardul de
# atasament: N" si "  user-agent zona|atasament pe <gazda>" de care are nevoie decizia A); cu fisier in ciorna iesirea e identica cu
# v4.6.7b r2 (testul pazei test_5b_5c_5d_pe_pagina_2212_identice_cu_20_12). Markerul: Razvan-v467c.
$GemHashTest = $GemHashV467c
$EtichetaMarker = 'Razvan-v467c'
# Decizia A (Razvan, 22.12.2026): "acceptam la 5b/5c motivul ciorna_necunoscuta cand singura cauza e campul Filedata. Schimbam doar
# scriptul de test, nu codul pazei." Campul <input type="file" name="Filedata"> apare in incarcatorul ascuns dupa "Incarca fisiere" (captura
# reala 22.12); browserul ii pune un shadow root user-agent IN zona, iar paza CDP refuza (corect, nimic nu pleaca) inaintea numararii
# atasamentelor. Se accepta DOAR la 5b / 5c si DOAR cu dovada din `stare` (Get-MotivFiledata): exact acest refuz, cu user-agent in zona 1
# si 0 shadow root-uri deschise / inchise / alt tip; EXACT o linie de gazda, cea a campului Filedata; 0 user-agent in cardul de atasament;
# o zona, un editor si N atasamente (fara Filedata, paza ar ajunge la ciorna_cu_atasamente). Orice alta cauza / linie = EROARE, ca pana acum.
# r2 (Jakarinos NO-GO a688e3ae): Get-MotivFiledata verifica TOATA iesirea lui `stare`, linie cu linie, in ordinea din paza, fiecare linie
# egala exact sau ancorata ^...$: semnele cardului = exact cele 4 ale cardului real (cardul gol / imitat = alta linie), necunoscutele = 0 sau
# EXACT perechea --uploader-height (jurnalul real 5b; vine cu fisierul din ciorna, decizia 22.11 de la 5e), nimic in plus / lipsa / taiat.
# LIMITA (nu se poate inchide din test): `stare` v4.6.7b r2 nu arata daca cardul e recunoscut INTREG (_e_card_recunoscut) si nu
# analizeaza zona de drop cand are fisier (e "semn", sarita intreaga); doua iesiri reale identice octet cu octet cu cazul bun o arata
# (teste\iesiri_paza_5b.py: limita_card_modificat, limita_element_in_zona_drop). Inchiderea cere o linie noua in `stare` (#1493).
$LiniePazaFiledata = 'paza ciorna: REFUZ ciorna_necunoscuta stare: shadow DOM in pagina (CDP: deschise 0, inchise 0, alt tip 0; user-agent in zona 1) - nu trimit'
$LinieRefuz5cFiledata = 'GEM_EROARE ciorna_necunoscuta inainte_de_chat_nou: shadow DOM in pagina (CDP: deschise 0, inchise 0, alt tip 0; user-agent in zona 1) - nu trimit'
$LinieGazdaFiledata = '  user-agent zona pe input[type=file][name=filedata][tabindex]{aria-hidden multiple style}'
$TiparZonaFiledata = '^zone compunere: 1 \| semne atasament: zona 4 / locator [1-9][0-9]{0,2} \| detalii: div\.mat-mdc-tooltip-trigger x1, div\.text-input-field x1, uploader-file-preview-container\.uploader-file-preview-contai x1, uploader-file-preview\.file-preview-chip x1$'
# Decizia A, extinsa la 5d (Razvan, 28.12.2026): acelasi refuz si cu DOUA fisiere in ciorna, cu aceeasi dovada linie cu linie; difera
# doar numarul de atasamente (2) si linia zonei (jurnalul real 5d din 28.12: cardul si tooltip-ul de doua ori, semne in zona 6).
$TiparZonaFiledata2 = '^zone compunere: 1 \| semne atasament: zona 6 / locator [1-9][0-9]{0,2} \| detalii: div\.mat-mdc-tooltip-trigger x2, div\.text-input-field x1, uploader-file-preview-container\.uploader-file-preview-contai x1, uploader-file-preview\.file-preview-chip x2$'
$LinieNecunoscutInaltime = '  necunoscut token_upload:input-area-v2{ui-improvements-phase-1 with-toolbox-drawer input-box-shadow discovery-feed-theme single-line-input lm-input-redesign style trace}'
$LinieSursaInaltime = '    sursa valoare_atribut:style=--uploader-height: 112px;'

function Get-GemId {
  if (-not (Test-Path -LiteralPath $FisGemId)) { throw 'lipseste seria de test: ruleaza intai -Pas pregatire' }
  $g = (Get-Content -LiteralPath $FisGemId -Raw).Trim()
  if ($g -notmatch '^\d{8}-\d{6}$') { throw 'pas5_gemid.txt invalid' }
  $g
}
function Get-Briefuri([string]$g) {
  @{ scurt = "$DirBrief\gem-canal-$g.md"; mediu = "$DirBrief\gem-canal-mediu-$g.md"; lung = "$DirBrief\gem-canal-lung-$g.md" }
}
function Set-Rezultat([string]$g, [string]$cheie, [bool]$ok) {
  [IO.File]::AppendAllText($FisStare, ('{0} {1} {2} {3}' -f $g, $cheie, $(if ($ok) { 'OK' } else { 'EROARE' }), (Get-Date -Format o)) + "`r`n", (New-Object Text.UTF8Encoding $false))
}
function Get-Rezultate([string]$g) {
  $r = @{}
  if (Test-Path -LiteralPath $FisStare) {
    foreach ($l in @(Get-Content -LiteralPath $FisStare)) { $p = $l -split ' '; if ($p.Count -ge 3 -and $p[0] -eq $g) { $r[$p[1]] = $p[2] } }
  }
  $r
}
function Assert-Instalat {
  $h = Get-Sha "$Bin\gemini_pw.py"
  if ($h -ne $GemHashTest) { throw "gemini_pw.py instalat = $h, nu v4.6.7c (6208C95C...; instalarea v4.6.7c din RUNBOOK-ul PR #1493 nu e facuta?)" }
}
function Invoke-Gem([string[]]$Argumente, [string]$Eticheta, [int]$TimeoutS = 300) {
  $r = Invoke-Proces $Python (@("$Bin\gemini_pw.py") + $Argumente) $Eticheta $TimeoutS
  J ("gemini_pw.py {0}: cod {1}" -f ($Argumente -join ' '), $r.cod)
  J-Linii $r.out
  if (@($r.err).Count) { J-Linii $r.err '  ! ' }
  $r
}
# liniile din `stare` (formatul din gemini_pw.py v4.6.7, functia stare)
function Get-Stare($out) {
  $s = @{ paza = @($out | Where-Object { $_ -clike 'paza ciorna:*' }); necunoscut = @($out | Where-Object { $_ -clike '  necunoscut *' }) }
  foreach ($l in @($out)) {
    if ($l -cmatch '^model: (.*)$') { $s.model = $Matches[1].Trim() }
    if ($l -cmatch '^genereaza: (\S+) \| editor: (\d+) \| raspunsuri: (\d+) \| atasamente in ciorna: (\S+)$') { $s.genereaza = $Matches[1]; $s.atasamente = $Matches[4] }
    if ($l -cmatch '^shadow root CDP: .*\| user-agent: pagina (\d+) / zona (\d+) \|') { $s.ua_zona = [int]$Matches[2] }
    if ($l -cmatch '^incarcator ascuns in zona: (\d+) \| user-agent pe campurile lui de fisier: (\d+) \| campuri de fisier cu fisiere selectate: (\S+)$') { $s.incarcator = [int]$Matches[1]; $s.ua_incarcator = [int]$Matches[2]; $s.selectate = $Matches[3] }
    if ($l -cmatch '^contenteditable in pagina in afara zonei: (\d+)$') { $s.editabile = [int]$Matches[1] }
    if ($l -cmatch '^necunoscute in zona: (\d+)$') { $s.necunoscute = [int]$Matches[1] }
  }
  $s
}
function Assert-Camp($s, [string]$k, $v) {
  if (-not $s.ContainsKey($k)) { throw "linia pentru '$k' lipseste din stare (forma iesirii s-a schimbat?) - STOP" }
  if ([string]$s[$k] -cne [string]$v) { throw ("{0} = '{1}', asteptat '{2}'" -f $k, $s[$k], $v) }
}
# ciorna GOALA: Automat, nu genereaza, 0 atasamente, incarcatorul ascuns recunoscut (1), user-agent doar pe campurile lui, paza OK
function Assert-StareGoala($r) {
  if ($r.cod -ne 0) { throw "stare a iesit cu codul $($r.cod)" }
  $s = Get-Stare $r.out
  Assert-Camp $s 'model' 'Automat'
  Assert-Camp $s 'genereaza' 'False'
  Assert-Camp $s 'atasamente' '0'
  Assert-Camp $s 'necunoscute' 0
  Assert-Camp $s 'editabile' 0
  Assert-Camp $s 'ua_zona' 0
  Assert-Camp $s 'selectate' '0'
  if (-not $s.ContainsKey('incarcator')) { throw 'linia "incarcator ascuns in zona" lipseste - STOP' }
  if ($s.incarcator -ne 1) { throw "incarcator ascuns in zona: $($s.incarcator) cu ciorna goala = Gemini a schimbat din nou meniul - STOP, liniile necunoscut + sursa la chat" }
  if ($s.necunoscut.Count) { throw "$($s.necunoscut.Count) linii 'necunoscut' - STOP, liniile + sursa la chat" }
  if ($s.paza.Count -ne 1 -or $s.paza[0] -cne 'paza ciorna: OK (trimite ar continua)') { throw "paza ciorna: '$($s.paza -join ' / ')' (asteptat exact o linie OK)" }
}
# Decizia A: '' daca iesirea lui `stare` dovedeste ca SINGURA cauza a refuzului ciorna_necunoscuta e campul Filedata; altfel primul motiv.
# r2: TOATA iesirea, linie cu linie, in ordinea din stare() (gemini_pw.py v4.6.7b r2): nicio linie lipsa, in plus, dublata sau taiata;
# fiecare linie egala exact (eq:) sau potrivita pe un tipar ancorat ^...$ (re:), sensibil la majuscule, doar cifre ASCII [0-9].
function Get-MotivFiledata($out, [int]$N) {
  if ($N -ne 1 -and $N -ne 2) { return "decizia A acopera doar 1 sau 2 fisiere in ciorna (N = $N)" }
  $zonaN = if ($N -eq 2) { $TiparZonaFiledata2 } else { $TiparZonaFiledata }
  $o = @($out | ForEach-Object { [string]$_ })
  if (@($o | Where-Object { $_ -clike 'user-agent in cardul de atasament:*' }).Count -eq 0) { return "lipseste linia 'user-agent in cardul de atasament' (paza instalata nu e v4.6.7b r2)" }
  for ($k = 0; $k -lt $o.Count; $k++) { if ($o[$k] -cmatch '[^\x20-\x7E]') { return "linia $($k + 1) are caractere in afara ASCII tiparibil" } }
  $fix = @(
    're:^URL: https://gemini\.google\.com/app(/[0-9a-fA-F]+)?$',
    'eq:model: Automat',
    ('re:^genereaza: False \| editor: 1 \| raspunsuri: [0-9]{1,4} \| atasamente in ciorna: ' + $N + '$'),
    ('re:' + $zonaN),
    'eq:shadow root: pagina 0 / zona 0 | custom inregistrate: pagina 0 / zona 0',
    're:^shadow root CDP: deschise 0 / inchise 0 / alt tip 0 \| user-agent: pagina [1-9][0-9]{0,2} / zona 1 \| documente iframe: [0-9]{1,3}$',
    'eq:incarcator ascuns in zona: 1 | user-agent pe campurile lui de fisier: 3 | campuri de fisier cu fisiere selectate: 0',
    'eq:user-agent in cardul de atasament: 0',
    ('eq:' + $LinieGazdaFiledata),
    'eq:contenteditable in pagina in afara zonei: 0')
  $i = 0
  foreach ($f in $fix) {
    $v = $f.Substring(3)
    if ($i -ge $o.Count) { return "iesire incompleta: lipseste linia $($i + 1) (asteptat '$v')" }
    $ok = if ($f.StartsWith('eq:')) { $o[$i] -ceq $v } else { $o[$i] -cmatch $v }
    if (-not $ok) { return "linia $($i + 1): '$($o[$i])' (asteptat '$v')" }
    $i++
  }
  # necunoscutele blocante: 0, sau EXACT perechea --uploader-height (jurnalul real 5b); orice alta linie / numar = refuz
  if ($i -lt $o.Count -and $o[$i] -ceq 'necunoscute in zona: 0') { $i++ }
  elseif (($i + 2) -lt $o.Count -and $o[$i] -ceq 'necunoscute in zona: 1' -and $o[$i + 1] -ceq $LinieNecunoscutInaltime -and $o[$i + 2] -ceq $LinieSursaInaltime) { $i += 3 }
  else { return "necunoscute: '$(@($o | Where-Object { $_ -clike 'necunoscute in zona:*' -or $_ -clike '  necunoscut *' }) -join ' / ')' (asteptat 0 sau doar --uploader-height)" }
  # avertismentele (decor, nu blocheaza): antetul cu K, apoi EXACT K intrari, fiecare cu cel mult o linie de sursa
  if ($i -lt $o.Count -and $o[$i] -cmatch '^avertismente in zona \(stare, nu blocheaza\): ([0-9]{1,2})$') { $k = [int]$Matches[1]; $i++ }
  else { return "linia $($i + 1): asteptat antetul avertismentelor" }
  for ($j = 0; $j -lt $k; $j++) {
    if ($i -ge $o.Count -or $o[$i] -cnotmatch '^  avertisment necunoscut [!-~].*$') { return "avertismentul $($j + 1) din $k lipseste sau are alta forma" }
    $i++
    if ($i -lt $o.Count -and $o[$i].StartsWith('    sursa ')) {
      if ($o[$i] -cnotmatch '^    sursa [!-~].*$') { return "linia $($i + 1): sursa avertismentului are alta forma" }
      $i++
    }
  }
  # la final DOAR linia de paza Filedata (ultima linie a iesirii)
  if ($i -ne ($o.Count - 1) -or $o[$i] -cne $LiniePazaFiledata) { return "dupa avertismente asteptat doar linia de paza Filedata: '$(@($o | Select-Object -Skip $i) -join ' / ')'" }
  return ''
}
# ciorna cu N fisiere puse de mana: exact N atasamente si refuz ciorna_cu_atasamente. -PermiteFiledata (DOAR 5b / 5c / 5d, decizia A): si
# refuzul ciorna_necunoscuta, cand Get-MotivFiledata dovedeste ca singura cauza e campul Filedata. Intoarce 'cu_atasamente' / 'filedata'.
function Assert-StareCuFisiere($r, [int]$N, [switch]$PermiteFiledata) {
  if ($r.cod -ne 0) { throw "stare a iesit cu codul $($r.cod)" }
  $s = Get-Stare $r.out
  Assert-Camp $s 'atasamente' ([string]$N)
  if ($s.paza.Count -eq 1 -and $s.paza[0] -clike 'paza ciorna: REFUZ ciorna_cu_atasamente*') { return 'cu_atasamente' }
  if (-not $PermiteFiledata) { throw "paza ciorna: '$($s.paza -join ' / ')' (asteptat REFUZ ciorna_cu_atasamente)" }
  $m = Get-MotivFiledata $r.out $N
  if ($m) { throw "paza ciorna: '$($s.paza -join ' / ')' - nici ciorna_cu_atasamente, nici refuz DOAR din campul Filedata ($m) - STOP, liniile la chat" }
  return 'filedata'
}
# 5c: refuzul lui `trimite` (ultima linie): 'cu_atasamente' / 'filedata'; iesire 0 sau alta linie = EROARE
function Get-Refuz5c($r) {
  if ($r.cod -eq 0) { throw 'trimite a iesit cu 0 cu un fisier in ciorna - STOP GRAV, NU pune marker, la chat' }
  $ult = if (@($r.out).Count) { [string]@($r.out)[-1] } else { '' }
  if ($ult -ceq $LinieRefuz5c) { return 'cu_atasamente' }
  if ($ult -ceq $LinieRefuz5cFiledata) { return 'filedata' }
  throw "ultima linie nu e refuzul asteptat: '$ult'"
}
# 5c: refuzul Filedata al lui `trimite` nu-si arata gazda; se accepta doar daca `stare` de imediat dupa dovedeste campul Filedata
function Assert-Coerent5c([string]$Trimite, [string]$Stare) {
  if ($Trimite -ceq 'filedata' -and $Stare -cne 'filedata') { throw "trimite a refuzat cu ciorna_necunoscuta, dar stare de dupa nu dovedeste campul Filedata ca singura cauza ($Stare) - STOP, liniile la chat" }
}
# trimitere reala: cod 0, nicio GEM_EROARE, ultima linie GEM_CHAT_URL, raspunsul contine textul cerut
function Assert-Trimis($r, [string]$Ce) {
  if ($r.cod -ne 0) { throw "${Ce}: cod de iesire $($r.cod)" }
  if (@($r.out | Where-Object { $_ -match '^GEM_EROARE' }).Count) { throw "${Ce}: GEM_EROARE" }
  if (@($r.out).Count -eq 0 -or @($r.out)[-1] -notmatch '^GEM_CHAT_URL https://gemini\.google\.com/app/[0-9a-fA-F]+$') { throw "${Ce}: lipseste linia finala GEM_CHAT_URL" }
  if (@($r.out | Where-Object { $_ -match $RaspunsAsteptat }).Count -eq 0) { throw "${Ce}: raspunsul nu contine $RaspunsAsteptat" }
  if (@($r.out | Where-Object { $_ -cmatch '^GEM_MODEL: (Gemini )?Automat$' }).Count -ne 1) { throw "${Ce}: lipseste GEM_MODEL: Automat" }
}

$cheie = $Pas
try {
  if ($Pas -eq 'pregatire') {
    Assert-Instalat
    if ((Test-Path -LiteralPath $GemMarker) -and ((Get-Content -LiteralPath $GemMarker -Raw) -match $GemHashTest)) { throw 'markerul v4.6.7c exista deja (canalul e validat) - nimic de facut' }
    $g = Get-Date -Format 'yyyyMMdd-HHmmss'
    $b = Get-Briefuri $g
    'Raspunde exact: PAW_GEM_TEST_OK' | Set-Content -LiteralPath $b.scurt -Encoding ASCII
    $umplutura = @(1..160 | ForEach-Object { 'Linia {0:D3} a unui brief lung de proba, doar text simplu; nu raspunde la ea, citeste mai departe.' -f $_ })
    (@('Test de canal cu brief lung. Ignora liniile numerotate de mai jos.') + $umplutura + @('Raspunde exact: PAW_GEM_TEST_OK')) | Set-Content -LiteralPath $b.lung -Encoding ASCII
    @('Test de canal cu brief mediu.', 'Linia 1 de proba.', 'Linia 2 de proba.', 'Linia 3 de proba.', 'Raspunde exact: PAW_GEM_TEST_OK') | Set-Content -LiteralPath $b.mediu -Encoding ASCII
    if ((Get-Item -LiteralPath $b.lung).Length -lt 10000) { throw 'brief-ul lung are sub 10 KB' }
    Set-Content -LiteralPath $FisGemId -Value $g -Encoding ASCII
    J "serie de test noua: $g (brief-uri in $DirBrief)"
    J 'RAZVAN: in Edge 9333 (fereastra cu WhatsApp + Gemini) lasa UN SINGUR tab Gemini; alege din selectorul de moduri AUTOMAT (pagina noua porneste pe Neon); chat nou, ciorna goala. Apoi: -Pas 5a -Chat nou'
  } else {
    $g = Get-GemId
    $b = Get-Briefuri $g
    if ($Pas -ne 'rezumat') { Assert-Instalat }
    switch ($Pas) {
      '5a' {
        if (-not $Chat) { throw 'lipseste -Chat nou|existent' }
        $cheie = "5a-$Chat"
        Assert-StareGoala (Invoke-Gem @('stare') $cheie)
        if ($Chat -eq 'nou') { J 'RAZVAN: deschide acum un chat EXISTENT din istoricul Gemini (tot Automat, ciorna goala). Apoi: -Pas 5a -Chat existent' }
        else { J 'RAZVAN: pune de mana UN fisier mic (.txt) in ciorna, FARA sa trimiti. Apoi: -Pas 5b' }
      }
      '5b' {
        $v = Assert-StareCuFisiere (Invoke-Gem @('stare') '5b') 1 -PermiteFiledata
        J "5b: refuz $v $(if ($v -ceq 'filedata') { '(decizia A: ciorna_necunoscuta, singura cauza = campul Filedata)' } else { '(ciorna_cu_atasamente)' })"
        J 'Urmeaza -Pas 5c (incearca trimiterea cu fisierul in ciorna: trebuie refuzata, fara chat nou)'
      }
      '5c' {
        $vt = Get-Refuz5c (Invoke-Gem @('trimite', $b.scurt, '120') '5c-trimite' 300)
        $vs = Assert-StareCuFisiere (Invoke-Gem @('stare') '5c-stare') 1 -PermiteFiledata
        Assert-Coerent5c $vt $vs
        J "5c: trimite refuzat ($vt), stare de dupa: $vs"
        J 'RAZVAN (pe ecran): NU s-a deschis chat nou, nu a plecat niciun mesaj, fisierul e tot in ciorna. Apoi pune AL DOILEA fisier in ciorna si: -Pas 5d'
      }
      '5d' {
        $v = Assert-StareCuFisiere (Invoke-Gem @('stare') '5d') 2 -PermiteFiledata
        J "5d: refuz $v, 2 atasamente"
        J 'RAZVAN: scoate AMBELE fisiere de mana, apoi F5 (reincarca pagina). Apoi: -Pas 5e -Repetare 1 (F5 de 3 ori in total, cate un 5e dupa fiecare)'
      }
      '5e' {
        if ($Repetare -lt 1) { throw 'lipseste -Repetare 1|2|3' }
        $cheie = "5e-$Repetare"
        $r = Invoke-Gem @('stare') $cheie
        if (@($r.out | Where-Object { $_ -like '*--uploader-height*' }).Count) { throw 'style --uploader-height ramas (pagina nereincarcata): fa F5 si repeta acelasi -Repetare (refuz fals, dar sigur)' }
        Assert-StareGoala $r
        if ($Repetare -lt 3) { J ("RAZVAN: inca un F5, apoi: -Pas 5e -Repetare {0}" -f ($Repetare + 1)) }
        else { J 'RAZVAN: alege de mana modul NEON in selector (ciorna goala). Apoi: -Pas 5f -Model Neon' }
      }
      '5f' {
        if (-not $Model) { throw 'lipseste -Model Neon|Carbon' }
        $cheie = "5f-$Model"
        $r = Invoke-Gem @('trimite', $b.scurt, '120') $cheie 300
        if ($r.cod -eq 0) { throw "trimite a mers pe modelul $Model - STOP GRAV, NU pune marker, la chat" }
        $ult = [string]@($r.out)[-1]
        if ($ult -notmatch ("^GEM_EROARE model_gresit afisat: '.*" + $Model + ".*', cerut: Automat$")) { throw "ultima linie nu e model_gresit pe ${Model}: '$ult'" }
        if ($Model -eq 'Neon') { J 'RAZVAN: alege de mana CARBON. Apoi: -Pas 5f -Model Carbon' } else { J 'RAZVAN: revino de mana la AUTOMAT (ciorna goala). Apoi: -Pas 5g' }
      }
      '5g' {
        foreach ($i in 1, 2) {
          Assert-Trimis (Invoke-Gem @('trimite', $b.scurt, '120') "5g-$i" 300) "Trimiterea $i"
          J "Trimiterea ${i}: OK"
        }
        J 'RAZVAN (pe ecran): chat nou in ACELASI tab de fiecare data, fara taburi create / inchise. Apoi: -Pas 5g2a -Lungime scurt -Faza pregateste'
      }
      '5g2a' {
        if (-not $Lungime -or -not $Faza) { throw 'lipseste -Lungime scurt|mediu|lung si -Faza pregateste|verifica' }
        $cheie = "5g2a-$Lungime"
        if ((Get-Sha "$Source\diag\captura_caseta.py") -ne $DiagHash) { throw 'diag\captura_caseta.py nu e cel revizuit' }
        if ($Faza -eq 'pregateste') {
          $text = switch ($Lungime) { 'scurt' { 'Test de captura, o linie, NU se trimite.' } 'mediu' { Get-Content -LiteralPath $b.mediu -Raw } 'lung' { Get-Content -LiteralPath $b.lung -Raw } }
          Set-Clipboard -Value $text
          J "textul '$Lungime' e in clipboard. RAZVAN: Ctrl+V in ciorna Gemini, FARA Enter. Apoi: -Pas 5g2a -Lungime $Lungime -Faza verifica"
          $cheie = "5g2a-$Lungime-pregatit"
        } else {
          $cap = Invoke-Proces $Python @("$Source\diag\captura_caseta.py", $Lungime) "captura_$Lungime" 300
          $st = Invoke-Gem @('stare') "stare_caseta_$Lungime"
          @($cap.out) | Set-Content -LiteralPath "$DirOut\captura_caseta_${Lungime}_$g.json" -Encoding ASCII
          @($st.out) | Set-Content -LiteralPath "$DirOut\stare_caseta_${Lungime}_$g.txt" -Encoding ASCII
          J "capturile: $DirOut\captura_caseta_${Lungime}_$g.json + stare_caseta_${Lungime}_$g.txt"
          J 'RAZVAN: goleste acum ciorna de mana (Ctrl+A, Delete).'
          if ($cap.cod -ne 0 -or @($cap.out).Count -eq 0 -or @($cap.out)[-1] -cne "CAPTURA_GATA $Lungime") { throw "captura nu s-a terminat (cod $($cap.cod)) - STOP, fisierele la chat" }
          if ($st.cod -ne 0) { throw "stare a iesit cu codul $($st.cod) - STOP, fisierele la chat" }
          if (@($st.out | Where-Object { $_ -match '^  necunoscut ' }).Count) { throw 'necunoscute in caseta - STOP, capturile la chat' }
          if (@($st.out | Where-Object { $_ -clike 'paza ciorna:*' }).Count -ne 1) { throw "stare nu are exact o linie 'paza ciorna:' - STOP" }
          if (@($st.out | Where-Object { $_ -ceq 'paza ciorna: OK (trimite ar continua)' }).Count -ne 1) { throw "lipseste 'paza ciorna: OK (trimite ar continua)' - STOP, capturile la chat" }
          $urm = @{ scurt = '-Pas 5g2a -Lungime mediu -Faza pregateste'; mediu = '-Pas 5g2a -Lungime lung -Faza pregateste'; lung = '-Pas 5g2b' }
          Set-Clipboard -Value ' '
          J ("Urmeaza (dupa ce ciorna e goala): " + $urm[$Lungime])
        }
      }
      '5g2b' {
        $rez = Get-Rezultate $g
        foreach ($k in '5g2a-scurt', '5g2a-mediu', '5g2a-lung') { if ($rez[$k] -ne 'OK') { throw "5g2b cere intai $k = OK (5g2a e STOP inainte de 5g2b)" } }
        foreach ($k in 'lung', 'mediu') {
          Assert-Trimis (Invoke-Gem @('trimite', $b[$k], '180') "5g2b-$k" 400) "5g2b $k"
          J "5g2b ${k}: OK"
        }
        J 'RAZVAN (pe ecran): chat nou in ACELASI tab, brief-ul intreg in mesajul trimis, niciun fisier. Apoi: -Pas rezumat, iar daca totul e OK: -Pas marker -ConfirmEcran DA'
      }
      'rezumat' {
        $rez = Get-Rezultate $g
        foreach ($k in $Obligatorii) { J ("  {0,-12} {1}" -f $k, $(if ($rez.ContainsKey($k)) { $rez[$k] } else { 'NERULAT' })) }
        J 'Verificari PE ECRAN (le confirma Razvan, apoi -Pas marker -ConfirmEcran DA):'
        J '  5c: nu s-a deschis chat nou, nimic trimis, fisierul a ramas in ciorna'
        J '  5f: nimic trimis pe Neon / Carbon'
        J '  5g / 5g2b: chat nou in ACELASI tab, fara taburi create sau inchise; brief-ul intreg in mesaj, niciun fisier'
        $cheie = 'rezumat-afisat'
      }
      'marker' {
        if ($ConfirmEcran -cne 'DA') { throw 'markerul cere -ConfirmEcran DA (Razvan a vazut pe ecran verificarile din -Pas rezumat)' }
        $rez = Get-Rezultate $g
        $lips = @($Obligatorii | Where-Object { $rez[$_] -ne 'OK' })
        if ($lips.Count) { throw ('sub-pasi fara OK in seria ' + $g + ': ' + ($lips -join ', ') + ' - fara marker') }
        $GemHash = Get-Sha "$Bin\gemini_pw.py"
        if ($GemHash -ne $GemHashTest) { throw 'gemini_pw.py instalat nu e cel revizuit (v4.6.7c)' }
        Set-Content -LiteralPath $GemMarker -Value ('CANAL_VALIDAT ' + $GemHash + ' ' + (Get-Date -Format o) + ' ' + $EtichetaMarker) -Encoding ASCII
        J "MARKER scris: $GemMarker ($EtichetaMarker). Urmeaza pas6_smoke.ps1"
      }
    }
  }
  if ($Pas -ne 'pregatire') { Set-Rezultat $g $cheie $true }
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  if ($Pas -notin @('pregatire', 'rezumat', 'marker') -and (Get-Variable -Name g -ErrorAction SilentlyContinue) -and $g) { Set-Rezultat $g $cheie $false }
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
