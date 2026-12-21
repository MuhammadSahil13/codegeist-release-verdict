import test from 'node:test';
import assert from 'node:assert/strict';
import {
  affectedOwnerTeamLabels,
  dashboardVersionSelection,
  releaseFeedState,
} from '../src/dashboard/presentation.mjs';

test('dashboard opens the active demo release only when available, and preserves explicit selections', () => {
  const versions = [{ id: '42', name: 'Shopping App v2.0' }];

  assert.equal(dashboardVersionSelection(versions, undefined), '42');
  assert.equal(dashboardVersionSelection([{ ...versions[0], released: true }]), '');
  assert.equal(dashboardVersionSelection([{ ...versions[0], archived: true }]), '');
  assert.equal(dashboardVersionSelection([{ id: '9', name: 'Actual project release' }]), '');
  assert.equal(dashboardVersionSelection(versions, ''), '');
  assert.equal(dashboardVersionSelection(versions, '42'), '42');
  assert.equal(dashboardVersionSelection(versions, 'missing'), '');
});

test('feed waits for live historical evidence before showing an empty state', () => {
  const base = {
    loading: false,
    historyLoading: true,
    verdictLoading: false,
    hasItems: false,
    historicalStatus: null,
    verdictStatus: 'pending',
    graphPartial: false,
  };

  assert.equal(releaseFeedState(base), 'loading');
  assert.equal(releaseFeedState({
    ...base,
    historyLoading: false,
    historicalStatus: 'unavailable',
  }), 'unavailable');
  assert.equal(releaseFeedState({
    ...base,
    historyLoading: false,
    historicalStatus: 'ready',
  }), 'empty');
});

test('incomplete graph or history data cannot be presented as an empty feed', () => {
  const base = {
    loading: false,
    historyLoading: false,
    verdictLoading: false,
    hasItems: false,
    historicalStatus: 'partial',
    verdictStatus: 'pending',
    graphPartial: false,
  };

  assert.equal(releaseFeedState(base), 'partial');
  assert.equal(releaseFeedState({ ...base, historicalStatus: 'ready', graphPartial: true }), 'partial');
  assert.equal(releaseFeedState({
    ...base,
    historicalStatus: 'ready',
    graphPartial: false,
    dataUnavailable: true,
  }), 'unavailable');
});

test('team labels render only memberships verified for the affected account IDs', () => {
  const visible = [{ ownerId: 'a', name: 'Sam' }, { ownerId: 'b', name: 'Sam' }, { name: 'Unassigned' }];
  const enriched = [
    { ownerId: 'a', teams: [{ name: 'Payments' }, { name: 'Payments' }, { name: ' ' }] },
    { ownerId: 'b', teams: [] },
    { ownerId: 'not-in-this-view', teams: [{ name: 'Unrelated team' }] },
    { teams: [{ name: 'Do not infer a membership' }] },
  ];
  assert.deepEqual(affectedOwnerTeamLabels(visible, enriched), [
    { ownerId: 'a', name: 'Sam', teams: ['Payments'] },
  ]);
  assert.deepEqual(affectedOwnerTeamLabels(visible, []), []);
});
