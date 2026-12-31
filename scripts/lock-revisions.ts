/**
 * `npm run revisions:lock`: rewrite `revisions.json` from the tree, after a
 * document's revision is raised, a document is added, or one is removed.
 *
 * It refuses, and writes nothing, when a document's text changed at a revision
 * the ledger already records: that is the change an environment would refuse
 * (see `tests/lib/revisions.ts`), and recording it would hide it. It refuses as well
 * when a component changed and its item's blueprint kept its revision, because
 * nobody would then deploy the change. Raise the revision and run it again.
 */
import { lock } from '../tests/lib/revisions.ts';

lock();
