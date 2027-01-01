/**
 * Tries an item's new version on the data of the last released one.
 *
 *   task test:upgrade -- n8n             start the released version, then this one on its volumes
 *   task test:upgrade -- --changed       the items that run differently from that release, as JSON
 *   task test:upgrade -- --changed --since main   of those, the ones that main does not have yet
 *
 * Start the item as the last release had it, write something, note every table and its rows, replace
 * each container with the one the working tree describes, and look again. It fails when a part does
 * not start, or when something written before is gone. Fewer rows in a table are printed for a person
 * to judge, because an upgrade may drop a table on purpose.
 *
 * It needs Docker and downloads both versions, so a pull request runs it on GitHub's machines
 * (`.github/workflows/validate-listing-upgrades.yml`).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { discoverItems } from '../tests/lib/catalog.ts';
import { REPO_ROOT, STOREFRONT_DIRS } from '../tests/lib/paths.ts';
import { type Beside, CHAT, type Plan, Run, type Values, docker, planOf, released, valuesFor } from './run-item.ts';

/**
 * What to write before and look for after, for an item whose data no table shows. Each runs in a
 * shell inside the part *in*, or beside the parts in a container with curl when it names none.
 * The item's parameters are variables, and a part's name is its host.
 */
type Trial = { in?: string; write: string; read: string };
const n8n = (part: string): Trial => ({
  in: part,
  write: `echo '[{"id":"upgradetest00001","name":"Upgrade test","active":false,"nodes":[],"connections":{},"settings":{}}]' > /tmp/one.json && n8n import:workflow --input=/tmp/one.json`,
  read: 'n8n export:workflow --id=upgradetest00001 | grep "Upgrade test"',
});
/** A workflow that no worker picks up. It needs the `default` namespace, which a job adds. */
const temporal = (host: string): Trial => {
  const workflow = `http://${host}:7243/api/v1/namespaces/default/workflows/upgrade`;
  // A new namespace takes the server some seconds to notice.
  const curl = 'curl -sS --fail-with-body --retry 10 --retry-delay 3 --retry-all-errors';
  return {
    write: `${curl} ${workflow} -H 'Content-Type: application/json' -d '{"workflowType":{"name":"Upgrade"},"taskQueue":{"name":"upgrade"}}'`,
    read: `${curl} ${workflow} | grep WORKFLOW_EXECUTION_STATUS_RUNNING`,
  };
};
const TRIALS: Readonly<Record<string, Trial>> = {
  // Signing in writes to the session store, which is what 0.3.0 could not open.
  flowise: {
    write: `curl -sS --fail-with-body http://web:3000/api/v1/account/register -H 'Content-Type: application/json' -d '{"user":{"name":"Upgrade","email":"upgrade@example.com","credential":"Upgrade-test-1"}}'`,
    read: `cookies=$(curl -fsS -o /dev/null -D - http://web:3000/api/v1/auth/login -H 'X-Forwarded-Proto: https' -H 'Content-Type: application/json' -d '{"email":"upgrade@example.com","password":"Upgrade-test-1"}' | sed -n 's/^[Ss]et-[Cc]ookie: \\([^;]*\\).*/\\1;/p' | tr -d '\\n') &&
      echo "$cookies" | grep -o connect.sid && curl -sS --fail-with-body http://web:3000/api/v1/chatflows -H 'x-request-from: internal' -H "Cookie: $cookies"`,
  },
  gitea: {
    in: 'web',
    write: 'gitea admin user create --username upgrade --password Upgrade-test-1 --email upgrade@example.com',
    read: 'gitea admin user list | grep upgrade@example.com',
  },
  graphiti: {
    in: 'graph-db',
    write: `cypher-shell -u neo4j -p "$graphDBPassword" "CREATE (:Upgrade {kept: 'yes'})"`,
    read: 'cypher-shell -u neo4j -p "$graphDBPassword" "MATCH (u:Upgrade) RETURN u.kept" | grep yes',
  },
  // The first key had no prefixes before Langfuse 4.108 asked for them.
  langfuse: {
    write: 'curl -fsS http://web:3000/api/public/projects -u "$projectPublicKey:$projectSecretKey" || curl -fsS http://web:3000/api/public/projects -u "pk-lf-$projectPublicKey:sk-lf-$projectSecretKey"',
    read: 'curl -fsS http://web:3000/api/public/projects -u "pk-lf-$projectPublicKey:sk-lf-$projectSecretKey"',
  },
  // Up to 0.3.0 the key could not encrypt, so there is nothing to keep: the new one has to work.
  langflow: {
    write: 'curl -fsS http://web:7860/health_check',
    read: `token=$(curl -fsS http://web:7860/api/v1/login -d "username=$superuser" -d "password=$superuserPassword" | sed 's/.*"access_token":"\\([^"]*\\)".*/\\1/') &&
      curl -sS --fail-with-body http://web:7860/api/v1/variables/ -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d '{"name":"UPGRADE_KEY","type":"Credential","value":"kept","default_fields":[]}' | grep UPGRADE_KEY`,
  },
  meilisearch: {
    write: `curl -fsS -X POST http://web:7700/indexes/upgrade/documents -H "Authorization: Bearer $masterKey" -H 'Content-Type: application/json' -d '[{"id":1,"word":"kept"}]' && sleep 3`,
    read: 'curl -fsS "http://web:7700/indexes/upgrade/search?q=kept" -H "Authorization: Bearer $masterKey" | grep \'"id":1\'',
  },
  // The key was saved under MLflow's own passphrase, and has to be readable under the deployment's.
  mlflow: {
    in: 'web',
    write: `python3 -c 'import os, requests; requests.post("http://localhost:5000/api/3.0/mlflow/gateway/secrets/create", auth=("admin", os.environ["MLFLOW_AUTH_ADMIN_PASSWORD"]), json={"secret_name": "upgrade", "secret_value": {"api_key": "sk-kept"}, "provider": "openai"}).raise_for_status()'`,
    read: `python3 -c 'import os, sqlite3; from mlflow.utils.crypto import KEKManager, _decrypt_secret; row = sqlite3.connect("/mlflow/mlflow.db").execute("select encrypted_value, wrapped_dek, secret_id, secret_name, kek_version from secrets").fetchone(); keys = KEKManager(); assert row[4] == keys.kek_version and not keys.using_default_passphrase, row[4]; print(_decrypt_secret(row[0], row[1], keys, row[2], row[3]))' | grep sk-kept`,
  },
  n8n: n8n('web'),
  'n8n-queue': n8n('main'),
  postiz: temporal('temporal'),
  qdrant: {
    write: `curl -fsS -X PUT http://web:6333/collections/upgrade -H "api-key: $apiKey" -H 'Content-Type: application/json' -d '{"vectors":{"size":2,"distance":"Dot"}}' && curl -fsS -X PUT 'http://web:6333/collections/upgrade/points?wait=true' -H "api-key: $apiKey" -H 'Content-Type: application/json' -d '{"points":[{"id":1,"vector":[1,2]}]}'`,
    read: 'curl -fsS http://web:6333/collections/upgrade/points/1 -H "api-key: $apiKey" | grep \'"id":1\'',
  },
  temporal: temporal('server'),
};

