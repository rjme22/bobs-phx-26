import type { Course } from './types';

function placeholder(id: string, name: string): Course {
  return {
    id,
    name,
    dataStatus: 'TODO',
    holes: Array.from({ length: 18 }, (_, index) => ({
      number: index + 1,
      par: null,
      strokeIndex: null,
      yardage: null,
    })),
    tees: [{ id: 'todo', name: 'TODO — verify tee', rating: null, slope: null }],
  };
}

/** Names only are seeded. No pars, stroke indices, distances, or tee facts are invented. */
export const SEEDED_COURSES: Course[] = [
  placeholder('tpc-scottsdale-stadium', 'TPC Scottsdale - Stadium Course'),
  placeholder('troon-north-monument', 'Troon North - Monument'),
  placeholder('troon-north-pinnacle', 'Troon North - Pinnacle'),
];
