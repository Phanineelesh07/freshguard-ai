import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Register from './pages/Register';
import SelectRegion from './pages/SelectRegion';
import Dashboard from './pages/Dashboard';
import Batches from './pages/Batches';
import NewBatch from './pages/NewBatch';
import BatchDetail from './pages/BatchDetail';
import Inspections from './pages/Inspections';
import Inspectors from './pages/Inspectors';
import Alerts from './pages/Alerts';
import Tools from './pages/Tools';
import Assistant from './pages/Assistant';
import Settings from './pages/Settings';
import Passport from './pages/Passport';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/admin/select-region" element={<SelectRegion />} />
          <Route path="/register" element={<Register />} />
          <Route path="/passport/:code" element={<Passport />} />

          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<Dashboard />} />
            <Route path="/batches" element={<Batches />} />
            <Route path="/batches/new" element={<NewBatch />} />
            <Route path="/batches/:code" element={<BatchDetail />} />
            <Route path="/inspections" element={<Inspections />} />
            <Route path="/inspectors" element={<Inspectors />} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/tools" element={<Tools />} />
            <Route path="/assistant" element={<Assistant />} />
            <Route path="/settings" element={<Settings />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
