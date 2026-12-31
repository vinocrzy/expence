'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

/**
 * Legacy Standard Budget creation route — redirects straight to Smart Budget.
 */
export default function CreateBudgetRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/budgets/smart');
  }, [router]);

  return (
    <div className="min-h-screen bg-black flex items-center justify-center">
      <Loader2 className="w-6 h-6 text-purple-400 animate-spin" />
    </div>
  );
}
