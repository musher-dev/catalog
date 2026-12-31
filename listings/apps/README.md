# Apps

One folder for each app in the marketplace.

- **To add one**, run `task listing:new`. The
  [front page](../../README.md#add-an-app) shows the whole path.
- **A shared component** in an app's `components/` is a copy. Change it in
  [`listings/components/`](../components/README.md), not here.
- **To change a released app**, read
  [what breaks a running deployment](../../docs/authoring.md#changing-a-released-item)
  first.

## What is here

<!-- list: written by `task sync` -->

| App | Category | Shared components |
| --- | --- | --- |
| [Activepieces](activepieces/README.md) | Automation | [pgvector](../components/pgvector/.musher), [valkey](../components/valkey/.musher) |
| [Agent Zero](agent-zero/.musher) | Agents | None |
| [AnythingLLM](anythingllm/.musher) | Models | None |
| [code-server](code-server/.musher) | Developer tools | None |
| [Coder](coder/.musher) | Developer tools | [postgres](../components/postgres/.musher) |
| [Cognee](cognee/.musher) | Databases | None |
| [ContextForge MCP Gateway](contextforge/.musher) | Developer tools | [postgres](../components/postgres/.musher), [valkey](../components/valkey/.musher) |
| [Dify](dify/README.md) | Agents | [pgvector](../components/pgvector/.musher), [redis](../components/redis/.musher), [seaweedfs](../components/seaweedfs/.musher) |
| [Doom](doom/.musher) | Media | None |
| [Firecrawl](firecrawl/.musher) | Developer tools | [redis](../components/redis/.musher) |
| [Flowise](flowise/README.md) | Agents | None |
| [Gitea](gitea/.musher) | Developer tools | [postgres](../components/postgres/.musher) |
| [Grafana](grafana/.musher) | Observability | None |
| [Graphiti](graphiti/.musher) | Databases | [text-embeddings-inference](../components/text-embeddings-inference/.musher) |
| [Hermes Agent](hermes-agent/.musher) | Agents | None |
| [Label Studio](label-studio/.musher) | Models | None |
| [Langflow](langflow/README.md) | Agents | None |
| [Langfuse](langfuse/.musher) | Observability | [postgres](../components/postgres/.musher), [seaweedfs](../components/seaweedfs/.musher), [valkey](../components/valkey/.musher) |
| [LibreChat](librechat/.musher) | Models | None |
| [LiteLLM](litellm/.musher) | Models | None |
| [LiteLLM Stack](litellm-stack/.musher) | Models | [postgres](../components/postgres/.musher), [redis](../components/redis/.musher) |
| [LobeHub](lobehub/.musher) | Models | [pgvector](../components/pgvector/.musher), [redis](../components/redis/.musher) |
| [Matomo](matomo/.musher) | Observability | None |
| [Mealie Meal Planner](mealie-meal-planner/.musher) | Productivity | None |
| [Meilisearch](meilisearch/.musher) | Databases | None |
| [Metabase](metabase/.musher) | Productivity | [postgres](../components/postgres/.musher) |
| [MLflow](mlflow/.musher) | Models | None |
| [n8n](n8n/README.md) | Automation | None |
| [n8n (queue mode)](n8n-queue/README.md) | Automation | [postgres](../components/postgres/.musher), [redis](../components/redis/.musher) |
| [Open WebUI](open-webui/.musher) | Models | None |
| [Open WebUI (full stack)](open-webui-stack/.musher) | Models | [pgvector](../components/pgvector/.musher), [valkey](../components/valkey/.musher) |
| [OpenBot](openbot/README.md) | Agents | None |
| [OpenClaw](openclaw/.musher) | Agents | None |
| [OpenCode](opencode/.musher) | Agents | None |
| [OpenHands Agent Canvas](openhands-agent-canvas/README.md) | Agents | None |
| [Paperclip](paperclip/README.md) | Agents | [postgres](../components/postgres/.musher) |
| [Plane](plane/.musher) | Productivity | [postgres](../components/postgres/.musher), [seaweedfs](../components/seaweedfs/.musher), [valkey](../components/valkey/.musher) |
| [Postiz](postiz/README.md) | Communication | [postgres](../components/postgres/.musher), [redis](../components/redis/.musher) |
| [Qdrant](qdrant/.musher) | Databases | None |
| [SearXNG](searxng/.musher) | Productivity | None |
| [Sim](sim/README.md) | Agents | [pgvector](../components/pgvector/.musher), [valkey](../components/valkey/.musher) |
| [Steel Browser](steel-browser/.musher) | Developer tools | None |
| [Temporal](temporal/README.md) | Automation | [postgres](../components/postgres/.musher) |
| [Umami](umami/.musher) | Observability | [postgres](../components/postgres/.musher) |
| [Uptime Kuma](uptime-kuma/.musher) | Observability | None |
| [Vane](vane/README.md) | Agents | None |
| [VoiceStudio](voicestudio/.musher) | Models | None |
| [ZeroClaw](zeroclaw/.musher) | Agents | None |

<!-- /list -->
