"""Approved artifact identity and fail-closed model loading. No network or training."""
from __future__ import annotations

from hashlib import sha256
from importlib.metadata import version
from io import BytesIO
import json
from pathlib import Path
import platform
import warnings
from zipfile import ZipFile

MODEL_ZIP_SHA256 = "b2eb8524b1895326652ce7f94d43d4b9046013c33898f1a4cdd8aac66802cd0d"
MODEL_SHA256 = "b8c4089c0a2a4d9ff06b3248582dbd4a0b8187e49fe629488bf5653a85d9db65"
PREPARED_SHA256 = "1cefb4fe46919e75ebe392cce1b09048831dc1b8db8cfb26d66d502025710961"
REFERENCE_SHA256 = "c8c30b829ee790114e07e2b5d80ea28595060c1d18026b2d5e038a8cdb75b27c"
NOTEBOOK_SHA256 = "42e72f355cd2ff9537a32c9c1f0fada8e0271f247d122f6c86e283ac1dbae5ea"
MODEL_VERSION = "sha256:" + MODEL_SHA256
PACKAGES = {"numpy": "2.0.2", "pandas": "2.2.3", "scipy": "1.15.2", "scikit-learn": "1.6.1", "lightgbm": "4.6.0", "joblib": "1.4.2", "threadpoolctl": "3.6.0"}


class InferenceError(ValueError):
    """Safe error codes, without dumping source records or credentials."""


def checked_bytes(path: Path, expected: str, maximum: int = 12_000_000) -> bytes:
    if not path.is_file() or path.stat().st_size > maximum:
        raise InferenceError("ARTIFACT_MISSING_OR_OVERSIZED")
    data = path.read_bytes()
    if sha256(data).hexdigest() != expected:
        raise InferenceError("ARTIFACT_HASH_MISMATCH")
    return data


def runtime_versions() -> dict[str, str]:
    result = {name: version(name) for name in PACKAGES}
    result["python"] = platform.python_version()
    if platform.python_version_tuple()[:2] != ("3", "12"):
        raise InferenceError("PYTHON_312_REQUIRED")
    if any(result[name] != expected for name, expected in PACKAGES.items()):
        raise InferenceError("RUNTIME_VERSION_MISMATCH")
    return result


def load_model(assets_dir: Path):
    versions = runtime_versions()
    import joblib
    from sklearn.exceptions import InconsistentVersionWarning
    from sklearn.pipeline import Pipeline

    data = checked_bytes(assets_dir / "stocksophie_v4_loss_tuning.zip", MODEL_ZIP_SHA256)
    with ZipFile(BytesIO(data)) as archive:
        model_bytes = archive.read("global_v4_loss_model.joblib")
        info = json.loads(archive.read("model_info.json"))
    if sha256(model_bytes).hexdigest() != MODEL_SHA256:
        raise InferenceError("MODEL_ENTRY_HASH_MISMATCH")
    features = info.get("feature_columns")
    if not isinstance(features, list) or len(features) != 50 or len(set(features)) != 50 or not all(isinstance(value, str) and value for value in features):
        raise InferenceError("EXACT_50_FEATURES_REQUIRED")
    if info.get("selected_variant") != "Log_L2" or info.get("target_transform") != "log1p":
        raise InferenceError("MODEL_METADATA_MISMATCH")
    # Only this already-approved hash may reach pickle deserialization.
    with warnings.catch_warnings():
        warnings.simplefilter("error", InconsistentVersionWarning)
        model = joblib.load(BytesIO(model_bytes))
    if not isinstance(model, Pipeline) or list(model.feature_names_in_) != features or model.n_features_in_ != 50:
        raise InferenceError("MODEL_FEATURE_ORDER_OR_PIPELINE_MISMATCH")
    if model.steps[-1][1].__class__.__name__ != "LGBMRegressor":
        raise InferenceError("LIGHTGBM_REGRESSOR_REQUIRED")
    return model, info, versions
