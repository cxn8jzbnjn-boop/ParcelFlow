"""Run from the project root with uvicorn server:app."""

import os, json, time, secrets, hmac, sqlite3
from pathlib import Path
from contextlib import contextmanager, asynccontextmanager
from fastapi import FastAPI, Response, HTTPException, Cookie
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from typing import Literal


def now():
    return int(time.time() * 1000)


@contextmanager
def database():
    url = os.getenv("DATABASE_URL")
    if url:
        import psycopg

        conn = psycopg.connect(url)
    else:
        conn = sqlite3.connect(os.getenv("SQLITE_FILE", "warehouse.db"))
    try:
        with conn:

            def run(sql, *args):
                return conn.execute(sql.replace("?", "%s") if url else sql, args)

            yield run
    finally:
        conn.close()


@asynccontextmanager
async def lifespan(app):
    with database() as run:
        run(
            "CREATE TABLE IF NOT EXISTS parcels(id TEXT PRIMARY KEY,version INTEGER NOT NULL,data TEXT NOT NULL)"
        )
        run(
            "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,role TEXT,expires BIGINT)"
        )
    yield


app = FastAPI(title="ParcelFlow", lifespan=lifespan)


@app.middleware("http")
async def no_store(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/") or request.url.path == "/":
        response.headers["Cache-Control"] = "no-store"
    return response


stages = ["Received", "Sorted", "In transit", "Delivered"]


class Login(BaseModel):
    role: Literal["Admin", "Operator"]
    password: str


class Change(BaseModel):
    action: Literal["create", "flag", "advance"]
    id: str = Field(pattern=r"^[A-Z0-9][A-Z0-9-]{2,29}$")
    city: (
        Literal["Sydney", "Melbourne", "Brisbane", "Perth", "Adelaide", "Gold Coast"]
        | None
    ) = None
    kg: float | None = Field(None, gt=0, le=1000)
    version: int | None = None


@app.post("/api/login")
def login(info: Login, response: Response):
    password = os.getenv(info.role.upper() + "_PASSWORD")
    if not password or not hmac.compare_digest(
        password.encode(), info.password.encode()
    ):
        raise HTTPException(401, "Invalid login")
    return start_session(info.role, response)


@app.post("/api/recruiter")
def recruiter(response: Response):
    # No staff credentials are accepted by this endpoint.
    return start_session("Recruiter", response)


def start_session(role, response):
    token = secrets.token_urlsafe(32)
    with database() as run:
        run("DELETE FROM sessions WHERE expires<=?", now())
        run(
            "INSERT INTO sessions VALUES(?,?,?)",
            token,
            role,
            now() + (1800000 if role == "Recruiter" else 28800000),
        )
    response.set_cookie(
        "session",
        token,
        httponly=True,
        samesite="strict",
        secure=os.getenv("SECURE_COOKIE") == "yes",
        max_age=1800 if role == "Recruiter" else 28800,
    )
    return {"role": role}


@app.post("/api/logout")
def logout(response: Response, session: str = Cookie("")):
    with database() as run:
        run("DELETE FROM sessions WHERE token=?", session)
    response.delete_cookie("session")
    return {}


def auth(run, session):
    row = run(
        "SELECT role FROM sessions WHERE token=? AND expires>?", session, now()
    ).fetchone()
    if not row:
        raise HTTPException(401, "Sign in")
    return row[0]


def public_examples():
    """Generate an isolated read-only dataset without querying warehouse records."""
    minute = 60000
    anchor = now() // 3600000 * 3600000
    cities = ["Sydney", "Melbourne", "Brisbane", "Perth", "Adelaide", "Gold Coast"]
    for i in range(72):
        age = i * 110 + (i // 12) * 120
        stage = [2, 1, 0, 3, 1, 2, 0, 3][i % 8] if i < 16 else (2 if i % 11 == 0 else 3)
        missing = i in (4, 22)
        history = [
            [stages[j], anchor - minute * (age + (stage - j) * 90)]
            for j in range(stage + 1)
        ]
        if missing:
            history.append(["Missing", history[-1][1] + 15 * minute])
        yield dict(
            id=f"PF-{8042 - i}",
            city=cities[i % 6],
            kg=round(1.2 + i % 13 * 0.7, 1),
            stage=stage,
            missing=missing,
            history=history,
        )


def snapshot(run, role):
    if role == "Recruiter":
        return dict(role=role, rows=list(public_examples()))
    return dict(
        role=role, rows=[json.loads(row[0]) for row in run("SELECT data FROM parcels")]
    )


def insert(run, p):
    if not run(
        "INSERT INTO parcels VALUES(?,?,?) ON CONFLICT(id) DO NOTHING",
        p["id"],
        len(p["history"]),
        json.dumps(p),
    ).rowcount:
        raise HTTPException(409, "Tracking ID already registered")


@app.get("/api/parcels")
def parcels(session: str = Cookie("")):
    with database() as run:
        return snapshot(run, auth(run, session))


@app.post("/api/parcels")
def modify(change: Change, session: str = Cookie("")):
    with database() as run:
        role = auth(run, session)
        if role not in ("Admin", "Operator"):
            raise HTTPException(403, "Read-only account")
        if change.action == "create":
            if not change.city or not change.kg:
                raise HTTPException(422, "Weight and destination required")
            insert(
                run,
                dict(
                    id=change.id,
                    kg=change.kg,
                    city=change.city,
                    stage=0,
                    missing=False,
                    history=[["Received", now()]],
                ),
            )
        else:
            row = run("SELECT data FROM parcels WHERE id=?", change.id).fetchone()
            if not row:
                raise HTTPException(404, "Unknown parcel")
            p = json.loads(row[0])
            if p["stage"] == 3:
                raise HTTPException(409, "Already delivered")
            if change.action == "advance":
                if p["missing"]:
                    raise HTTPException(409, "Locate parcel first")
                p["stage"] += 1
                event = stages[p["stage"]]
            else:
                if p["missing"] and role != "Admin":
                    raise HTTPException(403, "Admin required to resolve missing parcel")
                p["missing"] = not p["missing"]
                event = "Missing" if p["missing"] else "Located"
            p["history"].append([event, now()])
            if not run(
                "UPDATE parcels SET data=?,version=version+1 WHERE id=? AND version=?",
                json.dumps(p),
                change.id,
                change.version,
            ).rowcount:
                raise HTTPException(409, "Parcel changed. Reopen and retry.")
        return snapshot(run, role)


@app.get("/health")
def health():
    with database() as run:
        run("SELECT 1").fetchone()
    return {"ready": True}


@app.get("/", response_class=HTMLResponse)
def home():
    return (
        Path("dist/index.html")
        .read_text()
        .replace("<meta charset", "<meta name=server><meta charset")
    )


app.mount("/", StaticFiles(directory="dist"))
