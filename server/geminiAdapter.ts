import { GoogleGenAI, Type } from '@google/genai';
import type { MissionBriefSummary, MissionBundle } from '../src/shared/types';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/**
 * Generates an evidence-constrained structured mission summary.
 * When GEMINI_API_KEY is configured, uses gemini-4-hydrogen with strict JSON schema
 * grounded exclusively in the mission's structured evidence. Otherwise returns a
 * transparent deterministic summary without claiming LLM generation.
 */
export async function generateEvidenceConstrainedSummary(
  bundle: MissionBundle
): Promise<MissionBriefSummary> {
  const now = new Date().toISOString();
  const structuredEvidence = {
    missionName: bundle.mission.name,
    disasterType: bundle.mission.disasterType,
    region: bundle.mission.affectedRegion,
    isDemo: bundle.mission.isDemo,
    assetCount: bundle.assets.length,
    detectionCount: bundle.detections.length,
    georeferencedCount: bundle.georeferences.filter((g) => g.latitude !== null).length,
    severeDamageCount: bundle.damageAssessments.filter((d) => d.severity === 'Severe').length,
    priorityZones: bundle.priorityZones.map((z) => ({
      id: z.id,
      name: z.name,
      score: z.priorityScore,
      tier: z.priorityTier,
      missingInputs: z.missingInputs,
      accessSummary: z.accessSummary,
    })),
    recommendations: bundle.recommendations.map((r) => ({
      id: r.id,
      zone: r.priorityZoneName,
      action: r.recommendedAction,
      reviewStatus: r.reviewStatus,
      missingDataWarnings: r.missingDataWarnings,
    })),
    accuracyStatus: bundle.accuracyEvaluation.message,
  };

  const ai = getGeminiClient();
  if (!ai) {
    const topZone = bundle.priorityZones[0];
    return {
      source: 'deterministic_template',
      modelName: 'Deterministic Evidence Formatter (GEMINI_API_KEY unset)',
      generatedAt: now,
      executiveSummary: `${bundle.mission.name} (${bundle.mission.disasterType}) covers ${bundle.mission.affectedRegion}. Processed ${bundle.assets.length} asset(s), yielding ${bundle.detections.length} detection(s) and ${bundle.priorityZones.length} priority zone(s). ${
        topZone
          ? `Highest ranked decision-support sector is ${topZone.name} (score ${topZone.priorityScore}/100, ${topZone.priorityTier}).`
          : 'No priority zones computed yet.'
      }`,
      keyFindings: [
        `Data origin: ${bundle.mission.isDemo ? 'SYNTHETIC DEMO DATA' : 'User-ingested mission assets'}.`,
        `${bundle.georeferences.filter((g) => g.latitude !== null).length} of ${bundle.detections.length} detection(s) have ground coordinates.`,
        `Georeferencing evaluation: ${bundle.accuracyEvaluation.message}`,
      ],
      criticalGaps: Array.from(
        new Set(bundle.priorityZones.flatMap((z) => z.missingInputs))
      ),
      caveat:
        'Decision-support summary generated deterministically from recorded mission evidence. Not an official emergency directive.',
    };
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Summarize ONLY the facts present in this structured disaster-assessment mission JSON. Do not invent coordinates, casualty numbers, or live feeds. Cite record IDs where helpful. Explicitly mention if isDemo is true.\n\nEVIDENCE JSON:\n${JSON.stringify(structuredEvidence)}`,
      config: {
        systemInstruction:
          'You are an objective geospatial disaster-assessment analyst. Strictly limit claims to the provided evidence JSON. Never invent external facts or imply automatic emergency dispatch.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            keyFindings: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            criticalGaps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['executiveSummary', 'keyFindings', 'criticalGaps'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      executiveSummary?: string;
      keyFindings?: string[];
      criticalGaps?: string[];
    };

    return {
      source: 'gemini',
      modelName: 'gemini-4-hydrogen (structured evidence-constrained)',
      generatedAt: now,
      executiveSummary: parsed.executiveSummary || 'Summary unavailable.',
      keyFindings: Array.isArray(parsed.keyFindings) ? parsed.keyFindings : [],
      criticalGaps: Array.isArray(parsed.criticalGaps) ? parsed.criticalGaps : [],
      caveat:
        'AI-assisted summary strictly constrained to mission evidence records. Human analyst verification required.',
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unknown Gemini API error';
    return {
      source: 'deterministic_template',
      modelName: `Deterministic Fallback (Gemini call failed: ${errMsg})`,
      generatedAt: now,
      executiveSummary: `Gemini structured summary unavailable (${errMsg}). Mission has ${bundle.detections.length} detection(s) and ${bundle.priorityZones.length} priority zone(s).`,
      keyFindings: [
        `Assets ingested: ${bundle.assets.length}`,
        `Accuracy status: ${bundle.accuracyEvaluation.message}`,
      ],
      criticalGaps: Array.from(new Set(bundle.priorityZones.flatMap((z) => z.missingInputs))),
      caveat: 'Fallback deterministic summary. Verify API key or quota in Settings.',
    };
  }
}
