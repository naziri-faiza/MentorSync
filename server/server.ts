import express from 'express'
import cors from 'cors'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import dotenv from 'dotenv'
import { isSupabaseConfigured } from './src/lib/supabase'
import { socketAuthMiddleware } from './src/middleware/auth'
import sessionsRouter from './src/routes/sessions'
import studentsRouter from './src/routes/students'
import { registerSessionHandlers } from './src/socket/sessionManager'

dotenv.config()

const app = express()
const httpServer = createServer(app)

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173'

app.use(
  cors({
    origin: CLIENT_ORIGIN,
    credentials: true,
  })
)
app.use(express.json())

const io = new Server(httpServer, {
  cors: {
    origin: CLIENT_ORIGIN,
    credentials: true,
  },
})

io.use((socket, next) => {
  void socketAuthMiddleware(socket, next)
})

app.get('/', (_req, res) => {
  res.json({ message: 'Mentorship Platform API is running!' })
})

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'mentorship-platform-api',
    supabaseConfigured: isSupabaseConfigured,
    timestamp: new Date().toISOString(),
  })
})

app.use('/api/students', studentsRouter)
app.use('/api/sessions', sessionsRouter)

registerSessionHandlers(io)

const PORT = Number(process.env.PORT) || 5000

httpServer.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`)
})
