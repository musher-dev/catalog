/**
 * What a harness's start command writes as configuration (catalog#103).
 *
 * The start commands of the hosted harnesses write the model connection and the MCP servers into the harness's own
 * configuration on every start. Here each command runs as its document has it, without its image
 * (lib/start-command.ts). Two promises matter most: an agent with no MCP input starts with exactly the
 * configuration below, and a credential is never in a file or a log, only a reference to its variable. The
 * second is checked by `Agent.start` itself, on every start in every test.
 *
 * Both harnesses take the MCP servers by the same inputs, so they share the cases. Mealie Meal Planner has no such
 * inputs, only one server of its own.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Agent, type Inputs } from './lib/start-command.ts';

const SONNET = 'anthropic/claude-sonnet-5-5';
const HAIKU = 'anthropic/claude-haiku-5-5';

const CONNECTION: Inputs = {
  llmBaseURL: 'https://models.example.com/v1',
  llmAPIKey: 'value-of-the-model-key',
  llmModel: SONNET,
};
const HOSTED: Inputs = { ...CONNECTION, chatRelayURL: 'https://relay.example.com', chatKey: 'value-of-the-chat-key' };

const RECORD = 'musher-mcp-servers.json';
type Servers = Record<string, unknown>;

interface Harness {
  name: string;
  agent: () => Agent;
  /** The configuration of an agent that no MCP input was given. */
  plain: object;
  servers: (config: any) => Servers | undefined;
  setServers: (config: any, servers: Servers) => void;
  /** How the harness writes a server down. */
  server: (url: string, headers?: Record<string, string>) => object;
  /** The configuration that points its browser at the computer's. */
  browser: object;
}

const cheap = { provider: 'custom:musher', model: HAIKU };
const openClawModel = (id: string) => ({
  id, name: id, reasoning: false, input: ['text'], compat: { supportsUsageInStreaming: true },
  contextWindow: 1_000_000, contextTokens: 200_000, maxTokens: 32_000,
});

const HARNESSES: readonly Harness[] = [
  {
    name: 'Hermes',
    agent: () => new Agent('harnesses/templates/musher-agent-hermes/.musher/components/hermes-agent.yaml', HOSTED),
    plain: {
      model: {
        provider: 'custom:musher', default: SONNET, base_url: 'https://models.example.com/v1',
        api_mode: 'chat_completions', key_env: 'LLM_API_KEY',
      },
      providers: {
        musher: {
          name: 'Musher LLM connection', api: 'https://models.example.com/v1', api_mode: 'chat_completions',
          key_env: 'LLM_API_KEY', default_model: SONNET,
          models: { [SONNET]: { context_length: 1_000_000 }, [HAIKU]: { context_length: 1_000_000 } },
        },
      },
      model_overrides: { custom: { [SONNET]: { supports_reasoning: false }, [HAIKU]: { supports_reasoning: false } } },
      auxiliary: { compression: cheap, title_generation: cheap, approval: cheap },
      delegation: cheap,
      compression: {},
      prompt_caching: { cache_ttl: 'auto' },
      dashboard: { sessions: 'gateway' },
      goals: { max_turns: 20 },
      plugins: { auto_apply: false },
      display: { prompt_suggestions: false },
      cron: { proactive: false },
    },
    servers: (config) => config.mcp_servers,
    setServers: (config, servers) => { config.mcp_servers = servers; },
    server: (url, headers) => ({ url, enabled: true, ...(headers && { headers }) }),
    browser: { cdp_url: 'http://127.0.0.1:18780' },
  },
  {
    name: 'OpenClaw',
    agent: () => new Agent('harnesses/templates/musher-agent-openclaw/.musher/components/openclaw.yaml', {
      ...HOSTED,
      publicOrigin: 'https://agent.example.com/',
      trustedProxies: ['192.0.2.0/24'],
      identityHeader: 'X-Viewer',
      gatewayPassword: 'value-of-the-gateway-password',
    }),
    plain: {
      gateway: {
        mode: 'local', bind: 'lan', publicOrigin: 'https://agent.example.com',
        controlUi: { allowedOrigins: ['https://agent.example.com'] },
        trustedProxies: ['192.0.2.0/24'],
        auth: {
          mode: 'trusted-proxy',
          trustedProxy: {
            userHeader: 'X-Viewer',
            deviceAutoApprove: {
              enabled: true,
              scopes: ['operator.read', 'operator.write', 'operator.approvals', 'operator.questions', 'operator.admin'],
            },
          },
        },
      },
      models: {
        providers: {
          llm: {
            baseUrl: 'https://models.example.com/v1', api: 'openai-completions',
            apiKey: { source: 'env', provider: 'default', id: 'LLM_API_KEY' },
            models: [openClawModel(SONNET), openClawModel(HAIKU)],
          },
        },
      },
      agents: {
        defaults: {
          model: { primary: `llm/${SONNET}` },
          params: { cacheRetention: 'long' },
          utilityModel: `llm/${HAIKU}`,
          subagents: { model: `llm/${HAIKU}` },
        },
      },
      memory: { search: { provider: 'none' } },
      browser: { enabled: false },
    },
    servers: (config) => config.mcp?.servers,
    setServers: (config, servers) => { config.mcp = { servers }; },
    server: (url, headers) => ({ url, transport: 'streamable-http', enabled: true, ...(headers && { headers }) }),
    browser: {
      enabled: true, attachOnly: true, defaultProfile: 'computer',
      profiles: { computer: { cdpUrl: 'http://127.0.0.1:18780', attachOnly: true } },
    },
  },
];

