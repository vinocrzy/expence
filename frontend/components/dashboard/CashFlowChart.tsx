import React from 'react';
import Link from 'next/link';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { format } from 'date-fns';

interface CashFlowChartProps {
  data: {
    date: string;
    income: number;
    expense: number;
    investment: number;
    debt: number;
  }[];
  loading?: boolean;
}

export default function CashFlowChart({ data, loading }: CashFlowChartProps) {
  if (loading) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-6 rounded-3xl border border-white/5 shadow-2xl animate-pulse h-[330px]">
        <div className="flex justify-between items-center mb-6">
          <div className="space-y-2">
            <div className="h-5 w-32 bg-white/10 rounded-lg" />
            <div className="h-3.5 w-44 bg-white/5 rounded-lg" />
          </div>
          <div className="h-7 w-24 bg-white/10 rounded-xl" />
        </div>
        <div className="w-full h-[220px] flex items-end gap-2">
          {[35, 60, 45, 80, 50, 70, 40].map((h, i) => (
            <div key={i} className="flex-1 bg-white/5 rounded-t-lg" style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
    );
  }

  const chartData = data.map((item) => ({
    ...item,
    formattedDate: format(new Date(item.date), 'd MMM'),
  }));

  const hasInvestment = data.some((d) => d.investment > 0);
  const hasDebt = data.some((d) => d.debt > 0);

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    const rows = payload.filter((e: any) => Number(e.value) > 0);
    if (rows.length === 0) return null;
    return (
      <div className="bg-[#0b0b0d]/95 backdrop-blur-xl border border-white/10 px-3.5 py-2.5 rounded-2xl shadow-2xl">
        <p className="text-gray-400 text-[10px] font-bold uppercase tracking-wider mb-1.5">
          {label}
        </p>
        {rows.map((entry: any, index: number) => (
          <div key={index} className="flex items-center justify-between gap-4 mb-1 last:mb-0">
            <div className="flex items-center gap-1.5">
              <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
              <span className="text-xs text-gray-300">{entry.name}</span>
            </div>
            <span className="text-xs font-bold font-mono text-white tabular-nums">
              ₹{Math.round(Number(entry.value)).toLocaleString('en-IN')}
            </span>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 sm:p-6 rounded-3xl border border-white/5 shadow-2xl relative overflow-hidden">
      <div className="flex items-center justify-between gap-3 mb-5">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-white">Cash Flow</h3>
          <p className="text-xs text-gray-500">Last 30 days · Income vs Expense</p>
        </div>
        <Link
          href="/analytics"
          className="text-xs font-semibold text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/15 border border-blue-500/20 px-3 py-1.5 rounded-xl flex items-center gap-1 transition-colors shrink-0"
        >
          Analytics <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {chartData.length === 0 ? (
        <div className="h-[220px] flex items-center justify-center text-sm text-gray-500">
          No cash flow activity in the last 30 days
        </div>
      ) : (
        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 6, right: 4, left: -16, bottom: 0 }} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis
                dataKey="formattedDate"
                stroke="#525252"
                tick={{ fontSize: 10, fill: '#71717a' }}
                tickMargin={10}
                interval="preserveStartEnd"
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                stroke="#525252"
                tick={{ fontSize: 10, fill: '#71717a' }}
                tickFormatter={(value) =>
                  value >= 1000 ? `₹${(value / 1000).toFixed(0)}k` : `₹${value}`
                }
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} iconType="circle" />
              <Bar dataKey="income" name="Income" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={24} />
              <Bar dataKey="expense" name="Expense" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={24} />
              {hasInvestment && (
                <Bar dataKey="investment" name="Invest" fill="#06b6d4" radius={[4, 4, 0, 0]} maxBarSize={24} />
              )}
              {hasDebt && (
                <Bar dataKey="debt" name="Debt" fill="#a855f7" radius={[4, 4, 0, 0]} maxBarSize={24} />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
