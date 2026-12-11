/**
 * The `semantic` validation phase — the rules JSON Schema cannot express.
 *
 * Core spec §6 splits validation into five phases and forbids reporting a
 * later-phase diagnostic before the earlier ones pass. `parser` is
 * yaml-profile.ts and `structural` is the vendored bundle; this module is the
 * third: reference resolution, path containment, and uniqueness across
 * collections — everything that needs a second document or the filesystem, and
 * nothing that needs the network.
 *
 * `admission` is deliberately absent. Whether a Compute Profile is offered,
 * whether a catalog component exists, whether a revision increases, whether a
 * licence is one SPDX publishes and how large an image is are all decided
 * against the platform, and an implementation MUST NOT report a rule it has
 * not been given the means to check. `resolution` needs a deployment.
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  isRecord,
  loadItemDocuments,
  resolvesInside,
  type Item,
  type ItemDocuments,
  type LoadedDocument,
} from './catalog.ts';
import { generatorConflict, intersectionConflict, sameSchema } from './intersection.ts';
import { declaredMediaPaths, mediaPathPatternFrom } from './media.ts';
import { scanOverview } from './markdown.ts';
import { rel } from './paths.ts';
import { loadSchema, protocolRegistry, validatorFor, type ProtocolRecord } from './spec-schemas.ts';

export type Diagnostic = { code: string; where: string; message: string };

const diag = (code: string, where: string, message: string): Diagnostic => ({ code, where, message });

/* ------------------------------------------------------------------ shapes */

/** URL-addressed — the protocols whose PUBLIC endpoint publishes a URL (component spec §5.2). */
const URL_ADDRESSED = new Set(['HTTP', 'HTTPS', 'WS', 'GRPC']);
/** Port-addressed — the protocols whose PUBLIC endpoint publishes a `host:port` address. */
const PORT_ADDRESSED = new Set(['TCP', 'UDP']);

/**
 * HTTP-routed — the protocols a sign-in and a request header exist on, the
 * only ones whose exposure may be RESTRICTED (BP-NODE-007) and whose endpoint
 * publishes the viewer identity properties (COMP-EP-012). Narrower than
 * URL_ADDRESSED: gRPC is left out.
 */
const HTTP_ROUTED = new Set(['HTTP', 'HTTPS', 'WS']);

/** HTTP probe — the protocols a probe may address, component spec §5.4, COMP-EP-002. */
const HTTP_PROBE = new Set(['HTTP', 'HTTPS']);

/**
 * Every endpoint property an endpoint publishes, and the protocol set each
 * one needs (component spec §5.2, COMP-EP-004). A private property is published
 * by every endpoint, whatever it speaks.
 */
const ADDRESS_PROPERTIES: Record<string, 'url' | 'host-port' | 'viewer-identity' | 'any'> = {
  privateHostname: 'any',
  privatePort: 'any',
  privateAddress: 'any',
  publicURL: 'url',
  publicHostname: 'url',
  publicAddress: 'host-port',
  publicPort: 'host-port',
  viewerIdentityHeader: 'viewer-identity',
  trustedProxyCIDRs: 'viewer-identity',
  viewerEmailHeader: 'viewer-identity',
  viewerNameHeader: 'viewer-identity',
  viewerAssertionHeader: 'viewer-identity',
  viewerAssertionIssuer: 'viewer-identity',
  viewerAssertionAudience: 'viewer-identity',
  viewerAssertionKeysURL: 'viewer-identity',
  oidcIssuerURL: 'viewer-identity',
  oidcClientID: 'viewer-identity',
  oidcClientSecret: 'viewer-identity',
};

/** The four properties that only exist once a node exposes the endpoint PUBLIC. */
const PUBLIC_PROPERTIES = new Set(['publicURL', 'publicHostname', 'publicAddress', 'publicPort']);

/**
 * The properties that only exist once a node forwards viewer identity on the
 * endpoint, each with the `viewerIdentity` mode it needs and, for the two claim
 * headers, the claim the node must release (component spec §5.2, COMP-EP-012;
 * blueprint BP-NODE-007).
 */
const VIEWER_IDENTITY_PROPERTIES: Record<string, { mode: string; claim?: string }> = {
  viewerIdentityHeader: { mode: 'HEADER' },
  trustedProxyCIDRs: { mode: 'HEADER' },
  viewerEmailHeader: { mode: 'HEADER', claim: 'EMAIL' },
  viewerNameHeader: { mode: 'HEADER', claim: 'NAME' },
  viewerAssertionHeader: { mode: 'ASSERTION' },
  viewerAssertionIssuer: { mode: 'ASSERTION' },
  viewerAssertionAudience: { mode: 'ASSERTION' },
  viewerAssertionKeysURL: { mode: 'ASSERTION' },
  oidcIssuerURL: { mode: 'OIDC' },
  oidcClientID: { mode: 'OIDC' },
  oidcClientSecret: { mode: 'OIDC' },
};

/**
 * The OIDC client's three properties, which exist only on an endpoint that
 * declares `oidc` (component spec §5.2, COMP-EP-014).
 */
const OIDC_CLIENT_PROPERTIES = new Set(['oidcIssuerURL', 'oidcClientID', 'oidcClientSecret']);

/** The modes a node may select for `viewerIdentity` (blueprint §4.5, BP-NODE-006). */
const VIEWER_IDENTITY_MODES = new Set(['NONE', 'HEADER', 'ASSERTION', 'OIDC']);

/**
 * The closed namespace set core spec §5.2 reserves for placeholders. Core v2
 * renamed `output` to `nodes`, and 2.4.0 added `exports`. Three positions are
 * open, and each permits a different subset — a component's output template
 * permits `self` alone (COMP-PLACEHOLDER-001), a blueprint binding's template
 * `parameters` and `nodes` (BP-BIND-009), and a blueprint parameter's `from`
 * `variables`, `deployment`, `connections` and `exports` (BP-PLACEHOLDER-001).
 * Everything else here is reserved so it can never become a name an author
 * addresses, and writing one is CORE-PLACEHOLDER-003 rather than
 * CORE-PLACEHOLDER-002.
 */
const RESERVED_NAMESPACES = new Set([
  'self',
  'parameters',
  'variables',
  'connections',
  'deployment',
  'environment',
  'organization',
  'nodes',
  'exports',
]);

/** The namespaces a blueprint parameter's `from` may name — BP-PLACEHOLDER-001. */
const PARAMETER_ORIGIN_NAMESPACES = new Set(['variables', 'deployment', 'connections', 'exports']);

/** Core spec §5.1 — the DNS-label grammar. */
const DNS_LABEL = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/**
 * The three facts the `deployment` namespace defines — BP-PARAM-011. Each is
 * about the deployment's creator, captured once when the deployment is created.
 */
const DEPLOYMENT_FACTS = new Set(['creator.identity', 'creator.email', 'creator.name']);

const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
const specOf = (doc: LoadedDocument | null | undefined): Record<string, unknown> => record(doc?.value?.['spec']);
const metadataOf = (doc: LoadedDocument | null | undefined): Record<string, unknown> => record(doc?.value?.['metadata']);

/* ----------------------------------------------------------------- context */

export type NodeBinding = {
  name: string;
  node: Record<string, unknown>;
  reference: string;
  form: 'item-local' | 'catalog' | 'unrecognised';
  /** Item-local only, and only once it resolves to a document inside the root. */
  componentPath: string | null;
  component: Record<string, unknown> | null;
  /** True where the reference was item-local and could not be read. */
  unreadable: boolean;
};

export type SemanticContext = {
  item: Item;
  documents: ItemDocuments;
  nodes: NodeBinding[];
  /** Media-path grammar, read out of the vendored listing bundle. */
  isMediaPath: (value: string) => boolean;
  /** ComponentInput property defaults, read out of the vendored component bundle. */
  inputDefaults: Record<string, unknown>;
  /**
   * Component documents that fail the parser or the component schema, by
   * absolute path. A node deploying one is ERR_INVALID_DEPENDENCY: the contract
   * it supplies is not a contract.
   */
  invalidComponents: ReadonlySet<string>;
};

export function buildContext(
  item: Item,
  documents: ItemDocuments,
  isMediaPath: (value: string) => boolean,
  inputDefaults: Record<string, unknown>,
  invalidComponents: ReadonlySet<string> = new Set(),
): SemanticContext {
  const graph = record(specOf(documents.blueprint)['nodes']);

  const nodes: NodeBinding[] = Object.entries(graph).map(([name, raw]) => {
    const node = record(raw);
    const reference = typeof node['componentRef'] === 'string' ? node['componentRef'] : '';

    if (/^\.{1,2}\//.test(reference)) {
      const componentPath = path.resolve(item.root, reference);
      const inside = resolvesInside(item.root, componentPath);
      const loaded = inside ? documents.components.get(componentPath) : undefined;
      return {
        name,
        node,
        reference,
        form: 'item-local',
        componentPath,
        component: loaded?.value ? record(loaded.value) : null,
        unreadable: !loaded?.value,
      };
    }

    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(reference)) {
      // Resolving this needs the catalog, which needs the platform. `admission`.
      return { name, node, reference, form: 'catalog', componentPath: null, component: null, unreadable: true };
    }

    return { name, node, reference, form: 'unrecognised', componentPath: null, component: null, unreadable: true };
  });

  return { item, documents, nodes, isMediaPath, inputDefaults, invalidComponents };
}

/**
 * The whole context for one item, as every suite builds it. The media-path
 * grammar and the component-input defaults are read back out of the vendored
 * bundles rather than restated here, so the two places this phase needs them
 * cannot drift from what the spec publishes.
 */
export async function contextForItem(item: Item): Promise<SemanticContext> {
  const [listingBundle, componentBundle, validateComponent, documents] = await Promise.all([
    loadSchema('listing'),
    loadSchema('component'),
    validatorFor('component'),
    loadItemDocuments(item),
  ]);

  const invalidComponents = new Set<string>();
  for (const [componentPath, doc] of documents.components) {
    if (doc.parserDiagnostics.length > 0 || !doc.value || !validateComponent(doc.value)) invalidComponents.add(componentPath);
  }

  const mediaPathPattern = mediaPathPatternFrom(listingBundle.schema);
  return buildContext(
    item,
    documents,
    (value) => mediaPathPattern.test(value),
    inputDefaultsFrom(componentBundle.schema),
    invalidComponents,
  );
}

/** Every rule in this phase, in the order the suites report them. */
export const SEMANTIC_CHECKS: readonly ((context: SemanticContext) => Diagnostic[])[] = [
  checkIdentity,
  checkItemFiles,
  checkItemType,
  checkComponentCount,
  checkComponentReferences,
  checkMedia,
  checkOverview,
  checkEnvVars,
  checkMounts,
  checkSchedule,
  checkTimeLimit,
  checkComponentCompute,
  checkProvidedConnections,
  checkHealthProbes,
  checkInputOrigins,
  checkOutputOrigins,
  checkUnusedInputs,
  checkSensitiveLiterals,
  checkNodeCompute,
  checkVolumeAllocations,
  checkExposure,
  checkHostMounts,
  checkApiKeys,
  checkExports,
  checkBindings,
  checkValueCycles,
  checkStartOrder,
  checkConnectionBindings,
  checkParameters,
];

export const runSemanticChecks = (context: SemanticContext): Diagnostic[] =>
  SEMANTIC_CHECKS.flatMap((check) => check(context));

/* ---------------------------------------------------------------- identity */

/** CORE-ITEM-001. */
export function checkIdentity(context: SemanticContext): Diagnostic[] {
  const { item, documents } = context;
  const found: Diagnostic[] = [];

  for (const [doc, label] of [
    [documents.listing, 'listing'],
    [documents.blueprint, 'blueprint'],
  ] as const) {
    if (!doc?.value) continue;
    const slug = metadataOf(doc)['slug'];
    if (slug !== item.slug) {
      found.push(
        diag(
          'ERR_SLUG_MISMATCH',
          `${doc.label} /metadata/slug`,
          `${label} declares slug ${JSON.stringify(slug)}, but the item directory is named ${JSON.stringify(item.slug)}`,
        ),
      );
    }
  }

  return found;
}

/**
 * LIST-ITEM-001 — listing spec §3. `spec.itemType` is `BLUEPRINT` if and only if
 * the item root holds `blueprint.yaml`.
 *
 * It reads the directory rather than the document, which is what makes it
 * `semantic`. Holding the file is what counts, not whether it parses: a broken
 * blueprint is still a blueprint, and the parser phase reports it.
 */
export function checkItemType(context: SemanticContext): Diagnostic[] {
  const listing = context.documents.listing;
  if (!listing?.value) return [];

  const declared = specOf(listing)['itemType'];
  if (typeof declared !== 'string') return [];

  const holdsBlueprint = context.item.blueprintPath !== null;
  if (declared === (holdsBlueprint ? 'BLUEPRINT' : 'COMPONENT')) return [];

  return [
    diag(
      'ERR_ITEM_TYPE_MISMATCH',
      `${listing.label} /spec/itemType`,
      holdsBlueprint
        ? `itemType is ${declared}, but the item root holds a blueprint.yaml`
        : `itemType is ${declared}, but the item root holds no blueprint.yaml`,
    ),
  ];
}

/**
 * CORE-ITEM-002 — core spec §4.1. Every YAML file of the item outside `media/`
 * parses under the YAML profile, because deciding whether it is a component
 * document reads it. The parser phase reports what is wrong with the file; this
 * reports that the item holds it.
 */
export function checkItemFiles(context: SemanticContext): Diagnostic[] {
  const { documents } = context;
  const files = [documents.listing, documents.blueprint, ...documents.components.values()];
  return files
    .filter((doc): doc is LoadedDocument => doc !== null && (doc.parserDiagnostics.length > 0 || doc.value === undefined))
    .map((doc) => diag('ERR_INVALID_YAML', `${doc.label} /`, `${rel(doc.path)} does not parse under the YAML profile`));
}

/** Whether a loaded document is a component document: it parses, and declares `kind: COMPONENT`. */
const isComponentDocument = (doc: LoadedDocument): boolean => doc.value?.['kind'] === 'COMPONENT';

/**
 * LIST-ITEM-002 — listing spec §3. A component item holds exactly one
 * component document: a YAML file under the item root, outside `media/`, that
 * parses with `kind: COMPONENT`.
 */
export function checkComponentCount(context: SemanticContext): Diagnostic[] {
  const listing = context.documents.listing;
  if (!listing?.value || specOf(listing)['itemType'] !== 'COMPONENT') return [];

  const count = [...context.documents.components.values()].filter(isComponentDocument).length;
  if (count === 1) return [];
  return [
    diag(
      'ERR_COMPONENT_COUNT',
      `${listing.label} /spec/itemType`,
      `a component item holds exactly one component document, and this one holds ${count}`,
    ),
  ];
}

/* -------------------------------------------------------------- references */

