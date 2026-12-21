import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = (source) => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const source = readFileSync(new URL('../src/rovo/jiraConfirmedActions.js', import.meta.url), 'utf8');
const mock = code(`
  let state;
  export function scenario(responses) {
    state = { responses: [...responses], calls: [] };
    return state.calls;
  }
  export default {
    asUser() {
      return { requestJira: async (...args) => {
        state.calls.push(args);
        const result = state.responses.shift();
        if (!result || result.error) throw new Error('mock Jira failure');
        return { ok: result.status < 400, status: result.status, json: async () => result.body };
      } };
    },
    asApp() { throw new Error('Must use viewer identity'); },
  };
  export const route = (parts, ...values) => parts.reduce((path, part, index) =>
    path + part + (index < values.length ? encodeURIComponent(values[index]) : ''), '');
`);
const { scenario } = await import(mock);
const { getReleaseRiskLabelState, addReleaseRiskLabel, getReleaseTransitionPlan, transitionReleaseIssue, getReleaseCommentPlan, addReleaseComment } = await import(
  code(source.replace("'@forge/api'", JSON.stringify(mock)))
);
const labels = (...values) => ({ status: 200, body: { fields: { labels: values } } });
const input = { issueKey: 'KAN-4', expectedLabels: '["payment"]', confirmed: true };

test('label preview reads exactly one issue and returns exact before and after', async () => {
  const calls = scenario([labels('payment')]);
  const result = await getReleaseRiskLabelState({ payload: { issueKey: 'KAN-4' } });
  assert.equal(result.status, 'planned');
  assert.deepEqual(result.before, ['payment']);
  assert.deepEqual(result.after, ['payment', 'release-risk']);
  assert.equal(result.expectedLabels, '["payment"]');
  assert.deepEqual(calls, [['/rest/api/3/issue/KAN-4?fields=labels']]);
});

test('label action rejects unconfirmed strings, invalid keys and invalid snapshots without Jira calls', async () => {
  const calls = scenario([]);
  for (const override of [{ confirmed: 'true' }, { confirmed: false }, { issueKey: '../KAN-4' }, { expectedLabels: 'bad' }, { expectedLabels: '["payment","payment"]' }]) {
    assert.equal((await addReleaseRiskLabel({ ...input, ...override })).status, 'blocked');
  }
  assert.deepEqual(calls, []);
});

test('stale snapshots and no-op labels never send a PUT', async () => {
  for (const [actual, expectedLabels] of [[labels('changed'), input.expectedLabels], [labels('release-risk'), '["release-risk"]']]) {
    const calls = scenario([actual]);
    assert.equal((await addReleaseRiskLabel({ ...input, expectedLabels })).status, 'blocked');
    assert.equal(calls.length, 1);
  }
});

test('label write is additive only and verified through exact read-back', async () => {
  const calls = scenario([labels('payment'), { status: 204 }, labels('release-risk', 'payment')]);
  const result = await addReleaseRiskLabel({ payload: input });
  assert.equal(result.status, 'verified');
  assert.deepEqual(calls.map(([path, options]) => [path, options?.method || 'GET']), [
    ['/rest/api/3/issue/KAN-4?fields=labels', 'GET'],
    ['/rest/api/3/issue/KAN-4', 'PUT'],
    ['/rest/api/3/issue/KAN-4?fields=labels', 'GET'],
  ]);
  assert.deepEqual(JSON.parse(calls[1][1].body), { update: { labels: [{ add: 'release-risk' }] } });
});

test('Jira errors do not imply success and ambiguous outcomes do not retry the PUT', async () => {
  for (const [responses, status, callCount] of [
    [[labels('payment'), { status: 403 }], 'blocked', 2],
    [[labels('payment'), { status: 503 }], 'unverified', 2],
    [[labels('payment'), { error: true }], 'unverified', 2],
    [[labels('payment'), { status: 204 }, { status: 403 }], 'unverified', 3],
    [[labels('payment'), { status: 204 }, labels('other', 'release-risk')], 'unverified', 3],
  ]) {
    const calls = scenario(responses);
    assert.equal((await addReleaseRiskLabel(input)).status, status);
    assert.equal(calls.length, callCount);
    assert.equal(calls.filter(([, options]) => options?.method === 'PUT').length, 1);
  }
});


const jiraStatus = (id, name) => ({ status: 200, body: { fields: { status: { id, name } } } });
const issueTransitions = (...transitions) => ({ status: 200, body: { transitions } });
const toDone = { id: '31', name: 'Close', to: { id: '3', name: 'Done' }, fields: {} };
const toSelf = { id: '22', name: 'Stay', to: { id: '2', name: 'In Progress' }, fields: {} };
const from = jiraStatus('2', 'In Progress');
const done = jiraStatus('3', 'Done');
const transition = { issueKey: 'KAN-4', transitionId: '31', expectedStatusId: '2', expectedDestinationStatusId: '3', confirmed: true };

