import React from 'react';
import { Inline, SectionMessage, Spinner, Text } from '@forge/react';

/**
 * The one evidence-status notice shown on Home, Blast, Ghost, and Courtroom.
 * It renders from `evidenceStatus()` (src/dashboard/history.mjs), so every view
 * reports the same scanned/total counts and the same warning for the same scan.
 *
 *  - scanning: a progress line such as "Scanning 18/27 selected issues..."
 *  - real failure: one warning with the exact scanned/total counts and reasons
 *  - complete: nothing at all (no warning on a successful full scan)
 */
export function EvidenceNotice({ evidence, title = 'Historical evidence is incomplete' }) {
  if (!evidence) return null;
  if (evidence.state === 'scanning') {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>
          {evidence.progressLabel
            ? `${evidence.progressLabel} selected issues...`
            : 'Checking historical risk for release issues...'}
        </Text>
      </Inline>
    );
  }
  if (!evidence.warnings.length) return null;
  return (
    <SectionMessage appearance="warning" title={title}>
      <Text>{evidence.warnings.join(' ')}</Text>
    </SectionMessage>
  );
}