/** Blueprint spec §4.1 and BP-ID-003. */
export function checkComponentReferences(context: SemanticContext): Diagnostic[] {
  const { item, documents } = context;
  if (!documents.blueprint?.value) return [];

  const found: Diagnostic[] = [];
  const referenced = new Set<string>();

  for (const binding of context.nodes) {
    const where = `${documents.blueprint.label} /spec/nodes/${binding.name}/componentRef`;

    if (binding.form === 'catalog') continue; // admission — not decidable offline
    if (binding.form === 'unrecognised') {
      found.push(diag('ERR_INVALID_VALUE', where, `${JSON.stringify(binding.reference)} matches neither reference form`));
      continue;
    }

    const componentPath = binding.componentPath!;

    // Containment is decided on the resolved location, not on the spelling: a
    // reference is an escape if what it resolves to lies outside the item root,
    // whether it got there by `../`, by an absolute path, or by a symlink.
    if (!resolvesInside(item.root, componentPath)) {
      found.push(
        diag('ERR_REFERENCE_ESCAPE', where, `${JSON.stringify(binding.reference)} resolves outside the item root`),
      );
      continue;
    }

    referenced.add(componentPath);

    if (!documents.components.has(componentPath)) {
      found.push(
        diag('ERR_COMPONENT_NOT_FOUND', where, `${JSON.stringify(binding.reference)} names no document (${rel(componentPath)})`),
      );
    } else if (context.invalidComponents.has(componentPath)) {
      // Blueprint §10. The component's own diagnostics say what is wrong with
      // it; this one says the node deploying it cannot be judged against it.
      found.push(
        diag('ERR_INVALID_DEPENDENCY', where, `${JSON.stringify(binding.reference)} is not a valid component document (${rel(componentPath)})`),
      );
    } else if (binding.component) {
      // BP-REF-003, blueprint v1.5.0. A component may be stored unfinished, but
      // a node deploys it as it will run, so the publication obligations the
      // component phase may not report offline are this node's to report.
      const gap = publicationGap(binding.component);
      if (gap) {
        found.push(
          diag('ERR_INVALID_DEPENDENCY', where, `${JSON.stringify(binding.reference)} is not finished: ${gap} (${rel(componentPath)})`),
        );
      }
    }
  }

  // BP-ID-003. A component nothing references is not deployed, not checked
  // against any node, and not visible to a reader working out what the item
  // contains. The diagnostic anchors at the mapping that should have named it.
  for (const [componentPath, doc] of documents.components) {
    if (!referenced.has(componentPath) && isComponentDocument(doc)) {
      found.push(
        diag(
          'ERR_UNREFERENCED_COMPONENT',
          `${documents.blueprint.label} /spec/nodes`,
          `${rel(componentPath)} is referenced by no node`,
        ),
      );
    }
  }

  return found;
}

const isDescribed = (entry: unknown): boolean => {
  const description = record(entry)['description'];
  return typeof description === 'string' && description.length > 0;
};

/**
 * Component spec §5, "What publication requires" — the first obligation a
 * component misses, or null when it meets them all. Each is `admission` for
 * the component alone; blueprint BP-REF-003 makes it semantic for a node
 * deploying one. The component's own `metadata.description` is exempt.
 */
function publicationGap(component: Record<string, unknown>): string | null {
  const spec = record(component['spec']);
  const type = categoryOf(component);

  if (type === 'EXTERNAL') {
    if (Object.keys(outputsOf(component)).length === 0) return 'an EXTERNAL component publishes no output';
  } else {
    if (!isRecord(spec['workload'])) return `a ${type} carries no workload`;
    const workload = workloadOf(component);
    if (!isRecord(workload['source'])) return 'its workload carries no source';
    if (type === 'SERVICE' && Object.keys(endpointsOf(component)).length === 0) return 'a SERVICE declares no endpoint';
    if (type === 'JOB' && !('command' in workload)) return 'a JOB carries no command';
  }

  for (const [name, input] of Object.entries(inputsOf(component))) {
    if (!isDescribed(input)) return `input ${JSON.stringify(name)} has no description`;
  }
  for (const [name, output] of Object.entries(outputsOf(component))) {
    if (!isDescribed(output)) return `output ${JSON.stringify(name)} has no description`;
  }
  return null;
}

/* ------------------------------------------------------------------- media */

/**
 * LIST-MEDIA-004 — listing spec §5. The size bound of each media role, read
 * from file metadata and never by decoding: 1 MiB for the icon, 300 KiB for
 * the social preview image (`ogImage`), 5 MiB for a screenshot or an overview
 * image. Dimensions are LIST-MEDIA-005, an `admission` rule this suite does not
 * decide.
 */
export const MEDIA_BYTES = { icon: 1024 * 1024, ogImage: 300 * 1024, screenshot: 5 * 1024 * 1024, image: 5 * 1024 * 1024 } as const;
type MediaRole = keyof typeof MEDIA_BYTES;
const MEDIA_ROLE_NAMES: Record<MediaRole, string> = {
  icon: 'an icon',
  ogImage: 'a social preview image',
  screenshot: 'a screenshot',
  image: 'an overview image',
};

/** LIST-MEDIA-001, LIST-MEDIA-002, LIST-MEDIA-003, LIST-MEDIA-004. */
export function checkMedia(context: SemanticContext): Diagnostic[] {
  const { item, documents } = context;
  const listing = documents.listing;
  if (!listing?.value) return [];

  const found: Diagnostic[] = [];
  const listingSpec = specOf(listing);

  for (const { pointer, value } of declaredMediaPaths(listingSpec)) {
    const role: MediaRole = pointer === '/spec/icon' ? 'icon' : pointer === '/spec/ogImage' ? 'ogImage' : 'screenshot';
    found.push(...checkOneMediaPath(context, `${listing.label} ${pointer}`, value, role));
  }

  // LIST-MEDIA-003. A gallery entry is its whole item-relative path, so
  // media/desktop/overview.png and media/mobile/overview.png are two entries and
  // only an exact repeat is a collision. It stops at the gallery: listing §4.1
  // exempts a description image, which may reuse a screenshot's path.
  const screenshots = listingSpec['screenshots'];
  if (Array.isArray(screenshots)) {
    const seen = new Map<string, number>();
    screenshots.forEach((shot, index) => {
      const file = record(shot)['file'];
      if (typeof file !== 'string') return;
      const first = seen.get(file);
      if (first === undefined) seen.set(file, index);
      else
        found.push(
          diag(
            'ERR_DUPLICATE_MEDIA_PATH',
            `${listing.label} /spec/screenshots/${index}/file`,
            `${JSON.stringify(file)} is already declared by screenshot ${first}`,
          ),
        );
    });
  }

  void item;
  return found;
}

function checkOneMediaPath(context: SemanticContext, where: string, value: string, role: MediaRole): Diagnostic[] {
  const target = path.resolve(context.item.root, value);
  const found: Diagnostic[] = [];

  // ERR_PATH_ESCAPE outlives the grammar: `..` is unspellable, but a symlink
  // inside the tree is a legal spelling resolving to an illegal target.
  if (!resolvesInside(context.item.root, target)) {
    found.push(diag('ERR_PATH_ESCAPE', where, `${JSON.stringify(value)} resolves outside the item root`));
    return found;
  }

  if (!context.item.mediaPaths.includes(target)) {
    found.push(diag('ERR_MEDIA_NOT_FOUND', where, `${JSON.stringify(value)} names no file on disk`));
    return found;
  }

  let size: number | undefined;
  try {
    size = fs.statSync(target).size;
  } catch {
    size = undefined;
  }
  if (size !== undefined && size > MEDIA_BYTES[role]) {
    found.push(diag('ERR_MEDIA_TOO_LARGE', where, `${JSON.stringify(value)} is ${size} bytes, over the ${MEDIA_BYTES[role]}-byte bound for ${MEDIA_ROLE_NAMES[role]}`));
  }

  return found;
}

/* ---------------------------------------------------------------- overview */

/**
 * The fields written in the overview Markdown profile — listing spec §4.1 and
 * §4.4: `overview`, `gettingStarted` and each FAQ answer, each reported at its
 * own pointer.
 */
function markdownFields(listingSpec: Record<string, unknown>): { pointer: string; markdown: string }[] {
  const fields: { pointer: string; markdown: string }[] = [];
  for (const field of ['overview', 'gettingStarted']) {
    const markdown = listingSpec[field];
    if (typeof markdown === 'string') fields.push({ pointer: `/spec/${field}`, markdown });
  }
  const faqs = listingSpec['faqs'];
  if (Array.isArray(faqs)) {
    faqs.forEach((faq, index) => {
      const answer = record(faq)['answer'];
      if (typeof answer === 'string') fields.push({ pointer: `/spec/faqs/${index}/answer`, markdown: answer });
    });
  }
  return fields;
}

/**
 * LIST-MD-001, LIST-MD-002, LIST-MD-003, and §5's rules reaching an overview
 * image, over `overview`, `gettingStarted` and every FAQ answer alike.
 */
export function checkOverview(context: SemanticContext): Diagnostic[] {
  const listing = context.documents.listing;
  if (!listing?.value) return [];

  const found: Diagnostic[] = [];
  for (const { pointer, markdown } of markdownFields(specOf(listing))) {
    const where = `${listing.label} ${pointer}`;
    const { findings, imageDestinations } = scanOverview(markdown, context.isMediaPath);
    found.push(...findings.map((finding) => diag(finding.code, where, finding.detail)));

    // §5's semantic rules reach an overview image too — it must resolve to a
    // file that exists, lie inside the item root and stay inside its size
    // bound — reported at the field. Path uniqueness does not: that is the
    // gallery's rule.
    for (const destination of imageDestinations) {
      if (context.isMediaPath(destination)) found.push(...checkOneMediaPath(context, where, destination, 'image'));
    }
  }

  return found;
}

/* --------------------------------------------------------------- endpoints */

/**
 * Component spec §5.2 — COMP-EP-001. Every endpoint reference names its
 * endpoint, including on a single-endpoint workload: there is no primary
 * endpoint to elect. A probe with no `endpoint` fails structurally, because
 * `ComponentHttpProbe` requires it.
 */
export function lookupEndpoint(
  component: Record<string, unknown> | null,
  named: unknown,
): Record<string, unknown> | null {
  if (typeof named !== 'string') return null;
  const endpoint = endpointsOf(component)[named];
  return isRecord(endpoint) ? endpoint : null;
}

/**
 * The protocols a TCP probe may address — COMP-PROBE-001: the four carried
 * over TCP and cleartext on the hop to the workload. `HTTPS` is left out
 * because a probe that never completes the handshake bypasses its trust
 * policy, and `UDP` has no connection.
 */
const TCP_PROBE = new Set(['TCP', 'HTTP', 'WS', 'GRPC']);

/**
 * Each probe mechanism that names an endpoint, the protocols it may address and
 * the diagnostic for one it may not: COMP-EP-002, COMP-PROBE-001 and
 * COMP-PROBE-002. `exec` names none.
 */
const PROBE_MECHANISMS: Record<string, { protocols: ReadonlySet<string>; code: string }> = {
  http: { protocols: HTTP_PROBE, code: 'ERR_ENDPOINT_NOT_HTTP' },
  tcp: { protocols: TCP_PROBE, code: 'ERR_ENDPOINT_NOT_TCP' },
  grpc: { protocols: new Set(['GRPC']), code: 'ERR_ENDPOINT_NOT_GRPC' },
};

/** Component spec §5.4 — probe endpoint resolution, COMP-EP-002, COMP-PROBE-001, COMP-PROBE-002. */
export function checkHealthProbes(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;

    const health = record(record(specOf(doc)['workload'])['health']);

    for (const probe of ['startup', 'readiness', 'liveness']) {
      const block = health[probe];
      if (!isRecord(block)) continue;

      for (const [mechanism, { protocols, code }] of Object.entries(PROBE_MECHANISMS)) {
        if (!isRecord(block[mechanism])) continue;
        const named = record(block[mechanism])['endpoint'];
        const where = `${rel(componentPath)} /spec/workload/health/${probe}/${mechanism}/endpoint`;
        const endpoint = lookupEndpoint(doc.value, named);

        if (!endpoint) {
          found.push(diag('ERR_UNKNOWN_ENDPOINT', where, `the workload declares no endpoint named ${JSON.stringify(named)}`));
          continue;
        }

        // An HTTP probe sends a request and reads a status, so WS and GRPC,
        // which answer no plain GET, are not HTTP-probed; a TCP probe needs a
        // cleartext TCP connection; a gRPC probe a GRPC endpoint.
        const protocol = endpoint['protocol'];
        if (typeof protocol === 'string' && !protocols.has(protocol)) {
          found.push(
            diag(code, where, `the ${mechanism} probe names endpoint ${JSON.stringify(named)}, whose protocol is ${protocol}`),
          );
        }
      }
    }
  }

  return found;
}

/** A probe's `auth` credentials that are secrets, by the pointer beneath the probe's `http`. */
const SECRET_CREDENTIALS = ['basic/password', 'bearer/token'] as const;

/** Every credential a probe's `auth` names, with its pointer beneath `http` and whether it is a secret. */
function probeCredentials(http: Record<string, unknown>): { pointer: string; origin: Record<string, unknown>; secret: boolean }[] {
  const auth = record(http['auth']);
  return ['basic/username', ...SECRET_CREDENTIALS].flatMap((pointer) => {
    const [mechanism, field] = pointer.split('/') as [string, string];
    const origin = record(auth[mechanism])[field];
    if (!isRecord(origin)) return [];
    return [{ pointer: `auth/${pointer}`, origin, secret: (SECRET_CREDENTIALS as readonly string[]).includes(pointer) }];
  });
}

/**
 * Component spec §5.2 and §5.4 — COMP-EP-006 and COMP-EP-010, component
 * v1.4.0. An endpoint's `tls.trustBundle` and a probe credential's `input` each
 * name one of the component's own inputs, and one that is always supplied —
 * required, or carrying a `default` — because neither can fall back when the
 * value is absent: a trust policy would have no roots, and a probe would test
 * something other than what it declares.
 *
 * The input's schema being a string, and a secret credential's input being
 * `sensitive`, are `ERR_VALUE_CONSTRAINT`: logical value validation, out of
 * scope beside the rest of it. A secret credential given as a literal `value`
 * is `checkSecretLiterals`'s.
 */
export function checkInputOrigins(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const component = record(doc.value);
    const inputs = inputsOf(component);

    const origins: { where: string; origin: Record<string, unknown> }[] = [];
    for (const [name, endpoint] of Object.entries(endpointsOf(component))) {
      const bundle = record(record(endpoint)['tls'])['trustBundle'];
      if (isRecord(bundle)) origins.push({ where: `/spec/workload/endpoints/${name}/tls/trustBundle`, origin: bundle });
    }
    const health = record(workloadOf(component)['health']);
    for (const probe of ['startup', 'readiness', 'liveness']) {
      const http = record(record(health[probe])['http']);
      for (const { pointer, origin } of probeCredentials(http)) {
        origins.push({ where: `/spec/workload/health/${probe}/http/${pointer}`, origin });
      }
      // COMP-PROBE-005. A probe header reads an input that is always supplied.
      for (const [header, origin] of Object.entries(record(http['headers']))) {
        origins.push({ where: `/spec/workload/health/${probe}/http/headers/${header}`, origin: record(origin) });
      }
    }

    // COMP-FILE-002. A file's content reads an input that is always supplied.
    for (const [name, file] of Object.entries(record(workloadOf(component)['files']))) {
      origins.push({ where: `/spec/workload/files/${name}/content`, origin: record(record(file)['content']) });
    }

    // COMP-BUILD-004. A build secret reads an input that is always supplied,
    // and its ID is not also a build argument: the two would reach the build
    // under one name.
    const build = record(workloadOf(component)['build']);
    const buildArguments = record(build['arguments']);
    for (const [id, secret] of Object.entries(record(build['secrets']))) {
      origins.push({ where: `/spec/workload/build/secrets/${id}`, origin: record(secret) });
      if (Object.hasOwn(buildArguments, id)) {
        found.push(
          diag('ERR_CONFLICTING_ENV_VAR', `${rel(componentPath)} /spec/workload/build/secrets/${id}`, `${id} is also a build argument`),
        );
      }
    }

    for (const { where, origin } of origins) {
      if (!('input' in origin)) continue;
      const named = origin['input'];
      const at = `${rel(componentPath)} ${where}/input`;
      const input = typeof named === 'string' ? inputs[named] : undefined;

      if (!isRecord(input)) {
        found.push(diag('ERR_UNKNOWN_INPUT', at, `${JSON.stringify(named)} names no input this component declares`));
      } else if (!isRequired(input) && !('default' in input)) {
        found.push(
          diag('ERR_INPUT_NOT_GUARANTEED', at, `input ${JSON.stringify(named)} is optional with no default, so it may never be supplied`),
        );
      }
    }
  }

  return found;
}

