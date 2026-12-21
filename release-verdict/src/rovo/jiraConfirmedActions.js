import api, { route } from '@forge/api';

const riskLabel = 'release-risk';
const issueKeyPattern = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;
const inputOf = (payload) => payload?.payload ?? payload ?? {};
const validLabels = (labels) => Array.isArray(labels)
  && labels.every((label) => typeof label === 'string' && label.length > 0)
  && new Set(labels).size === labels.length;
const sameLabels = (left, right) => left.length === right.length
  && left.every((label) => right.includes(label));

async function readLabels(client, issueKey) {
  const response = await client.requestJira(route`/rest/api/3/issue/${issueKey}?fields=labels`);
  if (!response.ok) throw new Error('read failed');
  const labels = (await response.json())?.fields?.labels;
  if (!validLabels(labels)) throw new Error('labels unavailable');
  return labels;
}

export async function getReleaseRiskLabelState(payload = {}) {
  const { issueKey } = inputOf(payload);
  if (typeof issueKey !== 'string' || !issueKeyPattern.test(issueKey)) {
    return { status: 'blocked', summary: 'Provide the exact Jira issue key.' };
  }
  const url = '/browse/' + issueKey;
  try {
    const before = await readLabels(api.asUser(), issueKey);
    const present = before.includes(riskLabel);
    const after = present ? before : [...before, riskLabel];
    return {
      status: present ? 'no-op' : 'planned', issueKey, url, before, after,
      expectedLabels: JSON.stringify(before),
      summary: present
        ? 'The release-risk label is already on this Jira issue.'
        : 'Add the release-risk label only. Jira filters or automation that uses this label may pick up this issue.',
    };
  } catch {
    return { status: 'blocked', issueKey, url, summary: 'Could not read the Jira issue labels. Nothing changed.' };
  }
}

