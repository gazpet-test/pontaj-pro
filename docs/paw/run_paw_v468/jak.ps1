# Profil separat jak: fara integrari sau variabile mostenite.
# v4.6.8: jak are runtime-ul LUI (Codex 0.179.0, jak_install.json + jak_runtime_manifest.json).
# cdx ramane pe cdx_install.json / cdx_runtime_manifest.json (0.162.0), neatinse: certificatul cdx ramane valabil.
function GetJakCodexVersion { return '0.179.0' }
# Functii Codex 0.179.0 care incarca cod / continut din afara (hooks, plugins, apps, conectori, MCP),
# actioneaza in afara sandbox-ului (browser, computer use, control la distanta), importa configurari
# ale altor agenti, pastreaza memorie intre rulari sau pornesc procese / actualizari durabile.
# Toate: false in config.toml SI in override-uri, verificate in config/read (sonda) SI in `features list`.
# Aceeasi lista in jak_config_probe.py (FEATURES_OFF), cu test de paritate.
function GetJakFeaturesOff {
 return @('apps','plugins','remote_plugin','skill_mcp_dependency_install','hooks',
  'plugin_hooks','codex_hooks','connectors','enable_mcp_apps','apps_early_resource_discovery',
  'browser_use','browser_use_external','in_app_browser','computer_use','remote_control',
  'external_migration','external_agent_memory_import','memories','memory_tool','image_generation',
  'recommended_plugins','plugin_discovery_prefetch','plugin_sharing','tool_suggest',
  'daemon_auto_start','daemon_updates','in_app_updates')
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
 if(Test-Path -LiteralPath $config){AssertCdxSingleFile $config}
 [IO.File]::WriteAllText($config,(GetJakConfig),(New-Object Text.UTF8Encoding($false)))
 SetCdxAdminAcl $config $readerSid

}

function GetJakRuntime {
 # v4.6.8: runtime-ul propriu jak, instalat protejat de install.ps1 (JakRuntime). Fara rezolvare
 # npm/PATH din profil si FARA cadere pe cdx_install.json: fisier lipsa / alta versiune = refuz.
 $cfgPath=Join-Path $PSScriptRoot 'jak_install.json'
 if(-not(Test-Path -LiteralPath $cfgPath -PathType Leaf)){throw 'jak_install_lipsa'}
 AssertCdxSingleFile $cfgPath;AssertCdxAdminAcl $cfgPath
 $cfg=Get-Content -LiteralPath $cfgPath -Raw | ConvertFrom-Json
 if($cfg.schema -ne 1 -or $cfg.kind -cne 'jak' -or $cfg.version -cne (GetJakCodexVersion)){throw 'jak_runtime_versiune'}
 $root=AssertCdxPath ([IO.Path]::GetFullPath([string]$cfg.runtime_root))
 if(-not $root.StartsWith((Join-Path $PAW_ROOT 'codex')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'jak_runtime_outside'}
 if(-not (Split-Path $root -Leaf).StartsWith((GetJakCodexVersion)+'-',[StringComparison]::Ordinal)){throw 'jak_runtime_versiune'}
 foreach($p in @($PAW_ROOT,(Join-Path $PAW_ROOT 'codex'),$root)){AssertCdxAdminAcl $p}
 foreach($entry in GetCdxTree $root){AssertCdxAdminAcl $entry.FullName}
 $manifest=Join-Path $PSScriptRoot 'jak_runtime_manifest.json'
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
 $runtime=Join-Path $codexRoot ((GetJakCodexVersion)+'-'+$id)
 if(Test-Path -LiteralPath $runtime){throw 'jak_runtime_exista'}
 [void][IO.Directory]::CreateDirectory($runtime);SetCdxAdminAcl $runtime $readerSid
 Copy-Item -LiteralPath $package -Destination (Join-Path $runtime 'package') -Recurse
 Copy-Item -LiteralPath $nodeExe -Destination (Join-Path $runtime 'node.exe')
 AssertCdxHashes $source (GetCdxTreeHashes (Join-Path $runtime 'package'))
 AssertCdxHashes $source (GetCdxTreeHashes $package)
 if((HashCdx (Join-Path $runtime 'node.exe')) -ne $nodeHash){throw 'jak_node_schimbat'}
 foreach($e in GetCdxTree $runtime){SetCdxAdminAcl $e.FullName $readerSid}
 AssertCdxAdminAcl $runtime
 WriteCdxJson (Join-Path $binDir 'jak_install.json') ([ordered]@{schema=1;kind='jak';version=(GetJakCodexVersion);runtime_root=$runtime})
 WriteCdxJson (Join-Path $binDir 'jak_runtime_manifest.json') (GetCdxTreeHashes $runtime)
 foreach($n in @('jak_install.json','jak_runtime_manifest.json')){SetCdxAdminAcl (Join-Path $binDir $n) $readerSid}
 return $runtime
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

function GetJakOverrides([string]$repo) {
 $overrides=@('-c','windows.sandbox="unelevated"','-c','notify=[]','-c','check_for_update_on_startup=false')
 foreach($name in @(GetJakFeaturesOff)){
  $overrides+=@('-c',('features.'+$name+'=false'))
 }
 $repoToml=$repo.Replace('\','\\').Replace('"','\"')
 $overrides+=@('-c',('projects."'+$repoToml+'".trust_level="untrusted"'))
 return ,$overrides
}

function AssertJakFeaturesList([string]$text) {
 # `features list` aplica si cerintele administrate: fiecare functie oprita apare O DATA si e false.
 # Lipsa / dublura / true / alt format = refuz (necunoscut != oprit).
 $lines=@($text -split "`n")
 foreach($name in @(GetJakFeaturesOff)){
  $prefix='^'+[regex]::Escape($name)+'[ \t]+'
  $rows=@($lines | Where-Object {$_ -cmatch $prefix})
  if($rows.Count -ne 1 -or $rows[0] -cnotmatch ($prefix+'[a-z_ ]+[ \t]+false[ \t\r]*$')){throw 'jak_features_active_sau_necunoscute'}
 }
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
   foreach($name in @('config.toml','requirements.toml','managed_config.toml')){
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
 if($r.timeout -or $r.exit -ne 0 -or ([string]$r.out).Trim() -cne 'JAK_CONFIG_OK'){throw 'jak_config_efectiv_refuzat'}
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

function AssertJakHome([string]$jakHomePath) {
 if(GetJakPolicyItem (Join-Path $jakHomePath '.env')){throw 'jak_env_refuzat'}
 AssertJakRules $jakHomePath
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
 $overrides=GetJakOverrides $repo
 $argv=@($argv | Select-Object -SkipLast 1)+@('--ephemeral','--ignore-rules')+$overrides+@('-')
 AssertJakHome $jakHomePath
 AssertJakMcp $exe $argv[0] $overrides $repo ([Math]::Min(60,$timeout)) $childEnv
 AssertJakHome $jakHomePath
 $remaining=[int][Math]::Floor($timeout-$clock.Elapsed.TotalSeconds)
 if($remaining -lt 1){throw 'jak_timeout'}
 try {return (Ruleaza $exe $argv $prompt $repo $remaining $childEnv $true $true)}
 catch {throw 'jak_proces_esuat'}
}
