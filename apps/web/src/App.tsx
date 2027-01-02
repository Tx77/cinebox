import { lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { AppProvider } from './context/AppContext';
import { AuthGate } from './components/AuthGate';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';

const CatalogPage = lazy(() =>
  import('./pages/CatalogPage').then((m) => ({ default: m.CatalogPage }))
);
const DetailPage = lazy(() =>
  import('./pages/DetailPage').then((m) => ({ default: m.DetailPage }))
);
const ListsPage = lazy(() =>
  import('./pages/ListsPage').then((m) => ({ default: m.ListsPage }))
);
const DiscoverPage = lazy(() =>
  import('./pages/DiscoverPage').then((m) => ({ default: m.DiscoverPage }))
);
const DiscoverCollectionPage = lazy(() =>
  import('./pages/DiscoverCollectionPage').then((m) => ({ default: m.DiscoverCollectionPage }))
);
const AwardsPage = lazy(() =>
  import('./pages/AwardsPage').then((m) => ({ default: m.AwardsPage }))
);
const PersonDetailPage = lazy(() =>
  import('./pages/PersonDetailPage').then((m) => ({ default: m.PersonDetailPage }))
);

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
                <Route path="discover/collection/:slug" element={<DiscoverCollectionPage />} />
                <Route path="discover/awards" element={<AwardsPage />} />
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
