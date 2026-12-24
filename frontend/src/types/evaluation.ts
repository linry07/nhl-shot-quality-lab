export interface EvalModelMetrics {
  n: number
  brier_score: number | null
  log_loss: number | null
  log_loss_undefined_reason: string | null
  infinite_log_loss_count: number
  roc_auc: number | null
  mean_predicted: number | null
  min_predicted: number | null
  max_predicted: number | null
  actual_goal_rate: number | null
  predicted_goals: number | null
  actual_goals: number
  predicted_minus_actual: number | null
}

export interface EvalPairedDiff {
  signed_diff: number | null
  abs_diff: number | null
  direction: 'lower' | 'higher' | 'equal' | null
}

export interface EvalBootstrapCI {
  mean: number | null
  ci95_low: number | null
  ci95_high: number | null
  undefined_reason?: string
}

export interface EvalCalibrationBin {
  bin_index: number
  x0: number
  x1: number
  count: number
  mean_predicted: number | null
  actual_goals: number
  observed_goal_rate: number | null
}

export interface EvalHighXgSlice {
  threshold: number
  count: number
  mean_predicted: number | null
  actual_goals: number
  observed_goal_rate: number | null
  predicted_goals: number
  predicted_minus_actual: number
}

export interface EvalPairedMetricMap {
  brier_score: EvalPairedDiff
  log_loss: EvalPairedDiff
  roc_auc: EvalPairedDiff
  mean_predicted: EvalPairedDiff
  actual_goal_rate: EvalPairedDiff
  predicted_goals: EvalPairedDiff
  actual_goals: EvalPairedDiff
  predicted_minus_actual: EvalPairedDiff
}

export interface EvaluationBenchmarkResponse {
  evaluation_schema_version: string
  generated_at: string
  source: string
  attribution: string
  provenance: {
    split: {
      train_season: number
      validation_season: number
      test_season: number
    }
    artifact_status: string
    moneypuck_caveat: string
    interactive_rink_filter_applied: boolean
    hashes: Record<string, string | null>
  }
  model_metadata: {
    model_path: string
    model_sha256: string
    model_wrapper: string
    classifier: string
    classes: number[]
    positive_class_index: number
    feature_names_in: string[]
    required_eval_inputs: string[]
    n_transformed_features: number
  }
  training_prior_2023: {
    season: number
    raw_rows: number
    eligible_rows: number
    eligible_goals: number
    distinct_games: number
    constant_prior: number
  }
  coverage: {
    test_season: number
    raw_rows: number
    excluded_event: number
    excluded_empty_net: number
    excluded_missing_or_invalid_geom: number
    eligible_before_xg_checks: number
    excluded_missing_or_invalid_moneypuck_xg: number
    excluded_missing_or_invalid_lab_pred: number
    evaluated_intersection: number
    distinct_games: number
    actual_goals: number
    blank_shot_type_mapped_unknown: number
    imputed_shot_rebound_blank: number
    imputed_shot_rush_blank: number
    sample_key_sha256: string
    predictions_csv: string | null
  }
  metrics: {
    lab: EvalModelMetrics
    moneypuck: EvalModelMetrics
    constant_2023: EvalModelMetrics
  }
  paired_differences: {
    lab_minus_moneypuck: EvalPairedMetricMap
    lab_minus_constant: EvalPairedMetricMap
  }
  bootstrap: {
    method: string
    n_games: number
    replicates: number
    seed: number
    brier_lab_minus_moneypuck: EvalBootstrapCI | null
    log_loss_lab_minus_moneypuck: EvalBootstrapCI | null
  }
  calibration: {
    bin_edges: number[]
    bin_edge_convention: string
    lab: EvalCalibrationBin[]
    moneypuck: EvalCalibrationBin[]
    constant_2023: EvalCalibrationBin[]
  }
  high_xg_thresholds: {
    thresholds: number[]
    membership_note: string
    lab: EvalHighXgSlice[]
    moneypuck: EvalHighXgSlice[]
  }
}
