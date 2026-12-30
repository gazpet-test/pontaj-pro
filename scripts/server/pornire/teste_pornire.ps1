# teste_pornire.ps1 - teste pentru pornire_lib.ps1, porneste_tot.ps1 si verifica_pornire.ps1 (r2). NU porneste Edge real, NU porneste sarcini,
# NU blocheaza ecranul: lansarea si pornirea sarcinilor sunt INLOCUITE in teste (Invoke-LansareEdge / Invoke-PornesteSarcina), sondele la fel;
# partea C ruleaza scripturile ca procese separate pe componente inexistente (calea Edge din config e inexistenta intentionat).
# Rulare: powershell -NoProfile -ExecutionPolicy Bypass -File teste_pornire.ps1        Iesire: 0 = toate trec, 1 = ceva pica.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$aici = Split-Path -Parent $MyInvocation.MyCommand.Path
$Simulare = $false
. (Join-Path $aici 'porneste_tot.ps1')     # incarca pornire_lib + functiile porneste_tot, fara rularea principala
$script:pica = 0; $script:trec = 0
function Verifica([string]$nume, [bool]$cond) { if ($cond) { $script:trec++ } else { $script:pica++; Write-Output "PICA: $nume" } }
function Ob($h) { [pscustomobject]$h }
# Inlocuieste temporar functii (sonde / actiuni) in scope-ul scriptului; le pune la loc dupa corp.
function CuInlocuiri([hashtable]$Inloc, [scriptblock]$Corp) {
  $vechi = @{}
  foreach ($k in $Inloc.Keys) {
    $f = Get-Item "function:$k" -ErrorAction SilentlyContinue
    $vechi[$k] = if ($f) { $f.ScriptBlock } else { $null }   # $null = functia nu exista (ex. umbra peste un cmdlet): se sterge la final
    Set-Item "function:script:$k" $Inloc[$k]
  }
  try { & $Corp } finally { foreach ($k in $vechi.Keys) { if ($vechi[$k]) { Set-Item "function:script:$k" $vechi[$k] } else { Remove-Item "function:script:$k" -ErrorAction SilentlyContinue } } }
}

