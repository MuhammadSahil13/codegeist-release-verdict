export function courtroomRiskBadge({ blast, historicalRisk, loading, historyLoading, error }) {
  // Still fetching: show a loading state, never a transient UNKNOWN badge.
  if (!error && (loading || historyLoading || (blast && !historicalRisk))) return 'LOADING';
  if (error || !blast?.findings) return 'UNKNOWN';

  const findings = blast.findings;
  const historicalLevel = historicalRisk?.highestRisk?.riskLevel;
  if (findings.activeBlockers.length || historicalLevel === 'HIGH') return 'HIGH';
  if (findings.blockedItems.length || historicalLevel === 'MEDIUM') return 'MEDIUM';
  if (!historicalRisk || historicalRisk.status === 'unavailable' || historicalRisk.status === 'partial') {
    return 'UNKNOWN';
  }
  return 'LOW';
}
