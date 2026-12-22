import { createHash } from 'node:crypto';

// A rehearsal must not overwrite the evidence or email capture of another worktree.
const workspace = createHash('sha256').update(process.cwd()).digest('hex').slice(0, 16);
export const artifactPrefix = `/tmp/property-listify-b04-${workspace}`;
export const emailCapture = `${artifactPrefix}-email-capture.jsonl`;
