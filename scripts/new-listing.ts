/**
 * Start a new app: its folder, with the parts it needs already connected.
 *
 *   task listing:new -- my-app --image ghcr.io/example/my-app:1.2.3 --port 3000 --with postgres,redis
 *
 * It writes every file that `docs/item-format.md` describes, and marks what only a
 * person can write with `TODO`. `npm test` fails while one is left. The words
 * after each are what belongs there, so the file says what to do next.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import YAML from 'yaml';

import { COMPONENTS_DIR as COMPONENTS, SLUG_PATTERN } from '../tests/lib/catalog.ts';
import { APPS_DIR, COMPONENTS_DIR, ITEM_DIRS, PROJECT_DIR, rel } from '../tests/lib/paths.ts';
import { END, START } from './catalog-lists.ts';

type Wire = {
  /** The app's input, and the variable most apps read it from. */
  input: string;
  env: string;
  description: string;
  sensitive?: true;
  binding: Record<string, string>;
};

type Part = {
  /** The node that runs it, and why an app has one. */
  node: string;
  about: string;
  /** What it runs on and what it is given. None for the model connection, which runs nothing. */
  run?: { profile: string; sizeGiB: number };
  bindings: Record<string, Record<string, string>>;
  parameters: Record<string, unknown>;
  wires: Wire[];
};

const generated = (byteLength: number, ui?: { label: string; order: number }): unknown => ({
  generator: { byteLength, encoding: 'HEX' },
  ...(ui && { ui }),
});

const sql = (): Part => ({
  node: 'db',
  about: 'The database. TODO: what the app keeps here',
  run: { profile: 'general.economy.nano', sizeGiB: 10 },
  bindings: {
    postgresPassword: { parameter: 'databasePassword' },
    postgresUser: { value: 'app' },
    postgresDb: { value: 'app' },
  },
  parameters: { databasePassword: generated(24, { label: 'Database password', order: 1 }) },
  wires: [
    {
      input: 'databaseURL',
      env: 'DATABASE_URL',
      description: 'PostgreSQL connection URL, with the role and its password.',
      sensitive: true,
      binding: {
        template: 'postgresql://app:${{ parameters.databasePassword }}@${{ nodes.db.outputs.address }}/app',
        format: 'URL',
      },
    },
  ],
});

const cache = (password: string): Part => ({
  node: 'cache',
  about: 'The cache. TODO: what the app keeps here',
  run: { profile: 'general.economy.nano', sizeGiB: 5 },
  bindings: { [password]: { parameter: 'cachePassword' } },
  parameters: { cachePassword: generated(32) },
  wires: [
    {
      input: 'redisURL',
      env: 'REDIS_URL',
      description: 'Redis connection URL, with its password.',
      sensitive: true,
      binding: {
        template: 'redis://:${{ parameters.cachePassword }}@${{ nodes.cache.outputs.address }}/0',
        format: 'URL',
      },
    },
  ],
});

