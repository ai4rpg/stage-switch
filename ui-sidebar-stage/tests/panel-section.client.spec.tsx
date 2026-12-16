// @vitest-environment jsdom
/**
 * The Session panel stage section: one static row naming the current stage
 * from the Host wire view, and nothing at all for a session without a durable
 * stage record.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { cleanup, render } from '@testing-library/react'
import { makeTranslate, STAGE_ALIASES, STAGE_NAMES } from './helpers.ts'
import { StagePanelSection } from '../src/client/StagePanelSection.tsx'
import type { StageWireView } from '../src/client/wire.ts'
import { en, zh } from '../src/client/locales.ts'

const now = Date.now()
const wire: StageWireView = {
  stage: STAGE_NAMES.second,
  stages: [
    { name: STAGE_NAMES.first, instruction: 'first' },
    { name: STAGE_NAMES.second, alias: STAGE_ALIASES.second, instruction: 'second' },
  ],
  history: [
    { stage: STAGE_NAMES.first, seq: 1, time: now - 120_000, switched: false, messages: 1, tools: 0, tokens: 0, errors: 0 },
    { stage: STAGE_NAMES.second, seq: 2, time: now - 60_000, switched: true, messages: 2, tools: 1, tokens: 10, errors: 0 },
  ],
  historyTruncated: false,
}

const freshWire: StageWireView = {
  stage: STAGE_NAMES.first,
  stages: wire.stages,
  history: [],
  historyTruncated: false,
}

afterEach(cleanup)

function projectionOf(value: StageWireView | undefined) {
  return (key: string): unknown => key === 'stage' ? value : undefined
}

describe('StagePanelSection', () => {
  it('renders the current alias with the identity dot and the durable name in the tooltip', () => {
    const { container } = render(createElement(StagePanelSection, {
      useProjection: projectionOf(wire),
      t: makeTranslate(zh),
    } as never))
    const row = container.querySelector('[data-stage-panel]')
    expect(row?.getAttribute('data-session-panel-row')).toBe('')
    expect(row?.getAttribute('data-stage-name')).toBe(STAGE_NAMES.second)
    expect(row?.querySelector('[data-row-part="content"]')?.textContent).toBe(STAGE_ALIASES.second)
    expect(row?.querySelector('[data-row-part="content"]')?.getAttribute('title')).toBe(`${zh['type.label']}: ${STAGE_NAMES.second}`)
    expect(row?.querySelector('[data-row-part="icon"] .ui-stage-panel-dot')).not.toBeNull()
  })

  it('falls back to the durable stage name when the catalog has no alias', () => {
    const bare: StageWireView = {
      ...wire,
      stage: STAGE_NAMES.first,
    }
    const { container } = render(createElement(StagePanelSection, {
      useProjection: projectionOf(bare),
      t: makeTranslate(zh),
    } as never))
    expect(container.querySelector('[data-row-part="content"]')?.textContent).toBe(STAGE_NAMES.first)
  })

  it('renders nothing without a wire view or without a durable stage record', () => {
    const absent = render(createElement(StagePanelSection, {
      useProjection: projectionOf(undefined),
      t: makeTranslate(zh),
    } as never))
    expect(absent.container.firstChild).toBeNull()
    const fresh = render(createElement(StagePanelSection, {
      useProjection: projectionOf(freshWire),
      t: makeTranslate(zh),
    } as never))
    expect(fresh.container.firstChild).toBeNull()
  })

  it('uses the active language for the tooltip label', () => {
    const { container } = render(createElement(StagePanelSection, {
      useProjection: projectionOf(wire),
      t: makeTranslate(en),
    } as never))
    expect(container.querySelector('[data-row-part="content"]')?.getAttribute('title')).toBe(`${en['type.label']}: ${STAGE_NAMES.second}`)
    expect(en['panel.title']).toBe('Stage')
    expect(zh['panel.title']).toBe('阶段')
  })
})
