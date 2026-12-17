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
  return 'success';
};

const sourceAppearance = (source) => {
  if (source === 'VERDICT') return 'new';
  if (source === 'CONFLUENCE') return 'inprogress';
  return 'default';
};

const sourceLabel = (source) => {
  if (source === 'VERDICT') return 'Prior Verdict';
  if (source === 'CONFLUENCE') return 'Confluence';
  return 'Past Jira Ticket';
};

const App = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [mitigationNote, setMitigationNote] = useState('');
  const [savingMitigation, setSavingMitigation] = useState(false);

  const loadGhost = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke('getGhostAnalysis');
      if (res?.error) {
        setError(res.error);
      } else {
        setData(res);
        setMitigationNote(res?.mitigation?.note || '');
      }
    } catch (err) {
      setError(err?.message || 'Failed to run Ghost analysis.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGhost();
  }, [loadGhost]);

  const handleSaveMitigation = async (acknowledged) => {
    setSavingMitigation(true);
    try {
      const res = await invoke('saveMitigation', {
        acknowledged,
        note: mitigationNote,
      });
      if (res?.error) {
        setError(res.error);
      } else {
        setData((prev) => (prev ? { ...prev, mitigation: res.mitigation } : prev));
      }
    } catch (err) {
      setError(err?.message || 'Failed to save mitigation.');
    } finally {
      setSavingMitigation(false);
    }
  };

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Ghost of Projects Past is scanning Jira history &amp; Confluence...</Text>
      </Inline>
    );
  }

  if (error) {
    return (
      <Stack space="space.100">
        <SectionMessage appearance="error" title="Ghost Scan Error">
          <Text>{error}</Text>
        </SectionMessage>
        <Button onClick={loadGhost}>Retry Scan</Button>
      </Stack>
    );
  }

  const { issue, keywords, riskLevel, headline, findings, confluenceStatus, mitigation } = data;
  const isMitigated = Boolean(mitigation?.acknowledged);

  return (
    <Stack space="space.200">
      {/* Header Row */}
      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center">
          <Heading size="small">Ghost of Projects Past</Heading>
          <Lozenge appearance={isMitigated ? 'success' : riskAppearance(riskLevel)}>
            {isMitigated ? 'MITIGATED' : `${riskLevel} HISTORICAL RISK`}
          </Lozenge>
        </Inline>
        <Button appearance="subtle" onClick={loadGhost}>
          Re-scan
        </Button>
      </Inline>

      {/* Primary Warning / All-Clear Banner */}
      <SectionMessage
        appearance={
          isMitigated
            ? 'success'
            : riskLevel === 'HIGH'
              ? 'error'
              : riskLevel === 'MEDIUM'
                ? 'warning'
                : 'confirmation'
        }
        title={
          isMitigated
            ? 'Historical risk acknowledged'
            : riskLevel === 'LOW'
              ? 'No past incident red flags detected'
              : 'Potential repeat mistake detected'
        }
      >
        <Text>{headline}</Text>
        {isMitigated && mitigation?.note ? (
          <Text>Mitigation note: {mitigation.note}</Text>
        ) : null}
      </SectionMessage>

      {/* Confluence status hint if user hasn't consented Confluence yet */}
      {confluenceStatus !== 'ok' ? (
        <SectionMessage appearance="information" title="Confluence history not connected yet">
          <Text>
            Jira history was scanned, but Confluence search returned ({confluenceStatus}).
            Make sure Confluence is active on this site and app permissions are upgraded.
          </Text>
        </SectionMessage>
      ) : null}

      {/* Historical Findings List */}
      {findings.length > 0 ? (
        <Stack space="space.100">
          <Heading size="xsmall">Evidence Found ({findings.length})</Heading>
          {findings.map((item) => (
            <Box key={`${item.source}-${item.id}`} xcss={cardStyle}>
              <Stack space="space.075">
                <Inline space="space.100" alignBlock="center" spread="space-between">
                  <Link href={item.url} openNewTab>
                    {item.title}
                  </Link>
                  <Inline space="space.050">
                    <Lozenge appearance={sourceAppearance(item.source)}>
                      {sourceLabel(item.source)}
                    </Lozenge>
                    <Lozenge appearance={riskAppearance(item.severity)}>
                      {item.severity}
                    </Lozenge>
                  </Inline>
                </Inline>

                <Text>{item.snippet}</Text>

                <Inline space="space.050" alignBlock="center">
                  {item.matchedRisks.slice(0, 4).map((risk) => (
                    <Lozenge key={risk} appearance="removed">
                      {risk}
                    </Lozenge>
                  ))}
                  {item.matchedKeywords.slice(0, 4).map((kw) => (
                    <Lozenge key={kw} appearance="default">
                      {kw}
                    </Lozenge>
                  ))}
                </Inline>
              </Stack>
            </Box>
          ))}
        </Stack>
      ) : null}

      {/* Mitigation Acknowledgement Control */}
      {findings.length > 0 ? (
        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Heading size="xsmall">Developer Mitigation Check</Heading>
            <Textfield
              name="mitigationNote"
              placeholder="e.g., Added double-charge regression test in checkout.spec.js"
              value={mitigationNote}
              onChange={(e) => setMitigationNote(e.target.value)}
            />
            <Inline space="space.100">
              <Button
                appearance="primary"
                isLoading={savingMitigation}
                onClick={() => handleSaveMitigation(true)}
              >
                {isMitigated ? 'Update Mitigation Note' : 'Mark Risk Addressed'}
              </Button>
              {isMitigated ? (
                <Button
                  appearance="subtle"
                  isDisabled={savingMitigation}
                  onClick={() => handleSaveMitigation(false)}
                >
                  Re-open Warning
                </Button>
              ) : null}
            </Inline>
          </Stack>
        </Box>
      ) : null}

      {/* Compact Ticket Context Footer */}
      <Inline space="space.150" alignBlock="center">
        <Text>Status: {issue.status}</Text>
        <Text>Fix Version: {issue.fixVersions.join(', ') || 'None'}</Text>
        <Text>Linked: {issue.linkedIssuesCount}</Text>
        <Text>Keywords: {keywords.slice(0, 5).join(', ') || 'None'}</Text>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