/** What an app needs beside its own settings, because the stand-ins here are not what the platform gives it. */
const BESIDE: Readonly<Record<string, Beside>> = {
  // It takes the keys that sign Musher's assertions over https, or from this machine.
  // It also refuses the stand-in model's private address, as Metabase does.
  langflow: { web: { LANGFLOW_EXTERNAL_AUTH_JWKS_URL: 'http://localhost:9000/jwks', LANGFLOW_SSRF_ALLOWED_HOSTS: 'stub', LANGFLOW_LOG_LEVEL: 'warning' } },
  metabase: { web: { MB_LLM_ALLOWED_NETWORKS: 'allow-private' } },
  // Hermes signs people in over https alone. Without a way to sign in it opens no dashboard.
  'mealie-meal-planner': { hermes: { HERMES_DASHBOARD_SESSION_TOKEN: 'upgrade-test' } },
};

/** What the released version lacks to start at all, where that is what the change here corrects. */
const RELEASED_LACKS: Readonly<Record<string, Beside>> = {
  // Up to 0.3.0 the migrations stopped for want of the cache's address.
  plane: { migrator: { REDIS_URL: 'redis://cache:6379' } },
  // Up to 0.3.0 its session store got a file's name where it wants an open database (its component says more).
  flowise: {
    web: {
      NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`
        import { createRequire } from 'node:module';
        const load = createRequire('/usr/local/lib/node_modules/flowise/package.json');
        const { Database } = load('sqlite3');
        const sessions = load('connect-sqlite3');
        load.cache[load.resolve('connect-sqlite3')].exports = (session) => {
          const Store = sessions(session);
          return function ({ db, dir }) { return new Store({ table: 'login_sessions', db: new Database(dir + '/' + db) }); };
        };`)}`,
    },
  },
};

/** The stores that an app empties itself as it starts, so nothing written there is looked for. */
const EMPTIED: Readonly<Record<string, readonly string[]>> = {
  // Its API runs `manage.py clear_cache` first (apps/api/bin/docker-entrypoint-api.sh, v1.5.3).
  plane: ['cache (valkey)'],
};

/**
 * How to make an item that has the model connection use it, once the new version runs. *expect* is
 * the call the model has to receive.
 */
type ModelTrial = { in?: string; ask: string; expect: string };
const n8nModel = (host: string): ModelTrial => ({
  // As a person does it: sign in, save an empty credential, and run a workflow. `n8n execute` reads no credential settings.
  ask: `n8n() { route=$1; shift; curl -sS --fail-with-body "http://${host}:5678/rest/$route" -H 'Content-Type: application/json' -H "Cookie: $cookie" "$@"; } &&
    id() { grep -oE '"id":"[A-Za-z0-9]{16}"' | cut -d '"' -f 4; } &&
    cookie=$(n8n login -i -d '{"emailOrLdapLoginId":"'"$ownerEmail"'","password":"'"$ownerPassword"'"}' | sed -n 's/^[Ss]et-[Cc]ookie: \\(n8n-auth=[^;]*\\).*/\\1/p') &&
    credential=$(n8n credentials -d '{"name":"Model","type":"customModelEndpointApi","data":{}}' | id | head -n 1) &&
    made=$(n8n workflows -d '{"name":"Model test","settings":{},"nodes":[
      {"id":"1","name":"Start","type":"n8n-nodes-base.webhook","typeVersion":2,"position":[0,0],"webhookId":"upgrade-test","parameters":{"path":"upgrade-test","responseMode":"lastNode"}},
      {"id":"2","name":"Ask","type":"@n8n/n8n-nodes-langchain.chainLlm","typeVersion":1.7,"position":[200,0],"parameters":{"promptType":"define","text":"hi"}},
      {"id":"3","name":"Model","type":"@n8n/n8n-nodes-langchain.lmChatCustomEndpoint","typeVersion":1,"position":[200,200],
       "parameters":{"model":{"__rl":true,"mode":"id","value":"stub/model"}},"credentials":{"customModelEndpointApi":{"id":"'"$credential"'","name":"Model"}}}],
      "connections":{"Start":{"main":[[{"node":"Ask","type":"main","index":0}]]},"Model":{"ai_languageModel":[[{"node":"Ask","type":"ai_languageModel","index":0}]]}}}') &&
    version=$(echo "$made" | grep -oE '"versionId":"[^"]*"' | head -n 1 | cut -d '"' -f 4) &&
    n8n "workflows/$(echo "$made" | id | grep -vx "$credential" | head -n 1)/activate" -d '{"versionId":"'"$version"'"}' | cut -c1-300 &&
    curl -sS --fail-with-body --retry 10 --retry-delay 3 --retry-all-errors http://${host}:5678/webhook/upgrade-test`,
  expect: CHAT,
});
const proxied: ModelTrial = {
  ask: `curl -fsS http://web:4000/v1/chat/completions -H "Authorization: Bearer $masterKey" -H 'Content-Type: application/json' -d '{"model":"stub/model","messages":[{"role":"user","content":"hi"}]}'`,
  expect: CHAT,
};
const MODEL_TRIALS: Readonly<Record<string, ModelTrial>> = {
  // A person picks the model in Langflow, so what shows the connection works is its list of models.
  langflow: {
    ask: `token=$(curl -fsS http://web:7860/api/v1/login -d "username=$superuser" -d "password=$superuserPassword" | sed 's/.*"access_token":"\\([^"]*\\)".*/\\1/') &&
      models=$(curl -fsS "http://web:7860/api/v1/models?provider=OpenAI%20Compatible" -H "Authorization: Bearer $token") &&
      curl -fsS http://web:7860/api/v1/variables/ -H "Authorization: Bearer $token" | grep -oE '"name":"[^"]*"' | tr '\\n' ' ' && echo "$models" | grep -q stub/model`,
    expect: 'GET /v1/models Bearer sk-stub -',
  },
  litellm: proxied,
  'litellm-stack': proxied,
  metabase: {
    ask: `session=$(curl -fsS http://web:3000/api/session -H 'Content-Type: application/json' -d "{\\"username\\":\\"$adminEmail\\",\\"password\\":\\"$adminPassword\\"}" | sed 's/.*"id":"\\([^"]*\\)".*/\\1/') &&
      curl -sS http://web:3000/api/metabot/agent-streaming -H "X-Metabase-Session: $session" -H 'Content-Type: application/json' -d '{"message":"hi","context":{},"conversation_id":"7f0c2f9e-5a3b-4c58-9d0e-3f6f1f1f2a10"}'`,
    expect: CHAT,
  },
  n8n: n8nModel('web'),
  'n8n-queue': n8nModel('main'),
};

