# Profil separat jak: fara integrari sau variabile mostenite.
# v4.6.8: jak are runtime-ul LUI (Codex 0.179.0, jak_install.json + jak_runtime_manifest.json).
# cdx ramane pe cdx_install.json / cdx_runtime_manifest.json (0.162.0), neatinse: certificatul cdx ramane valabil.
function GetJakCodexVersion { return '0.179.0' }
# Functii Codex 0.179.0 care incarca cod / continut din afara (hooks, plugins, apps, conectori, MCP),
# actioneaza in afara sandbox-ului (browser, computer use, control la distanta), importa configurari
# ale altor agenti, pastreaza memorie intre rulari sau pornesc procese / actualizari durabile.
# Toate: false in config.toml SI in override-uri, verificate in config/read (sonda) SI in `features list`.
# Aceeasi lista in jak_config_probe.py (FEATURES_OFF), cu test de paritate.
# r8 (forma reala 0.179.0, 28.12.2026): +12 functii TRUE implicit care pornesc procese / dau continut extern / stare intre
# rulari (shell_snapshot ... tool_call_mcp_elicitation); fiecare dovedita "true -> false" in `features list` pe binarul real,
# fara nicio schimbare in uneltele vazute de model (`debug prompt-input` identic). daemon_updates si unified_exec NU se pot
# opri din config (vezi GetJakFeaturesTrue si RAPORT_V468.md, runda 8).
function GetJakFeaturesOff {
 return @('apps','plugins','remote_plugin','skill_mcp_dependency_install','hooks',
  'plugin_hooks','codex_hooks','connectors','enable_mcp_apps','apps_early_resource_discovery',
  'browser_use','browser_use_external','in_app_browser','computer_use','remote_control',
  'external_migration','external_agent_memory_import','memories','memory_tool','image_generation',
  'recommended_plugins','plugin_discovery_prefetch','plugin_sharing','tool_suggest',
  'daemon_auto_start','daemon_updates','in_app_updates',
  'shell_snapshot','goals','multi_agent','workspace_dependencies','code_mode_host',
  'browser_use_full_cdp_access','in_app_chat','in_app_dictation','in_app_local_automation','in_app_voice',
  'auth_elicitation','tool_call_mcp_elicitation')
}
# r8: nume vechi pe care `features list` 0.179.0 NU le mai afiseaza; fiecare e un alias al functiei canonice (dovedit pe binarul
# real: aliasul singur = true/false schimba canonica; cu ambele puse, castiga cea scrisa ULTIMA in ordine alfabetica - la
# connectors / memory_tool castiga aliasul). Deci aliasul ramane in config + override-uri ca false, sonda cere aliasul EXACT
# false in config/read, iar `features list` cere aliasul ABSENT si canonica prezenta si false.
function GetJakFeatureAliases {
 return [ordered]@{codex_hooks='hooks';connectors='apps';memory_tool='memories'}
}
# r8: instantaneul EXACT al functiilor TRUE din `features list` 0.179.0 cu profilul jak (binar fixat prin amprenta). Orice functie
# true in plus / lipsa = refuz. Ramase true, analizate (RAPORT_V468.md, runda 8): unified_exec = shell-ul modelului (flag ignorat
# de binar, `exec_command` ruleaza in sandbox-ul read-only). daemon_updates NU e aici: e in GetJakFeaturesAccepted.
function GetJakFeaturesTrue {
 return @('api_key_cyber_access_programs','api_key_model_discovery','bedrock_setup_wizard','browser_annotation_api',
  'cli_daybreak','code_mode_host_output_truncation','code_mode_interrupt','collaboration_modes',
  'command_sessions_world_state','compaction_image_budget','concurrent_reasoning_summaries','content_item_kinds',
  'defer_async_user_messaging','defer_goal_tools','deferred_tool_world_state','enable_request_compression','fast_mode',
  'gateway_setup_wizard','gcp_setup_wizard','guardian_approval','guardian_include_additional_context',
  'guardian_reuse_parent_compaction','hide_model_catalog_in_context','incremental_tools','incremental_tools_legacy',
  'incremental_tools_legacy_gcp','instant_interrupt','item_ids','mcp_connection_sharing','mcp_lazy_stdio_startup',
  'mcp_oauth_refresh_coordination','mcp_shared_repl_cwd','mentions_v2','model_catalog_in_context','model_catalog_lookup',
  'omit_skill_descriptions','pets','pets_creation','prediction_preserve_parent_tools','realtime_conversation',
  'reasoning_effort_override','resize_all_images','retain_client_tool_outputs','secret_auth_storage','shell_tool',
  'sleep_tool','sqlite','steer','system_proxy_fallback','terminal_resize_reflow','tool_search_always_defer_mcp_tools',
  'tui_app_server','tui_extensions_statusline','tui_multi_backend','tui_workspace','ultrafast_mode',
  'unbounded_connection_retries','unified_exec','unified_exec_tty','unified_image_budget','untrusted_as_tool_output',
  'view_image','worktrees','write_stdin_approval')
}
# r9 (decizia owner-ului 28.12.2026, varianta A): singura functie OPRITA in config / override-uri pe care `features list` 0.179.0
# o arata totusi pornita. Binarul ia daemon_updates doar din cerinte administrate locale, nu din profil; `exec` nu porneste
# daemonul (RAPORT_V468.md, runda 9). Acceptata DOAR in forma din instantaneul real: un rand, stadiul "stable", starea true.
# Alta stare (inclusiv false), alt stadiu, rand dublat sau lipsa = refuz. Ramane trimisa false (GetJakFeaturesOff).
function GetJakFeaturesAccepted {
 return [ordered]@{daemon_updates='stable'}
}
function GetJakConfig {
 # Modelul implicit (fara -m din lansator) = gpt-6.3-astra, efort high. Un -m explicit din lista
 # lansatorului (gpt-6-astra etc.) inlocuieste doar modelul; efortul ramane high.
 return @'
model = "gpt-6.3-astra"
model_reasoning_effort = "high"
approval_policy = "never"
sandbox_mode = "read-only"
forced_login_method = "chatgpt"
cli_auth_credentials_store = "file"
check_for_update_on_startup = false
notify = []
allow_login_shell = false

[windows]
sandbox = "unelevated"

[features]
apps = false
plugins = false
remote_plugin = false
skill_mcp_dependency_install = false
hooks = false
plugin_hooks = false
codex_hooks = false
connectors = false
enable_mcp_apps = false
apps_early_resource_discovery = false
browser_use = false
browser_use_external = false
in_app_browser = false
computer_use = false
remote_control = false
external_migration = false
external_agent_memory_import = false
memories = false
memory_tool = false
image_generation = false
recommended_plugins = false
plugin_discovery_prefetch = false
plugin_sharing = false
tool_suggest = false
daemon_auto_start = false
daemon_updates = false
in_app_updates = false
shell_snapshot = false
goals = false
multi_agent = false
workspace_dependencies = false
code_mode_host = false
browser_use_full_cdp_access = false
in_app_chat = false
in_app_dictation = false
in_app_local_automation = false
in_app_voice = false
auth_elicitation = false
tool_call_mcp_elicitation = false

[skills]
include_instructions = false

[skills.bundled]
enabled = false

[projects.'C:\Users\Gazpet-Ai\gazpet-erp']
trust_level = "untrusted"

'@
}

