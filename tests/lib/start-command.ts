/**
 * Runs a component's start command as the document has it, without its image.
 *
 * The start command of a hosted harness writes the harness's configuration and then starts the harness. The whole
 * command runs here, and only what the image or the network would bring is replaced: Hermes's config writer,
 * OpenClaw's `config` command, the model endpoint's list, and everything the command starts. What a test reads is
 * then what the agent would find on its volume. The stand-ins take any setting: whether a harness accepts one is for
 * its image to say.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import YAML from 'yaml';

import { run } from './hang.ts';
import { REPO_ROOT } from './paths.ts';

/** Values for a component's inputs, by the input's name. */
export type Inputs = Record<string, string | readonly unknown[]>;

export interface Booted {
  /** The harness's configuration, as the command left it. */
  config: any;
  /** Every file on the agent's volume, by its path there. */
  files: Record<string, string>;
  /** What the command printed. */
  log: string;
  /** Whether the command came to its end and started the harness. */
  started: boolean;
}

interface Input {
  target?: { envVar?: string };
  default?: unknown;
  sensitive?: boolean;
}

/** What the connection's endpoint lists. */
const MODELS = JSON.stringify({ data: [{ id: 'anthropic/claude-sonnet-5-5' }, { id: 'anthropic/claude-haiku-5-5' }] });
const STARTED = 'the harness was started';
/** Where the launcher of Musher's images puts the agent's spec. */
const SPEC_FILE = '/etc/musher/spec.yaml';

/** What the Hermes image brings, then the command itself. JSON is YAML, so the config needs no YAML library. */
const HERMES = `
import io, json, os, subprocess, sys, types, urllib.request
from pathlib import Path
config = types.ModuleType("hermes_cli.config")
config.get_config_path = lambda: Path(os.environ["HERMES_HOME"]) / "config.yaml"
config.require_readable_config_before_write = lambda path: json.loads(path.read_text()) if path.exists() else {}
config.atomic_config_replace = lambda path, cfg: path.write_text(json.dumps(cfg))
sys.modules.update({"hermes_cli": types.ModuleType("hermes_cli"), "hermes_cli.config": config})
urllib.request.urlopen = lambda *_, **__: io.BytesIO(${JSON.stringify(MODELS)}.encode())
subprocess.run = subprocess.Popen = lambda *_, **__: None
def start(*_):
    print("${STARTED}", flush=True)
    raise SystemExit
os.execvp = start
exec(sys.stdin.read(), {"__name__": "__main__"})
`;

/** The `node` that OpenClaw's command calls. 78 tells the loops around the relay and the chat bridge not to go on. */
const node = (models: string): string => `#!/bin/sh
case "$1" in
  -e) exec "${process.execPath}" --import "${models}" "$@" ;;
  /app/dist/index.js) exec "${process.execPath}" "${OPENCLAW_CONFIG}" "$@" ;;
  --input-type=module) exit 78 ;;
  openclaw.mjs) echo "${STARTED}" ;;
  *) echo "no stand-in for: node $1" >&2; exit 64 ;;
esac
`;
/** The `musher` of Musher's images, as far as a start command goes: it starts the harness. */
const MUSHER = `#!/bin/sh
case "$1 $2" in
  'agent run') echo "${STARTED}: $*" ;;
  *) echo "no stand-in for: musher $*" >&2; exit 64 ;;
esac
`;
const OPENCLAW_CONFIG = path.join(REPO_ROOT, 'tests', 'lib', 'openclaw-config.mjs');

