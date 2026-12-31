# Qdrant

One Qdrant server with a public HTTP API and its dashboard. It stores vectors that
something else computes. [`pgvector`](../../components/pgvector/README.md) is the choice
for vectors beside ordinary PostgreSQL tables.

## What runs

<!-- list: written by `task sync` -->

| Part | Image | Port | Storage | Machine | Waits for |
| --- | --- | --- | --- | --- | --- |
| `web` | `qdrant/qdrant:v1.20.0` | 6333 | 8 GiB at `/qdrant/storage` | general.economy.nano | - |

<!-- /list -->

## How it fits together

- **The API key is the gate.** Clients send it with each request, and the dashboard can
  read nothing until somebody pastes it in.
- **The dashboard is part of the server,** at `/dashboard` on the same address. The
  address itself answers with Qdrant's version as JSON.
- **An application sends vectors and a query,** and Qdrant finds the nearest ones. It
  calls no embedding model here.
- **Collections and snapshots share the volume.**

## Why it is set up this way

- **Snapshots are moved onto the volume.** The image writes them beside its storage
  folder, which is outside the mount, so every snapshot was lost at a restart. Qdrant
  looks for collections in one subfolder only, so the new place is safe.
- **HTTP only.** gRPC is there in Qdrant, and this item does not expose it.
- **The readiness check is the plain health route.** Qdrant's own readiness route only
  means something in a cluster. On one server it always says yes.
- **The smallest machine.** Qdrant keeps vectors in memory by default, so memory is what
  limits a collection. A large one needs a bigger machine, or vectors kept on disk.
- **Telemetry is off.** Upstream has it on.

## Upgrading

- Take a snapshot of each collection through the API, and copy it off the volume. A
  snapshot on the same volume does not survive the loss of that volume.
- Do not skip a minor version. Upstream asks for the latest patch of each one in
  between, so that every data migration runs. Its
  [upgrade guide](https://qdrant.tech/documentation/upgrades/) has the rule.