function InitializeJakProfile([string]$pawRoot,[string]$readerSid) {
 # Apel exclusiv din Install, sub bariera globala si cu lansatoarele oprite.
 $state=Join-Path $pawRoot 'state';[void](AssertCdxPath $state)
 if(-not(Test-Path -LiteralPath $state)){[void][IO.Directory]::CreateDirectory($state);SetCdxAdminAcl $state $readerSid}
 AssertCdxAdminAcl $state
 $jakHomePath=Join-Path $state 'jak-home';[void](AssertCdxPath $jakHomePath)
 if(-not(Test-Path -LiteralPath $jakHomePath)){
  [void][IO.Directory]::CreateDirectory($jakHomePath)
  # Ca la cdx: home modificabil pentru login/cache, config protejat separat.
  $acl=New-Object Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true,$false)
  $acl.SetOwner((New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')))
  foreach($sid in @('S-1-5-18','S-1-5-32-544',$readerSid)){
   $rights=if($sid -eq $readerSid){'Modify'}else{'FullControl'}
   $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier($sid)),$rights,'ContainerInherit,ObjectInherit','None','Allow')))
  }
  Set-Acl -LiteralPath $jakHomePath -AclObject $acl
 }
 $config=Join-Path $jakHomePath 'config.toml';[void](AssertCdxPath $config)
 # r2: scriere atomica (fisier nou + File.Replace), nu rescriere pe loc.
 WriteJakFileAtomic $config ((New-Object Text.UTF8Encoding($false)).GetBytes((GetJakConfig))) $readerSid
}

