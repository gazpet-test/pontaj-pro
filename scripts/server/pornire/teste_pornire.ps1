# teste_pornire.ps1 - teste pentru pornire_lib.ps1, porneste_tot.ps1 si verifica_pornire.ps1. NU porneste Edge real, NU deschide taburi
# reale, NU porneste sarcini: partea B foloseste un server CDP FALS (test_fals_cdp.mjs) pe 127.0.0.1:9398, partea C componente inexistente.
# Rulare: powershell -NoProfile -ExecutionPolicy Bypass -File teste_pornire.ps1        Iesire: 0 = toate trec, 1 = ceva pica.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$aici = Split-Path -Parent $MyInvocation.MyCommand.Path
$Simulare = $false
. (Join-Path $aici 'porneste_tot.ps1')     # incarca pornire_lib + functiile porneste_tot, fara rularea principala
$script:pica = 0; $script:trec = 0
function Verifica([string]$nume, [bool]$cond) { if ($cond) { $script:trec++ } else { $script:pica++; Write-Output "PICA: $nume" } }
function Ob($h) { [pscustomobject]$h }

# ===================================================== A. functii pure =====================================================
$ex = Get-Content -LiteralPath (Join-Path $aici 'componente.exemplu.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Verifica 'exemplul de config e valid' (@(Test-ConfigPornire $ex).Count -eq 0)
$real = Join-Path $aici 'componente.json'
if (Test-Path -LiteralPath $real) { Verifica 'config-ul local e valid' (@(Test-ConfigPornire (Get-Content -LiteralPath $real -Raw -Encoding UTF8 | ConvertFrom-Json)).Count -eq 0) }

function CuMutatie([scriptblock]$m) { $c = Get-Content -LiteralPath (Join-Path $aici 'componente.exemplu.json') -Raw -Encoding UTF8 | ConvertFrom-Json; & $m $c; @(Test-ConfigPornire $c).Count }
Verifica 'config: versiune 2 refuzata' ((CuMutatie { param($c) $c.versiune = 2 }) -gt 0)
Verifica 'config: tip necunoscut refuzat' ((CuMutatie { param($c) $c.componente[1].tip = 'altceva' }) -gt 0)
Verifica 'config: id dublat refuzat' ((CuMutatie { param($c) $c.componente[2].id = 'retea' }) -gt 0)
Verifica 'config: port CDP dublat refuzat' ((CuMutatie { param($c) $c.componente[3].port = 9333 }) -gt 0)
Verifica 'config: port CDP in afara plajei refuzat' ((CuMutatie { param($c) $c.componente[2].port = 80 }) -gt 0)
Verifica 'config: tab http refuzat' ((CuMutatie { param($c) $c.componente[2].taburi[0].url = 'http://web.whatsapp.com/' }) -gt 0)
Verifica 'config: url pe alta gazda decat potrivirea refuzat' ((CuMutatie { param($c) $c.componente[2].taburi[0].url = 'https://evil.example/' }) -gt 0)
Verifica 'config: cale_contine absenta din url refuzata' ((CuMutatie { param($c) $c.componente[2].taburi[2].url = 'https://chatgpt.com/c/ALTA' }) -gt 0)
Verifica 'config: minim > maxim refuzat' ((CuMutatie { param($c) $c.componente[2].taburi[0].minim = 2 }) -gt 0)
Verifica 'config: obligatoriu ne-boolean refuzat' ((CuMutatie { param($c) $c.componente[0].obligatoriu = 'da' }) -gt 0)
Verifica 'config: lacat_wa necunoscut refuzat' ((CuMutatie { param($c) $c.componente[2].lacat_wa = 'altcineva' }) -gt 0)
Verifica 'config: regex invalid refuzat' ((CuMutatie { param($c) $c.componente[5].potrivire_comanda = '(' }) -gt 0)
Verifica 'config: profil cu ghilimele refuzat' ((CuMutatie { param($c) $c.componente[2].profil = 'C:\a"b' }) -gt 0)
Verifica 'config: cale UNC refuzata' ((CuMutatie { param($c) ($c.componente | Where-Object { $_.tip -eq 'cale' } | Select-Object -First 1).cale = '\\nas\share' }) -gt 0)

Verifica 'profil fara ghilimele' ((Get-ProfilDinComanda 'msedge.exe --remote-debugging-port=9333 --user-data-dir=C:\Users\X\edge-cdp --no-first-run') -eq 'C:\Users\X\edge-cdp')
Verifica 'profil cu ghilimele si spatii' ((Get-ProfilDinComanda 'msedge.exe --user-data-dir="C:\Users\X Y\edge cdp\" --x') -eq 'C:\Users\X Y\edge cdp')
Verifica 'profil lipsa' ((Get-ProfilDinComanda 'msedge.exe --no-first-run') -eq '')
Verifica 'profil: comparatie fara majuscule / slash final' (Test-AcelasiProfil 'C:\users\x\EDGE-CDP\' 'C:\Users\X\edge-cdp')
Verifica 'profil: prefix nu e acelasi profil' (-not (Test-AcelasiProfil 'C:\Users\X\edge-cdp2' 'C:\Users\X\edge-cdp'))
Verifica 'edge copil nu e principal' (-not (Test-EdgePrincipal 'msedge.exe --type=renderer --user-data-dir=C:\a'))
Verifica 'edge principal' (Test-EdgePrincipal 'msedge.exe --user-data-dir=C:\a')

Verifica 'edge: nimic -> PORNESTE' ((Get-DecizieEdge @() @()) -eq 'PORNESTE')
Verifica 'edge: profil fara port -> PROFIL_FARA_CDP' ((Get-DecizieEdge @(10) @()) -eq 'PROFIL_FARA_CDP')
Verifica 'edge: port al profilului pe loopback -> OK' ((Get-DecizieEdge @(10) @((Ob @{ pid = 10; adresa = '127.0.0.1' }))) -eq 'OK')
Verifica 'edge: port al altui proces -> PORT_STRAIN' ((Get-DecizieEdge @(10) @((Ob @{ pid = 11; adresa = '127.0.0.1' }))) -eq 'PORT_STRAIN')
Verifica 'edge: port fara profil -> PORT_STRAIN' ((Get-DecizieEdge @() @((Ob @{ pid = 11; adresa = '127.0.0.1' }))) -eq 'PORT_STRAIN')
Verifica 'edge: port pe 0.0.0.0 -> PORT_EXPUS' ((Get-DecizieEdge @(10) @((Ob @{ pid = 10; adresa = '0.0.0.0' }))) -eq 'PORT_EXPUS')
Verifica 'edge: loopback + alta adresa -> PORT_EXPUS' ((Get-DecizieEdge @(10) @((Ob @{ pid = 10; adresa = '127.0.0.1' }), (Ob @{ pid = 10; adresa = '100.1.2.3' }))) -eq 'PORT_EXPUS')

$wa = Ob @{ id = 'wa'; gazda = 'web.whatsapp.com'; url = 'https://web.whatsapp.com/'; minim = 1; maxim = 1 }
$cp = Ob @{ id = 'cp'; gazda = 'chatgpt.com'; cale_contine = '/c/abc-'; url = 'https://chatgpt.com/g/x/c/abc-1'; minim = 1; maxim = 1 }
$cl = Ob @{ id = 'cl'; gazda = 'claude.ai'; cale_prefix = '/code'; url = 'https://claude.ai/code'; minim = 1; maxim = 0 }
Verifica 'tab: potrivire gazda exacta' (Test-PotrivireTab 'https://web.whatsapp.com/' $wa)
Verifica 'tab: subdomeniu strain nu se potriveste' (-not (Test-PotrivireTab 'https://web.whatsapp.com.evil.example/' $wa))
Verifica 'tab: gazda in cale nu se potriveste' (-not (Test-PotrivireTab 'https://evil.example/web.whatsapp.com' $wa))
Verifica 'tab: file:// nu se potriveste' (-not (Test-PotrivireTab 'file:///C:/web.whatsapp.com' $wa))
Verifica 'tab: cale_contine' (Test-PotrivireTab 'https://chatgpt.com/g/y/c/abc-1?x=1' $cp)
Verifica 'tab: alta conversatie nu se potriveste' (-not (Test-PotrivireTab 'https://chatgpt.com/g/y/c/abd-1' $cp))
Verifica 'tab: cale_contine doar in query nu se potriveste' (-not (Test-PotrivireTab 'https://chatgpt.com/?q=/c/abc-' $cp))
Verifica 'tab: cale_prefix' ((Test-PotrivireTab 'https://claude.ai/code/session_1' $cl) -and -not (Test-PotrivireTab 'https://claude.ai/chat/1' $cl))
Verifica 'tranzitie: about:blank / gol / newtab' ((Test-PaginaInTranzitie 'about:blank') -and (Test-PaginaInTranzitie '') -and (Test-PaginaInTranzitie 'edge://newtab/'))
Verifica 'tranzitie: pagina reala nu' (-not (Test-PaginaInTranzitie 'https://web.whatsapp.com/'))

$d = @(Get-DecizieTaburi @('https://gemini.google.com/app') @($wa, $cp, $cl) '')
Verifica 'taburi: toate lipsa -> deschide' (@($d | Where-Object { $_.stare -eq 'LIPSA' -and $_.actiune -eq 'deschide' -and $_.deschide -eq 1 }).Count -eq 3)
$d = @(Get-DecizieTaburi @('https://web.whatsapp.com/', 'https://web.whatsapp.com/') @($wa) '')
Verifica 'taburi: doua WhatsApp -> PREA_MULTE, fara actiune' ($d[0].stare -eq 'PREA_MULTE' -and $d[0].actiune -eq 'nimic')
$d = @(Get-DecizieTaburi @('https://claude.ai/code', 'https://claude.ai/code/s2', 'https://claude.ai/code/s3') @($cl) '')
Verifica 'taburi: maxim 0 = nelimitat' ($d[0].stare -eq 'OK')
$d = @(Get-DecizieTaburi @() @($wa) 'lacat WhatsApp (owner) luat')
Verifica 'taburi: ocupat -> amanat' ($d[0].stare -eq 'LIPSA' -and $d[0].actiune -eq 'amanat')
$d = @(Get-DecizieTaburi @() @((Ob @{ id = 'opt'; gazda = 'a.ro'; url = 'https://a.ro/'; minim = 0; maxim = 1 })) '')
Verifica 'taburi: minim 0 lipsa = OK' ($d[0].stare -eq 'OK')

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('pornire_test_' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  $lac = Join-Path $tmp 'lacat'; New-Item -ItemType Directory -Path $lac | Out-Null
  $man = Join-Path $tmp '.wa_manual'
  $acum = Get-Date
  Verifica 'lacat: liber' ((Get-OcupatWa $lac 'owner' $man $acum) -eq '')
  Verifica 'lacat: fara cont = liber' ((Get-OcupatWa $lac '' $man $acum) -eq '')
  Set-Content -LiteralPath (Join-Path $lac 'wa_tab_asistent.lock') -Value '{}'
  Verifica 'lacat: al celuilalt cont nu blocheaza' ((Get-OcupatWa $lac 'owner' $man $acum) -eq '')
  Verifica 'lacat: al contului blocheaza' ((Get-OcupatWa $lac 'asistent' $man $acum) -ne '')
  Remove-Item -LiteralPath (Join-Path $lac 'wa_tab_asistent.lock')
  Set-Content -LiteralPath (Join-Path $lac 'wa_mentenanta.lock') -Value '{}'
  Verifica 'lacat: mentenanta blocheaza' ((Get-OcupatWa $lac 'owner' $man $acum) -ne '')
  Remove-Item -LiteralPath (Join-Path $lac 'wa_mentenanta.lock')
  Set-Content -LiteralPath $man -Value 'x'
  Verifica 'lacat: manual proaspat blocheaza' ((Get-OcupatWa $lac 'owner' $man (Get-Date)) -ne '')
  (Get-Item -LiteralPath $man).LastWriteTime = (Get-Date).AddMinutes(-20)
  Verifica 'lacat: manual vechi nu blocheaza' ((Get-OcupatWa $lac 'owner' $man (Get-Date)) -eq '')
  (Get-Item -LiteralPath $man).LastWriteTime = (Get-Date).AddMinutes(30)
  Verifica 'lacat: manual cu ora in viitor blocheaza' ((Get-OcupatWa $lac 'owner' $man (Get-Date)) -ne '')
  Remove-Item -LiteralPath $man
  Verifica 'lacat: cale invalida = ocupat (fail-closed)' ((Get-OcupatWa "C:\nu<>exista" 'owner' $man (Get-Date)) -ne '')

  Verifica 'punte: nume cu ghilimele' ((Get-NumePunteDinComanda 'claude.exe remote-control --name "Chat - server AI"') -eq 'Chat - server AI')
  Verifica 'punte: --spawn dupa nume' ((Get-NumePunteDinComanda 'claude.exe remote-control --name "Redari - server AI" --spawn=worktree') -eq 'Redari - server AI')
  Verifica 'punte: sesiune copil nu e punte' ((Get-NumePunteDinComanda 'claude.exe --print --sdk-url https://x --name y') -eq '')
  Verifica 'agregat: LIPSA doar pe obligatoriu' ((Get-StareAgregata @((Ob @{ stare = 'LIPSA'; obligatoriu = $false }), (Ob @{ stare = 'OK'; obligatoriu = $true }))) -eq 'AVERTISMENT')
  Verifica 'agregat: LIPSA obligatoriu' ((Get-StareAgregata @((Ob @{ stare = 'LIPSA'; obligatoriu = $true }))) -eq 'LIPSA')
  Verifica 'agregat: OK' ((Get-StareAgregata @((Ob @{ stare = 'OK'; obligatoriu = $true }), (Ob @{ stare = 'INFO'; obligatoriu = $false }))) -eq 'OK')
  Verifica 'masca: query si id-uri' ((ConvertTo-TextSigur 'https://chatgpt.com/c/6ae06a05-1100-83ed-95fb-80e04a5dd6fe?x=secret') -notmatch 'secret|95fb-80e04a5dd6fe')

  # ===================================================== B. porneste_tot pe CDP FALS =====================================================
  $node = 'C:\Program Files\nodejs\node.exe'
  $port = 9398
  if (@(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue).Count -gt 0) { throw "portul de test $port e ocupat" }
  $fd = Join-Path $tmp 'fals'; New-Item -ItemType Directory -Path $fd | Out-Null
  $srv = Start-Process -FilePath $node -ArgumentList @((Join-Path $aici 'test_fals_cdp.mjs'), $port, $fd) -PassThru -WindowStyle Hidden
  try {
    $pana = (Get-Date).AddSeconds(15); while (-not (Test-CdpRaspunde $port) -and (Get-Date) -lt $pana) { Start-Sleep -Milliseconds 300 }
    Verifica 'B: serverul fals raspunde' (Test-CdpRaspunde $port)
    $script:AsezareMaxS = 8
    $cfgT = Ob @{ dosar_lacat_wa = $lac; fisier_wa_manual = $man }
    $comp = Ob @{ id = 'edgetest'; tip = 'edge'; port = $port; lacat_wa = 'owner'; taburi = @($wa, $cp) }
    function Reset([object[]]$pagini) {
      [IO.File]::WriteAllText((Join-Path $fd 'pagini.json'), (ConvertTo-Json -InputObject @($pagini | ForEach-Object { @{ type = 'page'; url = $_ } }) -Compress))
      foreach ($n in 'put.log', 'altele.log', 'lent', 'nu_adauga') { Remove-Item -LiteralPath (Join-Path $fd $n) -ErrorAction SilentlyContinue }
    }
    function Puturi { $f = Join-Path $fd 'put.log'; if (Test-Path -LiteralPath $f) { @(Get-Content -LiteralPath $f | Where-Object { $_ }) } else { @() } }

    Reset @('https://web.whatsapp.com/')
    $null = Open-TaburiLipsa $comp $cfgT
    $p = @(Puturi)
    Verifica 'B1: deschide DOAR tabul lipsa (Copilot), o data' ($p.Count -eq 1 -and $p[0] -eq $cp.url)
    Verifica 'B1: nimic altceva atins (fara reload/close/activate)' (-not (Test-Path -LiteralPath (Join-Path $fd 'altele.log')))

    Reset @('https://web.whatsapp.com/', 'https://chatgpt.com/g/x/c/abc-1')
    $null = Open-TaburiLipsa $comp $cfgT
    Verifica 'B2: toate prezente -> niciun PUT' (@(Puturi).Count -eq 0)

    Reset @('https://chatgpt.com/g/x/c/abc-1')
    Set-Content -LiteralPath (Join-Path $lac 'wa_tab_owner.lock') -Value '{}'
    $null = Open-TaburiLipsa $comp $cfgT
    Verifica 'B3: lacat WhatsApp luat -> niciun PUT (amanat)' (@(Puturi).Count -eq 0)
    Remove-Item -LiteralPath (Join-Path $lac 'wa_tab_owner.lock')

    Reset @('about:blank', 'https://web.whatsapp.com/')
    $t0 = Get-Date; $null = Open-TaburiLipsa $comp $cfgT
    Verifica 'B4: pagina in incarcare persistenta -> nu s-a asezat, niciun PUT' (@(Puturi).Count -eq 0 -and ((Get-Date) - $t0).TotalSeconds -ge 7)

    Reset @('https://web.whatsapp.com/')
    $Simulare = $true; $null = Open-TaburiLipsa $comp $cfgT; $Simulare = $false
    Verifica 'B5: -Simulare -> niciun PUT' (@(Puturi).Count -eq 0)

    Reset @('https://chatgpt.com/g/x/c/abc-1'); Set-Content -LiteralPath (Join-Path $fd 'lent') -Value 'x'; Set-Content -LiteralPath (Join-Path $fd 'nu_adauga') -Value 'x'
    $null = Open-TaburiLipsa $comp $cfgT
    Verifica 'B6: raspuns ambiguu (timeout) -> fara reincercare oarba' (@(Puturi).Count -eq 1)

    $comp2 = Ob @{ id = 'edgetest2'; tip = 'edge'; port = $port; taburi = @((Ob @{ id = 'cl3'; gazda = 'claude.ai'; url = 'https://claude.ai/code'; minim = 2; maxim = 0 })) }
    Reset @('https://claude.ai/code/x')
    $null = Open-TaburiLipsa $comp2 $cfgT
    Verifica 'B7: minim 2 cu 1 prezent -> exact 1 PUT' (@(Puturi).Count -eq 1)

    # evaluarea comuna pe un port ascultat de un proces care NU e Edge cu profilul: refuz (PORT_STRAIN), nicio actiune
    $ce = Ob @{ id = 'edgetest3'; tip = 'edge'; obligatoriu = $true; port = $port; profil = 'C:\nu-exista\profil'; taburi = @($wa) }
    $r = Get-StareComponenta $ce $cfgT (Get-InstantaneuProcese) (Get-Date)
    Verifica 'B8: port CDP al altui proces -> LIPSA, fara actiune' ($r.stare -eq 'LIPSA' -and $r.actiune -eq 'nimic' -and $r.date.decizie -eq 'PORT_STRAIN')
  } finally {
    if ($srv -and -not $srv.HasExited) { Stop-Process -Id $srv.Id -Force }
  }

  # ===================================================== C. verifica_pornire (proces separat) =====================================================
  $cfgC = Join-Path $tmp 'cfg_c.json'
  $o = [ordered]@{
    # edge_exe INEXISTENT: chiar daca garda -Simulare ar ceda, nu porneste niciun Edge real (C5 verifica si portul)
    versiune = 1; edge_exe = 'C:\nu-exista-pornire-test\msedge.exe'; dosar_lacat_wa = $lac; fisier_wa_manual = $man
    componente = @(
      [ordered]@{ id = 'edge_x'; tip = 'edge'; obligatoriu = $true; port = 9396; profil = 'C:\nu-exista\profil-test'; taburi = @() },
      [ordered]@{ id = 'port_x'; tip = 'port'; obligatoriu = $false; port = 9397 },
      [ordered]@{ id = 'proc_x'; tip = 'proces'; obligatoriu = $true; nume_proces = 'nu_exista_niciodata.exe'; potrivire_comanda = 'x'; sarcina = '\Nu exista (Test)' },
      [ordered]@{ id = 'punti_x'; tip = 'punti'; obligatoriu = $true; nume = @('Punte de test inexistenta') },
      [ordered]@{ id = 'sarc_x'; tip = 'sarcini'; obligatoriu = $true; nume = @('\Sarcina inexistenta (Test)') },
      [ordered]@{ id = 'cale_ok'; tip = 'cale'; obligatoriu = $true; cale = $tmp },
      [ordered]@{ id = 'cale_x'; tip = 'cale'; obligatoriu = $true; cale = (Join-Path $tmp 'nu-exista') }
    )
  }
  [IO.File]::WriteAllText($cfgC, ($o | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding $false))
  $ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $v = Join-Path $aici 'verifica_pornire.ps1'
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgC -Json 2>&1 | Out-String; $cod = $LASTEXITCODE
  $j = $null; try { $j = $out | ConvertFrom-Json } catch {}
  Verifica 'C1: exit 1 cand lipsesc obligatorii' ($cod -eq 1)
  Verifica 'C1: JSON cu contractul (versiune, stare, componente)' ($j -and $j.versiune -eq 1 -and $j.stare -eq 'LIPSA' -and @($j.componente).Count -eq 7)
  if ($j) {
    $st = @{}; foreach ($x in $j.componente) { $st[$x.id] = $x.stare }
    Verifica 'C1: edge oprit -> LIPSA' ($st['edge_x'] -eq 'LIPSA')
    Verifica 'C1: port optional -> INFO' ($st['port_x'] -eq 'INFO')
    Verifica 'C1: proces lipsa -> LIPSA' ($st['proc_x'] -eq 'LIPSA')
    Verifica 'C1: punte lipsa -> LIPSA' ($st['punti_x'] -eq 'LIPSA')
    Verifica 'C1: sarcina lipsa -> LIPSA' ($st['sarc_x'] -eq 'LIPSA')
    Verifica 'C1: cale existenta -> OK' ($st['cale_ok'] -eq 'OK')
    Verifica 'C1: cale inexistenta -> LIPSA' ($st['cale_x'] -eq 'LIPSA')
    Verifica 'C1: JSON fara URL-uri' ($out -notmatch 'https?://')
  }
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgC -Componente port_x 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C2: filtru pe o componenta optionala -> exit 0' ($cod -eq 0 -and $out -match 'port_x')
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgC -Componente nu_exista 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C3: componenta necunoscuta -> exit 2 (necunoscut, nu OK)' ($cod -eq 2)
  [IO.File]::WriteAllText($cfgC, '{ "versiune": 1, "componente": [ { "id": "x", "tip": "edge" } ] }')
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgC -Json 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C4: config invalid -> exit 2 + stare NECUNOSCUT' ($cod -eq 2 -and $out -match 'NECUNOSCUT')

  # porneste_tot -Simulare pe componente inexistente: spune ce AR face, nu face nimic (sarcina inexistenta = nu porneste altceva)
  $o.componente = @($o.componente[0], $o.componente[2])
  [IO.File]::WriteAllText($cfgC, ($o | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding $false))
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $aici 'porneste_tot.ps1') -Config $cfgC -Simulare 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C5: simulare -> AR PORNI Edge' ($out -match 'edge_x: AR PORNI Edge')
  Verifica 'C5: simulare -> sarcina inexistenta, nimic pornit' ($out -match "proc_x: sarcina 'Nu exista \(Test\)' nu exista")
  Verifica 'C5: exit 1 (inca lipsesc)' ($cod -eq 1)
  Verifica 'C5: niciun Edge pornit pe 9396' (@(Get-NetTCPConnection -State Listen -LocalPort 9396 -ErrorAction SilentlyContinue).Count -eq 0)
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
"TESTE: $script:trec trec, $script:pica pica"
if ($script:pica -gt 0) { exit 1 } else { exit 0 }
