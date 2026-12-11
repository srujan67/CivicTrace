import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { useAuth } from './features/auth/AuthContext';
import { Login, Register } from './pages/Auth';
import Explore from './pages/Explore';
import SolvedProblems from './pages/SolvedProblems';
import SubmitReport from './pages/SubmitReport';
import ReportDetails from './pages/ReportDetails';
import Profile from './pages/Profile';

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="grid h-[60vh] place-items-center text-sm text-slate-400">
        Loading…
      </div>
    );
  }
  return user ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route
          path="*"
          element={
            <Layout>
              <Routes>
                <Route path="/" element={<Explore />} />
                <Route path="/solved" element={<SolvedProblems />} />
                <Route path="/map" element={<Navigate to="/" replace />} />
                <Route path="/reports" element={<Navigate to="/" replace />} />
                <Route path="/reports/:id" element={<ReportDetails />} />
                <Route
                  path="/submit"
                  element={
                    <Protected>
                      <SubmitReport />
                    </Protected>
                  }
                />
                <Route
                  path="/profile"
                  element={
                    <Protected>
                      <Profile />
                    </Protected>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Layout>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
