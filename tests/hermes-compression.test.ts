/**
 * The hosted Hermes agent compresses below Claude Haiku 5.5's 100k price step
 * (catalog#172). While the agent's model is Haiku 5.5, bare or as the gateway
 * names it, the boot command writes `compression.threshold_tokens: 90000` and
 * records it; it clears only a value it wrote once the model changes, and never
 * touches an owner's own value. This test runs the boot command's own code.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

import { REPO_ROOT } from './lib/paths.ts';

const FILE = 'hosted-agents/templates/musher-agent-hermes/.musher/components/hermes-agent.yaml';

/** A slice of the boot command, from the line starting with `first` to the line holding `last`, dedented. */
function slice(text: string, first: string, last: string): string {
  const start = text.indexOf(`        ${first}`);
  const end = text.indexOf('\n', text.indexOf(last, start));
  assert.ok(start >= 0 && end > start, `${FILE}'s boot command holds ${first} … ${last}`);
  return text.slice(start, end).replace(/^ {8}/gm, '');
}

interface Boot {
  model: string;
  threshold?: number | null;
}
interface Outcome {
  threshold: number | null | 'absent';
  record: string | null;
}

/** Runs one boot after another on the same config and home, and reports the config and record after each. */
function boots(steps: readonly Boot[]): Outcome[] {
  const text = fs.readFileSync(path.join(REPO_ROOT, FILE), 'utf8');
  const decide = slice(text, 'compression = cfg.get("compression")', 'cfg["compression"] = compression');
  const record = slice(
    text,
    'if threshold_ours and threshold:\n            threshold_record.write_text',
    'threshold_record.unlink(missing_ok=True)',
  );
  const indent = (code: string): string => code.replace(/^/gm, '    ');
  const program = [
    'import json, sys, tempfile',
    'from pathlib import Path',
    'path = Path(tempfile.mkdtemp()) / "config.yaml"',
    'cfg, out = {}, []',
    'for step in json.load(sys.stdin):',
    '    model_id = step["model"]',
    '    if "threshold" in step:',
    '        cfg.setdefault("compression", {})["threshold_tokens"] = step["threshold"]',
    indent(decide),
    indent(record),
    '    rec = path.parent / "musher-compression-threshold"',
    '    out.append({"threshold": cfg["compression"].get("threshold_tokens", "absent"),',
    '                "record": rec.read_text() if rec.exists() else None})',
    'print(json.dumps(out))',
  ].join('\n');
  const run = spawnSync('python3', ['-I', '-c', program], { input: JSON.stringify(steps), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout) as Outcome[];
}

describe('the hosted Hermes agent compresses below Haiku 5.5’s price step', () => {
  it('writes and records 90,000 for Haiku 5.5, under either name', () => {
    assert.deepEqual(boots([{ model: 'anthropic/claude-haiku-5-5' }]), [{ threshold: 90000, record: '90000' }]);
    assert.deepEqual(boots([{ model: 'claude-haiku-5-5' }]), [{ threshold: 90000, record: '90000' }]);
  });

  it('leaves other models on Hermes’s own threshold', () => {
    assert.deepEqual(boots([{ model: 'anthropic/claude-sonnet-5-5' }]), [{ threshold: 'absent', record: null }]);
    assert.deepEqual(boots([{ model: 'anthropic/claude-haiku-4-5' }]), [{ threshold: 'absent', record: null }]);
  });

  it('clears the value it wrote once the model is no longer Haiku 5.5, and writes it again on return', () => {
    assert.deepEqual(
      boots([
        { model: 'anthropic/claude-haiku-5-5' },
        { model: 'anthropic/claude-sonnet-5-5' },
        { model: 'anthropic/claude-haiku-5-5' },
      ]),
      [
        { threshold: 90000, record: '90000' },
        { threshold: null, record: null },
        { threshold: 90000, record: '90000' },
      ],
    );
  });

  it('never changes an owner’s own value', () => {
    assert.deepEqual(boots([{ model: 'anthropic/claude-haiku-5-5', threshold: 150000 }]), [
      { threshold: 150000, record: null },
    ]);
    assert.deepEqual(
      boots([{ model: 'anthropic/claude-haiku-5-5' }, { model: 'anthropic/claude-sonnet-5-5', threshold: 120000 }]),
      [
        { threshold: 90000, record: '90000' },
        { threshold: 120000, record: '90000' },
      ],
    );
  });
});
