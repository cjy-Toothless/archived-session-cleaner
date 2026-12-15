/**
 * Browser half of the archived-session cleaner. The host module table supplies
 * React; this file uses only public slots, locale and Connection RPC services.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-archived-session-cleaner',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const CHANNEL = '/archived-session-cleaner'
    const ERROR_PREFIX = 'archived-session-cleaner/'
    const NS = 'archivedSessionCleaner'

    const MESSAGES = {
      zh: {
        'menu.delete': '永久删除…',
        'dialog.title': '永久删除已归档会话',
        'dialog.inspecting': '正在检查会话…',
        'dialog.description': '即将删除“{title}”。',
        'dialog.untitled': '未命名会话',
        'dialog.created': '创建于 {date}',
        'dialog.warningHistory': '此操作会永久删除该会话在此设备上的对话历史（JSONL 日志）及其工作区归属。',
        'dialog.warningScope': '不会删除项目文件、其他会话或该会话的衍生会话。',
        'dialog.warningIrreversible': '删除后无法在 DSH 中撤销或恢复。',
        'dialog.resuming': '上次删除被中断。继续后将完成剩余清理，不会影响其他会话。',
        'dialog.checking': '正在检查删除条件…',
        'dialog.deleting': '正在永久删除，请不要关闭窗口…',
        'dialog.cancel': '取消',
        'dialog.close': '关闭',
        'dialog.delete': '永久删除',
        'dialog.retry': '重试',
        'dialog.deleteBusy': '正在删除“{title}”',
        'dialog.errorTitle': '无法删除此会话',
        'dialog.preflightErrorTitle': '暂时无法检查此会话',
        'dialog.success': '已永久删除“{title}”',
        'dialog.toastDismiss': '关闭通知',
        'errors.forbidden': '只有本机所有者可以删除会话。',
        'errors.invalid-request': '请求无效，请关闭后重试。',
        'errors.not-found': '该会话已不存在，请关闭此窗口。',
        'errors.not-archived': '该会话已不再归档，因此不会被删除。',
        'errors.session-live': '该会话仍驻留在内存中，且当前版本无法安全释放它。请重启 DSH 后再删除。',
        'errors.session-busy': '该会话仍有正在运行的工作，请先停止这些工作。',
        'errors.unsupported-storage': '该会话不是受支持的 JSONL 持久化格式，未执行删除。',
        'errors.not-materialized': '该会话没有已落盘的日志可供删除。',
        'errors.state-changed': '删除前会话状态已变化，请关闭后重试。',
        'errors.cleanup-conflict': '上次删除遇到冲突，需要先处理隔离区与来源并存的问题。',
        'errors.cancelled': '请求在提交前已取消，会话未被删除。',
        'errors.cleanup-failed': '该会话未能彻底删除，可以重试。',
        'errors.unavailable': '无法连接到 DSH 主机，请确认应用仍在运行后重试。',
        'errors.internal': 'DSH 主机遇到意外错误，请重试。',
      },
      en: {
        'menu.delete': 'Delete permanently…',
        'dialog.title': 'Delete archived session permanently',
        'dialog.inspecting': 'Checking session…',
        'dialog.description': 'You are about to delete “{title}”.',
        'dialog.untitled': 'Untitled session',
        'dialog.created': 'Created {date}',
        'dialog.warningHistory': 'This permanently deletes the conversation history (JSONL logs) and its workspace membership on this device.',
        'dialog.warningScope': 'Project files, other sessions, and sessions derived from this one are not deleted.',
        'dialog.warningIrreversible': 'This cannot be undone or restored from DSH.',
        'dialog.resuming': 'A previous deletion was interrupted. Continuing finishes the remaining cleanup without affecting other sessions.',
        'dialog.checking': 'Checking whether this session can be deleted…',
        'dialog.deleting': 'Deleting permanently. Please keep this window open…',
        'dialog.cancel': 'Cancel',
        'dialog.close': 'Close',
        'dialog.delete': 'Delete permanently',
        'dialog.retry': 'Try again',
        'dialog.deleteBusy': 'Deleting “{title}”',
        'dialog.errorTitle': 'Could not delete this session',
        'dialog.preflightErrorTitle': 'Could not check this session',
        'dialog.success': 'Permanently deleted “{title}”',
        'dialog.toastDismiss': 'Dismiss notification',
        'errors.forbidden': 'Only the local owner can delete sessions.',
        'errors.invalid-request': 'The request was not valid. Close this dialog and try again.',
        'errors.not-found': 'This session no longer exists. Close this dialog.',
        'errors.not-archived': 'This session is no longer archived, so it was not deleted.',
        'errors.session-live': 'This session is still resident in memory, and this version cannot release it safely. Restart DSH, then try again.',
        'errors.session-busy': 'This session still has running work. Stop that work first.',
        'errors.unsupported-storage': 'This session is not in the supported JSONL storage format, so nothing was deleted.',
        'errors.not-materialized': 'This session has no persisted log to delete.',
        'errors.state-changed': 'The session changed before deletion. Close this dialog and try again.',
        'errors.cleanup-conflict': 'The last deletion encountered a conflict between its quarantine and source that needs attention.',
        'errors.cancelled': 'The request was cancelled before it committed. The session was not deleted.',
        'errors.cleanup-failed': 'The session could not be deleted completely. You can try again.',
        'errors.unavailable': 'Could not reach the DSH host. Check that the app is still running and try again.',
        'errors.internal': 'The DSH host encountered an unexpected error. Try again.',
      },
    }

    const KNOWN_ERRORS = new Set([
      'forbidden', 'invalid-request', 'not-found', 'not-archived', 'session-live', 'session-busy',
      'unsupported-storage', 'not-materialized', 'state-changed', 'cleanup-conflict',
      'cleanup-failed', 'cancelled', 'unavailable', 'internal',
    ])

    const MENU_CSS = `
.asc-menu-item {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 6px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-state-error-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  text-align: left;
  cursor: pointer;
}
.asc-menu-item:hover,
.asc-menu-item:focus-visible {
  background: var(--dsw-alias-bg-layer-2);
  outline: none;
}
.asc-menu-item:focus-visible {
  box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary);
}
.asc-menu-icon {
  flex: none;
  width: 14px;
  height: 14px;
}
`

    const OVERLAY_CSS = `
.asc-overlay {
  position: fixed;
  inset: 0;
  z-index: 1100;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 72%, transparent);
}
.asc-dialog {
  box-sizing: border-box;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: min(440px, 100%);
  max-height: calc(100vh - 48px);
  overflow: auto;
  padding: 22px 24px 24px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 14px;
  line-height: 22px;
}
.asc-dialog:focus { outline: none; }
.asc-dialog[aria-busy="true"] { cursor: progress; }
.asc-header {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.asc-warning-icon {
  flex: none;
  width: 20px;
  height: 20px;
  margin-top: 2px;
  color: var(--dsw-alias-state-error-primary);
}
.asc-title {
  flex: 1;
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.asc-close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin: -2px -6px 0 0;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.asc-close:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.asc-close:disabled { opacity: .4; cursor: not-allowed; }
.asc-close svg { width: 14px; height: 14px; }
.asc-description { margin: 0; font-weight: 500; overflow-wrap: anywhere; }
.asc-meta { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.asc-warnings {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2);
  list-style: none;
  font-size: 13px;
  line-height: 20px;
}
.asc-warnings li { display: flex; gap: 8px; align-items: flex-start; overflow-wrap: anywhere; }
.asc-bullet { flex: none; margin-top: 8px; width: 4px; height: 4px; border-radius: 50%; background: var(--dsw-alias-label-secondary); }
.asc-warnings li.asc-danger { color: var(--dsw-alias-state-error-primary); }
.asc-warnings li.asc-danger .asc-bullet { background: var(--dsw-alias-state-error-primary); }
.asc-status { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.asc-spinner {
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid var(--dsw-alias-border-l2);
  border-top-color: var(--dsw-alias-brand-primary);
  border-radius: 50%;
  animation: asc-spin .8s linear infinite;
}
@keyframes asc-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .asc-spinner { animation: none; } }
.asc-error {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 10px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 13px;
  line-height: 20px;
}
.asc-error strong { font-weight: 600; }
.asc-footer { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.asc-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  padding: 0 14px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  cursor: pointer;
}
.asc-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.asc-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.asc-button:disabled { opacity: .4; cursor: not-allowed; }
.asc-button.asc-danger-button { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.asc-toast {
  position: fixed;
  top: 20px;
  left: 50%;
  z-index: 1200;
  transform: translateX(-50%);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(480px, calc(100vw - 32px));
  padding: 10px 12px 10px 14px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 20px;
  box-shadow: 0 6px 24px color-mix(in srgb, var(--dsw-alias-bg-base) 45%, transparent);
}
.asc-toast-icon { flex: none; width: 16px; height: 16px; color: var(--dsw-alias-state-success-primary); }
.asc-toast-text { flex: 1; overflow-wrap: anywhere; }
.asc-toast-close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.asc-toast-close:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.asc-toast-close:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.asc-toast-close svg { width: 12px; height: 12px; }
@media (max-width: 520px) {
  .asc-overlay { padding: 12px; align-items: flex-end; }
  .asc-dialog { max-height: calc(100vh - 24px); padding: 18px 16px 18px; border-radius: 14px; }
}
`

    function TrashIcon({ className }) {
      return h('svg', {
        className, viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('path', { d: 'M2.5 4.2h11M6 4.2V2.8h4v1.4M4 4.2l.6 8.1a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-8.1M6.6 6.7v3.8M9.4 6.7v3.8' }))
    }

    function WarningIcon() {
      return h('svg', {
        className: 'asc-warning-icon', viewBox: '0 0 20 20', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('path', { d: 'M10 2.8 18 17H2L10 2.8Z' }),
      h('path', { d: 'M10 7.5v4.6' }),
      h('circle', { cx: 10, cy: 14.3, r: 0.8, fill: 'currentColor', stroke: 'none' }))
    }

    function CloseIcon() {
      return h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', 'aria-hidden': true },
        h('path', { d: 'm3.5 3.5 9 9m0-9-9 9' }))
    }

    function CheckIcon() {
      return h('svg', { className: 'asc-toast-icon', viewBox: '0 0 18 18', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'm3.5 9.2 3.3 3.3 7.7-7.3' }))
    }

    function errorOf(value, fallbackCode = 'internal') {
      let code = value && typeof value.code === 'string' ? value.code : fallbackCode
      if (code.startsWith(ERROR_PREFIX)) code = code.slice(ERROR_PREFIX.length)
      if (!KNOWN_ERRORS.has(code)) code = 'internal'
      const retryable = Boolean(value && value.details && value.details.retryable === true)
      return { code, retryable }
    }

    function createController(rpc) {
      let snapshot = { open: false, phase: 'idle', sessionId: '', title: '', meta: null, error: null, retryKind: null, toast: null }
      let sequence = 0
      let abort = null
      let toastTimer = null
      let toastId = 0
      const listeners = new Set()
      const publish = (patch) => {
        snapshot = { ...snapshot, ...patch }
        for (const listener of [...listeners]) listener()
      }
      const clearAbort = () => {
        if (abort) abort.abort()
        abort = null
      }
      const request = async (endpoint, payload, signal) => {
        try {
          const result = await rpc.call(CHANNEL, endpoint, payload, signal)
          if (result && result.ok === true) return { ok: true, value: result.value }
          if (result && result.ok === false) return { ok: false, error: errorOf(result.error) }
          return { ok: false, error: { code: 'internal', retryable: true } }
        } catch {
          if (signal && signal.aborted) return { ok: false, error: { code: 'cancelled', retryable: false } }
          return { ok: false, error: { code: 'unavailable', retryable: true } }
        }
      }
      const preview = async (token) => {
        clearAbort()
        const localAbort = new AbortController()
        abort = localAbort
        publish({ open: true, phase: 'checking', meta: null, error: null, retryKind: null })
        const result = await request('preview', { sessionId: snapshot.sessionId }, localAbort.signal)
        if (token !== sequence || !snapshot.open) return
        abort = null
        if (result.ok) {
          publish({ phase: 'ready', meta: result.value, error: null, retryKind: null })
        } else {
          publish({ phase: 'error', error: result.error, retryKind: 'preview' })
        }
      }
      const controller = {
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        getSnapshot() { return snapshot },
        open(sessionId, title) {
          sequence++
          const token = sequence
          clearAbort()
          publish({ open: true, phase: 'checking', sessionId, title: typeof title === 'string' ? title : '', meta: null, error: null, retryKind: null })
          void preview(token)
        },
        retry() {
          if (!snapshot.open || snapshot.phase !== 'error') return
          if (snapshot.retryKind === 'preview') {
            sequence++
            void preview(sequence)
          } else {
            sequence++
            void confirm(sequence)
          }
        },
        close() {
          if (!snapshot.open || snapshot.phase === 'deleting') return
          sequence++
          clearAbort()
          publish({ open: false, phase: 'idle', sessionId: '', title: '', meta: null, error: null, retryKind: null })
        },
        confirm() {
          if (snapshot.phase !== 'ready' && snapshot.phase !== 'error') return
          if (snapshot.phase === 'error' && snapshot.retryKind !== 'delete') return
          sequence++
          void confirm(sequence)
        },
        dismissToast(id) {
          if (snapshot.toast && snapshot.toast.id === id) {
            if (toastTimer) clearTimeout(toastTimer)
            toastTimer = null
            publish({ toast: null })
          }
        },
        dispose() {
          sequence++
          clearAbort()
          if (toastTimer) clearTimeout(toastTimer)
          toastTimer = null
          listeners.clear()
          snapshot = { ...snapshot, open: false, phase: 'idle', toast: null }
        },
      }
      const showToast = (title) => {
        if (toastTimer) clearTimeout(toastTimer)
        const id = ++toastId
        publish({ toast: { id, title } })
        toastTimer = setTimeout(() => {
          if (snapshot.toast && snapshot.toast.id === id) publish({ toast: null })
          toastTimer = null
        }, 6500)
      }
      async function confirm(token) {
        if (!snapshot.open) return
        if (snapshot.phase !== 'deleting') {
          publish({ phase: 'deleting', error: null, retryKind: null })
        }
        clearAbort()
        const localAbort = new AbortController()
        abort = localAbort
        const result = await request('delete', { sessionId: snapshot.sessionId }, localAbort.signal)
        if (token !== sequence) return
        abort = null
        if (result.ok) {
          const title = snapshot.title
          publish({ open: false, phase: 'idle', sessionId: '', title: '', meta: null, error: null, retryKind: null })
          showToast(title)
        } else {
          publish({ phase: 'error', error: result.error, retryKind: 'delete' })
        }
      }
      return controller
    }

    function formatCreated(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return null
      const pad = part => String(part).padStart(2, '0')
      // Neutral numeric format keeps the metadata consistent with the UI language.
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function DeleteMenuItem({ sessionId, displayTitle, useWorkspaces, useMenuOpenState, t, controller }) {
      const archived = useWorkspaces(snapshot => snapshot.archivedSessionIds.includes(sessionId))
      const [, setMenuOpen] = useMenuOpenState()
      if (!archived) return null
      return h(React.Fragment, null,
        h('style', null, MENU_CSS),
        h('button', {
          type: 'button',
          role: 'menuitem',
          className: 'asc-menu-item',
          onClick: () => {
            setMenuOpen(false)
            controller.open(sessionId, displayTitle)
          },
        }, h(TrashIcon, { className: 'asc-menu-icon' }), h('span', null, t('menu.delete'))))
    }

    function CleanupOverlay({ t, controller }) {
      const state = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
      const dialogRef = React.useRef(null)
      const cancelRef = React.useRef(null)
      const previousFocus = React.useRef(null)
      const wasOpen = React.useRef(false)
      const titleId = React.useId()
      const descriptionId = React.useId()
      const detailsId = React.useId()
      const phase = state.phase
      const busy = phase === 'deleting'
      const working = phase === 'checking' || busy

      React.useEffect(() => {
        if (state.open && !wasOpen.current) {
          previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          queueMicrotask(() => { if (cancelRef.current) cancelRef.current.focus() })
        } else if (!state.open && wasOpen.current) {
          const target = previousFocus.current
          previousFocus.current = null
          if (target && target.isConnected) target.focus()
        }
        wasOpen.current = state.open
      }, [state.open])

      React.useEffect(() => {
        if (busy && dialogRef.current) dialogRef.current.focus()
      }, [busy])

      React.useEffect(() => {
        if (!state.open) return undefined
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            if (!busy) {
              event.preventDefault()
              event.stopPropagation()
              controller.close()
            }
            return
          }
          if (event.key !== 'Tab' || !dialogRef.current) return
          const focusable = [...dialogRef.current.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
          if (focusable.length === 0) {
            event.preventDefault()
            dialogRef.current.focus()
            return
          }
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => { document.removeEventListener('keydown', onKeyDown, true) }
      }, [state.open, busy, controller])

      if (!state.open && state.toast === null) return null
      const title = state.title.trim() === '' ? t('dialog.untitled') : state.title
      const error = state.error
      const canRetry = error !== null && error.retryable
      const dateText = state.meta && state.meta.resumable !== true ? formatCreated(state.meta.createdAt) : null
      const dialog = state.open
        ? h('div', {
          className: 'asc-overlay',
          onMouseDown: event => { if (event.target === event.currentTarget && !busy) controller.close() },
        }, h('div', {
          ref: dialogRef,
          className: 'asc-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': titleId,
          'aria-describedby': `${descriptionId} ${detailsId}`,
          'aria-busy': busy,
          tabIndex: -1,
        },
        h('div', { className: 'asc-header' },
          h(WarningIcon),
          h('h2', { id: titleId, className: 'asc-title' }, t('dialog.title')),
          h('button', {
            type: 'button', className: 'asc-close', 'aria-label': t('dialog.close'), disabled: busy,
            onClick: () => controller.close(),
          }, h(CloseIcon))),
        h('p', { id: descriptionId, className: 'asc-description' }, t('dialog.description', { title })),
        dateText !== null && h('p', { className: 'asc-meta' }, t('dialog.created', { date: dateText })),
        state.meta && state.meta.resumable === true
          ? h('p', { id: detailsId, className: 'asc-meta' }, t('dialog.resuming'))
          : h('ul', { id: detailsId, className: 'asc-warnings' },
            h('li', null, h('span', { className: 'asc-bullet' }), h('span', null, t('dialog.warningHistory'))),
            h('li', null, h('span', { className: 'asc-bullet' }), h('span', null, t('dialog.warningScope'))),
            h('li', { className: 'asc-danger' }, h('span', { className: 'asc-bullet' }), h('span', null, t('dialog.warningIrreversible')))),
        working && h('p', { className: 'asc-status', role: 'status', 'aria-live': 'polite' },
          h('span', { className: 'asc-spinner', 'aria-hidden': true }), h('span', null, t(busy ? 'dialog.deleting' : 'dialog.checking'))),
        error !== null && h('div', { className: 'asc-error', role: 'alert' },
          h('strong', null, t(state.retryKind === 'preview' ? 'dialog.preflightErrorTitle' : 'dialog.errorTitle')),
          h('span', null, t('errors.' + error.code))),
        h('div', { className: 'asc-footer' },
          h('button', {
            ref: cancelRef, type: 'button', className: 'asc-button', disabled: busy,
            onClick: () => controller.close(),
          }, t(phase === 'error' ? 'dialog.close' : 'dialog.cancel')),
          (phase === 'ready' || (phase === 'error' && canRetry)) && h('button', {
            type: 'button',
            className: phase === 'error' && state.retryKind === 'preview' ? 'asc-button' : 'asc-button asc-danger-button',
            onClick: () => {
              if (state.phase === 'error' && state.retryKind === 'preview') controller.retry()
              else controller.confirm()
            },
          }, t(phase === 'error' ? 'dialog.retry' : 'dialog.delete')))))
        : null

      const toast = state.toast !== null
        ? h('div', { className: 'asc-toast', role: 'status', 'aria-live': 'polite' },
          h(CheckIcon),
          h('span', { className: 'asc-toast-text' }, t('dialog.success', { title: state.toast.title.trim() === '' ? t('dialog.untitled') : state.toast.title })),
          h('button', {
            type: 'button', className: 'asc-toast-close', 'aria-label': t('dialog.toastDismiss'),
            onClick: () => controller.dismissToast(state.toast.id),
          }, h(CloseIcon)))
        : null

      return h(React.Fragment, null, h('style', null, OVERLAY_CSS), dialog, toast)
    }

    return {
      inject: ['slots', 'locale', 'connection'],
      apply(ctx) {
        const controller = createController(ctx.connection.rpc)
        ctx.effect(() => ctx.locale.register(NS, MESSAGES), 'archived-session-cleaner: dictionaries')
        ctx.effect(() => () => controller.dispose(), 'archived-session-cleaner: dialog state')
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.menu.item',
          id: 'archived-session-cleaner.delete',
          order: 700,
          locale: NS,
        }, props => h(DeleteMenuItem, { ...props, controller })))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'archived-session-cleaner.overlay',
          order: 900,
          locale: NS,
        }, props => h(CleanupOverlay, { ...props, controller })))
      },
    }
  },
})
