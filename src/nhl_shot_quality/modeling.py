"""Transparent baseline classifiers for the chance a shot is a goal."""

from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from nhl_shot_quality.data import NUMERIC_FEATURES, CATEGORICAL_FEATURES


def build_model(contextual: bool, include_close_rebound: bool = False, include_distance_squared: bool = False) -> Pipeline:
    """contextual=False: geometry only; True: location + shot context."""
    numeric = NUMERIC_FEATURES.copy() if contextual else ["shotDistance", "shotAngle"]

    if contextual and include_close_rebound:
        numeric.append("close_rebound")
    if contextual and include_distance_squared:
        numeric.append("distanceSquared")
    steps = [
        ("numeric", Pipeline([
            ("imputer", SimpleImputer(strategy="median")),
            ("scale", StandardScaler()),
        ]), numeric),
    ]
    if contextual:
        steps.append(("categorical", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_FEATURES))
    return Pipeline([
        ("preprocess", ColumnTransformer(steps)),
        # Do not use class_weight='balanced' when reporting uncalibrated goal
        # probabilities: changing the class prior can distort them.
        ("model", LogisticRegression(max_iter=1000)),
    ])


def evaluate(model: Pipeline, frame):
    labels = frame["goal"].to_numpy()
    probs = model.predict_proba(frame)[:, 1]
    results = {
        "n_shots": int(len(frame)),
        "goal_rate": float(labels.mean()),
        "brier_score": float(brier_score_loss(labels, probs)),
        "log_loss": float(log_loss(labels, probs, labels=[0, 1])),
    }
    if len(set(labels)) == 2:
        results["roc_auc"] = float(roc_auc_score(labels, probs))
    return results
