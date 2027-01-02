# A builder's agent: the computer it works on, with the slim musher CLI and the
# launcher that keeps the agent running (../builder/README.md).
#
#   task images:builder COMPUTER=<the builder's computer>
#
# The computer comes ready: its user, Docker, Claude Code and the tools. It starts
# Docker and then this image's command. It is passed by name and has no default.
ARG COMPUTER
FROM ${COMPUTER}
COPY --chown=0:0 --chmod=0755 launcher.sh /usr/local/lib/musher/launcher.sh
COPY --chown=0:0 --chmod=0755 --from=inputs musher /usr/local/bin/musher
COPY --chown=0:0 --chmod=0644 --from=inputs LICENSE /usr/share/licenses/musher-agent/musher-cli/LICENSE
# One volume at /workspaces keeps the work and all that the agent signs in to. The
# folders are empty here, and the computer's user owns them: build.sh makes them.
COPY --chown=vscode:vscode --chmod=u=rwX,go= --from=inputs state/ /workspaces/.agent/
ENV CLAUDE_CONFIG_DIR=/workspaces/.agent/claude \
    GH_CONFIG_DIR=/workspaces/.agent/gh \
    GIT_CONFIG_GLOBAL=/workspaces/.agent/git/config \
    MUSHER_CONFIG_HOME=/workspaces/.agent/musher/config \
    MUSHER_DATA_HOME=/workspaces/.agent/musher/data \
    MUSHER_STATE_HOME=/workspaces/.agent/musher/state \
    MUSHER_UPDATE_DISABLED=1 \
    DISABLE_AUTOUPDATER=1
ARG MUSHER_CLI_VERSION
ARG GIT_SHA
LABEL org.opencontainers.image.title="A builder's agent on Claude Code" \
      org.opencontainers.image.source="https://github.com/musher-dev/catalog-content" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      dev.musher.cli.version="${MUSHER_CLI_VERSION}"
CMD ["/usr/local/lib/musher/launcher.sh", "/etc/musher/spec.yaml"]
