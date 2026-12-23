import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { AppProvider } from './context/AppContext';
import { AuthGate } from './components/AuthGate';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { CatalogPage } from './pages/CatalogPage';
import { DetailPage } from './pages/DetailPage';
import { ListsPage } from './pages/ListsPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { PersonDetailPage } from './pages/PersonDetailPage';

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <AuthGate>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<HomePage />} />
                <Route path="movies" element={<Navigate to="/catalog?type=movie" replace />} />
                <Route path="tv" element={<Navigate to="/catalog?type=tv" replace />} />
                <Route path="catalog" element={<CatalogPage />} />
                <Route path="media/:id" element={<DetailPage />} />
                <Route path="lists" element={<ListsPage />} />
                <Route path="discover" element={<DiscoverPage />} />
                <Route path="people" element={<Navigate to="/discover?focus=masters" replace />} />
                <Route path="people/:id" element={<PersonDetailPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthGate>
      </AppProvider>
    </MotionConfig>
  );
}