/* ------------------------------------------------------------- connections */

const contractOf = (component: Record<string, unknown> | null): Record<string, unknown> =>
  record(record(record(component ?? {})['spec'])['contract']);

const inputsOf = (component: Record<string, unknown> | null): Record<string, unknown> =>
  record(contractOf(component)['inputs']);

const outputsOf = (component: Record<string, unknown> | null): Record<string, unknown> =>
  record(contractOf(component)['outputs']);

/**
 * Component spec §6.1 — the key that is present says which kind of input this
 * is. A connection input declares `connection` and no `schema`; a value input
 * declares `schema`. The schema makes them exclusive, so one test decides it.
 */
const isConnectionInput = (input: Record<string, unknown>): boolean => isRecord(input['connection']);

/**
 * Component spec §6.4 — COMP-CONNECTION-002. Each protocol fixes its members,
 * which of them are sensitive, and whether each is guaranteed: required,
 * derived, or optional with a default. Only a guaranteed member may be
 * forwarded by an output (COMP-OUT-003).
 */
type MemberContract = { sensitive: boolean; guaranteed: boolean };

const contractsOf = (protocol: ProtocolRecord): Record<string, MemberContract> =>
  Object.fromEntries(
    protocol.members.map((member) => [
      member.name,
      { sensitive: member.sensitive, guaranteed: member.presence !== 'optional' || member.default !== undefined },
    ]),
  );

/** Read once, on first use: an import must not unpack the releases before `spec.test.ts` can judge them. */
let protocolContracts: Record<string, Record<string, MemberContract>> | null = null;
const connectionProtocols = (): Record<string, Record<string, MemberContract>> =>
  (protocolContracts ??= Object.fromEntries(protocolRegistry().map((protocol) => [protocol.id, contractsOf(protocol)])));

/** Is `name` a member of any protocol at all? */
const isConnectionMember = (name: string): boolean =>
  Object.values(connectionProtocols()).some((members) => Object.hasOwn(members, name));

/** The contract `name` has under the connection input's protocol, or undefined where it defines none. */
function protocolMember(input: Record<string, unknown>, name: string): MemberContract | undefined {
  const protocol = record(input['connection'])['protocol'];
  const protocols = connectionProtocols();
  const members = typeof protocol === 'string' && Object.hasOwn(protocols, protocol) ? protocols[protocol] : undefined;
  return members && Object.hasOwn(members, name) ? members[name] : undefined;
}

/**
 * COMP-CONNECTION-002 — a connection input is always required, and declares no
 * `required` of its own to say so.
 */
const isRequired = (input: Record<string, unknown>): boolean =>
  isConnectionInput(input) || input['required'] !== false;

/** Component spec §5 — the category, which ADR 0031 made a tag rather than a shape. */
const categoryOf = (component: Record<string, unknown> | null): string => {
  const type = record(record(component ?? {})['spec'])['type'];
  return typeof type === 'string' ? type : '';
};

const runsNothing = (component: Record<string, unknown> | null): boolean => categoryOf(component) === 'EXTERNAL';

const workloadOf = (component: Record<string, unknown> | null): Record<string, unknown> =>
  record(record(record(component ?? {})['spec'])['workload']);

const endpointsOf = (component: Record<string, unknown> | null): Record<string, unknown> =>
  record(workloadOf(component)['endpoints']);

const volumesOf = (component: Record<string, unknown> | null): Record<string, unknown> =>
  record(workloadOf(component)['volumes']);

/**
 * The effective exposure a node selects for one endpoint, whichever form states
 * it (blueprint BP-NODE-005, §4.5). Bare `PUBLIC` is
 * `{ visibility: PUBLIC, access: OPEN, viewerIdentity: NONE }`, and an endpoint
 * left out is PRIVATE. `authored` says whether the node names the endpoint at
 * all, which is what decides where an unmet requirement anchors.
 */
type Exposure = {
  visibility: string;
  access: string;
  viewerIdentity: string;
  viewerClaims: string[];
  accessExemptions: string[];
  authored: boolean;
};

const stringsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const exposureOf = (node: Record<string, unknown>, endpoint: string): Exposure => {
  const exposures = record(node['exposure']);
  const authored = Object.hasOwn(exposures, endpoint);
  const selected = exposures[endpoint];
  const form = isRecord(selected) ? selected : { visibility: selected };
  return {
    visibility: form['visibility'] === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE',
    access: form['access'] === 'RESTRICTED' ? 'RESTRICTED' : 'OPEN',
    viewerIdentity: VIEWER_IDENTITY_MODES.has(String(form['viewerIdentity'])) ? String(form['viewerIdentity']) : 'NONE',
    viewerClaims: stringsOf(form['viewerClaims']),
    accessExemptions: stringsOf(form['accessExemptions']),
    authored,
  };
};

/* -------------------------------------------------------- output origins */

/**
 * Component spec §6.2 — where an output's value comes from.
 *
 * `from` names exactly one origin, which the schema decides; what needs a second
 * look is whether the names inside it resolve. An `input` origin names one of
 * this component's own inputs (COMP-OUT-002). An `endpoint` origin names one of
 * its own endpoints and a property that endpoint publishes (COMP-EP-004), and a
 * `template` reads the same pair through a `self` placeholder (COMP-PLACEHOLDER-001).
 *
 * Whether a `public…` property is actually published is the blueprint's to
 * decide, because exposure lives on the node — see `checkExposure`.
 */
export function checkOutputOrigins(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const component = record(doc.value);
    const inputs = inputsOf(component);

    for (const [outputName, rawOutput] of Object.entries(outputsOf(component))) {
      const from = record(record(rawOutput)['from']);
      const at = `${rel(componentPath)} /spec/contract/outputs/${outputName}/from`;

      if ('input' in from) {
        const named = from['input'];
        const input = typeof named === 'string' ? inputs[named] : undefined;
        if (!isRecord(input)) {
          found.push(diag('ERR_UNKNOWN_INPUT', `${at}/input`, `${JSON.stringify(named)} names no input this component declares`));
          continue;
        }

        // COMP-OUT-004. A connection is several values, not one, so an output
        // forwarding one says which. A value input has no members to choose
        // between, so naming one there is the same mistake read the other way.
        const member = from['member'];
        if (isConnectionInput(input)) {
          if (typeof member !== 'string') {
            found.push(
              diag(
                'ERR_UNKNOWN_INPUT',
                `${at}/input`,
                `${JSON.stringify(named)} is a connection, which holds several members rather than one value, so the output names which of them it forwards`,
              ),
            );
            continue;
          }
          const contract = protocolMember(input, member);
          if (!contract) {
            if (isConnectionMember(member)) {
              found.push(
                diag(
                  'ERR_UNKNOWN_CONNECTION_MEMBER',
                  `${at}/member`,
                  `${JSON.stringify(member)} is not a member of the ${String(record(input['connection'])['protocol'])} connection ${JSON.stringify(named)}`,
                ),
              );
            }
            continue;
          }
          // COMP-OUT-004. A sensitive member is forwarded only by an output that
          // says so: the contract shows the sensitivity rather than inheriting
          // it. The code is ERR_VALUE_CONSTRAINT, whose value-schema half this
          // suite does not decide, but this half needs only two fields.
          if (contract.sensitive && record(rawOutput)['sensitive'] !== true) {
            found.push(
              diag(
                'ERR_VALUE_CONSTRAINT',
                `${at}/member`,
                `member ${JSON.stringify(member)} is sensitive, so output ${JSON.stringify(outputName)} declares sensitive: true`,
              ),
            );
            continue;
          }
          // COMP-OUT-003. An optional member without a default may be absent.
          if (!contract.guaranteed) {
            found.push(
              diag(
                'ERR_INPUT_NOT_GUARANTEED',
                `${at}/member`,
                `member ${JSON.stringify(member)} is optional with no default, so this output may have no value to publish`,
              ),
            );
          }
          continue;
        }
        if (member !== undefined) {
          found.push(
            diag(
              'ERR_UNKNOWN_INPUT',
              `${at}/member`,
              `${JSON.stringify(named)} is a value input, and only a connection input has members`,
            ),
          );
          continue;
        }

        // COMP-OUT-003. Every declared output must be produced, and an optional
        // input with no default has no value when nothing binds it.
        if (!isRequired(input) && !('default' in input)) {
          found.push(
            diag(
              'ERR_INPUT_NOT_GUARANTEED',
              `${at}/input`,
              `${JSON.stringify(named)} is optional and declares no default, so this output has no value to publish when nothing binds it`,
            ),
          );
        }
        continue;
      }

      if ('endpoint' in from) {
        found.push(...checkAddressOrigin(component, from['endpoint'], from['property'], `${at}/endpoint`));
        continue;
      }

      if (typeof from['template'] === 'string') {
        found.push(...checkOutputTemplate(component, from['template'], `${at}/template`));
      }
    }
  }

  return found;
}

/** One `{endpoint, property}` pair, wherever it is written. */
function checkAddressOrigin(
  component: Record<string, unknown>,
  named: unknown,
  property: unknown,
  where: string,
): Diagnostic[] {
  const endpoint = lookupEndpoint(component, named);
  if (!endpoint) {
    return [diag('ERR_UNKNOWN_ENDPOINT', where, `the component declares no endpoint named ${JSON.stringify(named)}`)];
  }

  const family = typeof property === 'string' ? ADDRESS_PROPERTIES[property] : undefined;
  if (family === undefined) {
    return [diag('ERR_UNKNOWN_ENDPOINT_PROPERTY', where, `${JSON.stringify(property)} names no address property an endpoint publishes`)];
  }

  // COMP-TYPE-003. A WORKER is never request-driven, so no node may expose one
  // of its endpoints, so no public property of one ever has a value.
  if (PUBLIC_PROPERTIES.has(String(property)) && categoryOf(component) === 'WORKER') {
    return [diag('ERR_ENDPOINT_NOT_EXPOSABLE', where, `endpoint ${JSON.stringify(named)} belongs to a WORKER, which is never exposed, so it publishes no ${property}`)];
  }

  // COMP-EP-012. The viewer identity properties exist only where a node
  // exposes the endpoint, so a WORKER never has them, as COMP-TYPE-003 says of
  // a public property.
  if (family === 'viewer-identity' && categoryOf(component) === 'WORKER') {
    return [diag('ERR_ENDPOINT_NOT_EXPOSABLE', where, `endpoint ${JSON.stringify(named)} belongs to a WORKER, which is never exposed, so it publishes no ${property}`)];
  }

  const protocol = endpoint['protocol'];
  if (typeof protocol !== 'string' || family === 'any') return [];

  if (family === 'viewer-identity' && !HTTP_ROUTED.has(protocol)) {
    return [diag('ERR_ENDPOINT_NOT_HTTP', where, `${property} needs an HTTP, HTTPS or WS endpoint, and ${JSON.stringify(named)} speaks ${protocol}`)];
  }

  // COMP-EP-014. The platform registers an OIDC client only for an endpoint
  // that declares the redirect paths it would need, so an endpoint without
  // `oidc` has no client to read.
  if (OIDC_CLIENT_PROPERTIES.has(String(property)) && !isRecord(endpoint['oidc'])) {
    return [
      diag('ERR_ENDPOINT_NOT_OIDC_CLIENT', where, `${property} needs endpoint ${JSON.stringify(named)} to declare oidc, and it declares none`),
    ];
  }

  if (family === 'url' && !URL_ADDRESSED.has(protocol)) {
    return [diag('ERR_ENDPOINT_NOT_URL_ADDRESSED', where, `${property} needs a URL-addressed endpoint, and ${JSON.stringify(named)} speaks ${protocol}`)];
  }
  if (family === 'host-port' && !PORT_ADDRESSED.has(protocol)) {
    return [diag('ERR_ENDPOINT_NOT_PORT_ADDRESSED', where, `${property} needs a TCP or UDP endpoint, and ${JSON.stringify(named)} speaks ${protocol}`)];
  }
  return [];
}

/**
 * Component spec §6.2 — COMP-PLACEHOLDER-001. A template is the one position in a
 * component that admits a reference, it admits `self` alone, and the path shape
 * is exactly `endpoints.<name>.<property>`.
 *
 * The withdrawn property-first order, `${{ self.publicHostname.web }}`, lands
 * here as an unknown endpoint named `publicHostname` — which is the right
 * diagnostic and the reason the shape is checked rather than pattern-matched.
 */
function checkOutputTemplate(component: Record<string, unknown>, template: string, where: string): Diagnostic[] {
  const { references, malformed } = scanReferences(template);
  const found = malformed.map((raw) => diag('ERR_MALFORMED_PLACEHOLDER', where, `${JSON.stringify(raw)} begins no well-formed placeholder`));

  for (const reference of references) {
    if (!RESERVED_NAMESPACES.has(reference.namespace)) {
      found.push(diag('ERR_UNKNOWN_PLACEHOLDER_NAMESPACE', where, `${JSON.stringify(reference.namespace)} names a namespace core reserves none of`));
      continue;
    }
    if (reference.namespace !== 'self') {
      found.push(diag('ERR_NAMESPACE_NOT_PERMITTED', where, `only self is permitted in a component, and this names ${JSON.stringify(reference.namespace)}`));
      continue;
    }

    // An EXTERNAL component runs nothing, so it has no endpoint of its own to
    // read — COMP-EXT-004, and the same diagnostic a misspelling would get.
    const [head, name, property, ...rest] = reference.path;
    if (head !== 'endpoints' || name === undefined || property === undefined || rest.length > 0) {
      found.push(diag('ERR_UNKNOWN_ENDPOINT', where, `${JSON.stringify(reference.raw)} is not of the form \${{ self.endpoints.<name>.<property> }}`));
      continue;
    }

    found.push(...checkAddressOrigin(component, name, property, where));
  }

  return found;
}

/* ------------------------------------------------------ workload contract */

/**
 * COMP-INPUT-001 — component spec §6.1. A workload input's `target` is
 * optional, and an input with none never reaches the environment, so something
 * else has to read it: a probe credential or header, a file's content, a trust
 * bundle, a build secret or an output. One that nothing reads is declared for
 * nothing.
 */
export function checkUnusedInputs(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const component = record(doc.value);
    if (!['SERVICE', 'WORKER', 'JOB'].includes(categoryOf(component))) continue;

    const workload = workloadOf(component);
    const read = new Set<string>();
    const note = (origin: unknown) => {
      const named = record(origin)['input'];
      if (typeof named === 'string') read.add(named);
    };
    const health = record(workload['health']);
    for (const probe of Object.values(health)) {
      const http = record(record(probe)['http']);
      for (const { origin } of probeCredentials(http)) note(origin);
      for (const origin of Object.values(record(http['headers']))) note(origin);
    }
    for (const file of Object.values(record(workload['files']))) note(record(file)['content']);
    for (const endpoint of Object.values(endpointsOf(component))) note(record(record(endpoint)['tls'])['trustBundle']);
    for (const secret of Object.values(record(record(workload['build'])['secrets']))) note(secret);
    for (const output of Object.values(outputsOf(component))) note(record(output)['from']);

    for (const [name, rawInput] of Object.entries(inputsOf(component))) {
      const input = record(rawInput);
      if (isConnectionInput(input) || 'target' in input || read.has(name)) continue;
      found.push(
        diag('ERR_UNUSED_INPUT', `${rel(componentPath)} /spec/contract/inputs/${name}`, `input ${JSON.stringify(name)} has no target, and nothing else reads it`),
      );
    }
  }

  return found;
}

/** Names in UTF-8 byte order — the order the specification selects "the later declaration" by. */
const utf8Order = (a: string, b: string): number => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