/** Runs the scripts that go to a part from outside it. */
const CURL = 'curlimages/curl:8.24.0';

type State = { rows: Map<string, number>; marks: Map<string, string> };

const ROWS = `SELECT format('%s.%s', table_schema, table_name) || '=' ||
  (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text
  FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')`;

/** Prints `<file>:<table>=<rows>` for each table of each SQLite file under /volume. */
const SQLITE = `
import pathlib, sqlite3
for file in pathlib.Path('/volume').rglob('*'):
    try:
        if not file.is_file() or file.open('rb').read(15) != b'SQLite format 3': continue
        database = sqlite3.connect(file)
        for (table,) in database.execute("select name from sqlite_master where type = 'table'").fetchall():
            try: rows = database.execute(f'select count(*) from "{table}"').fetchone()[0]
            except sqlite3.Error: continue
            print(f"{file.relative_to('/volume')}:{table}={rows}")
    except (OSError, sqlite3.Error): pass
`;

const lines = (text: string): string[] => text.split('\n').filter(Boolean);
/** `<table>=<rows>` lines as a map, each table named with *of* in front. */
export const counted = (text: string, of: string): [string, number][] =>
  lines(text).flatMap((line): [string, number][] => {
    const [, table, rows] = /^(.+)=(\d+)$/.exec(line) ?? [];
    return table === undefined ? [] : [[`${of} ${table}`, Number(rows)]];
  });

