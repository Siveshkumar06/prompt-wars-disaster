import { useEffect, useState } from 'react';
import type {
  AgentName,
  CameraMetadata,
  DamageSeverity,
  DetectionClass,
  DisasterType,
  MissionBundle,
  ReviewStatus,
  SystemCapabilities,
  TemporalTag,
  UserRole,
} from '../shared/types';

export class ApiClient {
  private token: string | null = null;

  setToken(token: string | null) {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { ...extra };
    if (this.token) h['Authorization'] = `Bearer ${this.token}`;
    return h;
  }

  async request<T>(url: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: this.headers((init.headers as Record<string, string>) || {}),
    });
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const body = (await res.json()) as { error?: string };
        if (body.error) msg = body.error;
      } catch {
        // ignore parse failure
      }
      throw new Error(msg);
    }
    return (await res.json()) as T;
  }

  async createSession(role: UserRole, passcode?: string): Promise<{
    token: string;
    role: UserRole;
    passcodeRequiredForElevated: boolean;
  }> {
    const res = await this.request<{
      token: string;
      role: UserRole;
      passcodeRequiredForElevated: boolean;
    }>('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, passcode }),
    });
    this.token = res.token;
    return res;
  }

  getCapabilities(): Promise<SystemCapabilities> {
    return this.request<SystemCapabilities>('/api/system/capabilities');
  }

  listMissions(): Promise<{ missions: MissionBundle[] }> {
    return this.request<{ missions: MissionBundle[] }>('/api/missions');
  }

  createMission(payload: {
    name: string;
    disasterType: DisasterType;
    affectedRegion: string;
    eventTime: string;
    crs: string;
    centerLat: number;
    centerLon: number;
    description: string;
  }): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>('/api/missions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  updateMission(
    missionId: string,
    payload: Partial<{
      name: string;
      disasterType: DisasterType;
      affectedRegion: string;
      eventTime: string;
      crs: string;
      centerLat: number;
      centerLon: number;
      description: string;
      status: MissionBundle['mission']['status'];
    }>
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  resetDemoMission(): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>('/api/missions/demo/reset', { method: 'POST' });
  }

  deleteMission(missionId: string): Promise<{ deleted: boolean }> {
    return this.request<{ deleted: boolean }>(`/api/missions/${encodeURIComponent(missionId)}`, {
      method: 'DELETE',
    });
  }

  updateWeights(
    missionId: string,
    priorityWeights: MissionBundle['mission']['priorityWeights']
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/weights`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priorityWeights }),
      }
    );
  }

  uploadAsset(
    missionId: string,
    formData: FormData,
    onProgress?: (percent: number) => void
  ): Promise<{ bundle: MissionBundle }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/missions/${encodeURIComponent(missionId)}/assets`);
      if (this.token) {
        xhr.setRequestHeader('Authorization', `Bearer ${this.token}`);
      }
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}') as { bundle?: MissionBundle; error?: string };
          if (xhr.status >= 200 && xhr.status < 300 && parsed.bundle) {
            resolve({ bundle: parsed.bundle });
          } else {
            reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      };
      xhr.onerror = () => reject(new Error('Network error while uploading asset.'));
      xhr.send(formData);
    });
  }

  updateAssetMetadata(
    missionId: string,
    assetId: string,
    payload: {
      acquisitionTime?: string;
      crs?: string;
      temporalTag?: TemporalTag;
      metadata?: CameraMetadata;
      videoStats?: {
        durationSec: number;
        sampledFrames: number;
        samplingIntervalSec: number;
        processed: boolean;
      };
    }
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/assets/${encodeURIComponent(assetId)}/metadata`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  deleteAsset(missionId: string, assetId: string): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/assets/${encodeURIComponent(assetId)}`,
      { method: 'DELETE' }
    );
  }

  addManualDetection(
    missionId: string,
    payload: {
      sourceAssetId: string;
      objectClass: DetectionClass;
      severity: DamageSeverity;
      bboxPx: { x: number; y: number; width: number; height: number };
      latitude?: number;
      longitude?: number;
      notes?: string;
    }
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/detections/manual`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  updateDetection(
    missionId: string,
    detId: string,
    payload: {
      reviewStatus?: ReviewStatus;
      severity?: DamageSeverity;
      latitude?: number;
      longitude?: number;
      notes?: string;
    }
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/detections/${encodeURIComponent(detId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  runWorkflow(
    missionId: string,
    options?: { retryFromStep?: AgentName; simulateFailureAtStep?: AgentName }
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/workflow/run`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options ?? {}),
      }
    );
  }

  editRecommendation(
    missionId: string,
    recId: string,
    payload: {
      recommendedAction: string;
      routeSummary: string;
      rationale: string;
      suppliesSuggested: string[];
    }
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/recommendations/${encodeURIComponent(recId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  reviewRecommendation(
    missionId: string,
    recId: string,
    decision: 'approved' | 'rejected',
    reviewerNotes: string
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/recommendations/${encodeURIComponent(recId)}/review`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reviewerNotes }),
      }
    );
  }

  uploadGroundTruth(
    missionId: string,
    payload: { mode?: 'synthetic_demo_sample'; format?: 'csv' | 'geojson'; content?: string }
  ): Promise<{ bundle: MissionBundle; parseWarnings?: string[] }> {
    return this.request<{ bundle: MissionBundle; parseWarnings?: string[] }>(
      `/api/missions/${encodeURIComponent(missionId)}/ground-truth`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  clearGroundTruth(missionId: string): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/ground-truth`,
      { method: 'DELETE' }
    );
  }

  logExport(
    missionId: string,
    payload: {
      format: 'geojson' | 'csv' | 'annotated_frame' | 'mission_report';
      status: 'ready' | 'unavailable';
      recordCount: number;
      excludedCount: number;
      reasonIfUnavailable?: string;
    }
  ): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/exports/log`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  }

  generateSummary(missionId: string): Promise<{ bundle: MissionBundle }> {
    return this.request<{ bundle: MissionBundle }>(
      `/api/missions/${encodeURIComponent(missionId)}/summary`,
      { method: 'POST' }
    );
  }
}

export const api = new ApiClient();

/**
 * Fetches private /api/assets/file/* resources using Bearer auth and creates a safe Blob URL
 * so private uploaded files never need to be exposed publicly.
 */
export function useAuthorizedAssetUrl(previewUrl?: string): string | undefined {
  const [resolvedUrl, setResolvedUrl] = useState<string | undefined>(
    previewUrl && !previewUrl.startsWith('/api/') ? previewUrl : undefined
  );

  useEffect(() => {
    if (!previewUrl) {
      setResolvedUrl(undefined);
      return;
    }
    if (!previewUrl.startsWith('/api/')) {
      setResolvedUrl(previewUrl);
      return;
    }
    let active = true;
    let createdBlobUrl: string | null = null;
    const token = api.getToken();

    fetch(previewUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => {
        if (!res.ok) throw new Error('Asset fetch failed');
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        createdBlobUrl = URL.createObjectURL(blob);
        setResolvedUrl(createdBlobUrl);
      })
      .catch(() => {
        if (active) setResolvedUrl(undefined);
      });

    return () => {
      active = false;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [previewUrl]);

  return resolvedUrl;
}
