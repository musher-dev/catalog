# Item contracts

These are hard requirements. A violation is rejected when the platform syncs
this repo — though not all of them are caught before that: the ones marked
**(sync only)** are `admission`-phase obligations that `npm test` cannot see,
because an offline validator is forbidden to report them.

- the directory name equals both `listing.yaml`'s and `blueprint.yaml`'s
  `metadata.slug`;
- the listing's `spec.itemType` is `BLUEPRINT` exactly when the item holds a
  `blueprint.yaml`, and `COMPONENT` otherwise, and a `COMPONENT` item holds
  exactly one component document;
- every YAML file of the item outside `media/` parses;
- every blueprint node's `componentRef` resolves to a `components/<name>.yaml`
  file **in the same item directory**, and every such file is referenced — no
  unreferenced components;
- media paths are item-relative, live under `media/`, contain no `..`, use a
  supported extension, and exist on disk; an icon is at most 1 MiB and a
  screenshot or overview image at most 5 MiB. An icon is also square and at
  least 256 px a side, and a screenshot at most 4096 px a side **(sync only)**;
- every `license` identifier is on the SPDX License List release the platform
  pins, or a `LicenseRef-…` **(sync only)**;
- every node whose component runs carries `compute.profile`, naming a Compute
  Profile the platform offers — and a node deploying an `EXTERNAL` component,
  which runs nothing, carries no `compute` at all;
- every volume a component declares is allocated a `sizeGiB` on the node, at or
  above the component's own `minSizeGiB`;
- no two inputs claim one `envVar`: a workload's environment is exactly its
  inputs' targets, and nothing else writes it. An input with no `target` is
  read by something else — a probe credential, a trust bundle, a build secret
  or an output;
- no authored literal supplies a sensitive contract, from anywhere: a
  `sensitive` input carries no `default`, no node binds a literal `value` to
  one, and no parameter bound to one carries a `default` either. Such a value is
  supplied at deployment, or generated;
- volume mount paths are canonical, and no two are the same or nested;
- a `JOB`'s `schedule.cron` is five numeric fields, each within its range;
- no value depends on itself through `{node, output}` bindings;
- an output forwarding a connection member names one its protocol defines, and
  one that is sensitive is declared `sensitive: true`;
- component shape follows `spec.type`: a `WORKER` may declare private endpoints
  but is never exposed, and a `JOB` declares none. A `PUBLIC` HTTP endpoint
  needs a readiness probe;
- an exposure is bare `PUBLIC` / `PRIVATE` or the object form
  `{ visibility, access, viewerIdentity, viewerClaims, accessExemptions }`.
  `access: RESTRICTED` needs an `HTTP`, `HTTPS` or `WS` endpoint, and a
  component reading a viewer identity property needs its node to select the
  mode that publishes it — `HEADER` for `viewerIdentityHeader` and
  `trustedProxyCIDRs` (plus the `EMAIL` / `NAME` claim for `viewerEmailHeader`
  / `viewerNameHeader`), `ASSERTION` for the four `viewerAssertion*`, and
  `OIDC` for the three `oidc*`. `OIDC`, and any `oidc*` read, needs the
  endpoint to declare `oidc.redirectPaths`, and a node grants only the
  `accessExemptions` (`PATHS`, `BEARER`) its component's endpoint offers in
  `exemptibleRequests` (`paths`, `bearerToken: true`);
- a parameter's `from` names a `variables`, `connections` or
  `deployment.creator.{identity,email,name}` fact, and a `hash` names a
  generated parameter — one that bcrypt can read whole, for `BCRYPT`. A hashed
  parameter with `ui` is disclosed to the deployer and needs no binding. A
  parameter with no `ui` and no origin or default never binds a required input:
  the deploy form would never ask for it;
- an `HTTPS` endpoint whose certificate nothing can verify says so with
  `tls: { verify: NONE }`, and a trust bundle, probe credential or build secret
  reads an input that is always supplied. A probe password or token is never a
  literal;
- a runnable component carries a `workload`, a workload carries a `source`, a
  `SERVICE` declares at least one endpoint, a `JOB` carries a `command`, an
  `EXTERNAL` component publishes at least one output, and every input and output
  is described. A blueprint node deploying a component checks these offline;
  for a `COMPONENT` item, which no node deploys, they are **(sync only)**.

Per the spec, a `BLUEPRINT` item deploys exactly one blueprint, and compute is a
per-node concern on the blueprint node rather than on the component. The
blueprint's `metadata.revision` is the item's revision; a listing carries none.
Component and blueprint documents each carry a required `metadata.description`:
plain text, at most 280 characters, describing the thing itself. The listing's
`summary` remains the storefront copy.

Listing copy (`displayName`, `summary`, `overview`, `gettingStarted`, tags and
captions) is held to the written standard in
[`docs/listing-copy.md`](listing-copy.md): `npm test` checks the fields,
and `task lint:prose` (Vale) and `task lint:spelling` (typos) check the prose.
