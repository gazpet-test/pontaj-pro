# Punctul de intrare al executorului cozii WhatsApp pentru Task Scheduler (fara argumente; task_nou.sh nu permite argumente):
#   "C:\Program Files\Python313\pythonw.exe" -I -B <dosar de instalare>\wa_coada_executor.py
# Configurarea = wa_coada_config.json din ACELASI dosar (in afara repo-ului; numarul owner-ului sta doar acolo). Modulul wa_coada.py tot de acolo.
# Copia de pe server = byte cu byte cu fisierul din origin/main (task_nou.sh o verifica). Codul de iesire e mereu 0; erorile: executor_erori.log.
import os, sys

D = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D)   # -I scoate dosarul scriptului din sys.path; il punem explicit (dosarul de instalare are ACL strict, vezi README)
import wa_coada

if __name__ == "__main__":
    sys.exit(wa_coada.main_executor(os.path.join(D, "wa_coada_config.json")))
