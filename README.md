# CampusConnect API

Flask API for browsing events and managing event registrations with Supabase.

## Local setup

Use Python 3.14.10 (or a compatible Python version), then run these commands from the repository root:

```powershell
cd Backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `Backend/.env`, then start the development server:

```powershell
python app.py
```

The API listens on `http://localhost:5000` by default.

## React frontend

The React/Vite app is in `frontend/`. Start the Flask API first, then from a
second terminal:

```powershell
cd frontend
Copy-Item .env.example .env
npm install
npm run dev
```

Set `VITE_API_URL` in `frontend/.env` if the Flask API is not at
`http://localhost:5000`. In the header, enter an existing `users.id` to use
the student registration features. Authentication is intentionally disabled.

## Seat capacity setup

The existing backend had no event create/update/delete routes or capacity
fields. Before using those features, run `Backend/capacity_migration.sql` once
in the Supabase SQL editor. It adds `events.capacity` and `events.is_open`, a
unique registration constraint, and database functions that serialize seat
reservations, remove an event and its registrations atomically, and return
applicant counts. Existing events receive capacity `0`; set a real capacity in
the organizer view before accepting registrations. The migration assumes
`events.id`, `registrations.user_id`, and `registrations.event_id` are UUIDs,
and that the existing `events` table accepts `title`, `description`,
`location`, `date`, and `category` fields used by the design.

The app refreshes API data every 12 seconds. Database requests still follow
the Supabase grants and RLS policies configured for the existing publishable
key.

## Vercel deployment

Import this GitHub repository in Vercel and set the project **Root Directory**
to `frontend`. The included `frontend/vercel.json` selects Vite, builds with
`npm run build`, serves `dist`, and rewrites SPA routes to `index.html`.
Configure this environment variable for Production (and Preview if needed):

```text
VITE_API_URL=https://campusconnect-9mxl.onrender.com
```

The API URL is also set in `frontend/.env.production`; Vercel environment
settings can override it. Redeploy after changing environment variables.

## API routes

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/events` | List events |
| GET | `/api/events/<id>` | Get event details |
| POST | `/api/registrations` | Create a registration; send JSON containing `user_id` and `event_id` |
| GET | `/api/me/registrations?user_id=<id>` | List registrations for the supplied user ID |
| GET | `/api/events/<id>/registrations` | List event registrations and linked user details |

## Deploy to Render

The root `render.yaml` defines a Python web service with `Backend` as its service root, `pip install -r requirements.txt` as its build command, and Gunicorn as its production server.

1. Push this repository to GitHub, leaving `Backend/.env` untracked.
2. In Render, create a Blueprint from the GitHub repository and review the service configuration.
3. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` when Render prompts for the unsynced environment variables.
4. Deploy and check the service URL at `/` before trying the API routes.

The API currently allows cross-origin requests from any origin and does not authenticate users. The `user_id` query/body values are caller supplied. Supabase table access still depends on the project's database grants and Row Level Security policies; make sure those policies allow the intended public operations.
