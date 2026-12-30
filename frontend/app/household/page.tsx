'use client';

export const dynamic = 'force-dynamic';

import { useState, useEffect } from 'react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import { householdService, sharedDataService } from '../../lib/localdb-services';
import {
  Copy,
  Check,
  UserPlus,
  CloudUpload,
  RefreshCw,
  Home,
} from 'lucide-react';
import { useUser } from '@clerk/nextjs';
import { useToast } from '../../context/ToastContext';

export default function HouseholdPage() {
  const { user } = useUser();
  const { showToast } = useToast();

  const [household, setHousehold] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [role, setRole] = useState<'OWNER' | 'GUEST'>('OWNER');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const r = localStorage.getItem('household_role') as any;
      if (r) setRole(r);
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchHousehold();
    }
  }, [user, role]);

  const fetchHousehold = async () => {
    try {
      setLoading(true);
      if (role === 'GUEST') {
        const joinedId = localStorage.getItem('joined_household_id');
        setHousehold({
          name: 'Shared Household',
          inviteCode: 'N/A (Guest View)',
          users: [],
          id: joinedId || 'Unknown',
        });
      } else {
        let data = await householdService.getCurrent();
        if (!data && user) {
          const ownerData = {
            id: user.id,
            name: user.fullName || 'User',
            email: user.primaryEmailAddress?.emailAddress || '',
          };
          data = await householdService.create(
            `${ownerData.name}'s Household`,
            ownerData
          );
        }
        setHousehold(data);
      }
    } catch (error) {
      console.error('Failed to fetch household', error);
      showToast('Failed to load household data', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePublish = async () => {
    if (!household?.id) return;
    try {
      setPublishing(true);
      await sharedDataService.publishSnapshot(household.id);
      showToast('Shared data updated successfully!', 'success');
    } catch (e) {
      console.error(e);
      showToast('Failed to publish data', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode) return;
    setJoining(true);
    try {
      const targetId = joinCode.trim();
      localStorage.setItem('household_role', 'GUEST');
      localStorage.setItem('joined_household_id', targetId);
      showToast('Joined! Reloading...', 'success');
      setTimeout(() => window.location.reload(), 1500);
    } catch (err) {
      console.error(err);
      showToast('Failed to join household', 'error');
    } finally {
      setJoining(false);
    }
  };

  const leaveHousehold = () => {
    if (confirm('Are you sure you want to leave this household?')) {
      localStorage.removeItem('household_role');
      localStorage.removeItem('joined_household_id');
      window.location.reload();
    }
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.06] via-purple-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Household" backUrl="/settings" />

        <div className="hidden md:flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center shadow-lg shadow-blue-900/30">
            <Home className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight">
              Household
            </h1>
            <p className="text-sm text-gray-400">
              Manage shared access, snapshots, and guest views.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="space-y-4">
            <div className="h-36 bg-[#1c1c1e]/80 border border-white/5 rounded-3xl animate-pulse" />
            <div className="h-28 bg-[#1c1c1e]/80 border border-white/5 rounded-3xl animate-pulse" />
          </div>
        ) : (
          <div className="space-y-5">
            {/* Status Card */}
            <div className="rounded-3xl bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 p-5 sm:p-6 shadow-2xl">
              <div className="flex justify-between items-start gap-3 mb-5">
                <div>
                  <h2 className="text-xl font-bold text-white">
                    {household?.name || 'Household'}
                  </h2>
                  <div className="flex items-center gap-2 mt-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        role === 'OWNER'
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                          : 'bg-blue-500/15 text-blue-400 border border-blue-500/25'
                      }`}
                    >
                      {role}
                    </span>
                    {role === 'OWNER' && (
                      <span className="text-xs font-mono text-gray-500">
                        ID: {household?.id?.substring(0, 10)}...
                      </span>
                    )}
                  </div>
                </div>
                {role === 'OWNER' && (
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(household?.id || '');
                      setCopied(true);
                      showToast('ID copied to clipboard', 'success');
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="p-2.5 bg-white/5 border border-white/10 rounded-xl text-gray-300 hover:text-white hover:bg-white/10 transition-colors"
                    title="Copy Household ID"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                )}
              </div>

              {role === 'GUEST' && (
                <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-2xl mb-4 space-y-3">
                  <p className="text-sm text-blue-200">
                    You are currently viewing a shared household.
                  </p>
                  <div className="flex gap-2.5">
                    <a
                      href="/shared-dashboard"
                      className="px-4 py-2 bg-gradient-to-r from-blue-500 to-purple-600 rounded-xl text-white text-xs font-bold"
                    >
                      Open Dashboard
                    </a>
                    <button
                      onClick={leaveHousehold}
                      className="px-4 py-2 bg-red-500/15 text-red-400 rounded-xl text-xs font-bold border border-red-500/25"
                    >
                      Leave
                    </button>
                  </div>
                </div>
              )}

              {role === 'OWNER' && (
                <div className="space-y-2.5">
                  <h3 className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                    Members
                  </h3>
                  <div className="space-y-2">
                    {household?.members?.map((member: any) => (
                      <div
                        key={member.userId}
                        className="flex items-center gap-3 p-3 bg-white/[0.03] rounded-2xl border border-white/5"
                      >
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-xs font-bold text-white shrink-0">
                          {member.name?.[0] || 'U'}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-white">
                            {member.name}
                          </div>
                          <div className="text-xs text-gray-500">{member.role}</div>
                        </div>
                      </div>
                    )) || (
                      <div className="text-gray-500 text-sm p-2">
                        No other members
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {role === 'OWNER' && (
              <>
                {/* Share Snapshot */}
                <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 bg-emerald-500/15 rounded-2xl flex items-center justify-center text-emerald-400">
                      <CloudUpload className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white">Share Data</h2>
                      <p className="text-xs text-gray-400">
                        Publish an updated read-only snapshot for guests
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={handlePublish}
                    disabled={publishing}
                    className="w-full py-3 bg-gradient-to-r from-emerald-500 to-cyan-500 hover:opacity-95 text-white rounded-2xl text-sm font-bold transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {publishing ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <CloudUpload className="h-4 w-4" />
                    )}
                    {publishing ? 'Publishing...' : 'Update Shared Snapshot'}
                  </button>
                </div>

                {/* Join Household */}
                <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 bg-blue-500/15 rounded-2xl flex items-center justify-center text-blue-400">
                      <UserPlus className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white">
                        Join Household
                      </h2>
                      <p className="text-xs text-gray-400">
                        Switch to viewing another shared household
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleJoin} className="flex gap-2.5">
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value)}
                      placeholder="Paste Household ID"
                      className="flex-1 bg-white/5 border border-white/10 rounded-2xl px-4 py-2.5 text-sm font-mono text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={joining || !joinCode}
                      className="px-5 py-2.5 bg-gradient-to-r from-blue-500 to-purple-600 rounded-2xl text-white text-sm font-bold whitespace-nowrap disabled:opacity-40"
                    >
                      Join
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
