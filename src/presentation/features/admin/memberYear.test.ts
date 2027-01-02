import { describe, expect, it } from 'vitest';
import type { AdminSavingsMember, MemberListRow } from '@/domain/entities';
import { hasStartedYear, isMonthClosed, matchesLocalFilters, savingsStatusMeta } from './memberYear';

const row = (over: Partial<MemberListRow> = {}): MemberListRow => ({
  id: '1', name: 'Ada', status: 'Active', joinedOn: '2026-10-12', ...over,
});
const savings = (over: Partial<AdminSavingsMember> = {}): AdminSavingsMember => ({
  id: '1', member_id: 'A', name: 'Ada', monthly_target: null, months_saved: 0, total_months: 11,
  total_saved: 0, focus_month_status: 'missed', interest_eligible: null, ...over,
});

describe('member year rules', () => {
  it('filters by the year a member joined', () => {
    const q = { tab: 'All', search: '', joinedYear: '2027' } as const;
    expect(matchesLocalFilters(row(), undefined, q)).toBe(false);
    expect(matchesLocalFilters(row({ joinedOn: '2027-01-02' }), undefined, q)).toBe(true);
  });

  it('filters by referral, target and unpaid month', () => {
    const q = { tab: 'All', search: '' } as const;
    expect(matchesLocalFilters(row({ referredBy: 'Mary' }), undefined, { ...q, referred: false })).toBe(false);
    expect(matchesLocalFilters(row(), savings({ monthly_target: 6_000_000 }), { ...q, baseline: 'above-50000' })).toBe(true);
    expect(matchesLocalFilters(row(), savings({ monthly_target: 6_000_000 }), { ...q, baseline: '10000-50000' })).toBe(false);
    expect(matchesLocalFilters(row(), savings({ focus_month_status: 'up_to_date' }), { ...q, tab: 'NotPaid' })).toBe(false);
  });

  it('separates members who have started the year from those who have not', () => {
    expect(hasStartedYear(savings())).toBe(false);
    expect(hasStartedYear(savings({ focus_month_status: 'due' }))).toBe(true);
    expect(hasStartedYear(savings({ total_saved: 100 }))).toBe(true);
  });

  it('calls a month missed only after it closes', () => {
    expect(isMonthClosed(2027, 1, new Date(2027, 0, 2))).toBe(false);
    expect(isMonthClosed(2027, 1, new Date(2027, 1, 6))).toBe(true);
    expect(savingsStatusMeta('missed', false).label).toBe('Not started');
    expect(savingsStatusMeta('missed', true).label).toBe('Missed');
  });
});
