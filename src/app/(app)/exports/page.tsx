import { redirect } from 'next/navigation';

export default function ExportsPage() {
  redirect('/analytics?tab=exports');
}
