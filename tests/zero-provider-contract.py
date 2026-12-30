"""Actual Zero endpoint under an ASGI client and mocked provider."""
import ast, asyncio, json, sys, types
from pathlib import Path
from typing import Any, Optional
from pydantic import BaseModel, Field
from fastapi import Depends, FastAPI, HTTPException
import httpx

tree=ast.parse(Path("backend/routers/agents.py").read_text())
names={"ZeroReq","_clean_json_str","_zero_complete","ai_zero"}
parts=[n for n in tree.body if getattr(n,"name",None) in names or isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=="ZERO_MODE_SCHEMAS" for t in n.targets)]
assert len(parts)==5
for n in parts:
    if hasattr(n,"decorator_list"):n.decorator_list=[]
async def get_current_user():return {"id":"fake"}
class Limiter:
    async def check_rate_limit(self,key,max_per_min):assert key=="zero:fake"
rate_limiter=Limiter()
provider=types.ModuleType("providers")
flag="valid"; seen=[]
async def generate_text_background(prompt,system,max_tokens):
    lines=prompt.splitlines()
    mode=lines[0].split(": ",1)[1]
    scenario=json.loads(lines[1].split(": ",1)[1]);items=json.loads(lines[2].split(": ",1)[1])
    seen.append((mode,scenario,items))
    assert "Do not invent evidence" in system
    if flag=="fail":raise RuntimeError("provider unavailable")
    if flag=="invalid":return "NOT JSON"
    if flag=="partial":return "{}"
    schema=json.loads(lines[3].split(": ",1)[1])
    def fill(v):
        if isinstance(v,dict):return {k:(x if k=="role" else fill(x)) for k,x in v.items()}
        if isinstance(v,list):return [fill(x) for x in v]
        return f"{scenario}: {v}"
    data=fill(schema);data["mode"]="wrong";data["analysisStatus"]="faked"
    return json.dumps(data)
provider.generate_text_background=generate_text_background;sys.modules["providers"]=provider
exec(compile(ast.Module(body=parts,type_ignores=[]),"zero-endpoint","exec"),globals())
app=FastAPI();app.post("/ai/zero")(ai_zero)
async def main():
    global flag
    scenarios={"zero":"Bakery demand","warroom":"Apartment rent","collider":"Refrigeration", "missing":"Recruitment eligibility",
      "timemachine":"Shipment delay","dontsolve":"Medical appointment choices","branches":"Bus verses train","finalboss":"Supplier audit",
      "synthesis":"Library plus bicycle","verdict":"Study plan"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://test") as client:
        for mode,scenario in scenarios.items():
            payload={"mode":mode,"problem":scenario}
            if mode=="collider":payload["items"]=["Solar panel","Cold storage"]
            r=await client.post("/ai/zero",json=payload)
            assert r.status_code==200,(mode,r.text)
            data=r.json();assert data["mode"]==mode and data["analysisStatus"]=="provider",(mode,data)
            assert scenario in json.dumps(data)
            if mode=="zero":assert data["confidence"]=="Not quantified"
        assert seen[2][2]==["Solar panel","Cold storage"]
        for flag in ("partial","invalid","fail"):
            r=await client.post("/ai/zero",json={"mode":"missing","problem":"Test fallback"})
            assert r.json()["analysisStatus"]==("partial" if flag=="partial" else "unavailable")
            assert "realProblem" not in r.json()
        assert (await client.post("/ai/zero",json={"mode":"collider","problem":"missing"})).status_code==422
        assert (await client.post("/ai/zero",json={"mode":"nonsense","problem":"test"})).status_code==422
    print("PASS 10 mode-specific ASGI contracts, exact caller-selected concepts, 3 partial/error cases, 2 validation controls; mocked provider only.")
asyncio.run(main())
