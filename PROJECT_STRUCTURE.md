# Livsy Project Guide

This document explains the project's technology stack, the purpose of its main files, and how a request travels through the application.

## What Livsy does

Livsy is a live audience-engagement platform. A host creates a session and shares a joining code or QR code. Participants can join without an account to answer polls, submit or vote on questions, take quizzes, send reactions, and leave feedback. Hosts can moderate activity during the session and review results afterward.

## Technology stack

| Area | Technology | Purpose |
| --- | --- | --- |
| Frontend | React 19, TypeScript | Builds the interactive user interface. |
| Routing | React Router | Maps URLs to landing, host, student, and participant pages. |
| Build and development | Vite | Serves the frontend during development and builds production assets. |
| Styling | Tailwind CSS 4 and `src/index.css` | Utility styling, themes, animations, and print styles. |
| Backend | Node.js, Express, TypeScript | Provides the REST API and serves the app. |
| Real-time updates | WebSockets (`ws`) | Notifies connected clients when session data changes. |
| Database | PostgreSQL, `pg`, Drizzle ORM | Stores accounts, sessions, polls, questions, quiz answers, and feedback. |
| Authentication | Firebase Authentication and Firebase Admin | Google sign-in in the browser and server-side ID-token verification. |
| AI | Google Gemini through `@google/genai` | Generates session insights, groups related questions, and optionally checks moderation flags. |
| QR codes and icons | `qrcode`, `lucide-react` | Creates shareable QR codes and provides interface icons. |

## How a typical session works

1. `index.html` loads the app shell, then `src/main.tsx` mounts React.
2. `src/App.tsx` provides routing, the authentication context, shared visual elements, and role-protected routes.
3. A host signs in with Google. `src/context/AuthContext.tsx` synchronizes the Firebase identity with the backend. Authenticated browser requests use `src/lib/firebase.ts` to send a Firebase ID token.
4. `server.ts` verifies tokens with Firebase Admin, checks permissions, and handles API requests.
5. The backend reads and writes PostgreSQL through `src/db/index.ts`, `src/db/queries.ts`, and the schema in `src/db/schema.ts`.
6. The host creates a session and shares its code or QR code. A participant joins and receives a participant token stored in that browser's `sessionStorage`.
7. Participant actions are sent to the API. After changes are saved, the server broadcasts WebSocket events. `src/hooks/useSessionSocket.ts` receives those events and refreshes the affected view.
8. After the session, the host can review results, export CSV files, and request AI-generated insights.

## Project files

### Root-level files

| File | Purpose |
| --- | --- |
| `README.md` | Setup instructions, requirements, environment variables, and available commands. |
| `package.json` | Dependency list and scripts such as `dev`, `build`, `start`, `db:push`, and `lint`. |
| `bun.lock` | Dependency lockfile. The README's documented installation commands use npm. |
| `.env.example` | Template for local environment variables. Keep actual credentials in a local, untracked environment file. |
| `index.html` | Browser document shell, metadata, fonts, and React mount point. |
| `tsconfig.json` | TypeScript compiler options, JSX configuration, and the `@/` import alias. |
| `vite.config.ts` | Vite plugins, aliases, asset handling, and development-server settings. |
| `server.ts` | Main Express API and WebSocket server; also serves Vite in development and built frontend assets in production. |
| `vercel.json` | Vercel build settings and URL rewrites. |
| `firebase-applet-config.json` | Firebase project configuration used by the browser and Firebase Admin initialization. |
| `metadata.json` | App metadata. Its display name currently says `StagePulse`, while the product is called Livsy elsewhere. |
| `neon.ts` | Neon branch/configuration scaffold. It is not referenced by the app source or package scripts. |
| `PROJECT_STRUCTURE.md` | This guide. |

### `api/`

| File | Purpose |
| --- | --- |
| `api/index.ts` | Vercel-style HTTP entry point that forwards a request to the Express app exported by `server.ts`. |

### `public/`

| Path | Purpose |
| --- | --- |
| `public/assets/aistudio/` | Publicly served image used as the Livsy logo and favicon. |

### `src/` frontend entry points and shared definitions

| File | Purpose |
| --- | --- |
| `src/main.tsx` | Creates the React root, renders `App`, and imports global CSS. |
| `src/App.tsx` | Defines application routes, authentication provider, error boundary, global background, and route transitions. |
| `src/index.css` | Tailwind import, global design tokens, light/dark themes, animations, reduced-motion rules, and print styling. |
| `src/types.ts` | Shared TypeScript types for users, sessions, polls, Q&A, quizzes, reactions, feedback, and results. |

### `src/pages/`

| File | Purpose |
| --- | --- |
| `Landing.tsx` | Public homepage, product overview, and quick join by session code. |
| `Login.tsx` | Google sign-in flow for students and hosts. |
| `Register.tsx` | Role selection, Google sign-up, and profile completion. |
| `JoinSession.tsx` | Joins a session by code, with anonymous or display-name participation. |
| `ParticipantSession.tsx` | Participant's live session interface for polls, Q&A, quizzes, reactions, and feedback. |
| `StudentDashboard.tsx` | Student session history and joining with a student profile. |
| `HostDashboard.tsx` | Host session list, filters, summary counts, and session actions. |
| `CreateSession.tsx` | Creates a host session and configures its participation and moderation options. |
| `SessionManagement.tsx` | Host control center for polls, Q&A, participants, quizzes, live signals, and settings. |
| `StageDisplay.tsx` | Projector-friendly live display for the host's session. |
| `ResultsDashboard.tsx` | Post-session analytics, Gemini insights, and CSV downloads. |
| `NotFound.tsx` | Fallback page for unknown routes. |

