// client/src/App.jsx
import { Routes, Route, Navigate } from 'react-router-dom';
import DemoBanner from './components/DemoBanner';
import Layout from './components/Layout';
import Login from './pages/Login';
import Register from './pages/Register';

import Landing from './pages/Landing';
















import ProtectedRoute from './components/ProtectedRoute';
import { lazy, Suspense } from 'react';

// Route-level code splitting: heavy pages (editor, PDF export, CodeMirror,
// jsPDF) only load when actually visited — first paint drops dramatically.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const History = lazy(() => import('./pages/History'));
const SessionRun = lazy(() => import('./pages/SessionRun'));
const WorkshopWorkspace = lazy(() => import('./pages/WorkshopWorkspace'));
const Workshops = lazy(() => import('./pages/Workshops'));
const Students = lazy(() => import('./pages/Students'));
const Questions = lazy(() => import('./pages/Questions'));
const StudentDashboard = lazy(() => import('./pages/StudentDashboard'));
const DeclareMajor = lazy(() => import('./pages/DeclareMajor'));
const StudentReportsPage = lazy(() => import('./pages/StudentReportsPage'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const AIPractice = lazy(() => import('./pages/AIPractice'));
const AdminPanel = lazy(() => import('./pages/AdminPanel'));
const AdminLogin = lazy(() => import('./pages/AdminLogin'));
const Calendar = lazy(() => import('./pages/Calendar'));
const Profile = lazy(() => import('./pages/Profile'));
const Announcements = lazy(() => import('./pages/Announcements'));
const SmartMicRemote = lazy(() => import('./pages/SmartMicRemote'));

const LazyFallback = (
    <div className="loading-container">
        <div className="loader"></div>
    </div>
);


import { ToastProvider } from './context/ToastContext';
import { ConfirmProvider } from './context/ConfirmContext';
import { useAuth } from './hooks/useAuth';

function MentorRoute({ children }) {
  const { user, accessToken, loading } = useAuth();
  
  if (loading) {
    return (
        <div className="loading-container">
            <div className="loader"></div>
            <p>Authenticating...</p>
        </div>
    );
  }

  if (!user) return <Navigate to="/login" />;
  if (user.role === 'student') return <Navigate to="/student-dashboard" />;
  if (!user.major || user.major === 'Undeclared') return <Navigate to="/declare-major" />;
  return children;
}

function HomeRoute() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
        <div className="loading-container">
            <div className="loader"></div>
            <p>Authenticating...</p>
        </div>
    );
  }

  if (!user) return <Landing />;
  if (user.role === 'student') return <Navigate to="/student-dashboard" />;
  if (!user.major || user.major === 'Undeclared') return <Navigate to="/declare-major" />;
  return <Dashboard />;
}

export default function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <Layout>
          <DemoBanner />
          <Suspense fallback={LazyFallback}>
        <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            
            <Route path="/" element={<HomeRoute />} />
            
            <Route path="/session/:id" element={
              <ProtectedRoute>
                <SessionRun />
              </ProtectedRoute>
            } />
            
            <Route path="/workshops" element={
              <ProtectedRoute>
                <Workshops />
              </ProtectedRoute>
            } />
            
            <Route path="/workshop/:id" element={
              <ProtectedRoute>
                <WorkshopWorkspace />
              </ProtectedRoute>
            } />
            
            <Route path="/students" element={
              <MentorRoute>
                <Students />
              </MentorRoute>
            } />
            
            <Route path="/questions" element={
              <MentorRoute>
                <Questions />
              </MentorRoute>
            } />

            <Route path="/smart-mic" element={
              <MentorRoute>
                <SmartMicRemote />
              </MentorRoute>
            } />
            
            <Route path="/leaderboard" element={
              <ProtectedRoute>
                <Leaderboard />
              </ProtectedRoute>
            } />
            
            <Route path="/history" element={
              <MentorRoute>
                <History />
              </MentorRoute>
            } />
            
            <Route path="/calendar" element={
              <ProtectedRoute>
                <Calendar />
              </ProtectedRoute>
            } />
            
            <Route path="/admin" element={<AdminPanel />} />
            <Route path="/admin-login" element={<AdminLogin />} />
            
            <Route path="/practice" element={
              <ProtectedRoute>
                <AIPractice />
              </ProtectedRoute>
            } />
            
            <Route path="/student-dashboard" element={
              <ProtectedRoute>
                <StudentDashboard />
              </ProtectedRoute>
            } />
            
            <Route path="/declare-major" element={
              <ProtectedRoute>
                <DeclareMajor />
              </ProtectedRoute>
            } />
            
            <Route path="/student-reports" element={
              <ProtectedRoute>
                <StudentReportsPage />
              </ProtectedRoute>
            } />
            
            <Route path="/profile" element={
              <ProtectedRoute>
                <Profile />
              </ProtectedRoute>
            } />
            
            <Route path="/announcements" element={
              <ProtectedRoute>
                <Announcements />
              </ProtectedRoute>
            } />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        </Layout>
      </ConfirmProvider>
    </ToastProvider>
  );
}

