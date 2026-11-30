from datetime import datetime, timezone

from sqlalchemy import (
    JSON, Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(255), default="")
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), default="admin")  # admin | editor | viewer
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ApiKey(Base):
    __tablename__ = "api_keys"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(255))
    prefix: Mapped[str] = mapped_column(String(16), index=True)
    key_hash: Mapped[str] = mapped_column(String(128), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Site(Base):
    __tablename__ = "sites"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    site_key: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    # Hostnames the snippet may run on / accept events from (empty = any).
    domains: Mapped[list] = mapped_column(JSON, default=list)
    # Master activation switch. When False the snippet ships no experiments and
    # the client's site renders exactly as normal (their site = control).
    active: Mapped[bool] = mapped_column(Boolean, default=False)
    settings: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    experiments: Mapped[list["Experiment"]] = relationship(back_populates="site", cascade="all, delete-orphan")


class Experiment(Base):
    __tablename__ = "experiments"
    id: Mapped[int] = mapped_column(primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    type: Mapped[str] = mapped_column(String(20), default="ab")  # ab | mvt | split_url
    allocation: Mapped[str] = mapped_column(String(20), default="fixed")  # fixed | bandit
    status: Mapped[str] = mapped_column(String(20), default="draft", index=True)
    hypothesis: Mapped[str] = mapped_column(Text, default="")
    description: Mapped[str] = mapped_column(Text, default="")
    url_rules: Mapped[list] = mapped_column(JSON, default=list)
    audience: Mapped[dict] = mapped_column(JSON, default=dict)
    traffic_percent: Mapped[float] = mapped_column(Float, default=100.0)
    exclusion_group: Mapped[str] = mapped_column(String(64), default="")
    factors: Mapped[list] = mapped_column(JSON, default=list)  # MVT factors/levels
    settings: Mapped[dict] = mapped_column(JSON, default=dict)
    activation: Mapped[str] = mapped_column(String(20), default="immediate")  # immediate | manual | spa
    global_css: Mapped[str] = mapped_column(Text, default="")
    global_js: Mapped[str] = mapped_column(Text, default="")
    primary_goal_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    winner_variation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    bandit_updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    site: Mapped[Site] = relationship(back_populates="experiments")
    variations: Mapped[list["Variation"]] = relationship(
        back_populates="experiment", cascade="all, delete-orphan", order_by="Variation.id")
    goals: Mapped[list["Goal"]] = relationship(
        back_populates="experiment", cascade="all, delete-orphan", order_by="Goal.id")


class Variation(Base):
    __tablename__ = "variations"
    id: Mapped[int] = mapped_column(primary_key=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="")
    is_control: Mapped[bool] = mapped_column(Boolean, default=False)
    weight: Mapped[float] = mapped_column(Float, default=1.0)  # relative weight
    css: Mapped[str] = mapped_column(Text, default="")
    js: Mapped[str] = mapped_column(Text, default="")
    redirect_url: Mapped[str] = mapped_column(Text, default="")
    changes: Mapped[list] = mapped_column(JSON, default=list)  # declarative DOM changes
    factor_levels: Mapped[list] = mapped_column(JSON, default=list)  # MVT: level index per factor
    ai_generated: Mapped[bool] = mapped_column(Boolean, default=False)
    # AI-generated code must be reviewed by a human before it can ship.
    approved: Mapped[bool] = mapped_column(Boolean, default=True)
    experiment: Mapped[Experiment] = relationship(back_populates="variations")


class Goal(Base):
    __tablename__ = "goals"
    id: Mapped[int] = mapped_column(primary_key=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    # click | pageview | form_submit | custom | revenue | scroll_depth | time_on_page | engagement
    type: Mapped[str] = mapped_column(String(20))
    selector: Mapped[str] = mapped_column(Text, default="")  # CSS selectors, comma-separated = many elements
    url_rules: Mapped[list] = mapped_column(JSON, default=list)
    event_name: Mapped[str] = mapped_column(String(255), default="")
    threshold: Mapped[float] = mapped_column(Float, default=0)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    experiment: Mapped[Experiment] = relationship(back_populates="goals")


class Assignment(Base):
    """One row per (experiment, visitor): the unit of analysis."""
    __tablename__ = "assignments"
    __table_args__ = (
        UniqueConstraint("experiment_id", "visitor_id", name="uq_assignment"),
        Index("ix_assign_exp_var", "experiment_id", "variation_id"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id", ondelete="CASCADE"))
    variation_id: Mapped[int] = mapped_column(ForeignKey("variations.id", ondelete="CASCADE"))
    visitor_id: Mapped[str] = mapped_column(String(64))
    first_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    device: Mapped[str] = mapped_column(String(16), default="")
    browser: Mapped[str] = mapped_column(String(32), default="")
    country: Mapped[str] = mapped_column(String(8), default="")
    source: Mapped[str] = mapped_column(String(128), default="")
    is_new: Mapped[bool] = mapped_column(Boolean, default=True)


class Conversion(Base):
    """Unique conversions per visitor per goal (count/revenue accumulate)."""
    __tablename__ = "conversions"
    __table_args__ = (
        UniqueConstraint("experiment_id", "goal_id", "visitor_id", name="uq_conversion"),
        Index("ix_conv_exp_goal_var", "experiment_id", "goal_id", "variation_id"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id", ondelete="CASCADE"))
    variation_id: Mapped[int] = mapped_column(ForeignKey("variations.id", ondelete="CASCADE"))
    goal_id: Mapped[int] = mapped_column(ForeignKey("goals.id", ondelete="CASCADE"))
    visitor_id: Mapped[str] = mapped_column(String(64))
    first_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    count: Mapped[int] = mapped_column(Integer, default=1)
    revenue: Mapped[float] = mapped_column(Float, default=0.0)


class Event(Base):
    """Raw event stream — everything the snippet sends, for export and click maps."""
    __tablename__ = "events"
    __table_args__ = (
        Index("ix_events_site_ts", "site_id", "ts"),
        Index("ix_events_exp_type", "experiment_id", "type"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"))
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    type: Mapped[str] = mapped_column(String(24))  # exposure | pageview | click | goal | custom
    visitor_id: Mapped[str] = mapped_column(String(64))
    session_id: Mapped[str] = mapped_column(String(64), default="")
    experiment_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    variation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    goal_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    url: Mapped[str] = mapped_column(Text, default="")
    selector: Mapped[str] = mapped_column(Text, default="")
    element_text: Mapped[str] = mapped_column(String(255), default="")
    x: Mapped[float | None] = mapped_column(Float, nullable=True)  # 0..1 of page width
    y: Mapped[float | None] = mapped_column(Float, nullable=True)  # px from top of page
    value: Mapped[float | None] = mapped_column(Float, nullable=True)
    props: Mapped[dict] = mapped_column(JSON, default=dict)
    device: Mapped[str] = mapped_column(String(16), default="")
    browser: Mapped[str] = mapped_column(String(32), default="")
    country: Mapped[str] = mapped_column(String(8), default="")
    referrer: Mapped[str] = mapped_column(Text, default="")


class CaseStudy(Base):
    __tablename__ = "case_studies"
    id: Mapped[int] = mapped_column(primary_key=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id", ondelete="CASCADE"), index=True)
    markdown: Mapped[str] = mapped_column(Text)
    model: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AIGeneration(Base):
    __tablename__ = "ai_generations"
    id: Mapped[int] = mapped_column(primary_key=True)
    experiment_id: Mapped[int] = mapped_column(ForeignKey("experiments.id", ondelete="CASCADE"), index=True)
    variation_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    instructions: Mapped[str] = mapped_column(Text, default="")
    output: Mapped[dict] = mapped_column(JSON, default=dict)
    notices: Mapped[list] = mapped_column(JSON, default=list)
    model: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PickerSession(Base):
    """Element picker: dashboard opens the client site, user clicks elements, selectors come back."""
    __tablename__ = "picker_sessions"
    token: Mapped[str] = mapped_column(String(64), primary_key=True)
    site_id: Mapped[int] = mapped_column(ForeignKey("sites.id", ondelete="CASCADE"))
    selections: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    user_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    action: Mapped[str] = mapped_column(String(64))
    entity: Mapped[str] = mapped_column(String(32))
    entity_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
