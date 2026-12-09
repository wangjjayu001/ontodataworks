"""An immutable, explicitly prepared public demo snapshot, separate from live assets."""
from sqlalchemy import ForeignKey, JSON, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base, now


class GuestSnapshot(Base):
    __tablename__ = 'wb_guest_snapshot'
    id: Mapped[int] = mapped_column(primary_key=True)
    workspace_id: Mapped[int] = mapped_column(ForeignKey('wb_workspace.id'), unique=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('wb_user.id'), unique=True)
    content: Mapped[dict] = mapped_column(JSON)
    content_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[object] = mapped_column(DateTime(timezone=True), default=now)
