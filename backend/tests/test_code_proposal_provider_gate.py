"""Isolate the exact provider method from source; no credentials, SDKs or network."""
import ast
import asyncio
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock


def test_no_synthetic_code_when_providers_absent_or_fail():
    root=ast.parse((Path(__file__).resolve().parents[1]/"providers.py").read_text())
    cls=next(n for n in root.body if isinstance(n,ast.ClassDef) and n.name=="ProviderManager")
    method=next(n for n in cls.body if isinstance(n,ast.AsyncFunctionDef) and n.name=="generate_text_background")
    ns={"logger":Mock(),"PROVIDER_DEFAULTS":{"cerebras":"fixture"}}
    exec(compile(ast.Module(body=[method],type_ignores=[]),"<isolated exact method>","exec"),ns)
    generate=ns["generate_text_background"]
    manager=SimpleNamespace(init=Mock(),_has_key=Mock(return_value=False),
        _synthesize_neural_text=Mock(return_value="legacy synthetic"),_call_openai_compat_text=AsyncMock())
    assert asyncio.run(generate(manager,"fixture",allow_synthetic=False))==""
    manager._synthesize_neural_text.assert_not_called()
    assert asyncio.run(generate(manager,"fixture"))=="legacy synthetic"
    manager._synthesize_neural_text.reset_mock()
    manager._has_key.side_effect=lambda p:p=="cerebras"
    manager.health={"cerebras":SimpleNamespace(is_available=lambda:True,mark_error=Mock(),mark_healthy=Mock())}
    manager._cerebras_key="mock only"
    manager._call_openai_compat_text.side_effect=RuntimeError("offline")
    assert asyncio.run(generate(manager,"fixture",allow_synthetic=False))==""
    manager._synthesize_neural_text.assert_not_called()
    manager._call_openai_compat_text.side_effect=None
    manager._call_openai_compat_text.return_value="real mocked text"
    assert asyncio.run(generate(manager,"fixture",allow_synthetic=False))=="real mocked text"
    manager._synthesize_neural_text.assert_not_called()


if __name__=="__main__":
    test_no_synthetic_code_when_providers_absent_or_fail()
    print("PASS: exact isolated provider method, no key/all failures/real mocked result/legacy default; no provider network.")