/** What `--with` takes: a component under `listings/components/`, or `llm`. */
export const PARTS: Readonly<Record<string, (slug: string) => Part>> = {
  postgres: sql,
  pgvector: sql,
  redis: () => cache('redisPassword'),
  valkey: () => cache('valkeyPassword'),
  seaweedfs: (slug) => ({
    node: 'blob',
    about: 'File storage that speaks S3. TODO: what the app keeps here',
    run: { profile: 'general.standard.nano', sizeGiB: 10 },
    bindings: {
      accessKeyID: { parameter: 'blobAccessKeyID' },
      secretAccessKey: { parameter: 'blobSecretAccessKey' },
      bucket: { value: slug },
    },
    parameters: { blobAccessKeyID: generated(16), blobSecretAccessKey: generated(32) },
    wires: [
      { input: 's3Endpoint', env: 'S3_ENDPOINT', description: 'Address of the S3 API.', binding: { node: 'blob', output: 'endpointURL' } },
      { input: 's3Region', env: 'S3_REGION', description: 'Region the S3 API expects.', binding: { node: 'blob', output: 'region' } },
      { input: 's3Bucket', env: 'S3_BUCKET', description: 'Bucket the app keeps its files in.', binding: { node: 'blob', output: 'bucket' } },
      { input: 's3AccessKeyID', env: 'S3_ACCESS_KEY_ID', description: 'Access key of the bucket.', binding: { node: 'blob', output: 'accessKeyID' } },
      {
        input: 's3SecretAccessKey',
        env: 'S3_SECRET_ACCESS_KEY',
        description: 'Secret of the access key.',
        sensitive: true,
        binding: { node: 'blob', output: 'secretAccessKey' },
      },
    ],
  }),
  'text-embeddings-inference': () => ({
    node: 'embeddings',
    about: 'The embedding model. TODO: what the app searches with it',
    run: { profile: 'general.standard.nano', sizeGiB: 5 },
    bindings: { apiKey: { parameter: 'embeddingsAPIKey' } },
    parameters: { embeddingsAPIKey: generated(32) },
    wires: [
      {
        input: 'embeddingsBaseURL',
        env: 'EMBEDDINGS_BASE_URL',
        description: 'Address of the embeddings API.',
        binding: { node: 'embeddings', output: 'baseURL' },
      },
      {
        input: 'embeddingsAPIKey',
        env: 'EMBEDDINGS_API_KEY',
        description: 'Key for the embeddings API.',
        sensitive: true,
        binding: { node: 'embeddings', output: 'apiKey' },
      },
      { input: 'embeddingsModel', env: 'EMBEDDINGS_MODEL', description: 'Embedding model to ask for.', binding: { node: 'embeddings', output: 'model' } },
    ],
  }),
  llm: () => ({
    node: 'llm',
    about: 'The language model that the person picks when they deploy',
    bindings: { llm: { parameter: 'llm' } },
    parameters: { llm: { from: '${{ connections.llm.default }}', ui: { label: 'Language model' } } },
    wires: [
      { input: 'llmBaseURL', env: 'OPENAI_BASE_URL', description: 'Address of the model API.', binding: { node: 'llm', output: 'baseURL' } },
      { input: 'llmAPIKey', env: 'OPENAI_API_KEY', description: 'Key for the model API.', sensitive: true, binding: { node: 'llm', output: 'apiKey' } },
      { input: 'llmModel', env: 'OPENAI_MODEL', description: 'Model to ask for.', binding: { node: 'llm', output: 'model' } },
    ],
  }),
};

const CONFIG = (slug: string): string => `specVersion: v2\nkind: PROJECT\nmetadata:\n  slug: ${slug}\nspec: {}\n`;

