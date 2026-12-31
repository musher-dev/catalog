/**
 * Deliberate exceptions to the catalog policy (lib/policy.ts).
 *
 * Each entry is keyed by the finding's anchor, `listings/<kind>/<slug>/.musher/<file>#<JSON
 * pointer>`, and names the rule it excuses, why, and the issue whose fix
 * would retire it. policy.test.ts fails when an entry no longer matches a
 * finding, so an exception cannot outlive its reason: fix the item, and the
 * stale entry has to go in the same change.
 *
 * A shared component is excused once, at its source under `listings/components/`,
 * and its copies in the apps with it.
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
  'listings/apps/hermes-agent/.musher/components/pgvector.yaml#/spec/workload/health/readiness',
];

/** Jobs that set up a server's database and then need the server: neither can wait for all of the other. */
const SETUP_JOBS = [
  'listings/apps/postiz/.musher/blueprint.yaml#/spec/nodes/temporal-setup/startAfter',
  'listings/apps/temporal/.musher/blueprint.yaml#/spec/nodes/schema-setup/startAfter',
];

/** Agents that call their computer only once a task needs it. */
const LATE_CALLS = [
  'harnesses/templates/musher-agent-hermes/.musher/blueprint.yaml#/spec/nodes/web/startAfter',
  'harnesses/templates/musher-agent-openclaw/.musher/blueprint.yaml#/spec/nodes/web/startAfter',
  'listings/apps/agent-zero/.musher/blueprint.yaml#/spec/nodes/agent-zero/startAfter',
];

/** Passwords a wrapper writes into a URL, each bound to a HEX generator in its blueprint. */
const URL_SECRETS = [
  'listings/apps/firecrawl/.musher/components/firecrawl.yaml#/spec/contract/inputs/redisPassword/schema',
  'listings/apps/hermes-agent/.musher/components/hindsight.yaml#/spec/contract/inputs/pgPassword/schema',
  'listings/apps/librechat/.musher/components/librechat.yaml#/spec/contract/inputs/mongoPassword/schema',
  'listings/apps/open-webui-stack/.musher/components/open-webui.yaml#/spec/contract/inputs/redisPassword/schema',
  'listings/apps/paperclip/.musher/components/paperclip.yaml#/spec/contract/inputs/pgPassword/schema',
  'listings/apps/postiz/.musher/components/postiz.yaml#/spec/contract/inputs/redisPassword/schema',
  'listings/apps/sim/.musher/components/sim-app.yaml#/spec/contract/inputs/postgresPassword/schema',
  'listings/apps/sim/.musher/components/sim-app.yaml#/spec/contract/inputs/redisPassword/schema',
  'listings/apps/sim/.musher/components/sim-realtime.yaml#/spec/contract/inputs/postgresPassword/schema',
  'listings/apps/sim/.musher/components/sim-realtime.yaml#/spec/contract/inputs/redisPassword/schema',
];

export const POLICY_EXCEPTIONS: Readonly<Record<string, PolicyException>> = Object.fromEntries([
  ...each(NO_READINESS, {
    rule: 'CATALOG_SERVICE_WITHOUT_READINESS',
    reason: 'Speaks no HTTP and predates tcp and exec probes (component §5.4); adding one is a revision of its own.',
    issue: 'musher-dev/catalog-content#142',
  }),
  ...each(SETUP_JOBS, {
    rule: 'CATALOG_START_ORDER',
    reason: 'One job makes the schema the server needs and then a namespace on that server; splitting it in two gives each half an order.',
    issue: 'musher-dev/catalog-content#265',
  }),
  ...each(LATE_CALLS, {
    rule: 'CATALOG_START_ORDER',
    reason: 'The agent calls it only when a task needs it, so a start beside it fails nothing.',
    issue: 'musher-dev/catalog-content#231',
  }),
  ...each(['listings/apps/hermes-agent/.musher/blueprint.yaml#/spec/nodes/memory/startAfter'], {
    rule: 'CATALOG_START_ORDER',
    reason: 'The app leaves the catalog, so its text stays as it was released.',
    issue: 'musher-dev/catalog-content#231',
  }),
  ...each(URL_SECRETS, {
    rule: 'CATALOG_URL_UNSAFE_SECRET',
    reason: 'Its blueprint generates the value in HEX, so no deployed value holds a reserved character, but the schema does not say so.',
    issue: 'musher-dev/catalog-content#142',
  }),
]);