/** The tables that had rows *before* and have fewer *after*, or are not there. */
export const fewer = (before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): string[] =>
  [...before].filter(([table, rows]) => rows > (after.get(table) ?? 0)).map(([table, rows]) => `${table}: ${rows} -> ${after.get(table) ?? 'gone'}`);

/** What the running databases hold. With *write*, leave a mark in each first. */
function databases(run: Run, plan: Plan, write: boolean): State {
  const state: State = { rows: new Map(), marks: new Map() };
  for (const [node, { component }] of Object.entries(plan.nodes)) {
    if (component.workload === undefined || component.type === 'JOB') continue;
    const sh = (script: string, input?: string): string => docker(['exec', ...(input === undefined ? [] : ['-i']), run.container(node), 'sh', '-c', script], input).out;
    const has = (program: string): boolean => docker(['exec', run.container(node), 'sh', '-c', `command -v ${program}`]).ok;
    // Not every released database has a health check, so it may still be starting.
    const answered = (command: string): string => sh(`for try in $(seq 90); do ${command} > /dev/null 2>&1 && break; sleep 1; done`);
    const add = (found: [string, number][]): void => found.forEach(([table, rows]) => state.rows.set(table, rows));
    if (has('initdb') && has('psql')) {
      const user = sh('echo "${POSTGRES_USER:-postgres}"');
      answered('pg_isready -q -h 127.0.0.1');
      const query = (database: string, sql: string): string => sh(`psql -U '${user}' -d '${database}' -XAtq`, sql);
      const all = lines(query('postgres', 'SELECT datname FROM pg_database WHERE NOT datistemplate'));
      for (const database of all) add(counted(query(database, ROWS), `${node}/${database}`));
      if (write) query('postgres', 'CREATE TABLE upgrade_mark(v int); INSERT INTO upgrade_mark VALUES (1)');
      state.marks.set(`${node} (PostgreSQL)`, query('postgres', 'SELECT v FROM upgrade_mark'));
      // An image on another C library sorts text otherwise, and an index made before it misses rows.
      const resorted = 'SELECT count(*) FROM pg_database WHERE datcollversion IS DISTINCT FROM pg_database_collation_actual_version(oid)';
      state.marks.set(`${node} (databases sorted by other rules)`, query('postgres', resorted));
    }
    if (has('mariadbd')) {
      const query = (sql: string): string => sh('mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" -N', sql);
      answered('mariadb -h 127.0.0.1 -uroot -p"$MARIADB_ROOT_PASSWORD" -e "SELECT 1"');
      const tables = lines(query("SELECT concat(table_schema, '.', table_name) FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('mysql', 'information_schema', 'performance_schema', 'sys')"));
      add(tables.map((table) => [`${node} ${table}`, Number(query(`SELECT count(*) FROM ${table}`))]));
      if (write) query('CREATE DATABASE upgrade_mark; CREATE TABLE upgrade_mark.m(v int); INSERT INTO upgrade_mark.m VALUES (1)');
      state.marks.set(`${node} (MariaDB)`, query('SELECT v FROM upgrade_mark.m'));
    }
    const cache = ['valkey', 'redis'].find((program) => has(`${program}-server`));
    if (cache !== undefined) {
      const query = (command: string): string => sh(`REDISCLI_AUTH="$REDIS_PASSWORD$VALKEY_PASSWORD" ${cache}-cli ${command}`);
      if (write) query('SET upgrade:mark 1');
      state.marks.set(`${node} (${cache})`, query('GET upgrade:mark'));
    }
    if (has('clickhouse-client')) {
      const query = (sql: string): string => sh('clickhouse-client --user "${CLICKHOUSE_USER:-default}" --password "$CLICKHOUSE_PASSWORD"', sql);
      add(counted(query("SELECT concat(database, '.', name, '=', toString(total_rows)) FROM system.tables WHERE total_rows > 0 AND database NOT IN ('system') FORMAT TSVRaw"), node));
      if (write) query('CREATE TABLE default.upgrade_mark(v Int8) ENGINE = MergeTree ORDER BY v; INSERT INTO default.upgrade_mark VALUES (1)');
      state.marks.set(`${node} (ClickHouse)`, query('SELECT v FROM default.upgrade_mark'));
    }
    if (has('weed')) {
      if (write) sh('echo kept > /tmp/upgrade-mark && curl -fsS -F file=@/tmp/upgrade-mark http://localhost:8888/upgrade/');
      state.marks.set(`${node} (SeaweedFS)`, sh('curl -fsS http://localhost:8888/upgrade/upgrade-mark'));
    }
  }
  return state;
}

