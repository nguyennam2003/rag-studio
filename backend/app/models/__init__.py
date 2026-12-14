"""Import all models so Base.metadata knows every table (create_all in tests, Alembic autogenerate)."""
from . import document, chat, evaluation  # noqa: F401
from .document import Document, DocumentIndex  # noqa: F401
from .chat import Conversation, Message  # noqa: F401
from .evaluation import EvaluationRun, EvaluationResult  # noqa: F401
