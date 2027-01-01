# syntax=docker/dockerfile:1
# Mealie's MCP server, with a program that signs it in to Mealie (bootstrap.py).
# rldiao/mealie-mcp-server (MIT) publishes no image, so this builds its code as it is,
# at the commit below. Built, tested and published by
# .github/workflows/publish-listing-images.yml.
FROM python:3.12.16-slim-trixie@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS build
COPY --from=ghcr.io/astral-sh/uv:0.14.0@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f /uv /usr/local/bin/uv
# A full commit id is also a checksum: Git refuses other bytes for it.
ADD https://github.com/rldiao/mealie-mcp-server.git#35b629f473268ad02044d12e54962c33808b4e6e /app
WORKDIR /app
# The versions in upstream's own lock, and nothing of its tests.
RUN uv sync --frozen --no-dev --no-install-project --compile-bytecode

FROM python:3.12.16-slim-trixie@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
# Raise the number after `musher.` for a change here, or name the new commit before it.
LABEL org.opencontainers.image.version="35b629f-musher.1" \
      org.opencontainers.image.title="Mealie MCP server, with a sign-in to Mealie" \
      org.opencontainers.image.description="rldiao/mealie-mcp-server as upstream has it, with a program of Musher's that makes its API token. Not made or endorsed by its author." \
      org.opencontainers.image.source="https://github.com/musher-dev/catalog-content" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY --from=build /app/.venv /app/.venv
COPY --from=build /app/src /app/src
COPY --from=build /app/LICENSE /app/LICENSE
COPY mealie-mcp-server/bootstrap.py /app/bootstrap.py
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER 10001:10001
EXPOSE 8765
CMD ["python", "/app/bootstrap.py"]
