import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../App.tsx'
import type { EvaluationBenchmarkResponse } from '../../types/evaluation.ts'

const MOCK_EVAL: EvaluationBenchmarkResponse = {
  evaluation_schema_version: '1',
  generated_at: '2026-12-23T23:15:52+00:00',
  source: 'https://moneypuck.com/data.htm',
  attribution: 'MoneyPuck.com — noncommercial use with attribution',
  provenance: {
    split: { train_season: 2023, validation_season: 2024, test_season: 2025 },
    artifact_status:
      'No embedded training manifest exists inside artifacts/xg_model.joblib. metrics.json describes shot_model.joblib.',
    moneypuck_caveat:
      'MoneyPuck precomputed xGoal may use richer pre-shot context and is not a clean holdout.',
    interactive_rink_filter_applied: false,
    hashes: { xg_model_joblib: 'abc123' },
  },
  model_metadata: {
    model_path: 'artifacts/xg_model.joblib',
    model_sha256: 'abc123',
    model_wrapper: 'Pipeline',
    classifier: 'LogisticRegression',
    classes: [0, 1],
    positive_class_index: 1,
    feature_names_in: [],
    required_eval_inputs: [],
    n_transformed_features: 13,
  },
  training_prior_2023: {
    season: 2023,
    raw_rows: 122472,
    eligible_rows: 121629,
    eligible_goals: 8088,
    distinct_games: 1400,
    constant_prior: 8088 / 121629,
  },
  coverage: {
    test_season: 2025,
    raw_rows: 119271,
    excluded_event: 0,
    excluded_empty_net: 1033,
    excluded_missing_or_invalid_geom: 0,
    eligible_before_xg_checks: 118238,
    excluded_missing_or_invalid_moneypuck_xg: 0,
    excluded_missing_or_invalid_lab_pred: 0,
    evaluated_intersection: 118238,
    distinct_games: 1394,
    actual_goals: 8055,
    blank_shot_type_mapped_unknown: 1255,
    imputed_shot_rebound_blank: 0,
    imputed_shot_rush_blank: 0,
    sample_key_sha256: 'sha256sample',
    predictions_csv: 'artifacts/eval_2025_predictions.csv',
  },
  metrics: {
    lab: {
      n: 118238,
      brier_score: 0.061119,
      log_loss: 0.22811,
      log_loss_undefined_reason: null,
      infinite_log_loss_count: 0,
      roc_auc: 0.731923,
      mean_predicted: 0.073548,
      min_predicted: 0.0021,
      max_predicted: 0.4452,
      actual_goal_rate: 0.068125,
      predicted_goals: 8696.1,
      actual_goals: 8055,
      predicted_minus_actual: 641.1,
    },
    moneypuck: {
      n: 118238,
      brier_score: 0.05847,
      log_loss: 0.217836,
      log_loss_undefined_reason: null,
      infinite_log_loss_count: 0,
      roc_auc: 0.766568,
      mean_predicted: 0.068539,
      min_predicted: 0.00155,
      max_predicted: 0.977945,
      actual_goal_rate: 0.068125,
      predicted_goals: 8103.9,
      actual_goals: 8055,
      predicted_minus_actual: 48.9,
    },
    constant_2023: {
      n: 118238,
      brier_score: 0.063487,
      log_loss: 0.248784,
      log_loss_undefined_reason: null,
      infinite_log_loss_count: 0,
      roc_auc: 0.5,
      mean_predicted: 0.066497,
      min_predicted: 0.066497,
      max_predicted: 0.066497,
      actual_goal_rate: 0.068125,
      predicted_goals: 7862.5,
      actual_goals: 8055,
      predicted_minus_actual: -192.5,
    },
  },
  paired_differences: {
    lab_minus_moneypuck: {
      brier_score: { signed_diff: 0.002649, abs_diff: 0.002649, direction: 'higher' },
      log_loss: { signed_diff: 0.010274, abs_diff: 0.010274, direction: 'higher' },
      roc_auc: { signed_diff: -0.034645, abs_diff: 0.034645, direction: 'lower' },
      mean_predicted: { signed_diff: 0.005009, abs_diff: 0.005009, direction: 'higher' },
      actual_goal_rate: { signed_diff: 0, abs_diff: 0, direction: 'equal' },
      predicted_goals: { signed_diff: 592.2, abs_diff: 592.2, direction: 'higher' },
      actual_goals: { signed_diff: 0, abs_diff: 0, direction: 'equal' },
      predicted_minus_actual: { signed_diff: 592.2, abs_diff: 592.2, direction: 'higher' },
    },
    lab_minus_constant: {
      brier_score: { signed_diff: -0.002368, abs_diff: 0.002368, direction: 'lower' },
      log_loss: { signed_diff: -0.020674, abs_diff: 0.020674, direction: 'lower' },
      roc_auc: { signed_diff: 0.231923, abs_diff: 0.231923, direction: 'higher' },
      mean_predicted: { signed_diff: 0.00705, abs_diff: 0.00705, direction: 'higher' },
      actual_goal_rate: { signed_diff: 0, abs_diff: 0, direction: 'equal' },
      predicted_goals: { signed_diff: 833.6, abs_diff: 833.6, direction: 'higher' },
      actual_goals: { signed_diff: 0, abs_diff: 0, direction: 'equal' },
      predicted_minus_actual: { signed_diff: 833.6, abs_diff: 833.6, direction: 'higher' },
    },
  },
  bootstrap: {
    method: 'game_cluster_percentile_ratio_of_sums',
    n_games: 1394,
    replicates: 2000,
    seed: 20261223,
    brier_lab_minus_moneypuck: {
      mean: 0.002643,
      ci95_low: 0.002286,
      ci95_high: 0.002981,
    },
    log_loss_lab_minus_moneypuck: {
      mean: 0.010236,
      ci95_low: 0.009011,
      ci95_high: 0.011388,
    },
  },
  calibration: {
    bin_edges: [0, 0.02, 0.05, 0.08, 0.12, 0.18, 0.25, 0.35, 0.5, 0.7, 1.0],
    bin_edge_convention:
      'Left-closed, right-open intervals [edge_i, edge_{i+1}) except final [0.70, 1.0] inclusive.',
    lab: [
      { bin_index: 0, x0: 0, x1: 0.02, count: 23498, mean_predicted: 0.011, actual_goals: 276, observed_goal_rate: 0.0117 },
      { bin_index: 1, x0: 0.02, x1: 0.05, count: 30443, mean_predicted: 0.034, actual_goals: 876, observed_goal_rate: 0.0288 },
      { bin_index: 2, x0: 0.05, x1: 0.08, count: 22824, mean_predicted: 0.064, actual_goals: 1456, observed_goal_rate: 0.0638 },
      { bin_index: 3, x0: 0.08, x1: 0.12, count: 18795, mean_predicted: 0.098, actual_goals: 1970, observed_goal_rate: 0.1048 },
      { bin_index: 4, x0: 0.12, x1: 0.18, count: 14137, mean_predicted: 0.146, actual_goals: 1985, observed_goal_rate: 0.1404 },
      { bin_index: 5, x0: 0.18, x1: 0.25, count: 5828, mean_predicted: 0.21, actual_goals: 962, observed_goal_rate: 0.1651 },
      { bin_index: 6, x0: 0.25, x1: 0.35, count: 2388, mean_predicted: 0.286, actual_goals: 460, observed_goal_rate: 0.1926 },
      { bin_index: 7, x0: 0.35, x1: 0.5, count: 325, mean_predicted: 0.381, actual_goals: 70, observed_goal_rate: 0.2154 },
      { bin_index: 8, x0: 0.5, x1: 0.7, count: 0, mean_predicted: null, actual_goals: 0, observed_goal_rate: null },
      { bin_index: 9, x0: 0.7, x1: 1.0, count: 0, mean_predicted: null, actual_goals: 0, observed_goal_rate: null },
    ],
    moneypuck: [
      { bin_index: 0, x0: 0, x1: 0.02, count: 37424, mean_predicted: 0.012, actual_goals: 439, observed_goal_rate: 0.0117 },
      { bin_index: 1, x0: 0.02, x1: 0.05, count: 32630, mean_predicted: 0.033, actual_goals: 1286, observed_goal_rate: 0.0394 },
      { bin_index: 2, x0: 0.05, x1: 0.08, count: 17189, mean_predicted: 0.064, actual_goals: 1482, observed_goal_rate: 0.0862 },
      { bin_index: 3, x0: 0.08, x1: 0.12, count: 12276, mean_predicted: 0.098, actual_goals: 1396, observed_goal_rate: 0.1137 },
      { bin_index: 4, x0: 0.12, x1: 0.18, count: 8636, mean_predicted: 0.146, actual_goals: 1234, observed_goal_rate: 0.1429 },
      { bin_index: 5, x0: 0.18, x1: 0.25, count: 4771, mean_predicted: 0.211, actual_goals: 738, observed_goal_rate: 0.1547 },
      { bin_index: 6, x0: 0.25, x1: 0.35, count: 3079, mean_predicted: 0.292, actual_goals: 488, observed_goal_rate: 0.1585 },
      { bin_index: 7, x0: 0.35, x1: 0.5, count: 1423, mean_predicted: 0.408, actual_goals: 449, observed_goal_rate: 0.3155 },
      { bin_index: 8, x0: 0.5, x1: 0.7, count: 557, mean_predicted: 0.58, actual_goals: 340, observed_goal_rate: 0.6104 },
      { bin_index: 9, x0: 0.7, x1: 1.0, count: 253, mean_predicted: 0.817, actual_goals: 203, observed_goal_rate: 0.8024 },
    ],
    constant_2023: [
      { bin_index: 2, x0: 0.05, x1: 0.08, count: 118238, mean_predicted: 0.0665, actual_goals: 8055, observed_goal_rate: 0.0681 },
    ],
  },
  high_xg_thresholds: {
    thresholds: [0.3, 0.5, 0.7],
    membership_note: 'Each model selects a different subset of shots above a given threshold.',
    lab: [
      { threshold: 0.3, count: 1056, mean_predicted: 0.34, actual_goals: 219, observed_goal_rate: 0.207, predicted_goals: 359, predicted_minus_actual: 140 },
      { threshold: 0.5, count: 0, mean_predicted: null, actual_goals: 0, observed_goal_rate: null, predicted_goals: 0, predicted_minus_actual: 0 },
      { threshold: 0.7, count: 0, mean_predicted: null, actual_goals: 0, observed_goal_rate: null, predicted_goals: 0, predicted_minus_actual: 0 },
    ],
    moneypuck: [
      { threshold: 0.3, count: 3405, mean_predicted: 0.437, actual_goals: 1203, observed_goal_rate: 0.353, predicted_goals: 1489, predicted_minus_actual: 286 },
      { threshold: 0.5, count: 810, mean_predicted: 0.654, actual_goals: 543, observed_goal_rate: 0.67, predicted_goals: 530, predicted_minus_actual: -13 },
      { threshold: 0.7, count: 253, mean_predicted: 0.817, actual_goals: 203, observed_goal_rate: 0.802, predicted_goals: 207, predicted_minus_actual: 4 },
    ],
  },
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Model Evaluation tab', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders all 3 metric cards, bootstrap CIs, calibration SVG, provenance banner, and predicted-goals bars', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.14 })
      if (url.startsWith('/evaluation/benchmark')) return jsonResponse(MOCK_EVAL)
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: 'Model Evaluation' }))
    expect(await screen.findByTestId('model-evaluation-view')).toBeInTheDocument()

    expect(await screen.findByTestId('eval-card-lab')).toHaveTextContent('0.061119')
    expect(screen.getByTestId('eval-card-moneypuck')).toHaveTextContent('0.058470')
    expect(screen.getByTestId('eval-card-constant')).toHaveTextContent('0.063487')
    expect(screen.getByTestId('eval-diff-row-brier_score')).toHaveTextContent('95% CI [+0.002286, +0.002981]')
    expect(screen.getByTestId('eval-diff-row-predicted_minus_actual')).toHaveTextContent('+592.20')
    expect(screen.getByTestId('eval-card-lab')).toHaveTextContent('44.52%')
    expect(screen.getByText(/Perfect calibration \(y = x\)/i)).toBeInTheDocument()
    expect(screen.getByText(/Bins \[lower, upper\), last includes 100%/i)).toBeInTheDocument()

    // Data-driven Findings callout reflects actual metrics & caveats
    const findings = screen.getByTestId('eval-findings')
    expect(findings).toHaveTextContent(/not universal superiority/i)
    expect(findings).toHaveTextContent(/1,056/)
    expect(findings).toHaveTextContent(/0 shots ≥ 50%/i)

    // Defaults to symmetric 0-50% zoom and dynamically reports 2 omitted MoneyPuck points (>50%)
    const svg = screen.getByTestId('eval-calibration-svg')
    expect(svg).toHaveAttribute('data-zoom', 'low')
    expect(screen.getByTestId('eval-zoom-omitted-note')).toHaveTextContent(/2 populated calibration points exceed/i)
    expect(screen.getByTestId('eval-zoom-omitted-note')).toHaveTextContent(/MoneyPuck: 2/i)

    // All 10 bins remain accessible in the companion scrollable table
    const calTable = screen.getByTestId('eval-calibration-table')
    expect(calTable.querySelectorAll('tbody tr')).toHaveLength(10)
    expect(screen.getByRole('region', { name: /Calibration bins table/i })).toHaveAttribute('tabindex', '0')

    // Switching to Full 0-100% reveals the >50% points and hides omitted notice
    await user.click(screen.getByRole('button', { name: 'Full 0–100%' }))
    expect(svg).toHaveAttribute('data-zoom', 'full')
    expect(screen.queryByTestId('eval-zoom-omitted-note')).not.toBeInTheDocument()

    // Pin >50% MoneyPuck point, then zoom back to 0-50% -> off-scale pin clears cleanly
    const hiMpPt = screen.getByRole('button', { name: /MoneyPuck bin 70–100%/i })
    await user.click(hiMpPt)
    expect(screen.getByTestId('eval-cal-inspector')).toHaveTextContent('n = 253 shots')
    await user.click(screen.getByRole('button', { name: '0–50% Zoom' }))
    expect(screen.getByTestId('eval-cal-inspector')).not.toHaveTextContent('n = 253 shots')

    // Explicit click / Enter pins in-range calibration point details
    const pt = screen.getByRole('button', { name: /Lab Baseline bin 35–50%/i })
    await user.click(pt)
    expect(screen.getByTestId('eval-cal-inspector')).toHaveTextContent('n = 325 shots')

    expect(screen.getByTestId('eval-goal-bars')).toHaveTextContent('8696.1')
    expect(screen.getByTestId('eval-provenance-banner')).toHaveTextContent(/metrics\.json describes shot_model\.joblib/i)

    // Footer reflects evaluation mode; returning to Single Shot works cleanly
    expect(screen.getByText(/zero runtime inference/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Single Shot' }))
    expect(screen.getByTestId('offensive-zone-rink')).toBeInTheDocument()
  })

  it('shows stale 409 state cleanly and recovers on Retry', async () => {
    let stale = true
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/health')) return jsonResponse({ status: 'ok' })
      if (url.startsWith('/predict')) return jsonResponse({ xg: 0.14 })
      if (url.startsWith('/evaluation/benchmark')) {
        if (stale) {
          return jsonResponse({ detail: 'Evaluation artifact is stale (shots_train_zip SHA256 changed).' }, 409)
        }
        return jsonResponse(MOCK_EVAL)
      }
      return jsonResponse({ detail: 'Not found' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Model Evaluation' }))

    expect(await screen.findByText(/shots_train_zip SHA256 changed/i)).toBeInTheDocument()
    stale = false
    await user.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() =>
      expect(screen.getByTestId('eval-card-lab')).toHaveTextContent('0.061119'),
    )
  })
})
