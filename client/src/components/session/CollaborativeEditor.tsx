import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Socket } from 'socket.io-client'
import * as Y from 'yjs'
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate } from 'y-protocols/awareness'
import { yCollab } from 'y-codemirror.next'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { oneDark } from '@codemirror/theme-one-dark'
import { BookmarkPlus, Code2, Lock, X } from 'lucide-react'
import type { EditorLanguage, UserRole } from '../../types'
import { sessionsApi } from '../../lib/api'
import { Button } from '../ui/Button'

interface CollaborativeEditorProps {
  sessionId: string
  accessToken: string
  socket: Socket | null
  language: EditorLanguage
  disabled: boolean
  userName: string
  userRole: UserRole
  onLanguageChange: (nextLang: EditorLanguage) => void
  onSnippetSaved?: () => void
}

export function CollaborativeEditor({
  sessionId,
  accessToken,
  socket,
  language,
  disabled,
  userName,
  userRole,
  onLanguageChange,
  onSnippetSaved,
}: CollaborativeEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const ydocRef = useRef<Y.Doc | null>(null)
  const languageCompartment = useRef(new Compartment())
  const readOnlyCompartment = useRef(new Compartment())

  const [showSnippetModal, setShowSnippetModal] = useState(false)
  const [snippetTitle, setSnippetTitle] = useState('')
  const [shareToChat, setShareToChat] = useState(true)
  const [savingSnippet, setSavingSnippet] = useState(false)
  const [snippetError, setSnippetError] = useState<string | null>(null)

  useEffect(() => {
    if (!containerRef.current || !socket) return

    const ydoc = new Y.Doc()
    ydocRef.current = ydoc
    const ytext = ydoc.getText('codemirror')
    const awareness = new Awareness(ydoc)

    const cursorColor = userRole === 'mentor' ? '#818cf8' : '#34d399'
    const cursorLight = userRole === 'mentor' ? 'rgba(129, 140, 248, 0.25)' : 'rgba(52, 211, 153, 0.25)'

    awareness.setLocalStateField('user', {
      name: `${userName} (${userRole})`,
      color: cursorColor,
      colorLight: cursorLight,
    })

    const state = EditorState.create({
      doc: ytext.toString(),
      extensions: [
        basicSetup,
        oneDark,
        languageCompartment.current.of(
          language === 'python' ? python() : javascript({ typescript: true })
        ),
        readOnlyCompartment.current.of([
          EditorState.readOnly.of(disabled),
          EditorView.editable.of(!disabled),
        ]),
        yCollab(ytext, awareness, { undoManager: new Y.UndoManager(ytext) }),
        EditorView.theme({
          '&': { height: '100%', fontSize: '13px' },
          '.cm-scroller': { overflow: 'auto', fontFamily: '"JetBrains Mono", monospace' },
        }),
      ],
    })

    const view = new EditorView({
      state,
      parent: containerRef.current,
    })
    viewRef.current = view

    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return
      socket.emit('yjs:update', { update: Array.from(update) })
    }

    const handleAwarenessUpdate = (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      if (origin === 'remote') return
      const changedClients = added.concat(updated, removed)
      const encoded = encodeAwarenessUpdate(awareness, changedClients)
      socket.emit('yjs:awareness', { update: Array.from(encoded) })
    }

    ydoc.on('update', handleDocUpdate)
    awareness.on('update', handleAwarenessUpdate)

    const onSync = (payload: { update: number[] }) => {
      Y.applyUpdate(ydoc, new Uint8Array(payload.update), 'remote')
    }
    const onRemoteUpdate = (payload: { update: number[] }) => {
      Y.applyUpdate(ydoc, new Uint8Array(payload.update), 'remote')
    }
    const onRemoteAwareness = (payload: { update: number[] }) => {
      applyAwarenessUpdate(awareness, new Uint8Array(payload.update), 'remote')
    }

    socket.on('yjs:sync', onSync)
    socket.on('yjs:update', onRemoteUpdate)
    socket.on('yjs:awareness', onRemoteAwareness)

    return () => {
      socket.off('yjs:sync', onSync)
      socket.off('yjs:update', onRemoteUpdate)
      socket.off('yjs:awareness', onRemoteAwareness)
      ydoc.off('update', handleDocUpdate)
      awareness.off('update', handleAwarenessUpdate)
      awareness.destroy()
      view.destroy()
      ydoc.destroy()
      viewRef.current = null
      ydocRef.current = null
    }
    // Re-initialize editor only when socket or session changes; language/disabled are reconfigured dynamically below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, sessionId, userName, userRole])

  // Dynamically reconfigure language extension
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: languageCompartment.current.reconfigure(
        language === 'python' ? python() : javascript({ typescript: true })
      ),
    })
  }, [language])

  // Dynamically reconfigure read-only state when session ends/expires
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: readOnlyCompartment.current.reconfigure([
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
      ]),
    })
  }, [disabled])

  async function handleSaveSnippet(e: FormEvent) {
    e.preventDefault()
    setSnippetError(null)
    const content = ydocRef.current?.getText('codemirror').toString() ?? ''
    if (!snippetTitle.trim()) {
      setSnippetError('Enter a title for this snippet.')
      return
    }
    if (!content.trim()) {
      setSnippetError('Editor is empty.')
      return
    }

    setSavingSnippet(true)
    try {
      const { snippet } = await sessionsApi.createSnippet(accessToken, sessionId, {
        title: snippetTitle.trim(),
        language,
        content,
      })
      if (shareToChat && socket) {
        socket.emit('snippet:share', { snippetId: snippet.id })
      }
      setSnippetTitle('')
      setShowSnippetModal(false)
      onSnippetSaved?.()
    } catch (err) {
      setSnippetError(err instanceof Error ? err.message : 'Failed to save snippet.')
    } finally {
      setSavingSnippet(false)
    }
  }

  return (
    <section
      aria-label="Collaborative code editor"
      className="flex min-h-[480px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b172a]/85 backdrop-blur-xl shadow-[0_18px_45px_rgba(2,8,20,0.45)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#081324]/90 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Code2 className="h-4 w-4 text-[#2ef2c5]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-100">
            Collaborative Editor
          </span>
          <span className="hidden rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-400 sm:inline">
            Yjs + CodeMirror 6
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="editor-language-select" className="sr-only">
            Programming Language
          </label>
          <select
            id="editor-language-select"
            value={language}
            disabled={disabled}
            onChange={(e) => onLanguageChange(e.target.value as EditorLanguage)}
            className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
          >
            <option value="javascript">JavaScript</option>
            <option value="python">Python</option>
          </select>

          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() => setShowSnippetModal(true)}
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save Snippet
          </Button>

          {disabled && (
            <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-300">
              <Lock className="h-3 w-3" />
              Read-Only
            </span>
          )}
        </div>
      </div>

      {showSnippetModal && (
        <form
          onSubmit={handleSaveSnippet}
          className="border-b border-slate-800 bg-slate-950/90 px-4 py-3 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">
              Save Current Code as Snippet
            </span>
            <button
              type="button"
              onClick={() => setShowSnippetModal(false)}
              className="text-slate-400 hover:text-slate-200 cursor-pointer"
              aria-label="Close snippet form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {snippetError && <p className="text-xs text-rose-400">{snippetError}</p>}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              placeholder="Snippet title (e.g. Binary Search Fix)"
              value={snippetTitle}
              onChange={(e) => setSnippetTitle(e.target.value)}
              className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <label className="flex items-center gap-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={shareToChat}
                onChange={(e) => setShareToChat(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900"
              />
              Share in chat
            </label>
            <Button type="submit" size="sm" loading={savingSnippet}>
              Save
            </Button>
          </div>
        </form>
      )}

      <div ref={containerRef} className="flex-1 overflow-hidden bg-[#282c34]" />
    </section>
  )
}
