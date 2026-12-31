/**
 * Runs one item in local Docker, from its own documents.
 *
 * It stands in for the platform well enough to see each image start on the settings and the
 * volumes it is given: one container for each part, on one network, started in the blueprint's
 * order, each waited for by its own probe. It has no edge, so there is no sign-in and no TLS, and
 * a stub answers for the language model and the sign-in provider.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import YAML from 'yaml';

import { BLUEPRINT_FILE, COMPONENTS_DIR } from '../tests/lib/catalog.ts';

type Source = { endpoint?: string; property?: string; input?: string; member?: string; template?: string; value?: unknown };
type Input = { required?: boolean; default?: unknown; target?: { envVar?: string } };
type Probe = { exec?: { command: string[] } } & Partial<Record<'http' | 'tcp' | 'grpc', { endpoint: string; path?: string }>>;
export type Component = {
  type: string;
  contract?: { inputs?: Record<string, Input>; outputs?: Record<string, { from: Source }> };
  workload?: {
    source: { image: string };
    entrypoint?: string[];
    command?: string[];
    endpoints?: Record<string, { targetPort: number }>;
    volumes?: Record<string, { mountPath: string }>;
    files?: Record<string, { path: string; mode?: string; content?: { value?: string; template?: string } }>;
    health?: { startup?: Probe; readiness?: Probe };
  };
};
type Binding = { value?: unknown; parameter?: string; node?: string; output?: string; template?: string; from?: string };
export type Node = { bindings?: Record<string, Binding>; startAfter?: { node: string }[] };
type Parameter = {
  default?: unknown;
  from?: string;
  generator?: { byteLength: number; encoding: string };
  hash?: { parameter: string };
};
export type Plan = { parameters: Record<string, Parameter>; nodes: Record<string, Node & { component: Component }> };
export type Values = Record<string, unknown>;

/** The host name of the stub on the run's network, and what it answers for. */
const STUB = 'stub';
const STUB_URL = `http://${STUB}:9000`;
const MODEL: Readonly<Record<string, string>> = { baseURL: `${STUB_URL}/v1`, apiKey: 'sk-stub', model: 'stub/model' };
const DEPLOYMENT: Readonly<Record<string, string>> = {
  'deployment.creator.email': 'owner@example.com',
  'deployment.creator.name': 'Test Owner',
};
/** What a person has to type on the deploy form, by parameter: these have no default. */
const TYPED: Readonly<Record<string, string>> = { intelligenceAPIKey: 'sk-stub' };
/** What only the platform's edge can give an endpoint. */
const EDGE: Readonly<Record<string, string>> = {
  oidcIssuerURL: STUB_URL,
  oidcClientID: 'stub-client',
  oidcClientSecret: 'stub-secret',
  trustedProxyCIDRs: '172.16.0.0/12',
  viewerAssertionAudience: 'stub-client',
  viewerAssertionHeader: 'X-Stub-Assertion',
  viewerAssertionIssuer: STUB_URL,
  viewerAssertionKeysURL: `${STUB_URL}/jwks`,
  viewerEmailHeader: 'X-Stub-Email',
  viewerIdentityHeader: 'X-Stub-Identity',
};

const load = <T>(file: string): T => (YAML.parse(fs.readFileSync(file, 'utf8')) as { spec: T }).spec;

/** What the item under *root* (its `.musher/`) runs. A component on its own is one part, with its required inputs made up. */
export function planOf(root: string): Plan {
  const blueprint = path.join(root, BLUEPRINT_FILE);
  if (fs.existsSync(blueprint)) {
    const spec = load<{ parameters?: Record<string, Parameter>; nodes: Record<string, Node & { componentRef: string }> }>(blueprint);
    const nodes = Object.entries(spec.nodes).map(([name, node]) => [name, { ...node, component: load<Component>(path.join(root, node.componentRef)) }] as const);
    return { parameters: spec.parameters ?? {}, nodes: Object.fromEntries(nodes) };
  }
  const [file] = fs.readdirSync(path.join(root, COMPONENTS_DIR));
  const component = load<Component>(path.join(root, COMPONENTS_DIR, file as string));
  const required = Object.entries(component.contract?.inputs ?? {}).filter(([, input]) => input.required && input.default === undefined);
  return {
    parameters: Object.fromEntries(required.map(([name]) => [name, { generator: { byteLength: 24, encoding: 'HEX' } }])),
    nodes: { main: { component, bindings: Object.fromEntries(required.map(([name]) => [name, { parameter: name }])) } },
  };
}

