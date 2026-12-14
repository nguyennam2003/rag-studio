"""PhoBERT-based sentence embeddings (local, CPU). Model is loaded lazily."""
import logging
import threading
from typing import List, Optional

from langchain_core.embeddings import Embeddings

logger = logging.getLogger(__name__)

MAX_SEQ_LENGTH = 256


class PhoBERTEmbeddings(Embeddings):
    def __init__(self, model_id: str, batch_size: int = 16):
        self.model_id = model_id
        self.batch_size = batch_size
        self.truncated_count = 0
        self._model = None
        self._lock = threading.Lock()

    def _load(self):
        if self._model is None:
            with self._lock:
                if self._model is None:
                    from sentence_transformers import SentenceTransformer

                    model = SentenceTransformer(self.model_id, device="cpu")
                    model.max_seq_length = MAX_SEQ_LENGTH
                    self._model = model
        return self._model

    @property
    def pooling(self) -> str:
        """Pooling mode actually used by the loaded checkpoint (e.g. 'mean', 'cls')."""
        model = self._load()
        for module in model:
            mode = getattr(module, "pooling_mode", None)
            if isinstance(mode, str):
                return mode
            get_mode = getattr(module, "get_pooling_mode_str", None)
            if callable(get_mode):
                return get_mode()
            cfg = getattr(module, "get_config_dict", lambda: {})()
            if isinstance(cfg.get("pooling_mode"), str):
                return cfg["pooling_mode"]
        return "unknown"

    @staticmethod
    def _segment(text: str) -> str:
        from pyvi import ViTokenizer

        return ViTokenizer.tokenize(text)

    def _count_truncated(self, model, texts: List[str]) -> None:
        tokenizer = model.tokenizer
        for t in texts:
            n = len(tokenizer.encode(t, add_special_tokens=True))
            if n > MAX_SEQ_LENGTH:
                self.truncated_count += 1

    def _embed(self, texts: List[str]) -> List[List[float]]:
        if not texts:
            return []
        model = self._load()
        segmented = [self._segment(t) for t in texts]
        self._count_truncated(model, segmented)
        vectors = model.encode(
            segmented,
            batch_size=self.batch_size,
            normalize_embeddings=True,
            show_progress_bar=False,
        )
        return [v.tolist() for v in vectors]

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        return self._embed(list(texts))

    def embed_query(self, text: str) -> List[float]:
        return self._embed([text])[0]
