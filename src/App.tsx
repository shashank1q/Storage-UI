import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { useAuth } from './context/auth-context'
import { DriveProvider } from './context/DriveContext'
import { AuthScreen } from './components/auth/AuthScreen'
import { Dashboard } from './components/drive/Dashboard'
import { SettingsPage } from './components/settings/SettingsPage'
import { HelpPage } from './components/help/HelpPage'
import { Spinner } from './components/common/Spinner'

function Protected({ children }: { children: React.ReactNode }) {
  const { ready, unlocked } = useAuth()
  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }
  if (!unlocked) return <Navigate to="/auth" replace />
  return <>{children}</>
}

function AuthRoute() {
  const { ready, unlocked } = useAuth()
  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }
  if (unlocked) return <Navigate to="/" replace />
  return <AuthScreen />
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/auth" element={<AuthRoute />} />
        <Route path="/help" element={<HelpPage />} />
        <Route
          path="/"
          element={
            <Protected>
              <DriveProvider>
                <Dashboard />
              </DriveProvider>
            </Protected>
          }
        />
        <Route
          path="/settings"
          element={
            <Protected>
              <SettingsPage />
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  )
}
