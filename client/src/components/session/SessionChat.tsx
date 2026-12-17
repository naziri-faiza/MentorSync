import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Socket } from 'socket.io-client'
import { Check, Code2, Copy, MessageSquare, Send } from 'lucide-react'
import type { SessionMessage } from '../../types'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'

interface SessionChatProps {
  socket: Socket | null
  messages: SessionMessage[]
  currentUserId: string
  disabled: boolean
}

export function SessionChat({
  socket,
  messages,
  currentUserId,
  disabled,
}: SessionChatProps) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  function handleSend(e: FormEvent) {
    e.preventDefault()
    if (!socket || disabled) return
    const trimmed = text.trim()
    if (!trimmed) return

    setSending(true)
    socket.emit('chat:send', { content: trimmed }, (ack?: { ok: boolean }) => {
      setSending(false)
      if (ack?.ok) {
        setText('')
      }
    })
  }

  async function handleCopySnippet(id: string, content: string) {
    try {
      await navigator.clipboard.writeText(content)
      setCopiedId(id)
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000)
    } catch {
      // Clipboard blocked
    }
  }

  return (
    <section
      aria-label="Session chat panel"
      className="flex h-[340px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b172a]/85 backdrop-blur-xl shadow-[0_18px_45px_rgba(2,8,20,0.45)]"
    >
      <div className="flex items-center justify-between border-b border-white/10 bg-[#081324]/90 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#9a8cff]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-100">
            Session Chat
          </span>
        </div>
        <span className="text-[11px] text-slate-400">{messages.length} messages</span>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <MessageSquare className="mb-1.5 h-5 w-5 text-slate-600" />
            <p className="text-xs text-slate-400">
              No messages yet. Say hello or share a code snippet!
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.message_type === 'system') {
              return (
                <div key={msg.id} className="flex justify-center py-0.5">
                  <span className="rounded-full border border-slate-800 bg-slate-950/90 px-3 py-1 text-[11px] text-slate-400">
                    {msg.content}
                  </span>
                </div>
              )
            }

            const isOwn = msg.sender_id === currentUserId

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                <div className="mb-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                  <span className="font-medium text-slate-300">
                    {msg.sender?.full_name ?? 'Participant'}
                  </span>
                  {msg.sender?.role && (
                    <Badge tone={msg.sender.role === 'mentor' ? 'indigo' : 'emerald'}>
                      {msg.sender.role}
                    </Badge>
                  )}
                  <span>
                    {new Date(msg.created_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {msg.message_type === 'snippet' && msg.snippet ? (
                  <div className="w-full max-w-[92%] overflow-hidden rounded-lg border border-indigo-500/30 bg-slate-950">
                    <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <Code2 className="h-3.5 w-3.5 text-indigo-400" />
                        <span className="text-xs font-medium text-slate-200">
                          {msg.snippet.title}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                          {msg.snippet.language}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopySnippet(msg.snippet!.id, msg.snippet!.content)
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        {copiedId === msg.snippet.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="max-h-40 overflow-auto p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                      {msg.snippet.content}
                    </pre>
                  </div>
                ) : (
                  <div
                    className={`max-w-[85%] rounded-lg px-3 py-2 text-xs leading-relaxed ${
                      isOwn
                        ? 'bg-indigo-600 text-white'
                        : 'border border-slate-800 bg-slate-950 text-slate-200'
                    }`}
                  >
                    {msg.content}
                  </div>
                )}
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSend}
        className="flex items-center gap-2 border-t border-slate-800/80 bg-slate-900/40 p-2.5"
      >
        <input
          type="text"
          disabled={disabled || !socket}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            disabled ? 'Session ended — chat is read-only' : 'Type a message...'
          }
          className="flex-1 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
        />
        <Button
          type="submit"
          size="sm"
          disabled={disabled || !socket || !text.trim()}
          loading={sending}
          aria-label="Send message"
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </section>
  )
}
