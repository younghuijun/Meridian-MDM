import type {
  ImportBatch,
  ImportMethod,
  ImportType,
  PushTarget,
  StagingRow,
  SubscriptionApiKey,
  SubscriptionView,
} from '../types';
import { apiRequest, buildQueryString } from './client';

export interface BatchQueryParams {
  modelKey?: string;
  targetEntity?: string;
  importMethod?: string;
  status?: string;
  keyword?: string;
  createdBy?: string;
  sourceSystem?: string;
  startTime?: string;
  endTime?: string;
}

export const integrationApi = {
  listBatches(params?: string | BatchQueryParams): Promise<ImportBatch[]> {
    const query = typeof params === 'string' ? { modelKey: params } : params;
    return apiRequest(`/api/v1/integration/batches${buildQueryString(query)}`);
  },
  listBatchRows(batchId: string): Promise<StagingRow[]> {
    return apiRequest(`/api/v1/integration/batches/${encodeURIComponent(batchId)}/rows`);
  },
  uploadFile(
    file: File,
    params: {
      modelKey: string;
      targetEntity: string;
      versionId?: string;
      sourceSystem?: string;
      operator?: string;
    }
  ): Promise<ImportBatch> {
    const formData = new FormData();
    formData.append('file', file);
    return apiRequest(
      `/api/v1/integration/batches/upload${buildQueryString(params)}`,
      {
        method: 'POST',
        body: formData,
      }
    );
  },
  stageJson(req: {
    modelKey: string;
    targetEntity: string;
    versionId?: string;
    sourceSystem?: string;
    operator?: string;
    importMethod?: ImportMethod;
    fileName?: string;
    defaultImportType?: ImportType;
    records: Record<string, any>[];
  }): Promise<ImportBatch> {
    return apiRequest('/api/v1/integration/batches/stage-json', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  initStagingBatch(req: {
    modelKey: string;
    targetEntity: string;
    versionId?: string;
    operator?: string;
  }): Promise<{
    batch: ImportBatch;
    stagingTableName: string;
    ddlSql: string;
    insertSql: string;
  }> {
    return apiRequest('/api/v1/integration/batches/init-staging', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  loadStagingBatch(batchId: string): Promise<ImportBatch> {
    return apiRequest(`/api/v1/integration/batches/${encodeURIComponent(batchId)}/load-staging`, {
      method: 'POST',
    });
  },
  fixStagingRow(
    rowId: number | string,
    body: {
      payload?: Record<string, any>;
      importType?: ImportType;
      manualSkipped?: boolean;
    }
  ): Promise<StagingRow> {
    return apiRequest(`/api/v1/integration/staging-rows/${encodeURIComponent(String(rowId))}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },
  revalidateBatch(batchId: string): Promise<ImportBatch> {
    return apiRequest(`/api/v1/integration/batches/${encodeURIComponent(batchId)}/revalidate`, {
      method: 'POST',
    });
  },
  mergeBatch(batchId: string, operator = '张明远', includeWarnings = true): Promise<ImportBatch> {
    return apiRequest(
      `/api/v1/integration/batches/${encodeURIComponent(batchId)}/merge${buildQueryString({ operator, includeWarnings })}`,
      { method: 'POST' }
    );
  },
  deleteBatch(batchId: string): Promise<void> {
    return apiRequest(`/api/v1/integration/batches/${encodeURIComponent(batchId)}`, {
      method: 'DELETE',
    });
  },
  getStagingDdl(
    modelKey: string,
    entityKey: string,
    batchNo?: string
  ): Promise<{ stagingTableName: string; ddlSql: string; insertSql: string }> {
    return apiRequest(
      `/api/v1/integration/staging-ddl${buildQueryString({ modelKey, entityKey, batchNo })}`
    );
  },
  listSubscriptionViews(modelKey?: string): Promise<SubscriptionView[]> {
    return apiRequest(`/api/v1/integration/subscription-views${buildQueryString({ modelKey })}`);
  },
  saveSubscriptionView(view: Partial<SubscriptionView>): Promise<SubscriptionView> {
    return apiRequest('/api/v1/integration/subscription-views', {
      method: 'POST',
      body: JSON.stringify(view),
    });
  },
  consumeView(
    viewCode: string,
    apiKey?: string
  ): Promise<{
    viewCode: string;
    viewName: string;
    versionFlag: string;
    resolvedVersionId: string;
    total: number;
    records: Record<string, any>[];
  }> {
    const headers: Record<string, string> = {};
    if (apiKey) headers['X-Mdm-Api-Key'] = apiKey;
    return apiRequest(`/api/v1/integration/open/views/${encodeURIComponent(viewCode)}`, { headers });
  },
  listPushTargets(): Promise<PushTarget[]> {
    return apiRequest('/api/v1/integration/push-targets');
  },
  savePushTarget(target: Partial<PushTarget>): Promise<PushTarget> {
    return apiRequest('/api/v1/integration/push-targets', {
      method: 'POST',
      body: JSON.stringify(target),
    });
  },
  triggerPush(targetId: string): Promise<PushTarget> {
    return apiRequest(`/api/v1/integration/push-targets/${encodeURIComponent(targetId)}/trigger`, {
      method: 'POST',
    });
  },
  listApiKeys(): Promise<SubscriptionApiKey[]> {
    return apiRequest<any[]>('/api/v1/integration/api-keys').then((list) =>
      (list || []).map((k) => ({
        ...k,
        allowedViews:
          typeof k.allowedViews === 'string'
            ? (() => {
                try {
                  return JSON.parse(k.allowedViews);
                } catch {
                  return [];
                }
              })()
            : k.allowedViews || [],
      }))
    );
  },
  createApiKey(req: {
    consumerName: string;
    allowedViews: string[];
  }): Promise<SubscriptionApiKey & { plainKey: string }> {
    return apiRequest('/api/v1/integration/api-keys', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  revokeApiKey(id: string): Promise<void> {
    return apiRequest(`/api/v1/integration/api-keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