for (const { name, agent: newAgent, plain, servers, setServers, server, browser } of HARNESSES) {
  describe(`the start command of ${name}`, () => {
    it('with no MCP input writes this configuration, on every start, and no record', () => {
      const agent = newAgent();
      for (const start of ['the first', 'the next']) {
        const { config, files, started } = agent.start();
        assert.deepEqual(config, plain, `${start} start`);
        assert.ok(started);
        assert.ok(!(RECORD in files));
      }
    });

    it('writes the servers of the list, each credential as a reference', () => {
      const agent = newAgent();
      const { config, files } = agent.start({
        mcpServers: [
          { name: 'open', url: 'https://open.example.com/mcp' },
          { name: 'bearer', url: 'https://bearer.example.com/mcp', credential: 1 },
          { name: 'header', url: 'https://header.example.com/mcp', credential: 2, credentialHeader: 'X-API-Key' },
        ],
        mcpCredential1: 'value-of-credential-1',
        mcpCredential2: 'value-of-credential-2',
      });
      assert.deepEqual(servers(config), {
        open: server('https://open.example.com/mcp'),
        bearer: server('https://bearer.example.com/mcp', { Authorization: `Bearer ${agent.reference('mcpCredential1')}` }),
        header: server('https://header.example.com/mcp', { 'X-API-Key': agent.reference('mcpCredential2') }),
      });
      assert.deepEqual(JSON.parse(files[RECORD]!), ['open', 'bearer', 'header']);
    });

    it('takes the first of two servers with one name, skips one whose credential is empty, and names both', () => {
      const { config, files, log } = newAgent().start({
        mcpServers: [
          { name: 'twice', url: 'https://first.example.com/mcp' },
          { name: 'twice', url: 'https://second.example.com/mcp' },
          { name: 'keyless', url: 'https://keyless.example.com/mcp', credential: 3 },
        ],
        mcpCredential3: '',
      });
      assert.deepEqual(servers(config), { twice: server('https://first.example.com/mcp') });
      assert.deepEqual(JSON.parse(files[RECORD]!), ['twice']);
      assert.match(log, /server twice\b.*listed twice/i);
      assert.match(log, /server keyless: credential.* not set/);
    });

    it('writes the wired server before the list, with and without a credential or a header of its own', () => {
      const agent = newAgent();
      const mcpServerURL = 'http://computer.internal:8080/mcp';
      const reference = agent.reference('mcpServerCredential');
      const credential = { mcpServerCredential: 'value-of-the-wired-credential' };
      const list = { mcpServers: [{ name: 'computer', url: 'https://other.example.com/mcp' }] };

      const keyless = agent.start({ mcpServerURL, ...list });
      assert.deepEqual(servers(keyless.config), { computer: server(mcpServerURL) }, 'unnamed, it is `computer`');
      assert.match(keyless.log, /server computer\b.*listed twice/i);

      const bearer = agent.start({ mcpServerURL, mcpServerName: 'computer', ...credential });
      assert.deepEqual(servers(bearer.config), { computer: server(mcpServerURL, { Authorization: `Bearer ${reference}` }) });
      assert.deepEqual(bearer.config.browser, browser, 'its browser is the computer’s, by an address that holds no key');

      const header = agent.start({ mcpServerURL, mcpServerName: 'tools', mcpServerCredentialHeader: 'X-Key', ...credential });
      assert.deepEqual(servers(header.config), { tools: server(mcpServerURL, { 'X-Key': reference }) });
      assert.notDeepEqual(header.config.browser, browser, 'a server of another name is no computer');
    });

    it('refuses a URL that names a variable, by the name of its server', () => {
      const agent = newAgent();
      const marked = `/${agent.reference('llmAPIKey')}/mcp`;
      const { config, files, log, started } = agent.start({
        mcpServerURL: `http://wired.internal${marked}`,
        mcpServerName: 'wired',
        mcpServers: [
          { name: 'listed', url: `https://listed.example.com${marked}` },
          { name: 'good', url: 'https://good.example.com/mcp' },
        ],
      });
      assert.ok(started);
      assert.deepEqual(servers(config), { good: server('https://good.example.com/mcp') });
      assert.deepEqual(JSON.parse(files[RECORD]!), ['good']);
      for (const refused of ['wired', 'listed']) assert.match(log, new RegExp(`server ${refused}: URL refused`));
      assert.ok(!log.includes(marked));
    });

    it('does not start on a model address that names a variable', () => {
      const agent = newAgent();
      const { config, started } = agent.start({ llmBaseURL: `https://models.example.com/${agent.reference('chatKey')}/v1` });
      assert.equal(started, false);
      assert.equal(config, undefined);
    });

    it('removes a server that the input no longer lists, and keeps one that a person added', () => {
      const agent = newAgent();
      const [first, second] = ['first', 'second'].map((id) => ({ name: id, url: `https://${id}.example.com/mcp` }));
      const mine = server('https://mine.example.com/mcp');
      agent.edit((config) => setServers(config, { mine }));

      const both = agent.start({ mcpServers: [first, second] });
      assert.deepEqual(servers(both.config), { mine, first: server(first!.url), second: server(second!.url) });

      const one = agent.start({ mcpServers: [first] });
      assert.deepEqual(servers(one.config), { mine, first: server(first!.url) });
      assert.deepEqual(JSON.parse(one.files[RECORD]!), ['first']);

      const none = agent.start();
      assert.deepEqual(servers(none.config), { mine });
      assert.ok(!(RECORD in none.files));
      assert.match(none.log, /first/, 'the log names what it removed');
    });
  });
}

