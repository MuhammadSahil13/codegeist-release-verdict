export function dashboardVersionSelection(versions, requestedVersionId) {
  if (!requestedVersionId) return '';
  return versions.some((version) => version.id === requestedVersionId)
    ? requestedVersionId
    : '';
}

export function releaseFeedState({
  loading,
  historyLoading,
  verdictLoading,
  hasItems,
  historicalStatus,
  verdictStatus,
  graphPartial,
  dataUnavailable,
}) {
  if (loading || historyLoading || verdictLoading) return 'loading';
  if (dataUnavailable || historicalStatus === 'unavailable' || verdictStatus === 'unavailable') {
    return 'unavailable';
  }
  if (historicalStatus === 'partial' || graphPartial) return 'partial';
  return hasItems ? 'ready' : 'empty';
}
