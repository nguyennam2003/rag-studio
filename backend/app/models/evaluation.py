"""Evaluation run / result models (benchmark of embedding x LLM combinations)."""
from sqlalchemy import Column, Integer, String, DateTime, Text, Float, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from ..core.database import Base


class EvaluationRun(Base):
    __tablename__ = "evaluation_runs"

    id = Column(String(36), primary_key=True)  # uuid
    status = Column(String(16), nullable=False, default="queued")  # queued|running|completed|failed|interrupted
    dataset_name = Column(String(255), nullable=True)
    dataset_hash = Column(String(64), nullable=True)
    embeddings = Column(Text, nullable=True)  # JSON list of embedding keys
    llms = Column(Text, nullable=True)  # JSON list of llm keys
    config = Column(Text, nullable=True)  # JSON: top_k, chunk, prompt version, temperature
    judge_llm = Column(String(100), nullable=True)
    judge_embedding = Column(String(100), nullable=True)
    ragas_version = Column(String(32), nullable=True)
    corpus_hashes = Column(Text, nullable=True)  # JSON: embedding key -> hash
    progress_done = Column(Integer, nullable=False, default=0)
    progress_total = Column(Integer, nullable=False, default=0)
    error = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    started_at = Column(DateTime(timezone=True), nullable=True)
    finished_at = Column(DateTime(timezone=True), nullable=True)

    results = relationship("EvaluationResult", back_populates="run", cascade="all, delete-orphan")


class EvaluationResult(Base):
    __tablename__ = "evaluation_results"

    id = Column(Integer, primary_key=True, index=True)
    run_id = Column(String(36), ForeignKey("evaluation_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    combo = Column(String(8), nullable=True)  # E01..E09
    embedding_key = Column(String(32), nullable=False)
    embedding_model_id = Column(String(128), nullable=True)
    llm_key = Column(String(32), nullable=False)
    llm_model_id = Column(String(128), nullable=True)
    question_id = Column(String(64), nullable=False)
    category = Column(String(32), nullable=True)  # in_scope | out_of_scope
    question = Column(Text, nullable=True)
    reference = Column(Text, nullable=True)
    answer = Column(Text, nullable=True)
    contexts = Column(Text, nullable=True)  # JSON
    citations = Column(Text, nullable=True)  # JSON
    latency_retrieval = Column(Float, nullable=True)
    latency_generation = Column(Float, nullable=True)
    latency_total = Column(Float, nullable=True)
    faithfulness = Column(Float, nullable=True)
    answer_relevancy = Column(Float, nullable=True)
    context_precision = Column(Float, nullable=True)
    context_recall = Column(Float, nullable=True)
    status = Column(String(24), nullable=False, default="ok")  # ok|generation_error|scoring_error
    error = Column(Text, nullable=True)
    attempts = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    run = relationship("EvaluationRun", back_populates="results")