test('transition discovery uses only viewer reads and excludes transitions needing extra input', async () => {
  const calls = scenario([from, issueTransitions(toDone, toSelf, { ...toDone, id: '40', hasScreen: true })]);
  const result = await getReleaseTransitionPlan({ issueKey: 'KAN-4' });
  assert.equal(result.status, 'blocked');
  assert.deepEqual(result.options.map(({ id }) => id), ['31']);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(([, options]) => !options));
  scenario([from, issueTransitions(toDone)]);
  const plan = await getReleaseTransitionPlan(transition);
  assert.equal(plan.status, 'planned');
  assert.deepEqual(plan.before, { id: '2', name: 'In Progress' });
  assert.deepEqual(plan.after, { id: '3', name: 'Done' });
});

test('transition write rejects missing confirmation, a self-transition, workflow drift and status drift', async () => {
  for (const [input, mocked, reads] of [
    [{ ...transition, confirmed: 'true' }, [], 0],
    [{ ...transition, expectedDestinationStatusId: '2' }, [], 0],
    [transition, [done], 1],
    [transition, [from, issueTransitions({ ...toDone, to: toSelf.to })], 2],
    [transition, [from, issueTransitions(toDone), done], 3],
  ]) {
    const calls = scenario(mocked);
    assert.equal((await transitionReleaseIssue(input)).status, 'blocked');
    assert.equal(calls.length, reads);
    assert.ok(calls.every(([, options]) => !options));
  }
});

test('transition sends only the exact ID and verifies new status; mismatch and failed POST never retry', async () => {
  for (const [tail, expected] of [
    [[{ status: 204 }, done], 'verified'],
    [[{ status: 204 }, from], 'unverified'],
    [[{ error: true }], 'unverified'],
    [[{ status: 403 }], 'blocked'],
  ]) {
    const calls = scenario([from, issueTransitions(toDone), from, ...tail]);
    assert.equal((await transitionReleaseIssue(transition)).status, expected);
    const writes = calls.filter(([, options]) => options?.method === 'POST');
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0], '/rest/api/3/issue/KAN-4/transitions');
    assert.deepEqual(JSON.parse(writes[0][1].body), { transition: { id: '31' } });
  }
});


const commentText = 'Confirmed release note.\nCheck QA.';
const commentDoc = { version: 1, type: 'doc', content: commentText.split('\n').map((text) =>
  ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
const existingComments = (...comments) => ({ status: 200, body: { startAt: 0, total: comments.length, comments } });
const commentInput = { issueKey: 'KAN-4', commentText, confirmed: true, expectedComments: JSON.stringify([commentText, []]) };

test('comment plans are read-only, show exact text, and refuse identical or incomplete visible lists', async () => {
  const calls = scenario([existingComments()]);
  const result = await getReleaseCommentPlan(commentInput);
  assert.equal(result.status, 'planned');
  assert.equal(result.after.addedComment, commentText);
  assert.equal(result.expectedComments, commentInput.expectedComments);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], undefined);
  scenario([existingComments({ id: '8', updated: 'now', body: commentDoc })]);
  assert.equal((await getReleaseCommentPlan(commentInput)).status, 'no-op');
  scenario([{ status: 200, body: { startAt: 0, total: 101, comments: [] } }]);
  assert.equal((await getReleaseCommentPlan(commentInput)).status, 'blocked');
});

test('comment write rejects unconfirmed, edited text and changed baseline before POST', async () => {
  for (const [input, states, count] of [
    [{ ...commentInput, confirmed: false }, [], 0],
    [{ ...commentInput, commentText: 'Changed text.' }, [existingComments()], 1],
    [commentInput, [existingComments({ id: '8', updated: 'now', body: {} })], 1],
  ]) {
    const calls = scenario(states);
    assert.equal((await addReleaseComment(input)).status, 'blocked');
    assert.equal(calls.length, count);
    assert.ok(calls.every(([, options]) => !options));
  }
});

test('comment write is exact plain-text ADF and verifies the returned ID through a GET, without retrying', async () => {
  for (const [tail, status] of [
    [[{ status: 201, body: { id: '8' } }, { status: 200, body: { id: '8', body: commentDoc } }], 'verified'],
    [[{ status: 201, body: { id: '8' } }, { status: 200, body: { id: '9', body: commentDoc } }], 'unverified'],
    [[{ error: true }], 'unverified'],
  ]) {
    const calls = scenario([existingComments(), ...tail]);
    assert.equal((await addReleaseComment(commentInput)).status, status);
    assert.equal(calls.filter(([, options]) => options?.method === 'POST').length, 1);
    assert.deepEqual(JSON.parse(calls[1][1].body), { body: commentDoc });
    if (tail.length === 2) assert.deepEqual(calls[2], ['/rest/api/3/issue/KAN-4/comment/8']);
  }
});
