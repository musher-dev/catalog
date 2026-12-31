# The images of the agents that Musher hosts: each harness's own image, with the
# slim musher CLI, which has the chat bridge, and a launcher that starts it.
#
#   task images:build HARNESS=hermes      # or openclaw
#
# One target for each harness. Every version is harnesses/images/versions.env's, passed as
# a build argument with no default here (scripts/policy.py). The one RUN step is Hermes's
# browser, so its image is built on a machine of its own architecture, or with
# emulation; OpenClaw's on any.

ARG OPENCLAW_IMAGE

# Not the upstream's image but what harnesses/images/scripts/without_chrome.py makes of it,
# which build.sh passes as a build context. No image has this name, so a build
# that forgets it fails and cannot take the one with Chrome.
FROM hermes-without-chrome AS hermes-upstream
FROM ${OPENCLAW_IMAGE} AS openclaw-upstream

FROM hermes-upstream AS hermes
ARG DEBIAN_SNAPSHOT
ARG HERMES_CHROMIUM_VERSION
RUN --mount=type=bind,source=docker/install-chromium.sh,target=/run/install-chromium.sh sh /run/install-chromium.sh
COPY --chown=0:0 --chmod=u=rwX,go=rX launcher/launch.sh launcher/chat-bridge.sh /usr/local/lib/musher/
# 0711 is what seals the key: the agent's user may run these two and not read
# them (harnesses/images/README.md, "The relay's key").
COPY --chown=0:0 --chmod=0711 --from=hermes-upstream /usr/bin/dash /usr/local/lib/musher/sealed-sh
COPY --chown=0:0 --chmod=0711 --from=inputs musher /usr/local/bin/musher
COPY --chown=0:0 --chmod=u=rwX,go=rX --from=inputs LICENSE /usr/share/licenses/musher-agent/musher-cli/LICENSE
COPY --chown=0:0 --chmod=u=rwX,go=rX licenses/hermes/ /usr/share/licenses/musher-agent/
ARG VERSION
ARG CREATED
ARG GIT_SHA
ARG BASE_NAME
ARG BASE_DIGEST
ARG MUSHER_CLI_VERSION
LABEL org.opencontainers.image.title="Hermes Agent, with Musher's chat bridge" \
      org.opencontainers.image.description="Nous Research's Hermes Agent image with Debian's Chromium in place of Google Chrome, and Musher's chat bridge added. Not made or endorsed by Nous Research." \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.created="${CREATED}" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.source="https://github.com/musher-dev/catalog-content" \
      org.opencontainers.image.licenses="LicenseRef-musher-agent-notice" \
      org.opencontainers.image.base.name="${BASE_NAME}" \
      org.opencontainers.image.base.digest="${BASE_DIGEST}" \
      dev.musher.cli.version="${MUSHER_CLI_VERSION}"
# A health check would run as the agent's user with the container's environment,
# the key included. The platform probes from outside.
HEALTHCHECK NONE
ENTRYPOINT ["/usr/local/lib/musher/sealed-sh", "/usr/local/lib/musher/launch.sh", "hermes", "/opt/hermes/docker/entrypoint-dispatch.sh"]

FROM openclaw-upstream AS openclaw
COPY --chown=0:0 --chmod=u=rwX,go=rX launcher/launch.sh launcher/chat-bridge.sh /usr/local/lib/musher/
# The launcher runs as node here and writes the agent's spec in this folder. It is
# empty: build.sh makes it.
COPY --chown=node:node --chmod=0700 --from=inputs spec/ /etc/musher/
COPY --chown=0:0 --chmod=0711 --from=openclaw-upstream /usr/bin/dash /usr/local/lib/musher/sealed-sh
COPY --chown=0:0 --chmod=0711 --from=inputs musher /usr/local/bin/musher
COPY --chown=0:0 --chmod=u=rwX,go=rX --from=inputs LICENSE /usr/share/licenses/musher-agent/musher-cli/LICENSE
COPY --chown=0:0 --chmod=u=rwX,go=rX licenses/openclaw/ /usr/share/licenses/musher-agent/
ARG VERSION
ARG CREATED
ARG GIT_SHA
ARG BASE_NAME
ARG BASE_DIGEST
ARG MUSHER_CLI_VERSION
LABEL org.opencontainers.image.title="OpenClaw, with Musher's chat bridge" \
      org.opencontainers.image.description="OpenClaw's own image, unchanged, with Musher's chat bridge added. Not made or endorsed by the OpenClaw project." \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.created="${CREATED}" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.source="https://github.com/musher-dev/catalog-content" \
      org.opencontainers.image.licenses="LicenseRef-musher-agent-notice" \
      org.opencontainers.image.base.name="${BASE_NAME}" \
      org.opencontainers.image.base.digest="${BASE_DIGEST}" \
      dev.musher.cli.version="${MUSHER_CLI_VERSION}"
HEALTHCHECK NONE
# Setting the entrypoint clears the upstream's command, so it is said again.
ENTRYPOINT ["/usr/local/lib/musher/sealed-sh", "/usr/local/lib/musher/launch.sh", "openclaw", "tini", "-s", "--", "node", "/app/docker-entrypoint.mjs"]
CMD ["node", "openclaw.mjs", "gateway"]
