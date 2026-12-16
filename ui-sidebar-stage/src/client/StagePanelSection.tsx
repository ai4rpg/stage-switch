/**
 * The Session panel's stage section: one static row naming the current stage.
 *
 * It reads the Host `stage` wire view through the same activation gate as the
 * tab and ambient surfaces, so a session without a durable stage record renders
 * nothing and the panel hides the section title with it. The row uses the
 * panel's shared row markers (`data-session-panel-row` / `data-row-part`) so
 * the panel's own stylesheet lays it out like the Environment rows.
 */
import type { CSSProperties } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls the session panel section slot into this package's slot catalog.
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import { useStageWire } from './wire.ts'
import { stageAccent } from './format.ts'
import { stageLabel } from './present.ts'

/** Render the Session panel stage section. */
export function StagePanelSection({
  useProjection,
  t,
}: PropsRuntime<'conversation.session.panel.section'> & PropsLocale<'sidebarStage'>) {
  const wire = useStageWire(useProjection)
  if (wire === undefined) return null
  const stage = wire.stage
  const entry = wire.stages.find(candidate => candidate.name === stage)
  const label = entry === undefined ? stage : stageLabel(entry)
  return (
    <div
      className="ui-stage-panel-row"
      data-session-panel-row=""
      data-stage-panel=""
      data-stage-name={stage}
      style={{ '--ui-stage-panel-color': stageAccent(stage, wire.stages) } as CSSProperties}
    >
      <span data-row-part="body">
        <span data-row-part="icon" aria-hidden="true">
          <span className="ui-stage-panel-dot" />
        </span>
        <span data-row-part="content" title={`${t('type.label')}: ${stage}`}>{label}</span>
      </span>
    </div>
  )
}
