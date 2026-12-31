'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

/**
 * Legacy Standard Budget edit route — redirects straight to Smart Budget Builder
 * which automatically upgrades legacy limits into Debt / Fixed / Investment items.
 */
export default function EditBudgetRedirectPage() {
  const router = useRouter();
  const { id } = useParams();

  useEffect(() => {
    router.replace(id ? `/budgets/smart?id=${id}` : '/budgets/smart');
  }, [router, id]);

  return (
    <div className="min-h-screen bg-black flex items-center justify-center">
      <Loader2 className="w-6 h-6 text-purple-400 animate-spin" />
    </div>
  );
}