/** The rows of every SQLite file on the volumes. Read while nothing runs, so none is being written. */
function files(run: Run): [string, number][] {
  return run.volumes().flatMap((volume) => {
    const { out } = docker(['run', '--rm', '-i', '-v', `${volume}:/volume`, 'python:3.14-alpine', 'python', '-'], SQLITE);
    return counted(out, volume.slice(run.name.length + 1));
  });
}

function attempt(run: Run, part: string | undefined, script: string, values: Values): string {
  const variables = Object.entries(values).flatMap(([name, value]) => ['-e', `${name}=${String(value)}`]);
  if (part === undefined && !docker(['image', 'inspect', CURL]).ok) docker(['pull', '--quiet', CURL]);
  const { ok, out } =
    part === undefined
      ? docker(['run', '--rm', '--network', run.name, ...variables, CURL, 'sh', '-c', script])
      : docker(['exec', ...variables, run.container(part), 'sh', '-c', script]);
  const said = out.split('\n').filter((line) => !/^\s+at /.test(line)).join('\n');
  if (!ok) throw new Error(`${script.slice(0, 80)}: ${said.slice(-2000)}`);
  return out;
}

/** Make the app use its model, and answer with what is wrong with the call the model received. */
function asks(run: Run, { in: part, ask, expect }: ModelTrial, values: Values): string[] {
  const answer = attempt(run, part, ask, values);
  const calls = run.asked();
  if (calls.includes(expect)) {
    console.log(`its model was asked as the connection says: ${expect}`);
    return [];
  }
  return [`the model was not asked ${expect}, but ${calls.join('; ')}\n${answer.slice(-1500)}`];
}

export function lastRelease(): string {
  const tags = execFileSync('git', ['tag', '--list', 'v*', '--merged', 'HEAD', '--sort=-version:refname'], { encoding: 'utf8' });
  const [tag] = lines(tags);
  if (tag === undefined) throw new Error('no release tag here: run `git fetch --tags`');
  return tag;
}

const itemOf = (slug: string): string => {
  const found = discoverItems(STOREFRONT_DIRS).find((item) => item.slug === slug);
  if (found === undefined) throw new Error(`no item ${slug} under listings/`);
  return path.relative(REPO_ROOT, found.root);
};

