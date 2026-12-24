import { useId, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { formatSeasonLabel } from '../../types/historical.ts'
import type { HistoricalPlayerMeta } from '../../types/historical.ts'

function formatPlayerOptionLabel(p: HistoricalPlayerMeta): string {
  const teams = p.teams.join('/')
  const seasons = p.seasons.map(formatSeasonLabel).join(', ')
  return `${p.display_name} (#${p.player_id} · ${teams} · ${seasons})`
}

interface HistoricalPlayerComboboxProps {
  label: string
  players: HistoricalPlayerMeta[]
  loading: boolean
  query: string
  selectedPlayerId: number | null
  selectedPlayerLabel: string
  onQueryChange: (q: string) => void
  onSelectPlayer: (player: HistoricalPlayerMeta, formattedLabel: string) => void
  onClearPlayer: () => void
  placeholder?: string
  testIdPrefix?: string
}

export function HistoricalPlayerCombobox({
  label,
  players,
  loading,
  query,
  selectedPlayerId,
  selectedPlayerLabel,
  onQueryChange,
  onSelectPlayer,
  onClearPlayer,
  placeholder = 'e.g. Sebastian Aho, 8478427, Alex Wennberg',
  testIdPrefix,
}: HistoricalPlayerComboboxProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const baseId = useId()
  const listboxId = `${baseId}-player-listbox`
  const inputId = `${baseId}-player-input`

  const handleSelect = (player: HistoricalPlayerMeta) => {
    onSelectPlayer(player, formatPlayerOptionLabel(player))
    onQueryChange('')
    setDropdownOpen(false)
    setActiveIndex(-1)
  }

  const handleClear = () => {
    onClearPlayer()
    onQueryChange('')
    setActiveIndex(-1)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!dropdownOpen) {
        setDropdownOpen(true)
        setActiveIndex(players.length > 0 ? 0 : -1)
        return
      }
      setActiveIndex((prev) =>
        players.length === 0 ? -1 : (prev + 1) % players.length,
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!dropdownOpen) {
        setDropdownOpen(true)
        setActiveIndex(players.length > 0 ? players.length - 1 : -1)
        return
      }
      setActiveIndex((prev) =>
        players.length === 0 ? -1 : prev <= 0 ? players.length - 1 : prev - 1,
      )
    } else if (event.key === 'Enter') {
      if (dropdownOpen && activeIndex >= 0 && players[activeIndex]) {
        event.preventDefault()
        handleSelect(players[activeIndex])
      }
    } else if (event.key === 'Escape') {
      setDropdownOpen(false)
      setActiveIndex(-1)
    }
  }

  const activeDescendant =
    dropdownOpen && activeIndex >= 0 && players[activeIndex]
      ? `${listboxId}-opt-${players[activeIndex].player_id}`
      : undefined

  return (
    <div className="hist-field hist-field--player">
      <label htmlFor={inputId} className="control-label">
        {label}
      </label>
      <div className="hist-combobox">
        <input
          id={inputId}
          type="text"
          role="combobox"
          className="select-input hist-combobox__input"
          placeholder={
            selectedPlayerId !== null ? 'Search to change player…' : placeholder
          }
          aria-autocomplete="list"
          aria-expanded={dropdownOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeDescendant}
          data-testid={testIdPrefix ? `${testIdPrefix}-input` : undefined}
          value={query}
          onFocus={() => setDropdownOpen(true)}
          onBlur={() => {
            window.setTimeout(() => setDropdownOpen(false), 150)
          }}
          onChange={(e) => {
            onQueryChange(e.target.value)
            setDropdownOpen(true)
            setActiveIndex(0)
          }}
          onKeyDown={handleKeyDown}
        />
        {dropdownOpen && (
          <ul
            id={listboxId}
            role="listbox"
            aria-label={`Matching shooters for ${label}`}
            className="hist-combobox__list"
            data-testid={testIdPrefix ? `${testIdPrefix}-listbox` : undefined}
          >
            {loading && players.length === 0 ? (
              <li className="hist-combobox__empty">Searching players…</li>
            ) : players.length === 0 ? (
              <li className="hist-combobox__empty">
                No matching shooters found
              </li>
            ) : (
              players.map((p, idx) => {
                const isHighlighted = idx === activeIndex
                const isSelected = selectedPlayerId === p.player_id
                const aliasNote =
                  p.aliases.length > 1
                    ? `Aliases: ${p.aliases.join(', ')}`
                    : null
                return (
                  <li
                    key={p.player_id}
                    id={`${listboxId}-opt-${p.player_id}`}
                    role="option"
                    aria-selected={isSelected}
                    className={`hist-combobox__option ${isHighlighted ? 'hist-combobox__option--active' : ''} ${isSelected ? 'hist-combobox__option--selected' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault()
                      handleSelect(p)
                    }}
                    onMouseEnter={() => setActiveIndex(idx)}
                  >
                    <div className="hist-combobox__primary">
                      <span className="hist-combobox__name">
                        {p.display_name}
                      </span>
                      <span className="hist-combobox__id">
                        ID #{p.player_id}
                      </span>
                    </div>
                    <div className="hist-combobox__meta">
                      {p.teams.join('/')} ·{' '}
                      {p.seasons.map(formatSeasonLabel).join(', ')} ·{' '}
                      {p.shooter_attempts.toLocaleString()} att /{' '}
                      {p.shooter_goals.toLocaleString()} G
                    </div>
                    {aliasNote && (
                      <div className="hist-combobox__alias">{aliasNote}</div>
                    )}
                  </li>
                )
              })
            )}
          </ul>
        )}
      </div>
      {selectedPlayerId !== null && (
        <div
          className="hist-selected-player"
          data-testid={
            testIdPrefix ? `${testIdPrefix}-selected` : 'selected-player-chip'
          }
        >
          <span>{selectedPlayerLabel || `Player ID #${selectedPlayerId}`}</span>
          <button
            type="button"
            className="hist-selected-player__clear"
            aria-label={`Clear ${label}`}
            onClick={handleClear}
          >
            ×
          </button>
        </div>
      )}
    </div>
  )
}
