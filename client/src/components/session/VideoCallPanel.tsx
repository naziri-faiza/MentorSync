import { useCallback, useEffect, useRef, useState } from 'react'
import type { Socket } from 'socket.io-client'
import {
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Video,
  VideoOff,
} from 'lucide-react'
import { sessionsApi } from '../../lib/api'
import type { UserRole } from '../../types'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'

interface VideoCallPanelProps {
  sessionId: string
  accessToken: string
  socket: Socket | null
  userRole: UserRole
  peerPresent: boolean
  disabled: boolean
}

type CallStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error'

export function VideoCallPanel({
  sessionId,
  accessToken,
  socket,
  userRole,
  peerPresent,
  disabled,
}: VideoCallPanelProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null)
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null)
  const pcRef = useRef<RTCPeerConnection | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)

  const [inCall, setInCall] = useState(false)
  const [callStatus, setCallStatus] = useState<CallStatus>('idle')
  const [micEnabled, setMicEnabled] = useState(true)
  const [camEnabled, setCamEnabled] = useState(true)
  const [mediaError, setMediaError] = useState<string | null>(null)

  const cleanupCall = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null
      pcRef.current.ontrack = null
      pcRef.current.onconnectionstatechange = null
      pcRef.current.close()
      pcRef.current = null
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop())
      localStreamRef.current = null
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null
    setInCall(false)
    setCallStatus('idle')
  }, [])

  const createPeerConnection = useCallback(async (): Promise<RTCPeerConnection> => {
    if (pcRef.current) return pcRef.current

    const { iceServers } = await sessionsApi.getIceServers(accessToken, sessionId)
    const pc = new RTCPeerConnection({ iceServers })

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!)
      })
    }

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams
      if (remoteVideoRef.current && remoteStream) {
        remoteVideoRef.current.srcObject = remoteStream
      }
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && socket) {
        socket.emit('webrtc:ice-candidate', { candidate: event.candidate })
      }
    }

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState
      if (state === 'connected') {
        setCallStatus('connected')
      } else if (state === 'connecting') {
        setCallStatus('connecting')
      } else if (state === 'disconnected') {
        setCallStatus('reconnecting')
      } else if (state === 'failed') {
        setCallStatus('reconnecting')
        pc.restartIce()
      } else if (state === 'closed') {
        setCallStatus('idle')
      }
    }

    pcRef.current = pc
    return pc
  }, [accessToken, sessionId, socket])

  const startCall = useCallback(async () => {
    if (disabled || !socket) return
    setMediaError(null)
    setCallStatus('connecting')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      })
      localStreamRef.current = stream
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream
      }
      setMicEnabled(true)
      setCamEnabled(true)
      setInCall(true)

      const pc = await createPeerConnection()
      if (userRole === 'mentor' && peerPresent) {
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        socket.emit('webrtc:offer', { sdp: pc.localDescription })
      }
    } catch (err) {
      setCallStatus('error')
      setMediaError(
        err instanceof Error
          ? err.message
          : 'Unable to access camera/microphone.'
      )
      cleanupCall()
    }
  }, [cleanupCall, createPeerConnection, disabled, peerPresent, socket, userRole])

  // Socket.IO WebRTC signaling listeners
  useEffect(() => {
    if (!socket) return

    const onOffer = async (payload: { sdp: RTCSessionDescriptionInit }) => {
      if (disabled) return
      try {
        const pc = await createPeerConnection()
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp))
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        socket.emit('webrtc:answer', { sdp: pc.localDescription })
        setCallStatus('connecting')
      } catch {
        setCallStatus('error')
      }
    }

    const onAnswer = async (payload: { sdp: RTCSessionDescriptionInit }) => {
      const pc = pcRef.current
      if (!pc) return
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp))
      } catch {
        setCallStatus('error')
      }
    }

    const onIceCandidate = async (payload: { candidate: RTCIceCandidateInit }) => {
      const pc = pcRef.current
      if (!pc || !payload.candidate) return
      try {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate))
      } catch {
        // Ignore stale ICE candidate
      }
    }

    const onPeerJoined = async () => {
      if (inCall && userRole === 'mentor' && pcRef.current) {
        try {
          const offer = await pcRef.current.createOffer({ iceRestart: true })
          await pcRef.current.setLocalDescription(offer)
          socket.emit('webrtc:offer', { sdp: pcRef.current.localDescription })
        } catch {
          // Ignore negotiation error
        }
      }
    }

    const onPeerLeft = () => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = null
      }
      if (inCall) {
        setCallStatus('reconnecting')
      }
    }

    socket.on('webrtc:offer', onOffer)
    socket.on('webrtc:answer', onAnswer)
    socket.on('webrtc:ice-candidate', onIceCandidate)
    socket.on('peer:joined', onPeerJoined)
    socket.on('peer:left', onPeerLeft)

    return () => {
      socket.off('webrtc:offer', onOffer)
      socket.off('webrtc:answer', onAnswer)
      socket.off('webrtc:ice-candidate', onIceCandidate)
      socket.off('peer:joined', onPeerJoined)
      socket.off('peer:left', onPeerLeft)
    }
  }, [createPeerConnection, disabled, inCall, socket, userRole])

  // Stop media when session ends/expires or component unmounts
  useEffect(() => {
    if (disabled && inCall) {
      cleanupCall()
    }
  }, [cleanupCall, disabled, inCall])

  useEffect(() => {
    return () => cleanupCall()
  }, [cleanupCall])

  function toggleMic() {
    const stream = localStreamRef.current
    if (!stream) return
    const next = !micEnabled
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next
    })
    setMicEnabled(next)
  }

  function toggleCamera() {
    const stream = localStreamRef.current
    if (!stream) return
    const next = !camEnabled
    stream.getVideoTracks().forEach((t) => {
      t.enabled = next
    })
    setCamEnabled(next)
  }

  const badgeTone =
    callStatus === 'connected'
      ? 'emerald'
      : callStatus === 'connecting' || callStatus === 'reconnecting'
        ? 'amber'
        : callStatus === 'error'
          ? 'rose'
          : 'neutral'

  return (
    <section
      aria-label="Video call panel"
      className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b172a]/85 backdrop-blur-xl shadow-[0_18px_45px_rgba(2,8,20,0.45)]"
    >
      <div className="flex items-center justify-between border-b border-white/10 bg-[#081324]/90 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Video className="h-4 w-4 text-[#2ef2c5]" />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-100">
            1-to-1 Video Call
          </span>
        </div>
        <Badge tone={badgeTone}>{callStatus}</Badge>
      </div>

      {mediaError && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
          {mediaError}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 p-3">
        <div className="relative aspect-video overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="h-full w-full object-cover"
          />
          <span className="absolute bottom-1.5 left-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] text-slate-300">
            You ({userRole})
          </span>
        </div>

        <div className="relative aspect-video overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="h-full w-full object-cover"
          />
          <span className="absolute bottom-1.5 left-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] text-slate-300">
            {peerPresent ? 'Peer connected' : 'Waiting for peer'}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 border-t border-slate-800/80 bg-slate-900/40 px-3 py-2.5">
        {!inCall ? (
          <Button
            size="sm"
            disabled={disabled || !socket}
            onClick={() => void startCall()}
          >
            <PhoneCall className="h-3.5 w-3.5" />
            Join Call
          </Button>
        ) : (
          <>
            <Button variant="secondary" size="sm" onClick={toggleMic}>
              {micEnabled ? (
                <Mic className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <MicOff className="h-3.5 w-3.5 text-rose-400" />
              )}
              {micEnabled ? 'Mute' : 'Unmute'}
            </Button>
            <Button variant="secondary" size="sm" onClick={toggleCamera}>
              {camEnabled ? (
                <Video className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <VideoOff className="h-3.5 w-3.5 text-rose-400" />
              )}
              {camEnabled ? 'Cam Off' : 'Cam On'}
            </Button>
            <Button variant="danger" size="sm" onClick={cleanupCall}>
              <PhoneOff className="h-3.5 w-3.5" />
              Leave Call
            </Button>
          </>
        )}
      </div>
    </section>
  )
}
