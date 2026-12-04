# CivicLens

Civic issue intelligence: citizens report problems, three analysis engines understand them, officers get a ranked queue, and everyone is notified until it is fixed.

**The three engines** (Python, `intelligence-service/`)
1. **Duplicate detection** - TF-IDF + cosine similarity + distance gate. Citizens see similar nearby reports while typing and can add "I'm affected too" instead of filing a duplicate; admins review the rest in *Duplicate review*.
2. **Hotspot discovery** - DBSCAN with Haversine distance. Cluster outlines, 14-day growth trend, auto-suggested radius (k-distance elbow), and *Assign whole hotspot* to one officer in one click.
3. **Priority scoring** - weighted, explainable score (severity, density, recurrence, age, public impact incl. neighbours affected). Every number shows why. New complaints are routed to the right department and the least-loaded officer automatically.

## Who signs in how
| Who | Where | Data they see |
|---|---|---|
| Anyone exploring | **Launch live demo** button on the home page (no password) - switch Administrator / Officer / Citizen from the top bar | Pre-loaded sample workspace (~270 analysed complaints). Read-only for settings/accounts. |
| Citizen | Sign in > *Citizen* tab, or create an account | **Only their own complaints - starts empty** |
| Officer | *Officer* tab (request access; an admin approves) | Their department's real complaints, ranked by priority |
| Administrator | *Administrator* tab - the account from `ADMIN_EMAIL` / `ADMIN_PASSWORD` | **Everything, including the sample data**, so a presentation is never blank |

Sample records and real records never mix: real citizens/officers never see sample complaints, and scoring is run separately for each group. *Settings > Sample data and routing* lets the administrator **reload or remove** the sample data at any time (real data is untouched). On the very first start it loads automatically (`AUTO_SEED=true`).

There is no Google sign-in; accounts are email + password stored in MongoDB.

## Run locally
```bash
npm install                      # also copies browser libraries into client/vendor
cp .env.example .env             # set SESSION_SECRET, MONGODB_URI, ADMIN_PASSWORD
cd intelligence-service && python -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
uvicorn app.main:app --port 8001 &   # analysis engine
cd .. && npm start               # http://localhost:3000
```
Presenting to faculty: open the site, click **Launch live demo**. Or sign in as administrator with your `ADMIN_EMAIL` / `ADMIN_PASSWORD` to see the same data with full control (sample officers sign in with `SEED_DEFAULT_PASSWORD`, e.g. `aravind.k@civiclens.in`).

## Deploy: MongoDB Atlas + Render + Vercel
**1. MongoDB Atlas** - create a free M0 cluster, a database user, and under *Network Access* allow `0.0.0.0/0`. Copy the connection string (`mongodb+srv://...`, add `/civiclens` as the database name).

**2. Render (API + analysis engine in one container)** - push this folder to GitHub, then *New > Blueprint* and pick the repo (`render.yaml` is included). Fill in:
- `MONGODB_URI` - the Atlas string
- `ADMIN_PASSWORD` - your administrator password (login email = `ADMIN_EMAIL`)
- `BASE_URL` - your Vercel URL (set after step 3)
After deploy, note the service URL, e.g. `https://civiclens-api.onrender.com`. The first start loads the sample data (about a minute).

**3. Vercel (the website)** - open `vercel.json` and replace `YOUR-RENDER-SERVICE.onrender.com` with your Render host. Import the repo in Vercel (no framework, no build command; `vercel.json` already sets the output folder to `client`). Vercel forwards `/api/*` to Render, so cookies stay first-party and no CORS setup is needed.

Notes: Render's free tier sleeps after ~15 minutes idle; the first request then takes up to a minute (the site shows a "waking the server" notice). Ping `/api/health` every 10 minutes (UptimeRobot) to keep it warm. Photos are stored in MongoDB, so redeploys never lose them. The Render URL also serves the full site by itself if you want a fallback.

## Environment variables
See `.env.example`. Important ones: `MONGODB_URI`, `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `AUTO_SEED`, `SEED_LOGINS` (set `false` to disable password sign-in for sample officers/citizens in production), `GEMINI_API_KEY` (optional, better classification and photo analysis).

## Tests
`npm test` (needs MongoDB; set `MONGODB_URI_TEST`) runs 31 API tests; `cd intelligence-service && pytest` runs 24 algorithm tests. Algorithm details: `documentation/ALGORITHMS.md`.
