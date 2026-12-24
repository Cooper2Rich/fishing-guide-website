import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

type Story = Record<string, unknown> & {
  id: string;
  priority: number;
  passes: boolean;
  dependsOn?: string[];
};

function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const nonempty = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim());
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(nonempty);

function parseJson(source: string): unknown {
  const result: unknown = JSON.parse(source);
  const objects: Set<string>[] = [];
  // JSON.parse verifies syntax. This pass rejects duplicate keys before validation.
  for (const [token, rawKey] of source.matchAll(/("(?:\\.|[^"\\])*")\s*:|"(?:\\.|[^"\\])*"|[{}]/g)) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (rawKey) {
      const key = JSON.parse(rawKey) as string;
      const keys = objects.at(-1)!;
      requireValue(!keys.has(key), 'Duplicate JSON key: ' + key);
      keys.add(key);
    }
  }
  return result;
}

function validate(prd: unknown): Map<string, Story> {
  requireValue(isRecord(prd), 'PRD must be an object');
  for (const key of ['project', 'branchName', 'description']) {
    requireValue(nonempty(prd[key]), key + ' must be a nonempty string');
  }
  requireValue(Array.isArray(prd.userStories) && prd.userStories.length, 'userStories must be a nonempty array');
  const stories = new Map<string, Story>();
  for (const value of prd.userStories as unknown[]) {
    requireValue(isRecord(value), 'Each story must be an object');
    const { id, title, description, acceptanceCriteria, priority, passes } = value;
    requireValue(nonempty(id) && nonempty(title) && nonempty(description), 'Story id, title and description must be nonempty strings');
    requireValue(!stories.has(id), 'Duplicate story id: ' + id);
    requireValue(strings(acceptanceCriteria) && acceptanceCriteria.length, id + ': acceptanceCriteria must contain nonempty strings');
    requireValue(typeof priority === 'number' && Number.isInteger(priority) && priority > 0, id + ': priority must be a positive integer');
    requireValue(typeof passes === 'boolean', id + ': passes must be a boolean');
    requireValue(!Object.hasOwn(value, 'notes') || typeof value.notes === 'string', id + ': notes must be a string');
    if (Object.hasOwn(value, 'dependsOn')) {
      requireValue(strings(value.dependsOn), id + ': dependsOn must be an array of identifiers');
      requireValue(new Set(value.dependsOn).size === value.dependsOn.length, id + ': duplicate dependency');
    }
    stories.set(id, value as Story);
  }

  const pending = new Map([...stories].map(([id, story]) => [id, story.dependsOn?.length ?? 0]));
  const children = new Map([...stories.keys()].map(id => [id, [] as string[]]));
  for (const [id, story] of stories) {
    for (const dep of story.dependsOn ?? []) {
      const parent = stories.get(dep);
      requireValue(parent, id + ': unknown dependency ' + dep);
      requireValue(dep !== id, id + ': depends on itself');
      requireValue(!story.passes || parent.passes, id + ': passed story has unfinished dependency ' + dep);
      children.get(dep)!.push(id);
    }
  }
  const ready = [...pending].filter(([, count]) => !count).map(([id]) => id);
  for (const id of ready) {
    for (const child of children.get(id)!) {
      const count = pending.get(child)! - 1;
      pending.set(child, count);
      if (count === 0) ready.push(child);
    }
  }
  requireValue(ready.length === stories.size, 'Dependency cycle: ' + [...pending].filter(([, count]) => count).map(([id]) => id).join(', '));
  return stories;
}

function select(prd: unknown, active?: string) {
  const stories = validate(prd);
  const unfinishedDependencies = (story: Story) => (story.dependsOn ?? []).filter(dep => !stories.get(dep)!.passes);
  if (active !== undefined) {
    const story = stories.get(active);
    requireValue(story, 'Unknown active story: ' + active);
    if (story.passes) return { state: 'blocked', reason: 'Active story ' + active + ' already passes; reconcile progress first' };
    const dependencies = unfinishedDependencies(story);
    if (dependencies.length) return { state: 'blocked', reason: 'Active story ' + active + ' awaits: ' + dependencies.join(', ') };
    return { state: 'ready', story };
  }
  const ready = [...stories.values()].filter(story => !story.passes && !unfinishedDependencies(story).length);
  ready.sort((first, second) => first.priority - second.priority);
  return ready.length ? { state: 'ready', story: ready[0] } : { state: 'all_passed', count: stories.size };
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { active: { type: 'string' } } });
  requireValue(positionals.length === 1, 'Usage: node prd.ts <path> [--active <story-id>]');
  const result = select(parseJson(readFileSync(positionals[0]!, 'utf8').replace(/^\uFEFF/, '')), values.active);
  console.log(JSON.stringify(result));
  if (result.state === 'blocked') process.exitCode = 2;
} catch (error) {
  console.log(JSON.stringify({ state: 'invalid', reason: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 2;
}
