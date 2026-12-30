"""Validated INR entries for the existing ledger, no schema migration."""
from datetime import date
from decimal import Decimal
import re
from typing import Literal
from pydantic import BaseModel, field_validator

class TxnReq(BaseModel):
    title: str
    amount: float
    category: str = "general"
    type: Literal["expense", "income"] = "expense"
    date: str

    @field_validator("title", "category")
    @classmethod
    def valid_text(cls, value, info):
        value = value.strip()
        if not value or len(value) > (200 if info.field_name == "title" else 80):
            raise ValueError("Invalid transaction label")
        return value

    @field_validator("amount", mode="before")
    @classmethod
    def valid_amount(cls, value):
        if isinstance(value, bool) or not isinstance(value, (str, int, float)):
            raise ValueError("Expected an INR amount")
        raw = str(value).strip()
        if len(raw) > 32 or not re.fullmatch(r"[0-9]+(?:\.[0-9]{1,2})?", raw):
            raise ValueError("Expected a positive amount with at most two decimal places")
        amount = Decimal(raw)
        if not Decimal("0.01") <= amount <= Decimal("1000000000"):
            raise ValueError("Amount outside supported range")
        # Preserve the existing numeric API and data format; client aggregates paise.
        return float(amount)

    @field_validator("date")
    @classmethod
    def valid_date(cls, value):
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) or date.fromisoformat(value) < date(1900, 1, 1):
            raise ValueError("Expected a valid ISO calendar date")
        return value
