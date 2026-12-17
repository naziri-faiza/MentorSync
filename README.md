# MentorSync — 1-to-1 Live Coding Mentorship Platform

> A private, real-time, time-bound 1-to-1 coding mentorship platform built with React, TypeScript, Express, Socket.IO, Supabase, WebRTC, and CodeMirror 6 + Yjs.

**Repository:** [https://github.com/naziri-faiza/MentorSync](https://github.com/nazir-faiza/MentorSync)

---

## Table of Contents

1. [Introduction of the Project](#1-introduction-of-the-project)
2. [Research and Existing System](#2-research-and-existing-system)
3. [Technology Stack and Reasons for Selection](#3-technology-stack-and-reasons-for-selection)
4. [Introduction to Libraries and Dependencies](#4-introduction-to-libraries-and-dependencies)
5. [System Architecture and Workflow](#5-system-architecture-and-workflow)
6. [Functionalities of MentorSync](#6-functionalities-of-mentorsync)
7. [Application Screenshots](#7-application-screenshots)
8. [Installation and Setup](#8-installation-and-setup)
9. [Testing and Verification](#9-testing-and-verification)
10. [Limitations and Future Enhancements](#10-limitations-and-future-enhancements)
11. [Conclusion](#11-conclusion)
12. [References](#12-references)

---

## 1. Introduction of the Project

**MentorSync** is a full-stack web application built for **private, 1-to-1 live coding mentorship**. It brings together scheduled private sessions, real-time collaborative code editing, peer-to-peer WebRTC video/audio calling, persistent session chat, and shareable code snippets inside a single, secure developer workspace.

The platform enforces a strict **two-role model**:
- **Mentor**: Manages a roster of assigned students, schedules time-bound 1-to-1 sessions (date, start time, duration), generates private invitation links, and leads live coding sessions.
- **Student**: Views assigned sessions, redeems private invitation codes/links within the scheduled window, and collaborates with their mentor in real time.

---

## 2. Research and Existing System

### Existing System & Limitations
In typical online coding mentorship setups, mentors and students rely on a fragmented combination of tools—such as Zoom or Google Meet for video, Discord or Slack for chat, Google Calendar for scheduling, and screen-sharing or public code sandboxes for code walkthroughs. Research into these existing workflows highlights four key gaps:
1. **Fragmented Context**: Code snippets, chat explanations, and session records are scattered across separate applications and lost when a call ends.
2. **Weak Session Privacy**: Standard meeting links can often be forwarded to uninvited third parties, lacking strict 1-to-1 participant binding.
3. **No Server-Enforced Time Bounds**: Generic call rooms remain open indefinitely without an authoritative server countdown or automatic lock upon expiration.
4. **Screen-Sharing Friction**: Screen sharing compresses text, introduces latency, and prevents simultaneous cursor-aware pair programming.

### Proposed Solution
MentorSync addresses these gaps by combining:
- **1-to-N Mentor-Student Roster & 1-to-1 Session Isolation**: `public.mentor_students` links a mentor to their assigned students, while `public.sessions` and Socket.IO room guards restrict every session to **exactly one mentor and one student**.
- **Server-Authoritative Access & Timing**: All JWT validation, role checks, scheduling windows, and room expiration timers run on the Express/Socket.IO backend and PostgreSQL Row Level Security (RLS).
- **CRDT-Based Live Collaboration**: CodeMirror 6 paired with Yjs provides low-latency, conflict-free editing with live remote cursor and selection awareness.

---

## 3. Technology Stack and Reasons for Selection

| Layer | Technology | Reason for Selection |
| :--- | :--- | :--- |
| **Frontend** | **React 19 + TypeScript + Vite** | Fast HMR development, modular UI architecture, and compile-time type safety across components, API calls, and socket events. |
| **Styling** | **Tailwind CSS v4** | Rapid, consistent styling for a dark Deep Ocean + Aurora Teal glassmorphic developer workspace. |
| **Routing** | **React Router v7** | Clean client-side navigation with `ProtectedRoute` and `PublicOnlyRoute` guards. |
| **Backend** | **Node.js + Express 5 + TypeScript** | Predictable REST API layer for student assignment, time-bound scheduling, invite token generation, and ICE server configuration. |
| **Real-Time** | **Socket.IO** | Bi-directional WebSocket communication (with fallback) for Yjs sync, awareness cursors, WebRTC signaling, persistent chat, and authoritative system messages. |
| **Auth & DB** | **Supabase Auth + PostgreSQL + RLS** | Managed JWT authentication paired with relational tables, triggers (`handle_new_user`, `protect_profile_role`), and Row Level Security. |
| **Code Editor** | **CodeMirror 6 + Yjs** | High-performance extensible editor paired with CRDTs for conflict-free synchronization and reconnect recovery. |
| **Video/Audio** | **WebRTC** | Low-latency peer-to-peer media streaming using STUN and optional environment-configured TURN relays. |

---

## 4. Introduction to Libraries and Dependencies

### Frontend Dependencies (`client/package.json`)
| Package | Purpose |
| :--- | :--- |
| `react`, `react-dom` | Core UI rendering library. |
| `react-router-dom` | Client-side routing (`/login`, `/register`, `/dashboard`, `/session/:sessionId`). |
| `@supabase/supabase-js` | Browser authentication, session persistence, and profile queries. |
| `socket.io-client` | Authenticated WebSocket client for Yjs sync, chat, snippets, and WebRTC signaling. |
| `codemirror`, `@codemirror/state`, `@codemirror/view`, `@codemirror/language` | CodeMirror 6 editor core, dynamic language/read-only compartments, and DOM view. |
| `@codemirror/lang-javascript`, `@codemirror/lang-python` | Syntax highlighting for JavaScript/TypeScript and Python. |
| `@codemirror/theme-one-dark` | Dark editor syntax theme. |
| `yjs`, `y-protocols`, `lib0`, `y-codemirror.next` | Yjs CRDT document sync, cursor/selection awareness protocol, and CodeMirror 6 binding. |
| `lucide-react` | Vector icon library for dashboards, editor toolbar, chat, and video controls. |
| `@tailwindcss/vite`, `tailwindcss` | Tailwind CSS v4 Vite integration. |

### Backend Dependencies (`server/package.json`)
| Package | Purpose |
| :--- | :--- |
| `express` | REST API server (`/api/health`, `/api/students`, `/api/sessions`). |
| `socket.io` | Real-time room server, JWT handshake middleware, Yjs relay, chat, and WebRTC signaling. |
| `@supabase/supabase-js` | Server-side JWT verification and privileged database queries via `service_role`. |
| `yjs`, `y-protocols`, `lib0` | Server-side `Y.Doc` maintenance, snapshot hydration, and reconnect resync. |
| `cors` | Cross-origin resource sharing configuration for the frontend origin. |
| `dotenv` | Loads environment configuration (`PORT`, `SUPABASE_*`, `STUN_URL`, `TURN_*`). |
| `tsx`, `typescript` | TypeScript development runner and production compiler. |

---

## 5. System Architecture and Workflow

```text
+---------------------------+          HTTPS + Bearer JWT          +---------------------------+
|   React + Vite Client     | -----------------------------------> |  Express 5 + TypeScript   |
|  - Supabase Auth          |                                      |  - requireAuth Middleware |
|  - CodeMirror 6 + Yjs     | <----------------------------------- |  - /api/students          |
|  - WebRTC PeerConnection  |        Socket.IO (JWT Auth)          |  - /api/sessions          |
|  - Chat & Snippet UI      | <==================================> |  - Socket.IO Room Manager |
+---------------------------+     Yjs / Awareness / Chat / SDP     +-------------+-------------+
        |                                                                        |
        | P2P Media (STUN / TURN)                                                | Service Role
        v                                                                        v
+---------------------------+                                      +---------------------------+
|   Authorized Peer (1:1)   |                                      |  Supabase PostgreSQL+RLS  |
+---------------------------+                                      |  profiles, mentor_students|
                                                                   |  sessions, code_snippets, |
                                                                   |  session_messages         |
                                                                   +---------------------------+
```

### Workflow
1. **Authentication**: Users sign up as `mentor` or `student`. A database trigger creates their `profiles` row, and `protect_profile_role` blocks role changes.
2. **Student Assignment**: A mentor assigns registered students by email (`mentor_students`).
3. **Scheduling**: The mentor schedules a session with an assigned student (date, start time, duration) and receives a private `invite_token`.
4. **Authorized Entry**: Both participants enter `/session/:sessionId`. The server verifies membership, scheduled window, and 1-to-1 room capacity (max 2 participants).
5. **Live Collaboration & Expiry**: Participants collaborate in CodeMirror 6 + Yjs, switch between JavaScript and Python, talk over WebRTC, and exchange persistent chat/snippets until the server timer ends the session.

---

## 6. Functionalities of MentorSync

1. **Role-Based Auth & Protected Routes**: Separate `mentor` and `student` workflows with immutable roles and JWT verification on REST and Socket.IO.
2. **Mentor-Student Roster Management**: Mentors can assign multiple registered students by email and remove assignments.
3. **Time-Bound Session Scheduling**: Date, start time, and duration (`15–240` min) validated server-side with unique cryptographic invitation tokens.
4. **Private 1-to-1 Access Control**: Rejects unrelated users, unredeemed/mismatched invites, early/expired sessions, and any 3rd participant attempting to enter an active room.
5. **Live Countdown & Server-Side Expiry**: Real-time countdown synchronized to `serverTime`; upon expiry, the server locks editing, closes WebRTC/chat, persists the final code snapshot, and logs an authoritative expiration event.
6. **Real-Time Collaborative Editor**: CodeMirror 6 + Yjs document synchronization, live remote cursors/selections, reconnect recovery, and debounced PostgreSQL snapshot persistence.
7. **Programming Language Selection**: Toolbar selector supporting **JavaScript** and **Python**, synchronized across both participants and persisted in `sessions.language`.
8. **1-to-1 WebRTC Video Calling**: Audio/video streaming over Socket.IO signaling with mic mute/unmute, camera on/off, connection/reconnection states, and STUN/TURN support.
9. **Persistent Chat, Code Snippets & Authoritative System Messages**: Real-time chat persisted in `session_messages`, saved/shared `code_snippets`, and server-generated system events (`joined`, `left`, `language_changed`, `ended`, `expired`).

---

## 7. Application Screenshots

> Place captured screenshots in `docs/screenshots/` using the filenames below.

### 1. Login & Registration (`/login`, `/register`)
![Login and Registration](docs/screenshots/auth-login-register.png)

### 2. Mentor Dashboard (`/dashboard`)
![Mentor Dashboard](docs/screenshots/mentor-dashboard.png)

### 3. Student Dashboard (`/dashboard`)
![Student Dashboard](docs/screenshots/student-dashboard.png)

### 4. Live 1-to-1 Session Workspace (`/session/:sessionId`)
![Live Session Workspace](docs/screenshots/session-workspace.png)

---

## 8. Installation and Setup

### Prerequisites
- Node.js 18+ and npm
- A Supabase project

### Step 1: Database Setup
1. Open your **Supabase Dashboard → SQL Editor**.
2. Paste and execute the full contents of [supabase/schema.sql](supabase/schema.sql).

### Step 2: Environment Variables
Create `client/.env` from `client/.env.example`:
```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
VITE_API_URL=http://localhost:5000
```

Create `server/.env` from `server/.env.example`:
```env
PORT=5000
CLIENT_ORIGIN=http://localhost:5173
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
STUN_URL=stun:stun.l.google.com:19302
TURN_URL=
TURN_USERNAME=
TURN_CREDENTIAL=
```

### Step 3: Install & Run (PowerShell)
```powershell
# Install dependencies
cd server; npm install
cd ../client; npm install

# Terminal 1 — Start Backend (http://localhost:5000)
cd server; npm run dev

# Terminal 2 — Start Frontend (http://localhost:5173)
cd client; npm run dev
```

---

## 9. Testing and Verification

- **Production Builds**:
  ```powershell
  npm run build
  ```
  Verified `server` (`tsc`) and `client` (`tsc -b && vite build`) compile with zero errors.
- **Linter**:
  ```powershell
  npm --prefix client run lint
  ```
  Verified `oxlint` completes with `0` errors.
- **Server Time-Bound Logic Verification**:
  Verified `computeScheduledEnd` and `evaluateSessionWindow` against active, not-yet-started, expired, and ended session windows.
- **Manual Two-User E2E Flow**:
  1. Register a Mentor account and a Student account.
  2. As Mentor, assign the Student by email and schedule a session.
  3. Open `/session/:sessionId` in two browser profiles (Mentor + Student) to verify Yjs collaborative editing, cursor awareness, JavaScript/Python switching, WebRTC video/audio, chat/snippets, and countdown expiration.

---

## 10. Limitations and Future Enhancements

### Current Limitations
- **No Server-Side Code Execution**: By security design, user code is edited and shared but not executed on the application server.
- **In-Memory Active Yjs Room State**: Active `Y.Doc` buffers live in server memory while a session is active and are flushed to `sessions.code_snapshot` periodically and on close.
- **TURN Relay Optional**: Cross-network WebRTC behind symmetric NAT/firewalls requires configuring `TURN_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` in `server/.env`.

### Future Enhancements
- Sandboxed browser-side WebAssembly (e.g., Pyodide / WebContainer) code execution.
- Session recording / replay timeline of code snapshots.
- Automated email/calendar notifications for scheduled sessions.

---

## 11. Conclusion

**MentorSync** delivers a focused, security-first 1-to-1 live coding mentorship platform. By combining **React + TypeScript**, **Express + Socket.IO**, **CodeMirror 6 + Yjs**, **WebRTC**, and **Supabase PostgreSQL with RLS**, it eliminates tool fragmentation while enforcing strict participant authorization, server-controlled time limits, and persistent session records.

---

## 12. References

- [React Documentation](https://react.dev/)
- [TypeScript Documentation](https://www.typescriptlang.org/docs/)
- [Tailwind CSS Documentation](https://tailwindcss.com/docs)
- [Express Documentation](https://expressjs.com/)
- [Socket.IO Documentation](https://socket.io/docs/v4/)
- [Supabase Auth & Row Level Security](https://supabase.com/docs)
- [CodeMirror 6 Reference](https://codemirror.net/docs/)
- [Yjs CRDT Documentation](https://docs.yjs.dev/)
- [WebRTC API — MDN Web Docs](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API)
