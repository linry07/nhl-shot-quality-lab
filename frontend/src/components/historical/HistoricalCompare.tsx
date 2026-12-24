import { useHistoricalComparison } from '../../hooks/useHistoricalComparison.ts'
import { formatCompareSideLabel } from '../../types/historical.ts'
import type { HistoricalMetadataResponse } from '../../types/historical.ts'
import { HistoricalCompareControls } from './HistoricalCompareControls.tsx'
import { HistoricalCompareRinkPair } from './HistoricalCompareRinkPair.tsx'
import { HistoricalCompareTable } from './HistoricalCompareTable.tsx'

interface HistoricalCompareProps {
  active: boolean
  metadata: HistoricalMetadataResponse | null
}

export function HistoricalCompare({
  active,
  metadata,
}: HistoricalCompareProps) {
  const cmp = useHistoricalComparison(active, metadata)

  const labelA = formatCompareSideLabel(cmp.entityType, cmp.sideASelection)
  const labelB = formatCompareSideLabel(cmp.entityType, cmp.sideBSelection)

  return (
    <div
      className="hist-cmp-shell"
      data-testid="historical-compare-view"
      aria-label="Historical Player and Team Comparisons"
    >
      <HistoricalCompareControls
        entityType={cmp.entityType}
        onChangeEntityType={cmp.setEntityType}
        metadata={cmp.metadata}
        metaLoading={cmp.metaLoading}
        metaError={cmp.metaError}
        onRetryMeta={cmp.retryMetadata}
        sideASelection={cmp.sideASelection}
        sideBSelection={cmp.sideBSelection}
        sideA={cmp.sideA}
        sideB={cmp.sideB}
        onChangeSideA={cmp.setSideASelection}
        onChangeSideB={cmp.setSideBSelection}
        onChangePlayerQueryA={cmp.setPlayerQueryA}
        onChangePlayerQueryB={cmp.setPlayerQueryB}
        sharedFilters={cmp.sharedFilters}
        onChangeSharedFilters={cmp.setSharedFilters}
        onSwapSides={cmp.swapSides}
        onReset={cmp.resetComparison}
      />

      <HistoricalCompareTable
        labelA={labelA}
        labelB={labelB}
        sideA={cmp.sideA}
        sideB={cmp.sideB}
        onRetryA={cmp.retrySideA}
        onRetryB={cmp.retrySideB}
      />

      <HistoricalCompareRinkPair
        compareMapKey={cmp.compareMapKey}
        labelA={labelA}
        labelB={labelB}
        sideA={cmp.sideA}
        sideB={cmp.sideB}
        binSize={cmp.binSize}
        mapMetric={cmp.mapMetric}
        onChangeBinSize={cmp.setBinSize}
        onChangeMapMetric={cmp.setMapMetric}
        onRetryA={cmp.retrySideA}
        onRetryB={cmp.retrySideB}
      />
    </div>
  )
}
