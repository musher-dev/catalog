#!/bin/sh
#
# Put Debian's Chromium into Hermes's image, in place of the Google Chrome that
# harnesses/images/scripts/without_chrome.py left out. The Dockerfile's one RUN; it runs as
# root in the image's build and is not in the image.
#
# DEBIAN_SNAPSHOT and HERMES_CHROMIUM_VERSION are harnesses/images/versions.env's. The
# snapshot is what pins the packages that Chromium brings with it: the archive as
# it was at that second, whose lists apt verifies with Debian's keys.
set -eu

# Debian's scripts expect Debian's own tools, not the ones Hermes puts first.
export PATH=/usr/sbin:/usr/bin:/sbin:/bin DEBIAN_FRONTEND=noninteractive

# Everything apt writes for itself goes here, so the image's own apt settings
# and state stay the upstream's.
work="$(mktemp -d)"
chmod 0755 "${work}"
mkdir -p "${work}/lists/partial" "${work}/cache/archives/partial" "${work}/log"
keys=/usr/share/keyrings/debian-archive-keyring.pgp
archive=https://snapshot.debian.org/archive
cat > "${work}/sources.list" <<EOF
deb [signed-by=${keys}] ${archive}/debian/${DEBIAN_SNAPSHOT} trixie main
deb [signed-by=${keys}] ${archive}/debian-security/${DEBIAN_SNAPSHOT} trixie-security main
EOF

pinned_apt() {
  # A snapshot's lists are out of date by design.
  apt-get -q -o "Dir::Etc::SourceList=${work}/sources.list" -o Dir::Etc::SourceParts=/dev/null \
    -o "Dir::State::Lists=${work}/lists" -o "Dir::Cache=${work}/cache" -o "Dir::Log=${work}/log" \
    -o Acquire::Check-Valid-Until=false -o Acquire::Retries=5 -o Dpkg::Options::=--log=/dev/null \
    -o APT::Update::Error-Mode=any "$@"
}
pinned_apt update
# No chromium-sandbox: it is setuid, and the platform forbids a process to gain
# rights. Hermes starts its browser without the sandbox where it cannot work.
pinned_apt install -y --no-install-recommends --no-remove "chromium=${HERMES_CHROMIUM_VERSION}"
rm -rf "${work}"

if ldd /usr/lib/chromium/chromium | grep "not found"; then
  echo "install-chromium.sh: Chromium lacks a library" >&2
  exit 1
fi
# Where Hermes looks when its package manager has no browser of its own
# (hermes_cli/browser_runtime.py).
printf '%s' /usr/bin/chromium > /etc/hermes/chromium-executable-path
