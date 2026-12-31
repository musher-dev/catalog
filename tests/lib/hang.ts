/**
 * The one limit on how long a test waits for what should end by itself: a process, or an event.
 *
 * It exists only to turn a hang into a failure that names what hung, so it is far longer than anything here takes on
 * the busiest machine. A tighter one fails when the machine is slow and not when the code is wrong.
 * `tests/hang.test.ts` holds every test to it. A time that is itself what a test checks is no hang limit, and
 * stays in that test.
 */
import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from 'node:child_process';

export const HANG_MS = 180_000;

type Options = Omit<SpawnSyncOptions, 'encoding' | 'timeout'>;

/** Runs a process to its end, and throws when it has none. Any other outcome, a failure too, is the caller's to judge. */
export function run(command: string, args: readonly string[], options: Options = {}): SpawnSyncReturns<string> {
  const done = spawnSync(command, args, { ...options, encoding: 'utf8', timeout: HANG_MS, killSignal: 'SIGKILL' });
  if ((done.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT') {
    throw new Error(`${command} did not end within ${HANG_MS / 1000} s\n${done.stderr}`);
  }
  return done;
}

/** What a process that must succeed prints. */
export function output(command: string, args: readonly string[], options: Options = {}): string {
  const done = run(command, args, options);
  if (done.status !== 0) throw new Error(`${command} failed: ${done.error?.message ?? done.stderr}`);
  return done.stdout;
}

/** Waits for an event, and throws when it does not come. */
export async function within<T>(event: Promise<T>, what: string): Promise<T> {
  let limit: NodeJS.Timeout | undefined;
  const hung = new Promise<never>((_, no) => {
    // Without a hold on the process: when nothing else is left to wait for, the test runner says so at once.
    limit = setTimeout(() => no(new Error(`${what} did not come within ${HANG_MS / 1000} s`)), HANG_MS).unref();
  });
  try {
    return await Promise.race([event, hung]);
  } finally {
    clearTimeout(limit);
  }
}
