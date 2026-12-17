import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.150',
  borderRadius: 'border.radius.100',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});

const riskAppearance = (level) => {
  if (level === 'HIGH') return 'removed';
  if (level === 'MEDIUM') return 'moved';
  if (level === 'UNKNOWN') return 'inprogress';
  return 'success';
};

const sourceLabel = (source) => ({
  VERDICT: 'Prior Verdict',
  CONFLUENCE: 'Confluence',
  JIRA: 'Past Jira Ticket',
}[source] || source);

const App = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [mitigationNote, setMitigationNote] = useState('');
  const [savingMitigation, setSavingMitigation] = useState(false);

  const scanHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke('getIssueHistory');
      if (result?.error) {
        setError(result.error);
      } else {
        setData(result);
        setMitigationNote(result?.mitigation?.note || '');
      }
    } catch (requestError) {
      setError(requestError?.message || 'The historical scan failed.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    scanHistory();
  }, [scanHistory]);

  const saveMitigation = async (acknowledged) => {
    setSavingMitigation(true);
    setError(null);
    try {
      const result = await invoke('saveMitigation', {
        acknowledged,
        note: mitigationNote,
      });
      if (result?.error) {
        setError(result.error);
      } else {
        setData((current) => current
          ? { ...current, mitigation: result.mitigation }
          : current);
      }
    } catch (requestError) {
      setError(requestError?.message || 'The mitigation note could not be saved.');
    } finally {
      setSavingMitigation(false);
    }
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Checking Jira and Confluence history...</Text>
      </Inline>
    );
  }

  if (error) {
    return (
      <Stack space="space.100">
        <SectionMessage appearance="error" title="Ghost scan failed">
          <Text>{error}</Text>
        </SectionMessage>
        <Button onClick={scanHistory}>Retry scan</Button>
      </Stack>
    );
  }

  if (!data) return null;

  const {
    issue,
    keywords,
    riskLevel,
    headline,
    findings,
    confluenceStatus,
    mitigation,
    actionPrompt,
  } = data;
  const acknowledged = Boolean(mitigation?.acknowledged);
  const bannerAppearance = acknowledged
    ? 'success'
    : riskLevel === 'HIGH'
      ? 'error'
      : riskLevel === 'LOW'
        ? 'confirmation'
        : 'warning';

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h3">Ghost of Projects Past</Heading>
          <Lozenge appearance={acknowledged ? 'success' : riskAppearance(riskLevel)}>
            {acknowledged ? 'MITIGATION RECORDED' : `${riskLevel} HISTORICAL RISK`}
          </Lozenge>
        </Inline>
        <Button appearance="subtle" onClick={scanHistory}>Re-scan</Button>
      </Inline>

      <SectionMessage appearance={bannerAppearance} title={headline}>
        <Text>{actionPrompt}</Text>
        {acknowledged && mitigation?.note ? <Text>Mitigation: {mitigation.note}</Text> : null}
      </SectionMessage>

      {confluenceStatus !== 'ok' ? (
        <SectionMessage appearance="warning" title="Confluence history was not available">
          <Text>
            This result is incomplete ({confluenceStatus}). Do not treat the Jira-only scan as
            confirmation that no historical risk exists.
          </Text>
        </SectionMessage>
      ) : null}

      {findings.length ? (
        <Stack space="space.100">
          <Heading as="h4">Historical evidence ({findings.length})</Heading>
          {findings.map((finding) => (
            <Box key={`${finding.source}-${finding.id}`} xcss={cardStyle}>
              <Stack space="space.075">
                <Inline space="space.100" alignBlock="center" spread="space-between">
                  {finding.url
                    ? <Link href={finding.url} openNewTab>{finding.title}</Link>
                    : <Text>{finding.title}</Text>}
                  <Inline space="space.050" alignBlock="center">
                    <Lozenge appearance="default">{sourceLabel(finding.source)}</Lozenge>
                    <Lozenge appearance={riskAppearance(finding.severity)}>{finding.severity}</Lozenge>
                  </Inline>
                </Inline>
                <Text>{finding.snippet}</Text>
                <Inline space="space.050" alignBlock="center">
                  {finding.matchedRisks.map((risk) => (
                    <Lozenge key={`risk-${risk}`} appearance="removed">{risk}</Lozenge>
                  ))}
                  {finding.matchedKeywords.map((keyword) => (
                    <Lozenge key={`keyword-${keyword}`} appearance="default">{keyword}</Lozenge>
                  ))}
                </Inline>
              </Stack>
            </Box>
          ))}
        </Stack>
      ) : null}

      {findings.length ? (
        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Heading as="h4">Mitigation check</Heading>
            <Textfield
              name="mitigationNote"
              placeholder="Describe the regression test or mitigation"
              value={mitigationNote}
              onChange={(event) => setMitigationNote(event.target.value)}
            />
            <Inline space="space.100">
              <Button
                appearance="primary"
                isLoading={savingMitigation}
                onClick={() => saveMitigation(true)}
              >
                {acknowledged ? 'Update mitigation' : 'Record mitigation'}
              </Button>
              {acknowledged ? (
                <Button
                  appearance="subtle"
                  isDisabled={savingMitigation}
                  onClick={() => saveMitigation(false)}
                >
                  Reopen warning
                </Button>
              ) : null}
            </Inline>
          </Stack>
        </Box>
      ) : null}

      <Inline space="space.150" alignBlock="center">
        <Text>{issue.key}: {issue.status}</Text>
        <Text>Priority: {issue.priority}</Text>
        <Text>Assignee: {issue.assignee}</Text>
        <Text>Keywords: {keywords.slice(0, 5).join(', ') || 'None'}</Text>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
