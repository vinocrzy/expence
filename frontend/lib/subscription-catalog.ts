/**
 * Curated presets for popular subscriptions and recurring bills (India-first).
 * Used for one-tap onboarding in SubscriptionModal and brand styling fallback.
 */

import type { RecurringFrequency, RecurringKind } from './db-types';

export interface SubscriptionPreset {
  id: string;
  name: string;
  provider: string;
  kind: RecurringKind;
  defaultPlan?: string;
  suggestedAmount: number;
  frequency: RecurringFrequency;
  brandColor: string;
  monogram: string;
  categoryHint: string[];
  cancelUrl?: string;
}

export const SUBSCRIPTION_PRESETS: SubscriptionPreset[] = [
  {
    id: 'netflix',
    name: 'Netflix',
    provider: 'Netflix',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'Standard',
    suggestedAmount: 499,
    frequency: 'MONTHLY',
    brandColor: '#E50914',
    monogram: 'N',
    categoryHint: ['entertainment', 'ott', 'streaming', 'subscription'],
    cancelUrl: 'https://www.netflix.com/cancelplan',
  },
  {
    id: 'amazon-prime',
    name: 'Amazon Prime',
    provider: 'Amazon Prime',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'Prime Annual',
    suggestedAmount: 1499,
    frequency: 'YEARLY',
    brandColor: '#00A8E1',
    monogram: 'P',
    categoryHint: ['entertainment', 'shopping', 'ott', 'subscription'],
    cancelUrl: 'https://www.amazon.in/mc/manage',
  },
  {
    id: 'jiohotstar',
    name: 'JioHotstar',
    provider: 'JioHotstar',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'Super Annual',
    suggestedAmount: 899,
    frequency: 'YEARLY',
    brandColor: '#1F80E0',
    monogram: 'H',
    categoryHint: ['entertainment', 'ott', 'streaming', 'subscription'],
  },
  {
    id: 'youtube-premium',
    name: 'YouTube Premium',
    provider: 'YouTube',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'Individual',
    suggestedAmount: 149,
    frequency: 'MONTHLY',
    brandColor: '#FF0000',
    monogram: 'Y',
    categoryHint: ['entertainment', 'music', 'streaming', 'subscription'],
    cancelUrl: 'https://www.youtube.com/paid_memberships',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    provider: 'Spotify',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'Premium Individual',
    suggestedAmount: 119,
    frequency: 'MONTHLY',
    brandColor: '#1DB954',
    monogram: 'S',
    categoryHint: ['music', 'entertainment', 'subscription'],
    cancelUrl: 'https://www.spotify.com/account/subscription/',
  },
  {
    id: 'sony-liv',
    name: 'Sony LIV',
    provider: 'Sony LIV',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'LIV Premium',
    suggestedAmount: 999,
    frequency: 'YEARLY',
    brandColor: '#F59E0B',
    monogram: 'SL',
    categoryHint: ['entertainment', 'ott', 'streaming', 'subscription'],
  },
  {
    id: 'google-one',
    name: 'Google One',
    provider: 'Google',
    kind: 'SUBSCRIPTION',
    defaultPlan: '100 GB',
    suggestedAmount: 130,
    frequency: 'MONTHLY',
    brandColor: '#4285F4',
    monogram: 'G',
    categoryHint: ['cloud', 'software', 'subscription', 'tech'],
    cancelUrl: 'https://one.google.com/settings',
  },
  {
    id: 'icloud-plus',
    name: 'iCloud+',
    provider: 'Apple',
    kind: 'SUBSCRIPTION',
    defaultPlan: '50 GB',
    suggestedAmount: 75,
    frequency: 'MONTHLY',
    brandColor: '#0A84FF',
    monogram: 'iC',
    categoryHint: ['cloud', 'software', 'subscription', 'tech'],
  },
  {
    id: 'apple-one',
    name: 'Apple One',
    provider: 'Apple',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'Individual',
    suggestedAmount: 195,
    frequency: 'MONTHLY',
    brandColor: '#8E8E93',
    monogram: 'A',
    categoryHint: ['entertainment', 'cloud', 'subscription'],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT Plus',
    provider: 'OpenAI',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'Plus',
    suggestedAmount: 1999,
    frequency: 'MONTHLY',
    brandColor: '#10A37F',
    monogram: 'AI',
    categoryHint: ['software', 'productivity', 'ai', 'subscription', 'tech'],
  },
  {
    id: 'swiggy-one',
    name: 'Swiggy One',
    provider: 'Swiggy',
    kind: 'SUBSCRIPTION',
    defaultPlan: '3 Months',
    suggestedAmount: 299,
    frequency: 'QUARTERLY',
    brandColor: '#FC8019',
    monogram: 'Sw',
    categoryHint: ['food', 'dining', 'delivery', 'subscription'],
  },
  {
    id: 'zomato-gold',
    name: 'Zomato Gold',
    provider: 'Zomato',
    kind: 'SUBSCRIPTION',
    defaultPlan: '3 Months',
    suggestedAmount: 199,
    frequency: 'QUARTERLY',
    brandColor: '#E23744',
    monogram: 'Z',
    categoryHint: ['food', 'dining', 'delivery', 'subscription'],
  },
  {
    id: 'broadband',
    name: 'Fiber Broadband',
    provider: 'Broadband',
    kind: 'UTILITY',
    defaultPlan: 'Monthly Plan',
    suggestedAmount: 799,
    frequency: 'MONTHLY',
    brandColor: '#6366F1',
    monogram: 'Wi',
    categoryHint: ['internet', 'broadband', 'utilities', 'wifi', 'bills'],
  },
  {
    id: 'mobile-bill',
    name: 'Mobile Recharge',
    provider: 'Mobile',
    kind: 'UTILITY',
    defaultPlan: 'Postpaid / Plan',
    suggestedAmount: 399,
    frequency: 'MONTHLY',
    brandColor: '#06B6D4',
    monogram: 'M',
    categoryHint: ['mobile', 'phone', 'recharge', 'utilities', 'bills'],
  },
  {
    id: 'gym',
    name: 'Gym Membership',
    provider: 'Gym',
    kind: 'SUBSCRIPTION',
    defaultPlan: 'Quarterly',
    suggestedAmount: 3000,
    frequency: 'QUARTERLY',
    brandColor: '#22C55E',
    monogram: 'Gy',
    categoryHint: ['fitness', 'health', 'gym', 'wellness'],
  },
  {
    id: 'lic-insurance',
    name: 'Health / Life Insurance',
    provider: 'Insurance',
    kind: 'INSURANCE',
    defaultPlan: 'Annual Premium',
    suggestedAmount: 12000,
    frequency: 'YEARLY',
    brandColor: '#A855F7',
    monogram: 'IN',
    categoryHint: ['insurance', 'health', 'lic', 'term'],
  },
];

const FALLBACK_COLORS = [
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
  '#EF4444',
  '#6366F1',
];

export function matchPresetByName(name: string): SubscriptionPreset | undefined {
  const lower = (name || '').toLowerCase().trim();
  if (!lower) return undefined;
  return SUBSCRIPTION_PRESETS.find(
    (p) => lower.includes(p.provider.toLowerCase()) || lower.includes(p.name.toLowerCase()),
  );
}

export function getBrandColor(item: { name: string; brandColor?: string; provider?: string }): string {
  if (item.brandColor) return item.brandColor;
  const preset = matchPresetByName(item.provider || item.name);
  if (preset) return preset.brandColor;
  let hash = 0;
  const str = item.name || 'S';
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length];
}

export function getBrandMonogram(item: { name: string; icon?: string; provider?: string }): string {
  if (item.icon) return item.icon;
  const preset = matchPresetByName(item.provider || item.name);
  if (preset) return preset.monogram;
  const trimmed = (item.name || 'S').trim();
  const words = trimmed.split(/\s+/);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}