describe('the start command of OpenClaw, for an agent with a spec', () => {
  const hosted = HARNESSES.find(({ name }) => name === 'OpenClaw')!;
  const charter = {
    hooks: { enabled: true, entries: { 'bootstrap-extra-files': { enabled: true, paths: ['.musher-agent/AGENTS.md'] } } },
    limits: { contextInjection: 'always', bootstrapMaxChars: 60_000, bootstrapTotalMaxChars: 1_000_000 },
  };
  const told = (config: any) => {
    const { contextInjection, bootstrapMaxChars, bootstrapTotalMaxChars } = config.agents.defaults;
    return { hooks: config.hooks.internal, limits: { contextInjection, bootstrapMaxChars, bootstrapTotalMaxChars } };
  };

  it('has OpenClaw read the charter, and puts that back on the next start', () => {
    const agent = hosted.agent();
    const agentSpec = 'kind: AGENT # value-of-the-spec';
    const first = agent.start({ agentSpec });
    assert.ok(first.started);
    assert.deepEqual(told(first.config), charter);

    agent.edit((config) => { config.hooks.internal.enabled = false; config.agents.defaults.bootstrapMaxChars = 1; });
    assert.deepEqual(told(agent.start({ agentSpec }).config), charter);
  });

  it('starts through `musher agent run`, which takes an agent with no spec too', () => {
    const { log } = hosted.agent().start();
    assert.match(log, /agent run \S+ --allow-no-spec --harness openclaw --keep-settings --no-connect --stop-timeout 25s/);
  });
});

describe('the start command of Mealie Meal Planner', () => {
  // Its one server comes from the Blueprint, not from an input anyone fills in. So it has no list, credential or
  // record, and nothing in the command refuses a URL that names a variable.
  const newAgent = () => new Agent('listings/apps/mealie-meal-planner/.musher/components/meal-planner.yaml', {
    ...CONNECTION,
    oidcClientSecret: 'value-of-the-client-secret',
    mealieMcpUrl: 'http://mealie-mcp.internal:8000/mcp',
  });
  const mealie = (url: string) => ({ url, enabled: true, timeout: 120, connect_timeout: 30 });

  it('writes mcp_servers.mealie on every start, and keeps a server that a person added', () => {
    const agent = newAgent();
    const { config, started } = agent.start();
    assert.ok(started);
    assert.deepEqual(config.mcp_servers, { mealie: mealie('http://mealie-mcp.internal:8000/mcp') });

    const mine = { url: 'https://mine.example.com/mcp', enabled: true };
    agent.edit((config) => { config.mcp_servers = { mine, mealie: { url: 'https://edited.example.com/mcp', enabled: false } }; });
    const moved = agent.start({ mealieMcpUrl: 'http://moved.internal:8000/mcp' });
    assert.deepEqual(moved.config.mcp_servers, { mine, mealie: mealie('http://moved.internal:8000/mcp') });
  });
});
