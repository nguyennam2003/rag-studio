"""RAG Studio: corpus/content_hash, document_indexes, message metrics, evaluation tables

Revision ID: 002
Revises: 001
Create Date: 2026-12-14 10:00:00.000000

"""
from alembic import op
import sqlalchemy as sa

revision = '002'
down_revision = '001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('documents', sa.Column('corpus', sa.String(length=64), nullable=False, server_default='default'))
    op.add_column('documents', sa.Column('content_hash', sa.String(length=64), nullable=True))
    op.create_index(op.f('ix_documents_corpus'), 'documents', ['corpus'], unique=False)

    op.add_column('messages', sa.Column('embedding_model', sa.String(length=100), nullable=True))
    op.add_column('messages', sa.Column('latency', sa.Text(), nullable=True))

    op.create_table('document_indexes',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('document_id', sa.Integer(), nullable=False),
        sa.Column('embedding_key', sa.String(length=32), nullable=False),
        sa.Column('collection_name', sa.String(length=128), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('chunk_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('indexed_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['document_id'], ['documents.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('document_id', 'embedding_key', name='uq_document_indexes_doc_emb'),
    )
    op.create_index(op.f('ix_document_indexes_id'), 'document_indexes', ['id'], unique=False)
    op.create_index(op.f('ix_document_indexes_document_id'), 'document_indexes', ['document_id'], unique=False)

    op.create_table('evaluation_runs',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('dataset_name', sa.String(length=255), nullable=True),
        sa.Column('dataset_hash', sa.String(length=64), nullable=True),
        sa.Column('embeddings', sa.Text(), nullable=True),
        sa.Column('llms', sa.Text(), nullable=True),
        sa.Column('config', sa.Text(), nullable=True),
        sa.Column('judge_llm', sa.String(length=100), nullable=True),
        sa.Column('judge_embedding', sa.String(length=100), nullable=True),
        sa.Column('ragas_version', sa.String(length=32), nullable=True),
        sa.Column('corpus_hashes', sa.Text(), nullable=True),
        sa.Column('progress_done', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('progress_total', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )

    op.create_table('evaluation_results',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('run_id', sa.String(length=36), nullable=False),
        sa.Column('combo', sa.String(length=8), nullable=True),
        sa.Column('embedding_key', sa.String(length=32), nullable=False),
        sa.Column('embedding_model_id', sa.String(length=128), nullable=True),
        sa.Column('llm_key', sa.String(length=32), nullable=False),
        sa.Column('llm_model_id', sa.String(length=128), nullable=True),
        sa.Column('question_id', sa.String(length=64), nullable=False),
        sa.Column('category', sa.String(length=32), nullable=True),
        sa.Column('question', sa.Text(), nullable=True),
        sa.Column('reference', sa.Text(), nullable=True),
        sa.Column('answer', sa.Text(), nullable=True),
        sa.Column('contexts', sa.Text(), nullable=True),
        sa.Column('citations', sa.Text(), nullable=True),
        sa.Column('latency_retrieval', sa.Float(), nullable=True),
        sa.Column('latency_generation', sa.Float(), nullable=True),
        sa.Column('latency_total', sa.Float(), nullable=True),
        sa.Column('faithfulness', sa.Float(), nullable=True),
        sa.Column('answer_relevancy', sa.Float(), nullable=True),
        sa.Column('context_precision', sa.Float(), nullable=True),
        sa.Column('context_recall', sa.Float(), nullable=True),
        sa.Column('status', sa.String(length=24), nullable=False),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('attempts', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.ForeignKeyConstraint(['run_id'], ['evaluation_runs.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_evaluation_results_id'), 'evaluation_results', ['id'], unique=False)
    op.create_index(op.f('ix_evaluation_results_run_id'), 'evaluation_results', ['run_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_evaluation_results_run_id'), table_name='evaluation_results')
    op.drop_index(op.f('ix_evaluation_results_id'), table_name='evaluation_results')
    op.drop_table('evaluation_results')
    op.drop_table('evaluation_runs')
    op.drop_index(op.f('ix_document_indexes_document_id'), table_name='document_indexes')
    op.drop_index(op.f('ix_document_indexes_id'), table_name='document_indexes')
    op.drop_table('document_indexes')
    op.drop_column('messages', 'latency')
    op.drop_column('messages', 'embedding_model')
    op.drop_index(op.f('ix_documents_corpus'), table_name='documents')
    op.drop_column('documents', 'content_hash')
    op.drop_column('documents', 'corpus')
