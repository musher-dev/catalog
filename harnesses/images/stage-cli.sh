#!/usr/bin/env bash
#
# Put the slim musher CLI that versions.env pins, and its licence, in a folder for
# a build, and refuse a download whose sha256 differs. It prints the version.
#
#   stage-cli.sh <repo root> <amd64|arm64> <folder, made anew>
#
# The pins' digests come from the release's own checksums.txt (scripts/pins.py move).
set -euo pipefail

if [[ $# -ne 3 ]]; then
  echo "usage: $0 <repo root> <amd64|arm64> <folder>" >&2
  exit 2
fi
root="$1" arch="$2" inputs="$3"
pins="${root}/harnesses/images/versions.env"

# KEY=value only; never sourced, so the file cannot run anything.
pin() {
  local value
  value="$(sed -n "s/^$1=//p" "${pins}")"
  if [[ -z "${value}" ]]; then
    echo "harnesses/images/stage-cli.sh: ${pins} has no $1" >&2
    exit 1
  fi
  printf '%s' "${value}"
}

version="$(pin MUSHER_CLI_VERSION)"
want="$(pin "MUSHER_CLI_SLIM_${arch^^}_SHA256")"
archive="musher_${version}_linux_${arch}_slim.tar.gz"

rm -rf "${inputs}"
mkdir -p "${inputs}"
curl -fsSL --retry 3 --retry-delay 2 --retry-all-errors -o "${inputs}/${archive}" \
  "https://github.com/musher-dev/musher-cli/releases/download/v${version}/${archive}"
got="$(sha256sum "${inputs}/${archive}" | cut -d' ' -f1)"
if [[ "${got}" != "${want}" ]]; then
  echo "harnesses/images/stage-cli.sh: ${archive} sha256 mismatch: harnesses/images/versions.env says ${want}, the download is ${got}. Refusing." >&2
  exit 1
fi
tar -xzf "${inputs}/${archive}" -C "${inputs}" musher LICENSE
rm "${inputs}/${archive}"
printf '%s\n' "${version}"