# ===================================================== A. functii pure =====================================================
$exText = Get-Content -LiteralPath (Join-Path $aici 'componente.exemplu.json') -Raw -Encoding UTF8
Verifica 'exemplul de config e valid' (@(Test-ConfigPornire ($exText | ConvertFrom-Json)).Count -eq 0)
$real = Join-Path $aici 'componente.json'
if (Test-Path -LiteralPath $real) { Verifica 'config-ul local e valid' (@(Test-ConfigPornire (Get-Content -LiteralPath $real -Raw -Encoding UTF8 | ConvertFrom-Json)).Count -eq 0) }
function CuMutatie([scriptblock]$m) { $c = $exText | ConvertFrom-Json; & $m $c; @(Test-ConfigPornire $c).Count }
function Comp($c, [string]$id) { @($c.componente | Where-Object { $_.id -eq $id })[0] }
Verifica 'config: versiune 1 refuzata' ((CuMutatie { param($c) $c.versiune = 1 }) -gt 0)
Verifica 'config: tip necunoscut refuzat' ((CuMutatie { param($c) (Comp $c 'tailscale').tip = 'altceva' }) -gt 0)
Verifica 'config: id dublat refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').id = 'retea' }) -gt 0)
Verifica 'config: port CDP dublat refuzat' ((CuMutatie { param($c) (Comp $c 'edge9334').port = 9333 }) -gt 0)
Verifica 'config: port CDP in afara plajei refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').port = 80 }) -gt 0)
Verifica 'config: tab http refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').taburi[0].url = 'http://web.whatsapp.com/' }) -gt 0)
Verifica 'config: tab cu query refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').taburi[0].url = 'https://web.whatsapp.com/?x=1' }) -gt 0)
Verifica 'config: url pe alta gazda decat potrivirea refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').taburi[0].url = 'https://evil.example/' }) -gt 0)
Verifica 'config: cale_contine absenta din url refuzata' ((CuMutatie { param($c) (Comp $c 'edge9333').taburi[2].url = 'https://chatgpt.com/c/ALTA' }) -gt 0)
Verifica 'config: cale_prefix incompatibila cu url refuzata' ((CuMutatie { param($c) (Comp $c 'edge9335').taburi[0] | Add-Member cale_prefix '/chat' }) -gt 0)
Verifica 'config: a doua specificatie simpla pe aceeasi gazda refuzata' ((CuMutatie { param($c) $e = Comp $c 'edge9333'; $e.taburi = @($e.taburi) + (Ob @{ id = 'gemini2'; gazda = 'gemini.google.com'; url = 'https://gemini.google.com/app'; minim = 1; maxim = 1 }) }) -gt 0)
Verifica 'config: argument Edge nepermis refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').argumente_extra = @('--remote-debugging-address=0.0.0.0') }) -gt 0)
Verifica 'config: minim > maxim refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').taburi[0].minim = 2 }) -gt 0)
Verifica 'config: Edge fara taburi refuzat' ((CuMutatie { param($c) (Comp $c 'edge9335').taburi = @() }) -gt 0)
Verifica 'config: obligatoriu ne-boolean refuzat' ((CuMutatie { param($c) (Comp $c 'retea').obligatoriu = 'da' }) -gt 0)
Verifica 'config: lacat_wa necunoscut refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').lacat_wa = 'altcineva' }) -gt 0)
Verifica 'config: regex invalid refuzat' ((CuMutatie { param($c) (Comp $c 'desktop_commander').potrivire_comanda = '(' }) -gt 0)
Verifica 'config: profil cu ghilimele refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').profil = 'C:\a"b' }) -gt 0)
Verifica 'config: cale UNC refuzata' ((CuMutatie { param($c) (Comp $c 'nas_z').cale = '\\nas\share' }) -gt 0)
Verifica 'config: sarcina fara cale completa refuzata' ((CuMutatie { param($c) (Comp $c 'ollama').sarcina = 'Ollama serve' }) -gt 0)
Verifica 'config: jurnal in afara unei cai .log refuzat' ((CuMutatie { param($c) $c.jurnal = 'C:\Windows\system.ini' }) -gt 0)
Verifica 'config: WhatsApp cu minim 2 refuzat' ((CuMutatie { param($c) $t = (Comp $c 'edge9334').taburi[0]; $t.minim = 2; $t.maxim = 2 }) -gt 0)
Verifica 'config: a doua specificatie WhatsApp cu predicat refuzata' ((CuMutatie { param($c) $e = Comp $c 'edge9334'; $e.taburi = @($e.taburi) + (Ob @{ id = 'wa2'; gazda = 'web.whatsapp.com'; cale_prefix = '/x'; url = 'https://web.whatsapp.com/x'; minim = 1; maxim = 1 }) }) -gt 0)
Verifica 'config: doua specificatii cu cale_prefix "/" refuzate' ((CuMutatie { param($c) $e = Comp $c 'edge9335'; $e.taburi = @((Ob @{ id = 'a1'; gazda = 'claude.ai'; cale_prefix = '/'; url = 'https://claude.ai/code'; minim = 1; maxim = 0 }), (Ob @{ id = 'a2'; gazda = 'claude.ai'; cale_prefix = '/'; url = 'https://claude.ai/code'; minim = 1; maxim = 0 })) }) -gt 0)
Verifica 'config: cale_contine incluse una in alta refuzate' ((CuMutatie { param($c) $e = Comp $c 'edge9335'; $e.taburi = @((Ob @{ id = 'a1'; gazda = 'claude.ai'; cale_contine = '/code/sesiune1'; url = 'https://claude.ai/code/sesiune1'; minim = 1; maxim = 1 }), (Ob @{ id = 'a2'; gazda = 'claude.ai'; cale_contine = '/code/sesiune12'; url = 'https://claude.ai/code/sesiune12'; minim = 1; maxim = 1 })) }) -gt 0)
Verifica 'config: doua specificatii cu cale_contine prea scurta refuzate' ((CuMutatie { param($c) $e = Comp $c 'edge9335'; $e.taburi = @((Ob @{ id = 'a1'; gazda = 'claude.ai'; cale_contine = '/c/aa'; url = 'https://claude.ai/c/aa'; minim = 1; maxim = 1 }), (Ob @{ id = 'a2'; gazda = 'claude.ai'; cale_contine = '/c/bb'; url = 'https://claude.ai/c/bb'; minim = 1; maxim = 1 })) }) -gt 0)
Verifica 'config: doua conversatii distincte acceptate' ((CuMutatie { param($c) $e = Comp $c 'edge9335'; $e.taburi = @((Ob @{ id = 'a1'; gazda = 'claude.ai'; cale_contine = '/code/sesiuneA'; url = 'https://claude.ai/code/sesiuneA'; minim = 1; maxim = 1 }), (Ob @{ id = 'a2'; gazda = 'claude.ai'; cale_contine = '/code/sesiuneB'; url = 'https://claude.ai/code/sesiuneB'; minim = 1; maxim = 1 })) }) -eq 0)
Verifica 'config: Edge cu WhatsApp fara lacat_wa refuzat' ((CuMutatie { param($c) (Comp $c 'edge9334').PSObject.Properties.Remove('lacat_wa') }) -gt 0)
Verifica 'config: acelasi profil sub alta forma refuzat' ((CuMutatie { param($c) (Comp $c 'edge9335').profil = 'C:\Users\CONT\.\edge-cdp' }) -gt 0)
Verifica 'config: prospetime_min invalid refuzat' ((CuMutatie { param($c) (Comp $c 'sarcini_workeri').prospetime_min = 0 }) -gt 0)
Verifica 'profil canonic: .\ si ..\ si majuscule' ((Test-AcelasiProfil 'C:\Test\.\edge-prof' 'c:\test\x\..\EDGE-PROF\') -and -not (Test-AcelasiProfil 'C:\Test\edge-prof2' 'C:\Test\edge-prof'))
Verifica 'mutex: aceeasi cheie pentru cai echivalente, Global' (((Get-NumeMutexProfil 'C:\Test\.\edge-prof') -eq (Get-NumeMutexProfil 'c:\test\EDGE-PROF\')) -and (Get-NumeMutexProfil 'C:\a').StartsWith('Global\'))
Verifica 'cod sarcina: 0x41303 (nerulata) nu e bun' ((-not (Test-CodSarcinaBun 267011)) -and (Test-CodSarcinaNerulata 267011))
Verifica 'blocare: 0 = BLOCAT, 1 = DEBLOCAT, rest = NECUNOSCUT' ((ConvertTo-StareBlocare 0) -eq 'BLOCAT' -and (ConvertTo-StareBlocare 1) -eq 'DEBLOCAT' -and (ConvertTo-StareBlocare -1) -eq 'NECUNOSCUT' -and (ConvertTo-StareBlocare -2) -eq 'NECUNOSCUT' -and (ConvertTo-StareBlocare 4294967295) -eq 'NECUNOSCUT')
$sb = Get-StareBlocareSesiune
Verifica 'blocare: starea sesiunii citita (doar citire)' (@('BLOCAT', 'DEBLOCAT', 'NECUNOSCUT') -contains $sb)

Verifica 'profil fara ghilimele' ((Get-ProfilDinComanda 'msedge.exe --remote-debugging-port=9333 --user-data-dir=C:\Users\X\edge-cdp --no-first-run') -eq 'C:\Users\X\edge-cdp')
Verifica 'profil cu ghilimele si spatii' ((Get-ProfilDinComanda 'msedge.exe --user-data-dir="C:\Users\X Y\edge cdp" --x') -eq 'C:\Users\X Y\edge cdp')
Verifica 'profil: argument intreg intre ghilimele, cale cu spatii (regresie r3)' ((Get-ProfilDinComanda '"C:\Program Files\msedge.exe" "--user-data-dir=C:\Test X\edge-prof" --no-first-run') -eq 'C:\Test X\edge-prof')
Verifica 'profil lipsa = LIPSA (profilul implicit)' ((Get-ProfilDinComandaDetaliat 'msedge.exe --no-first-run').stare -eq 'LIPSA')
Verifica 'profil: forma cu spatiu = AMBIGUU' ((Get-ProfilDinComandaDetaliat 'msedge.exe --user-data-dir C:\x').stare -eq 'AMBIGUU')
Verifica 'profil: doua user-data-dir = AMBIGUU' ((Get-ProfilDinComandaDetaliat 'msedge.exe --user-data-dir=C:\a --user-data-dir=C:\b').stare -eq 'AMBIGUU')
Verifica 'profil: user-data-dir gol = AMBIGUU' ((Get-ProfilDinComandaDetaliat 'msedge.exe --user-data-dir= --x').stare -eq 'AMBIGUU')
Verifica 'profil: linie lipsa = AMBIGUU' ((Get-ProfilDinComandaDetaliat '').stare -eq 'AMBIGUU')
Verifica 'profil: comparatie fara majuscule / slash final' (Test-AcelasiProfil 'C:\users\x\EDGE-CDP\' 'C:\Users\X\edge-cdp')
Verifica 'profil: prefix nu e acelasi profil' (-not (Test-AcelasiProfil 'C:\Users\X\edge-cdp2' 'C:\Users\X\edge-cdp'))
Verifica 'edge copil nu e principal' (-not (Test-EdgePrincipal 'msedge.exe --type=renderer --user-data-dir=C:\a'))

Verifica 'edge: nimic -> PORNESTE' ((Get-DecizieEdge @() @() 0) -eq 'PORNESTE')
Verifica 'edge: nimic dar linii necitibile -> NECUNOSCUT' ((Get-DecizieEdge @() @() 1) -eq 'NECUNOSCUT')
Verifica 'edge: profil fara port -> PROFIL_FARA_CDP' ((Get-DecizieEdge @(10) @() 0) -eq 'PROFIL_FARA_CDP')
Verifica 'edge: port al profilului pe loopback -> OK' ((Get-DecizieEdge @(10) @((Ob @{ pid = 10; adresa = '127.0.0.1' })) 0) -eq 'OK')
Verifica 'edge: port al altui proces -> PORT_STRAIN' ((Get-DecizieEdge @(10) @((Ob @{ pid = 11; adresa = '127.0.0.1' })) 0) -eq 'PORT_STRAIN')
Verifica 'edge: port fara profil -> PORT_STRAIN' ((Get-DecizieEdge @() @((Ob @{ pid = 11; adresa = '127.0.0.1' })) 0) -eq 'PORT_STRAIN')
Verifica 'edge: port pe 0.0.0.0 -> PORT_EXPUS' ((Get-DecizieEdge @(10) @((Ob @{ pid = 10; adresa = '0.0.0.0' })) 0) -eq 'PORT_EXPUS')
Verifica 'edge: loopback + alta adresa -> PORT_EXPUS' ((Get-DecizieEdge @(10) @((Ob @{ pid = 10; adresa = '127.0.0.1' }), (Ob @{ pid = 10; adresa = '100.1.2.3' })) 0) -eq 'PORT_EXPUS')

$wa = Ob @{ id = 'wa'; gazda = 'web.whatsapp.com'; url = 'https://web.whatsapp.com/'; minim = 1; maxim = 1 }
$gm = Ob @{ id = 'gm'; gazda = 'gemini.google.com'; url = 'https://gemini.google.com/app'; minim = 1; maxim = 1 }
$cp = Ob @{ id = 'cp'; gazda = 'chatgpt.com'; cale_contine = '/c/abc-'; url = 'https://chatgpt.com/g/x/c/abc-1'; minim = 1; maxim = 1 }
$cl = Ob @{ id = 'cl'; gazda = 'claude.ai'; cale_prefix = '/code'; url = 'https://claude.ai/code'; minim = 1; maxim = 0 }
Verifica 'tab: potrivire gazda exacta' (Test-PotrivireTab 'https://web.whatsapp.com/' $wa)
Verifica 'tab: http nu se potriveste' (-not (Test-PotrivireTab 'http://web.whatsapp.com/' $wa))
Verifica 'tab: subdomeniu strain nu se potriveste' (-not (Test-PotrivireTab 'https://web.whatsapp.com.evil.example/' $wa))
Verifica 'tab: gazda in cale nu se potriveste' (-not (Test-PotrivireTab 'https://evil.example/web.whatsapp.com' $wa))
Verifica 'tab: cale_contine' (Test-PotrivireTab 'https://chatgpt.com/g/y/c/abc-1?x=1' $cp)
Verifica 'tab: alta conversatie nu se potriveste' (-not (Test-PotrivireTab 'https://chatgpt.com/g/y/c/abd-1' $cp))
Verifica 'tab: cale_contine doar in query nu se potriveste' (-not (Test-PotrivireTab 'https://chatgpt.com/?q=/c/abc-' $cp))
Verifica 'tab: cale_prefix' ((Test-PotrivireTab 'https://claude.ai/code/session_1' $cl) -and -not (Test-PotrivireTab 'https://claude.ai/chat/1' $cl))
$d = @(Get-StareTaburi @('https://gemini.google.com/app') @($wa, $gm, $cp))
Verifica 'taburi: lipsa / ok' ($d[0].stare -eq 'LIPSA' -and $d[1].stare -eq 'OK' -and $d[2].stare -eq 'LIPSA')
$d = @(Get-StareTaburi @('https://gemini.google.com/app', 'https://gemini.google.com/app/x') @($gm))
Verifica 'taburi: doua Gemini -> PREA_MULTE' ($d[0].stare -eq 'PREA_MULTE' -and $d[0].gasite -eq 2)
$d = @(Get-StareTaburi @('https://claude.ai/code', 'https://claude.ai/code/s2', 'https://claude.ai/code/s3') @($cl))
Verifica 'taburi: maxim 0 = nelimitat' ($d[0].stare -eq 'OK')
$ce = Ob @{ id = 'e'; port = 9333; profil = 'C:\P\edge cdp'; argumente_extra = @('--disable-sync', '--remote-debugging-address=0.0.0.0'); taburi = @($wa, $gm, (Ob @{ id = 'cl2'; gazda = 'claude.ai'; url = 'https://claude.ai/code'; minim = 2; maxim = 0 }), (Ob @{ id = 'opt'; gazda = 'a.ro'; url = 'https://a.ro/'; minim = 0; maxim = 1 })) }
$a = @(Get-ArgumenteEdge $ce)
Verifica 'argumente: CDP doar pe loopback' (($a -contains '--remote-debugging-address=127.0.0.1') -and -not ($a -contains '--remote-debugging-address=0.0.0.0'))
Verifica 'argumente: profil intre ghilimele' ($a -contains '--user-data-dir="C:\P\edge cdp"')
Verifica 'argumente: subprofilul verificat impus (--profile-directory=Default)' ($a -contains '--profile-directory=Default')
Verifica 'argumente: linia de lansare se desparte inapoi in acelasi profil' ((Get-ProfilDinComanda ('msedge.exe ' + ($a -join ' '))) -eq 'C:\P\edge cdp')
# regresia r4: profil cu spatii si \ final -> argumentele raman separate (subprofilul si URL-urile nu sunt inghitite)
$ce2 = Ob @{ id = 'e2'; port = 9333; profil = 'C:\Test X\edge-prof\'; taburi = @($wa) }
$a2 = @(Get-ArgumenteEdge $ce2)
$sp = @(Get-ArgumenteComanda ('msedge.exe ' + ($a2 -join ' ')))
Verifica 'argumente: profil cu \ final -> argumentele raman separate (regresie r4)' (($sp -contains '--user-data-dir=C:\Test X\edge-prof') -and ($sp -contains '--profile-directory=Default') -and ($sp -contains 'https://web.whatsapp.com/') -and $sp.Count -eq ($a2.Count + 1))
Verifica 'config: profil cu \ final refuzat' ((CuMutatie { param($c) (Comp $c 'edge9333').profil = 'C:\Users\CONT\edge-cdp\' }) -gt 0)
Verifica 'argumente: toate taburile obligatorii, de minim ori, fara cele cu minim 0' ((@($a | Where-Object { $_ -like 'https://*' }) -join ' ') -eq 'https://web.whatsapp.com/ https://gemini.google.com/app https://claude.ai/code https://claude.ai/code')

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
  $L = Ob @{ stare = 'LIPSA'; obligatoriu = $true }; $N = Ob @{ stare = 'NECUNOSCUT'; obligatoriu = $true }; $K = Ob @{ stare = 'OK'; obligatoriu = $true }
  Verifica 'agregat: optional nu conteaza' ((Get-StareAgregata @((Ob @{ stare = 'LIPSA'; obligatoriu = $false }), (Ob @{ stare = 'NECUNOSCUT'; obligatoriu = $false }), $K)) -eq 'OK')
  Verifica 'agregat: LIPSA are prioritate fata de NECUNOSCUT' ((Get-StareAgregata @($N, $L, $K)) -eq 'LIPSA')
  Verifica 'agregat: NECUNOSCUT' ((Get-StareAgregata @($N, $K)) -eq 'NECUNOSCUT')
  Verifica 'agregat: stare neasteptata = NECUNOSCUT' ((Get-StareAgregata @((Ob @{ stare = 'AVERTISMENT'; obligatoriu = $true }))) -eq 'NECUNOSCUT')
  Verifica 'cod iesire 0/1/2' ((Get-CodIesire 'OK') -eq 0 -and (Get-CodIesire 'LIPSA') -eq 1 -and (Get-CodIesire 'NECUNOSCUT') -eq 2 -and (Get-CodIesire 'x') -eq 2)
  Verifica 'cod sarcina: 0x800710E0 negativ acceptat, 1 refuzat' ((Test-CodSarcinaBun -2147020576) -and (Test-CodSarcinaBun 2147946720) -and -not (Test-CodSarcinaBun 1))
  Verifica 'masca: query si id-uri' ((ConvertTo-TextSigur 'https://chatgpt.com/c/6ae06a05-1100-83ed-95fb-80e04a5dd6fe?x=secret') -notmatch 'secret|95fb-80e04a5dd6fe')

  # ===================================================== B. evaluare + actiuni cu sonde inlocuite =====================================================
  $cfgT = Ob @{ dosar_lacat_wa = $lac; fisier_wa_manual = $man; edge_exe = 'C:\nu-exista-pornire-test\msedge.exe' }
  $prof = 'C:\Test\edge-prof'
  $cE = Ob @{ id = 'edget'; tip = 'edge'; obligatoriu = $true; port = 9391; profil = $prof; lacat_wa = 'owner'; taburi = @($wa, $gm) }
  $edgeProc = Ob @{ pid = 501; nume = 'msedge.exe'; comanda = "msedge.exe --remote-debugging-port=9391 --user-data-dir=$prof"; sesiune = 1; sesiune_noastra = $true }
  $asc9391 = Ob @{ port = 9391; pid = 501; adresa = '127.0.0.1' }

  CuInlocuiri @{ 'Get-AscultatoriToate' = { @($asc9391) }; 'Get-PaginiCdp' = { param($Port) @('https://web.whatsapp.com/', 'https://gemini.google.com/app') } } {
    $r = Get-StareSigura $cE $cfgT @($edgeProc) (Get-Date)
    Verifica 'B1: Edge pornit cu taburile cerute -> OK, fara actiune' ($r.stare -eq 'OK' -and $r.actiune -eq 'nimic')
  }
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @($asc9391) }; 'Get-PaginiCdp' = { param($Port) @('https://web.whatsapp.com/', 'https://gemini.google.com/app', 'https://gemini.google.com/app') } } {
    $r = Get-StareSigura $cE $cfgT @($edgeProc) (Get-Date)
    Verifica 'B2: doua taburi Gemini -> LIPSA (neutilizabil), fara actiune' ($r.stare -eq 'LIPSA' -and $r.actiune -eq 'nimic')
  }
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @($asc9391) }; 'Get-PaginiCdp' = { param($Port) throw 'lista esuata' } } {
    $r = Get-StareSigura $cE $cfgT @($edgeProc) (Get-Date)
    Verifica 'B3: /json/list esuat -> NECUNOSCUT' ($r.stare -eq 'NECUNOSCUT')
  }
  CuInlocuiri @{ 'Get-AscultatoriToate' = { throw 'enumerare esuata' } } {
    $r = Get-StareSigura $cE $cfgT @() (Get-Date)
    Verifica 'B4: enumerarea porturilor esuata -> NECUNOSCUT, nu PORNESTE' ($r.stare -eq 'NECUNOSCUT' -and $r.actiune -eq 'nimic')
  }
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @() } } {
    $r = Get-StareSigura $cE $cfgT @((Ob @{ pid = 7; nume = 'msedge.exe'; comanda = $null; sesiune = 1; sesiune_noastra = $true })) (Get-Date)
    Verifica 'B5: Edge cu linie necitibila in sesiune -> NECUNOSCUT, fara lansare' ($r.stare -eq 'NECUNOSCUT' -and $r.actiune -eq 'nimic')
    $r = Get-StareSigura $cE $cfgT @((Ob @{ pid = 7; nume = 'msedge.exe'; comanda = $null; sesiune = 2; sesiune_noastra = $false })) (Get-Date)
    Verifica 'B5: Edge necitibil al ALTEI sesiuni nu blocheaza' ($r.actiune -eq 'porneste_edge')
  }
  $cP = Ob @{ id = 'proct'; tip = 'proces'; obligatoriu = $true; nume_proces = 'node.exe'; potrivire_comanda = '(a|aa)+$'; sarcina = '\X (Test)' }
  $r = Get-StareSigura $cP $cfgT @((Ob @{ pid = 1; nume = 'node.exe'; comanda = ('a' * 60 + '!'); sesiune = 1; sesiune_noastra = $true })) (Get-Date)
  Verifica 'B6: regex patologic -> NECUNOSCUT (termen), nu blocaj' ($r.stare -eq 'NECUNOSCUT')
  $cP.potrivire_comanda = 'desktop-commander\S*\s+remote\s*$'
  $r = Get-StareSigura $cP $cfgT @((Ob @{ pid = 1; nume = 'node.exe'; comanda = 'node x\desktop-commander\dist\index.js remote'; sesiune = 1; sesiune_noastra = $true })) (Get-Date)
  Verifica 'B6: proces gasit -> OK' ($r.stare -eq 'OK')
  $r = Get-StareSigura $cP $cfgT @((Ob @{ pid = 1; nume = 'node.exe'; comanda = $null; sesiune = 1; sesiune_noastra = $true })) (Get-Date)
  Verifica 'B6: proces necitibil -> NECUNOSCUT' ($r.stare -eq 'NECUNOSCUT')
  $r = Get-StareSigura $cP $cfgT @() (Get-Date)
  Verifica 'B6: proces lipsa -> LIPSA + porneste_sarcina' ($r.stare -eq 'LIPSA' -and $r.actiune -eq 'porneste_sarcina')
  $cO = Ob @{ id = 'portt'; tip = 'port'; obligatoriu = $true; port = 9392; nume_proces = 'ollama.exe' }
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @((Ob @{ port = 9392; pid = 9; adresa = '127.0.0.1' })) } } {
    $r = Get-StareSigura $cO $cfgT @((Ob @{ pid = 9; nume = 'altceva.exe'; comanda = 'x'; sesiune = 1; sesiune_noastra = $true })) (Get-Date)
    Verifica 'B7: port ocupat de alt proces -> LIPSA' ($r.stare -eq 'LIPSA')
  }
  $decl = @((Ob @{ Enabled = $true; EndBoundary = '' }))
  $script:sarcA = Ob @{ TaskPath = '\'; TaskName = 'A (Test)'; State = 'Ready'; Triggers = $decl }
  $cS = Ob @{ id = 'sarct'; tip = 'sarcini'; obligatoriu = $true; nume = @('\A (Test)', '\B (Test)'); prospetime_min = 30 }
  $script:info = Ob @{ LastTaskResult = 0; LastRunTime = (Get-Date).AddMinutes(-5) }
  $infoFals = { param($t) $script:info }
  CuInlocuiri @{ 'Get-SarciniToate' = { @($script:sarcA) }; 'Get-InfoSarcina' = $infoFals } {
    $r = Get-StareSigura $cS $cfgT @() (Get-Date)
    Verifica 'B8: sarcina lipsa -> LIPSA' ($r.stare -eq 'LIPSA' -and $r.detaliu -match 'B \(Test\): lipseste')
    $cS.nume = @('\A (Test)')
    Verifica 'B8: sarcina buna, rulata acum 5 min -> OK' ((Get-StareSigura $cS $cfgT @() (Get-Date)).stare -eq 'OK')
    $script:info = Ob @{ LastTaskResult = 0; LastRunTime = (Get-Date).AddMinutes(-90) }
    Verifica 'B8: ultima rulare mai veche decat prospetimea -> LIPSA' ((Get-StareSigura $cS $cfgT @() (Get-Date)).stare -eq 'LIPSA')
    $script:info = Ob @{ LastTaskResult = 1; LastRunTime = (Get-Date).AddMinutes(-5) }
    Verifica 'B8: ultima rulare esuata -> LIPSA' ((Get-StareSigura $cS $cfgT @() (Get-Date)).stare -eq 'LIPSA')
    $script:info = Ob @{ LastTaskResult = 267011; LastRunTime = $null }
    Verifica 'B8: nerulata niciodata -> NECUNOSCUT, nu OK' ((Get-StareSigura $cS $cfgT @() (Get-Date)).stare -eq 'NECUNOSCUT')
    $script:info = Ob @{ LastTaskResult = 0; LastRunTime = (Get-Date).AddMinutes(-5) }
    $script:sarcA = Ob @{ TaskPath = '\'; TaskName = 'A (Test)'; State = 'Ready'; Triggers = @((Ob @{ Enabled = $false; EndBoundary = '' })) }
    Verifica 'B8: niciun declansator activ -> LIPSA' ((Get-StareSigura $cS $cfgT @() (Get-Date)).stare -eq 'LIPSA')
    $script:sarcA = Ob @{ TaskPath = '\'; TaskName = 'A (Test)'; State = 'Ready'; Triggers = @((Ob @{ Enabled = $true; EndBoundary = (Get-Date).AddDays(-1).ToString('s') })) }
    Verifica 'B8: declansator expirat -> LIPSA' ((Get-StareSigura $cS $cfgT @() (Get-Date)).stare -eq 'LIPSA')
    $script:sarcA = Ob @{ TaskPath = '\'; TaskName = 'A (Test)'; State = 'Ready'; Triggers = $decl }
  }
  CuInlocuiri @{ 'Get-SarciniToate' = { @($script:sarcA) } } {
    $r = Get-StareSigura $cS $cfgT @() (Get-Date)   # obiectul fals nu e o sarcina reala -> Get-ScheduledTaskInfo esueaza
    Verifica 'B8: starea sarcinii necitibila -> NECUNOSCUT, nu OK' ($r.stare -eq 'NECUNOSCUT')
  }
  CuInlocuiri @{ 'Get-SarciniToate' = { throw 'enumerare esuata' } } {
    Verifica 'B8: enumerarea sarcinilor esuata -> NECUNOSCUT' ((Get-StareSigura $cS $cfgT @() (Get-Date)).stare -eq 'NECUNOSCUT')
  }
  CuInlocuiri @{ 'Get-SarciniToate' = { @() } } {
    $r = Get-StareSigura $cS $cfgT @() (Get-Date)
    Verifica 'B8: enumerare goala -> LIPSA confirmata (nu NECUNOSCUT)' ($r.stare -eq 'LIPSA' -and $r.detaliu -match 'lipseste')
  }
  # Get-NetTCPConnection care raporteaza o eroare: enumerarea trebuie sa arunce (nu "niciun port" -> PORNESTE)
  # (umbra peste cmdlet definita in scope-ul scriptului si stearsa explicit; avansata, ca sa respecte -ErrorAction al apelantului)
  function Get-NetTCPConnection { [CmdletBinding()] param([string]$State) Write-Error 'enumerare TCP esuata' }
  try {
    $arunca = $false; try { $null = Get-AscultatoriToate } catch { $arunca = $true }
    Verifica 'B8b: eroarea enumerarii TCP se propaga' $arunca
    Verifica 'B8b: Edge cu porturile necitibile -> NECUNOSCUT, fara lansare' ((Get-StareSigura $cE $cfgT @() (Get-Date)).stare -eq 'NECUNOSCUT')
  } finally { Remove-Item -Path function:Get-NetTCPConnection }
  Verifica 'B8b: umbra stearsa (enumerarea reala merge din nou)' (@(Get-AscultatoriToate).Count -gt 0)
  # profilul oprit, dar setat sa restaureze / cu taburi fixate: nu se porneste (ar dubla WhatsApp / Gemini)
  $profR = Join-Path $tmp 'profil_restaurare'; New-Item -ItemType Directory -Path (Join-Path $profR 'Default') -Force | Out-Null
  $pref = Join-Path $profR 'Default\Preferences'
  Verifica 'R1: profil nefolosit -> sigur' ((Test-ProfilFaraRestaurare $profR) -eq '')
  [IO.File]::WriteAllText($pref, '{"session":{"restore_on_startup":1}}'); Verifica 'R2: restaurarea sesiunii -> refuz' ((Test-ProfilFaraRestaurare $profR) -ne '')
  [IO.File]::WriteAllText($pref, '{"session":{"restore_on_startup":5}}'); Verifica 'R3: pagina noua (5) -> sigur' ((Test-ProfilFaraRestaurare $profR) -eq '')
  [IO.File]::WriteAllText($pref, '{"pinned_tabs":[{"url":"https://web.whatsapp.com/"}]}'); Verifica 'R4: taburi fixate -> refuz' ((Test-ProfilFaraRestaurare $profR) -ne '')
  [IO.File]::WriteAllText($pref, '{ stricat'); Verifica 'R5: Preferences necitibil -> refuz (fail-closed)' ((Test-ProfilFaraRestaurare $profR) -ne '')
  [IO.File]::WriteAllText($pref, '{"session":{"restore_on_startup":1}}')
  $cER = Ob @{ id = 'edger'; tip = 'edge'; obligatoriu = $true; port = 9393; profil = $profR; taburi = @($gm) }
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @() } } {
    $r = Get-StareSigura $cER $cfgT @() (Get-Date)
    Verifica 'R6: Edge oprit cu restaurare -> LIPSA, fara lansare' ($r.stare -eq 'LIPSA' -and $r.actiune -eq 'nimic')
    $r = Get-StareSigura $cE $cfgT @((Ob @{ pid = 8; nume = 'msedge.exe'; comanda = 'msedge.exe --user-data-dir C:\Test\edge-prof'; sesiune = 1; sesiune_noastra = $true })) (Get-Date)
    Verifica 'R7: user-data-dir intr-o forma nerecunoscuta -> NECUNOSCUT, fara lansare' ($r.stare -eq 'NECUNOSCUT' -and $r.actiune -eq 'nimic')
    $r = Get-StareSigura $cE $cfgT @((Ob @{ pid = 8; nume = 'msedge.exe'; comanda = 'msedge.exe --user-data-dir=C:\Test\.\edge-prof'; sesiune = 1; sesiune_noastra = $true })) (Get-Date)
    Verifica 'R8: acelasi profil sub alta forma -> profil deschis, fara lansare' ($r.actiune -eq 'nimic' -and $r.date.decizie -eq 'PROFIL_FARA_CDP')
    $cSp = Ob @{ id = 'edgesp'; tip = 'edge'; obligatoriu = $true; port = 9394; profil = 'C:\Test X\edge-prof'; taburi = @($gm) }
    $r = Get-StareSigura $cSp $cfgT @((Ob @{ pid = 8; nume = 'msedge.exe'; comanda = '"C:\Program Files\msedge.exe" "--user-data-dir=C:\Test X\edge-prof" --no-first-run'; sesiune = 1; sesiune_noastra = $true })) (Get-Date)
    Verifica 'R9: profil cu spatii, argument intreg intre ghilimele, deschis fara CDP -> fara lansare (regresie r3)' ($r.actiune -eq 'nimic' -and $r.date.decizie -eq 'PROFIL_FARA_CDP')
  }

  # --- lansarea Edge (Invoke-ComponentaEdge): lansatorul si CDP sunt inlocuite ---
  $script:lansari = @(); $script:nrInstantanee = 0
  $lansareFalsa = { param($Exe, $Argumente) $script:lansari += , @($Argumente) }
  $script:AsteptareCdpS = 2
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @() }; 'Get-InstantaneuProcese' = { @() }; 'Invoke-LansareEdge' = $lansareFalsa; 'Test-CdpRaspunde' = { param($Port) $true } } {
    $script:lansari = @()
    $x = Invoke-ComponentaEdge $cE $cfgT
    Verifica 'B9: Edge oprit, garda libera -> LANSAT o data' ($x -eq 'LANSAT' -and $script:lansari.Count -eq 1)
    Verifica 'B9: lansare cu loopback + toate taburile' (($script:lansari[0] -contains '--remote-debugging-address=127.0.0.1') -and ($script:lansari[0] -contains 'https://web.whatsapp.com/') -and ($script:lansari[0] -contains 'https://gemini.google.com/app'))
    $script:lansari = @()
    Set-Content -LiteralPath (Join-Path $lac 'wa_tab_owner.lock') -Value '{}'
    $x = Invoke-ComponentaEdge $cE $cfgT
    Verifica 'B10: lacat WhatsApp luat -> AMANAT, nicio lansare' ($x -eq 'AMANAT' -and $script:lansari.Count -eq 0)
    Remove-Item -LiteralPath (Join-Path $lac 'wa_tab_owner.lock')
    $Simulare = $true; $x = Invoke-ComponentaEdge $cE $cfgT; $Simulare = $false
    Verifica 'B11: -Simulare -> nicio lansare' ($script:lansari.Count -eq 0)
  }
  # lacatul WhatsApp e luat INTRE prima verificare si lansare (instantaneul de sub mutex il creeaza): reverificarea il prinde
  $lacOwner = Join-Path $lac 'wa_tab_owner.lock'
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @() }; 'Get-InstantaneuProcese' = { Set-Content -LiteralPath $lacOwner -Value '{}'; @() }; 'Invoke-LansareEdge' = $lansareFalsa; 'Test-CdpRaspunde' = { param($Port) $true } } {
    $script:lansari = @()
    $x = Invoke-ComponentaEdge $cE $cfgT
    Verifica 'B10b: lacat luat intre verificare si lansare -> AMANAT, nicio lansare' ($x -eq 'AMANAT' -and $script:lansari.Count -eq 0)
  }
  Remove-Item -LiteralPath $lacOwner -ErrorAction SilentlyContinue
  # profilul apare intre prima evaluare si recitirea sub mutex (alt lansator / un om): nu se lanseaza
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @() }; 'Get-InstantaneuProcese' = { @($edgeProc) }; 'Invoke-LansareEdge' = $lansareFalsa; 'Test-CdpRaspunde' = { param($Port) $true } } {
    $script:lansari = @()
    $x = Invoke-ComponentaEdge $cE $cfgT
    Verifica 'B12: profil aparut inainte de lansare -> NIMIC, nicio lansare' ($x -eq 'NIMIC' -and $script:lansari.Count -eq 0)
  }
  # CDP nu raspunde dupa lansare -> ESEC; trecerea urmatoare vede profilul deschis fara CDP -> fara relansare
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @() }; 'Get-InstantaneuProcese' = { @() }; 'Invoke-LansareEdge' = $lansareFalsa; 'Test-CdpRaspunde' = { param($Port) $false } } {
    $script:lansari = @()
    $x = Invoke-ComponentaEdge $cE $cfgT
    Verifica 'B13: CDP mut dupa lansare -> ESEC, o singura lansare' ($x -eq 'ESEC' -and $script:lansari.Count -eq 1)
  }
  CuInlocuiri @{ 'Get-AscultatoriToate' = { @() } } {
    $r = Get-StareSigura $cE $cfgT @($edgeProc) (Get-Date)
    Verifica 'B13: apoi profil fara CDP -> LIPSA fara actiune (nu relanseaza)' ($r.stare -eq 'LIPSA' -and $r.actiune -eq 'nimic')
  }

  # --- pornirea sarcinilor (Invoke-ComponentaSarcina) ---
  $script:sarciniPornite = @()
  $sarcinaFalsa = { param($Cale, $Nume) $script:sarciniPornite += "$Cale$Nume" }
  $toateFalse = { @((Ob @{ TaskPath = '\'; TaskName = 'Gata (Test)'; State = 'Ready' }), (Ob @{ TaskPath = '\'; TaskName = 'Oprita (Test)'; State = 'Disabled' }), (Ob @{ TaskPath = '\G\'; TaskName = 'Merge (Test)'; State = 'Running' })) }
  CuInlocuiri @{ 'Get-SarciniToate' = $toateFalse; 'Invoke-PornesteSarcina' = $sarcinaFalsa } {
    $pornite = @{}
    $x1 = Invoke-ComponentaSarcina (Ob @{ id = 's1'; sarcina = '\Gata (Test)' }) $cfgT $pornite
    $x2 = Invoke-ComponentaSarcina (Ob @{ id = 's1'; sarcina = '\Gata (Test)' }) $cfgT $pornite
    Verifica 'B14: sarcina Ready -> pornita o singura data pe rulare' ($x1 -eq 'LANSAT' -and $x2 -eq 'NIMIC' -and $script:sarciniPornite.Count -eq 1)
    $null = Invoke-ComponentaSarcina (Ob @{ id = 's2'; sarcina = '\Oprita (Test)' }) $cfgT $pornite
    $null = Invoke-ComponentaSarcina (Ob @{ id = 's3'; sarcina = '\G\Merge (Test)' }) $cfgT $pornite
    $null = Invoke-ComponentaSarcina (Ob @{ id = 's4'; sarcina = '\Nu exista (Test)' }) $cfgT $pornite
    Verifica 'B14: dezactivata / ruleaza deja / inexistenta -> nimic pornit' ($script:sarciniPornite.Count -eq 1)
    $Simulare = $true; $null = Invoke-ComponentaSarcina (Ob @{ id = 's5'; sarcina = '\Gata (Test)' }) $cfgT @{}; $Simulare = $false
    Verifica 'B14: -Simulare -> nimic pornit' ($script:sarciniPornite.Count -eq 1)
    # reluarile: o componenta pornita in aceasta rulare si inca lipsa = "in asteptare" (bucla continua), fara a doua pornire
    $cfgR = Ob @{ dosar_lacat_wa = $lac; fisier_wa_manual = $man; componente = @((Ob @{ id = 'pr'; tip = 'proces'; obligatoriu = $true; nume_proces = 'nu_exista.exe'; potrivire_comanda = 'x'; sarcina = '\Gata (Test)' })) }
    $script:sarciniPornite = @(); $pornR = @{}
    CuInlocuiri @{ 'Get-InstantaneuProcese' = { @() } } {
      $script:t1 = Invoke-Trecere $cfgR 1 $pornR
      $script:t2 = Invoke-Trecere $cfgR 2 $pornR
    }
    Verifica 'B16: trecerea 1 porneste sarcina, trecerea 2 asteapta (in_asteptare=1) fara a doua pornire' ($script:t1.actiuni -eq 1 -and $script:t2.actiuni -eq 0 -and $script:t2.in_asteptare -eq 1 -and $script:sarciniPornite.Count -eq 1)
  }

  # --- sonda CDP reala pe un server FALS (GET-uri doar) ---
  $node = 'C:\Program Files\nodejs\node.exe'
  $port = 9398
  if (@(Get-AscultatoriToate | Where-Object { $_.port -eq $port }).Count -gt 0) { throw "portul de test $port e ocupat" }
  $fd = Join-Path $tmp 'fals'; New-Item -ItemType Directory -Path $fd | Out-Null
  [IO.File]::WriteAllText((Join-Path $fd 'pagini.json'), '[{"type":"page","url":"https://web.whatsapp.com/"},{"type":"service_worker","url":"https://web.whatsapp.com/sw.js"}]')
  $srv = Start-Process -FilePath $node -ArgumentList @((Join-Path $aici 'test_fals_cdp.mjs'), $port, $fd) -PassThru -WindowStyle Hidden
  try {
    $pana = (Get-Date).AddSeconds(15); while (-not (Test-CdpRaspunde $port) -and (Get-Date) -lt $pana) { Start-Sleep -Milliseconds 300 }
    Verifica 'B15: serverul fals raspunde' (Test-CdpRaspunde $port)
    $p = @(Get-PaginiCdp $port)
    Verifica 'B15: doar paginile (fara service worker)' ($p.Count -eq 1 -and $p[0] -eq 'https://web.whatsapp.com/')
    Set-Content -LiteralPath (Join-Path $fd 'eroare') -Value 'x'
    $arunca = $false; try { $null = Get-PaginiCdp $port } catch { $arunca = $true }
    Verifica 'B15: HTTP 500 la /json/list -> exceptie (nu lista goala)' $arunca
    Verifica 'B15: nicio cerere in afara de GET' (-not (Test-Path -LiteralPath (Join-Path $fd 'altele.log')))
  } finally {
    if ($srv -and -not $srv.HasExited) { Stop-Process -Id $srv.Id -Force }
  }

  # ===================================================== C. scripturile ca procese separate =====================================================
  $ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $v = Join-Path $aici 'verifica_pornire.ps1'
  function ScrieCfg([string]$cale, $comp, [string]$jurnal = '') {
    $o = [ordered]@{ versiune = 2; edge_exe = 'C:\nu-exista-pornire-test\msedge.exe'; dosar_lacat_wa = $lac; fisier_wa_manual = $man; componente = @($comp) }
    if ($jurnal) { $o.jurnal = $jurnal }
    [IO.File]::WriteAllText($cale, ($o | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding $false))
  }
  $tabX = [ordered]@{ id = 'tx'; gazda = 'claude.ai'; url = 'https://claude.ai/code'; minim = 1; maxim = 0 }
  $cEdge = [ordered]@{ id = 'edge_x'; tip = 'edge'; obligatoriu = $true; port = 9396; profil = 'C:\nu-exista\profil-test'; taburi = @($tabX) }
  $cPort = [ordered]@{ id = 'port_x'; tip = 'port'; obligatoriu = $false; port = 9397 }
  $cProc = [ordered]@{ id = 'proc_x'; tip = 'proces'; obligatoriu = $true; nume_proces = 'nu_exista_niciodata.exe'; potrivire_comanda = 'x'; sarcina = '\Nu exista (Test)' }
  $cPunti = [ordered]@{ id = 'punti_x'; tip = 'punti'; obligatoriu = $true; nume = @('Punte de test inexistenta') }
  $cSarc = [ordered]@{ id = 'sarc_x'; tip = 'sarcini'; obligatoriu = $true; nume = @('\Sarcina inexistenta (Test)') }
  $cCaleOk = [ordered]@{ id = 'cale_ok'; tip = 'cale'; obligatoriu = $true; cale = $tmp }
  $cCaleX = [ordered]@{ id = 'cale_x'; tip = 'cale'; obligatoriu = $true; cale = (Join-Path $tmp 'nu-exista') }
  $cfgC = Join-Path $tmp 'cfg_c.json'
  ScrieCfg $cfgC @($cEdge, $cPort, $cProc, $cPunti, $cSarc, $cCaleOk, $cCaleX)
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgC -Json 2>&1 | Out-String; $cod = $LASTEXITCODE
  $j = $null; try { $j = $out | ConvertFrom-Json } catch {}
  Verifica 'C1: exit 1 cand lipsesc obligatorii' ($cod -eq 1)
  Verifica 'C1: JSON v2 (versiune, stare, componente)' ($j -and $j.versiune -eq 2 -and $j.stare -eq 'LIPSA' -and @($j.componente).Count -eq 7)
  if ($j) {
    $st = @{}; foreach ($x in $j.componente) { $st[$x.id] = $x.stare }
    Verifica 'C1: edge oprit / proces / punte / sarcina lipsa -> LIPSA' ($st['edge_x'] -eq 'LIPSA' -and $st['proc_x'] -eq 'LIPSA' -and $st['punti_x'] -eq 'LIPSA' -and $st['sarc_x'] -eq 'LIPSA')
    Verifica 'C1: cale existenta OK, inexistenta LIPSA' ($st['cale_ok'] -eq 'OK' -and $st['cale_x'] -eq 'LIPSA')
    Verifica 'C1: JSON fara URL-uri' ($out -notmatch 'https?://')
  }
  ScrieCfg $cfgC @($cPort, $cCaleOk)
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgC 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C2: doar optionale lipsa -> exit 0' ($cod -eq 0 -and $out -match 'port_x')
  # NECUNOSCUT: regexul patologic se aplica pe linia de comanda a procesului de verificare (numele config-ului are 60 de "a" + "!")
  $cNec = [ordered]@{ id = 'nec_x'; tip = 'proces'; obligatoriu = $true; nume_proces = 'powershell.exe'; potrivire_comanda = '(a|aa)+$' }
  $cfgN = Join-Path $tmp (('a' * 60) + '!.json')
  ScrieCfg $cfgN @($cNec, $cCaleOk)
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgN -Json 2>&1 | Out-String; $cod = $LASTEXITCODE
  $j = $null; try { $j = $out | ConvertFrom-Json } catch {}
  Verifica 'C3: obligatorie neverificabila -> exit 2 + NECUNOSCUT' ($cod -eq 2 -and $j -and $j.stare -eq 'NECUNOSCUT')
  ScrieCfg $cfgN @($cNec, $cCaleX)
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgN 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C3: LIPSA + NECUNOSCUT -> exit 1 (lipsa confirmata are prioritate)' ($cod -eq 1)
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgC -Componente nu_exista 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C4: componenta necunoscuta -> exit 2' ($cod -eq 2)
  [IO.File]::WriteAllText($cfgC, '{ "versiune": 2, "componente": [ { "id": "x", "tip": "edge" } ] }')
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $v -Config $cfgC -Json 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C4: config invalid -> exit 2 + NECUNOSCUT' ($cod -eq 2 -and $out -match 'NECUNOSCUT')

  # porneste_tot -Simulare: spune ce AR face, nu face nimic, NU scrie jurnalul (nici dosarul lui)
  $jur = Join-Path $tmp 'nu_exista_jurnal\porneste.log'
  ScrieCfg $cfgC @($cEdge, $cProc) $jur
  $out = & $ps -NoProfile -ExecutionPolicy Bypass -File (Join-Path $aici 'porneste_tot.ps1') -Config $cfgC -Simulare 2>&1 | Out-String; $cod = $LASTEXITCODE
  Verifica 'C5: simulare -> AR PORNI Edge' ($out -match 'edge_x: AR PORNI Edge')
  Verifica 'C5: simulare -> sarcina inexistenta, nimic pornit' ($out -match "proc_x: sarcina 'Nu exista \(Test\)' nu exista")
  Verifica 'C5: exit 1 (inca lipsesc)' ($cod -eq 1)
  Verifica 'C5: simularea nu creeaza dosarul / jurnalul' (-not (Test-Path -LiteralPath (Split-Path -Parent $jur)))
  Verifica 'C5: niciun Edge pornit pe portul de test' (@(Get-AscultatoriToate | Where-Object { $_.port -eq 9396 }).Count -eq 0)

  # blocheaza_ecran.ps1: NU se ruleaza (ar bloca sesiunea); doar se verifica sintaxa
  $err = $null; $null = [Management.Automation.PSParser]::Tokenize((Get-Content -LiteralPath (Join-Path $aici 'blocheaza_ecran.ps1') -Raw), [ref]$err)
  Verifica 'C6: blocheaza_ecran.ps1 fara erori de sintaxa' (@($err).Count -eq 0)
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
"TESTE: $script:trec trec, $script:pica pica"
if ($script:pica -gt 0) { exit 1 } else { exit 0 }
