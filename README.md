# ParcelFlow
Parcel tracking for a Brisbane distribution centre. The React client requires a FastAPI session and reads the database every five seconds. A new installation starts empty. No sample records, browser storage or offline fallback.

## Local start
With Python 3.12 installed, open a terminal here and run inside a virtual environment.

```sh
python -m pip install -r requirements.txt
python configure.py --start
```

Open http://127.0.0.1:8000 and select Admin or Operator. Use the corresponding password generated in the local .env file. Keep this file private. Stop with Ctrl+C. This path uses SQLite unless DATABASE_URL is provided. The compiled frontend is included. Serving dist by itself will not work.

## Docker and PostgreSQL
With Docker Compose and Python installed, run these commands instead.

```sh
python configure.py
docker compose up --build
```

Use the same URL and passwords. Stop with docker compose down. Compose uses PostgreSQL 16 in a persistent volume. Keep the original .env for this volume. No database port is published. SQLite and PostgreSQL are separate stores.

## Operating the app
Receive a new parcel with a unique ID, destination and weight. The six destinations map to B1–B6 in app.tsx. Camera scanning requires HTTPS or localhost. The barcode or QR code must contain the exact tracking ID. Keyboard scanners can send Enter.

Received → Sorted → In transit → Delivered. Operators can flag a missing parcel. An administrator must mark it located before it can advance. Undelivered parcels without an update for 24 hours are delayed. Alerts can overlap stage totals. Charts group events by Brisbane day. The admin CSV control exports the filtered inventory. Both roles can read parcel data.

## API and architecture
```mermaid
flowchart TD
  A[Camera or keyboard] --> B[React and TypeScript]
  B --> C[FastAPI]
  C --> D[Session and version checks]
  D --> E[(PostgreSQL or SQLite)]
```

See /docs on the running server. POST /api/login issues an eight-hour session cookie. POST /api/logout revokes it. GET /api/parcels returns the snapshot. POST /api/parcels takes an action and id. Supply city and kg for create or the current history length as version for advance and flag. Concurrent writes match ID and version. A stale update returns 409. GET /health checks database connectivity.

## Verification
Node 24 builds the client. Run npm ci, npm run check, npm run build, then python -m unittest -v. Tests use temporary SQLite by default. Only set TEST_DATABASE_URL to an empty disposable PostgreSQL database. The GitHub Actions workflow runs both backends and checks Compose persistence across container recreation. smoke.py is for isolated CI use only and creates one test record.

## Hosting boundaries
This is a small portfolio application with shared role credentials. Before exposing real workplace data, implement named accounts, login throttling, event attribution, backups and a retention policy. Use an HTTPS endpoint, SECURE_COOKIE=yes, a private database, and a secret manager for DATABASE_URL, ADMIN_PASSWORD and OPERATOR_PASSWORD. The Docker image requires an external PostgreSQL database. Run the web process on port 8000. Never commit .env, database files, exports or credentials.
