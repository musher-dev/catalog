#!/usr/bin/env bash
# Checks the Vale styles copied from upstream against the two locks that record
# them (.config/prose/README.md), offline. Run from the repository root, by
# `task lint:prose` and the validate workflow, before Vale reads a style.
set -euo pipefail
export LC_ALL=C

locks=(.config/prose/vendor.lock .config/prose/copied.lock)

# Every locked file is byte for byte what was copied...
grep -h '^file' "${locks[@]}" | awk -F '\t' '{print $2 "  " $3}' | sha256sum -c --quiet

# ...and nothing sits beside the copies that no lock records. The catalog's
# own style and the listing view are not copies.
unlocked=$(
  find .config/prose/styles -type f \
    -not -path '.config/prose/styles/Catalog/*' -not -path '.config/prose/styles/config/*' |
    sort | comm -23 - <(grep -h '^file' "${locks[@]}" | cut -f3 | sort)
)
if [ -n "$unlocked" ]; then
  echo "Files under .config/prose/styles that no lock records (see .config/prose/README.md):" >&2
  echo "$unlocked" >&2
  exit 1
fi
