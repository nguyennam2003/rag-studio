"""Benchmark dataset loading and validation (format: datasets/README.md)."""
import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

CATEGORIES = ("in_scope", "out_of_scope")


class DatasetError(ValueError):
    pass


@dataclass
class QAItem:
    id: str
    user_input: str
    reference: str
    reference_sources: List[dict] = field(default_factory=list)
    category: str = "in_scope"


@dataclass
class EvalDataset:
    name: str
    path: str
    sha256: str
    items: List[QAItem]


def _nonempty(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def load_dataset(path: str) -> EvalDataset:
    p = Path(path)
    try:
        raw = p.read_bytes()
    except OSError as e:
        raise DatasetError(f"Cannot read dataset {path}: {e}") from e
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise DatasetError(f"Dataset {path} is not valid UTF-8 JSON: {e}") from e
    if not isinstance(data, list) or not data:
        raise DatasetError("Dataset must be a non-empty JSON array")

    items: List[QAItem] = []
    seen = set()
    for index, entry in enumerate(data):
        if not isinstance(entry, dict):
            raise DatasetError(f"Item #{index} is not an object")
        item_id = entry.get("id")
        label = item_id if _nonempty(item_id) else f"#{index}"
        if not _nonempty(item_id):
            raise DatasetError(f"Item {label}: 'id' must be a non-empty string")
        if item_id in seen:
            raise DatasetError(f"Duplicate id {item_id!r}")
        seen.add(item_id)
        for key in ("user_input", "reference"):
            if not _nonempty(entry.get(key)):
                raise DatasetError(f"Item {item_id}: '{key}' must be a non-empty string")
        category = entry.get("category", "in_scope")
        if category not in CATEGORIES:
            raise DatasetError(f"Item {item_id}: category must be one of {CATEGORIES}, got {category!r}")
        sources = entry.get("reference_sources", [])
        if not isinstance(sources, list) or not all(isinstance(s, dict) for s in sources):
            raise DatasetError(f"Item {item_id}: 'reference_sources' must be a list of objects")
        items.append(QAItem(
            id=item_id, user_input=entry["user_input"], reference=entry["reference"],
            reference_sources=sources, category=category,
        ))
    return EvalDataset(name=p.name, path=str(p), sha256=hashlib.sha256(raw).hexdigest(), items=items)
