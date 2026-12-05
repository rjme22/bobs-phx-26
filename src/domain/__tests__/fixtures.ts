import type { Course, HoleScore, Round, Team } from '../types';

/** Deliberately synthetic test course, not data for any seeded real course. */
export function testCourse(): Course {
  return {
    id: 'synthetic',
    name: 'Synthetic test fixture',
    holes: Array.from({ length: 18 }, (_, index) => ({
      number: index + 1, par: 4, strokeIndex: index + 1, yardage: null,
    })),
    tees: [{ id: 'test', name: 'Synthetic', rating: 72, slope: 113 }],
  };
}

export function scores(front = 4, back = front): Partial<Record<number, HoleScore>> {
  return Object.fromEntries(Array.from({ length: 18 }, (_, index) => [
    index + 1, { status: 'played', gross: index < 9 ? front : back },
  ]));
}

export function testRound(entries: { id: string; front?: number; back?: number; missing?: boolean }[], teams: Team[] = []): Round {
  return {
    course: testCourse(),
    players: entries.map(entry => ({ player: { id: entry.id, name: entry.id, index: 0 }, teeId: 'test' })),
    teams,
    scores: Object.fromEntries(entries.map(entry => [
      entry.id, entry.missing ? {} : scores(entry.front ?? 4, entry.back ?? entry.front ?? 4),
    ])),
  };
}
