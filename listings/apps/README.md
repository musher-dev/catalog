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
| [AnythingLLM](anythingllm/README.md) | Models | [llm-endpoint](../components/llm-endpoint/.musher) |
| [code-server](code-server/README.md) | Developer tools | None |
| [Coder](coder/README.md) | Developer tools | [postgres](../components/postgres/.musher) |
| [Cognee](cognee/README.md) | Databases | None |
| [ContextForge MCP Gateway](contextforge/README.md) | Developer tools | [postgres](../components/postgres/.musher), [valkey](../components/valkey/.musher) |
| [Dify](dify/README.md) | Agents | [pgvector](../components/pgvector/.musher), [redis](../components/redis/.musher), [seaweedfs](../components/seaweedfs/.musher) |
| [Doom](doom/README.md) | Media | None |
| [Firecrawl](firecrawl/README.md) | Developer tools | [redis](../components/redis/.musher) |
| [Flowise](flowise/README.md) | Agents | None |
| [Gitea](gitea/README.md) | Developer tools | [postgres](../components/postgres/.musher) |
| [Grafana](grafana/README.md) | Observability | None |
| [Graphiti](graphiti/README.md) | Databases | [text-embeddings-inference](../components/text-embeddings-inference/.musher) |
| [Hermes Agent](hermes-agent/.musher) | Agents | None |
| [Label Studio](label-studio/README.md) | Models | None |
| [Langflow](langflow/README.md) | Agents | [llm-endpoint](../components/llm-endpoint/.musher) |
| [Langfuse](langfuse/README.md) | Observability | [llm-endpoint](../components/llm-endpoint/.musher), [postgres](../components/postgres/.musher), [seaweedfs](../components/seaweedfs/.musher), [valkey](../components/valkey/.musher) |
| [LibreChat](librechat/README.md) | Models | [llm-endpoint](../components/llm-endpoint/.musher) |
| [LiteLLM](litellm/README.md) | Models | [llm-endpoint](../components/llm-endpoint/.musher) |
| [LiteLLM Stack](litellm-stack/README.md) | Models | [llm-endpoint](../components/llm-endpoint/.musher), [postgres](../components/postgres/.musher), [redis](../components/redis/.musher) |
| [LobeHub](lobehub/README.md) | Models | [llm-endpoint](../components/llm-endpoint/.musher), [pgvector](../components/pgvector/.musher), [redis](../components/redis/.musher) |
| [Matomo](matomo/README.md) | Observability | None |
| [Mealie Meal Planner](mealie-meal-planner/README.md) | Productivity | [llm-endpoint](../components/llm-endpoint/.musher) |
| [Meilisearch](meilisearch/README.md) | Databases | None |
| [Metabase](metabase/README.md) | Productivity | [llm-endpoint](../components/llm-endpoint/.musher), [postgres](../components/postgres/.musher) |
| [MLflow](mlflow/README.md) | Models | None |
| [n8n](n8n/README.md) | Automation | [llm-endpoint](../components/llm-endpoint/.musher) |
| [n8n (queue mode)](n8n-queue/README.md) | Automation | [llm-endpoint](../components/llm-endpoint/.musher), [postgres](../components/postgres/.musher), [redis](../components/redis/.musher) |
| [Open WebUI](open-webui/README.md) | Models | [llm-endpoint](../components/llm-endpoint/.musher) |
| [Open WebUI (full stack)](open-webui-stack/README.md) | Models | [llm-endpoint](../components/llm-endpoint/.musher), [pgvector](../components/pgvector/.musher), [valkey](../components/valkey/.musher) |
| [OpenBot](openbot/README.md) | Agents | [llm-endpoint](../components/llm-endpoint/.musher) |
| [OpenClaw](openclaw/.musher) | Agents | None |
| [OpenCode](opencode/.musher) | Agents | None |
| [OpenHands Agent Canvas](openhands-agent-canvas/README.md) | Agents | [llm-endpoint](../components/llm-endpoint/.musher) |
| [Paperclip](paperclip/README.md) | Agents | [postgres](../components/postgres/.musher) |
| [Plane](plane/README.md) | Productivity | [postgres](../components/postgres/.musher), [seaweedfs](../components/seaweedfs/.musher), [valkey](../components/valkey/.musher) |
| [Postiz](postiz/README.md) | Communication | [postgres](../components/postgres/.musher), [redis](../components/redis/.musher) |
| [Qdrant](qdrant/README.md) | Databases | None |
| [SearXNG](searxng/README.md) | Productivity | None |
| [Sim](sim/README.md) | Agents | [llm-endpoint](../components/llm-endpoint/.musher), [pgvector](../components/pgvector/.musher), [valkey](../components/valkey/.musher) |
| [Steel Browser](steel-browser/README.md) | Developer tools | None |
| [Temporal](temporal/README.md) | Automation | [postgres](../components/postgres/.musher) |
| [Umami](umami/README.md) | Observability | [postgres](../components/postgres/.musher) |
| [Uptime Kuma](uptime-kuma/README.md) | Observability | None |
| [Vane](vane/README.md) | Agents | None |
| [VoiceStudio](voicestudio/README.md) | Models | None |
| [ZeroClaw](zeroclaw/.musher) | Agents | None |

<!-- /list -->
