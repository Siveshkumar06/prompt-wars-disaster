import fs from 'fs';
import path from 'path';
import { createSyntheticDemoMissionBundle } from '../src/shared/demoSeed';
import type { MissionBundle } from '../src/shared/types';

export interface MissionRepository {
  listBundles(): Promise<MissionBundle[]>;
  getBundle(missionId: string): Promise<MissionBundle | undefined>;
  saveBundle(bundle: MissionBundle): Promise<void>;
  deleteBundle(missionId: string): Promise<boolean>;
  resetDemoMission(): Promise<MissionBundle>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'missions.json');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

/**
 * Resolves a stored filename safely within UPLOADS_DIR, blocking path traversal.
 */
export function resolveSafeUploadPath(storedFileName: string): string {
  const cleanName = path.basename(storedFileName);
  const resolved = path.resolve(UPLOADS_DIR, cleanName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Unsafe upload path rejected.');
  }
  return resolved;
}

export class FileBackedMissionRepository implements MissionRepository {
  private bundles: Map<string, MissionBundle> = new Map();

  constructor() {
    this.ensureDirs();
    this.loadFromDisk();
  }

  private ensureDirs(): void {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }

  private loadFromDisk(): void {
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as MissionBundle[];
        if (Array.isArray(parsed)) {
          for (const b of parsed) {
            if (b?.mission?.id) {
              this.bundles.set(b.mission.id, b);
            }
          }
        }
      } catch {
        this.bundles.clear();
      }
    }

    if (this.bundles.size === 0) {
      const demo = createSyntheticDemoMissionBundle();
      this.bundles.set(demo.mission.id, demo);
      this.persistSync();
    }
  }

  private persistSync(): void {
    this.ensureDirs();
    const tmpFile = `${DB_FILE}.tmp`;
    const list = Array.from(this.bundles.values());
    fs.writeFileSync(tmpFile, JSON.stringify(list, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  }

  async listBundles(): Promise<MissionBundle[]> {
    return Array.from(this.bundles.values()).sort((a, b) =>
      b.mission.updatedAt.localeCompare(a.mission.updatedAt)
    );
  }

  async getBundle(missionId: string): Promise<MissionBundle | undefined> {
    const found = this.bundles.get(missionId);
    return found ? structuredClone(found) : undefined;
  }

  async saveBundle(bundle: MissionBundle): Promise<void> {
    bundle.mission.updatedAt = new Date().toISOString();
    this.bundles.set(bundle.mission.id, structuredClone(bundle));
    this.persistSync();
  }

  async deleteBundle(missionId: string): Promise<boolean> {
    const bundle = this.bundles.get(missionId);
    if (!bundle) return false;
    // Safely purge any uploaded files belonging to this mission
    for (const asset of bundle.assets) {
      if (!asset.isDemo && asset.previewUrl?.startsWith('/api/assets/file/')) {
        const fileId = asset.previewUrl.replace('/api/assets/file/', '');
        try {
          const safePath = resolveSafeUploadPath(fileId);
          if (fs.existsSync(safePath)) fs.unlinkSync(safePath);
        } catch {
          // Ignore already removed files
        }
      }
    }
    this.bundles.delete(missionId);
    this.persistSync();
    return true;
  }

  async resetDemoMission(): Promise<MissionBundle> {
    const demo = createSyntheticDemoMissionBundle();
    this.bundles.set(demo.mission.id, demo);
    this.persistSync();
    return structuredClone(demo);
  }
}

export const missionRepo = new FileBackedMissionRepository();