/**
 * Component spec §5.3 — COMP-ENVVAR-002. A workload's environment is exactly its
 * inputs' targets, so the only way to claim one name twice is with two inputs.
 * The later input, in UTF-8 order, is the one reported.
 *
 * ADR 0033 removed `workload.envVars`, which used to be the other writer. An
 * input carrying no `target` is skipped, which is also what silently excludes a
 * connection input: it has no target because nothing runs to receive one.
 */
export function checkEnvVars(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const claimed = new Map<string, string>();

    const inputs = inputsOf(doc.value);
    for (const name of Object.keys(inputs).sort(utf8Order)) {
      const key = record(record(inputs[name])['target'])['envVar'];
      if (typeof key !== 'string') continue;
      const owner = claimed.get(key);
      if (owner !== undefined) {
        found.push(
          diag(
            'ERR_CONFLICTING_ENV_VAR',
            `${rel(componentPath)} /spec/contract/inputs/${name}/target/envVar`,
            `${key} is already claimed by input ${JSON.stringify(owner)}`,
          ),
        );
        continue;
      }
      claimed.set(key, name);
    }
  }

  return found;
}

/** Component spec §5.5: absolute, no dot segments, no doubled separator, no trailing slash but root's. */
const isCanonicalMountPath = (value: string): boolean =>
  value === '/' || (value.startsWith('/') && value.slice(1).split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..'));

/**
 * Component spec §5.5, §5.8 and §5.11 — COMP-VOL-001, COMP-FILE-003 and
 * COMP-DIR-002. Volumes, directories and files each claim a path in the
 * container, and each path is canonical. No two volumes, and no directory with
 * anything, may be equal or ancestor and descendant; a file may lie under a
 * volume but may not equal or contain another file or a volume, and nothing
 * lies under a file. Volumes come first, in UTF-8 order of their names as this
 * suite has always read them, then directories, then files, each in document
 * order; the later path of a pair is the one reported.
 */
export function checkMounts(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const workload = record(specOf(doc)['workload']);

    type Claim = { kind: 'volume' | 'directory' | 'file'; name: string; path: string; where: string };
    const claims = (kind: Claim['kind'], collection: string, field: string, sort: boolean): Claim[] => {
      const entries = Object.entries(record(workload[collection]));
      if (sort) entries.sort(([a], [b]) => utf8Order(a, b));
      return entries
        .map(([name, entry]) => ({ kind, name, path: record(entry)[field], where: `${rel(componentPath)} /spec/workload/${collection}/${name}/${field}` }))
        .filter((claim): claim is Claim => typeof claim.path === 'string');
    };
    const ordered = [
      ...claims('volume', 'volumes', 'mountPath', true),
      ...claims('directory', 'directories', 'path', false),
      ...claims('file', 'files', 'path', false),
    ];

    const canonical = ordered.filter((claim) => {
      // A volume may be mounted at `/`; a directory or a file never is.
      if (isCanonicalMountPath(claim.path) && (claim.kind === 'volume' || claim.path !== '/')) return true;
      found.push(diag('ERR_INVALID_MOUNT', claim.where, `${JSON.stringify(claim.path)} is not a canonical absolute path${claim.path === '/' ? ' other than /' : ''}`));
      return false;
    });

    const under = (inner: string, outer: string): boolean => inner.startsWith(outer === '/' ? '/' : `${outer}/`);
    const label = (claim: Claim) => `${claim.kind} ${JSON.stringify(claim.name)}`;

    for (const [index, later] of canonical.entries()) {
      for (const earlier of canonical.slice(0, index)) {
        let problem: string | null = null;
        if (earlier.path === later.path) problem = `${later.path} is also ${label(earlier)}'s path`;
        else if (under(later.path, earlier.path)) {
          // A file may lie under a volume's mount; nothing else nests.
          if (!(later.kind === 'file' && earlier.kind === 'volume')) problem = `${later.path} lies under ${label(earlier)} at ${earlier.path}`;
        } else if (under(earlier.path, later.path)) problem = `${later.path} contains ${label(earlier)} at ${earlier.path}`;
        if (problem) {
          found.push(diag('ERR_INVALID_MOUNT', later.where, problem));
          break;
        }
      }
    }
  }

  return found;
}

/** Component spec §5.7: minute, hour, day of month, month, day of week. */
const CRON_RANGES: readonly [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 6],
];

const CRON_ELEMENT = /^(\*|[0-9]+|[0-9]+-[0-9]+)(?:\/([0-9]+))?$/;

/** Why one cron field is outside §5.7's grammar or range, or null. */
function cronFieldProblem(field: string, [min, max]: [number, number]): string | null {
  for (const element of field.split(',')) {
    const match = CRON_ELEMENT.exec(element);
    if (!match) return `${JSON.stringify(element)} is not *, a number or a range, with an optional step`;
    const [, base, step] = match;
    if (step !== undefined && Number(step) < 1) return `the step in ${JSON.stringify(element)} is not positive`;
    if (base === '*') continue;
    const [low, high = low] = base!.split('-').map(Number) as [number, number?];
    if (low > high!) return `the range ${base} runs backwards`;
    for (const value of [low, high!]) {
      if (value < min || value > max) return `${value} is outside ${min}–${max}`;
    }
  }
  return null;
}

/**
 * Component spec §5.7 — COMP-JOB-002. Five fields is structural; what each field
 * may hold is not. Numbers only — no month or day names — each inside its
 * field's range, with 0 as Sunday and no 7.
 */
export function checkSchedule(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];
  const names = ['minute', 'hour', 'day of month', 'month', 'day of week'];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const cron = record(record(specOf(doc)['workload'])['schedule'])['cron'];
    if (typeof cron !== 'string') continue;

    const fields = cron.trim().split(/[ \t]+/);
    if (fields.length !== CRON_RANGES.length) continue; // structural

    for (const [index, field] of fields.entries()) {
      const problem = cronFieldProblem(field, CRON_RANGES[index]!);
      if (problem) {
        found.push(diag('ERR_INVALID_SCHEDULE', `${rel(componentPath)} /spec/workload/schedule/cron`, `${names[index]} field: ${problem}`));
        break;
      }
    }
  }

  return found;
}

/** The values one valid cron field matches — COMP-JOB-002's step and range semantics. */
function cronFieldValues(field: string, [min, max]: [number, number]): Set<number> {
  const values = new Set<number>();
  for (const element of field.split(',')) {
    const [, base, step] = CRON_ELEMENT.exec(element)!;
    let low: number;
    let high: number;
    if (base === '*') [low, high] = [min, max];
    else if (base!.includes('-')) [low, high] = base!.split('-').map(Number) as [number, number];
    else {
      low = Number(base);
      // `n/s` means `n-max/s`; a bare `n` is n alone.
      high = step === undefined ? low : max;
    }
    for (let value = low; value <= high; value += step === undefined ? 1 : Number(step)) values.add(value);
  }
  return values;
}

/** Four Gregorian centuries: 146097 days, after which every due time recurs. */
const CYCLE_DAYS = 146097;

/**
 * A valid schedule's period in minutes, or null when it never falls due —
 * component spec §5.7, "Computing the period", followed step by step: the due
 * times of one day, the fewest days between two consecutive days it falls due
 * across 400 years (the last counted to the first, 146097 days on), and the
 * shorter of the gap within a day and the gap across days.
 */
export function schedulePeriodMinutes(cron: string): number | null {
  const fields = cron.trim().split(/[ \t]+/);
  const [minutes, hours, daysOfMonth, months, daysOfWeek] = fields.map((field, index) => cronFieldValues(field, CRON_RANGES[index]!)) as [
    Set<number>,
    Set<number>,
    Set<number>,
    Set<number>,
    Set<number>,
  ];

  const times = [...hours].flatMap((hour) => [...minutes].map((minute) => hour * 60 + minute)).sort((a, b) => a - b);
  if (times.length === 0) return null;

  // As POSIX crontab defines it: when both day fields are restricted, a day
  // matches when either does.
  const domRestricted = fields[2] !== '*';
  const dowRestricted = fields[4] !== '*';
  const start = Date.UTC(2000, 0, 1);
  const days: number[] = [];
  for (let day = 0; day < CYCLE_DAYS; day++) {
    const date = new Date(start + day * 86_400_000);
    if (!months.has(date.getUTCMonth() + 1)) continue;
    const dom = daysOfMonth.has(date.getUTCDate());
    const dow = daysOfWeek.has(date.getUTCDay());
    const matches = domRestricted && dowRestricted ? dom || dow : dom && dow;
    if (matches) days.push(day);
  }
  if (days.length === 0) return null;

  let fewestDays = days[0]! + CYCLE_DAYS - days[days.length - 1]!;
  for (let index = 1; index < days.length; index++) fewestDays = Math.min(fewestDays, days[index]! - days[index - 1]!);

  let period = 1440 * fewestDays - (times[times.length - 1]! - times[0]!);
  for (let index = 1; index < times.length; index++) period = Math.min(period, times[index]! - times[index - 1]!);
  return period;
}

/**
 * Component spec §5.7 — COMP-JOB-006. A scheduled `JOB`'s `timeLimitSeconds`
 * is shorter than its schedule's period, at 60 seconds to the minute. A
 * schedule that never falls due, or whose `cron` breaks COMP-JOB-002, has no
 * period and constrains no limit.
 */
export function checkTimeLimit(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value || categoryOf(doc.value) !== 'JOB') continue;
    const workload = record(specOf(doc)['workload']);
    const cron = record(workload['schedule'])['cron'];
    const limit = workload['timeLimitSeconds'];
    if (typeof cron !== 'string' || typeof limit !== 'number') continue;

    const fields = cron.trim().split(/[ \t]+/);
    if (fields.length !== CRON_RANGES.length) continue; // structural
    if (fields.some((field, index) => cronFieldProblem(field, CRON_RANGES[index]!) !== null)) continue; // COMP-JOB-002

    const period = schedulePeriodMinutes(cron);
    if (period !== null && limit >= period * 60) {
      found.push(
        diag(
          'ERR_TIME_LIMIT_NOT_UNDER_SCHEDULE',
          `${rel(componentPath)} /spec/workload/timeLimitSeconds`,
          `timeLimitSeconds is ${limit}, but ${JSON.stringify(cron)} can fall due again after ${period * 60} seconds`,
        ),
      );
    }
  }

  return found;
}

/* ------------------------------------------------------- component compute */

/**
 * Component spec §5.9 — COMP-COMPUTE-002. `recommended`, beside a `minimum`, is
 * at or above it in both figures; each figure below its minimum is reported.
 */
export function checkComponentCompute(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const compute = record(record(specOf(doc)['workload'])['compute']);
    if (!isRecord(compute['minimum']) || !isRecord(compute['recommended'])) continue;
    const minimum = compute['minimum'];
    const recommended = compute['recommended'];

    for (const figure of ['vcpus', 'memoryMiB']) {
      const low = minimum[figure];
      const high = recommended[figure];
      if (typeof low === 'number' && typeof high === 'number' && high < low) {
        found.push(
          diag(
            'ERR_INVALID_COMPUTE',
            `${rel(componentPath)} /spec/workload/compute/recommended/${figure}`,
            `the recommended ${figure}, ${high}, is below the minimum, ${low}`,
          ),
        );
      }
    }
  }

  return found;
}

/* ---------------------------------------------------- provided connections */

/**
 * Component spec §6.5 — what a locator's output template is: the scheme, then
 * exactly one private address placeholder of one endpoint (or its private
 * hostname, optionally with its private port), then an optional path holding
 * no placeholder, `?` or `#`. Returns the scheme and the endpoint, or null.
 */
function locatorOf(template: string): { scheme: string; endpoint: string } | null {
  const placeholder = (property: string): string => `\\$\\{\\{\\s*self\\.endpoints\\.([^.\\s}]+)\\.${property}\\s*\\}\\}`;
  const pattern = new RegExp(
    `^(https?)://(?:${placeholder('privateAddress')}|${placeholder('privateHostname')}(?::${placeholder('privatePort')})?)(/[^?#]*)?$`,
    'i',
  );
  const match = pattern.exec(template);
  if (!match) return null;
  const [, scheme, address, hostname, port, tail] = match;
  if (tail !== undefined && tail.includes('${{')) return null;
  if (port !== undefined && port !== hostname) return null;
  return { scheme: scheme!.toLowerCase(), endpoint: (address ?? hostname)! };
}

/** The endpoint protocol each locator scheme speaks on the private hop — component spec §5.2. */
const LOCATOR_PROTOCOL: Record<string, string> = { http: 'HTTP', https: 'HTTPS' };

/**
 * Component spec §6.5 — COMP-CONNECTION-005. A provided connection maps every
 * required member of its protocol, only members its protocol defines and
 * resolution does not derive, each to an output that can carry it: one that
 * exists, whose schema `type` is the member's, declared `sensitive` for a
 * sensitive member, and, for the locator, a private URL of one of the
 * component's own endpoints over the protocol its scheme speaks.
 */
export function checkProvidedConnections(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];
  const registry = new Map(protocolRegistry().map((protocol) => [protocol.id, protocol]));

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const provided = record(contractOf(doc.value)['providedConnections']);
    const outputs = outputsOf(doc.value);

    for (const [name, raw] of Object.entries(provided)) {
      const entry = record(raw);
      const protocol = registry.get(String(record(entry['connection'])['protocol']));
      if (!protocol) continue; // structural
      const members = record(entry['members']);
      const at = `${rel(componentPath)} /spec/contract/providedConnections/${name}/members`;

      const unmapped = protocol.members.filter((member) => member.presence === 'required' && !Object.hasOwn(members, member.name));
      if (unmapped.length > 0) {
        found.push(
          diag('ERR_INVALID_PROVIDED_CONNECTION', at, `${protocol.id} requires ${unmapped.map((member) => member.name).join(', ')}, which no output supplies`),
        );
      }

      for (const [memberName, outputName] of Object.entries(members)) {
        const where = `${at}/${memberName}`;
        const problem = providedMemberProblem(protocol, memberName, outputName, outputs, doc.value);
        if (problem) found.push(diag('ERR_INVALID_PROVIDED_CONNECTION', where, problem));
      }
    }
  }

  return found;
}

/** Why one mapped member of a provided connection cannot be carried by its output, or null. */
function providedMemberProblem(
  protocol: ProtocolRecord,
  memberName: string,
  outputName: unknown,
  outputs: Record<string, unknown>,
  component: Record<string, unknown>,
): string | null {
  const member = protocol.members.find((candidate) => candidate.name === memberName);
  if (!member) return `${protocol.id} defines no member ${JSON.stringify(memberName)}`;
  if (member.presence === 'derived') return `${memberName} is derived by resolution, never supplied`;

  if (typeof outputName !== 'string' || !isRecord(outputs[outputName])) {
    return `${JSON.stringify(outputName)} names no output of the component`;
  }
  const output = outputs[outputName];

  const memberType = member.schema?.type;
  const outputType = record(output['schema'])['type'];
  if (memberType !== undefined && outputType !== memberType) {
    return `output ${outputName} is ${JSON.stringify(outputType)}, but ${memberName} is ${memberType}`;
  }
  if (member.sensitive && output['sensitive'] !== true) {
    return `${memberName} is sensitive, but output ${outputName} is not declared sensitive: true`;
  }

  if (member.role === 'locator') {
    const template = record(output['from'])['template'];
    const locator = typeof template === 'string' ? locatorOf(template) : null;
    if (!locator) return `output ${outputName} is not a private URL of one of the component's own endpoints`;
    const endpoint = lookupEndpoint(component, locator.endpoint);
    if (!endpoint) return `output ${outputName} names no endpoint ${JSON.stringify(locator.endpoint)}`;
    if (endpoint['protocol'] !== LOCATOR_PROTOCOL[locator.scheme]) {
      return `output ${outputName} is an ${locator.scheme} URL of endpoint ${locator.endpoint}, whose protocol is ${String(endpoint['protocol'])}`;
    }
  }

  return null;
}

