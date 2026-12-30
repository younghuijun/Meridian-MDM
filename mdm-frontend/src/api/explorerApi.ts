import type { AnnotationItem, MemberRecord, TransactionRecord } from '../types';
import { apiDownload, apiRequest, buildQueryString, type PageResult } from './client';

export interface AdvConditionDto {
  field: string;
  op: string;
  value?: string;
}

export interface MemberQueryRequest {
  versionId?: string;
  versionFlag?: string;
  keyword?: string;
  validationStatus?: string;
  activeStatus?: boolean;
  includeDeleted?: boolean;
  onlyDeleted?: boolean;
  advFilterLogic?: 'AND' | 'OR';
  advConditions?: AdvConditionDto[];
  sortField?: string;
  sortOrder?: string;
  codes?: string[];
  muids?: string[];
  page?: number;
  size?: number;
}

export interface MemberOption {
  muid: string;
  code: string;
  name: string;
  label: string;
  validationStatus?: string;
}

export interface SaveMemberResult {
  saved: boolean;
  record?: MemberRecord;
  validationStatus: string;
  issues: any[];
  autoFillChanges: any[];
}

export interface DerivedTreeNode {
  key: string;
  code: string;
  name: string;
  displayName: string;
  title: string;
  entityKey: string;
  level: number;
  muid?: string;
  isLeaf: boolean;
  leafCodes: string[];
  children?: DerivedTreeNode[];
}

export const explorerApi = {
  queryMembers(modelKey: string, entityKey: string, req: MemberQueryRequest): Promise<PageResult<MemberRecord>> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/query`,
      {
        method: 'POST',
        body: JSON.stringify(req),
      }
    );
  },
  queryMemberMuids(modelKey: string, entityKey: string, req: MemberQueryRequest): Promise<string[]> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/muids`,
      {
        method: 'POST',
        body: JSON.stringify(req),
      }
    );
  },
  listOptions(
    modelKey: string,
    entityKey: string,
    params?: { versionId?: string; versionFlag?: string; keyword?: string }
  ): Promise<MemberOption[]> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/options${buildQueryString(params)}`
    );
  },
  exportMembersCsv(
    modelKey: string,
    entityKey: string,
    req: MemberQueryRequest,
    filename?: string
  ): Promise<void> {
    return apiDownload(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/export`,
      {
        method: 'POST',
        body: JSON.stringify(req),
      },
      filename || `${entityKey}_members.csv`
    );
  },
  saveMember(
    modelKey: string,
    entityKey: string,
    versionId: string | undefined,
    req: {
      mode?: 'CREATE' | 'UPDATE';
      muid?: string;
      code: string;
      name: string;
      memberType?: string;
      inputStatus?: string;
      activeStatus?: boolean;
      operator?: string;
      forceSaveWithWarnings?: boolean;
      attributes: Record<string, any>;
    }
  ): Promise<SaveMemberResult> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members${buildQueryString({ versionId })}`,
      {
        method: 'POST',
        body: JSON.stringify(req),
      }
    );
  },
  revalidateSingle(
    modelKey: string,
    entityKey: string,
    muid: string,
    versionId?: string,
    operator = '张明远'
  ): Promise<{
    record: MemberRecord;
    validationStatus: string;
    issues: any[];
    autoFillChanges: any[];
  }> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/${encodeURIComponent(muid)}/revalidate${buildQueryString({ versionId, operator })}`,
      { method: 'POST' }
    );
  },
  toggleMemberDeleted(
    modelKey: string,
    entityKey: string,
    muid: string,
    deleted: boolean,
    versionId?: string,
    operator = '张明远'
  ): Promise<void> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/${encodeURIComponent(muid)}/status${buildQueryString({ versionId, deleted, operator })}`,
      { method: 'PATCH' }
    );
  },
  batchToggleMemberDeleted(
    modelKey: string,
    entityKey: string,
    req: { muids: string[]; deleted: boolean; operator?: string },
    versionId?: string
  ): Promise<{ updatedCount: number; deleted: boolean }> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/batch-status${buildQueryString({ versionId })}`,
      {
        method: 'PATCH',
        body: JSON.stringify(req),
      }
    );
  },
  toggleMemberActiveStatus(
    modelKey: string,
    entityKey: string,
    muid: string,
    active: boolean,
    versionId?: string,
    operator = '张明远'
  ): Promise<void> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/${encodeURIComponent(muid)}/active-status${buildQueryString({ versionId, active, operator })}`,
      { method: 'PATCH' }
    );
  },
  batchToggleMemberActiveStatus(
    modelKey: string,
    entityKey: string,
    req: { muids: string[]; active: boolean; operator?: string },
    versionId?: string
  ): Promise<{ updatedCount: number; active: boolean }> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/batch-active-status${buildQueryString({ versionId })}`,
      {
        method: 'PATCH',
        body: JSON.stringify(req),
      }
    );
  },
  listAnnotations(
    modelKey: string,
    entityKey: string,
    memberCode: string,
    versionId?: string
  ): Promise<AnnotationItem[]> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/${encodeURIComponent(memberCode)}/annotations${buildQueryString({ versionId })}`
    );
  },
  addAnnotation(
    modelKey: string,
    entityKey: string,
    memberCode: string,
    body: { author?: string; role?: string; content: string; tag?: string },
    versionId?: string
  ): Promise<AnnotationItem> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/${encodeURIComponent(memberCode)}/annotations${buildQueryString({ versionId })}`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );
  },
  listTransactions(
    modelKey: string,
    entityKey: string,
    versionId?: string,
    memberCode?: string
  ): Promise<TransactionRecord[]> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/transactions${buildQueryString({ versionId, memberCode })}`
    );
  },
  rollbackTransaction(
    modelKey: string,
    entityKey: string,
    txId: string,
    versionId?: string,
    operator = '张明远'
  ): Promise<{
    rolledBack: boolean;
    sourceTxId: string;
    record: MemberRecord;
    validationStatus: string;
    diffs: any[];
  }> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/transactions/${encodeURIComponent(txId)}/rollback${buildQueryString({ versionId, operator })}`,
      { method: 'POST' }
    );
  },
  revealField(
    modelKey: string,
    entityKey: string,
    code: string,
    req: { versionId?: string; fieldName: string; reason?: string }
  ): Promise<{
    code: string;
    fieldName: string;
    plainValue: any;
    audited: boolean;
    operator: string;
  }> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/members/${encodeURIComponent(code)}/reveal`,
      {
        method: 'POST',
        body: JSON.stringify(req),
      }
    );
  },
  getDerivedTree(
    modelKey: string,
    hierarchyId: string,
    versionId?: string,
    limit?: number
  ): Promise<DerivedTreeNode[]> {
    return apiRequest(
      `/api/v1/explorer/models/${encodeURIComponent(modelKey)}/derived-hierarchies/${encodeURIComponent(hierarchyId)}/tree${buildQueryString({ versionId, limit })}`
    );
  },
};
