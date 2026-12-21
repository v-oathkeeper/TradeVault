import { redirect } from 'next/navigation';

export default function WeeklyReportsPage() {
  redirect('/analytics?tab=weekly');
}
