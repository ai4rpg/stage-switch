/**
 * Browser half: register `stage` as a right-Sidebar tab type.
 *
 * The public two-stage path, unmodified: the type into `ctx.sidebarRightTabs`,
 * the body into the keyed `sidebar.right.pane.tab` seat under the type's id.
 * The per-session inject face carries one `hooks` compartment — `stage` —
 * which the slot runtime renders as the body's `useStage` selector prop, plus
 * the `switchStage` action that submits `/stage <name>` through the session's
 * command face (everything outside `hooks` passes through as a plain prop).
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { STAGE_ID, STAGE_KIND, stageDefinition } from './definition.tsx'
import { StageBody } from './StageBody.tsx'
import { StageTitle } from './StageTitle.tsx'
import { StageDock } from './StageDock.tsx'
import { StagePanelSection } from './StagePanelSection.tsx'
import { createStageSource } from './store.ts'
import { createStageSwitcher } from './switch.ts'
import { en, NS, zh } from './locales.ts'
import { installStageStyles } from './styles.ts'

export type { StageRecord } from './fold.ts'
export type { StageView } from './store.ts'
export type { StageBodyProps } from './StageBody.tsx'
export type { StageSwitchOutcome } from './switch.ts'

/**
 * Required browser services: the tab registry, the slots seat, the session
 * bindings, copy, the theme hook, and the session status hook. The session
 * status plugin also publishes the pending-interaction state the dock reads.
 */
export const inject = [
  'slots', 'locale', 'sidebarRightTabs', 'sidebarRight', 'sessions', 'theme', 'uiSession', 'uiSession.sessionStatus',
]

/**
 * Client plugin body: register the type, its dictionaries, and its body seat.
 * @param ctx - client root context carrying the registry, the slots, and the session service.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-sidebar-stage: dictionaries')
  ctx.effect(() => installStageStyles(), 'ui-sidebar-stage: styles')
  ctx.effect(() => ctx.sidebarRightTabs.register(stageDefinition(t)), 'ui-sidebar-stage: stage type')
  const sessions = ctx.sessions
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
    {
      name: 'sidebar.right.pane.tab',
      key: STAGE_ID,
      locale: NS,
      inject: (sessionId: SessionId) => ({
        hooks: { stage: createStageSource(sessions, sessionId) },
        switchStage: createStageSwitcher(sessions, sessionId),
      }),
    },
    StageBody,
  )), 'ui-sidebar-stage: stage tab body')
  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register(
    {
      name: 'sidebar.right.pane.tab.title',
      key: STAGE_ID,
      locale: NS,
    },
    StageTitle,
  )), 'ui-sidebar-stage: live tab title')
  ctx.effect(() => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register(
    {
      name: 'conversation.input.dock',
      id: STAGE_KIND,
      order: 20,
      locale: NS,
      inject: (sessionId: SessionId) => ({
        openStage: () => { ctx.sidebarRight.openTabIn(sessionId, STAGE_KIND) },
      }),
    },
    StageDock,
  )), 'ui-sidebar-stage: composer dock')
  ctx.effect(() => ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register(
    {
      name: 'conversation.session.panel.section',
      id: 'stage',
      order: 50,
      label: () => t('panel.title'),
      locale: NS,
    },
    StagePanelSection,
  )), 'ui-sidebar-stage: session panel section')
}
