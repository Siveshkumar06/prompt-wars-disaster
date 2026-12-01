# AegisEO — Agentic AI-Powered Disaster Assessment & Emergency Response System

A full-stack geospatial decision-support prototype built for disaster-response analysts and Incident Commanders. It integrates multi-temporal satellite and UAV imagery, GIS layers, a modular 7-agent analysis pipeline, pinhole camera georeferencing, explainable sector prioritisation, human-reviewed response planning, GeoJSON/CSV exports, and ground-truth positional accuracy evaluation.

---

## Truthfulness & Scope Notice

- **Demo Mode vs. Real Models**: When no external vision inference endpoint (`VISION_MODEL_ENDPOINT`) is configured, the **Synthetic Demo Mission** uses `DemoVisionAdapter` with explicitly labelled `SIMULATED DEMO DATA` fixtures. User-uploaded missions never fabricate automated detections—analysts can inspect images/videos and record manual annotations.
- **No Live Satellite / ISRO Feed**: This prototype is **not affiliated with ISRO** and does **not** connect to live satellite downlinks. All satellite plates in the demo mission are synthetic offline assets.
- **Accuracy Target (`≤ 10 m`)**: The `≤ 10 m` challenge target is displayed strictly as a benchmark. Without uploaded ground-truth coordinates, evaluation reports **`Not evaluated — ground truth not provided`**.
- **Human-in-the-Loop Decision Support**: Priority scores are explainable indicators (`0–100`), not official hazard ratings. Response recommendations remain **Drafts** until explicitly approved or rejected by an **Incident Commander** or **Administrator**—nothing is ever auto-dispatched.

---

## Architecture Overview

- **Frontend (`src/`)**: React 19 + TypeScript + Tailwind CSS v4 (dark command-centre theme) + Leaflet (OpenStreetMap standard basemap with zero API-key requirement, interactive map coordinate picker, and offline schematic coordinate fallback) + Recharts + HTML5 Canvas annotation & async video frame-sampler.
- **Backend (`server.ts`, `server/`)**: Express server serving Vite middleware in dev and `dist/` in production with centralized JSON error handling.
  - `server/auth.ts`: HMAC-SHA256 Bearer token sessions & RBAC (`analyst`, `incident_commander`, `administrator`).
  - `server/store.ts`: `MissionRepository` interface with atomic JSON persistence (`data/missions.json`) designed for clean migration to PostgreSQL/PostGIS, plus path-traversal-confined upload storage (`uploads/`).
  - `server/orchestrator.ts`: 7-step modular Agentic AI workflow with structured handoffs, warning/error tracking, and non-duplicating step retry.
  - `server/geminiAdapter.ts`: Optional server-side `@google/genai` (`gemini-4-hydrogen`, structured JSON schema) summary generator strictly constrained to mission evidence, with deterministic template fallback when `GEMINI_API_KEY` is unset.
- **Shared Pure Logic (`src/shared/`)**:
  - `georeferencing.ts`: Pinhole camera + UAV GNSS + yaw/pitch/roll ray-ground intersection and WGS84 Haversine distance.
  - `validation.ts`: Magic-byte file signature inspection, coordinate/CRS checks, GeoJSON FeatureCollection validation, RFC-4180 CSV formula-injection escaping.
  - `exportUtils.ts`: GeoJSON FeatureCollection, Detections CSV, Damage Assessment CSV, Priority & Response Plan CSV, Ground-Truth Evaluation CSV, and Complete Mission Report JSON builders.
  - `scoring.ts`: Explainable multi-factor priority scoring with explicit missing-input tracking.
  - `accuracy.ts`: Class-constrained nearest-neighbor matching and Mean Positional Error / Median / RMSE / P90 computation.
  - `exif.ts`: Pure-TypeScript JPEG EXIF GPS/focal-length & PNG dimension reader.

---

## Supported Data Formats & Upload Limits

