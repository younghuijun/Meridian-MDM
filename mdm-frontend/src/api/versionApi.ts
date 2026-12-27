import type { MdmVersion, VersionFlag } from '../types';
import { apiRequest, buildQueryString } from './client';

export const versionApi = {
  listVersions(modelKey?: string): Promise<MdmVersion[]> {
    return apiRequest(`/api/v1/versions${buildQueryString({ modelKey })}`);
  },
  createVersion(req: Partial<MdmVersion>): Promise<MdmVersion> {
    return apiRequest('/api/v1/versions', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },
  copyVersion(
    sourceVersionId: string,
    body: { newName: string; description?: string; operator?: string }
  ): Promise<MdmVersion> {
    return apiRequest(`/api/v1/versions/${encodeURIComponent(sourceVersionId)}/copy`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  lockVersion(versionId: string): Promise<MdmVersion> {
    return apiRequest(`/api/v1/versions/${encodeURIComponent(versionId)}/lock`, {
      method: 'POST',
    });
  },
  unlockVersion(versionId: string): Promise<MdmVersion> {
    return apiRequest(`/api/v1/versions/${encodeURIComponent(versionId)}/unlock`, {
      method: 'POST',
    });
  },
  commitVersion(versionId: string): Promise<MdmVersion> {
    return apiRequest(`/api/v1/versions/${encodeURIComponent(versionId)}/commit`, {
      method: 'POST',
    });
  },
  listFlags(modelKey?: string): Promise<VersionFlag[]> {
    return apiRequest(`/api/v1/versions/flags${buildQueryString({ modelKey })}`);
  },
  bindFlag(body: {
    modelKey: string;
    flagName: string;
    versionId: string;
    description?: string;
    operator?: string;
  }): Promise<VersionFlag> {
    return apiRequest('/api/v1/versions/flags', {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },
};