### `src/components/`

| File | Purpose |
| --- | --- |
| `Navbar.tsx` | Shared navigation, sign-out, role-aware links, and theme toggle. |
| `ProtectedRoute.tsx` | Requires authentication and, when specified, the correct user role. |
| `ErrorBoundary.tsx` | Catches React rendering errors and presents a recovery screen. |
| `Modal.tsx` | General-purpose modal dialog. |
| `ConfirmModal.tsx` | Confirmation dialog built on top of `Modal`. |
| `PageTransition.tsx` | Adds a transition effect when the route changes. |
| `RevealSection.tsx` | Reveals content when it enters the viewport. |
| `PulseDotField.tsx` | Draws the animated, pointer-reactive background on a canvas. |
| `LivsyLogo.tsx` | Displays the logo image at different sizes. |
| `QrCodeBox.tsx` | Renders a QR code and optionally downloads it as a PNG. |
| `WordCloudBox.tsx` | Displays word-poll responses as a word cloud. |
| `FloatingReactions.tsx` | Reaction buttons, reaction totals, and floating emoji effects. |

### `src/context/`, `src/hooks/`, `src/lib/`, and `src/middleware/`

| File | Purpose |
| --- | --- |
| `src/context/AuthContext.tsx` | Shares Firebase sign-in state and the synchronized backend user profile across the UI. |
| `src/hooks/useSessionSocket.ts` | Connects to `/ws`, authenticates host or participant connections, handles reconnects, and triggers session refreshes. |
| `src/lib/firebase.ts` | Initializes browser Firebase Auth, provides Google sign-in/sign-out, and adds ID tokens to authenticated API requests. |
| `src/lib/firebase-admin.ts` | Initializes Firebase Admin for server-side token verification. |
| `src/lib/shareUrl.ts` | Chooses and saves the public app origin and builds session join URLs for sharing and QR codes. |
| `src/middleware/auth.ts` | Express middleware that verifies a bearer Firebase ID token and attaches the decoded identity to the request. |

### `src/db/`

| File | Purpose |
| --- | --- |
| `src/db/schema.ts` | Defines PostgreSQL tables and relationships for users, sessions, moderators, participants, polls, Q&A, quizzes, reactions, and feedback. |
| `src/db/index.ts` | Loads environment configuration, creates a PostgreSQL connection pool, and exports the Drizzle database instance. |
| `src/db/queries.ts` | Implements reusable database operations and maps database rows into frontend-facing session and result objects. |
| `src/db/drizzle.config.ts` | Configures Drizzle Kit's schema path, PostgreSQL connection, and schema-push behavior. |

### `src/services/`

| File | Purpose |
| --- | --- |
| `src/services/aiInsights.ts` | Calls Gemini for session summaries, topic clusters, and optional context-aware moderation verification. |
| `src/services/moderation.ts` | Normalizes submitted text and checks it against abusive-language patterns before any optional AI verification. |

### `src/assets/`

| Path | Purpose |
| --- | --- |
| `src/assets/images/` | Source image assets, including the landing-page audience image. The Vite build config copies these assets for the production app's root-relative image URL. |

## Main backend responsibilities in `server.ts`

The server is the central API implementation. Its route groups handle:

- **Authentication and profiles:** synchronize Firebase accounts and update profile details.
- **Host and student dashboards:** list sessions, manage session settings, and load joined-session history.
- **Host controls:** create, duplicate, archive, and delete sessions; manage moderators and participants; edit polls, Q&A, and quizzes.
- **Participant actions:** join sessions, load snapshots, vote, submit questions, answer quizzes, send reactions, signal pace, and provide feedback.
- **Reporting and AI:** export attendance/session CSVs, generate AI insights, and group questions by topic.
- **Live updates:** authenticate WebSocket clients, group them into session rooms, and broadcast invalidation events when session data changes.
- **Static app serving:** use Vite middleware during development and serve `dist/` in production.

## Deployment note

The standalone server attaches WebSockets to its own HTTP server at `/ws`. The Vercel adapter in `api/index.ts` forwards HTTP requests to Express, but does not attach that WebSocket server to Vercel's request handler. If deploying on Vercel, verify how `/ws` will be hosted; real-time features may require a WebSocket-capable runtime.

## Suggested reading order

1. `src/App.tsx` to see the routes and application providers.
2. `src/pages/JoinSession.tsx` and `src/pages/ParticipantSession.tsx` to follow participant entry and interaction.
3. `server.ts` to locate the API endpoint handling that interaction.
4. `src/db/queries.ts` and `src/db/schema.ts` to see how the API stores and reads the data.
5. `src/hooks/useSessionSocket.ts` and the WebSocket section of `server.ts` to understand live updates.