export async function addReleaseRiskLabel(payload = {}) {
  const { issueKey, expectedLabels, confirmed } = inputOf(payload);
  if (confirmed !== true) return { status: 'blocked', summary: 'Confirm the exact label plan before applying it. Nothing changed.' };
  if (typeof issueKey !== 'string' || !issueKeyPattern.test(issueKey)
      || typeof expectedLabels !== 'string' || expectedLabels.length > 64000) {
    return { status: 'blocked', summary: 'Provide the exact issue key and the planned before-labels. Nothing changed.' };
  }
  const url = '/browse/' + issueKey;
  const blocked = (summary) => ({ status: 'blocked', issueKey, url, summary });
  let expected;
  try { expected = JSON.parse(expectedLabels); } catch { return blocked('The prior labels are not valid. Read a fresh plan. Nothing changed.'); }
  if (!validLabels(expected)) return blocked('The prior labels are not valid. Read a fresh plan. Nothing changed.');

  let client;
  let before;
  try {
    client = api.asUser();
    before = await readLabels(client, issueKey);
  } catch {
    return blocked('Could not read the Jira issue labels. Nothing changed.');
  }
  if (!sameLabels(before, expected)) {
    return blocked('The Jira labels changed since the plan. Read and confirm a fresh plan. Nothing changed.');
  }
  if (before.includes(riskLabel)) return blocked('The release-risk label is already present. Nothing changed.');
  const after = [...before, riskLabel];
  const unverified = (summary, observed) => ({
    status: 'unverified', issueKey, url, before, after, ...(observed ? { observed } : {}), summary,
  });
  try {
    const response = await client.requestJira(route`/rest/api/3/issue/${issueKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ update: { labels: [{ add: riskLabel }] } }),
    });
    if (!response.ok) {
      return response.status >= 400 && response.status < 500 && response.status !== 408
        ? blocked('Jira rejected the label update. Verify your issue permissions and try again.')
        : unverified('Jira did not confirm the label update. Check the issue before retrying.');
    }
  } catch {
    return unverified('Jira did not confirm the label update. Check the issue before retrying.');
  }

  let observed;
  try { observed = await readLabels(client, issueKey); } catch {
    return unverified('Jira accepted the update, but the labels could not be read back. Check the issue before retrying.');
  }
  if (!sameLabels(observed, after)) {
    return unverified('Jira accepted the update, but its current labels do not match the confirmed result. Review the issue without retrying.', observed);
  }
  return { status: 'verified', issueKey, url, before, after: observed, summary: 'Added the release-risk label and verified the Jira labels.' };
}

const idPattern = /^\d{1,30}$/;
const isId = (value) => typeof value === 'string' && idPattern.test(value);

async function readStatus(client, issueKey) {
  const response = await client.requestJira(route`/rest/api/3/issue/${issueKey}?fields=status`);
  if (!response.ok) throw new Error('read failed');
  const status = (await response.json())?.fields?.status;
  if (!isId(status?.id) || typeof status.name !== 'string') throw new Error('status unavailable');
  return { id: status.id, name: status.name };
}

async function readTransitionOptions(client, issueKey) {
  const response = await client.requestJira(route`/rest/api/3/issue/${issueKey}/transitions?expand=transitions.fields`);
  if (!response.ok) throw new Error('read failed');
  const transitions = (await response.json())?.transitions;
  if (!Array.isArray(transitions)) throw new Error('transitions unavailable');
  return transitions.filter((item) => isId(item?.id) && isId(item?.to?.id)
    && typeof item.name === 'string' && typeof item.to.name === 'string'
    && item.isAvailable !== false && item.isConditional !== true
    && item.fields && typeof item.fields === 'object' && !Array.isArray(item.fields)
    && !item.hasScreen && !Object.values(item.fields).some((field) => field?.required))
    .map(({ id, name, to }) => ({ id, name, to: { id: to.id, name: to.name } }));
}

export async function getReleaseTransitionPlan(payload = {}) {
  const { issueKey, transitionId } = inputOf(payload);
  if (typeof issueKey !== 'string' || !issueKeyPattern.test(issueKey)) {
    return { status: 'blocked', summary: 'Provide the exact Jira issue key.' };
  }
  const url = '/browse/' + issueKey;
  try {
    const client = api.asUser();
    const before = await readStatus(client, issueKey);
    const options = (await readTransitionOptions(client, issueKey)).filter((item) => item.to.id !== before.id);
    const selected = options.find((item) => item.id === transitionId);
    if (!selected) {
      return { status: 'blocked', issueKey, url, before, options, summary: options.length
        ? 'Choose one available workflow transition. Nothing changed.'
        : 'No compatible workflow transition is available. Nothing changed.' };
    }
    return {
      status: 'planned', issueKey, url, transitionId: selected.id, transitionName: selected.name,
      before, after: selected.to, expectedStatusId: before.id, expectedDestinationStatusId: selected.to.id,
      summary: 'This requests only the selected status transition. Jira workflow rules may trigger automation.',
    };
  } catch {
    return { status: 'blocked', issueKey, url, summary: 'Could not read the Jira status and available transitions. Nothing changed.' };
  }
}

export async function transitionReleaseIssue(payload = {}) {
  const { issueKey, transitionId, expectedStatusId, expectedDestinationStatusId, confirmed } = inputOf(payload);
  if (confirmed !== true) return { status: 'blocked', summary: 'Confirm the exact status plan before applying it. Nothing changed.' };
  if (typeof issueKey !== 'string' || !issueKeyPattern.test(issueKey)
      || ![transitionId, expectedStatusId, expectedDestinationStatusId].every(isId)
      || expectedStatusId === expectedDestinationStatusId) {
    return { status: 'blocked', summary: 'Provide the exact issue and a non-no-op status plan. Nothing changed.' };
  }

  const url = '/browse/' + issueKey;
  const blocked = (summary) => ({ status: 'blocked', issueKey, url, summary });
  let client;
  let before;
  let selected;
  try {
    client = api.asUser();
    before = await readStatus(client, issueKey);
    if (before.id !== expectedStatusId) return blocked('The Jira status changed since the plan. Read and confirm a fresh plan. Nothing changed.');
    selected = (await readTransitionOptions(client, issueKey)).find((item) => item.id === transitionId);
    if (!selected || selected.to.id !== expectedDestinationStatusId) {
      return blocked('The approved workflow transition is no longer available as planned. Nothing changed.');
    }
    const latest = await readStatus(client, issueKey);
    if (latest.id !== before.id) return blocked('The Jira status changed during verification. Nothing changed.');
  } catch {
    return blocked('Could not check the Jira status and workflow transition. Nothing changed.');
  }
  const after = selected.to;
  const unverified = (summary, observed) => ({
    status: 'unverified', issueKey, url, before, after, ...(observed ? { observed } : {}), summary,
  });
  try {
    const response = await client.requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transition: { id: transitionId } }),
    });
    if (!response.ok) {
      return response.status >= 400 && response.status < 500 && response.status !== 408
        ? blocked('Jira rejected the workflow transition. Check the issue and its workflow rules.')
        : unverified('Jira did not confirm the workflow transition. Check the issue before retrying.');
    }
  } catch {
    return unverified('Jira did not confirm the workflow transition. Check the issue before retrying.');
  }
  let observed;
  try { observed = await readStatus(client, issueKey); } catch {
    return unverified('Jira accepted the transition, but the new status could not be read back. Check the issue before retrying.');
  }
  if (observed.id !== after.id) {
    return unverified('Jira accepted the transition, but the current status does not match the confirmed result. Review the issue without retrying.', observed);
  }
  return { status: 'verified', issueKey, url, before, after: observed, summary: 'Applied the selected workflow transition and verified the Jira status.' };
}

const validComment = (text) => typeof text === 'string' && text.length > 0 && text.length <= 3000
  && text.trim() === text && !/[\u0000-\u0009\u000B-\u001F\u007F]/.test(text);
const commentBody = (text) => ({
  type: 'doc', version: 1,
  content: text.split('\n').map((line) => ({
    type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [],
  })),
});
const commentTextOf = (body) => Array.isArray(body?.content) && body.content.every((item) => item?.type === 'paragraph'
  && (item.content === undefined || (Array.isArray(item.content)
    && item.content.every((piece) => piece?.type === 'text' && typeof piece.text === 'string'))))
  ? body.content.map((item) => (item.content || []).map((piece) => piece.text).join('')).join('\n') : null;

async function readCommentState(client, issueKey, commentText) {
  const response = await client.requestJira(route`/rest/api/3/issue/${issueKey}/comment?startAt=0&maxResults=100&orderBy=created`);
  if (!response.ok) throw new Error('read failed');
  const page = await response.json();
  if (!Array.isArray(page?.comments) || page.total !== page.comments.length || page.startAt !== 0
      || page.comments.some((item) => !isId(item?.id) || typeof item.updated !== 'string')) {
    throw new Error('comments incomplete');
  }
  return {
    count: page.total,
    duplicate: page.comments.some((item) => commentTextOf(item.body) === commentText),
    expectedComments: JSON.stringify([commentText, page.comments.map((item) => [item.id, item.updated])]),
  };
}

export async function getReleaseCommentPlan(payload = {}) {
  const { issueKey, commentText } = inputOf(payload);
  if (typeof issueKey !== 'string' || !issueKeyPattern.test(issueKey) || !validComment(commentText)) {
    return { status: 'blocked', summary: 'Provide an exact Jira issue key and plain-text comment up to 3,000 characters.' };
  }
  const url = '/browse/' + issueKey;
  try {
    const state = await readCommentState(api.asUser(), issueKey, commentText);
    if (state.duplicate) return { status: 'no-op', issueKey, url, summary: 'An identical visible comment already exists. Nothing changed.' };
    return {
      status: 'planned', issueKey, url, expectedComments: state.expectedComments,
      before: { visibleCommentCount: state.count, matchingComment: false },
      after: { visibleCommentCount: state.count + 1, addedComment: commentText },
      summary: 'Add exactly this comment with the issue’s normal comment visibility. People following the issue may be notified.',
    };
  } catch {
    return { status: 'blocked', issueKey, url, summary: 'Could not verify the complete visible comment list. Nothing changed.' };
  }
}

export async function addReleaseComment(payload = {}) {
  const { issueKey, commentText, expectedComments, confirmed } = inputOf(payload);
  if (confirmed !== true) return { status: 'blocked', summary: 'Confirm the exact comment and issue before adding it. Nothing changed.' };
  if (typeof issueKey !== 'string' || !issueKeyPattern.test(issueKey) || !validComment(commentText)
      || typeof expectedComments !== 'string' || expectedComments.length > 20000) {
    return { status: 'blocked', summary: 'Provide the exact issue, comment, and original comment plan. Nothing changed.' };
  }
  const url = '/browse/' + issueKey;
  const blocked = (summary) => ({ status: 'blocked', issueKey, url, summary });
  let client;
  let state;
  try {
    client = api.asUser();
    state = await readCommentState(client, issueKey, commentText);
  } catch {
    return blocked('Could not verify the complete visible comment list. Nothing changed.');
  }
  if (state.duplicate) return blocked('An identical visible comment already exists. Nothing changed.');
  if (state.expectedComments !== expectedComments) {
    return blocked('The comment text or issue comments changed since the plan. Read and confirm a fresh plan. Nothing changed.');
  }
  const unverified = (summary) => ({ status: 'unverified', issueKey, url, summary });
  let id;
  try {
    const response = await client.requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: commentBody(commentText) }),
    });
    if (!response.ok) {
      return response.status >= 400 && response.status < 500 && response.status !== 408
        ? blocked('Jira rejected the comment. Check the issue and your comment permissions.')
        : unverified('Jira did not confirm the comment. Check the issue before retrying.');
    }
    id = (await response.json())?.id;
  } catch {
    return unverified('Jira did not confirm the comment. Check the issue before retrying.');
  }
  if (!isId(id)) return unverified('Jira accepted the comment but did not provide a usable ID. Check the issue before retrying.');
  try {
    const response = await client.requestJira(route`/rest/api/3/issue/${issueKey}/comment/${id}`);
    if (!response.ok) throw new Error('read failed');
    const comment = await response.json();
    if (comment.id !== id || commentTextOf(comment.body) !== commentText) throw new Error('read-back mismatch');
  } catch {
    return unverified('Jira accepted the comment, but its exact text could not be verified. Check the issue before retrying.');
  }
  return {
    status: 'verified', issueKey, id, url: url + '?focusedCommentId=' + id,
    after: { addedComment: commentText }, summary: 'Added the exact comment and verified it in Jira.',
  };
}
