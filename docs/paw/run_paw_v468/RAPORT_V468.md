# Paw v4.6.8 - jak pe Codex 0.179.0 + gpt-6.3-astra (NEINSTALAT) - raport

## Baza: ce e instalat azi

`C:\ProgramData\Gazpet\Paw\bin` = octet cu octet `docs/paw/run_paw_v464` (v4.6.6): toate cele 12 fisiere si
`SHA256.json` au acelasi SHA256 (comparat pe server, 21.12.2026). v4.7 (cxw, `run_paw_v47`) NU e instalat
(`run_paw.ps1` si `install.ps1` difera), iar v4.6.7 (PR #1467, Gemini/Copilot) e deschis, neinstalat.
De aceea incrementul e **v4.6.8 peste v4.6.6**, in folder nou `run_paw_v468` (pachet complet, 12 fisiere; cele
9 neschimbate sunt copii exacte, git le stocheaza o singura data). Daca #1467 se instaleaza primul, v4.6.8 se
rebazeaza (pasul 2 din runbook si `AssertJakDelta` refuza altfel, sigur).

## Ce se schimba

| Fisier | Schimbare |
|---|---|
| `jak.ps1` | `GetJakRuntime` citeste `jak_install.json` + `jak_runtime_manifest.json` (schema 1, `kind=jak`, versiunea `0.179.0` ca parametru unic `GetJakCodexVersion`, folder `0.179.0-*`, `package.json` 0.179.0), FARA cadere pe `cdx_install.json`. Config: `model = "gpt-6.3-astra"`, `model_reasoning_effort = "high"`, `check_for_update_on_startup = false`, 27 de functii oprite (lista unica `GetJakFeaturesOff`). Override-urile `-c` forteaza aceleasi 27 + actualizarea. `AssertJakFeaturesList` (lista completa, nu 5). Politicile din registru refuzate. Functii de instalare (`InstallJakRuntime`, `GetJakPackageTreeSha256`, `AssertJakDelta`). |
| `jak_config_probe.py` | `FEATURES_OFF` (aceeasi lista, test de paritate), model / efort / actualizare verificate, `plugins` / `marketplaces` din config = refuz. |
| `install.ps1` | Faze noi `JakRuntime` (doar runtime-ul jak, peste instalarea existenta) si `JakRollback`. `Install` complet: cdx fixat pe `-CdxCodexVersion` (0.162.0) si instaleaza si runtime-ul jak. |
| `SHA256.json` | 3 linii noi (jak.ps1, jak_config_probe.py, install.ps1); celelalte 9 = cele instalate. |
| `run_paw.ps1`, `run_paw.cmd`, `cdx*.ps1/.cs`, `gemini_pw.py` | NESCHIMBATE (legatura certificatului cdx ramane identica). |

SHA256 `SHA256.json` = vezi descrierea PR-ului (se recalculeaza la fiecare runda).

## cdx

cdx foloseste `cdx_install.json` -> `codex\0.162.0-20261103-150053-0031`. Pana acum si jak citea acelasi pointer.
v4.6.8 da lui jak pointeri proprii; `cdx_install.json`, `cdx_runtime_manifest.json`, `cdx_sandbox_validat.json` si
toate fisierele din `GetCdxBinding` raman neatinse (verificat de `install.ps1` inainte / dupa si de pasul 4). cdx ramane
pe 0.162.0 si certificat. Un `Install` complet ar fi mutat si cdx pe noua copie (si i-ar fi pierdut certificatul) -
de aceea faza separata `JakRuntime`, iar `Install` refuza acum alta versiune cdx decat 0.162.0.

Lista explicita de modele jak e in `run_paw.ps1` (legat de certificatul cdx): nu se schimba aici. 6.3 = implicit.

## Securitate Codex 0.179.0 (analiza statica; agentul nu a putut rula Codex)

Sesiunea de cod nu are voie sa porneasca `node` / `python` pe server, deci verificarile s-au facut pe sirurile din
binarul nativ 0.179.0 (copia npx de azi) comparat cu 0.162.0 instalat. Pasul 2b din runbook le confirma la rulare
(fara model, fara login) inainte de instalare.

Confirmat in binar:
- `exec --ignore-rules` exista: "Do not load user or project execpolicy `.rules` files"; `--ephemeral`, `--skip-git-repo-check`
  exista. `[windows] sandbox = "unelevated"` ramane valid (implementari: elevated / unelevated / mxc).
- `codex features list`, `codex mcp list --json` si metoda app-server `config/read` (cu `includeLayers`) exista ca la 0.162.0.
- Straturi de config: system, user, project, mdm, session_flags, plugin, cloud_requirements, cloud_managed_config,
  legacy_managed_config_file / _mdm (aceleasi nume ca in 0.162.0). `CODEX_HOME/managed_config.toml` nu mai e suportat pe Windows.

Nou fata de 0.162.0 (absent din binarul 0.162.0) si cum e acoperit:
1. **Cerinte administrate din registru** (`SOFTWARE\Policies\OpenAI\Codex`, `requirements.toml`). Acoperit: orice cheie
   `HKLM/HKCU\SOFTWARE\Policies\OpenAI` (si vederea WOW6432Node) = refuz in `AssertJakRules`, inainte de orice proces.
2. **`exec --trust`** ("Save trust ... including MCP commands outside the sandbox"). jak nu il trimite (argv fixat de
   `run_paw.ps1`), iar proiectul e marcat explicit `untrusted` (0.179.0: "Does not override an explicitly untrusted project").
3. **`exec --cloud` / `--remote`** (rulare in cloud / pe un app-server existent). Nefolosite; argv fixat.
4. **Descoperire noua de skills** (`codex-home-skills`, `.agents/skills`). Skills = instructiuni, nu cod; repo-ul nu are
   `.agents`. Risc rezidual acceptat ca la AGENTS.md (continut din repo citit ca date).

Suprafete prezente si in 0.162.0, acum OPRITE explicit (config + override + sonda + `features list`): hooks
(`hooks`, `plugin_hooks`, `codex_hooks`), plugins / marketplace (`plugins`, `remote_plugin`, `recommended_plugins`,
`plugin_discovery_prefetch`, `plugin_sharing`, `tool_suggest`), apps / conectori / MCP prin apps (`apps`, `connectors`,
`enable_mcp_apps`, `apps_early_resource_discovery`, `skill_mcp_dependency_install`), actiuni in afara sandbox-ului
(`browser_use`, `browser_use_external`, `in_app_browser`, `computer_use`, `remote_control`), importul configurarilor
altor agenti (`external_migration`, `external_agent_memory_import` - modulul citeste `.claude.json`, CLAUDE.md, servere
MCP ale altor agenti), memorie intre rulari (`memories`, `memory_tool`), procese / actualizari (`daemon_auto_start`,
`daemon_updates`, `in_app_updates`, `check_for_update_on_startup`), cost (`image_generation`).

Ramane permis: cautarea web nativa (`web_search`), apelurile API ale modelului.

Riscuri ramase (declarate, nu rezolvate aici):
- **Functii necunoscute active implicit**: 0.179.0 are ~250 de functii; verificam ca cele 27 sunt false, nu ca toate celelalte
  sunt sigure. Pasul 2b salveaza lista completa (`features_list.txt`) pentru chat; ce e `true` si suspect intra intr-o runda noua.
- **Lista din `features list` poate omite functii interne**: atunci jak refuza (`jak_features_active_sau_necunoscute`) - sigur,
  dar jak nu merge pana la o runda noua. Pasul 2b o prinde INAINTE de instalare.
- **Reteaua din shell-ul jak** e cea a sandbox-ului Windows unelevated (ca la 0.162.0; jak nu are WFP ca cdx).
- **Efortul "ultra"** (delegare automata) e exclus prin config (high) si sonda; un `-m` explicit nu schimba efortul.
- Starea `jak-home` (sqlite) poate fi migrata de 0.179.0; la revenire, 0.162.0 isi foloseste fisierele proprii (`--ephemeral`).

## Teste

`teste/test_jak_runtime.py` (Python 3.13 + PowerShell 5.1, ne-elevat, fara retea / Codex): paritatea listei (jak.ps1 /
config.toml / override-uri / sonda), config-ul parsat cu `tomllib`, sonda pe abateri (fiecare functie true / lipsa, MCP,
hooks, plugins, marketplaces, model, efort ultra, actualizare, notify), `AssertJakFeaturesList` (LF / CRLF, true, lipsa,
dublura, prefixe), `GetJakRuntime` (lipsa pointer jak cu pointer cdx prezent, outside, versiune, kind, schema, folder,
package.json, tamper, fisier in plus), amprenta arborelui fata de `hashlib`, `AssertJakDelta`, politici (registru prezent /
absent, providerul de registru), delta jak disjuncta de legatura cdx (citita din `cdx_security.ps1`), manifestul si
fisierele neschimbate fata de `run_paw_v464`.

**NERULATE de agent** (sesiunea nu poate porni `python` / `powershell` cu scripturi / `node`). Se ruleaza la pasul 2c sau de
chat: `"C:\Program Files\Python313\python.exe" -B docs/paw/run_paw_v468/teste/test_jak_runtime.py`.
`npx vitest run` / `npx vite build`: nerulate din acelasi motiv; PR-ul nu atinge `src/` sau `package.json`.

## L01-L25

| Regula | Aplicare |
|---|---|
| L01 | n/a (fara RPC); instalarea ia bariera exclusiva `install.lock` inainte de orice verificare / scriere (`install.ps1` JakRuntime / JakRollback). |
| L02 | Instalarea jak = o faza, cu revenire automata la esec dupa prima scriere (`RestoreJakFromAudit`). |
| L03 | Copia npm: o singura citire a arborelui (`$source`), comparata cu amprenta revizuita SI cu copia (`InstallJakRuntime`); manifestul runtime-ului se verifica la fiecare rulare jak. |
| L04 | n/a. |
| L05 | Esec / timeout in preflight = refuz, fara retry sau cadere pe runtime-ul cdx (`GetJakRuntime`: `jak_install_lipsa`). |
| L06 | n/a (fara lock-uri SQL). |
| L07 | Garda in calea unica: `run_paw.ps1` -> `GetJakRuntime` / `InvokeJak`; config.toml protejat admin si comparat exact. |
| L08 | n/a. |
| L09 | n/a. |
| L10 | Fara secrete in pachet / runbook; mediul copilului jak ramane pe lista inchisa (neschimbat). |
| L11 | n/a. |
| L12 | `AssertJakFeaturesList`: lipsa / dublura / alt format = refuz (lista goala nu e "oprit"). |
| L13 | Regex ancorat cu `[regex]::Escape` si `[ \t]` (`AssertJakFeaturesList`); test pozitiv + negativ (prefixe). |
| L14-L16 | n/a (fara migrari / porti BD / chei unice). |
| L17 | n/a. |
| L18 | Registru: acces refuzat = refuz, nu absenta (`GetJakPolicyItem`); sonda: tabel `features` lipsa = refuz. |
| L19 | O singura lista de functii (`GetJakFeaturesOff`) folosita de config, override-uri si `features list`; dublura din sonda Python = test de paritate. Versiunea = `GetJakCodexVersion`. |
| L20 | Teste pe calea legitima (pachet curat, rezerva `gpt-6-astra` in proba) si pe refuzuri; revenirea are proba proprie (pasul 4 + smoke). |
| L21-L22 | n/a (fara raspunsuri AI scrise / cost nou; efortul fixat high). |
| L23-L24 | n/a. |
| L25 | Asteptari din surse independente (`tomllib`, `hashlib`, lista din `cdx_security.ps1`, `run_paw_v464`); PowerShell real, doar ACL-ul admin simulat. Probele OS / Codex live sunt in runbook (2b, 5), nerulate de agent. |
