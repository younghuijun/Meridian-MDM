import type {
  AttributeDef,
  DerivedHierarchyDef,
  EntityMeta,
  MdsCollectionDef,
  MdsCollectionMember,
  ModelMeta,
} from '../types';
import { apiDownload, apiRequest, buildQueryString } from './client';

export interface CodegenArtifacts {
  ddlSql: string;
  typescriptInterface: string;
  javaEntity: string;
  openApiYaml: string;
}

export const modelingApi = {
  listModels(): Promise<ModelMeta[]> {
    return apiRequest('/api/v1/modeling/models');
  },
  getModel(modelKey: string): Promise<ModelMeta> {
    return apiRequest(`/api/v1/modeling/models/${encodeURIComponent(modelKey)}`);
  },
  createModel(
    req: { modelKey: string; name: string; cnName: string; description?: string; logRetentionDays?: number },
    operator = '张明远'
  ): Promise<ModelMeta> {
    return apiRequest(`/api/v1/modeling/models${buildQueryString({ operator })}`, {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  updateModel(
    modelKey: string,
    req: { name?: string; cnName?: string; description?: string; logRetentionDays?: number }
  ): Promise<ModelMeta> {
    return apiRequest(`/api/v1/modeling/models/${encodeURIComponent(modelKey)}`, {
      method: 'PUT',
      body: JSON.stringify(req),
    });
  },
  cloneModel(
    modelKey: string,
    req?: { targetModelKey?: string; name?: string; cnName?: string; description?: string; operator?: string }
  ): Promise<ModelMeta> {
    return apiRequest(`/api/v1/modeling/models/${encodeURIComponent(modelKey)}/clone`, {
      method: 'POST',
      body: JSON.stringify(req || {}),
    });
  },
  deleteModel(modelKey: string): Promise<void> {
    return apiRequest(`/api/v1/modeling/models/${encodeURIComponent(modelKey)}`, {
      method: 'DELETE',
    });
  },
  exportDictionary(modelKey: string): Promise<Record<string, any>> {
    return apiRequest(`/api/v1/modeling/models/${encodeURIComponent(modelKey)}/export-dictionary`);
  },

  checkTableAvailability(
    tableName: string,
    stagingTableName?: string,
    excludeEntityId?: number
  ): Promise<{
    available: boolean;
    message: string;
    tableName?: string;
    stagingTableName?: string;
    conflictField?: 'tableName' | 'stagingTableName';
    conflictTable?: string;
  }> {
    return apiRequest(
      `/api/v1/modeling/tables/check${buildQueryString({ tableName, stagingTableName, excludeEntityId })}`
    );
  },
  createEntity(modelKey: string, req: Partial<EntityMeta>): Promise<EntityMeta> {
    return apiRequest(`/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities`, {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  updateEntity(modelKey: string, entityKey: string, req: Partial<EntityMeta>): Promise<EntityMeta> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}`,
      {
        method: 'PUT',
        body: JSON.stringify(req),
      }
    );
  },
  deleteEntity(modelKey: string, entityKey: string): Promise<void> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}`,
      { method: 'DELETE' }
    );
  },

  createAttribute(modelKey: string, entityKey: string, req: Partial<AttributeDef>): Promise<AttributeDef> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/attributes`,
      {
        method: 'POST',
        body: JSON.stringify(req),
      }
    );
  },
  updateAttribute(
    modelKey: string,
    entityKey: string,
    attrName: string,
    req: Partial<AttributeDef>
  ): Promise<AttributeDef> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/attributes/${encodeURIComponent(attrName)}`,
      {
        method: 'PUT',
        body: JSON.stringify(req),
      }
    );
  },
  deleteAttribute(modelKey: string, entityKey: string, attrName: string): Promise<void> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/attributes/${encodeURIComponent(attrName)}`,
      { method: 'DELETE' }
    );
  },
  reorderAttributes(modelKey: string, entityKey: string, attributeNames: string[]): Promise<AttributeDef[]> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/attributes/reorder`,
      {
        method: 'PUT',
        body: JSON.stringify({ attributeNames }),
      }
    );
  },

  saveDerivedHierarchy(modelKey: string, req: Partial<DerivedHierarchyDef>): Promise<DerivedHierarchyDef> {
    return apiRequest(`/api/v1/modeling/models/${encodeURIComponent(modelKey)}/derived-hierarchies`, {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  deleteDerivedHierarchy(modelKey: string, hierarchyId: string): Promise<void> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/derived-hierarchies/${encodeURIComponent(hierarchyId)}`,
      { method: 'DELETE' }
    );
  },

  listCollections(modelKey: string, entityKey: string): Promise<MdsCollectionDef[]> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/collections`
    );
  },
  saveCollection(
    modelKey: string,
    entityKey: string,
    req: {
      id?: string;
      code: string;
      name: string;
      description?: string;
      owner?: string;
      members?: MdsCollectionMember[];
    }
  ): Promise<MdsCollectionDef> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/collections`,
      {
        method: 'POST',
        body: JSON.stringify(req),
      }
    );
  },
  deleteCollection(modelKey: string, entityKey: string, collectionId: string): Promise<void> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/collections/${encodeURIComponent(collectionId)}`,
      { method: 'DELETE' }
    );
  },
  updateCollectionMembers(
    modelKey: string,
    entityKey: string,
    collectionId: string,
    members: MdsCollectionMember[]
  ): Promise<MdsCollectionDef> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/collections/${encodeURIComponent(collectionId)}/members`,
      {
        method: 'PUT',
        body: JSON.stringify({ members }),
      }
    );
  },
  updateCollectionMemberWeight(
    modelKey: string,
    entityKey: string,
    collectionId: string,
    memberCode: string,
    weight: number
  ): Promise<MdsCollectionMember> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/collections/${encodeURIComponent(collectionId)}/members/${encodeURIComponent(memberCode)}/weight`,
      {
        method: 'PATCH',
        body: JSON.stringify({ weight }),
      }
    );
  },
  removeCollectionMember(
    modelKey: string,
    entityKey: string,
    collectionId: string,
    memberCode: string
  ): Promise<void> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/collections/${encodeURIComponent(collectionId)}/members/${encodeURIComponent(memberCode)}`,
      { method: 'DELETE' }
    );
  },
  exportCollectionsCsv(modelKey: string, entityKey: string): Promise<void> {
    return apiDownload(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/collections/export`,
      { method: 'GET' },
      `MDS_${modelKey}_${entityKey}_Collections.csv`
    );
  },

  codegen(modelKey: string, entityKey: string): Promise<CodegenArtifacts> {
    return apiRequest(
      `/api/v1/modeling/models/${encodeURIComponent(modelKey)}/entities/${encodeURIComponent(entityKey)}/codegen`
    );
  },
};
