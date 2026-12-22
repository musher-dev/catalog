/**
 * Deliberate exceptions to the catalog policy (lib/policy.ts).
 *
 * Each entry is keyed by the finding's anchor, `items/<slug>/<file>#<JSON
 * pointer>`, and names the rule it excuses, why, and the issue whose fix
 * would retire it. policy.test.ts fails when an entry no longer matches a
 * finding, so an exception cannot outlive its reason: fix the item, and the
 * stale entry has to go in the same change.
 *
 * The groups below are the findings on `main` when the policy layer landed.
 * Each fix is a component text change, so a revision bump, and goes in its own
 * pull request; the list only shrinks.
 */
export type PolicyException = {
  /** The `CATALOG_*` code this excuses, and no other. */
  rule: string;
  /** Why the item cannot meet the rule today. */
  reason: string;
  /** The issue whose fix removes the exception, as `owner/repo#number`. */
  issue: string;
};

const each = (anchors: readonly string[], exception: PolicyException): [string, PolicyException][] =>
  anchors.map((anchor) => [anchor, exception]);

/** SERVICEs with no readiness probe, all of them databases or caches that answer no HTTP. */
const NO_READINESS = [
  'items/activepieces/components/valkey.yaml#/spec/workload/health/readiness',
  'items/coder/components/postgres.yaml#/spec/workload/health/readiness',
  'items/contextforge/components/postgres.yaml#/spec/workload/health/readiness',
  'items/contextforge/components/valkey.yaml#/spec/workload/health/readiness',
  'items/dify/components/redis.yaml#/spec/workload/health/readiness',
  'items/firecrawl/components/nuq-postgres.yaml#/spec/workload/health/readiness',
  'items/firecrawl/components/redis.yaml#/spec/workload/health/readiness',
  'items/gitea/components/postgres.yaml#/spec/workload/health/readiness',
  'items/hermes-agent-computer/components/pgvector.yaml#/spec/workload/health/readiness',
  'items/hermes-agent/components/pgvector.yaml#/spec/workload/health/readiness',
  'items/langfuse/components/postgres.yaml#/spec/workload/health/readiness',
  'items/langfuse/components/valkey.yaml#/spec/workload/health/readiness',
  'items/litellm-stack/components/postgres.yaml#/spec/workload/health/readiness',
  'items/litellm-stack/components/redis.yaml#/spec/workload/health/readiness',
  'items/lobehub/components/redis.yaml#/spec/workload/health/readiness',
  'items/matomo/components/mariadb.yaml#/spec/workload/health/readiness',
  'items/metabase/components/postgres.yaml#/spec/workload/health/readiness',
  'items/n8n-queue/components/postgres.yaml#/spec/workload/health/readiness',
  'items/n8n-queue/components/redis.yaml#/spec/workload/health/readiness',
  'items/open-webui-stack/components/valkey.yaml#/spec/workload/health/readiness',
  'items/paperclip/components/postgres.yaml#/spec/workload/health/readiness',
  'items/plane/components/postgres.yaml#/spec/workload/health/readiness',
  'items/plane/components/valkey.yaml#/spec/workload/health/readiness',
  'items/postgres/components/postgres.yaml#/spec/workload/health/readiness',
  'items/postiz/components/postgres.yaml#/spec/workload/health/readiness',
  'items/postiz/components/redis.yaml#/spec/workload/health/readiness',
  'items/redis/components/redis.yaml#/spec/workload/health/readiness',
  'items/sim/components/valkey.yaml#/spec/workload/health/readiness',
  'items/temporal/components/postgres.yaml#/spec/workload/health/readiness',
  'items/valkey/components/valkey.yaml#/spec/workload/health/readiness',
];

/** Readiness delays that outlast the start they wait for. The first seven have a startup probe already; the last four need one. */
const READINESS_DELAY = [
  'items/label-studio/components/label-studio.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/langflow/components/langflow.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/litellm-stack/components/litellm.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/mlflow/components/mlflow.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/ollama/components/open-webui.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/open-webui-stack/components/open-webui.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/open-webui-vllm/components/open-webui.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/flowise/components/flowise.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/n8n-queue/components/n8n-main.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/n8n/components/n8n.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'items/voicestudio/components/voicestudio.yaml#/spec/workload/health/readiness/initialDelaySeconds',
];

/** Comments citing an internal deploy-test run id. */
const RUN_IDS = [
  'items/activepieces/blueprint.yaml#',
  'items/activepieces/components/activepieces-app.yaml#',
  'items/docling-serve/components/docling-serve.yaml#',
  'items/firecrawl/components/firecrawl.yaml#',
  'items/graphiti/components/graphiti-mcp.yaml#',
  'items/graphiti/components/llm.yaml#',
  'items/graphiti/components/text-embeddings-inference.yaml#',
  'items/metabase/components/bootstrap-admin.yaml#',
  'items/metabase/components/metabase.yaml#',
  'items/sim/blueprint.yaml#',
  'items/sim/components/sim-app.yaml#',
  'items/sim/components/sim-realtime.yaml#',
  'items/text-embeddings-inference/components/text-embeddings-inference.yaml#',
];

/** Passwords a wrapper writes into a URL, each bound to a HEX generator in its blueprint. */
const URL_SECRETS = [
  'items/firecrawl/components/firecrawl.yaml#/spec/contract/inputs/redisPassword/schema',
  'items/hermes-agent-computer/components/hindsight.yaml#/spec/contract/inputs/pgPassword/schema',
  'items/hermes-agent/components/hindsight.yaml#/spec/contract/inputs/pgPassword/schema',
  'items/librechat/components/librechat.yaml#/spec/contract/inputs/mongoPassword/schema',
  'items/open-webui-stack/components/open-webui.yaml#/spec/contract/inputs/redisPassword/schema',
  'items/paperclip/components/paperclip.yaml#/spec/contract/inputs/pgPassword/schema',
  'items/postiz/components/postiz.yaml#/spec/contract/inputs/redisPassword/schema',
  'items/sim/components/sim-app.yaml#/spec/contract/inputs/postgresPassword/schema',
  'items/sim/components/sim-app.yaml#/spec/contract/inputs/redisPassword/schema',
  'items/sim/components/sim-realtime.yaml#/spec/contract/inputs/postgresPassword/schema',
  'items/sim/components/sim-realtime.yaml#/spec/contract/inputs/redisPassword/schema',
];

export const POLICY_EXCEPTIONS: Readonly<Record<string, PolicyException>> = Object.fromEntries([
  ...each(NO_READINESS, {
    rule: 'CATALOG_SERVICE_WITHOUT_READINESS',
    reason: 'Speaks no HTTP and predates tcp and exec probes (component §5.4); adding one is a revision of its own.',
    issue: 'musher-dev/catalog#142',
  }),
  ...each(READINESS_DELAY, {
    rule: 'CATALOG_READINESS_DELAY',
    reason: 'Predates staged probes, when the delay was the only way to outlast a slow boot; moving it to a startup probe is a revision of its own.',
    issue: 'musher-dev/catalog#142',
  }),
  ...each(RUN_IDS, {
    rule: 'CATALOG_INTERNAL_REFERENCE',
    reason: 'A comment cites an internal run id; replacing it with the public issue is a revision of its own.',
    issue: 'musher-dev/catalog#142',
  }),
  ...each(URL_SECRETS, {
    rule: 'CATALOG_URL_UNSAFE_SECRET',
    reason: 'Its blueprint generates the value in HEX, so no deployed value holds a reserved character, but the schema does not say so.',
    issue: 'musher-dev/catalog#142',
  }),
]);
