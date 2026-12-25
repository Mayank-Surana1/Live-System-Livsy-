import { useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageTransition } from './components/PageTransition';
import { ProtectedRoute } from './components/ProtectedRoute';
import { PulseDotField } from './components/PulseDotField';
import { AuthProvider } from './context/AuthContext';
import { CreateSession } from './pages/CreateSession';
import { HostDashboard } from './pages/HostDashboard';
import { JoinSession } from './pages/JoinSession';
import { Landing } from './pages/Landing';
import { Login } from './pages/Login';
import { NotFound } from './pages/NotFound';
import { ParticipantSession } from './pages/ParticipantSession';
import { Register } from './pages/Register';
import { ResultsDashboard } from './pages/ResultsDashboard';
import { SessionManagement } from './pages/SessionManagement';
import { StageDisplay } from './pages/StageDisplay';
import { StudentDashboard } from './pages/StudentDashboard';

export default function App() {
  useEffect(() => {
    const saved = window.localStorage.getItem('livsy_theme');
    if (saved === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <PulseDotField />
        <div className="relative z-[2] min-h-screen">
          <BrowserRouter>
            <PageTransition>
              <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/register/student" element={<Register presetRole="student" />} />
            <Route path="/register/host" element={<Register presetRole="host" />} />
            <Route path="/join" element={<JoinSession />} />
            <Route path="/session/:sessionCode" element={<ParticipantSession />} />

            <Route
              path="/student/dashboard"
              element={
                <ProtectedRoute allowedRole="student">
                  <StudentDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/host/dashboard"
              element={
                <ProtectedRoute allowedRole="host">
                  <HostDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/host/create-session"
              element={
                <ProtectedRoute allowedRole="host">
                  <CreateSession />
                </ProtectedRoute>
              }
            />
            <Route
              path="/host/session/:sessionId"
              element={
                <ProtectedRoute allowedRole="host">
                  <SessionManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/host/session/:sessionId/stage"
              element={
                <ProtectedRoute allowedRole="host">
                  <StageDisplay />
                </ProtectedRoute>
              }
            />
            <Route
              path="/host/results/:sessionId"
              element={
                <ProtectedRoute allowedRole="host">
                  <ResultsDashboard />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<NotFound />} />
            </Routes>
          </PageTransition>
          </BrowserRouter>
        </div>
      </AuthProvider>
    </ErrorBoundary>
  );
}
