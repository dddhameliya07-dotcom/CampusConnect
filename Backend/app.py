"""Public CampusConnect event API backed by Supabase."""

import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from postgrest import APIError
from supabase import Client, create_client

load_dotenv(Path(__file__).resolve().with_name(".env"))

app = Flask(__name__)

supabase_url = os.environ.get("SUPABASE_URL")
supabase_key = os.environ.get("SUPABASE_PUBLISHABLE_KEY")
if not supabase_url or not supabase_key:
    raise RuntimeError("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in Backend/.env")
supabase: Client = create_client(supabase_url, supabase_key)


@app.after_request
def allow_all_origins(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
    return response


def error_response(error, status=500):
    message = getattr(error, "message", str(error))
    return jsonify({"error": message}), status


@app.get("/")
def index():
    return jsonify({"service": "CampusConnect API"})


@app.get("/api/events")
def list_events():
    try:
        result = supabase.table("events").select("*").execute()
        # Count from the existing registrations table instead of requiring the
        # optional count RPC to be present in PostgREST's schema cache.
        counts = {}
        start = 0
        while True:
            page = (supabase.table("registrations").select("event_id")
                    .range(start, start + 999).execute().data)
            for row in page:
                key = str(row["event_id"])
                counts[key] = counts.get(key, 0) + 1
            if len(page) < 1000:
                break
            start += 1000
        return jsonify([{**event, "registration_count": counts.get(str(event.get("id")), 0)} for event in result.data])
    except APIError as error:
        return error_response(error)


@app.get("/api/events/<event_id>")
def event_details(event_id):
    try:
        result = (supabase.table("events").select("*")
                  .eq("id", event_id).maybe_single().execute())
        if result.data is None:
            return jsonify({"error": "Event not found"}), 404
        return jsonify(result.data)
    except APIError as error:
        return error_response(error)


@app.post("/api/registrations")
def create_registration():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400
    user_id = payload.get("user_id")
    event_id = payload.get("event_id")
    if not user_id or not event_id:
        return jsonify({"error": "user_id and event_id are required"}), 400

    try:
        result = supabase.rpc("register_for_event", {
            "p_user_id": user_id, "p_event_id": event_id
        }).execute()
        return jsonify(result.data), 201
    except APIError as error:
        message = getattr(error, "message", str(error))
        code = getattr(error, "code", None)
        if code == "PGRST202" or "could not find the function public.register_for_event" in message.lower():
            return error_response(
                "Registration setup is missing in Supabase. Run Backend/capacity_migration.sql "
                "in the Supabase SQL Editor, then retry.", 503
            )
        if "already registered" in message.lower():
            return error_response("User is already registered for this event", 409)
        if "full" in message.lower() or "closed" in message.lower():
            return error_response(message, 409)
        if getattr(error, "code", None) == "23503":
            return error_response("user_id or event_id does not reference an existing row", 400)
        return error_response(error)


@app.delete("/api/registrations/<registration_id>")
def delete_registration(registration_id):
    user_id = (request.args.get("user_id") or "").strip()
    if not user_id:
        return jsonify({"error": "user_id query parameter is required"}), 400
    try:
        result = (supabase.table("registrations").delete().eq("id", registration_id)
                  .eq("user_id", user_id).select("id").execute())
        if not result.data:
            return jsonify({"error": "Registration was not deleted. Check the selected user ID and Supabase DELETE policy."}), 404
        return jsonify({"deleted": True})
    except APIError as error:
        if getattr(error, "code", None) == "42501":
            return error_response(
                "Supabase denied this deregistration. Run the latest Backend/capacity_migration.sql "
                "to add the public DELETE grant and policy.", 403
            )
        return error_response(error)


@app.post("/api/events")
def create_event():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not payload.get("title"):
        return jsonify({"error": "A title is required"}), 400
    try:
        result = supabase.table("events").insert(payload).select("*").execute()
        return jsonify(result.data[0]), 201
    except APIError as error:
        return error_response(error, 400)


@app.patch("/api/events/<event_id>")
def update_event(event_id):
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not payload:
        return jsonify({"error": "A JSON object with event changes is required"}), 400
    try:
        result = supabase.table("events").update(payload).eq("id", event_id).select("*").execute()
        if not result.data:
            return jsonify({"error": "Event not found"}), 404
        return jsonify(result.data[0])
    except APIError as error:
        return error_response(error, 400)


@app.delete("/api/events/<event_id>")
def delete_event(event_id):
    try:
        result = supabase.rpc("delete_event_and_registrations", {"p_event_id": event_id}).execute()
        if not result.data:
            return jsonify({"error": "Event not found"}), 404
        return jsonify({"deleted": True})
    except APIError as error:
        return error_response(error, 400)


@app.get("/api/me/registrations")
def current_user_registrations():
    # With authentication disabled, callers supply the user_id themselves.
    user_id = request.args.get("user_id")
    if not user_id:
        return jsonify({"error": "user_id query parameter is required"}), 400
    try:
        result = (supabase.table("registrations")
                  .select("id,user_id,event_id,created_at,events(*)")
                  .eq("user_id", user_id).execute())
        return jsonify(result.data)
    except APIError as error:
        return error_response(error)


@app.get("/api/events/<event_id>/registrations")
def event_attendees(event_id):
    # This list is public because authorization was explicitly disabled.
    try:
        result = (supabase.table("registrations")
                  .select("id,user_id,event_id,created_at,users(*)")
                  .eq("event_id", event_id).execute())
        return jsonify(result.data)
    except APIError as error:
        return error_response(error)


@app.route("/api/<path:path>", methods=["OPTIONS"])
@app.route("/api/", methods=["OPTIONS"])
def cors_preflight(path=""):
    return "", 204


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), debug=False)
