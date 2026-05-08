import { AuthProvider, useAuth } from './context/AuthContext';
import { Login } from './components/auth/Login';
import AppContent from './AppContent';

function AppLayout() {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <AppContent /> : <Login />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppLayout />
    </AuthProvider>
  );
}
