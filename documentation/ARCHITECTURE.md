# Architecture

```
 Browser (client/)  ──HTTP/JSON, session cookie──►  Node / Express (server/)  ──HTTP/JSON──►  FastAPI (intelligence-service/)
   Leaflet, Chart.js                                  auth, RBAC, workflow, uploads,             TF-IDF, DBSCAN, priority, risk,
                                                      notifications, reports                     forecast, classification, image
                                                              │                                         │
                                                              ▼                                         ▼
                                                         MongoDB (Mongoose)                    Gemini API (optional, server-side only)
```

* The Node server is the only component that talks to the database and to browsers. The Python service is **stateless**: Node sends the records
  needed for each calculation and receives numbers, explanations and traces. It can be restarted or scaled independently.
* If the Python service is down, complaints are still saved and routed by category; they are flagged `analysisStatus: pending` and
  an administrator can press *Re-run analysis* later. Intelligence screens show a clear "service offline" message (HTTP 503).
* Every algorithm parameter lives in the `Setting` collection (defaults in `server/config/defaults.js`, mirrored in `intelligence-service/app/config.py`)
  and is sent with each request, so nothing is hidden in code.

## Server layout
| Path | Responsibility |
|---|---|
| `server/app.js` / `index.js` | App factory (used by tests), security headers (Helmet + CSP), sessions, CSRF header guard, static files, error handler; entry point and scheduler |
| `server/models/index.js` | User, Department, Complaint, StatusHistory, Notification, Feedback, ActivityLog, Setting, Counter, PredictionRecord |
| `server/routes/auth.js` | Register, portal-aware login, one-click guided tour (`/auth/demo`), logout, `/me` |
| `server/routes/complaints.js` | List/map/detail/create/edit/withdraw/assign/claim/status/notes/resolve/reopen/feedback/classification/duplicate review/re-analyse |
| `server/routes/admin.js` | Users, departments, activity log, settings, forced recompute |
| `server/routes/insights.js` | Dashboards, analytics, CSV reports, Intelligence Centre and hotspot endpoints, citizen suggestion endpoint |
| `server/routes/misc.js` | Public stats, departments, notifications, authorised file download |
| `server/services/analysis.js` | Submission pipeline (classify → image → duplicates), global re-scoring of priority and risk, alert notifications |
| `server/middleware/` | Session user loading, role guards, upload validation (type, size, count, magic bytes) |

## Security measures
* Passwords hashed with bcrypt (cost 12); session cookies `HttpOnly`, `SameSite=Lax`, `Secure` in production; session id regenerated at login.
* Server-side role checks on every route; record-level scoping (a citizen sees only their own complaints, an officer only assigned cases or their department's unclaimed pool).
  Citizens never receive priority, risk, duplicate or classification internals.
* CSRF: state-changing calls must carry `X-Requested-With: CivicLens` (plus SameSite cookies). Login and registration are rate-limited.
* Uploads: JPEG/PNG/WebP only, 5 MB each, 4 per request, random file names, content signature verified, served only through an authorised endpoint (never as public static files).
* CSV export neutralises spreadsheet formula injection. Regular-expression search input is escaped. Secrets are read from environment variables only; a test asserts that no key names appear in client code.

## Data model highlights
`Complaint` stores citizen, title, description, category, location name, latitude/longitude, image references, AI classification (provider, confidence, matched terms,
fallback reason, whether a human corrected it), image analysis, duplicate matches with review decision, priority (score, level, explanation, per-factor contributions),
risk (score, level, overdue flag, contributions), department, assigned officer, deadline, notes, resolution details with evidence, and status. Status changes are recorded in `StatusHistory`.
