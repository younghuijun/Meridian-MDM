import type { BusinessRule, MemberRecord, ValidationRunReport, ValidationScope, ValidationTriggerSource } from '../types';
import { apiRequest, buildQueryString } from './client';

export interface DryRunHitRow {
  muid: string;
  code: string;
  name: string;
  severity: string;
  field: string;
  currentValue: any;
  newValue?: any;
  message: string;
}

export interface DryRunReport {
  ruleId: string;
  ruleName: string;
  pattern: string;
  autoFill: boolean;
  totalScanned: number;
  hitCount: number;
  affectedMemberCount: number;
  hits: DryRunHitRow[];
}

export interface RulePreviewResult {
  pattern: string;
  dimension: string;
  granularity: string;
  summary: string;
  jsonLogicAst: any;
  sqlPreview: string;
}

export interface SampleTestResult {
  evaluatedCount: number;
  validationStatus: string;
  blockCount: number;
  warnCount: number;
  record: MemberRecord;
  issues: any[];
  autoFillChanges: any[];
}

export interface RevalidateSummary {
  versionId: string;
  activeRuleCount: number;
  total: number;
  succeeded: number;
  warned: number;
  failed: number;
  autoCleanedCount: number;
  ruleHitCounts: Record<string, number>;
}

export interface AiParseResult {
  prompt: string;
  generatedRule: Partial<BusinessRule>;
  testSamples: {
    passed: Partial<MemberRecord>;
    failed: Partial<MemberRecord>;
  };
  preview: RulePreviewResult;
}

export const ruleApi = {
  listRules(params?: {
    modelKey?: string;
    entityKey?: string;
    dimension?: string;
    status?: string;
    granularity?: string;
  }): Promise<BusinessRule[]> {
    return apiRequest(`/api/v1/rules${buildQueryString(params)}`);
  },
  saveRule(rule: Partial<BusinessRule>): Promise<BusinessRule> {
    return apiRequest('/api/v1/rules', {
      method: 'POST',
      body: JSON.stringify(rule),
    });
  },
  cloneRule(ruleId: string): Promise<BusinessRule> {
    return apiRequest(`/api/v1/rules/${encodeURIComponent(ruleId)}/clone`, {
      method: 'POST',
    });
  },
  deleteRule(ruleId: string): Promise<void> {
    return apiRequest(`/api/v1/rules/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
    });
  },
  toggleRuleStatus(
    ruleId: string,
    body: { status?: string; enabled?: boolean; violationCount?: number }
  ): Promise<BusinessRule> {
    return apiRequest(`/api/v1/rules/${encodeURIComponent(ruleId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },
  testSample(req: {
    modelKey: string;
    entityKey: string;
    versionId?: string;
    record: Record<string, any>;
    draftRule?: Partial<BusinessRule>;
  }): Promise<SampleTestResult> {
    return apiRequest('/api/v1/rules/test-sample', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  dryRun(rule: Partial<BusinessRule>, versionId?: string): Promise<DryRunReport> {
    return apiRequest('/api/v1/rules/dry-run', {
      method: 'POST',
      body: JSON.stringify({ rule, versionId }),
    });
  },
  revalidate(modelKey: string, entityKey: string, versionId?: string): Promise<RevalidateSummary> {
    return apiRequest(
      `/api/v1/rules/revalidate${buildQueryString({ modelKey, entityKey, versionId })}`,
      { method: 'POST' }
    );
  },
  aiParse(modelKey: string, entityKey: string, prompt: string): Promise<AiParseResult> {
    return apiRequest('/api/v1/rules/ai-parse', {
      method: 'POST',
      body: JSON.stringify({ modelKey, entityKey, prompt }),
    });
  },
  previewRule(rule: Partial<BusinessRule>): Promise<RulePreviewResult> {
    return apiRequest('/api/v1/rules/preview', {
      method: 'POST',
      body: JSON.stringify(rule),
    });
  },
  runValidationJob(req: {
    scope: ValidationScope;
    modelKey: string;
    versionId?: string;
    entityKey?: string;
    memberMuids?: string[];
    includeL1?: boolean;
    applyAutoFill?: boolean;
    triggerSource?: ValidationTriggerSource;
    operator?: string;
  }): Promise<ValidationRunReport> {
    return apiRequest('/api/v1/rules/validation-jobs', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  listValidationJobs(params?: {
    modelKey?: string;
    versionId?: string;
    entityKey?: string;
  }): Promise<ValidationRunReport[]> {
    return apiRequest(`/api/v1/rules/validation-jobs${buildQueryString(params)}`);
  },
  getValidationJob(jobId: string): Promise<ValidationRunReport> {
    return apiRequest(`/api/v1/rules/validation-jobs/${encodeURIComponent(jobId)}`);
  },
};
