"""Exact active Black Box handler, using simulated provider output only."""
import ast, asyncio, json, sys, types
from pathlib import Path
from typing import Any, Optional
from pydantic import BaseModel, Field
from fastapi import Depends, FastAPI
import httpx

tree = ast.parse(Path("backend/routers/agents.py").read_text())
parts = [n for n in tree.body if getattr(n, "name", None) in ("BlackBoxReq", "_clean_json_str", "ai_blackbox")]
assert len(parts) == 3
for n in parts:
    if hasattr(n, "decorator_list"): n.decorator_list = []
class Limiter:
    async def check_rate_limit(self, key, max_per_min): assert key == "blackbox:fake"
rate_limiter = Limiter()
async def get_current_user(): return {"id": "fake"}

provider = types.ModuleType("providers")
mode = "full"
last_prompt = ""
def response(scenario):
    return {
        "coreTitle": scenario,
        "orbitingNodes": [{"id": k, "desc": scenario + " " + k} for k in
            ("goal","fear","assumption","constraint","unknown","contradiction","opportunity")],
        "realities": [{"id": k,"desc":scenario+" "+k, "status":"conditional"} for k in
            ("current","hidden","failure","optimal","unknown")],
        "collisions": [{"speaker": role, key: scenario+" "+key} for role,key in
            (("Causal Architect","claim"),("Adversarial Red Teamer","challenge"),
             ("Information Theorist","evidence"),("Systems Strategist","resolution"))],
        "hiddenCenterOfGravity": {k:scenario+" "+k for k in
            ("statedQuestion","actualTension","unspokenTruth","evidenceAnchor","inflectionPoint")},
        "futureTimelines": [{"id": k,"trigger":scenario+" "+k,"consequence":scenario+" conditional",
            "requiredBelief":"check assumptions"} for k in ("statusQuo","optimalExec","hiddenFailure","unexpectedOpp")],
        "verdict": {k:scenario+" "+k for k in
            ("whatYouThink","whatSystemFound","highestLeverageDecision","whatYouAreMissing","costOfDoingNothing","firstAction")},
        "synthesis":{"confidence":"99%","recommendedAction":scenario+" action"},
        "analysisStatus":"arbitrary-model-claim",
    }
async def generate_text_background(prompt, system, max_tokens):
    global last_prompt
    last_prompt=prompt
    assert "futureTimelines" in prompt and "verdict" in prompt
    assert "never invent evidence" in system
    if mode == "error": raise RuntimeError("provider unavailable")
    if mode == "invalid": return "not JSON"
    scenario=json.loads(prompt.splitlines()[0].removeprefix("Analyze scenario data: "))
    r=response(scenario)
    if mode=="partial": r.pop("verdict")
    if mode=="duplicate": r["futureTimelines"][3]["id"]="statusQuo"
    if mode=="missing-early": r.pop("orbitingNodes")
    return json.dumps(r)
provider.generate_text_background=generate_text_background
sys.modules["providers"]=provider
exec(compile(ast.Module(body=parts,type_ignores=[]),"black-box-handler","exec"),globals())
app=FastAPI();app.post("/ai/blackbox")(ai_blackbox)
async def main():
    global mode
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://test") as client:
        for scenario in ('Apartment with "quoted" rent', "Warehouse inventory", "Interview timing"):
            mode="full"
            res=await client.post("/ai/blackbox",json={"input":scenario})
            assert res.status_code==200
            body=res.json();assert body["analysisStatus"]=="provider"
            assert body["verdict"]["highestLeverageDecision"]==scenario+" highestLeverageDecision"
            assert body["futureTimelines"][1]["trigger"]==scenario+" optimalExec"
            assert body["synthesis"]["confidence"]=="Not quantified"
        for case in ("partial","duplicate","missing-early"):
            mode=case
            res=await client.post("/ai/blackbox",json={"input":"Budget scenario"})
            assert res.json()["analysisStatus"]=="partial",res.text
        for case in ("error","invalid"):
            mode=case
            res=await client.post("/ai/blackbox",json={"input":"Apartment"})
            body=res.json()
            assert body["analysisStatus"]=="unavailable" and "synthesis" not in body and "verdict" not in body
        print("PASS Black Box exact ASGI handler: 3 scenario responses, 3 partial/malformed responses, provider failure and invalid JSON. No live provider.")
asyncio.run(main())
