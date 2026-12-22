import Hero from '../components/Hero';
import Dashboard from '../components/Dashboard';
import { useUserDataStore } from '../store/userData';
import { Navigate, useLocation } from 'react-router-dom';
import { isMobileApp } from '../utils/nativeRuntime';
import { activityPageLink } from '../utils/notifications';

function HomeScreen() {
  const { user } = useUserDataStore();
  const { search } = useLocation();
  const activityLink = activityPageLink(search);

  if (isMobileApp() && !user) return <Navigate to="/login" replace />;
  // Push notifications and older links point to the Home feed.
  if (user && activityLink) return <Navigate to={activityLink} replace />;
  return user ? <Dashboard /> : <Hero />;
}

export default HomeScreen;
