import test from 'node:test';
import assert from 'node:assert/strict';
import { courtroomRiskBadge } from '../src/dashboard/risk.mjs';
import { ghostStoryRisk } from '../src/dashboard/presentation.mjs';

const blast = {
  findings: {
    activeBlockers: [],
    blockedItems: [],
  },
};

test('courtroom badge reflects current blockers even after a verdict is saved', () => {
  assert.equal(courtroomRiskBadge({
    blast: { findings: { activeBlockers: [{ key: 'KAN-1' }], blockedItems: [] } },
    historicalRisk: { status: 'ready', highestRisk: null },
    loading: false,
    historyLoading: false,
    error: null,
  }), 'HIGH');
});

test('incomplete risk scans do not produce a reassuring low badge', () => {
  assert.equal(courtroomRiskBadge({
    blast,
    historicalRisk: { status: 'partial', highestRisk: null },
    loading: false,
    historyLoading: false,
    error: null,
  }), 'UNKNOWN');
});

test('complete live data without blockers or history can be low risk', () => {
  assert.equal(courtroomRiskBadge({
    blast,
    historicalRisk: { status: 'ready', highestRisk: null },
    loading: false,
    historyLoading: false,
    error: null,
  }), 'LOW');
});

test('a partial release scan cannot display a low-risk Ghost badge', () => {
  assert.equal(ghostStoryRisk({
    loading: false,
    historyLoading: false,
    error: null,
    graph: {},
    historicalRisk: {
      status: 'partial',
      highestRisk: { riskLevel: 'LOW' },
    },
  }), 'UNKNOWN');
});