/* ------------------------------------------------------------ node compute */

/**
 * Blueprint spec §4.3 — BP-NODE-001 and BP-NODE-002. `compute` is required on a
 * node whose component runs and forbidden on one whose component is EXTERNAL.
 *
 * Silent where the component cannot be read offline, because its category is
 * exactly what an unread component hides (BP-REF-002: deferred, not passed).
 */
export function checkNodeCompute(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const found: Diagnostic[] = [];
  for (const binding of context.nodes) {
    if (binding.unreadable) continue;

    const declared = isRecord(binding.node['compute']);
    const external = runsNothing(binding.component);
    if (declared !== external) continue;

    found.push(
      external
        ? diag(
            'ERR_COMPUTE_FORBIDDEN',
            `${blueprint.label} /spec/nodes/${binding.name}/compute`,
            `the component ${JSON.stringify(binding.reference)} is EXTERNAL and runs nothing, so there is nothing to size or place`,
          )
        : diag(
            'ERR_COMPUTE_REQUIRED',
            `${blueprint.label} /spec/nodes/${binding.name}`,
            `the component ${JSON.stringify(binding.reference)} runs a workload, so the node must name the compute it runs on`,
          ),
    );
  }

  return found;
}

/* ----------------------------------------------------------------- storage */

/**
 * Blueprint spec §4.3. The component declares the volumes and the floor; the
 * node allocates the actual size. Every declared volume needs an allocation, no
 * allocation may name a volume the component does not declare, and none may sit
 * below the component's own minimum. One code covers all three: they are the
 * same disagreement read from three sides.
 */
export function checkVolumeAllocations(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const found: Diagnostic[] = [];
  for (const binding of context.nodes) {
    if (binding.unreadable) continue;

    const declared = volumesOf(binding.component);
    const allocated = record(binding.node['volumes']);
    const at = `${blueprint.label} /spec/nodes/${binding.name}/volumes`;

    for (const name of Object.keys(declared)) {
      if (!isRecord(allocated[name])) {
        found.push(diag('ERR_INVALID_VOLUME_ALLOCATION', at, `the component declares volume ${JSON.stringify(name)} and the node allocates it nothing`));
      }
    }

    for (const [name, rawAllocation] of Object.entries(allocated)) {
      const declaration = declared[name];
      if (!isRecord(declaration)) {
        found.push(diag('ERR_INVALID_VOLUME_ALLOCATION', `${at}/${name}`, `${JSON.stringify(name)} names no volume the component declares`));
        continue;
      }

      const size = record(rawAllocation)['sizeGiB'];
      const floor = declaration['minSizeGiB'];
      if (typeof size === 'number' && typeof floor === 'number' && size < floor) {
        found.push(
          diag('ERR_INVALID_VOLUME_ALLOCATION', `${at}/${name}/sizeGiB`, `${size} GiB is below the ${floor} GiB the component says it needs`),
        );
      }
    }
  }

  return found;
}

/* ---------------------------------------------------------------- exposure */

/**
 * Blueprint spec §4.3 and §4.5. Exposure is the node's to choose, so every rule
 * that depends on whether an endpoint is public, signed in or identity-forwarding
 * is decided here rather than in the component — including the ones that read a
 * component's own outputs. Every rule reads the effective exposure, so the bare
 * and object forms are judged alike (BP-NODE-005).
 */
export function checkExposure(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const found: Diagnostic[] = [];
  for (const binding of context.nodes) {
    if (binding.unreadable) continue;

    const endpoints = endpointsOf(binding.component);
    const category = categoryOf(binding.component);
    const at = `${blueprint.label} /spec/nodes/${binding.name}/exposure`;
    const health = record(record(workloadOf(binding.component))['health']);

    for (const name of Object.keys(record(binding.node['exposure']))) {
      const endpoint = endpoints[name];
      if (!isRecord(endpoint)) {
        found.push(diag('ERR_UNKNOWN_ENDPOINT', `${at}/${name}`, `${JSON.stringify(name)} names no endpoint the component declares`));
        continue;
      }
      const selected = exposureOf(binding.node, name);
      if (selected.visibility !== 'PUBLIC') continue;

      // A WORKER is not request-driven. Exposing one is rejected even when it
      // carries a readiness probe, which it now may.
      if (category === 'WORKER') {
        found.push(diag('ERR_ENDPOINT_NOT_EXPOSABLE', `${at}/${name}`, 'a WORKER endpoint is never PUBLIC'));
        continue;
      }

      // COMP-EP-003, decided here because exposure is. Traffic reaching an
      // endpoint with no readiness gate reaches a process that may not be
      // listening yet.
      const protocol = endpoint['protocol'];

      // BP-NODE-007. A sign-in and a request header exist only on HTTP, HTTPS
      // and WS.
      if (selected.access === 'RESTRICTED' && typeof protocol === 'string' && !HTTP_ROUTED.has(protocol)) {
        found.push(
          diag('ERR_ENDPOINT_NOT_HTTP', `${at}/${name}/access`, `endpoint ${JSON.stringify(name)} speaks ${protocol}, which no sign-in can sit in front of`),
        );
      }

      // BP-NODE-008. The component constrains and the node selects: OIDC needs
      // an endpoint declaring `oidc`, and each exemption the node grants needs
      // the component to offer the matching half of `exemptibleRequests`.
      if (selected.viewerIdentity === 'OIDC' && !isRecord(endpoint['oidc'])) {
        found.push(
          diag(
            'ERR_ENDPOINT_NOT_OIDC_CLIENT',
            `${at}/${name}/viewerIdentity`,
            `endpoint ${JSON.stringify(name)} declares no oidc, so the platform has no redirect paths to register a client for`,
          ),
        );
      }
      const declared = record(endpoint['exemptibleRequests']);
      selected.accessExemptions.forEach((exemption, index) => {
        const offered =
          exemption === 'PATHS' ? Array.isArray(declared['paths']) && declared['paths'].length > 0 : exemption === 'BEARER' ? declared['bearerToken'] === true : true;
        if (!offered) {
          found.push(
            diag(
              'ERR_EXEMPTION_NOT_DECLARED',
              `${at}/${name}/accessExemptions/${index}`,
              exemption === 'PATHS'
                ? `endpoint ${JSON.stringify(name)} declares no exemptibleRequests.paths for PATHS to let through`
                : `endpoint ${JSON.stringify(name)} does not declare exemptibleRequests.bearerToken: true, so it never said it checks bearer tokens`,
            ),
          );
        }
      });

      if (typeof protocol !== 'string' || !URL_ADDRESSED.has(protocol)) continue;

      // Blueprint §4.3 since 2.6: a readiness probe of any mechanism — HTTP,
      // TCP, gRPC or exec — gates the traffic, wherever it points.
      if (!isRecord(health['readiness'])) {
        found.push(
          diag('ERR_READINESS_REQUIRED', `${at}/${name}`, `endpoint ${JSON.stringify(name)} is PUBLIC and the workload declares no readiness probe`),
        );
      }
    }

    // An output reading a public property of an endpoint this node does not
    // expose reads an address that was never allocated, and one reading a
    // viewer identity property of an endpoint this node does not forward
    // identity on reads a header anyone could forge (BP-NODE-007). The
    // component cannot decide either; only the node knows what it exposed.
    // Both anchor at the endpoint's exposure, or at the node's componentRef
    // for an endpoint left out of it.
    for (const [outputName, rawOutput] of Object.entries(outputsOf(binding.component))) {
      const from = record(record(rawOutput)['from']);
      const pairs: { endpoint: unknown; property: unknown }[] = [];

      if ('endpoint' in from) pairs.push({ endpoint: from['endpoint'], property: from['property'] });
      if (typeof from['template'] === 'string') {
        for (const reference of scanReferences(from['template']).references) {
          if (reference.namespace === 'self' && reference.path[0] === 'endpoints') {
            pairs.push({ endpoint: reference.path[1], property: reference.path[2] });
          }
        }
      }

      for (const pair of pairs) {
        const property = String(pair.property);
        const name = String(pair.endpoint);
        if (!isRecord(endpoints[name])) continue;

        const selected = exposureOf(binding.node, name);
        const where = selected.authored ? `${at}/${name}` : `${blueprint.label} /spec/nodes/${binding.name}/componentRef`;

        if (PUBLIC_PROPERTIES.has(property) && selected.visibility !== 'PUBLIC') {
          found.push(
            diag(
              'ERR_ENDPOINT_NOT_PUBLIC',
              where,
              `output ${JSON.stringify(outputName)} reads ${property} of endpoint ${JSON.stringify(name)}, which this node keeps PRIVATE`,
            ),
          );
        }
        const needs = Object.hasOwn(VIEWER_IDENTITY_PROPERTIES, property) ? VIEWER_IDENTITY_PROPERTIES[property] : undefined;
        if (needs && selected.viewerIdentity !== needs.mode) {
          found.push(
            diag(
              'ERR_VIEWER_IDENTITY_NOT_FORWARDED',
              where,
              `output ${JSON.stringify(outputName)} reads ${property} of endpoint ${JSON.stringify(name)}, which needs viewerIdentity ${needs.mode} and this node selects ${selected.viewerIdentity}`,
            ),
          );
        } else if (needs?.claim && !selected.viewerClaims.includes(needs.claim)) {
          found.push(
            diag(
              'ERR_VIEWER_IDENTITY_NOT_FORWARDED',
              where,
              `output ${JSON.stringify(outputName)} reads ${property} of endpoint ${JSON.stringify(name)}, and this node releases no ${needs.claim} claim there`,
            ),
          );
        }
      }
    }
  }

  return found;
}

/* ------------------------------------------------------------- public hosts */

/** Whether `inner` equals `outer` or lies under it, as BP-ACCESS-009 decides it. */
const pathUnder = (inner: string, outer: string): boolean => inner === outer || inner.startsWith(`${outer}/`);

/**
 * Blueprint spec §4.7 — BP-HOST-003. A mount names a host that can serve it —
 * a node and an endpoint of its component, exposed `PUBLIC` and not itself
 * mounted or the mounted endpoint, both ends HTTP-routed — at a path with no
 * dot segment and nothing under `/.musher`, and no two mounts on one host claim
 * the same request: the second by node name, then endpoint name, is reported.
 * The checks that read a component are deferred while it is unavailable.
 */
export function checkHostMounts(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const byName = new Map(context.nodes.map((binding) => [binding.name, binding]));
  const found: Diagnostic[] = [];
  const onHost = new Map<string, { node: string; endpoint: string; path: string; where: string }[]>();

  for (const mounted of context.nodes) {
    for (const [endpointName, exposure] of Object.entries(record(mounted.node['exposure']))) {
      const mount = record(exposure)['mount'];
      if (!isRecord(mount)) continue;
      const where = `${blueprint.label} /spec/nodes/${mounted.name}/exposure/${endpointName}/mount`;

      const host = byName.get(String(mount['node']));
      if (!host) {
        found.push(diag('ERR_UNKNOWN_NODE', `${where}/node`, `${JSON.stringify(mount['node'])} names no node in this blueprint`));
        continue;
      }
      const hostEndpointName = String(mount['endpoint']);
      const path = typeof mount['path'] === 'string' ? mount['path'] : '';

      let problem: string | null = null;
      if (!host.unreadable) {
        const hostEndpoint = lookupEndpoint(host.component, hostEndpointName);
        if (!hostEndpoint) {
          found.push(diag('ERR_UNKNOWN_ENDPOINT', `${where}/endpoint`, `${JSON.stringify(hostEndpointName)} names no endpoint of the component ${JSON.stringify(host.name)} deploys`));
          continue;
        }
        const hostExposure = exposureOf(host.node, hostEndpointName);
        if (!HTTP_ROUTED.has(String(hostEndpoint['protocol']))) problem = `the host endpoint speaks ${String(hostEndpoint['protocol'])}, which is not HTTP-routed`;
        else if (hostExposure.visibility !== 'PUBLIC') problem = 'the host endpoint is not PUBLIC';
        else if (isRecord(record(record(host.node['exposure'])[hostEndpointName])['mount'])) problem = 'the host endpoint is itself mounted';
      }
      if (!problem && host.name === mounted.name && hostEndpointName === endpointName) problem = 'an endpoint cannot be mounted under itself';
      if (!problem && !mounted.unreadable) {
        const protocol = lookupEndpoint(mounted.component, endpointName)?.['protocol'];
        if (protocol !== undefined && !HTTP_ROUTED.has(String(protocol))) problem = `the mounted endpoint speaks ${String(protocol)}, which is not HTTP-routed`;
      }
      if (!problem && path.split('/').some((segment) => segment === '.' || segment === '..')) problem = `${path} holds a dot segment`;
      if (!problem && pathUnder(path, '/.musher')) problem = `${path} lies under /.musher, where the platform serves its own sign-in`;

      if (problem) {
        found.push(diag('ERR_INVALID_HOST_MOUNT', where, problem));
        continue;
      }
      const key = `${host.name}\u0000${hostEndpointName}`;
      onHost.set(key, [...(onHost.get(key) ?? []), { node: mounted.name, endpoint: endpointName, path, where }]);
    }
  }

  for (const mounts of onHost.values()) {
    mounts.sort((a, b) => utf8Order(a.node, b.node) || utf8Order(a.endpoint, b.endpoint));
    for (const [index, later] of mounts.entries()) {
      const earlier = mounts.slice(0, index).find((one) => pathUnder(later.path, one.path) || pathUnder(one.path, later.path));
      if (earlier) {
        found.push(diag('ERR_INVALID_HOST_MOUNT', later.where, `${later.path} overlaps ${earlier.path}, which ${earlier.node}.${earlier.endpoint} mounts on the same host`));
      }
    }
  }

  return found;
}

/**
 * Blueprint spec §4.5 — BP-ACCESS-016. An exposure's `apiKey` names a
 * generated parameter of the blueprint.
 */
export function checkApiKeys(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const parameters = record(specOf(blueprint)['parameters']);
  const found: Diagnostic[] = [];
  for (const binding of context.nodes) {
    for (const [endpointName, exposure] of Object.entries(record(binding.node['exposure']))) {
      const named = record(record(exposure)['apiKey'])['parameter'];
      if (typeof named !== 'string') continue;
      const where = `${blueprint.label} /spec/nodes/${binding.name}/exposure/${endpointName}/apiKey/parameter`;
      const parameter = Object.hasOwn(parameters, named) ? parameters[named] : undefined;
      if (!isRecord(parameter)) {
        found.push(diag('ERR_UNKNOWN_PARAMETER', where, `${JSON.stringify(named)} names no parameter this blueprint declares`));
      } else if (!isRecord(parameter['generator'])) {
        found.push(diag('ERR_INVALID_API_KEY_PARAMETER', where, `${JSON.stringify(named)} is not generated, and the platform checks only a key it generates`));
      }
    }
  }
  return found;
}

/**
 * Blueprint spec §5.5 — BP-EXPORT-002, decided in its order. An export names a
 * node of the blueprint whose component is a `SERVICE` or a `WORKER`, and an
 * endpoint that component declares, which the node keeps `PRIVATE`.
 */
