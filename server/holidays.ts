import type { CalendarHoliday } from '../shared/types.ts';

/**
 * Standard Indian national & major festival holidays (2025-2027).
 * Portal Admins can add or remove custom organization holidays alongside these.
 */
export const BUILT_IN_HOLIDAYS: CalendarHoliday[] = [
  // 2025
  { id: 'builtin-2025-01-01', date: '2025-01-01', name: "New Year's Day", type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-01-14', date: '2025-01-14', name: 'Makar Sankranti / Pongal', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-01-26', date: '2025-01-26', name: 'Republic Day', type: 'national', isBuiltIn: true },
  { id: 'builtin-2025-02-26', date: '2025-02-26', name: 'Maha Shivaratri', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-03-14', date: '2025-03-14', name: 'Holi', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-03-31', date: '2025-03-31', name: 'Eid-ul-Fitr', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-04-14', date: '2025-04-14', name: 'Ambedkar Jayanti', type: 'national', isBuiltIn: true },
  { id: 'builtin-2025-04-18', date: '2025-04-18', name: 'Good Friday', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-06-07', date: '2025-06-07', name: 'Eid-ul-Adha (Bakrid)', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-08-15', date: '2025-08-15', name: 'Independence Day', type: 'national', isBuiltIn: true },
  { id: 'builtin-2025-08-16', date: '2025-08-16', name: 'Janmashtami', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-10-02', date: '2025-10-02', name: 'Gandhi Jayanti & Dussehra', type: 'national', isBuiltIn: true },
  { id: 'builtin-2025-10-20', date: '2025-10-20', name: 'Diwali (Deepavali)', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-11-05', date: '2025-11-05', name: 'Guru Nanak Jayanti', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2025-12-25', date: '2025-12-25', name: 'Christmas Day', type: 'festival', isBuiltIn: true },

  // 2026
  { id: 'builtin-2026-01-01', date: '2026-01-01', name: "New Year's Day", type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-01-14', date: '2026-01-14', name: 'Makar Sankranti / Pongal', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-01-26', date: '2026-01-26', name: 'Republic Day', type: 'national', isBuiltIn: true },
  { id: 'builtin-2026-02-15', date: '2026-02-15', name: 'Maha Shivaratri', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-03-04', date: '2026-03-04', name: 'Holi', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-03-21', date: '2026-03-21', name: 'Eid-ul-Fitr', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-03-26', date: '2026-03-26', name: 'Ram Navami', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-04-03', date: '2026-04-03', name: 'Good Friday', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-04-14', date: '2026-04-14', name: 'Ambedkar Jayanti', type: 'national', isBuiltIn: true },
  { id: 'builtin-2026-05-01', date: '2026-05-01', name: 'Buddha Purnima / May Day', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-05-27', date: '2026-05-27', name: 'Eid-ul-Adha (Bakrid)', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-08-15', date: '2026-08-15', name: 'Independence Day', type: 'national', isBuiltIn: true },
  { id: 'builtin-2026-08-28', date: '2026-08-28', name: 'Raksha Bandhan', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-09-04', date: '2026-09-04', name: 'Janmashtami', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-10-02', date: '2026-10-02', name: 'Gandhi Jayanti', type: 'national', isBuiltIn: true },
  { id: 'builtin-2026-10-20', date: '2026-10-20', name: 'Dussehra (Vijayadashami)', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-11-08', date: '2026-11-08', name: 'Diwali (Deepavali)', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-11-24', date: '2026-11-24', name: 'Guru Nanak Jayanti', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2026-12-25', date: '2026-12-25', name: 'Christmas Day', type: 'festival', isBuiltIn: true },

  // 2027
  { id: 'builtin-2027-01-01', date: '2027-01-01', name: "New Year's Day", type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-01-14', date: '2027-01-14', name: 'Makar Sankranti / Pongal', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-01-26', date: '2027-01-26', name: 'Republic Day', type: 'national', isBuiltIn: true },
  { id: 'builtin-2027-03-06', date: '2027-03-06', name: 'Maha Shivaratri', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-03-10', date: '2027-03-10', name: 'Eid-ul-Fitr', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-03-22', date: '2027-03-22', name: 'Holi', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-03-26', date: '2027-03-26', name: 'Good Friday', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-04-14', date: '2027-04-14', name: 'Ambedkar Jayanti', type: 'national', isBuiltIn: true },
  { id: 'builtin-2027-05-17', date: '2027-05-17', name: 'Eid-ul-Adha (Bakrid)', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-08-15', date: '2027-08-15', name: 'Independence Day', type: 'national', isBuiltIn: true },
  { id: 'builtin-2027-10-02', date: '2027-10-02', name: 'Gandhi Jayanti', type: 'national', isBuiltIn: true },
  { id: 'builtin-2027-10-09', date: '2027-10-09', name: 'Dussehra (Vijayadashami)', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-10-29', date: '2027-10-29', name: 'Diwali (Deepavali)', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-11-14', date: '2027-11-14', name: 'Guru Nanak Jayanti', type: 'festival', isBuiltIn: true },
  { id: 'builtin-2027-12-25', date: '2027-12-25', name: 'Christmas Day', type: 'festival', isBuiltIn: true },
];
