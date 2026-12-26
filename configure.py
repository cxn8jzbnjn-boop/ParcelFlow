from secrets import token_hex
from pathlib import Path
import sys, os

path = Path(".env")
if not path.exists():
    with path.open("x") as f:
        path.chmod(0o600)
        for key in ("ADMIN", "OPERATOR", "DB"):
            print(key + "_PASSWORD=" + token_hex(12), file=f)
print("Local sign-in passwords are in .env. Keep this file private.")
if "--start" in sys.argv:
    import uvicorn

    for line in path.read_text().splitlines():
        k, v = line.split("=", 1)
        os.environ[k] = v
    uvicorn.run("server:app", host="127.0.0.1", port=8000)
