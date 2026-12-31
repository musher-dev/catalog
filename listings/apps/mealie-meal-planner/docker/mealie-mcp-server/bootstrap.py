"""Make the MCP server's API token in Mealie, then become the server.

Upstream's server needs MEALIE_API_KEY, a token that is made inside Mealie, which no
deploy form can know. This signs in as Mealie's admin through its reverse-proxy
endpoint, by sending the header that Mealie trusts from the private network. Musher
sets that header only at the public edge.

On the first start Mealie's admin still has the email and password that Mealie ships
with. This gives it the generated password, and then the deployer's email, so that the
deployer's own sign-in opens that account. Once the email has changed, that never runs
again, and later changes made in Mealie stay.

Every start makes a token named MEALIE_TOKEN_NAME and deletes those that earlier starts
left, so exactly one is live.
"""

import os
import sys
import time

import httpx

SHIPPED_EMAIL = "changeme@example.com"
SHIPPED_PASSWORD = "MyPassword"
SERVER = "/app/src/server.py"


def log(message: str) -> None:
    print(f"mealie-mcp-bootstrap: {message}", file=sys.stderr, flush=True)


def wait_for_mealie(mealie: httpx.Client, seconds: int) -> None:
    deadline = time.monotonic() + seconds
    while True:
        try:
            if mealie.get("/api/app/about").status_code == 200:
                return
        except httpx.HTTPError:
            pass
        if time.monotonic() > deadline:
            sys.exit(f"mealie-mcp-bootstrap: Mealie did not answer /api/app/about in {seconds} s")
        time.sleep(3)


def sign_in(mealie: httpx.Client) -> dict:
    """Sign *mealie* in as the admin, and return the account. Mealie ends a session when its account changes."""
    header, username = os.environ["MEALIE_AUTH_HEADER"], os.environ.get("MEALIE_ADMIN_USERNAME", "admin")
    answer = mealie.get("/api/auth/reverse-proxy", headers={header: username})
    if answer.status_code != 200:
        sys.exit(f"mealie-mcp-bootstrap: signing in as {username!r} answered HTTP {answer.status_code}")
    mealie.headers["Authorization"] = f"Bearer {answer.json()['access_token']}"
    account = mealie.get("/api/users/self")
    account.raise_for_status()
    return account.json()


def claim_admin(mealie: httpx.Client, account: dict, password: str) -> dict:
    """Give the account that Mealie ships to the person who deployed this."""
    if account.get("email") != SHIPPED_EMAIL:
        log("the admin account is already claimed")
        return account
    answer = mealie.put("/api/users/password", json={"currentPassword": SHIPPED_PASSWORD, "newPassword": password})
    log("the admin has its password" if answer.is_success else f"the admin keeps its password: HTTP {answer.status_code}")
    account = sign_in(mealie)
    name = os.environ.get("MEALIE_OWNER_NAME", "").strip() or account.get("fullName")
    owner = {**account, "email": os.environ["MEALIE_OWNER_EMAIL"].strip().lower(), "fullName": name}
    answer = mealie.put(f"/api/users/{account['id']}", json=owner)
    log("the admin account is the deployer's" if answer.is_success else f"the admin keeps its email: HTTP {answer.status_code}")
    return sign_in(mealie)


def new_token(mealie: httpx.Client, account: dict) -> str:
    name = os.environ.get("MEALIE_TOKEN_NAME", "mealie-mcp")
    for token in account.get("tokens") or []:
        if token.get("name") == name:
            mealie.delete(f"/api/users/api-tokens/{token['id']}")
    answer = mealie.post("/api/users/api-tokens", json={"name": name})
    answer.raise_for_status()
    return answer.json()["token"]


def main() -> None:
    # Out of the environment, because the server has no use for it.
    password = os.environ.pop("MEALIE_ADMIN_PASSWORD")
    with httpx.Client(base_url=os.environ["MEALIE_BASE_URL"].rstrip("/"), timeout=30) as mealie:
        wait_for_mealie(mealie, int(os.environ.get("READY_TIMEOUT_SECONDS", "900")))
        account = claim_admin(mealie, sign_in(mealie), password)
        os.environ["MEALIE_API_KEY"] = new_token(mealie, account)
    log("the API token is made; starting the MCP server")
    os.execv(sys.executable, [sys.executable, SERVER])


if __name__ == "__main__":
    main()
