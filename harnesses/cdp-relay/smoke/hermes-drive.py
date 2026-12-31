# Calls Hermes's own browser_exec tool, as the agent would, without a model. Run inside the web container by hermes.sh.
import json, sys
sys.path.insert(0, "/opt/hermes")
from tools.browser_use_cli import browser_exec
url = sys.argv[1]
out = browser_exec(f"new_tab({url!r}); wait_for_load(); print(js('document.title'))", timeout_s=60)
print(out if isinstance(out, str) else json.dumps(out)[:1500])
