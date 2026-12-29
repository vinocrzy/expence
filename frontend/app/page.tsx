'use client';

import { useEffect } from 'react';
import { ArrowRight, ShieldCheck, Sparkles, Wallet, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from 'next/navigation';

export default function Home() {
  const { user, login, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) {
      router.push('/dashboard');
    }
  }, [user, loading, router]);

  if (loading || user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black relative overflow-hidden z-[50]">
        <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-blue-600/15 rounded-full blur-[130px] pointer-events-none" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-purple-600/15 rounded-full blur-[130px] pointer-events-none" />
        <div className="relative z-10 flex flex-col items-center">
          <div className="inline-flex items-center justify-center p-4 bg-gradient-to-br from-blue-500 to-purple-600 rounded-3xl shadow-2xl shadow-purple-900/30 mb-6 animate-pulse">
            <Wallet className="h-10 w-10 text-white" />
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <h1 className="text-2xl font-bold text-white tracking-tight">
              PocketTogether
            </h1>
            {user && (
              <p className="text-gray-400 text-sm">
                Welcome back, {user?.name?.split(' ')[0] || user?.name}...
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-black relative overflow-hidden p-4">
      <div className="absolute top-[-20%] left-[-10%] w-[55%] h-[55%] bg-blue-600/15 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-[-20%] right-[-10%] w-[55%] h-[55%] bg-purple-600/15 rounded-full blur-[140px] pointer-events-none" />

      <div className="w-full max-w-md bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-8 shadow-2xl relative z-10">
        <div className="mb-8 text-center">
          <div className="inline-flex items-center justify-center p-3.5 bg-gradient-to-br from-blue-500 to-purple-600 rounded-2xl shadow-xl shadow-blue-950/40 mb-5">
            <Wallet className="h-8 w-8 text-white" />
          </div>
          <h1 className="text-4xl font-bold text-white tracking-tight">
            PocketTogether
          </h1>
          <p className="text-gray-400 text-sm mt-2">
            Your private, local-first personal finance cockpit.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 mb-8">
          {[
            { icon: ShieldCheck, label: 'Local-First' },
            { icon: WifiOff, label: 'Offline Ready' },
            { icon: Sparkles, label: 'Insights' },
          ].map((f) => (
            <div
              key={f.label}
              className="flex flex-col items-center gap-1.5 py-3 px-2 rounded-2xl bg-white/[0.03] border border-white/5"
            >
              <f.icon className="w-4 h-4 text-blue-400" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                {f.label}
              </span>
            </div>
          ))}
        </div>

        <button
          onClick={() => login('', {} as any)}
          className="w-full flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl text-white bg-gradient-to-r from-blue-500 to-purple-600 hover:opacity-95 font-bold transition-all shadow-xl shadow-purple-900/30 active:scale-[0.98]"
        >
          Get Started <ArrowRight className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