export function checkExports(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const byName = new Map(context.nodes.map((binding) => [binding.name, binding]));
  const found: Diagnostic[] = [];
  for (const [key, rawExport] of Object.entries(record(specOf(blueprint)['exports']))) {
    const entry = record(rawExport);
    const at = `${blueprint.label} /spec/exports/${key}`;
    const node = byName.get(String(entry['node']));
    if (!node) {
      found.push(diag('ERR_UNKNOWN_NODE', `${at}/node`, `${JSON.stringify(entry['node'])} names no node in this blueprint`));
      continue;
    }
    if (node.unreadable) continue;
    const category = categoryOf(node.component);
    if (category !== 'SERVICE' && category !== 'WORKER') {
      found.push(diag('ERR_ENDPOINT_NOT_EXPORTABLE', `${at}/node`, `node ${JSON.stringify(node.name)} deploys a ${category}, which has no endpoint to offer`));
      continue;
    }
    const endpointName = String(entry['endpoint']);
    if (!lookupEndpoint(node.component, endpointName)) {
      found.push(diag('ERR_UNKNOWN_ENDPOINT', `${at}/endpoint`, `${JSON.stringify(endpointName)} names no endpoint of the component ${JSON.stringify(node.name)} deploys`));
      continue;
    }
    if (exposureOf(node.node, endpointName).visibility === 'PUBLIC') {
      found.push(diag('ERR_ENDPOINT_NOT_EXPORTABLE', `${at}/endpoint`, `node ${JSON.stringify(node.name)} exposes ${endpointName} PUBLIC, which needs no export`));
    }
  }
  return found;
}

/* ------------------------------------------------------- authored secrets */

/**
 * Component spec §11 and COMP-VAL-005 — `ERR_SENSITIVE_LITERAL`. A sensitive
 * contract cannot be supplied by an authored literal: "Published artifacts MUST
 * NOT contain secret plaintext, including defaults."
 *
 * This is a `semantic` rule the specification has carried since v1.0.0, and
 * this suite did not implement it until a downstream consumer found an item
 * that violated it (musher-dev/catalog#39). It had been filed under logical
 * value validation, beside `ERR_VALUE_CONSTRAINT` and
 * `ERR_INVALID_VALUE_SCHEMA`, and skipped with them — but those two need a
 * validator for the bounded 2020-12 value profile, and this one needs only two
 * fields read side by side. Nothing about it was ever out of reach.
 *
 * Five positions can author a value into a sensitive contract:
 *
 * - an input's own `default`, which is the corpus case (`semantic-021`);
 * - an output declared `sensitive` whose origin is a literal `value`, or a
 *   `template` carrying no reference — COMP-VAL-005 makes a reference-free
 *   template a statically known string that follows the same rule;
 * - a node binding a literal `value` to a sensitive input, since blueprint
 *   §4.2 defines that binding as "a non-secret logical JSON value";
 * - a parameter `default` on a parameter some node binds to a sensitive input;
 * - a probe `auth` password or token given as a literal `value`, which component
 *   v1.4.0 made a secret wherever it is written (COMP-EP-010).
 *
 * That last one was exempted when this check was written, on the reasoning that
 * a parameter default pre-fills a form field rather than baking a value into a
 * published component. The specification's reference validator does not agree
 * (`tools/src/validation/semantic.ts`), and it is the authority: a default is a
 * value written in a document that ships, whoever reads it next. The exemption
 * let an authored secret through a second time (#43), which is the whole
 * argument against reasoning from purpose where a reference implementation can
 * be consulted instead.
 *
 * A generator is still not an authored literal: it produces a sensitive string
 * that never appears in a document (BP-PARAM-004).
 */
export function checkSensitiveLiterals(context: SemanticContext): Diagnostic[] {
  const found: Diagnostic[] = [];

  for (const [componentPath, doc] of context.documents.components) {
    if (!doc.value) continue;
    const component = record(doc.value);
    const at = `${rel(componentPath)} /spec/contract`;

    for (const [name, rawInput] of Object.entries(inputsOf(component))) {
      const input = record(rawInput);
      if (input['sensitive'] === true && 'default' in input) {
        found.push(
          diag(
            'ERR_SENSITIVE_LITERAL',
            `${at}/inputs/${name}/default`,
            `input ${JSON.stringify(name)} is sensitive, so it is supplied at deployment and never by a value written here`,
          ),
        );
      }
    }

    for (const [name, rawOutput] of Object.entries(outputsOf(component))) {
      const output = record(rawOutput);
      if (output['sensitive'] !== true) continue;
      const from = record(output['from']);

      if ('value' in from) {
        found.push(
          diag(
            'ERR_SENSITIVE_LITERAL',
            `${at}/outputs/${name}/from/value`,
            `output ${JSON.stringify(name)} is sensitive, so it cannot publish a literal written here`,
          ),
        );
        continue;
      }

      // COMP-VAL-005: a template naming no reference is a statically known
      // string, so it is an authored literal by another spelling.
      const template = from['template'];
      if (typeof template === 'string' && scanReferences(template).references.length === 0) {
        found.push(
          diag(
            'ERR_SENSITIVE_LITERAL',
            `${at}/outputs/${name}/from/template`,
            `output ${JSON.stringify(name)} is sensitive, and a template naming no reference is a literal`,
          ),
        );
      }
    }

    // COMP-EP-010: a probe's password or token is a secret wherever it is
    // written, so a literal `value` supplying one is authored plaintext.
    const health = record(workloadOf(component)['health']);
    for (const probe of ['startup', 'readiness', 'liveness']) {
      for (const { pointer, origin, secret } of probeCredentials(record(record(health[probe])['http']))) {
        if (!secret || !('value' in origin)) continue;
        found.push(
          diag(
            'ERR_SENSITIVE_LITERAL',
            `${rel(componentPath)} /spec/workload/health/${probe}/http/${pointer}/value`,
            `a probe's ${pointer.split('/').pop()} is a secret, so it is read from a sensitive input and never written here`,
          ),
        );
      }
    }
  }

  const blueprint = context.documents.blueprint;
  if (blueprint?.value) {
    const parameters = record(specOf(blueprint)['parameters']);
    // One diagnostic per offending parameter, however many nodes bind it.
    const reported = new Set<string>();

    for (const binding of context.nodes) {
      if (binding.unreadable) continue;
      const inputs = inputsOf(binding.component);

      for (const [inputKey, rawBinding] of Object.entries(record(binding.node['bindings']))) {
        const input = inputs[inputKey];
        if (!isRecord(input) || input['sensitive'] !== true) continue;
        const supplier = record(rawBinding);

        if ('value' in supplier) {
          found.push(
            diag(
              'ERR_SENSITIVE_LITERAL',
              `${blueprint.label} /spec/nodes/${binding.name}/bindings/${inputKey}/value`,
              `input ${JSON.stringify(inputKey)} is sensitive, and a \`value\` binding carries a non-secret literal`,
            ),
          );
          continue;
        }

        // BP-BIND-012. A template supplying a sensitive input interpolates a
        // parameter or a sensitive node output; one that interpolates neither
        // holds only its text and public values, an authored literal.
        const reaching: string[] = [];
        if (typeof supplier['template'] === 'string') {
          const references = scanReferences(supplier['template']).references;
          const named = references.filter((reference) => reference.namespace === 'parameters').map((reference) => reference.path[0]!);
          const sensitiveOutput = references.some((reference) => {
            if (reference.namespace !== 'nodes' || reference.path[1] !== 'outputs') return false;
            const producer = context.nodes.find((candidate) => candidate.name === reference.path[0]);
            return record(outputsOf(producer?.component ?? null)[reference.path[2] ?? ''])['sensitive'] === true;
          });
          if (named.length === 0 && !sensitiveOutput) {
            found.push(
              diag(
                'ERR_SENSITIVE_LITERAL',
                `${blueprint.label} /spec/nodes/${binding.name}/bindings/${inputKey}/template`,
                `input ${JSON.stringify(inputKey)} is sensitive, and this template interpolates no parameter and no sensitive output`,
              ),
            );
          }
          reaching.push(...named);
        }
        if (typeof supplier['parameter'] === 'string') reaching.push(supplier['parameter']);

        // BP-BIND-012 and BP-PARAM-014. A parameter that reaches a sensitive
        // input offers neither a default nor options of its own.
        for (const named of reaching) {
          if (reported.has(named)) continue;
          const parameter = Object.hasOwn(parameters, named) ? parameters[named] : undefined;
          if (!isRecord(parameter)) continue;
          reported.add(named);

          if ('default' in parameter) {
            found.push(
              diag(
                'ERR_SENSITIVE_LITERAL',
                `${blueprint.label} /spec/parameters/${named}/default`,
                `parameter ${JSON.stringify(named)} supplies the sensitive input ${JSON.stringify(inputKey)}, so it offers no default of its own`,
              ),
            );
          }
          const options = record(parameter['ui'])['options'];
          if (Array.isArray(options)) {
            options.forEach((option, index) => {
              if (!isRecord(option) || !('value' in option)) return;
              found.push(
                diag(
                  'ERR_SENSITIVE_LITERAL',
                  `${blueprint.label} /spec/parameters/${named}/ui/options/${index}/value`,
                  `parameter ${JSON.stringify(named)} supplies the sensitive input ${JSON.stringify(inputKey)}, so it offers no options`,
                ),
              );
            });
          }
        }
      }
    }
  }

  return found;
}

/* ---------------------------------------------------------------- bindings */

/**
 * Blueprint spec §4.2 — BP-BIND-006 and BP-BIND-007.
 *
 * A binding says where one input's value comes from. That it names exactly one
 * supplier is structural (`BlueprintBinding`'s `oneOf`), so what is left here is
 * resolving the names: the input it fills, and — for a `{node, output}` binding
 * — the producer and its output, with the two schemas agreeing.
 *
 * Coverage by matching names does not exist: adding an unrelated node must not
 * change existing recipients, so every recipient is written down.
 */
export function checkBindings(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const parameters = record(specOf(blueprint)['parameters']);
  const byName = new Map(context.nodes.map((binding) => [binding.name, binding]));
  const found: Diagnostic[] = [];

  for (const consumer of context.nodes) {
    const consumerInputs = inputsOf(consumer.component);

    for (const [inputKey, rawBinding] of Object.entries(record(consumer.node['bindings']))) {
      const binding = record(rawBinding);
      const where = `${blueprint.label} /spec/nodes/${consumer.name}/bindings/${inputKey}`;

      const consumerInput = consumerInputs[inputKey];
      if (!consumer.unreadable && !isRecord(consumerInput)) {
        found.push(diag('ERR_UNKNOWN_INPUT', where, `${JSON.stringify(inputKey)} names no input of the component ${JSON.stringify(consumer.name)} deploys`));
        continue;
      }

      if (typeof binding['parameter'] === 'string') {
        const named = binding['parameter'];
        const parameter = Object.hasOwn(parameters, named) ? parameters[named] : undefined;
        if (!isRecord(parameter)) {
          found.push(diag('ERR_UNKNOWN_PARAMETER', `${where}/parameter`, `${JSON.stringify(named)} names no parameter this blueprint declares`));
          continue;
        }
        // Whether a connection parameter belongs on this input is a kind
        // question, and `checkConnectionBindings` asks it from both sides. An
        // import parameter bound to a connection input is that rule's, and
        // nothing more (BP-EXPORT-004).
        if (isRecord(consumerInput) && isConnectionInput(consumerInput)) continue;
        found.push(...checkImportBinding(binding, parameter, named, consumerInput, where));
        continue;
      }

      if (typeof binding['template'] === 'string') {
        found.push(...checkBindingTemplate(context, binding, consumerInput, parameters, `${where}/template`));
        continue;
      }

      if (typeof binding['node'] !== 'string') continue; // a literal `value`; nothing to resolve

      const producer = byName.get(binding['node']);
      if (!producer) {
        found.push(diag('ERR_UNKNOWN_NODE', `${where}/node`, `${JSON.stringify(binding['node'])} names no node in this blueprint`));
        continue;
      }
      if (producer.unreadable) continue; // its outputs were never readable

      // BP-CONNECTION-004. A binding naming a provided connection of the node's
      // component; whether it fits the input is `checkConnectionBindings`'s.
      if ('connection' in binding) {
        const provided = binding['connection'];
        if (typeof provided !== 'string' || !isRecord(providedConnectionsOf(producer.component)[provided])) {
          found.push(
            diag(
              'ERR_UNKNOWN_PROVIDED_CONNECTION',
              `${where}/connection`,
              `${JSON.stringify(provided)} names no provided connection of the component ${JSON.stringify(producer.name)} deploys`,
            ),
          );
        }
        continue;
      }

      const named = binding['output'];
      const output = typeof named === 'string' ? outputsOf(producer.component)[named] : undefined;
      if (!isRecord(output)) {
        found.push(
          diag('ERR_UNKNOWN_OUTPUT', `${where}/output`, `${JSON.stringify(named)} names no output of the component ${JSON.stringify(producer.name)} deploys`),
        );
        continue;
      }

      // A connection input declares no schema, so there is nothing to compare;
      // BP-CONNECTION-001 has already rejected a node binding onto one.
      if (!isRecord(consumerInput) || isConnectionInput(consumerInput)) continue;
      found.push(...checkTypeAgreement(record(output['schema']), record(consumerInput['schema']), `${where}/output`));
    }
  }

  return found;
}

/** A component's provided connections — component spec §6.5. */
const providedConnectionsOf = (component: Record<string, unknown> | null): Record<string, unknown> =>
  record(contractOf(component)['providedConnections']);

/** The facts an import parameter offers, and each one's type — blueprint spec §5.5, BP-EXPORT-004. */
const IMPORT_PROPERTIES: Record<string, 'string' | 'integer'> = {
  privateHostname: 'string',
  privatePort: 'integer',
  privateAddress: 'string',
};

/** A parameter whose `from` names an export: it has no single value, only facts (BP-EXPORT-004). */
const isImportParameter = (parameter: Record<string, unknown>): boolean => namespaceOfSource(parameter['from']) === 'exports';

/** A parameter whose `from` names a connection (blueprint spec §5.3). */
const isConnectionParameter = (parameter: Record<string, unknown>): boolean =>
  namespaceOfSource(parameter['from']) === 'connections';

/** Whether a value of `type` can be received by an input whose schema declares `to`. */
const receives = (to: unknown, type: 'string' | 'integer'): boolean => to === type || (type === 'integer' && to === 'number');

/**
 * Blueprint spec §5.5 — BP-EXPORT-004, for a `parameter` binding. An import
 * parameter is bound by one of its facts, named in `property`; a `property`
 * beside any other parameter names nothing; and the fact's type agrees with
 * the input it reaches.
 */
function checkImportBinding(
  binding: Record<string, unknown>,
  parameter: Record<string, unknown>,
  named: string,
  consumerInput: unknown,
  where: string,
): Diagnostic[] {
  const importing = isImportParameter(parameter);
  const property = binding['property'];
  if (importing && property === undefined) {
    return [diag('ERR_INVALID_IMPORT_BINDING', `${where}/parameter`, `${JSON.stringify(named)} imports an endpoint, so a binding names one of its facts in property`)];
  }
  if (!importing && property !== undefined) {
    return [diag('ERR_INVALID_IMPORT_BINDING', `${where}/property`, `${JSON.stringify(named)} is not an import parameter, so it has no facts to name`)];
  }
  if (importing && typeof property === 'string' && Object.hasOwn(IMPORT_PROPERTIES, property) && isRecord(consumerInput)) {
    const type = IMPORT_PROPERTIES[property]!;
    const to = record(consumerInput['schema'])['type'];
    if (!receives(to, type)) {
      return [diag('ERR_INCOMPATIBLE_TYPE', `${where}/property`, `${property} is ${type === 'integer' ? 'an integer' : 'a string'}, and the input takes ${JSON.stringify(to)}`)];
    }
  }
  return [];
}

/** The value types a template placeholder may name: a scalar's (BP-BIND-009). */
const SCALAR_TYPES = new Set(['string', 'number', 'integer', 'boolean']);

/** The characters RFC 3986 permits anywhere in a URI: unreserved, reserved and `%`. */
const URI_CHARACTERS = /^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]*$/;

/**
 * Blueprint spec §4.2.1 — BP-BIND-009 and BP-BIND-010, at the binding's
 * `template`. A template names deployment parameters, one fact of an import
 * parameter, and node outputs, each of a scalar's type, into an input that
 * takes a string. A `URL` template is an absolute URI whose scheme is literal
 * text before its first placeholder, and whose literal text holds only
 * characters RFC 3986 does. A template naming a connection parameter is
 * BP-CONNECTION-001's, reported here because only here are its placeholders
 * read.
 */
