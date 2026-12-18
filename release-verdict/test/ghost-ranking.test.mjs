import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMatch,
  isGhostOwnedVerdictPage,
  isHistoricalIssueExcluded,
} from '../src/resolvers/ghost-matching.mjs';

test('specific double-charge rollback evidence outranks weak payment overlap', () => {
  const keywords = ['one', 'click', 'payment'];
  const incident = analyzeMatch(
    'March Incident: One-Click Payment Double Charge and Rollback. Regression test required.',
    keywords,
  );
  const weak = analyzeMatch('Payment service API configuration notes.', keywords);

  assert.ok(incident.score > weak.score);
  assert.ok(incident.matchedRisks.includes('double'));
  assert.ok(incident.matchedRisks.includes('rollback'));
});

test('historical search excludes current issue, selected release tickets, and matching fix versions', () => {
  const exclusions = {
    currentIssueKey: 'KAN-4',
    excludedIssueKeys: ['KAN-7'],
    fixVersionIds: ['42'],
    fixVersionNames: ['Shopping App v2.0'],
  };

  assert.equal(isHistoricalIssueExcluded({ key: 'KAN-4' }, exclusions), true);
  assert.equal(isHistoricalIssueExcluded({ key: 'KAN-7' }, exclusions), true);
  assert.equal(isHistoricalIssueExcluded({
    key: 'KAN-1',
    fields: { fixVersions: [{ id: '42', name: 'Shopping App v2.0' }] },
  }, exclusions), true);
  assert.equal(isHistoricalIssueExcluded({
    key: 'KAN-12',
    fields: { fixVersions: [] },
  }, exclusions), false);
});

test('historical search excludes this app’s saved verdict pages', () => {
  assert.equal(isGhostOwnedVerdictPage('Release Verdict - KAN - Shopping App'), true);
  assert.equal(isGhostOwnedVerdictPage('March double-charge incident postmortem'), false);
});
