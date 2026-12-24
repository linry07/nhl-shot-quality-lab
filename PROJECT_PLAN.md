# Project plan

> *Original historical starter plan kept for reference. See [README.md](README.md) for the current implemented application, evaluation results, and setup instructions.*

## Phase 1: Understand shot data and fit baseline xG model (now)

- Download 2023-24, 2024-25, 2025-26 MoneyPuck shot ZIPs.
- Print counts, missing values, goals-per-shot, and shot-type frequency.
- Train geometry-only logistic regression and contextual logistic regression.
- Evaluate validation/test probability metrics without leaking outcome fields.
- Explain in your own words: why distance, angle, rebound, and shot type should matter.

## Phase 2: Improve modeling quality

- Plot calibration curves and xG vs actual goal rate across distance buckets.
- Try gradient boosting; tune only on training/validation seasons.
- Compare results against independent baselines and MoneyPuck's public xG as an external benchmark (never use xGoal as model input).

## Phase 3: Build Your Own Shot

- Click on a standardized half-rink SVG.
- Convert clicked coordinates to distance/angle; reject impossible points.
- Select shot type and rebound/rush flags.
- Call a small local FastAPI prediction endpoint.
- Show shot probability, counterfactual comparison, and clear model limitations.

## Phase 4: Historical shot explorer

- Add team/player/season filters, maps, volume/quality heatmaps.
- Compare player shot selection and goals vs xG, with sample size context.
- Credits: MoneyPuck.com on every dashboard page using its data.

Out of scope for v1: video analysis, invented goalie effects, unvalidated screen adjustments, continuous puck tracking.
