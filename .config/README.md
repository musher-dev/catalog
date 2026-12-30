# `.config/`: tool configuration

One row per file: the tool that reads it, and what points the tool at it.

| File | Tool | How it is reached |
| --- | --- | --- |
| `lefthook.yml` | lefthook | Found by lefthook itself |
| `docker/hadolint.yaml` | hadolint | `task check:docker` |
| `mise/config.toml` | mise | Found by mise itself; pins every tool, locally and in CI |
| `mise/mise.lock`, `mise/locks/` | mise | Beside the file above; written by `task tools:lock` |
| `actions/zizmor.yaml` | zizmor | `task check:workflow:security` |
| `commits/committed.toml` | committed | The commit-msg hook and `validate-pull-request.yml` |
| `markdown/markdownlint.jsonc` | markdownlint-cli2 | `task check:md` and the pre-commit hook |
| `prose/vale.ini` | Vale | `task lint:prose` ([prose/README.md](prose/README.md)) |
| `prose/vendor.lock`, `prose/copied.lock` | `scripts/check-prose-styles.sh` | `task lint:prose:vendor:check` |
| `prose/styles/` | Vale | Named by `prose/vale.ini`. Mostly copied; the locks above record each file |
| `security/gitleaks.toml` | gitleaks | `task check:secrets` and the pre-commit hook |
| `spelling/typos.toml` | typos | `task lint:spelling` and the pre-commit hook |
| `yaml/yamllint.yaml` | yamllint | `task check:yaml` and the pre-commit hook |