function checkBindingTemplate(
  context: SemanticContext,
  binding: Record<string, unknown>,
  consumerInput: unknown,
  parameters: Record<string, unknown>,
  where: string,
): Diagnostic[] {
  const template = binding['template'] as string;
  const found: Diagnostic[] = [];
  const byName = new Map(context.nodes.map((node) => [node.name, node]));

  const { references, malformed } = scanReferences(template);
  for (const raw of malformed) found.push(diag('ERR_MALFORMED_PLACEHOLDER', where, `${JSON.stringify(raw)} begins no well-formed placeholder`));

  for (const reference of references) {
    const { raw, namespace, path: segments } = reference;
    if (!RESERVED_NAMESPACES.has(namespace)) {
      found.push(diag('ERR_UNKNOWN_PLACEHOLDER_NAMESPACE', where, `${raw} names a namespace core reserves none of`));
      continue;
    }

    if (namespace === 'parameters') {
      const named = segments[0]!;
      const parameter = Object.hasOwn(parameters, named) ? parameters[named] : undefined;
      if (!isRecord(parameter) || segments.length > 2) {
        found.push(diag('ERR_UNKNOWN_PARAMETER', where, `${raw} names no parameter this blueprint declares`));
        continue;
      }
      if (isConnectionParameter(parameter)) {
        found.push(diag('ERR_INVALID_CONNECTION_BINDING', where, `${raw} names a connection, which is not a value a template can write`));
        continue;
      }
      const property = segments[1];
      if (isImportParameter(parameter)) {
        if (property === undefined) {
          found.push(diag('ERR_INVALID_IMPORT_BINDING', where, `${raw} names an import parameter, which has no single value; name one of its facts`));
        } else if (!Object.hasOwn(IMPORT_PROPERTIES, property)) {
          found.push(diag('ERR_INVALID_IMPORT_BINDING', where, `${raw} names ${JSON.stringify(property)}, which is not a fact an import offers`));
        }
      } else if (property !== undefined) {
        found.push(diag('ERR_INVALID_IMPORT_BINDING', where, `${raw} names a property of a parameter that is not an import`));
      }
      continue;
    }

    if (namespace === 'nodes') {
      const producer = byName.get(segments[0]!);
      if (!producer) {
        found.push(diag('ERR_UNKNOWN_NODE', where, `${raw} names no node in this blueprint`));
        continue;
      }
      if (segments.length !== 3 || segments[1] !== 'outputs') {
        found.push(diag('ERR_UNKNOWN_OUTPUT', where, `${raw} is not nodes.<node>.outputs.<output>`));
        continue;
      }
      if (producer.unreadable) continue;
      const output = outputsOf(producer.component)[segments[2]!];
      if (!isRecord(output)) {
        found.push(diag('ERR_UNKNOWN_OUTPUT', where, `${raw} names no output of the component ${JSON.stringify(producer.name)} deploys`));
        continue;
      }
      const type = record(output['schema'])['type'];
      if (!SCALAR_TYPES.has(String(type))) {
        found.push(diag('ERR_INCOMPATIBLE_TYPE', where, `${raw} is ${JSON.stringify(type)}, and a template writes only a scalar`));
      }
      continue;
    }

    found.push(diag('ERR_NAMESPACE_NOT_PERMITTED', where, `${raw}: a template names parameters and nodes, never ${namespace}`));
  }

  // A template produces a string. A connection input is BP-CONNECTION-001's.
  if (isRecord(consumerInput) && !isConnectionInput(consumerInput)) {
    const to = record(consumerInput['schema'])['type'];
    if (to !== 'string') found.push(diag('ERR_INCOMPATIBLE_TYPE', where, `a template composes a string, and the input takes ${JSON.stringify(to)}`));
  }

  if (binding['format'] === 'URL') {
    const first = template.indexOf('${{');
    const prefix = first === -1 ? template : template.slice(0, first);
    const literal = template.replace(/\$\{\{[^}]*\}\}/g, '');
    if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(prefix)) {
      found.push(diag('ERR_INVALID_TEMPLATE', where, 'a URL template begins with its scheme, written as literal text before any placeholder'));
    } else if (!URI_CHARACTERS.test(literal)) {
      found.push(diag('ERR_INVALID_TEMPLATE', where, 'the literal text of a URL template holds a character RFC 3986 does not'));
    }
  }

  return found;
}

/**
 * Blueprint spec §4.2 — BP-BIND-002. The value-dependency graph is acyclic.
 *
 * A vertex is one node's input or output. A `{node, output}` binding makes the
 * consumer's input depend on the producer's output, and an output whose `from`
 * is `{input}` depends on that input. Endpoint and template outputs depend on
 * allocated addresses rather than on values, so a discovery loop — two nodes
 * reading each other's addresses — adds no edge and is permitted.
 */
export function checkValueCycles(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const edges = new Map<string, string[]>();
  const edge = (from: string, to: string) => edges.set(from, [...(edges.get(from) ?? []), to]);

  for (const node of context.nodes) {
    for (const [outputName, output] of Object.entries(outputsOf(node.component))) {
      const input = record(record(output)['from'])['input'];
      if (typeof input === 'string') edge(`${node.name}.outputs.${outputName}`, `${node.name}.inputs.${input}`);
    }
    for (const [inputKey, rawBinding] of Object.entries(record(node.node['bindings']))) {
      const binding = record(rawBinding);
      const consumer = `${node.name}.inputs.${inputKey}`;
      if (typeof binding['node'] === 'string' && typeof binding['output'] === 'string') {
        edge(consumer, `${binding['node']}.outputs.${binding['output']}`);
      }
      // BP-CONNECTION-004: an input bound to a provided connection depends on
      // each output it maps.
      if (typeof binding['node'] === 'string' && typeof binding['connection'] === 'string') {
        const producer = context.nodes.find((candidate) => candidate.name === binding['node']);
        const members = record(record(providedConnectionsOf(producer?.component ?? null)[binding['connection']])['members']);
        for (const output of Object.values(members)) {
          if (typeof output === 'string') edge(consumer, `${binding['node']}.outputs.${output}`);
        }
      }
      // BP-BIND-009: each node output a template names is a value dependency.
      if (typeof binding['template'] === 'string') {
        for (const reference of scanReferences(binding['template']).references) {
          if (reference.namespace === 'nodes' && reference.path.length === 3 && reference.path[1] === 'outputs') {
            edge(consumer, `${reference.path[0]}.outputs.${reference.path[2]}`);
          }
        }
      }
    }
  }

  const loop = findCycle(edges);
  return loop ? [diag('ERR_VALUE_CYCLE', `${blueprint.label} /spec/nodes`, `values depend on themselves: ${loop.join(' → ')}`)] : [];
}

/**
 * BP-PARAM-008. The two ends of a wire agree on type, with one widening: an
 * integer is a number, so an integer producer satisfies a number consumer. The
 * reverse is not true, and nothing else widens — everything is a string by the
 * time it reaches a container, but *which* string is a decision each language's
 * formatter makes differently.
 */
function checkTypeAgreement(producer: Record<string, unknown>, consumer: Record<string, unknown>, where: string): Diagnostic[] {
  const from = producer['type'];
  const to = consumer['type'];
  if (from === to) return [];
  if (from === 'integer' && to === 'number') return [];

  return [diag('ERR_INCOMPATIBLE_TYPE', where, `output type ${JSON.stringify(from)} does not satisfy input type ${JSON.stringify(to)}`)];
}

/* ------------------------------------------------------------- start order */

/** Whether a component is a `JOB` its schedule starts, rather than a rollout. */
const isScheduledJob = (component: Record<string, unknown> | null): boolean =>
  categoryOf(component) === 'JOB' && isRecord(workloadOf(component)['schedule']);

/**
 * Blueprint spec §4.6 — BP-ORDER-002 and BP-ORDER-003. Each `startAfter` entry
 * names a node of the blueprint its condition fits — `READY` a `SERVICE` or a
 * `WORKER`, `SUCCEEDED` a `JOB` without `schedule` — and only a node a rollout
 * starts may wait, so neither an `EXTERNAL` node nor a scheduled `JOB` carries
 * one. The start graph is acyclic, a node naming itself included. Whatever
 * reads a component is deferred while it is unavailable (BP-REF-002).
 */
export function checkStartOrder(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const byName = new Map(context.nodes.map((binding) => [binding.name, binding]));
  const found: Diagnostic[] = [];
  const edges = new Map<string, string[]>();

  for (const waiter of context.nodes) {
    const startAfter = waiter.node['startAfter'];
    if (!Array.isArray(startAfter)) continue;
    const at = `${blueprint.label} /spec/nodes/${waiter.name}/startAfter`;

    if (!waiter.unreadable && (runsNothing(waiter.component) || isScheduledJob(waiter.component))) {
      found.push(
        diag(
          'ERR_INVALID_START_ORDER',
          at,
          runsNothing(waiter.component) ? 'an EXTERNAL node runs nothing, so it has no start to order' : 'a scheduled JOB is started by its schedule, never by a rollout',
        ),
      );
    }

    startAfter.forEach((rawEntry, index) => {
      const entry = record(rawEntry);
      const named = entry['node'];
      if (typeof named !== 'string') return; // structural
      const target = byName.get(named);
      if (!target) {
        found.push(diag('ERR_UNKNOWN_NODE', `${at}/${index}/node`, `${JSON.stringify(named)} names no node in this blueprint`));
        return;
      }
      edges.set(waiter.name, [...(edges.get(waiter.name) ?? []), named]);
      if (target.unreadable) return;

      const condition = entry['condition'];
      const category = categoryOf(target.component);
      const fits =
        condition === 'READY'
          ? category === 'SERVICE' || category === 'WORKER'
          : condition === 'SUCCEEDED'
            ? category === 'JOB' && !isScheduledJob(target.component)
            : true; // structural
      if (!fits) {
        found.push(
          diag(
            'ERR_INVALID_START_ORDER',
            `${at}/${index}/condition`,
            `${String(condition)} does not fit node ${JSON.stringify(named)}, a ${isScheduledJob(target.component) ? 'scheduled JOB' : category}`,
          ),
        );
      }
    });
  }

  const loop = findCycle(edges);
  if (loop) found.push(diag('ERR_START_CYCLE', `${blueprint.label} /spec/nodes`, `nodes wait for themselves: ${loop.join(' → ')}`));
  return found;
}

/** A cycle in a directed graph, as the vertices around it, or null. Iterative, so a long chain cannot exhaust the stack. */
function findCycle(edges: ReadonlyMap<string, readonly string[]>): string[] | null {
  const state = new Map<string, 'open' | 'done'>();
  for (const start of edges.keys()) {
    if (state.has(start)) continue;
    const stack: { vertex: string; next: number }[] = [{ vertex: start, next: 0 }];
    state.set(start, 'open');
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const successors = edges.get(top.vertex) ?? [];
      if (top.next >= successors.length) {
        state.set(top.vertex, 'done');
        stack.pop();
        continue;
      }
      const successor = successors[top.next++]!;
      const seen = state.get(successor);
      if (seen === 'open') {
        return [...stack.slice(stack.findIndex((frame) => frame.vertex === successor)).map((frame) => frame.vertex), successor];
      }
      if (seen === undefined) {
        state.set(successor, 'open');
        stack.push({ vertex: successor, next: 0 });
      }
    }
  }
  return null;
}

/* ------------------------------------------------------------- connections */


/**
 * Blueprint spec §5.3 — BP-CONNECTION-001, as ADR 0033 restated it: a kind rule
 * over ordinary bindings rather than a second binding map.
 *
 * A connection input is bound only by a `parameter` binding naming a connection
 * parameter, and a connection parameter binds only connection inputs. One rule
 * read from both sides. A value in a connection's place is an address from one
 * provider beside a key from another; a connection in a value's place is a
 * bundle where one string was promised.
 *
 * What this rule leaves to others: a binding naming no parameter at all is
 * `ERR_UNKNOWN_PARAMETER` and nothing else (BP-BIND-007), and a connection
 * input left unbound is `ERR_UNSATISFIED_REQUIRED_INPUT` (BP-PARAM-003),
 * because a connection input is always required.
 */
export function checkConnectionBindings(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const parameters = record(specOf(blueprint)['parameters']);
  const found: Diagnostic[] = [];

  for (const binding of context.nodes) {
    // Which inputs are connections is exactly what an unreadable component
    // hides, and guessing "not a connection" would reject a valid document.
    if (binding.unreadable) continue;
    const inputs = inputsOf(binding.component);

    for (const [inputKey, rawBinding] of Object.entries(record(binding.node['bindings']))) {
      const input = inputs[inputKey];
      if (!isRecord(input)) continue; // ERR_UNKNOWN_INPUT — checkBindings reports it
      const where = `${blueprint.label} /spec/nodes/${binding.name}/bindings/${inputKey}`;
      const wantsConnection = isConnectionInput(input);

      const supplier = record(rawBinding);
      const named = supplier['parameter'];

      // BP-CONNECTION-004. A `node` binding naming a provided connection is the
      // one other way to fill a connection input, and only a connection input.
      if (typeof supplier['node'] === 'string' && 'connection' in supplier) {
        if (!wantsConnection) {
          found.push(diag('ERR_INVALID_CONNECTION_BINDING', where, `input ${JSON.stringify(inputKey)} takes a value, and a provided connection is a connection`));
          continue;
        }
        const producer = context.nodes.find((candidate) => candidate.name === supplier['node']);
        if (!producer || producer.unreadable) continue;
        const provided = providedConnectionsOf(producer.component)[String(supplier['connection'])];
        if (!isRecord(provided)) continue; // ERR_UNKNOWN_PROVIDED_CONNECTION — checkBindings reports it
        const offered = record(provided['connection']);
        const wanted = record(input['connection']);
        const capabilities = Array.isArray(offered['capabilities']) ? offered['capabilities'] : [];
        const missing = (Array.isArray(wanted['capabilities']) ? wanted['capabilities'] : []).filter((one) => !capabilities.includes(one));
        if (offered['protocol'] !== wanted['protocol'] || missing.length > 0) {
          found.push(
            diag(
              'ERR_INVALID_CONNECTION_BINDING',
              `${where}/connection`,
              offered['protocol'] !== wanted['protocol']
                ? `the provided connection speaks ${String(offered['protocol'])}, and input ${JSON.stringify(inputKey)} takes ${String(wanted['protocol'])}`
                : `the provided connection does not declare ${missing.join(', ')}, which input ${JSON.stringify(inputKey)} requires`,
            ),
          );
        }
        continue;
      }

      if (typeof named !== 'string') {
        // A `value`, `template` or `node`-and-`output` binding. None of them
        // carries a connection, so any of them onto a connection input is the
        // error.
        if (wantsConnection) {
          found.push(
            diag(
              'ERR_INVALID_CONNECTION_BINDING',
              where,
              `input ${JSON.stringify(inputKey)} takes a connection, and only a connection parameter or a provided connection supplies one`,
            ),
          );
        }
        continue;
      }

      const parameter = parameters[named];
      if (!isRecord(parameter)) continue; // ERR_UNKNOWN_PARAMETER, and nothing else
      if (wantsConnection === (namespaceOfSource(parameter['from']) === 'connections')) continue;

      found.push(
        diag(
          'ERR_INVALID_CONNECTION_BINDING',
          `${where}/parameter`,
          wantsConnection
            ? `parameter ${JSON.stringify(named)} names no connection, and input ${JSON.stringify(inputKey)} takes one`
            : `parameter ${JSON.stringify(named)} names a connection, and input ${JSON.stringify(inputKey)} takes a value`,
        ),
      );
    }
  }

  return found;
}



/* -------------------------------------------------------------- parameters */

