'use client';

export const dynamic = 'force-dynamic';

import { useState, useEffect } from 'react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import { User, Wallet, Calendar, Camera, Info, LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useUser, useClerk } from '@clerk/nextjs';
import { useToast } from '../../context/ToastContext';
import { useHouseholdSettings } from '../../hooks/useLocalData';
import clsx from 'clsx';

export default function Profile() {
  const { user, isLoaded } = useUser();
  const { signOut } = useClerk();
  const router = useRouter();
  const { showToast } = useToast();
  const { settings, loading: settingsLoading, updateSettings } =
    useHouseholdSettings();

  const [name, setName] = useState('');
  const [budgetMode, setBudgetMode] = useState<'CALENDAR' | 'SALARY'>('CALENDAR');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isLoaded && !user) {
      router.push('/');
    }
  }, [user, isLoaded, router]);

  useEffect(() => {
    if (user) {
      setName(user.fullName || user.firstName || '');
    }
  }, [user]);

  useEffect(() => {
    if (!settingsLoading) {
      setBudgetMode(settings?.salaryCycle?.cycleType ?? 'CALENDAR');
    }
  }, [settings, settingsLoading]);

  const handleUpdate = async () => {
    setIsSaving(true);
    try {
      if (user) {
        await user.update({ firstName: name });
      }
      await updateSettings({ cycleType: budgetMode });
      showToast('Profile updated successfully', 'success');
    } catch (e: any) {
      console.error(e);
      showToast(e.message || 'Failed to update profile', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isLoaded || !user) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center text-white">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-blue-500" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.07] via-purple-600/[0.04] to-transparent" />
      <Navbar />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Profile" />

        {/* Profile Hero Card */}
        <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-6 sm:p-8 flex flex-col items-center text-center shadow-2xl relative overflow-hidden">
          <div className="absolute -top-20 -right-20 w-48 h-48 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative group mb-4">
            <div className="w-24 h-24 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 p-[2.5px] shadow-xl shadow-purple-900/30">
              <div className="w-full h-full rounded-full overflow-hidden bg-black">
                <img
                  src={user.imageUrl}
                  alt="Profile"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
            <div className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <Camera className="w-6 h-6 text-white" />
            </div>
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            {user.fullName || 'User'}
          </h1>
          <p className="text-gray-400 text-sm mt-0.5">
            {user.primaryEmailAddress?.emailAddress}
          </p>
        </div>

        {/* Personal Info */}
        <div>
          <h2 className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-2">
            Personal Info
          </h2>
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl overflow-hidden border border-white/5 divide-y divide-white/5 shadow-xl">
            <div className="flex items-center justify-between gap-4 p-4">
              <div className="flex items-center gap-3.5 shrink-0">
                <div className="w-9 h-9 rounded-2xl bg-blue-500/15 text-blue-400 flex items-center justify-center">
                  <User className="w-5 h-5" />
                </div>
                <span className="text-sm font-semibold text-white">Name</span>
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="flex-1 max-w-xs bg-white/5 border border-white/10 rounded-xl px-3 py-1.5 text-right text-sm text-white focus:border-blue-500 focus:outline-none placeholder-gray-500"
                placeholder="Your Name"
              />
            </div>

            <div className="flex items-center justify-between gap-4 p-4">
              <div className="flex items-center gap-3.5">
                <div className="w-9 h-9 rounded-2xl bg-purple-500/15 text-purple-400 flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <span className="text-sm font-semibold text-white">
                  Household ID
                </span>
              </div>
              <code className="text-xs text-gray-400 font-mono bg-white/5 px-2.5 py-1 rounded-lg">
                {(user?.publicMetadata as any)?.householdId ||
                  `${user?.id?.substring(0, 12)}...`}
              </code>
            </div>
          </div>
        </div>

        {/* Budget Cycle Preference */}
        <div>
          <h2 className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-2">
            Budgeting
          </h2>
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 shadow-xl space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <span className="text-sm font-semibold text-white block">
                  Budget Cycle
                </span>
                <span className="text-xs text-gray-500">
                  When does your monthly budget window start?
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {(['CALENDAR', 'SALARY'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setBudgetMode(mode)}
                  className={clsx(
                    'py-2.5 px-4 rounded-2xl text-xs font-bold transition-all border',
                    budgetMode === mode
                      ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white border-transparent shadow-lg shadow-purple-900/25'
                      : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                  )}
                >
                  {mode === 'CALENDAR' ? 'Calendar Month' : 'Payday Cycle'}
                </button>
              ))}
            </div>

            {budgetMode === 'SALARY' && (
              <div className="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <p className="text-xs text-gray-300 leading-relaxed">
                  Salary received at the end of a month funds the next month&apos;s
                  budget (last working weekday to last working weekday).
                </p>
              </div>
            )}
          </div>
        </div>

        <button
          onClick={handleUpdate}
          disabled={isSaving}
          className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 shadow-xl shadow-purple-900/30 disabled:opacity-60"
        >
          {isSaving ? (
            <div className="animate-spin rounded-full h-5 w-5 border-t-2 border-b-2 border-white" />
          ) : (
            'Save Changes'
          )}
        </button>

        <div className="pt-2">
          <button
            onClick={() => signOut()}
            className="w-full py-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm font-bold hover:bg-red-500/20 transition-colors flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </main>
    </div>
  );
}
