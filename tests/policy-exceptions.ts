/**
 * Deliberate exceptions to the catalog policy (lib/policy.ts).
 *
 * Each entry is keyed by the finding's anchor, `catalog/listings/<slug>/.musher/<file>#<JSON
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
  'catalog/listings/activepieces/.musher/components/valkey.yaml#/spec/workload/health/readiness',
  'catalog/listings/coder/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/contextforge/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/contextforge/.musher/components/valkey.yaml#/spec/workload/health/readiness',
  'catalog/listings/dify/.musher/components/redis.yaml#/spec/workload/health/readiness',
  'catalog/listings/firecrawl/.musher/components/nuq-postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/firecrawl/.musher/components/redis.yaml#/spec/workload/health/readiness',
  'catalog/listings/gitea/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/hermes-agent/.musher/components/pgvector.yaml#/spec/workload/health/readiness',
  'catalog/listings/langfuse/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/langfuse/.musher/components/valkey.yaml#/spec/workload/health/readiness',
  'catalog/listings/litellm-stack/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/litellm-stack/.musher/components/redis.yaml#/spec/workload/health/readiness',
  'catalog/listings/lobehub/.musher/components/redis.yaml#/spec/workload/health/readiness',
  'catalog/listings/matomo/.musher/components/mariadb.yaml#/spec/workload/health/readiness',
  'catalog/listings/metabase/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/n8n-queue/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/n8n-queue/.musher/components/redis.yaml#/spec/workload/health/readiness',
  'catalog/listings/open-webui-stack/.musher/components/valkey.yaml#/spec/workload/health/readiness',
  'catalog/listings/paperclip/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/plane/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/plane/.musher/components/valkey.yaml#/spec/workload/health/readiness',
  'catalog/listings/postgres/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/postiz/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/postiz/.musher/components/redis.yaml#/spec/workload/health/readiness',
  'catalog/listings/redis/.musher/components/redis.yaml#/spec/workload/health/readiness',
  'catalog/listings/sim/.musher/components/valkey.yaml#/spec/workload/health/readiness',
  'catalog/listings/temporal/.musher/components/postgres.yaml#/spec/workload/health/readiness',
  'catalog/listings/valkey/.musher/components/valkey.yaml#/spec/workload/health/readiness',
];

/** Readiness delays that outlast the start they wait for. The first seven have a startup probe already; the last four need one. */
const READINESS_DELAY = [
  'catalog/listings/label-studio/.musher/components/label-studio.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/langflow/.musher/components/langflow.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/litellm-stack/.musher/components/litellm.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/mlflow/.musher/components/mlflow.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/ollama/.musher/components/open-webui.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/open-webui-stack/.musher/components/open-webui.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/open-webui-vllm/.musher/components/open-webui.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/flowise/.musher/components/flowise.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/n8n-queue/.musher/components/n8n-main.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/n8n/.musher/components/n8n.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'catalog/listings/voicestudio/.musher/components/voicestudio.yaml#/spec/workload/health/readiness/initialDelaySeconds',
];

/** Comments citing an internal deploy-test run id. */
const RUN_IDS = [
  'catalog/listings/activepieces/.musher/blueprint.yaml#',
  'catalog/listings/activepieces/.musher/components/activepieces-app.yaml#',
  'catalog/listings/docling-serve/.musher/components/docling-serve.yaml#',
  'catalog/listings/firecrawl/.musher/components/firecrawl.yaml#',
  'catalog/listings/graphiti/.musher/components/graphiti-mcp.yaml#',
  'catalog/listings/graphiti/.musher/components/llm.yaml#',
  'catalog/listings/graphiti/.musher/components/text-embeddings-inference.yaml#',
  'catalog/listings/metabase/.musher/components/bootstrap-admin.yaml#',
  'catalog/listings/metabase/.musher/components/metabase.yaml#',
  'catalog/listings/sim/.musher/blueprint.yaml#',
  'catalog/listings/sim/.musher/components/sim-app.yaml#',
  'catalog/listings/sim/.musher/components/sim-realtime.yaml#',
  'catalog/listings/text-embeddings-inference/.musher/components/text-embeddings-inference.yaml#',
];

/** Passwords a wrapper writes into a URL, each bound to a HEX generator in its blueprint. */
const URL_SECRETS = [
  'catalog/listings/firecrawl/.musher/components/firecrawl.yaml#/spec/contract/inputs/redisPassword/schema',
  'catalog/listings/hermes-agent/.musher/components/hindsight.yaml#/spec/contract/inputs/pgPassword/schema',
  'catalog/listings/librechat/.musher/components/librechat.yaml#/spec/contract/inputs/mongoPassword/schema',
  'catalog/listings/open-webui-stack/.musher/components/open-webui.yaml#/spec/contract/inputs/redisPassword/schema',
  'catalog/listings/paperclip/.musher/components/paperclip.yaml#/spec/contract/inputs/pgPassword/schema',
  'catalog/listings/postiz/.musher/components/postiz.yaml#/spec/contract/inputs/redisPassword/schema',
  'catalog/listings/sim/.musher/components/sim-app.yaml#/spec/contract/inputs/postgresPassword/schema',
  'catalog/listings/sim/.musher/components/sim-app.yaml#/spec/contract/inputs/redisPassword/schema',
  'catalog/listings/sim/.musher/components/sim-realtime.yaml#/spec/contract/inputs/postgresPassword/schema',
  'catalog/listings/sim/.musher/components/sim-realtime.yaml#/spec/contract/inputs/redisPassword/schema',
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
