import os, unittest, tempfile
from unittest.mock import patch
from fastapi.testclient import TestClient
from server import app


class Flow(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(
            patch.dict(
                os.environ,
                SQLITE_FILE=folder.name + "/test.db",
                DATABASE_URL=os.getenv("TEST_DATABASE_URL", ""),
                ADMIN_PASSWORD="a",
                OPERATOR_PASSWORD="b",
            )
        )
        self.c = self.enterContext(TestClient(app))
        self.url = "/api/parcels"
        self.addCleanup(self.cleanup_record)
        from uuid import uuid4

        self.tracking = "PF-" + uuid4().hex[:16].upper()

    def login(self, role="Admin"):
        self.assertEqual(
            self.c.post(
                "/api/login",
                json=dict(role=role, password="a" if role == "Admin" else "b"),
            ).status_code,
            200,
        )

    def send(self, action="create", version=None, **kw):
        return self.c.post(
            self.url, json=dict(id=self.tracking, action=action, version=version, **kw)
        ).status_code

    def test_session(self):
        self.assertIn("name=server", self.c.get("/").text)
        self.assertEqual(self.c.get(self.url).status_code, 401)
        self.login()
        self.assertEqual(len(self.c.get(self.url).json()["rows"]), 0)
        self.c.post("/api/logout")
        self.assertEqual(self.c.get(self.url).status_code, 401)

    def test_lifecycle(self):
        self.login("Operator")
        self.assertEqual(self.send(city="Perth", kg=-1), 422)
        self.assertEqual(self.send(city="Perth", kg=1), 200)
        self.assertEqual(self.send(city="Perth", kg=1), 409)
        self.assertEqual(self.send("flag", 1), 200)
        self.assertEqual(self.send("advance", 2), 409)
        self.assertEqual(self.send("flag", 2), 403)
        self.login()
        self.assertEqual(self.send("flag", 2), 200)
        self.assertEqual(self.send("advance", 2), 409)
        for v in range(3, 6):
            self.assertEqual(self.send("advance", v), 200)
        self.assertEqual(self.send("advance", 6), 409)
        row = next(
            x for x in self.c.get(self.url).json()["rows"] if x["id"] == self.tracking
        )
        self.assertEqual(row["history"][-1][0], "Delivered")

    def cleanup_record(self):
        from server import database

        with database() as run:
            run("DELETE FROM parcels WHERE id=?", self.tracking)

    def test_access(self):
        self.assertEqual(
            self.c.post(
                "/api/login", json=dict(role="Admin", password="wrong")
            ).status_code,
            401,
        )
        self.assertEqual(self.send(city="Perth", kg=2), 401)
        self.assertEqual(self.c.get("/health").status_code, 200)
        self.assertNotIn("localStorage.pf", self.c.get("/app.js").text)

    def test_recruiter_is_isolated(self):
        self.login()
        self.assertEqual(self.send(city="Sydney", kg=2), 200)
        with TestClient(app) as visitor:
            response = visitor.post("/api/recruiter", json={"role": "Admin"})
            self.assertEqual(response.json(), {"role": "Recruiter"})
            data = visitor.get(self.url).json()
            self.assertEqual(len(data["rows"]), 72)
            self.assertNotIn(self.tracking, str(data))
            for action in ("create", "flag", "advance"):
                r = visitor.post(
                    self.url,
                    json=dict(
                        action=action, id=self.tracking, city="Sydney", kg=4, version=1
                    ),
                )
                self.assertEqual(r.status_code, 403)
            visitor.post("/api/logout")
            self.assertEqual(visitor.get(self.url).status_code, 401)
        row = self.c.get(self.url).json()["rows"][0]
        self.assertEqual(row["id"], self.tracking)
        self.assertEqual(len(row["history"]), 1)
