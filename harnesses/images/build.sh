#!/usr/bin/env bash
#
# Build one agent image into the local Docker store.
#
#   build.sh <repo root> <hermes|openclaw> <amd64|arm64> <image:tag> [digest file]
#
# With a digest file, which the publish workflow alone gives, it pushes the image
# by digest instead, with its SBOM and provenance and under no tag, and writes
# the digest there. The tag comes after the test and the scan.
#
# Hermes's upstream image is taken without its Google Chrome, and the build stops
# when Chrome or Widevine is in any layer (harnesses/images/scripts/without_chrome.py).
#
# It downloads the slim musher CLI that harnesses/images/versions.env pins and refuses one
# whose sha256 differs. The pins' digests come from the release's own
# checksums.txt (harnesses/images/scripts/pins.py move).
set -euo pipefail

if [[ $# -lt 4 || $# -gt 5 ]]; then
  echo "usage: $0 <repo root> <hermes|openclaw> <amd64|arm64> <image:tag> [digest file]" >&2
  exit 2
fi
root="$1" harness="$2" arch="$3" tag="$4" digest_file="${5:-}"
pins="${root}/harnesses/images/versions.env"

# KEY=value only; never sourced, so the file cannot run anything.
pin() {
  local value
  value="$(sed -n "s/^$1=//p" "${pins}")"
  if [[ -z "${value}" ]]; then
    echo "harnesses/images/build.sh: ${pins} has no $1" >&2
    exit 1
  fi
  printf '%s' "${value}"
}

image="$(pin "${harness^^}_IMAGE")"
version="$(pin MUSHER_CLI_VERSION)"
want="$(pin "MUSHER_CLI_SLIM_${arch^^}_SHA256")"
archive="musher_${version}_linux_${arch}_slim.tar.gz"
inputs="${root}/dist/images/inputs-${arch}"

rm -rf "${inputs}"
mkdir -p "${inputs}/spec"
curl -fsSL --retry 3 --retry-delay 2 --retry-all-errors -o "${inputs}/${archive}" \
  "https://github.com/musher-dev/musher-cli/releases/download/v${version}/${archive}"
got="$(sha256sum "${inputs}/${archive}" | cut -d' ' -f1)"
if [[ "${got}" != "${want}" ]]; then
  echo "harnesses/images/build.sh: ${archive} sha256 mismatch: harnesses/images/versions.env says ${want}, the download is ${got}. Refusing." >&2
  exit 1
fi
tar -xzf "${inputs}/${archive}" -C "${inputs}" musher LICENSE
rm "${inputs}/${archive}"

upstream=()
if [[ "${harness}" == hermes ]]; then
  base="${root}/dist/images/hermes-${arch}"
  without_chrome=(python3 "${root}/harnesses/images/scripts/without_chrome.py")
  # The last line is the new manifest's digest.
  stripped="$("${without_chrome[@]}" strip "${image}" "${arch}" "${base}" | tee /dev/stderr | tail -n 1)"
  # Before the build, so nothing that holds Chrome can reach a registry.
  "${without_chrome[@]}" check "${base}" "${base}/removed.json"
  upstream=(--build-context "hermes-without-chrome=oci-layout://${base}@${stripped}"
    --build-arg "DEBIAN_SNAPSHOT=$(pin DEBIAN_SNAPSHOT)"
    --build-arg "HERMES_CHROMIUM_VERSION=$(pin HERMES_CHROMIUM_VERSION)")
fi

commit="$(git -C "${root}" rev-parse HEAD)"
created="$(TZ=UTC0 git -C "${root}" log -1 --date=format-local:%Y-%m-%dT%H:%M:%SZ --format=%cd)"

output=(--load --provenance=false --tag "${tag}")
if [[ -n "${digest_file}" ]]; then
  output=(--sbom=true --provenance=mode=max
    --output "type=image,name=${tag%:*},push-by-digest=true,push=true"
    --metadata-file "${inputs}/metadata.json")
fi
docker buildx build "${output[@]}" \
  --platform "linux/${arch}" \
  --target "${harness}" \
  --build-context "inputs=${inputs}" \
  "${upstream[@]}" \
  --build-arg "OPENCLAW_IMAGE=$(pin OPENCLAW_IMAGE)" \
  --build-arg "BASE_NAME=${image%@*}" \
  --build-arg "BASE_DIGEST=${image##*@}" \
  --build-arg "MUSHER_CLI_VERSION=${version}" \
  --build-arg "VERSION=${tag##*:}" \
  --build-arg "CREATED=${created}" \
  --build-arg "GIT_SHA=${commit}" \
  --file "${root}/harnesses/images/docker/Dockerfile" "${root}/harnesses/images"
if [[ "${harness}" == hermes && -z "${digest_file}" ]]; then
  "${without_chrome[@]}" check "${tag}" "${base}/removed.json"
fi
if [[ -n "${digest_file}" ]]; then
  jq -er '."containerimage.digest"' "${inputs}/metadata.json" > "${digest_file}"
fi
