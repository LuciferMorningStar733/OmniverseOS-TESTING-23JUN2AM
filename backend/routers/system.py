import os
from core.auth import get_current_user
from core.database import db, now_iso, IS_MOCK_DB, IS_PRODUCTION
from core.system_health import create_system_health_router
from rate_limiter import rate_limiter, RedisRateLimiter, MemoryRateLimiter

# Configured implementation, not verified enforcement/Redis connectivity.
limiter_type = ("Redis" if isinstance(rate_limiter, RedisRateLimiter) else
                "Memory" if isinstance(rate_limiter, MemoryRateLimiter) else "Unknown")
router = create_system_health_router(db, get_current_user, rate_limiter.check_rate_limit, now_iso,
    is_mock=IS_MOCK_DB, is_production=IS_PRODUCTION, limiter_type=limiter_type, environ=os.environ)
