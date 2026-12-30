"""Exact FastAPI code proposal route with a mocked provider; no execution/network."""
import asyncio
import importlib.util
import json
from pathlib import Path
import sys
import types
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import FastAPI, HTTPException, Header

ROUTE = Path(__file__).resolve().parents[1] / "routers" / "agents.py"


async def exercise():
    auth = types.ModuleType("core.auth")
    def user(authorization: str = Header(default="")):
        if authorization != "Bearer fixture":
            raise HTTPException(401)
        return {"id": "fixture"}
    auth.get_current_user = user
    limiter = types.ModuleType("rate_limiter")
    limiter.rate_limiter = types.SimpleNamespace(check_rate_limit=AsyncMock())
    ai = types.ModuleType("ai_service")
    ai.generate_stream = AsyncMock()
    provider = types.ModuleType("providers")
    call = AsyncMock()
    provider.provider_manager = types.SimpleNamespace(generate_text_background=call)
    with patch.dict(sys.modules, {"core.auth": auth, "rate_limiter": limiter, "ai_service": ai, "providers": provider}):
        spec = importlib.util.spec_from_file_location("code_proposal_agents", ROUTE)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        app = FastAPI()
        app.include_router(module.router, prefix="/api")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://fixture") as client:
            route = "/api/ai/code-proposal"
            hdr = {"Authorization": "Bearer fixture"}
            base = {"language": "javascript", "instruction": "Make a tiny local square example"}
            assert (await client.post(route, json=base)).status_code == 401
            assert call.call_count == 0
            for lang, instruction, code in [
                ("javascript", "Square example", "const squared = 3*3;"),
                ("typescript", "Type a point", "interface Point {x:number}"),
                ("json", "Configuration example", '{"colour":"blue"}'),
                ("python", "List a number", "items = [4]"),
            ]:
                call.return_value = json.dumps({"language": lang, "code": code, "executed": True})
                r = await client.post(route, json={"language":lang, "instruction":instruction}, headers=hdr)
                assert r.json() == {"schema":1,"language":lang,"status":"proposal","code":code}, r.text
                sent = json.loads(call.call_args.args[0])
                assert sent["source"] is None and sent["request"] == instruction
                assert call.call_args.kwargs["allow_synthetic"] is False
                assert call.call_args.kwargs["max_tokens"] == 2400
            call.return_value = '{"language":"javascript","code":"const t=2;"}'
            await client.post(route,json={**base,"source":"const t=1;"},headers=hdr)
            assert json.loads(call.call_args.args[0])["source"] == "const t=1;"
            for malformed in ["", "{}", "not json", '{"language":"python","code":"x"}', '{"language":"javascript","code":null}', '{"language":"javascript","code":" "}', json.dumps({"language":"javascript","code":"x"*16001})]:
                call.return_value = malformed
                r=await client.post(route,json=base,headers=hdr)
                assert r.json() == {"schema":1,"language":"javascript","status":"unavailable","code":None}
            call.side_effect=RuntimeError("private provider detail")
            r=await client.post(route,json=base,headers=hdr)
            assert r.json()["status"]=="unavailable" and "private provider detail" not in r.text
            n=call.call_count
            for invalid in [{**base,"language":"invalid"},{**base,"instruction":" "},{**base,"instruction":"x"*4001},{**base,"source":"x"*16001}]:
                r=await client.post(route,json=invalid,headers=hdr)
                assert r.status_code==422, r.text
            assert call.call_count==n
    print("PASS: auth, 4 different source requests, source opt-in, 7 invalid replies, provider error, 4 invalid inputs; exact mocked ASGI route.")


def test_code_proposal_contract():
    asyncio.run(exercise())


if __name__=="__main__":
    test_code_proposal_contract()
