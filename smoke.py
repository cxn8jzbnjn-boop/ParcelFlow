"""HTTP smoke test against a disposable local deployment."""

from pathlib import Path
import httpx
import sys, time

credentials = dict(line.split("=", 1) for line in Path(".env").read_text().splitlines())
with httpx.Client(base_url="http://127.0.0.1:8000", trust_env=False) as client:
    for i in range(45):
        try:
            if client.get("/health").status_code == 200:
                break
        except httpx.TransportError:
            pass
        time.sleep(1)
    else:
        raise RuntimeError("Service failed readiness")
    assert client.get("/api/parcels").status_code == 401
    client.post(
        "/api/login", json={"role": "Admin", "password": credentials["ADMIN_PASSWORD"]}
    ).raise_for_status()
    if sys.argv[1] == "create":
        assert client.get("/api/parcels").json()["rows"] == []
        client.post(
            "/api/parcels",
            json={"action": "create", "id": "PF-CI-1", "city": "Perth", "kg": 2.4},
        ).raise_for_status()
    rows = client.get("/api/parcels").json()["rows"]
    assert len(rows) == 1 and rows[0]["id"] == "PF-CI-1" and rows[0]["city"] == "Perth"
    client.post("/api/logout").raise_for_status()
    assert client.get("/api/parcels").status_code == 401
    print("HTTP check passed", sys.argv[1])