function generated({ byteLength, encoding }: { byteLength: number; encoding: string }): string {
  return randomBytes(byteLength).toString(encoding === 'HEX' ? 'hex' : encoding === 'BASE64URL' ? 'base64url' : 'base64');
}

/** The value of each parameter: those in *kept* as they are, and the rest as a first deployment would get them. */
export function valuesFor(parameters: Plan['parameters'], kept: Values = {}, hash: (password: string) => string = bcrypt): Values {
  const values: Values = {};
  for (const [name, parameter] of Object.entries(parameters)) {
    if (name in kept) values[name] = kept[name];
    else if (parameter.generator) values[name] = generated(parameter.generator);
    else if (parameter.hash) values[name] = hash(String(values[parameter.hash.parameter]));
    else if (parameter.from) values[name] = DEPLOYMENT[parameter.from.replace(/^\$\{\{\s*|\s*\}\}$/g, '')];
    else if (parameter.default !== undefined) values[name] = parameter.default;
    else if (name in TYPED) values[name] = TYPED[name];
  }
  return values;
}

function propertyOf(plan: Plan, node: string, endpoint: string, property: string): string {
  const port = plan.nodes[node]?.component.workload?.endpoints?.[endpoint]?.targetPort;
  const known: Record<string, string> = {
    privateAddress: `${node}:${port}`,
    privateHostname: node,
    privatePort: `${port}`,
    publicURL: `http://${node}:${port}`,
    publicHostname: node,
    ...EDGE,
  };
  const value = known[property];
  if (value === undefined) throw new Error(`${node}: no stand-in for the property ${property}`);
  return value;
}

const filled = (text: string, answer: (expression: string) => unknown): string =>
  text.replace(/\$\{\{\s*(.+?)\s*\}\}/g, (_, expression: string) => String(answer(expression) ?? ''));

