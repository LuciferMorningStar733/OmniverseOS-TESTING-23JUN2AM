"""Validation shared by task writers; existing records are not rewritten."""
from typing import Literal,Optional
from pydantic import BaseModel,Field,field_validator

class TaskReq(BaseModel):
    title: str = Field(min_length=1,max_length=500)
    description: str = Field(default="",max_length=8000)
    status: Literal["todo","doing","done"] = "todo"
    priority: Literal["low","medium","high","urgent"] = "medium"
    operation_id: Optional[str] = Field(default=None,min_length=36,max_length=36)

    @field_validator("title")
    @classmethod
    def meaningful_title(cls,value):
        value=value.strip()
        if not value: raise ValueError("Task title cannot be blank")
        return value
