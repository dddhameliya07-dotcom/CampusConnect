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