/** *value* as YAML, indented to sit *depth* levels down, with each reference in quotes. */
const yaml = (value: unknown, depth: number): string =>
  YAML.stringify(value, { lineWidth: 0 })
    .trimEnd()
    .split('\n')
    .map((line) => ' '.repeat(depth * 2) + line.replace(/^(\s*\w+: )(?!")(.*\$\{\{.*)$/, '$1"$2"'))
    .join('\n');

const LLM = `specVersion: v2
kind: COMPONENT
metadata:
  revision: 1
  description: >-
    The language model this app uses, from a connection the person picks when
    they deploy.
spec:
  type: EXTERNAL
  contract:
    inputs:
      llm:
        description: Language-model connection this node stands for.
        connection:
          # TODO: what the app asks of a model. Drop TOOL_CALLS if it calls no tools.
          protocol: OPENAI_CHAT_COMPLETIONS
          capabilities:
            - STREAMING
            - TOOL_CALLS
    outputs:
${yaml(
  {
    baseURL: {
      schema: { type: 'string' },
      presentationHint: 'ENDPOINT_URL',
      description: 'Address the app sends its requests to.',
      from: { input: 'llm', member: 'baseURL' },
    },
    apiKey: {
      schema: { type: 'string' },
      sensitive: true,
      description: 'Key the app sends with each request.',
      from: { input: 'llm', member: 'apiKey' },
    },
    model: {
      schema: { type: 'string' },
      description: 'Model the API answers with by default.',
      from: { input: 'llm', member: 'model' },
    },
  },
  3,
)}
`;

const partOf = (part: string, slug: string): Part => (PARTS[part] as (slug: string) => Part)(slug);

export type Options = { slug: string; name: string; image: string; port: number; parts: readonly string[] };

function component({ slug, name, image, port, parts }: Options): string {
  const wires = parts.flatMap((part) => partOf(part, slug).wires);
  const inputs = wires.map(
    ({ input, env, description, sensitive }) => `      ${input}:
        schema:
          type: string
${sensitive ? '        sensitive: true\n' : ''}        required: true
        target:
          # TODO: check that ${name} reads this variable.
          envVar: ${env}
        description: ${description}
`,
  );
  return `specVersion: v2
kind: COMPONENT
metadata:
  revision: 1
  description: >-
    TODO: one sentence on what this container runs.
spec:
  type: SERVICE
  workload:
    source:
      # TODO: why this version, and where its release is published.
      image: ${image}
    endpoints:
      primary:
        targetPort: ${port}
        protocol: HTTP
    # TODO: if ${name} keeps files on disk, add a volume here and its size in
    # blueprint.yaml (docs/item-format.md). If it keeps none, say so here.
    health:
      # TODO: the path that answers 200 only when ${name} can serve people, and how
      # long a first start takes. Startup may take 30 x 10 s here.
      startup:
        http:
          endpoint: primary
          path: /
        periodSeconds: 10
        failureThreshold: 30
      readiness:
        http:
          endpoint: primary
          path: /
  contract:
${inputs.length > 0 ? `    inputs:\n${inputs.join('')}` : ''}    outputs:
      publicURL:
        schema:
          type: string
        presentationHint: ENDPOINT_URL
        description: Public https URL this deployment answers at.
        from:
          endpoint: primary
          property: publicURL
`;
}

function blueprint({ slug, name, parts }: Options): string {
  const chosen = parts.map((part) => [part, partOf(part, slug)] as const);
  const nodes = chosen.map(
    ([part, { node, about, run, bindings }]) => `    ${node}:
      # ${about}.
      componentRef: ./components/${part}.yaml
${
  run
    ? `      compute:
        profile: ${run.profile}
      volumes:
        data:
          sizeGiB: ${run.sizeGiB}
`
    : ''
}      bindings:
${yaml(bindings, 4)}
`,
  );
  const waits = chosen.filter(([, { run }]) => run).map(([, { node }]) => ({ node, condition: 'READY' }));
  const bindings = Object.fromEntries(chosen.flatMap(([, part]) => part.wires).map(({ input, binding }) => [input, binding]));
  const parameters = Object.assign({}, ...chosen.map(([, part]) => part.parameters)) as object;
  return `specVersion: v2
kind: BLUEPRINT
metadata:
  slug: ${slug}
  revision: 1
  description: >-
    TODO: one sentence on what is deployed and how the parts connect.
spec:
  nodes:
${nodes.join('')}    web:
      componentRef: ./components/${slug}.yaml
${waits.length > 0 ? `      startAfter:\n${yaml(waits, 4)}\n` : ''}      compute:
        # TODO: the smallest machine that ${name} runs well on, and who says so.
        profile: general.standard.small
      exposure:
        primary:
          # Only people who can sign in to Musher reach it. docs/authoring.md says
          # what to choose when programs call it, or when it can take Musher's sign-in.
          visibility: PUBLIC
          access: RESTRICTED
          viewerIdentity: NONE
${parts.length > 0 ? `      bindings:\n${yaml(bindings, 4)}\n  parameters:\n${yaml(parameters, 2)}\n` : ''}`;
}

const listing = ({ slug, name }: Options): string => `specVersion: v2
kind: LISTING
metadata:
  slug: ${slug}
spec:
  # docs/listing-copy.md says how to write each of these.
  itemType: BLUEPRINT
  displayName: ${JSON.stringify(name)}
  summary: >-
    TODO: what it is and who it is for, in 120 to 160 characters
  overview: |
    ## What it is
    TODO: what ${name} does, and its licence. 150 words or more in the whole overview.

    ## When to use
    - TODO: a situation someone is in when they want this.

    ## What you get
    - TODO: the app, and how people reach it
    - TODO: the parts that come with it, and the storage

    ## Signing in
    TODO: who can open it, and which account they use.
  gettingStarted: |
    1. TODO: the first thing to do after it is deployed.
  # TODO: 3 to 8 questions people search for, each answered in its first words.
  faqs:
    - question: "TODO: How do I sign in to ${name} on Musher?"
      answer: TODO
    - question: "TODO: Where does ${name} keep its data?"
      answer: TODO
    - question: "TODO: What licence is ${name} under?"
      answer: TODO
  # TODO: at least two. One that Musher has too is \`- listingRef: <slug>\`.
  alternatives:
    - name: TODO
      url: TODO
    - name: TODO
      url: TODO
  # TODO: AGENTS, AUTOMATION, COMMUNICATION, DATABASES, DEVELOPER_TOOLS, MEDIA,
  # MODELS, OBSERVABILITY, PRODUCTIVITY or STORAGE.
  category: TODO
  # BETA once it has been deployed on Musher and used.
  lifecycleStage: EXPERIMENTAL
  # TODO: three to six, from tests/data/tags.txt.
  tags:
    - TODO
  # TODO: the project's own pages, and its licence as an SPDX id.
  homepageURL: TODO
  sourceRepositoryURL: TODO
  supportURL: TODO
  license: TODO
  icon: media/icon.png
  ogImage: media/og.png
`;

/** Every file of a new app, by its path in the item's `.musher/`. */
export function files(options: Options): Map<string, string> {
  const found = new Map([
    ['config.yaml', CONFIG(options.slug)],
    ['listing.yaml', listing(options)],
    ['blueprint.yaml', blueprint(options)],
    [`${COMPONENTS}/${options.slug}.yaml`, component(options)],
  ]);
  for (const part of options.parts) {
    const source = path.join(COMPONENTS_DIR, part, PROJECT_DIR, COMPONENTS, `${part}.yaml`);
    found.set(`${COMPONENTS}/${part}.yaml`, part === 'llm' ? LLM : fs.readFileSync(source, 'utf8'));
  }
  return found;
}

/** The README for engineers (docs/authoring.md). `task sync` writes its table. */
export const readme = ({ name, parts }: Options): string => `# ${name}

TODO: what this deploys, in a sentence or two.

## What runs

${START}
${END}

## How it fits together

- TODO: what each part does for the others.

## Why it is set up this way

- TODO: what differs from upstream's defaults, and why.
${
  parts.includes('llm')
    ? `
## Model access

TODO: how the app is given the person's language model.
`
    : ''
}
## Upgrading

- TODO: what has to move together, and what to back up first.
`;

/** What is wrong with *options*, or nothing. */
export function refuse({ slug, image, port, parts }: Options, itemDirs: readonly string[] = ITEM_DIRS): string | undefined {
  if (!SLUG_PATTERN.test(slug)) return `"${slug}" is no slug: lowercase letters, digits and dashes, starting with a letter`;
  const taken = itemDirs.map((dir) => path.join(dir, slug)).find((dir) => fs.existsSync(dir));
  if (taken !== undefined) return `${rel(taken)} is there already`;
  if (!/^[^\s:]+(:\d+\/[^\s:]+)?:[\w.-]+(@sha256:[0-9a-f]{64})?$/.test(image) || /:latest(@|$)/.test(image)) {
    return `--image needs one exact version, such as ghcr.io/example/${slug || 'my-app'}:1.2.3`;
  }
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return '--port needs the port the app listens on, from 1024 to 65535';
  const nodes = new Map<string, string>();
  for (const part of parts) {
    const node = PARTS[part]?.(slug).node;
    if (node === undefined) return `--with does not know "${part}": it takes ${Object.keys(PARTS).join(', ')}`;
    const other = nodes.get(node);
    if (other !== undefined) return other === part ? `--with names ${part} twice` : `--with takes one of ${other} and ${part}, not both`;
    nodes.set(node, part);
  }
  return undefined;
}

const USAGE = `usage: task listing:new -- <slug> --image <image>:<version> --port <port> [--with <part>,<part>] [--name "<name>"]

  --with   ${Object.keys(PARTS).join(', ')}
  --name   the name people see, made from the slug when left out`;

const titled = (slug: string): string => slug.replace(/(^|-)([a-z])/g, (_, dash: string, letter: string) => (dash && ' ') + letter.toUpperCase());

function main(args: string[]): void {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { name: { type: 'string' }, image: { type: 'string' }, port: { type: 'string' }, with: { type: 'string' } },
  });
  const [slug = ''] = positionals;
  if (positionals.length !== 1 || values.image === undefined || values.port === undefined) throw new Error(USAGE);
  const options: Options = {
    slug,
    name: values.name ?? titled(slug),
    image: values.image,
    port: Number(values.port),
    parts: (values.with ?? '').split(',').map((part) => part.trim()).filter(Boolean),
  };
  const refused = refuse(options);
  if (refused !== undefined) throw new Error(refused);

  const root = path.join(APPS_DIR, slug, PROJECT_DIR);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(APPS_DIR, slug, 'README.md'), readme(options));
  for (const [file, text] of files(options)) {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, text);
    console.log(`${rel(absolute)}: written`);
  }
  console.log(`
Next:
  1. Fill in each TODO:  grep -rn TODO ${rel(path.dirname(root))}
  2. Add ${rel(root)}/media/icon.png, and its lines in ICONS.md and NOTICE.
  3. Design its cover in ${rel(path.dirname(root))}/cover.yaml (docs/covers.md), and run \`task covers:build -- ${slug}\`.
  4. Run \`task og:build\`, then \`task test:item -- ${slug}\` until it passes.
  5. Run \`task sync\`, then \`task check\`, and open a pull request with this one item.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
