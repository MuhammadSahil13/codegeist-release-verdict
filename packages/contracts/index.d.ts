export type RiskLevel = 'UNKNOWN' | 'LOW' | 'MEDIUM' | 'HIGH';
export type ContractStatus = 'empty' | 'ready' | 'partial' | 'scanning' | 'unavailable';

export interface HistoricalRiskFinding {
  id: string;
  source: 'JIRA' | 'CONFLUENCE' | 'VERDICT';
  title: string;
  severity: Exclude<RiskLevel, 'UNKNOWN'>;
  snippet: string;
  fullSnippet?: string;
  url: string;
  matchedRisks: string[];
}

export interface HistoricalRiskScan {
  issueKey: string;
  summary: string;
  riskLevel: RiskLevel;
  headline: string;
  findingsCount: number;
  confluenceStatus: string;
  findings: HistoricalRiskFinding[];
}

export interface HistoricalRiskContract {
  contract: 'HistoricalRisk/v1';
  status: ContractStatus;
  requestedCount: number;
  scannedCount: number;
  failedCount: number;
  processedCount?: number;
  limitReached: boolean;
  highestRisk: HistoricalRiskScan | null;
  scans: HistoricalRiskScan[];
  errors: Array<{ issueKey?: string; message: string }>;
}

export interface BlastRadiusIssue {
  key: string;
  summary: string;
  status: string;
  assignee: string;
  plannedDate: string | null;
  impactedDate: string | null;
  inRelease: boolean;
  done: boolean;
  state: 'late' | 'impacted' | 'buffered' | 'neutral';
  absorbedSlack: number;
  upstream: string[];
  downstream: string[];
}

export interface BlastRadiusContract {
  items: BlastRadiusIssue[];
  cycles: string[][];
  uncertainReleaseDate: boolean;
  findings: {
    projectKey: string;
    fixVersion: string;
    computedAt: string;
    riskLevel: 'low' | 'medium' | 'high';
    activeBlockers: Array<{
      key: string;
      summary: string;
      assignee: string | null;
      daysLate: number;
      blocks: string[];
      downstreamCount: number;
    }>;
    blockedItems: Array<{
      key: string;
      summary: string;
      assignee: string | null;
      plannedDate: string | null;
      impactedDate: string | null;
      blockedBy: string[];
    }>;
    bufferedItems: Array<{
      key: string;
      summary: string;
      assignee: string | null;
      plannedDate: string | null;
      absorbedSlack: number;
    }>;
    cascadeKeys: string[];
    affectedOwners: Array<{ name: string; ticketKeys: string[] }>;
    impliedReleaseDate: string | null;
    criticalChain: string[];
  };
}

export type CourtroomDecision = 'Approve Release' | 'Delay Release' | 'Ship with Conditions';

export interface CourtroomVerdict {
  verdict: CourtroomDecision;
  title: string;
  pageUrl: string;
  lastModified: string;
}
