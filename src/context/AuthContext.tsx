import { createContext, useContext, useState, useEffect, ReactNode } from 'react';

interface User {
  email: string;
  role: 'ADMIN' | 'FARMER';
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (token: string, role: 'ADMIN' | 'FARMER', email: string) => void;
  logout: () => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(localStorage.getItem('ghost_token'));
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    if (token) {
      // In a real app, we would decode the JWT or verify with the server
      const storedRole = localStorage.getItem('ghost_role') as 'ADMIN' | 'FARMER';
      const storedEmail = localStorage.getItem('ghost_email');
      if (storedRole && storedEmail) {
        setUser({ email: storedEmail, role: storedRole });
      }
    }
  }, [token]);

  const login = (newToken: string, role: 'ADMIN' | 'FARMER', email: string) => {
    localStorage.setItem('ghost_token', newToken);
    localStorage.setItem('ghost_role', role);
    localStorage.setItem('ghost_email', email);
    setToken(newToken);
    setUser({ email, role });
  };

  const logout = () => {
    localStorage.clear();
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ 
      user, 
      token, 
      login, 
      logout, 
      isAuthenticated: !!token 
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