- **Imagery**: JPG, JPEG, PNG, TIFF (magic-byte verified; EXIF GPS/altitude/focal length extracted from JPEGs where embedded)
- **UAV Video**: MP4 (processed client-side via asynchronous configurable frame sampling with cancel control)
- **Geospatial & Telemetry**: GeoJSON (`FeatureCollection`), JSON, CSV (including Roads, Facilities, Shelters, Population, and Response Resources)
- **Upload Limit**: 25 MB per file in prototype configuration

---

## Local Setup & Commands

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure optional environment variables** (copy `.env.example` to `.env`; no secrets or map API keys required for Demo Mode):
   - `GEMINI_API_KEY`: Optional server-side key for evidence-constrained narrative briefs
   - `VISION_MODEL_ENDPOINT`: Optional external object/damage inference service URL
   - `ADMIN_PASSCODE`: Optional passcode required to elevate session role to `incident_commander` or `administrator`
   - `VITE_OSM_TILE_URL`: Optional custom OSM-compatible tile template (defaults to standard OpenStreetMap tiles)
3. **Run in development mode** (port 3000):
   ```bash
   npm run dev
   ```
4. **Typecheck & production build**:
   ```bash
   npm run lint
   npm run build
   npm run start
   ```

---

## Running Tests

Run the unit, integration, and end-to-end workflow test suite with Vitest:

```bash
npm test
```

Latest verified test suite (`tests/core.test.ts` and `tests/e2eWorkflow.test.ts`) covers:
- File magic-byte inspection & disguised script rejection
- Missing UAV metadata validation & impact reporting
- Pinhole camera ground projection & unavailable-GNSS safety
- WGS84 Haversine geodesic positional error & `"Not evaluated"` state
- Priority scoring & missing GIS layer handling
- Agent workflow simulated failure & safe non-duplicating retry
- GeoJSON RFC-7946 `[lon, lat]`, Damage CSV, Priority/Response CSV, Accuracy Evaluation CSV, Complete Mission Report JSON, & CSV formula-injection neutralization
- HMAC Bearer session verification & RBAC enforcement
- Full end-to-end HTTP API workflow test (mission create/edit/delete, CSV resource ingestion, workflow execution, RBAC approval, validation errors)

---

## Google Cloud Run Deployment

The included `Dockerfile` builds the Vite bundle and starts Express on `$PORT` (defaulting to `8080` inside the container, compatible with Cloud Run).

```bash
# 1. Authenticate and set your GCP project
gcloud config set project YOUR_PROJECT_ID

# 2. Deploy directly from source to Cloud Run
gcloud run deploy aegiseo-command-centre \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --port 8080 \
  --memory 512Mi \
  --set-env-vars "NODE_ENV=production"
```

Optional secrets (`GEMINI_API_KEY`, `ADMIN_PASSCODE`, `SESSION_SECRET`) should be mounted via Google Cloud Secret Manager (`--set-secrets`) rather than committed to source control.

### Competition Submission Checklist
- [x] Single `main` branch only
- [x] Repository size kept well below 10 MB (no large datasets, binaries, or weights committed)
- [x] `.gitignore` excludes `node_modules/`, `dist/`, `data/`, `uploads/`, `.env*`
- [x] `Dockerfile` & `.dockerignore` verified for Cloud Run startup
- [x] `npm run lint`, `npm run build`, and `npm test` executed and verified

---

## Known Prototype Limitations

- Prototype persistence uses atomic local JSON (`data/missions.json`) rather than managed PostgreSQL/PostGIS; swapping `MissionRepository` in `server/store.ts` enables PostGIS storage without touching domain logic.
- Video frame sampling executes in the browser via `<video>` + `<canvas>` rather than an embedded Jetson/ONNX GPU runtime.
- Road routing reports corridor distance and observed blockage flags from supplied GeoJSON layers rather than live turn-by-turn street routing.
