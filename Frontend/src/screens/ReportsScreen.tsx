import { Navigate } from 'react-router-dom';
import ReportQueue from '../components/reports/ReportQueue';
import { useUserDataStore } from '../store/userData';

export default function ReportsScreen() {
  const roles = useUserDataStore((state) => state.user?.roles);
  if (!roles?.includes('admin') && !roles?.includes('mod')) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="min-h-screen bg-base-200 pt-20">
      <div className="container mx-auto max-w-4xl px-4 py-8">
        <ReportQueue />
      </div>
    </div>
  );
}
