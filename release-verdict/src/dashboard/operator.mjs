const surfaces = {
  '': ['Home', 'readiness'],
  butterfly: ['Blast Radius', 'blockers'],
  ghost: ['Past Risk Check', 'history'],
  courtroom: ['Courtroom', 'verdict'],
  'judge-tools': ['Tools', 'setup'],
  advisor: ['Advisor', 'readiness'],
};

export function advisorSurface(panel) {
  const [label, tab] = Object.hasOwn(surfaces, panel) ? surfaces[panel] : surfaces[''];
  return { label, tab };
}

export function operatorTrace({ graph, blast, evidence, verdict, loading, verdictLoading, error }) {
  const dependency = loading ? 'Checking' : !graph ? 'Unavailable'
    : graph.partial || graph.limited || blast?.uncertainReleaseDate || blast?.cycles?.length
      ? 'Partial' : 'Checked';
  const history = loading || evidence?.state === 'scanning' ? 'Checking'
    : evidence?.state === 'unavailable' || !graph ? 'Unavailable'
      : evidence?.state === 'pending' || evidence?.state === undefined ? 'Waiting'
        : evidence?.state === 'complete' ? 'Checked' : 'Partial';
  const record = loading || verdictLoading ? 'Checking' : !graph ? 'Unavailable'
    : verdict?.status === 'saved' && verdict.url ? 'Found'
      : verdict?.status === 'pending' ? 'Not saved' : 'Unavailable';
  const steps = [
    { label: 'Read Jira and trace dependencies', state: dependency, panel: 'butterfly' },
    { label: 'Scan for past incidents', state: history, panel: 'ghost', detail: evidence?.coverageLabel },
    { label: 'Find the saved Confluence verdict', state: record, panel: 'courtroom' },
  ];
  const finished = Boolean(error || !steps.some(({ state }) => state === 'Checking' || state === 'Waiting'));
  const partial = !!error || steps.some(({ state }) => state === 'Partial' || state === 'Unavailable');
  return { steps, finished, partial };
}
