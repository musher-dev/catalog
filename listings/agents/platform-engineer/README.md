# Platform engineer

Reads a week of CI runs, reports what is slow or flaky, and opens one pull
request that fixes the clearest case.

| What it needs | Why | The least that works |
| --- | --- | --- |
| `GH_TOKEN` | Reads CI runs and opens pull requests | A fine-grained GitHub token for the chosen repositories: Actions read, Contents and Pull requests write |

**Before you use it:** name the repositories in `access`, and protect their
default branch. The token can push, so the branch rule is what keeps a person in
the merge.

**It did its job when** the report links a run for every claim, and the pull
request shows the times before and after.
