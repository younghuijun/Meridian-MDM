import type {
  ApiAuditLogItem,
  ImportBatch,
  ImportMethod,
  ImportType,
  MqConnector,
  MqDeliveryLog,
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
  saveSubscriptionView(
    view: Partial<SubscriptionView> & { boundApiKeyIds?: string[] }
  ): Promise<SubscriptionView> {
    return apiRequest('/api/v1/integration/subscription-views', {
      method: 'POST',
      body: JSON.stringify(view),
    });
  },
  updateSubscriptionView(
    id: string,
    view: Partial<SubscriptionView> & { boundApiKeyIds?: string[] }
  ): Promise<SubscriptionView> {
    return apiRequest(`/api/v1/integration/subscription-views/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(view),
    });
  },
  toggleSubscriptionStatus(id: string, status: string): Promise<SubscriptionView> {
    return apiRequest(
      `/api/v1/integration/subscription-views/${encodeURIComponent(id)}/status${buildQueryString({ status })}`,
      { method: 'PATCH' }
    );
  },
  deleteSubscriptionView(id: string): Promise<void> {
    return apiRequest(`/api/v1/integration/subscription-views/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  previewSubscription(
    id: string,
    params?: { page?: number; pageSize?: number; keyword?: string }
  ): Promise<{
    subscriptionId: string;
    viewCode: string;
    objectType: string;
    format: string;
    resolvedVersionId: string;
    resolvedVersionName: string;
    resolvedBindLabel: string;
    columns: { key: string; title: string }[];
    total: number;
    page: number;
    pageSize: number;
    records: Record<string, any>[];
  }> {
    return apiRequest(
      `/api/v1/integration/subscription-views/${encodeURIComponent(id)}/preview${buildQueryString(params)}`
    );
  },
  listSubscriptionAuditLogs(id: string, limit = 50): Promise<ApiAuditLogItem[]> {
    return apiRequest(
      `/api/v1/integration/subscription-views/${encodeURIComponent(id)}/audit-logs${buildQueryString({ limit })}`
    );
  },
  sandboxTestSubscription(
    id: string,
    body: { apiKey?: string; page?: number; pageSize?: number; keyword?: string }
  ): Promise<{
    httpStatus: number;
    latencyMs: number;
    message?: string;
    payload?: any;
    auditLog?: ApiAuditLogItem;
  }> {
    return apiRequest(`/api/v1/integration/subscription-views/${encodeURIComponent(id)}/sandbox-test`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  getDbViewDdl(id: string): Promise<{
    schemaName: string;
    viewName: string;
    fullViewName: string;
    resolvedVersionId: string;
    resolvedVersionName: string;
    resolvedBindLabel: string;
    ddlSql: string;
    grantSql: string;
    sampleQuerySql: string;
    grantedDbRoles: string[];
    lastBuiltAt?: string;
    lastBuildStatus?: string;
  }> {
    return apiRequest(`/api/v1/integration/subscription-views/${encodeURIComponent(id)}/db-view/ddl`);
  },
  rebuildDbView(id: string): Promise<any> {
    return apiRequest(`/api/v1/integration/subscription-views/${encodeURIComponent(id)}/db-view/rebuild`, {
      method: 'POST',
    });
  },
  listMqConnectors(): Promise<MqConnector[]> {
    return apiRequest('/api/v1/integration/mq-connectors');
  },
  createMqConnector(connector: Partial<MqConnector>): Promise<MqConnector> {
    return apiRequest('/api/v1/integration/mq-connectors', {
      method: 'POST',
      body: JSON.stringify(connector),
    });
  },
  updateMqConnector(id: string, connector: Partial<MqConnector>): Promise<MqConnector> {
    return apiRequest(`/api/v1/integration/mq-connectors/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(connector),
    });
  },
  toggleMqConnectorStatus(id: string, status: string): Promise<MqConnector> {
    return apiRequest(
      `/api/v1/integration/mq-connectors/${encodeURIComponent(id)}/status${buildQueryString({ status })}`,
      { method: 'PATCH' }
    );
  },
  deleteMqConnector(id: string): Promise<void> {
    return apiRequest(`/api/v1/integration/mq-connectors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  testMqConnector(id: string): Promise<{ ok: boolean; latencyMs: number; message: string; connector: MqConnector }> {
    return apiRequest(`/api/v1/integration/mq-connectors/${encodeURIComponent(id)}/test`, {
      method: 'POST',
    });
  },
  listMqLogs(subscriptionId: string, limit = 50): Promise<MqDeliveryLog[]> {
    return apiRequest(
      `/api/v1/integration/subscription-views/${encodeURIComponent(subscriptionId)}/mq-logs${buildQueryString({ limit })}`
    );
  },
  publishMqEvent(
    subscriptionId: string,
    body: { eventType: string; simulateFail?: boolean }
  ): Promise<MqDeliveryLog> {
    return apiRequest(`/api/v1/integration/subscription-views/${encodeURIComponent(subscriptionId)}/mq-publish`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  retryMqLog(logId: string): Promise<MqDeliveryLog> {
    return apiRequest(`/api/v1/integration/mq-logs/${encodeURIComponent(logId)}/retry`, {
      method: 'POST',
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
    if (apiKey) headers['X-API-Key'] = apiKey;
    return apiRequest(`/api/v1/open/subscriptions/${encodeURIComponent(viewCode)}`, { headers });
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
        allowedViews: Array.isArray(k.allowedViews) ? k.allowedViews : [],
        boundSubscriptionIds: Array.isArray(k.boundSubscriptionIds) ? k.boundSubscriptionIds : [],
      }))
    );
  },
  createApiKey(req: {
    consumerName: string;
    consumerSystem?: string;
    allowedViews?: string[];
    boundSubscriptionIds?: string[];
    rateLimitQps?: number;
    description?: string;
  }): Promise<{ apiKey: SubscriptionApiKey; plainKey: string }> {
    return apiRequest('/api/v1/integration/api-keys', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  updateApiKey(
    id: string,
    req: {
      consumerName?: string;
      consumerSystem?: string;
      allowedViews?: string[];
      boundSubscriptionIds?: string[];
      rateLimitQps?: number;
      description?: string;
      status?: string;
    }
  ): Promise<SubscriptionApiKey> {
    return apiRequest(`/api/v1/integration/api-keys/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(req),
    });
  },
  toggleApiKeyStatus(id: string, status: string): Promise<SubscriptionApiKey> {
    return apiRequest(
      `/api/v1/integration/api-keys/${encodeURIComponent(id)}/status${buildQueryString({ status })}`,
      { method: 'PATCH' }
    );
  },
  resetApiKey(id: string): Promise<{ apiKey: SubscriptionApiKey; plainKey: string }> {
    return apiRequest(`/api/v1/integration/api-keys/${encodeURIComponent(id)}/reset`, {
      method: 'POST',
    });
  },
  revokeApiKey(id: string): Promise<void> {
    return apiRequest(`/api/v1/integration/api-keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
