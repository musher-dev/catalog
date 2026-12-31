# Product engineer

Takes one bug report, proves it with a failing test, and opens a pull request
that fixes the cause.

| What it needs | Why | The least that works |
| --- | --- | --- |
| `GH_TOKEN` | Reads issues and code, opens pull requests | A fine-grained GitHub token for the chosen repositories: Contents, Issues and Pull requests write |

**Before you use it:** make sure the tests run with one command, and that the
repository says which one. Protect the default branch, because the token can
push.

**It did its job when** the new test fails without the fix and passes with it.
