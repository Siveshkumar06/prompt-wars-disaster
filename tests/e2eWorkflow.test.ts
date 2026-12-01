import express from 'express';
import http from 'http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiRouter } from '../server/routes';
import type { MissionBundle } from '../src/shared/types';

let server: http.Server;
let baseUrl = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('End-to-End Disaster Assessment & Response API Workflow', () => {
  it('completes: create mission -> load demo -> validate -> run agents -> inspect -> review rec -> export -> verify Not Evaluated without ground truth', async () => {
    // 1. Obtain Analyst session token
    const authRes = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'analyst' }),
    });
    expect(authRes.status).toBe(200);
    const { token: analystToken } = (await authRes.json()) as { token: string };

    // 2. Create a custom mission with validated fields
    const createRes = await fetch(`${baseUrl}/api/missions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${analystToken}`,
      },
      body: JSON.stringify({
        name: 'E2E Integration Verification Sector',
        disasterType: 'Flood',
        affectedRegion: 'Test Basin North',
        eventTime: '2026-07-15T06:00:00Z',
        crs: 'EPSG:4326',
        centerLat: 26.75,
        centerLon: 94.21,
        description: 'Automated E2E verification mission.',
      }),
    });
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as { bundle: MissionBundle };
    expect(createdJson.bundle.mission.isDemo).toBe(false);

    // 3. Load clearly labelled synthetic demo mission
    const demoRes = await fetch(`${baseUrl}/api/missions/demo/reset`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    expect(demoRes.status).toBe(200);
    const { bundle: demoBundle } = (await demoRes.json()) as { bundle: MissionBundle };
    expect(demoBundle.mission.isDemo).toBe(true);
    expect(demoBundle.assets.length).toBeGreaterThanOrEqual(4);

    // 4. Run 7-agent workflow (includes Data & Metadata Validation Agent)
    const runRes = await fetch(`${baseUrl}/api/missions/${demoBundle.mission.id}/workflow/run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${analystToken}`,
      },
      body: JSON.stringify({}),
    });
    expect(runRes.status).toBe(200);
    const { bundle: analyzed } = (await runRes.json()) as { bundle: MissionBundle };

    expect(analyzed.agentRuns.length).toBe(7);
    expect(analyzed.detections.length).toBeGreaterThan(0);
    expect(analyzed.georeferences.some((g) => g.latitude !== null && g.longitude !== null)).toBe(true);
    expect(analyzed.priorityZones.length).toBeGreaterThan(0);
    expect(analyzed.recommendations.length).toBeGreaterThan(0);

    // 5. Verify accuracy evaluation is strictly "Not evaluated" without ground truth
    expect(analyzed.accuracyEvaluation.status).toBe('not_evaluated');
    expect(analyzed.accuracyEvaluation.message).toBe('Not evaluated — ground truth not provided');

    // 6. Verify Analyst cannot approve recommendation directly (RBAC enforcement)
    const recId = analyzed.recommendations[0].id;
    const deniedApprove = await fetch(
      `${baseUrl}/api/missions/${demoBundle.mission.id}/recommendations/${recId}/review`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${analystToken}`,
        },
        body: JSON.stringify({ decision: 'approved', reviewerNotes: 'Attempt by analyst' }),
      }
    );
    expect(deniedApprove.status).toBe(403);

    // 7. Authenticate as Incident Commander & approve draft recommendation
    const cmdAuth = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'incident_commander' }),
    });
    const { token: cmdToken } = (await cmdAuth.json()) as { token: string };

    const approveRes = await fetch(
      `${baseUrl}/api/missions/${demoBundle.mission.id}/recommendations/${recId}/review`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cmdToken}`,
        },
        body: JSON.stringify({
          decision: 'approved',
          reviewerNotes: 'Verified boat access via northern embankment.',
        }),
      }
    );
    expect(approveRes.status).toBe(200);
    const { bundle: reviewed } = (await approveRes.json()) as { bundle: MissionBundle };
    expect(reviewed.recommendations[0].reviewStatus).toBe('approved');
    expect(reviewed.recommendations[0].reviewedByRole).toBe('incident_commander');

    // 8. Log export provenance & generate structured summary
    const expRes = await fetch(`${baseUrl}/api/missions/${demoBundle.mission.id}/exports/log`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${analystToken}`,
      },
      body: JSON.stringify({
        format: 'geojson',
        status: 'ready',
        recordCount: analyzed.detections.length,
        excludedCount: 0,
      }),
    });
    expect(expRes.status).toBe(200);

    // 9. Update mission metadata via PATCH /api/missions/:id and verify validation
    const patchBad = await fetch(`${baseUrl}/api/missions/${createdJson.bundle.mission.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${analystToken}`,
      },
      body: JSON.stringify({ centerLat: 199 }),
    });
    expect(patchBad.status).toBe(400);

    const patchOk = await fetch(`${baseUrl}/api/missions/${createdJson.bundle.mission.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${analystToken}`,
      },
      body: JSON.stringify({
        name: 'E2E Updated Sector Alpha',
        status: 'Ready for Analysis',
      }),
    });
    expect(patchOk.status).toBe(200);
    const { bundle: editedMission } = (await patchOk.json()) as { bundle: MissionBundle };
    expect(editedMission.mission.name).toBe('E2E Updated Sector Alpha');
    expect(editedMission.mission.status).toBe('Ready for Analysis');

    // 10. Upload Response Resources CSV and confirm bundle.resources populates cleanly
    const csvForm = new FormData();
    csvForm.append(
      'file',
      new Blob(
        [
          'name,type,capacity,availability,lat,lon\nUnit Alpha Boat,Swift Water Rescue,8 personnel,Available,26.752,94.211\n',
        ],
        { type: 'text/csv' }
      ),
      'resources.csv'
    );
    csvForm.append('sourceType', 'Response Resources');
    csvForm.append('temporalTag', 'baseline');
    csvForm.append('acquisitionTime', '2026-07-15T06:00:00Z');
    csvForm.append('crs', 'EPSG:4326');
    csvForm.append('metadata', '{}');

    const uploadRes = await fetch(`${baseUrl}/api/missions/${createdJson.bundle.mission.id}/assets`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${analystToken}` },
      body: csvForm,
    });
    expect(uploadRes.status).toBe(201);
    const { bundle: withResources } = (await uploadRes.json()) as { bundle: MissionBundle };
    expect(withResources.resources.some((r) => r.name === 'Unit Alpha Boat')).toBe(true);

    // 11. Reject invalid export format
    const badExport = await fetch(`${baseUrl}/api/missions/${createdJson.bundle.mission.id}/exports/log`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${analystToken}`,
      },
      body: JSON.stringify({ format: 'invalid_fmt', status: 'ready', recordCount: 1, excludedCount: 0 }),
    });
    expect(badExport.status).toBe(400);

    // Cleanup created E2E mission as administrator
    const admAuth = await fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'administrator' }),
    });
    const { token: admToken } = (await admAuth.json()) as { token: string };
    const delRes = await fetch(`${baseUrl}/api/missions/${createdJson.bundle.mission.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${admToken}` },
    });
    expect(delRes.status).toBe(200);
  });
});
