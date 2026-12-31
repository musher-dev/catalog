# Site reliability engineer

Takes an alert, finds what is affected and what changed just before, and writes
it up as an issue. It reads production and never changes it.

| What it needs | Why | The least that works |
| --- | --- | --- |
| `GH_TOKEN` | Reads recent changes, opens issues and pull requests | A fine-grained GitHub token for the chosen repositories: Contents, Issues and Pull requests write |
| `GRAFANA_TOKEN` | Reads metrics and logs | A Grafana service account with the Viewer role |

**Before you use it:** if you watch production with something other than Grafana,
replace that credential and its grant in `access`. Keep it read-only: that, and
not the charter, is what stops it from changing anything.

**It did its job when** someone who was not there can follow the issue from the
alert to the cause.