/** The environment of the part *name*, by the bindings of its blueprint. */
export function environmentOf(plan: Plan, name: string, values: Values): Record<string, string> {
  const answerFor = (node: string) => (expression: string): unknown => {
    const [root, first, third, last] = expression.split('.') as [string, string, string, string];
    if (root === 'parameters') return values[first];
    if (root === 'nodes') return outputOf(first, last);
    if (root === 'deployment') return DEPLOYMENT[expression];
    if (root === 'self') return propertyOf(plan, node, third, last);
    throw new Error(`${node}: no stand-in for \${{ ${expression} }}`);
  };
  const outputOf = (node: string, output: string): unknown => {
    const from = plan.nodes[node]?.component.contract?.outputs?.[output]?.from;
    if (from === undefined) throw new Error(`${node} has no output ${output}`);
    if (from.member !== undefined) return MODEL[from.member];
    if (from.input !== undefined) return inputOf(node, from.input);
    if (from.template !== undefined) return filled(from.template, answerFor(node));
    return from.endpoint === undefined ? from.value : propertyOf(plan, node, from.endpoint, from.property as string);
  };
  const inputOf = (node: string, input: string): unknown => {
    const { component, bindings = {} } = plan.nodes[node] as Plan['nodes'][string];
    const binding = bindings[input] ?? { value: component.contract?.inputs?.[input]?.default };
    if (binding.parameter !== undefined) return values[binding.parameter];
    if (binding.node !== undefined) return outputOf(binding.node, binding.output as string);
    const text = binding.template ?? binding.from ?? binding.value;
    return typeof text === 'string' ? filled(text, answerFor(node)) : text;
  };
  const environment: Record<string, string> = {};
  for (const [input, { target }] of Object.entries(plan.nodes[name]?.component.contract?.inputs ?? {})) {
    if (target?.envVar === undefined) continue;
    const value = inputOf(name, input);
    if (value !== undefined && value !== null) environment[target.envVar] = typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  return environment;
}

/** The parts in an order that starts each after those it waits for. */
export function startOrder(nodes: Record<string, Node>): string[] {
  const order: string[] = [];
  while (order.length < Object.keys(nodes).length) {
    const next = Object.entries(nodes).filter(
      ([name, { startAfter = [] }]) => !order.includes(name) && startAfter.every(({ node }) => order.includes(node)),
    );
    if (next.length === 0) throw new Error('startAfter goes round in a circle');
    order.push(...next.map(([name]) => name));
  }
  return order;
}

export type Result = { ok: boolean; out: string };
export function docker(args: readonly string[], input?: string): Result {
  const run = spawnSync('docker', args, { encoding: 'utf8', input, maxBuffer: 1 << 28 });
  return { ok: run.status === 0, out: `${run.stdout}${run.status === 0 ? '' : run.stderr}`.trim() };
}
function must(args: readonly string[], input?: string): string {
  const { ok, out } = docker(args, input);
  if (!ok) throw new Error(`docker ${args.slice(0, 3).join(' ')}: ${out.slice(-1500)}`);
  return out;
}

const bcrypt = (password: string): string => must(['run', '--rm', 'caddy:2-alpine', 'caddy', 'hash-password', '--plaintext', password]);

const SERVER = `require('node:http').createServer((request, response) => {
  const about = { issuer: '${STUB_URL}', authorization_endpoint: '${STUB_URL}/authorize', token_endpoint: '${STUB_URL}/token',
    userinfo_endpoint: '${STUB_URL}/userinfo', jwks_uri: '${STUB_URL}/jwks', response_types_supported: ['code'],
    subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'] };
  const choice = { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Hello from the stub.' } };
  const answers = { '/v1/models': { object: 'list', data: [{ id: '${MODEL.model}', object: 'model' }] }, '/jwks': { keys: [] },
    '/.well-known/openid-configuration': about, '/v1/chat/completions': { id: 'stub', object: 'chat.completion', model: '${MODEL.model}', choices: [choice] } };
  const answer = answers[request.url.split('?')[0]];
  console.log(request.method, request.url, request.headers.authorization ?? '-');
  response.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(answer ?? {}));
}).listen(9000)`;

/** One run of an item: its name marks every container, network and volume it makes. */
export class Run {
  readonly name: string;
  readonly #label: string;
  readonly #memory: string;
  readonly #seconds: number;
  constructor(name: string, memory = '3g', seconds = 600) {
    this.name = name;
    this.#label = `musher.upgrade-test=${name}`;
    this.#memory = memory;
    this.#seconds = seconds;
  }

  container = (node: string): string => `${this.name}-${node}`;
  containers = (): string[] => must(['ps', '-aq', '--filter', `label=${this.#label}`]).split('\n').filter(Boolean);
  volumes = (): string[] => must(['volume', 'ls', '-q', '--filter', `label=${this.#label}`]).split('\n').filter(Boolean);
  volume = (node: string, volume: string): string => `${this.name}-${node}-${volume}`;

  /** Remove the containers, and the volumes with them when *everything* goes. */
  stop(everything = false): void {
    const containers = this.containers();
    if (containers.length > 0) must(['rm', '-f', ...containers]);
    docker(['network', 'rm', this.name]);
    const volumes = everything ? this.volumes() : [];
    if (volumes.length > 0) must(['volume', 'rm', ...volumes]);
  }

  async start(plan: Plan, values: Values): Promise<void> {
    must(['network', 'create', '--label', this.#label, this.name]);
    const on = ['--network', this.name, '--label', this.#label];
    must(['run', '-d', '--name', this.container(STUB), '--network-alias', STUB, ...on, 'node:24-alpine', 'node', '-e', SERVER]);
    for (const name of startOrder(plan.nodes)) {
      const { component } = plan.nodes[name] as Plan['nodes'][string];
      const { workload } = component;
      if (workload === undefined) continue;
      const started = Date.now();
      // A command goes to the image's entrypoint, as with `docker run <image> <command>`.
      const [entrypoint, ...rest] = workload.entrypoint ?? [];
      const container = this.container(name);
      const volumes = Object.entries(workload.volumes ?? {}).flatMap(([volume, { mountPath }]) => {
        must(['volume', 'create', '--label', this.#label, this.volume(name, volume)]);
        return ['-v', `${this.volume(name, volume)}:${mountPath}`];
      });
      const environment = Object.entries(environmentOf(plan, name, values)).flatMap(([key, value]) => ['-e', `${key}=${value}`]);
      const create = ['create', '--name', container, '--hostname', name, '--network-alias', name, ...on, '--memory', this.#memory, '--restart', component.type === 'JOB' ? 'no' : 'on-failure:20'];
      if (entrypoint !== undefined) create.push('--entrypoint', entrypoint);
      must([...create, ...volumes, ...environment, workload.source.image, ...rest, ...(workload.command ?? [])]);
      for (const { path: target, content } of Object.values(workload.files ?? {})) {
        const text = content?.value ?? filled(content?.template ?? '', () => '');
        const local = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'item-file-')), path.basename(target));
        fs.writeFileSync(local, text, { mode: 0o644 });
        must(['cp', local, `${container}:${target}`]);
        fs.rmSync(path.dirname(local), { recursive: true });
      }
      must(['start', container]);
      if (component.type === 'JOB') this.#finish(name);
      else await this.#ready(name, component);
      console.log(`  ${name}: ${component.type === 'JOB' ? 'done' : 'ready'} in ${Math.round((Date.now() - started) / 1000)} s (${workload.source.image.split('@')[0]})`);
    }
  }

  #finish(name: string): void {
    const code = must(['wait', this.container(name)]);
    if (code !== '0') throw new Error(`${name}: the job ended with ${code}\n${this.log(name, 30)}`);
  }

  async #ready(name: string, { workload }: Component): Promise<void> {
    const probe = workload?.health?.readiness ?? workload?.health?.startup;
    const container = this.container(name);
    const until = Date.now() + this.#seconds * 1000;
    const [kind, about] = (['http', 'tcp', 'grpc'] as const).map((each) => [each, probe?.[each]] as const).find(([, found]) => found !== undefined) ?? [];
    const port = about === undefined ? undefined : workload?.endpoints?.[about.endpoint]?.targetPort;
    for (;;) {
      const [state, restarts, address] = must(['inspect', '-f', '{{.State.Status}} {{.RestartCount}} {{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', container]).split(' ');
      if (state === 'exited' || state === 'dead') throw new Error(`${name}: stopped after ${restarts} restarts\n${this.log(name, 40)}`);
      if (state === 'running') {
        if (probe?.exec) {
          if (docker(['exec', container, ...probe.exec.command]).ok) return;
        } else if (kind === undefined) return;
        else if (await answers(kind, `${address}:${port}`, about?.path)) return;
      }
      if (Date.now() > until) throw new Error(`${name}: not ready in ${this.#seconds} s\n${this.log(name, 40)}`);
      await sleep(2000);
    }
  }

  /** The last *lines* that a part printed, on either stream. */
  log(node: string, lines: number): string {
    const run = spawnSync('docker', ['logs', '--tail', String(lines), this.container(node)], { encoding: 'utf8', maxBuffer: 1 << 28 });
    return `${run.stdout}${run.stderr}`.replace(/\x1b\[[0-9;]*m/g, '').slice(-6000);
  }
}

async function answers(kind: 'http' | 'tcp' | 'grpc', address: string, route = '/'): Promise<boolean> {
  if (kind !== 'http') {
    const [host, port] = address.split(':') as [string, string];
    return spawnSync('bash', ['-c', `exec 3<>/dev/tcp/${host}/${port}`], { timeout: 4000 }).status === 0;
  }
  return fetch(`http://${address}${route}`, { signal: AbortSignal.timeout(5000), redirect: 'manual' }).then(
    (response) => response.status < 400,
    () => false,
  );
}

/** Write the files of *reference* under *item* to a new folder, and answer with the item's `.musher/` there. */
export function released(reference: string, item: string): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'released-item-'));
  const archive = execFileSync('git', ['archive', reference, item], { maxBuffer: 1 << 28 });
  execFileSync('tar', ['-x', '-C', folder], { input: archive });
  return path.join(folder, item);
}
