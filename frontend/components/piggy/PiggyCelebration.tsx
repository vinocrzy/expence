'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { PiggyBank, Trophy, Flame } from 'lucide-react';
import { usePiggyBank } from '@/hooks/useLocalData';
import { monthKey, type PiggyBadge, type PiggyStats } from '@/lib/piggy-bank';

const formatINR = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const seenKey = (id: string) => `piggy_seen_badges:${id}`;
const beatKey = (id: string) => `piggy_beat_celebrated:${id}`;

interface Celebration {
  deposit: number;
  badges: PiggyBadge[];
  beatLastMonth: boolean;
  stats: PiggyStats;
  piggyName: string;
}

const CONFETTI_COLORS = ['#3b82f6', '#9333ea', '#ec4899', '#22c55e', '#f59e0b'];

/** Mounted once app-wide; celebrates when the piggy bank's monthly savings grow. */
export default function PiggyCelebration() {
  const { piggy, stats, loading } = usePiggyBank();
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const last = useRef<{ piggyId: string; net: number } | null>(null);

  // Saving several transactions in a row (e.g. Daily Tally) fires many updates; settle first.
  useEffect(() => {
    if (loading) return;
    const timer = setTimeout(() => {
      if (!piggy || !stats) {
        last.current = null;
        return;
      }
      const unlocked = stats.badges.filter(b => b.unlocked);
      const storedSeen = localStorage.getItem(seenKey(piggy.id));

      if (!last.current || last.current.piggyId !== piggy.id) {
        last.current = { piggyId: piggy.id, net: stats.thisMonth.net };
        // Badges earned before this feature saw them are not "new".
        if (storedSeen === null) localStorage.setItem(seenKey(piggy.id), JSON.stringify(unlocked.map(b => b.id)));
        return;
      }

      const deposit = stats.thisMonth.net - last.current.net;
      last.current.net = stats.thisMonth.net;

      const seen: string[] = storedSeen ? JSON.parse(storedSeen) : [];
      const newBadges = unlocked.filter(b => !seen.includes(b.id));
      if (newBadges.length) localStorage.setItem(seenKey(piggy.id), JSON.stringify(unlocked.map(b => b.id)));

      const month = monthKey(new Date());
      const beatLastMonth =
        stats.beatingLastMonth && stats.lastMonth.net > 0 && localStorage.getItem(beatKey(piggy.id)) !== month;
      if (beatLastMonth) localStorage.setItem(beatKey(piggy.id), month);

      if (deposit > 0 || newBadges.length || beatLastMonth) {
        setCelebration({ deposit: Math.max(0, deposit), badges: newBadges, beatLastMonth, stats, piggyName: piggy.name });
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [piggy, stats, loading]);

  useEffect(() => {
    if (!celebration) return;
    const t = setTimeout(() => setCelebration(null), celebration.badges.length || celebration.beatLastMonth ? 6000 : 4000);
    return () => clearTimeout(t);
  }, [celebration]);

  const confetti = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        angle: (i / 22) * Math.PI * 2,
        distance: 90 + (i % 4) * 30,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      })),
    []
  );

  const s = celebration?.stats;
  const headline = celebration?.beatLastMonth
    ? 'You beat last month!'
    : celebration?.badges.length && !celebration.deposit
      ? 'Badge unlocked!'
      : `+${formatINR(celebration?.deposit ?? 0)} saved`;

  return (
    <AnimatePresence>
      {celebration && s && (
        <motion.div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-sm p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setCelebration(null)}
          role="status"
          aria-live="polite"
        >
          <motion.div
            className="relative w-full max-w-sm bg-[#1c1c1e] border border-white/10 rounded-3xl p-6 text-center overflow-visible"
            initial={{ scale: 0.8, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
          >
            <div className="absolute left-1/2 top-12 pointer-events-none">
              {confetti.map((c, i) => (
                <motion.span
                  key={i}
                  className="absolute w-2 h-2 rounded-full"
                  style={{ backgroundColor: c.color }}
                  initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                  animate={{ x: Math.cos(c.angle) * c.distance, y: Math.sin(c.angle) * c.distance, opacity: 0, scale: 0.4 }}
                  transition={{ duration: 1.2, ease: 'easeOut', delay: 0.1 }}
                />
              ))}
            </div>

            <motion.div
              className="mx-auto w-20 h-20 rounded-3xl bg-gradient-to-br from-pink-500 to-purple-600 flex items-center justify-center shadow-lg shadow-purple-900/40"
              animate={{ y: [0, -10, 0], rotate: [0, -6, 6, 0] }}
              transition={{ duration: 0.8, repeat: 1 }}
            >
              <PiggyBank className="w-11 h-11 text-white" />
            </motion.div>

            <h2 className="text-2xl font-bold mt-4">
              {celebration.beatLastMonth || (celebration.badges.length > 0 && !celebration.deposit) ? (
                headline
              ) : (
                <>
                  <span className="font-mono">+{formatINR(celebration.deposit)}</span> saved
                </>
              )}
            </h2>
            <p className="text-sm text-gray-400 mt-1">
              {celebration.deposit > 0 && celebration.beatLastMonth && (
                <>
                  <span className="font-mono text-white">+{formatINR(celebration.deposit)}</span> into {celebration.piggyName}.{' '}
                </>
              )}
              {!celebration.beatLastMonth && celebration.deposit > 0 && <>Into {celebration.piggyName}. </>}
              {s.beatingLastMonth ? (
                <>
                  <span className="font-mono text-green-400">{formatINR(s.diff)}</span> ahead of last month.
                </>
              ) : s.lastMonth.net > 0 ? (
                <>
                  Save more than <span className="font-mono text-white">{formatINR(s.toBeatLastMonth)}</span> to beat last month.
                </>
              ) : (
                'Keep it growing!'
              )}
            </p>

            {s.goal && (
              <div className="mt-4">
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <motion.div
                    className="h-full bg-gradient-to-r from-blue-500 to-purple-600"
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.round((s.goalProgress ?? 0) * 100)}%` }}
                    transition={{ duration: 0.8 }}
                  />
                </div>
                <p className="text-xs text-gray-500 mt-1 font-mono">
                  {Math.round((s.goalProgress ?? 0) * 100)}% of {formatINR(s.goal)} monthly goal
                </p>
              </div>
            )}

            {celebration.badges.length > 0 && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {celebration.badges.map(b => (
                  <span
                    key={b.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold"
                  >
                    <Trophy className="w-3.5 h-3.5" /> {b.label}
                  </span>
                ))}
              </div>
            )}

            {s.beatingLastMonth && s.streak > 0 && (
              <p className="mt-3 text-xs text-orange-300 flex items-center justify-center gap-1">
                <Flame className="w-3.5 h-3.5" /> {s.streak + 1}-month streak in progress
              </p>
            )}

            <p className="text-[10px] text-gray-600 mt-4">Tap anywhere to close</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
