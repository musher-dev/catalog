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

/** Agents that call their computer only once a task needs it. */
const LATE_CALLS = [
  'harnesses/templates/musher-agent-hermes/.musher/blueprint.yaml#/spec/nodes/web/startAfter',
  'harnesses/templates/musher-agent-openclaw/.musher/blueprint.yaml#/spec/nodes/web/startAfter',
];

export const POLICY_EXCEPTIONS: Readonly<Record<string, PolicyException>> = Object.fromEntries([
  ...each(LATE_CALLS, {
    rule: 'CATALOG_START_ORDER',
    reason: 'The agent calls it only when a task needs it, so a start beside it fails nothing.',
    issue: 'musher-dev/catalog-content#225',
  }),
]);