function WriteJakFileAtomic([string]$path,[byte[]]$bytes,[string]$readerSid) {
 # Fisierul tinta e fie vechi, fie nou, niciodata pe jumatate: continutul se scrie intr-un fisier NOU din acelasi
 # folder, primeste ACL admin, apoi inlocuieste tinta printr-o singura operatie NTFS (File.Replace / Move).
 $path=AssertCdxPath $path
 $tmp=AssertCdxPath ($path+'.paw-nou')
 # Rest de la o cadere anterioara (proces oprit, finally nerulat): sters inainte de orice scriere.
 RemoveJakFile $tmp
 $hadTarget=Test-Path -LiteralPath $path
 $leaf=Split-Path $path -Leaf
 $created=$false;$err=$null
 try {
  $fs=[IO.File]::Open($tmp,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $created=$true
  try {$fs.Write($bytes,0,$bytes.Length);$fs.Flush($true)} finally {$fs.Dispose()}
  JakPas ('scriere_temp:'+$leaf)
  SetCdxAdminAcl $tmp $readerSid
  JakPas ('scriere_acl:'+$leaf)
  if($hadTarget){AssertCdxSingleFile $path;[IO.File]::Replace($tmp,$path,[NullString]::Value)}
  else{[IO.File]::Move($tmp,$path)}
 } catch {$err=$_}
 finally {
  # r4 (Jakarinos r3, P2): temporarul creat AICI nu ramane dupa niciun esec (scriere, ACL, inlocuire).
  # Se sterge doar <tinta>.paw-nou, niciodata tinta. Singura exceptie: tinta exista inainte si acum lipseste
  # (ReplaceFile fara copie de rezerva poate pierde tinta si lasa inlocuitorul sub numele lui): temporarul e
  # atunci singura copie, ramane pe loc si eroarea il numeste (jak refuza un config lipsa; revenirea il rescrie).
  if($created -and (Test-Path -LiteralPath $tmp)){
   $rest=$null
   if($hadTarget -and -not(Test-Path -LiteralPath $path)){$rest='tinta lipsa, continutul e doar in temporar'}
   else{try {RemoveJakFile $tmp} catch {$rest='nu s-a putut sterge ('+$_.Exception.Message+')'}}
   if($rest){
    $m='jak_temporar_ramas: '+$tmp+': '+$rest
    if($err){$m+=' / '+$err.Exception.Message}
    throw $m
   }
  }
 }
 if($err){throw $err}
 SetCdxAdminAcl $path $readerSid
 AssertCdxSingleFile $path
 $sha=[Security.Cryptography.SHA256]::Create()
 try {$want=([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','')} finally {$sha.Dispose()}
 if((HashCdx $path) -cne $want){throw ('jak_scriere_neverificata: '+$path)}
}

function GetJakRuntime([string]$binDir) {
 # v4.6.8: runtime-ul propriu jak, instalat protejat de install.ps1 (JakRuntime). Fara rezolvare
 # npm/PATH din profil si FARA cadere pe cdx_install.json: fisier lipsa / alta versiune = refuz.
 # $binDir gol = folderul acestui jak.ps1 (lansatorul); instalarea verifica si copia pregatita inainte de comutare.
 if(-not $binDir){$binDir=$PSScriptRoot}
 $cfgPath=Join-Path $binDir 'jak_install.json'
 if(-not(Test-Path -LiteralPath $cfgPath -PathType Leaf)){throw 'jak_install_lipsa'}
 AssertCdxSingleFile $cfgPath;AssertCdxAdminAcl $cfgPath
 $cfg=Get-Content -LiteralPath $cfgPath -Raw | ConvertFrom-Json
 if($cfg.schema -ne 1 -or $cfg.kind -cne 'jak' -or $cfg.version -cne (GetJakCodexVersion)){throw 'jak_runtime_versiune'}
 $root=AssertCdxPath ([IO.Path]::GetFullPath([string]$cfg.runtime_root))
 if(-not $root.StartsWith((Join-Path $PAW_ROOT 'codex')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'jak_runtime_outside'}
 if(-not (Split-Path $root -Leaf).StartsWith((GetJakCodexVersion)+'-',[StringComparison]::Ordinal)){throw 'jak_runtime_versiune'}
 foreach($p in @($PAW_ROOT,(Join-Path $PAW_ROOT 'codex'),$root)){AssertCdxAdminAcl $p}
 foreach($entry in GetCdxTree $root){AssertCdxAdminAcl $entry.FullName}
 $manifest=Join-Path $binDir 'jak_runtime_manifest.json'
 AssertCdxSingleFile $manifest;AssertCdxAdminAcl $manifest
 AssertCdxHashes (GetCdxTreeHashes $root) (Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json)
 $pkg=Get-Content -LiteralPath (Join-Path $root 'package\package.json') -Raw | ConvertFrom-Json
 if($pkg.name -cne '@openai/codex' -or $pkg.version -cne (GetJakCodexVersion)){throw 'jak_runtime_versiune'}
 $node=Join-Path $root 'node.exe';$cli=Join-Path $root 'package\bin\codex.js'
 AssertCdxSingleFile $node;AssertCdxSingleFile $cli
 return @{exe=$node;cli=$cli}
}

function GetJakPackageTreeSha256($treeHashes) {
 # Amprenta unei copii Codex: SHA256 pe JSON-ul compact al hash-urilor din arbore (aceeasi forma ca
 # manifestul runtime-ului). Calculata la pasul 2 (N) pe copia npm si comparata la instalare (A).
 $json=$treeHashes | ConvertTo-Json -Depth 30 -Compress
 $sha=[Security.Cryptography.SHA256]::Create()
 try {return ([BitConverter]::ToString($sha.ComputeHash((New-Object Text.UTF8Encoding($false)).GetBytes($json)))).Replace('-','')}
 finally {$sha.Dispose()}
}

function InstallJakRuntime([string]$pawRoot,[string]$package,[string]$nodeExe,[string]$readerSid,[string]$id,[string]$treeSha,[string]$binDir) {
 # Apel exclusiv din install.ps1 (admin), sub bariera globala, cu lansatoarele oprite.
 # Copie fixata noua sub Paw\codex\<versiune>-<id>; copiile vechi (0.162.0) raman pentru revenire / cdx.
 if($treeSha -notmatch '^[A-Fa-f0-9]{64}$'){throw 'jak_pachet_amprenta_lipsa'}
 $package=AssertCdxPath $package;AssertCdxSingleFile $nodeExe
 $pkg=Get-Content -LiteralPath (Join-Path $package 'package.json') -Raw | ConvertFrom-Json
 if($pkg.name -cne '@openai/codex' -or $pkg.version -cne (GetJakCodexVersion)){throw 'jak_pachet_versiune'}
 $native=Join-Path $package 'node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe'
 if(-not(Test-Path -LiteralPath $native -PathType Leaf)){throw 'jak_pachet_fara_nativ'}
 # O singura citire a arborelui: aceeasi multime de hash-uri e comparata cu amprenta revizuita si cu copia.
 $source=GetCdxTreeHashes $package
 if((GetJakPackageTreeSha256 $source) -ine $treeSha){throw 'jak_pachet_nerevizuit'}
 $nodeHash=HashCdx $nodeExe
 $codexRoot=Join-Path $pawRoot 'codex'
 if(-not(Test-Path -LiteralPath $codexRoot)){[void][IO.Directory]::CreateDirectory($codexRoot);SetCdxAdminAcl $codexRoot $readerSid}
 AssertCdxAdminAcl $codexRoot
 $leaf=(GetJakCodexVersion)+'-'+$id
 $runtime=Join-Path $codexRoot $leaf
 # r2: copierea se face intr-un folder "partial-..." (GetJakRuntime nu-l accepta niciodata: nu incepe cu versiunea);
 # doar copia completa si verificata devine runtime, printr-o singura redenumire. Esec = folderul partial sters.
 $partial=Join-Path $codexRoot ('partial-'+$leaf)
 foreach($p in @($runtime,$partial)){if(Test-Path -LiteralPath $p){throw 'jak_runtime_exista'}}
 [void][IO.Directory]::CreateDirectory($partial)
 try {
  SetCdxAdminAcl $partial $readerSid
  Copy-Item -LiteralPath $package -Destination (Join-Path $partial 'package') -Recurse
  Copy-Item -LiteralPath $nodeExe -Destination (Join-Path $partial 'node.exe')
  JakPas 'runtime_copie'
  AssertCdxHashes $source (GetCdxTreeHashes (Join-Path $partial 'package'))
  AssertCdxHashes $source (GetCdxTreeHashes $package)
  if((HashCdx (Join-Path $partial 'node.exe')) -ne $nodeHash){throw 'jak_node_schimbat'}
  foreach($e in GetCdxTree $partial){SetCdxAdminAcl $e.FullName $readerSid}
  AssertCdxAdminAcl $partial
  Move-Item -LiteralPath $partial -Destination $runtime
 } catch {
  $err=$_
  try {RemoveJakTree $partial $codexRoot} catch {throw ('jak_runtime_partial_ramas (nefolosit): '+$partial+' / '+$err.Exception.Message)}
  throw $err
 }
 AssertCdxAdminAcl $runtime
 WriteCdxJson (Join-Path $binDir 'jak_install.json') ([ordered]@{schema=1;kind='jak';version=(GetJakCodexVersion);runtime_root=$runtime})
 WriteCdxJson (Join-Path $binDir 'jak_runtime_manifest.json') (GetCdxTreeHashes $runtime)
 foreach($n in @('jak_install.json','jak_runtime_manifest.json')){SetCdxAdminAcl (Join-Path $binDir $n) $readerSid}
 return $runtime
}

# --- r2: instalare / revenire fara stari pe jumatate (apel DOAR din install.ps1, admin, sub bariera) ---
# Principiu: tot ce e nou se pregateste ALATURI (bin-staged-v468-<id>, codex\partial-...), complet si verificat;
# bin se schimba prin redenumiri atomice ale folderului intreg, config.toml jak prin File.Replace.
# Orice stare intermediara e sigura: bin e mereu un folder complet (vechi sau nou), iar o pereche bin/config
# nepotrivita face jak sa refuze (config.toml comparat exact cu GetJakConfig, in v4.6.6 si in v4.6.8).
# RestoreJakState e reluabila: din orice punct (inclusiv o revenire intrerupta) duce la starea de dinainte.
function JakPas([string]$nume) {}   # punct de injectie pentru teste (gol in productie)

function RemoveJakTree([string]$path,[string]$parent) {
 # Sterge DOAR un folder creat de instalarea jak, direct sub $parent; GetCdxTree refuza reparse points /
 # hardlinks inainte de orice stergere (Remove-Item nu urmeaza nicio legatura).
 $path=AssertCdxPath $path
 if((Split-Path $path -Parent) -ine ([IO.Path]::GetFullPath($parent)).TrimEnd('\')){throw 'jak_stergere_in_afara'}
 if(-not(Test-Path -LiteralPath $path)){return}
 [void]@(GetCdxTree $path)
 Remove-Item -LiteralPath $path -Recurse -Force
 if(Test-Path -LiteralPath $path){throw ('jak_stergere_incompleta: '+$path)}
}

function RemoveJakFile([string]$path) {
 # r4: sterge DOAR un fisier simplu (fara reparse / hardlink, verificat de AssertCdxSingleFile); lipsa = nimic de facut.
 # Folder sau legatura in locul lui = refuz, nimic sters.
 $path=AssertCdxPath $path
 if(-not(Test-Path -LiteralPath $path)){return}
 AssertCdxSingleFile $path
 [IO.File]::Delete($path)
 if(Test-Path -LiteralPath $path){throw ('jak_stergere_incompleta: '+$path)}
}

function RemoveJakPreMarker([string]$pawRoot,[string]$audit,[string]$id) {
 # r4: inainte de bin_inainte.json nu s-a schimbat nimic; resturile din audit ale acestei instalari (copia
 # config.toml si temporarul markerului) se sterg. Apel DOAR cand markerul lipseste.
 if(Test-Path -LiteralPath (Join-Path $audit 'bin_inainte.json')){throw 'jak_marker_exista'}
 # r5 (Jakarinos r4, P2): copia config din audit poate fi singura copie a config-ului vechi daca instalarea a trecut
 # de marker. Orice urma de dupa marker (bin_nou.json, folderele acestei instalari) fara marker = stare
 # contradictorie: refuz, nimic sters.
 $codexRoot=Join-Path $pawRoot 'codex';$leaf=(GetJakCodexVersion)+'-'+$id
 foreach($p in @((Join-Path $audit 'bin_nou.json'),(Join-Path $pawRoot ('bin-staged-v468-'+$id)),(Join-Path $pawRoot ('bin-retired-v468-'+$id)),(Join-Path $pawRoot ('bin-anulat-v468-'+$id)),(Join-Path $codexRoot $leaf),(Join-Path $codexRoot ('partial-'+$leaf)))){
  if(Test-Path -LiteralPath $p){throw ('jak_audit_fara_marker_contradictoriu: '+$p+' (nimic sters)')}
 }
 foreach($n in @('jak-home-config.toml.v466','bin_inainte.json.paw-nou')){RemoveJakFile (Join-Path $audit $n)}
}

function CopyJakBinTree([string]$from,[string]$to,[string]$readerSid) {
 # Copie fidela a lui bin (fisiere + foldere). GetCdxTree refuza reparse points / hardlinks.
 $from=([IO.Path]::GetFullPath($from)).TrimEnd('\')
 foreach($e in @(GetCdxTree $from)){
  $dest=Join-Path $to $e.FullName.Substring($from.Length+1)
  if($e.PSIsContainer){[void][IO.Directory]::CreateDirectory($dest)}
  else{[void][IO.Directory]::CreateDirectory((Split-Path $dest -Parent));[IO.File]::Copy($e.FullName,$dest,$false)}
 }
 foreach($e in @(GetCdxTree $to)){SetCdxAdminAcl $e.FullName $readerSid}
}

function GetJakTreeJson([string]$root) {return ((GetCdxTreeHashes $root) | ConvertTo-Json -Depth 30 -Compress)}
function ReadJakAuditJson([string]$path) {
 AssertCdxAdminAcl $path;AssertCdxSingleFile $path
 return ((Get-Content -LiteralPath $path -Raw | ConvertFrom-Json) | ConvertTo-Json -Depth 30 -Compress)
}

function InstallJakBin([string]$pawRoot,[string]$bin,[string]$stage,[string]$audit,[string]$id,[string]$package,[string]$nodeExe,[string]$treeSha,[string]$readerSid) {
 # $audit exista deja (admin). Pana la comutare, bin si jak-home nu sunt atinse.
 $names=@(GetJakDeltaFiles)+@('SHA256.json')
 $staged=Join-Path $pawRoot ('bin-staged-v468-'+$id)
 $retired=Join-Path $pawRoot ('bin-retired-v468-'+$id)
 $config=Join-Path $pawRoot 'state\jak-home\config.toml'
 foreach($p in @($staged,$retired,(Join-Path $pawRoot ('bin-anulat-v468-'+$id)))){if(Test-Path -LiteralPath $p){throw 'jak_instalare_reluata'}}
 AssertCdxSingleFile $config
 # Starea de dinainte, in audit (admin): config.toml jak, apoi arborele complet al lui bin. bin_inainte.json se
 # scrie ULTIMUL (prin fisier nou + redenumire): existenta lui = copia de siguranta completa.
 $copy=Join-Path $audit 'jak-home-config.toml.v466'
 foreach($p in @($copy,(Join-Path $audit 'bin_inainte.json'))){if(Test-Path -LiteralPath $p){throw 'jak_instalare_reluata'}}
 # r4 (Jakarinos r3, P2): un esec inainte de marker nu lasa nimic in audit (copia config + temporarul markerului).
 # Copia nu exista inainte (verificat mai sus), deci orice fisier de pe calea ei e al acestui apel.
 try {
  [IO.File]::Copy($config,$copy,$false)
  SetCdxAdminAcl $copy $readerSid
  JakPas 'copie_config'
  if((HashCdx $copy) -cne (HashCdx $config)){throw 'jak_copie_config_neverificata'}
  $before=GetCdxTreeHashes $bin
  WriteJakFileAtomic (Join-Path $audit 'bin_inainte.json') ((New-Object Text.UTF8Encoding($false)).GetBytes(($before|ConvertTo-Json -Depth 30))) $readerSid
 } catch {
  $err=$_
  if(-not(Test-Path -LiteralPath (Join-Path $audit 'bin_inainte.json'))){
   try {RemoveJakPreMarker $pawRoot $audit $id} catch {throw ('jak_audit_rest: '+$_.Exception.Message+' / '+$err.Exception.Message)}
  }
  throw $err
 }
 JakPas 'pregatire'
 [void][IO.Directory]::CreateDirectory($staged);SetCdxAdminAcl $staged $readerSid
 CopyJakBinTree $bin $staged $readerSid
 JakPas 'copie_bin'
 foreach($n in $names){$d=Join-Path $staged $n;[IO.File]::Copy((Join-Path $stage $n),$d,$true);SetCdxAdminAcl $d $readerSid}
 [void](InstallJakRuntime $pawRoot $package $nodeExe $readerSid $id $treeSha $staged)
 JakPas 'runtime'
 # Copia pregatita = bin-ul de azi, cu EXACT delta jak (fisierele din pachet) + cei doi pointeri jak.
 $new=GetCdxTreeHashes $staged
 $want=[ordered]@{}
 foreach($k in @($before.Keys)+@('jak_install.json','jak_runtime_manifest.json')){
  if(@('jak_install.json','jak_runtime_manifest.json') -ccontains $k){$want[$k]=$new[$k]}
  elseif($names -ccontains $k){$want[$k]=HashCdx (Join-Path $stage $k)}
  else{$want[$k]=$before[$k]}
 }
 foreach($k in @($new.Keys)){if(-not $want.Contains($k)){throw ('jak_copie_bin_in_plus: '+$k)}}
 foreach($k in @($want.Keys)){if([string]$new[$k] -cne [string]$want[$k]){throw ('jak_copie_bin_diferita: '+$k)}}
 [void](GetJakRuntime $staged)
 WriteJakFileAtomic (Join-Path $audit 'bin_nou.json') ((New-Object Text.UTF8Encoding($false)).GetBytes(($new|ConvertTo-Json -Depth 30))) $readerSid
 JakPas 'verificare'
 # Comutare: doua redenumiri ale folderului intreg (lansatoarele oprite, bariera tinuta).
 Move-Item -LiteralPath $bin -Destination $retired
 try {JakPas 'comutare';Move-Item -LiteralPath $staged -Destination $bin}
 catch {$err=$_;Move-Item -LiteralPath $retired -Destination $bin;throw $err}
 if((GetJakTreeJson $bin) -cne ($new | ConvertTo-Json -Depth 30 -Compress)){throw 'jak_comutare_neverificata'}
 JakPas 'dupa_comutare'
 WriteJakFileAtomic $config ((New-Object Text.UTF8Encoding($false)).GetBytes((GetJakConfig))) $readerSid
 JakPas 'config'
}

function RestoreJakState([string]$pawRoot,[string]$bin,[string]$audit,[string]$id,[string]$readerSid) {
 # Reluabila si idempotenta: bin = arborele din bin_inainte.json, config.toml jak = copia din audit,
 # folderele noi ale ACESTEI instalari (bin pregatit, runtime 0.179.0, partial) sterse.
 # bin intr-o stare necunoscuta (nici vechi, nici nou) = refuz, nimic atins.
 $staged=Join-Path $pawRoot ('bin-staged-v468-'+$id)
 $retired=Join-Path $pawRoot ('bin-retired-v468-'+$id)
 $out=Join-Path $pawRoot ('bin-anulat-v468-'+$id)
 $config=Join-Path $pawRoot 'state\jak-home\config.toml'
 $oldConfig=Join-Path $audit 'jak-home-config.toml.v466'
 # InstallJakBin scrie bin_inainte.json INAINTEA oricarei alte schimbari: lipsa lui = nimic atins
 # (r4: doar resturile din audit de dinaintea markerului, daca o cadere le-a lasat, se sterg).
 if(-not(Test-Path -LiteralPath (Join-Path $audit 'bin_inainte.json'))){RemoveJakPreMarker $pawRoot $audit $id;return}
 $before=ReadJakAuditJson (Join-Path $audit 'bin_inainte.json')
 AssertCdxAdminAcl $oldConfig;AssertCdxSingleFile $oldConfig
 $newPath=Join-Path $audit 'bin_nou.json'
 $new=if(Test-Path -LiteralPath $newPath){ReadJakAuditJson $newPath}else{$null}
 JakPas 'revenire_start'
 if(-not(Test-Path -LiteralPath $bin)){
  # Comutare intrerupta intre cele doua redenumiri.
  if((GetJakTreeJson $retired) -cne $before){throw 'jak_revenire_bin_vechi_diferit'}
  Move-Item -LiteralPath $retired -Destination $bin
 } else {
  $now=GetJakTreeJson $bin
  if($now -ceq $before){}
  elseif($new -and $now -ceq $new){
   if((GetJakTreeJson $retired) -cne $before){throw 'jak_revenire_bin_vechi_diferit'}
   if(Test-Path -LiteralPath $out){throw 'jak_revenire_anulat_exista'}
   Move-Item -LiteralPath $bin -Destination $out
   try {JakPas 'revenire_comutare';Move-Item -LiteralPath $retired -Destination $bin}
   catch {$err=$_;Move-Item -LiteralPath $out -Destination $bin;throw $err}
  }
  else {throw 'jak_revenire_bin_necunoscut (schimbat dupa instalare): nimic atins'}
 }
 JakPas 'revenire_bin'
 # r4: config.toml lipsa (inlocuire esuata care a pierdut tinta) = rescris din audit, ca un config diferit.
 if(-not(Test-Path -LiteralPath $config) -or (HashCdx $config) -cne (HashCdx $oldConfig)){WriteJakFileAtomic $config ([IO.File]::ReadAllBytes($oldConfig)) $readerSid}
 JakPas 'revenire_config'
 if((GetJakTreeJson $bin) -cne $before){throw 'jak_revenire_incompleta: bin'}
 if((HashCdx $config) -cne (HashCdx $oldConfig)){throw 'jak_revenire_incompleta: config.toml'}
 # r4 (Jakarinos r3, P2): temporarele scrierilor atomice ramase dupa o cadere (config identic cu cel vechi,
 # deci temporarul nu mai e copia nimanui; temporarele markerelor din audit nu sunt citite niciodata).
 foreach($t in @(($config+'.paw-nou'),(Join-Path $audit 'bin_inainte.json.paw-nou'),(Join-Path $audit 'bin_nou.json.paw-nou'))){
  try {RemoveJakFile $t}
  catch {throw ('jak_curatare_incompleta: '+$t+' (jak e deja revenit; fisierul ramas nu e folosit)')}
 }
 # bin + config sunt cele vechi (jak merge pe 0.162.0); urmeaza doar curatenia folderelor nefolosite.
 $codexRoot=Join-Path $pawRoot 'codex'
 $leaf=(GetJakCodexVersion)+'-'+$id
 foreach($pair in @(@($staged,$pawRoot),@((Join-Path $codexRoot $leaf),$codexRoot),@((Join-Path $codexRoot ('partial-'+$leaf)),$codexRoot))){
  try {RemoveJakTree $pair[0] $pair[1]}
  catch {throw ('jak_curatare_incompleta: '+$pair[0]+' (jak e deja revenit; folderul ramas nu e folosit)')}
 }
}

# Fisierele pe care v4.6.8 le schimba in bin. Restul (si TOATE fisierele din legatura cdx) trebuie sa fie
# octet cu octet cele instalate; jak_install.json / jak_runtime_manifest.json sunt generate la instalare.
function GetJakDeltaFiles { return @('jak.ps1','jak_config_probe.py','install.ps1') }
function AssertJakDelta($manifest,[string]$stage,[string]$bin) {
 foreach($name in @($manifest.PSObject.Properties.Name)){
  if(@(GetJakDeltaFiles) -ccontains $name){$f=Join-Path $stage $name}else{$f=Join-Path $bin $name}
  AssertCdxSingleFile $f
  if((HashCdx $f) -ine [string]$manifest.$name){throw ('jak_delta_nepermis: '+$name)}
 }
}

function GetJakOverrides {
 $overrides=@('-c','windows.sandbox="unelevated"','-c','notify=[]','-c','check_for_update_on_startup=false')
 # r9 (hotararea coordonatoarei, intarire): shell-ul modelului nu porneste ca "login" (implicit true in 0.179.0).
 $overrides+=@('-c','allow_login_shell=false')
 # r2: politica de aprobare, sandbox-ul si skills fortate si din linia de comanda (ca functiile).
 $overrides+=@('-c','approval_policy="never"','-c','sandbox_mode="read-only"','-c','skills.include_instructions=false','-c','skills.bundled.enabled=false')
 foreach($name in @(GetJakFeaturesOff)){
  $overrides+=@('-c',('features.'+$name+'=false'))
 }
 # r8: proiectul NU mai e fortat din linia de comanda. Pe binarul real, `-c projects."<cale>".trust_level` nu desparte cheia
 # cu ghilimele: crea un AL DOILEA proiect, cu numele "<cale>" intre ghilimele (dublura in config/read). Proiectul (untrusted)
 # vine doar din config.toml jak, comparat exact cu GetJakConfig inainte de fiecare rulare; sonda cere `projects` EXACT.
 return ,$overrides
}

function AssertJakFeaturesList([string]$text) {
 # `features list` aplica si cerintele administrate. r8 (forma reala 0.179.0): fiecare rand = nume, stadiu, stare;
 # orice alt rand nevid sau un nume de doua ori = refuz. Functiile oprite apar O DATA si sunt false, in afara de aliasuri
 # (GetJakFeatureAliases): aliasul trebuie sa LIPSEASCA, iar canonica lui sa fie prezenta si false. Functiile true =
 # EXACT instantaneul GetJakFeaturesTrue (una in plus sau lipsa = refuz). Motivul numeste functiile (fara valori).
 # r9: exceptia GetJakFeaturesAccepted (daemon_updates) = EXACT "stable true", o singura data; orice alta forma = refuz.
 $state=@{};$stage=@{};$bad=New-Object Collections.Generic.List[string]
 foreach($line in @($text -split "`n")){
  if($line -cmatch '^[ \t\r]*$'){continue}
  if($line -cnotmatch '^([a-z0-9_.]+)[ \t]+([a-z][a-z ]*[a-z])[ \t]+(true|false)[ \t\r]*$'){$bad.Add('format');continue}
  if($state.ContainsKey($matches[1])){$bad.Add($matches[1]);continue}
  $state[$matches[1]]=$matches[3];$stage[$matches[1]]=$matches[2]
 }
 $aliases=GetJakFeatureAliases
 $accepted=GetJakFeaturesAccepted
 foreach($name in @(GetJakFeaturesOff)){
  if($aliases.Contains($name)){
   if($state.ContainsKey($name) -or $state[$aliases[$name]] -cne 'false'){$bad.Add($name)}
  } elseif($accepted.Contains($name)){
   if($state[$name] -cne 'true' -or $stage[$name] -cne $accepted[$name]){$bad.Add($name)}
  } elseif($state[$name] -cne 'false'){$bad.Add($name)}
 }
 $want=@(GetJakFeaturesTrue)
 foreach($name in @($state.Keys | Sort-Object)){
  if(($state[$name] -ceq 'true') -ne (($want -ccontains $name) -or $accepted.Contains($name))){$bad.Add($name)}
 }
 foreach($name in $want){if($state[$name] -cne 'true'){$bad.Add($name)}}
 if($bad.Count){throw ('jak_features_active_sau_necunoscute: '+((@($bad | Select-Object -Unique)) -join ','))}
}

# CLI 0.179.0 (verificat in binar, ca la 0.162.0): `exec --ignore-rules` = "Do not load user or project
# execpolicy .rules files"; ramane folderul System. Straturi de config: system / user / project / mdm /
# session_flags / plugin / cloud_requirements / cloud_managed_config / legacy_managed_config_file /
# legacy_managed_config_mdm. NOU fata de 0.162.0: cerinte din registru (SOFTWARE\Policies\OpenAI\Codex).
# Reject ALL local system policy inputs (fisiere SI registru); do not parse Starlark/TOML with a regex.
function GetJakSystemPolicyRoots {
 $common=[Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)
 if([string]::IsNullOrWhiteSpace($common)){throw 'jak_rules_neverificabile'}
 return @((Join-Path $common 'OpenAI\Codex'),'C:\ProgramData\OpenAI\Codex') | Select-Object -Unique
}
function GetJakRegistryPolicyRoots {
 # Orice cheie de politici OpenAI (masina, utilizator, vederea 32 de biti) = refuz, ca fisierele system.
 return @('HKLM:\SOFTWARE\Policies\OpenAI','HKCU:\SOFTWARE\Policies\OpenAI','HKLM:\SOFTWARE\WOW6432Node\Policies\OpenAI')
}
function GetJakPolicyItem([string]$path) {
 try {return Get-Item -LiteralPath $path -Force -ErrorAction Stop}
 catch [Management.Automation.ItemNotFoundException] {return $null}
 catch {throw 'jak_rules_neverificabile'}
}
function AssertJakRules([string]$jakHomePath) {
 try {
  foreach($root in @(GetJakSystemPolicyRoots)){
   # Check ancestors too: a junction must not redirect the policy namespace.
   $cursor=$root
   while($cursor){
    $item=GetJakPolicyItem $cursor
    if($item -and ((-not $item.PSIsContainer) -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint))){throw 'policy'}
    $cursor=Split-Path $cursor -Parent
   }
   # r2: si skills / instructiuni administrate din ProgramData.
   foreach($name in @('config.toml','requirements.toml','managed_config.toml','skills','AGENTS.md','AGENTS.override.md')){
    if(GetJakPolicyItem (Join-Path $root $name)){throw 'policy'}
   }
  }
  # 0.179.0: cerinte administrate si din registru. Cheie prezenta (oricare valoare) = refuz;
  # acces refuzat / eroare de citire = refuz (GetJakPolicyItem), nu absenta.
  foreach($key in @(GetJakRegistryPolicyRoots)){
   if(GetJakPolicyItem $key){throw 'policy'}
  }
  # Home rules also refused, even though exec ignores them: fail before MCP.
  foreach($root in @($jakHomePath)+@(GetJakSystemPolicyRoots)){
   $dir=GetJakPolicyItem (Join-Path $root 'rules')
   if($dir){
    if((-not $dir.PSIsContainer) -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'policy'}
    $files=@(Get-ChildItem -LiteralPath $dir.FullName -Force -ErrorAction Stop)
    if(@($files | Where-Object {$_.Extension -ieq '.rules' -or ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)}).Count){throw 'policy'}
   }
  }
 } catch {throw 'jak_rules_neverificabile'}
}

function AssertJakMcp([string]$exe,[string]$cli,[string[]]$overrides,[string]$repo,[int]$timeout,$childEnv) {
 # Config/read inspects merged notify/hooks and configured MCP. Features list
 # applies managed requirements, including Apps synthesized only at runtime.
 $clock=[Diagnostics.Stopwatch]::StartNew()
 $probe=Join-Path $PSScriptRoot 'jak_config_probe.py'
 AssertCdxSingleFile $probe;AssertCdxAdminAcl $probe
 $r=Ruleaza 'C:\Program Files\Python313\python.exe' (@('-I','-B',$probe,$exe,$cli,$repo)+$overrides) '' $repo $timeout $childEnv $true $true
 if($r.timeout -or $r.exit -ne 0 -or ([string]$r.out).Trim() -cne 'JAK_CONFIG_OK'){
  # Motivul sondei (doar nume de cheie, fara valori) ajuta la diagnostic; orice alt text = fara motiv.
  $motiv=if(([string]$r.out).Trim() -cmatch '^JAK_CONFIG_REFUZAT ([a-z_]{1,40})$'){' '+$matches[1]}else{''}
  throw ('jak_config_efectiv_refuzat'+$motiv)
 }
 $remaining=[int][Math]::Floor($timeout-$clock.Elapsed.TotalSeconds)
 if($remaining -lt 1){throw 'jak_preflight_timeout'}
 $r=Ruleaza $exe (@($cli)+$overrides+@('features','list')) '' $repo $remaining $childEnv $true $true
 if($r.timeout -or $r.exit -ne 0){throw 'jak_features_neverificabile'}
 AssertJakFeaturesList ([string]$r.out)
 $remaining=[int][Math]::Floor($timeout-$clock.Elapsed.TotalSeconds)
 if($remaining -lt 1){throw 'jak_preflight_timeout'}
 $r=Ruleaza $exe (@($cli)+$overrides+@('mcp','list','--json')) '' $repo $remaining $childEnv $true $true
 if($r.timeout -or $r.exit -ne 0 -or ([string]$r.out).Trim() -cnotmatch '^\[[ \t\r\n]*\]$'){throw 'jak_mcp_refuzat'}
}

function GetJakUserProfile {
 $p=[Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
 if([string]::IsNullOrWhiteSpace($p)){throw 'jak_continut_extern_neverificabil'}
 return $p
}
function GetJakParentRefused { return @('.agents','AGENTS.md','AGENTS.override.md') }
function AssertJakNoExternalContent([string]$jakHomePath,[string]$repo) {
 # r2: locurile din care Codex 0.179.0 descopera skills, instructiuni, agenti, hooks sau config de proiect
 # (capability_locations: codex-home-skills, .agents/skills, user-agent-skills, system-skills; .codex/config.toml,
 # .codex/agents, .codex/hooks; AGENTS.md / AGENTS.override.md globale). Prezent / ilizibil = refuz.
 # Dovada la rulare vine din sonda (skills/list gol, fara strat project); aceasta e garda pe disc, inainte si dupa.
 # Ramane PERMIS (declarat in raport): AGENTS.md din radacina repo-ului (versionat, revizuit prin PR).
 try {
  foreach($name in @('AGENTS.md','AGENTS.override.md','agents','hooks','hooks.json','prompts','plugins','.agents')){
   if(GetJakPolicyItem (Join-Path $jakHomePath $name)){throw 'extern'}
  }
  # skills din jak-home: admis DOAR folderul .system scris de Codex din binar (bundled = oprit in config;
  # sonda dovedeste ca nu se incarca nimic). Orice alt skill = refuz.
  $skills=GetJakPolicyItem (Join-Path $jakHomePath 'skills')
  if($skills){
   if((-not $skills.PSIsContainer) -or ($skills.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'extern'}
   foreach($e in @(Get-ChildItem -LiteralPath $skills.FullName -Force -ErrorAction Stop)){
    if($e.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'extern'}
    if(-not(($e.PSIsContainer -and $e.Name -ceq '.system') -or ((-not $e.PSIsContainer) -and $e.Name -ceq '.codex-system-skills.marker'))){throw 'extern'}
   }
  }
  if(GetJakPolicyItem (Join-Path (GetJakUserProfile) '.agents')){throw 'extern'}
  foreach($name in @('.codex','.agents','AGENTS.override.md')){
   if(GetJakPolicyItem (Join-Path $repo $name)){throw 'extern'}
  }
  # Parintii repo-ului (pana la radacina discului): .agents (skills), AGENTS.md si AGENTS.override.md = refuz.
  # r3 (Jakarinos r2, P1 #1): instructiunile din parinti (ex. C:\Users\<cont>\AGENTS.md) nu sunt nici ale Paw,
  # nici versionate in repo; singura exceptie ramane AGENTS.md din RADACINA repo-ului (lipseste intentionat din lista repo-ului, mai sus).
  # .codex din parinti (= home-ul Codex al contului) nu e citit ca proiect (radacina proiectului = repo-ul, are .git);
  # sonda refuza oricum orice strat "project".
  for($dir=Split-Path ([IO.Path]::GetFullPath($repo)) -Parent;$dir;$dir=Split-Path $dir -Parent){
   foreach($name in @(GetJakParentRefused)){
    if(GetJakPolicyItem (Join-Path $dir $name)){throw 'extern'}
   }
  }
 } catch {throw 'jak_continut_extern_refuzat'}
}

function AssertJakHome([string]$jakHomePath,[string]$repo) {
 if(GetJakPolicyItem (Join-Path $jakHomePath '.env')){throw 'jak_env_refuzat'}
 AssertJakRules $jakHomePath
 AssertJakNoExternalContent $jakHomePath $repo
}

function InvokeJak([string]$exe,[string[]]$argv,[string]$prompt,[string]$repo,[int]$timeout) {
 $clock=[Diagnostics.Stopwatch]::StartNew()
 $jakHomePath=Join-Path $PAW_ROOT 'state\jak-home'
 $config=Join-Path $jakHomePath 'config.toml'
 [void](AssertCdxPath $jakHomePath);AssertCdxSingleFile $config;AssertCdxAdminAcl $config
 if([IO.File]::ReadAllText($config) -cne (GetJakConfig)){throw 'jak_config_modificat; refaceti profilul prin Install'}
 # Lista inchisa: fara tokenuri, CODEX_HOME ori configurari mostenite de la cont.
 $childEnv=@{}
 foreach($name in @('SystemRoot','WINDIR','PATH','PATHEXT','COMSPEC','USERPROFILE','USERNAME','USERDOMAIN','LOCALAPPDATA','APPDATA','TEMP','TMP','HOMEDRIVE','HOMEPATH','ProgramFiles','ProgramFiles(x86)','ProgramData')){
  $value=[Environment]::GetEnvironmentVariable($name)
  if($null -ne $value){$childEnv[$name]=$value}
 }
 $childEnv.CODEX_HOME=$jakHomePath
 if($argv[-1] -cne '-'){throw 'jak_stdin_obligatoriu'}
 $overrides=GetJakOverrides
 $argv=@($argv | Select-Object -SkipLast 1)+@('--ephemeral','--ignore-rules')+$overrides+@('-')
 AssertJakHome $jakHomePath $repo
 AssertJakMcp $exe $argv[0] $overrides $repo ([Math]::Min(60,$timeout)) $childEnv
 AssertJakHome $jakHomePath $repo
 $remaining=[int][Math]::Floor($timeout-$clock.Elapsed.TotalSeconds)
 if($remaining -lt 1){throw 'jak_timeout'}
 try {return (Ruleaza $exe $argv $prompt $repo $remaining $childEnv $true $true)}
 catch {throw 'jak_proces_esuat'}
}
