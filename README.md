# The Photocopy Economy - Full Stack Project

Campus knowledge marketplace where students upload, discover, and rate academic resources (notes, PYQs, lab records, assignments).

## 1. What We Built

This project solves three hackathon jobs with two separate portals:

1. Upload and organization in under 60 seconds.
2. Discovery via filters + search + sorting.
3. Reputation with votes, ratings, flags, and contributor leaderboard.

Portals:
- `Uploader Portal` (`/uploader.html`) for contributors to upload files.
- `Student Access Portal` (`/access.html`) for discovery, preview, download, rating, voting, and flagging.

## 2. Architecture

- `public/` frontend (HTML/CSS/Vanilla JS)
- `src/server.js` backend (Node.js HTTP server + REST API)
- `MongoDB` primary database (Compass/local or Atlas)
- `data/resources.json` seed/fallback data (used when MongoDB is not configured)
- `uploads/` uploaded files (PDF/image/other binary)

The frontend and backend run from one server on `http://localhost:3000`.

## 3. Features Implemented

1. Upload resources:
- Metadata: college, branch, semester, subject, type, exam year, description.
- File upload using base64 payload (no external dependency).
- Auto-tags inferred from title/type keywords.

2. Discovery:
- Filter by college, branch, semester, subject, resource type, year uploaded.
- Search by text query.
- Sort by most recent, most downloaded, highest rated.
- Preview in modal before download.

3. Reputation:
- Upvote/downvote (one active vote per user per resource).
- 1-5 rating (latest rating per user is retained).
- Flag inaccurate resource.
- Contributor score leaderboard.
- Verified badge based on community quality signal.

## 4. API Endpoints

- `GET /api/health`
- `GET /api/meta`
- `GET /api/resources`
- `POST /api/resources`
- `POST /api/resources/:id/vote`
- `POST /api/resources/:id/rate`
- `POST /api/resources/:id/flag`
- `GET /api/resources/:id/download`
- `GET /api/contributors`

## 5. Step-by-Step Design and Build Guide

### Step 1: Define resource schema
Design a single resource object containing:
- identity (`id`, `title`, `subject`, `resourceType`)
- academic mapping (`college`, `branch`, `semester`, `examYear`)
- quality (`upvotes`, `downvotes`, `ratingSum`, `ratingCount`, `flags`)
- ownership (`uploaderId`, `uploaderName`)
- asset (`filePath`, `mimeType`, `fileName`)

### Step 2: Build upload flow first
Implement upload form and `POST /api/resources`.
Reason: without uploads, discovery and reputation cannot be tested.

### Step 3: Add filtering and sorting APIs
Implement `GET /api/resources` with query-based filtering + sort.
Reason: freshers browse by filters more than keyword search.

### Step 4: Add quality controls
Implement vote/rate/flag endpoints.
Reason: raw repository without quality signal becomes noisy quickly.

### Step 5: Add contributor reputation
Compute uploader leaderboard score from uploads, upvotes, ratings, downloads, flags.
Reason: motivates seniors to share better material.

### Step 6: Add preview + download tracking
Preview and download route; increment download count.
Reason: helps users trust before downloading and improves ranking signal.

### Step 7: Polish UI for hackathon demo
Single-page dashboard with three panels:
- Upload
- Search & filter
- Contributor leaderboard

## 6. Run Locally

```bash
node -v
npm install
npm start
```

Then open:
- `http://localhost:3000` (portal home)
- `http://localhost:3000/uploader.html`
- `http://localhost:3000/access.html`

### Connect with MongoDB Compass

1. Open MongoDB Compass and ensure your local server is running.
2. Use the connection string:
- `mongodb://127.0.0.1:27017`
3. Start backend with Mongo environment variables.

PowerShell:
```powershell
$env:MONGODB_URI="mongodb://127.0.0.1:27017"
$env:MONGODB_DB="photocopy_economy"
$env:MONGODB_COLLECTION="resources"
npm start
```

Notes:
- If the collection is empty, seed data from `data/resources.json` is inserted automatically.
- `GET /api/health` returns `datastore: "mongo"` when Mongo is active.

## 7. Optional AI Upgrades (Next)

1. OCR auto-tagging:
- On upload, run OCR and suggest subject/semester/type.

2. Quality prediction:
- Estimate if notes likely cover full syllabus units.

3. Duplicate detection:
- Compare hash/title similarity to avoid repeated uploads.

## 8. Suggested Team Split (2-4 members)

1. Backend: APIs + data model + scoring logic.
2. Frontend: UI/UX + filtering + preview.
3. Data/AI: OCR tagging + quality heuristics.
4. QA/Demo: seed data + edge-case testing + pitch deck.
