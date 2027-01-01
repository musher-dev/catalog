/**
 * The hosted Hermes agent compresses below Claude Haiku 5.5's 100k price step
 * (catalog#172). While the agent's model is Haiku 5.5, bare or as the gateway
 * names it, the boot command writes `compression.threshold_tokens: 90000` and
 * records it; it clears only a value it wrote once the model changes, and never
 * touches an owner's own value. This test runs the boot command itself.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Agent } from './lib/start-command.ts';

interface Boot {
  model: string;
  /** What someone set as the threshold before this start. */
  threshold?: number;
}
interface Outcome {
  threshold: number | null | 'absent';
  record: string | null;
}

/** Starts one agent again and again, and reports the threshold and the record after each start. */
function boots(steps: readonly Boot[]): Outcome[] {
  const agent = new Agent('harnesses/templates/musher-agent-hermes/.musher/components/hermes-agent.yaml', {
    llmBaseURL: 'https://models.example.com/v1',
    llmAPIKey: 'value-of-the-model-key',
  });
  return steps.map(({ model, threshold }) => {
    if (threshold !== undefined) {
      agent.edit((config) => { config.compression = { ...config.compression, threshold_tokens: threshold }; });
    }
    const { config, files } = agent.start({ llmModel: model });
    return {
      threshold: 'threshold_tokens' in config.compression ? config.compression.threshold_tokens : 'absent',
      record: files['musher-compression-threshold'] ?? null,
    };
  });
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
