# Components

Single building blocks, such as a database or a browser. Each one is a listing of
its own, and the one source for the apps that run it.

## Change one

1. Edit `<component>/.musher/components/<component>.yaml` here.
2. Run `task sync`. It copies the change into each app that runs the component, and
   raises the revisions, so that new deployments get it.
3. Open one pull request with the component and its apps.

The apps in the last column below are what a change reaches. An app that needs a
version of its own is listed, with the reason, in
[`scripts/shared-components.ts`](../../scripts/shared-components.ts).

## Add one

Copy a component that is like it, such as [Valkey](valkey/.musher), and rename the
folder, the file and the slug. A component has no `blueprint.yaml`. To let
`task listing:new --with` connect it, add it to `PARTS` in
[`scripts/new-listing.ts`](../../scripts/new-listing.ts).

## What is here

<!-- list: written by `task sync` -->

| Component | Category | Apps that run it |
| --- | --- | --- |
| [AIO Sandbox](aio-sandbox/README.md) | Developer tools | None |
| [Crawl4AI](crawl4ai/README.md) | Developer tools | None |
| [Docling Serve](docling-serve/README.md) | Developer tools | None |
| [Hindsight](hindsight/README.md) | Databases | None |
| [LLM Endpoint](llm-endpoint/README.md) | Models | [anythingllm](../apps/anythingllm/.musher), [langflow](../apps/langflow/.musher), [langfuse](../apps/langfuse/.musher), [librechat](../apps/librechat/.musher), [litellm](../apps/litellm/.musher), [litellm-stack](../apps/litellm-stack/.musher), [lobehub](../apps/lobehub/.musher), [mealie-meal-planner](../apps/mealie-meal-planner/.musher), [metabase](../apps/metabase/.musher), [n8n](../apps/n8n/.musher), [n8n-queue](../apps/n8n-queue/.musher), [open-webui](../apps/open-webui/.musher), [open-webui-stack](../apps/open-webui-stack/.musher), [openbot](../apps/openbot/.musher), [openhands-agent-canvas](../apps/openhands-agent-canvas/.musher), [sim](../apps/sim/.musher) |
| [Playwright MCP](playwright-mcp/README.md) | Developer tools | None |
| [PostgreSQL](postgres/README.md) | Databases | [coder](../apps/coder/.musher), [contextforge](../apps/contextforge/.musher), [gitea](../apps/gitea/.musher), [langfuse](../apps/langfuse/.musher), [litellm-stack](../apps/litellm-stack/.musher), [metabase](../apps/metabase/.musher), [n8n-queue](../apps/n8n-queue/.musher), [paperclip](../apps/paperclip/.musher), [plane](../apps/plane/.musher), [postiz](../apps/postiz/.musher), [temporal](../apps/temporal/.musher), [umami](../apps/umami/.musher) |
| [PostgreSQL with pgvector](pgvector/README.md) | Databases | [activepieces](../apps/activepieces/.musher), [dify](../apps/dify/.musher), [lobehub](../apps/lobehub/.musher), [open-webui-stack](../apps/open-webui-stack/.musher), [sim](../apps/sim/.musher) |
| [Redis](redis/README.md) | Databases | [dify](../apps/dify/.musher), [firecrawl](../apps/firecrawl/.musher), [litellm-stack](../apps/litellm-stack/.musher), [lobehub](../apps/lobehub/.musher), [n8n-queue](../apps/n8n-queue/.musher), [postiz](../apps/postiz/.musher) |
| [SeaweedFS](seaweedfs/README.md) | Storage | [dify](../apps/dify/.musher), [langfuse](../apps/langfuse/.musher), [plane](../apps/plane/.musher) |
| [Text Embeddings Inference](text-embeddings-inference/README.md) | Models | [graphiti](../apps/graphiti/.musher) |
| [Valkey](valkey/README.md) | Databases | [activepieces](../apps/activepieces/.musher), [contextforge](../apps/contextforge/.musher), [langfuse](../apps/langfuse/.musher), [open-webui-stack](../apps/open-webui-stack/.musher), [plane](../apps/plane/.musher), [sim](../apps/sim/.musher) |

<!-- /list -->
