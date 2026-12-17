import type { NextFunction, Request, Response } from 'express'
import type { Socket } from 'socket.io'
import { supabaseAdmin } from '../lib/supabase'

export type UserRole = 'mentor' | 'student'

export interface AuthenticatedUser {
  userId: string
  email: string
  fullName: string
  role: UserRole
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedUser
    }
  }
}

export async function verifySupabaseToken(token: string): Promise<AuthenticatedUser> {
  if (!supabaseAdmin) {
    throw new Error('SUPABASE_NOT_CONFIGURED')
  }

  const {
    data: { user },
    error: authError,
  } = await supabaseAdmin.auth.getUser(token)

  if (authError || !user) {
    throw new Error('INVALID_TOKEN')
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, email, role')
    .eq('id', user.id)
    .single()

  if (profileError) {
    if (profileError.code === 'PGRST116') {
      throw new Error('PROFILE_NOT_FOUND')
    }
    console.error('[auth] Failed to query profile:', profileError.code, profileError.message)
    throw new Error('PROFILE_LOOKUP_FAILED')
  }

  if (!profile) {
    throw new Error('PROFILE_NOT_FOUND')
  }

  if (profile.role !== 'mentor' && profile.role !== 'student') {
    throw new Error('INVALID_ROLE')
  }

  return {
    userId: profile.id as string,
    email: profile.email as string,
    fullName: profile.full_name as string,
    role: profile.role as UserRole,
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!supabaseAdmin) {
    res.status(503).json({
      error: 'Supabase is not configured on the server. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in server/.env.',
    })
    return
  }

  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header.' })
    return
  }

  const token = header.slice('Bearer '.length).trim()
  if (!token) {
    res.status(401).json({ error: 'Missing access token.' })
    return
  }

  try {
    req.auth = await verifySupabaseToken(token)
    next()
  } catch (err) {
    const code = err instanceof Error ? err.message : 'INVALID_TOKEN'
    if (code === 'PROFILE_NOT_FOUND') {
      res.status(403).json({ error: 'User profile not found. Complete database setup.' })
      return
    }
    if (code === 'PROFILE_LOOKUP_FAILED') {
      res.status(500).json({ error: 'Failed to load user profile from database.' })
      return
    }
    res.status(401).json({ error: 'Invalid or expired authentication token.' })
  }
}

export async function socketAuthMiddleware(
  socket: Socket,
  next: (err?: Error) => void
): Promise<void> {
  if (!supabaseAdmin) {
    next(new Error('Server authentication is not configured.'))
    return
  }

  const token =
    typeof socket.handshake.auth?.token === 'string'
      ? socket.handshake.auth.token.trim()
      : ''

  if (!token) {
    next(new Error('Authentication token required for Socket.IO connection.'))
    return
  }

  try {
    const user = await verifySupabaseToken(token)
    socket.data.user = user
    next()
  } catch {
    next(new Error('Invalid or expired authentication token.'))
  }
}
