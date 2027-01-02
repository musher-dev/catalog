#!/usr/bin/env bash
#
# Build a builder's image into the local Docker store.
#
#   build.sh <repo root> <the builder's computer> <amd64|arm64> <image:tag>
#
# The computer is an image that Docker here has or can pull. It pushes nothing.
set -euo pipefail

if [[ $# -ne 4 ]]; then
  echo "usage: $0 <repo root> <the builder's computer> <amd64|arm64> <image:tag>" >&2
  exit 2
fi
root="$1" computer="$2" arch="$3" tag="$4"
inputs="${root}/dist/images/inputs-builder-${arch}"

version="$(bash "${root}/harnesses/images/stage-cli.sh" "${root}" "${arch}" "${inputs}")"
mkdir -p "${inputs}"/state/{claude,gh,git,musher/config,musher/data,musher/state}

docker buildx build --load --provenance=false --tag "${tag}" \
  --platform "linux/${arch}" \
  --build-context "inputs=${inputs}" \
  --build-arg "COMPUTER=${computer}" \
  --build-arg "MUSHER_CLI_VERSION=${version}" \
  --build-arg "GIT_SHA=$(git -C "${root}" rev-parse HEAD)" \
  --file "${root}/harnesses/images/builder/docker/Dockerfile" "${root}/harnesses/images/builder"