/**
 * One input a parameter supplies, on the node whose binding names it, and how:
 * a `parameter` binding, or a template naming it (BP-BIND-009).
 */
type Bound = { node: string; input: Record<string, unknown>; via: 'parameter' | 'template' };

/**
 * The namespace a parameter's `from` names, or null where it names nothing
 * usable. Used to tell a connection or an import parameter from every other
 * kind.
 */
function namespaceOfSource(from: unknown): string | null {
  if (typeof from !== 'string') return null;
  const { references, malformed } = scanReferences(from);
  if (malformed.length > 0 || references.length !== 1) return null;
  return references[0]!.raw.trim() === from.trim() ? references[0]!.namespace : null;
}

/** Every input each parameter reaches, through a `parameter` binding or a template, keyed by parameter name. */
function boundByParameter(context: SemanticContext): Map<string, Bound[]> {
  const bound = new Map<string, Bound[]>();
  const add = (named: string, one: Bound) => bound.set(named, [...(bound.get(named) ?? []), one]);

  for (const binding of context.nodes) {
    if (binding.unreadable) continue;
    const inputs = inputsOf(binding.component);

    for (const [inputKey, rawBinding] of Object.entries(record(binding.node['bindings']))) {
      const input = inputs[inputKey];
      if (!isRecord(input)) continue;
      const supplier = record(rawBinding);
      if (typeof supplier['parameter'] === 'string') add(supplier['parameter'], { node: binding.name, input, via: 'parameter' });
      if (typeof supplier['template'] === 'string') {
        const named = new Set(
          scanReferences(supplier['template']).references.filter((reference) => reference.namespace === 'parameters').map((reference) => reference.path[0]!),
        );
        for (const one of named) add(one, { node: binding.name, input, via: 'template' });
      }
    }
  }

  return bound;
}

/** Parameters an exposure's `apiKey` names: each is used without a binding (BP-ACCESS-016). */
function apiKeyParameters(context: SemanticContext): Set<string> {
  const named = new Set<string>();
  for (const binding of context.nodes) {
    for (const exposure of Object.values(record(binding.node['exposure']))) {
      const parameter = record(record(exposure)['apiKey'])['parameter'];
      if (typeof parameter === 'string') named.add(parameter);
    }
  }
  return named;
}

/**
 * Blueprint spec §5 — the parameters, and the deploy form derived from them.
 *
 * Nothing binds by name any more. A parameter reaches an input because some
 * node's `bindings` says so, which is what makes adding an unrelated node safe.
 * So the rules invert: a parameter is reachable iff something names it, and a
 * required input is supplied iff something binds it.
 *
 * BP-PARAM-001..003 and BP-UI-003.
 */
export function checkParameters(context: SemanticContext): Diagnostic[] {
  const blueprint = context.documents.blueprint;
  if (!blueprint?.value) return [];

  const parameters = record(specOf(blueprint)['parameters']);
  const bound = boundByParameter(context);
  const keys = apiKeyParameters(context);
  const found: Diagnostic[] = [];
  const hashedSources = new Set(
    Object.values(parameters)
      .map((one) => record(record(one)['hash'])['parameter'])
      .filter((named): named is string => typeof named === 'string'),
  );

  for (const [key, rawParameter] of Object.entries(parameters)) {
    const parameter = record(rawParameter);
    const at = `${blueprint.label} /spec/parameters/${key}`;
    const supplies = bound.get(key) ?? [];

    found.push(...checkHashedParameter(parameter, parameters, at));

    // BP-PARAM-001. Asking a deploying user for a value nothing reads is a field
    // that cannot do anything, and it is silent — which is why it is an error.
    // The one exception is a generated parameter with `ui` that a hash names:
    // the deployer reads it through disclosure, and only its hash is bound.
    if (supplies.length === 0 && 'generator' in parameter && 'ui' in parameter && hashedSources.has(key)) {
      continue;
    }
    // BP-ACCESS-016: a parameter an `apiKey` names is used, and needs no binding.
    if (supplies.length === 0 && keys.has(key)) continue;
    if (supplies.length === 0) {
      const everyNodeReadable = context.nodes.every((binding) => !binding.unreadable);
      if (everyNodeReadable) {
        found.push(diag('ERR_UNBOUND_PARAMETER', at, 'no node binds this parameter, so nothing ever reads the value it asks for'));
      }
      continue;
    }

    // BP-PARAM-002. Two inputs sharing one parameter share one value, so the
    // parameter's value schema is their intersection, and only an empty one is
    // an error. Inputs that all declare one schema are not compared. A
    // connection input declares no schema, an import parameter has no single
    // value (BP-EXPORT-004 checks each fact instead), and a template adds no
    // value schema to the parameters it names.
    const values = supplies.filter((one) => !isConnectionInput(one.input));
    const intersected = isImportParameter(parameter) ? [] : values.filter((one) => one.via === 'parameter');
    const schemas = intersected.map((one) => record(one.input['schema']));
    if (schemas.length > 1 && schemas.some((schema) => !sameSchema(schema, schemas[0]!))) {
      const conflict =
        intersectionConflict(schemas) ?? (isRecord(parameter['generator']) ? generatorConflict(parameter['generator'], schemas) : null);
      if (conflict) {
        found.push(
          diag(
            'ERR_CONFLICTING_INPUT_SCHEMA',
            at,
            `no value satisfies every input this parameter binds (${intersected.map((one) => one.node).join(', ')}): ${conflict} cannot hold together`,
          ),
        );
      }
    }

    // BP-PARAM-004 asks nothing of the receiving input. A generated value is
    // sensitive whatever it is bound to, because sensitivity is the union of the
    // receiving contracts and the supplied value (BP-PARAM-002), so an input not
    // marked sensitive is not an error here.

    // BP-UI-005. A submitted parameter the deploy form never offers, and that
    // has no default, cannot reach a required input through a form deployment.
    const offered = ['generator', 'hash', 'from', 'ui', 'default'].some((origin) => origin in parameter);
    if (!offered && values.some((one) => isRequired(one.input))) {
      found.push(
        diag(
          'ERR_PARAMETER_NOT_OFFERED',
          at,
          'the deploy form never offers this parameter and it has no default, yet it is bound to a required input',
        ),
      );
    }

    found.push(...checkParameterOrigin(parameter, at));
    found.push(...checkEnumLabels(parameter, intersected, at));
  }

  // BP-PARAM-003. A required input with no binding and no default has no value
  // and no way to acquire one.
  for (const binding of context.nodes) {
    if (binding.unreadable) continue;
    const declared = record(binding.node['bindings']);

    for (const [inputKey, rawInput] of Object.entries(inputsOf(binding.component))) {
      const input = record(rawInput);
      if (!isRequired(input)) continue;
      if ('default' in input) continue;
      if (isRecord(declared[inputKey])) continue;
      // A connection input reaches here as required-with-no-default, which is
      // the rule: it is always required, so one left unbound is this code.

      found.push(
        diag(
          'ERR_UNSATISFIED_REQUIRED_INPUT',
          `${blueprint.label} /spec/nodes/${binding.name}`,
          `required input ${JSON.stringify(inputKey)} is bound to nothing and declares no default`,
        ),
      );
    }
  }

  return found;
}

/**
 * The length of the string a generator produces, before any hash reads it
 * (BP-PARAM-004): `byteLength` defaults to 32 and `encoding` to HEX; BASE64 is
 * padded and BASE64URL is not.
 */
function generatedLength(generator: Record<string, unknown>): number {
  const bytes = typeof generator['byteLength'] === 'number' ? generator['byteLength'] : 32;
  switch (generator['encoding']) {
    case 'BASE64':
      return 4 * Math.ceil(bytes / 3);
    case 'BASE64URL':
      return Math.ceil((bytes * 4) / 3);
    default:
      return 2 * bytes;
  }
}

/**
 * Blueprint spec §5.2 — BP-PARAM-012. A hash names a generated parameter of
 * the same blueprint, and bcrypt, which reads at most 72 bytes, a source short
 * enough that none of it is ignored. A receiver whose schema is not a string is
 * ERR_VALUE_CONSTRAINT, which this suite leaves to the platform.
 */
function checkHashedParameter(parameter: Record<string, unknown>, parameters: Record<string, unknown>, at: string): Diagnostic[] {
  const hash = parameter['hash'];
  if (!isRecord(hash)) return [];

  const named = hash['parameter'];
  if (typeof named !== 'string') return [];
  const source = Object.hasOwn(parameters, named) ? parameters[named] : undefined;
  if (!isRecord(source)) {
    return [diag('ERR_UNKNOWN_PARAMETER', `${at}/hash/parameter`, `${JSON.stringify(named)} names no parameter this blueprint declares`)];
  }
  if (!isRecord(source['generator'])) {
    return [
      diag(
        'ERR_INVALID_HASHED_PARAMETER',
        `${at}/hash/parameter`,
        `${JSON.stringify(named)} is not generated, and a hash is made only from a value the platform generates`,
      ),
    ];
  }
  const length = generatedLength(source['generator']);
  if (hash['algorithm'] === 'BCRYPT' && length > 72) {
    return [
      diag(
        'ERR_INVALID_HASHED_PARAMETER',
        `${at}/hash/algorithm`,
        `${JSON.stringify(named)} generates ${length} characters, and bcrypt ignores everything past 72`,
      ),
    ];
  }
  return [];
}

/**
 * Blueprint spec §5.2 — BP-PLACEHOLDER-001. A parameter's `from` is exactly one whole
 * reference, in `variables`, `deployment`, `connections` or `exports`, and an
 * export is named by one DNS label (BP-EXPORT-003).
 *
 * "Whole" is the load-bearing word: a `from` that interpolates a reference into
 * surrounding text, or names two, is not a reference to one entry, and there is
 * nothing for the platform to look up.
 */
function checkParameterOrigin(parameter: Record<string, unknown>, at: string): Diagnostic[] {
  const from = parameter['from'];
  if (typeof from !== 'string') return [];

  const where = `${at}/from`;
  const { references, malformed } = scanReferences(from);

  if (malformed.length > 0) {
    return [diag('ERR_MALFORMED_PLACEHOLDER', where, `${JSON.stringify(malformed[0])} begins no well-formed placeholder`)];
  }
  if (references.length !== 1 || references[0]!.raw.trim() !== from.trim()) {
    return [diag('ERR_INVALID_PARAMETER_ORIGIN', where, 'a parameter origin is exactly one whole placeholder, with no surrounding text')];
  }

  const { namespace } = references[0]!;
  if (!RESERVED_NAMESPACES.has(namespace)) {
    return [diag('ERR_UNKNOWN_PLACEHOLDER_NAMESPACE', where, `${JSON.stringify(namespace)} names a namespace core reserves none of`)];
  }
  if (!PARAMETER_ORIGIN_NAMESPACES.has(namespace)) {
    return [
      diag(
        'ERR_NAMESPACE_NOT_PERMITTED',
        where,
        `a parameter takes a value from variables, deployment, connections or exports, and this names ${JSON.stringify(namespace)}`,
      ),
    ];
  }

  // BP-EXPORT-003. An export is named by one DNS label, the export name.
  if (namespace === 'exports') {
    const segments = references[0]!.path;
    if (segments.length !== 1 || !DNS_LABEL.test(segments[0]!)) {
      return [diag('ERR_INVALID_EXPORT_PATH', where, `exports.${segments.join('.')} is not one export name in the DNS-label grammar`)];
    }
  }

  // BP-PARAM-011. The namespace defines exactly three facts about the creator.
  const path = references[0]!.path.join('.');
  if (namespace === 'deployment' && !DEPLOYMENT_FACTS.has(path)) {
    return [
      diag(
        'ERR_UNKNOWN_DEPLOYMENT_FACT',
        where,
        `deployment.${path} is not a fact the platform keeps; only creator.identity, creator.email and creator.name are`,
      ),
    ];
  }
  return [];
}

/** BP-UI-003. A label for a choice that is not on offer labels nothing. */
function checkEnumLabels(parameter: Record<string, unknown>, supplies: Bound[], at: string): Diagnostic[] {
  const labels = record(record(parameter['ui'])['enumLabels']);
  if (Object.keys(labels).length === 0) return [];

  const members = new Set<string>();
  for (const one of supplies) {
    const schema = record(one.input['schema']);
    // A list offers its members through the item schema, not the array's.
    const source = Array.isArray(schema['enum']) ? schema['enum'] : record(schema['items'])['enum'];
    // Members may be integers or booleans; the label key is always a string.
    if (Array.isArray(source)) for (const member of source) members.add(String(member));
  }
  if (members.size === 0) return [];

  return Object.keys(labels)
    .filter((key) => !members.has(key))
    .map((key) => diag('ERR_UNKNOWN_ENUM_MEMBER', `${at}/ui/enumLabels/${key}`, `${JSON.stringify(key)} names no member of the enum this parameter supplies`));
}

/* -------------------------------------------------------------- references */

type Reference = { raw: string; namespace: string; path: string[] };

/**
 * Core v2 §5.2: a segment is a DNS-label-shaped name, so a node name such as
 * `bootstrap-owner` is addressable. Every v1 segment still matches.
 */
const SEGMENT = /^(?:[a-z]|[a-z][a-zA-Z0-9-]*[a-zA-Z0-9])$/;

/**
 * Core spec §5.2. A reference is `${{`, optional whitespace, a namespace, one or
 * more `.`-separated segments, optional whitespace, `}}`. `$${{` is the only
 * escape and is a single four-character token, not per-`$` doubling.
 *
 * A resolved value is never scanned again, so there is no chain, no cycle and no
 * depth to bound — one left-to-right pass decides the whole string.
 */
export function scanReferences(value: string): { references: Reference[]; malformed: string[] } {
  const references: Reference[] = [];
  const malformed: string[] = [];

  let i = 0;
  while (i < value.length) {
    if (value.startsWith('$${{', i)) {
      i += 4; // a literal `${{`
      continue;
    }
    if (!value.startsWith('${{', i)) {
      i += 1;
      continue;
    }

    const close = value.indexOf('}}', i + 3);
    if (close === -1) {
      malformed.push(value.slice(i));
      break;
    }

    const raw = value.slice(i, close + 2);
    const segments = value.slice(i + 3, close).trim().split('.');
    i = close + 2;

    if (segments.length < 2 || !segments.every((segment) => SEGMENT.test(segment))) {
      malformed.push(raw);
      continue;
    }
    references.push({ raw, namespace: segments[0]!, path: segments.slice(1) });
  }

  return { references, malformed };
}

/**
 * The defaults a component input carries when it declares neither — read out of
 * the vendored component bundle rather than restated here, so the place this
 * phase needs them cannot drift from what the spec publishes.
 *
 * This reads `$defs.ComponentInput`, not `$defs.ComponentValueSchema`. ADR 0028
 * moved `required`, `sensitive` and `default` out of the value schema and beside
 * it, and a value schema now publishes no default at all — so the previous
 * reader found its `$defs` entry, declined to throw, and returned a map of
 * nulls. The assertion below therefore names the two keys this module actually
 * consumes rather than merely checking the object exists: a drift alarm that
 * cannot tell an empty answer from a right one is not an alarm.
 */
export function inputDefaultsFrom(componentSchema: Record<string, unknown>): Record<string, unknown> {
  const defs = componentSchema['$defs'] as Record<string, Record<string, unknown>> | undefined;
  const properties = defs?.['ComponentInput']?.['properties'] as Record<string, Record<string, unknown>> | undefined;
  const missing = ['required', 'sensitive'].filter((key) => properties?.[key]?.['default'] === undefined);

  if (!properties || missing.length > 0) {
    throw new Error(
      `the component schema no longer publishes a default for $defs.ComponentInput.properties.{${missing.join(', ')}}; ` +
        'the spec has changed shape and this module needs updating',
    );
  }
  return Object.fromEntries(Object.entries(properties).map(([key, node]) => [key, node['default'] ?? null]));
}