const temporary: string[] = [];
process.on('exit', () => temporary.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** An agent on a volume of its own, which is empty until its first start. */
export class Agent {
  private readonly command: string[];
  private readonly inputs: Record<string, Input>;
  private readonly volume: string;
  private readonly bin: string;
  private readonly configFile: string;
  private readonly always: Inputs;
  private readonly specFile: string;

  /** `always` are the inputs every start of it gets. */
  constructor(component: string, always: Inputs) {
    const { spec } = YAML.parse(fs.readFileSync(path.join(REPO_ROOT, component), 'utf8'));
    this.inputs = spec.contract.inputs;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'start-command-'));
    temporary.push(root);
    this.specFile = path.join(root, 'spec.yaml');
    this.command = spec.workload.command.map((part: string) => part.replaceAll(SPEC_FILE, this.specFile));
    this.volume = path.join(root, 'volume');
    this.bin = path.join(root, 'bin');
    fs.mkdirSync(this.volume);
    fs.mkdirSync(this.bin);
    if (this.command[0] === 'python') {
      this.configFile = path.join(this.volume, 'config.yaml');
      this.always = { ...always, hermesHome: this.volume };
    } else {
      this.configFile = path.join(this.volume, 'openclaw.json');
      this.always = { ...always, stateDir: this.volume, configPath: this.configFile };
      const models = path.join(this.bin, 'models.mjs');
      fs.writeFileSync(models, `globalThis.fetch = async () => Response.json(${MODELS});\n`);
      fs.writeFileSync(path.join(this.bin, 'node'), node(models), { mode: 0o755 });
      fs.writeFileSync(path.join(this.bin, 'musher'), MUSHER, { mode: 0o755 });
    }
  }

  /** The reference that stands in the configuration for the value of an input. */
  reference(input: string): string {
    return `\${${this.variable(input)}}`;
  }

  /** Changes the configuration between two starts, as a person or the agent does. */
  edit(change: (config: any) => void): void {
    const config = fs.existsSync(this.configFile) ? JSON.parse(fs.readFileSync(this.configFile, 'utf8')) : {};
    change(config);
    fs.writeFileSync(this.configFile, JSON.stringify(config));
  }

  /** Runs the start command. Whatever a test is about, no credential may be in a file or in what is printed. */
  start(inputs: Inputs = {}): Booted {
    const given: Inputs = { ...this.always, ...inputs };
    const env: Record<string, string> = {
      PATH: `${this.bin}${path.delimiter}${process.env['PATH']}`,
      HOME: process.env['HOME'] ?? this.volume,
    };
    for (const [name, input] of Object.entries(this.inputs)) {
      const value = given[name] ?? input.default;
      if (value === undefined || !input.target?.envVar) continue;
      env[input.target.envVar] = typeof value === 'string' ? value : JSON.stringify(value);
    }
    // The image's launcher hands the command a file, and not the variable.
    fs.rmSync(this.specFile, { force: true });
    if (env['MUSHER_AGENT_SPEC']) fs.writeFileSync(this.specFile, env['MUSHER_AGENT_SPEC']);
    delete env['MUSHER_AGENT_SPEC'];
    const secrets = Object.keys(given).filter((name) => this.inputs[this.known(name)]!.sensitive && given[name]);
    const [, , script] = this.command;
    const done = this.command[0] === 'python'
      ? run('python3', ['-I', '-c', HERMES], { env, input: script!, cwd: this.volume })
      : run('sh', ['-c', script!], { env, cwd: this.volume });

    const files: Record<string, string> = {};
    for (const entry of fs.readdirSync(this.volume, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath, entry.name);
      files[path.relative(this.volume, file)] = fs.readFileSync(file, 'utf8');
    }
    const log = done.stdout + done.stderr;
    for (const name of secrets) {
      for (const [where, text] of [...Object.entries(files), ['what the command printed', log] as const]) {
        assert.ok(!text.includes(given[name] as string), `the value of ${name} is in ${where}`);
      }
    }
    const config = files[path.basename(this.configFile)];
    return { config: config === undefined ? undefined : JSON.parse(config), files, log,
      started: done.status === 0 && log.includes(STARTED) };
  }

  private variable(input: string): string {
    return this.inputs[this.known(input)]!.target!.envVar!;
  }

  private known(input: string): string {
    assert.ok(input in this.inputs, `the component has no input ${input}`);
    return input;
  }
}