async function upgrade(slug: string, from: string, memory: string): Promise<string[]> {
  const item = itemOf(slug);
  const before = planOf(released(from, item));
  const after = planOf(path.join(REPO_ROOT, item));
  const run = new Run(`upgrade-${slug}`, memory);
  const trial = TRIALS[slug];
  run.stop(true);
  try {
    console.log(`${slug} as ${from} released it`);
    const values = valuesFor(before.parameters);
    await run.start(before, values, { ...BESIDE[slug], ...RELEASED_LACKS[slug] });
    if (trial) attempt(run, trial.in, trial.write, values);
    const old = databases(run, before, true);
    run.stop();
    for (const [table, rows] of files(run)) old.rows.set(table, rows);

    console.log(`${slug} as it is here, on the same volumes`);
    const kept = valuesFor(after.parameters, values);
    const model = MODEL_TRIALS[slug];
    await run.start(after, kept, BESIDE[slug]);
    if (trial) attempt(run, trial.in, trial.read, kept);
    const unasked = model === undefined ? [] : asks(run, model, kept);
    const now = databases(run, after, false);
    run.stop();
    for (const [table, rows] of files(run)) now.rows.set(table, rows);

    const total = (state: State): number => [...state.rows.values()].reduce((sum, rows) => sum + rows, 0);
    console.log(`${old.rows.size} tables with ${total(old)} rows before, ${now.rows.size} with ${total(now)} after`);
    console.log(`marks: ${[...old.marks.keys()].join(', ') || 'none'}${trial ? ', and its own trial' : ''}`);
    for (const line of fewer(old.rows, now.rows)) console.log(`  fewer rows: ${line}`);
    const expected = [...old.marks].filter(([where]) => !EMPTIED[slug]?.includes(where));
    return unasked.concat(expected.filter(([where, mark]) => mark === '' || now.marks.get(where) !== mark).map(([where, mark]) => `${where}: wrote ${JSON.stringify(mark)}, found ${JSON.stringify(now.marks.get(where))}`));
  } catch (error) {
    console.error(`the stand-in was asked, last:\n  ${[...new Set(run.asked())].slice(-12).join('\n  ')}`);
    for (const [node, { component }] of Object.entries(after.nodes)) {
      if (component.type === 'EXTERNAL') continue;
      const complaints = run.log(node, 400).split('\n').filter((line) => /error|warn|fail|denied|refus/i.test(line));
      if (complaints.length > 0) console.error(`${node} complained, last:\n  ${complaints.slice(-12).map((line) => line.slice(0, 400)).join('\n  ')}`);
    }
    throw error;
  } finally {
    run.stop(true);
  }
}

/** Everything about the item at *root* that a deployment runs on: not its comments, revisions and descriptions. */
export const asRun = (root: string): string =>
  JSON.stringify(planOf(root), (key, value: unknown) => (key === 'description' && typeof value === 'string' ? undefined : value));

/**
 * The items under `listings/` that a customer already runs, and that no longer run as *from* released
 * them. With *since*, only those that differ from that commit too: the rest had their test there.
 */
export function changed(from: string, since?: string): string[] {
  return discoverItems(STOREFRONT_DIRS)
    .filter(({ root }) => {
      const item = path.relative(REPO_ROOT, root);
      const at = (reference: string): string | undefined => {
        const listed = execFileSync('git', ['ls-tree', '-d', '--name-only', reference, item], { encoding: 'utf8' });
        return listed === '' ? undefined : asRun(released(reference, item));
      };
      const now = asRun(root);
      if (since !== undefined && at(since) === now) return false;
      const before = at(from);
      return before !== undefined && before !== now;
    })
    .map(({ slug }) => slug);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { from: { type: 'string' }, since: { type: 'string' }, changed: { type: 'boolean' }, memory: { type: 'string', default: '3g' } },
  });
  const from = options.from ?? lastRelease();
  if (options.changed) console.log(JSON.stringify(changed(from, options.since)));
  else {
    if (positionals.length === 0) throw new Error('name an item, such as `task test:upgrade -- n8n`');
    for (const slug of positionals) {
      const lost = await upgrade(slug, from, options.memory);
      if (lost.length > 0) {
        console.error(`${slug}: lost\n  ${lost.join('\n  ')}`);
        process.exitCode = 1;
      } else console.log(`${slug}: the upgrade holds`);
    }
  }
}
