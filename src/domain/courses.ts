import type { Course, Tee } from './types';

/** A published tee: men's USGA Course Rating/Slope plus per-hole yardages (holes 1–18). */
type TeeSeed = { id: string; name: string; color: string; rating: number | null; slope: number | null; yards: number[] };
export type SeedTee = Tee & { color: string; yardage: number; holeYardages: number[] };
export type SeedCourse = Omit<Course, 'tees'> & { tees: SeedTee[]; defaultTeeId: string; source: string };

function course(id: string, name: string, par: number[], si: number[], tees: TeeSeed[], defaultTeeId: string, source: string): SeedCourse {
  return {
    id, name, dataStatus: 'verified', defaultTeeId, source,
    holes: par.map((p, i) => ({ number: i + 1, par: p, strokeIndex: si[i], yardage: null })),
    tees: tees.map(t => ({ id: t.id, name: t.name, color: t.color, rating: t.rating, slope: t.slope, yardage: t.yards.reduce((a, b) => a + b, 0), holeYardages: t.yards })),
  };
}

/**
 * Published scorecards gathered from the USGA NCRDB, BlueGolf, TheGrint and Par The Course (Oct 2026).
 * Ratings/slopes are men's 18-hole values. Organizers can still correct anything in Tournament settings.
 */
export const SEEDED_COURSES: SeedCourse[] = [
  course('tpc-scottsdale-stadium', 'TPC Scottsdale - Stadium Course',
    [4, 4, 5, 3, 4, 4, 3, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4, 4],
    [14, 8, 4, 18, 6, 12, 16, 2, 10, 11, 1, 15, 5, 7, 9, 17, 13, 3],
    [
      { id: 'champions', name: 'Champions (Black)', color: '#111111', rating: 74.7, slope: 142, yards: [403, 442, 558, 183, 470, 432, 215, 475, 453, 428, 472, 192, 558, 490, 553, 163, 332, 442] },
      { id: 'champ-combo', name: 'Champ Combo (Black/Blue)', color: '#1f3a93', rating: 72.7, slope: 135, yards: [403, 410, 558, 183, 417, 386, 188, 445, 405, 402, 446, 170, 558, 461, 553, 163, 332, 402] },
      { id: 'players', name: 'Players', color: '#1e5bb8', rating: 71.5, slope: 131, yards: [355, 410, 530, 157, 417, 386, 188, 445, 405, 402, 446, 170, 508, 461, 498, 140, 294, 402] },
      { id: 'players-combo', name: 'Players Combo', color: '#8fb3e0', rating: 70.8, slope: 126, yards: [355, 386, 530, 157, 373, 386, 188, 418, 405, 402, 416, 170, 508, 426, 498, 140, 294, 402] },
      { id: 'resort', name: 'Resort', color: '#f2f2f2', rating: 68.4, slope: 123, yards: [339, 386, 510, 141, 373, 348, 164, 418, 381, 373, 416, 149, 482, 426, 459, 119, 255, 371] },
      { id: 'forward', name: 'Forward', color: '#c62828', rating: null, slope: null, yards: [314, 357, 470, 114, 350, 316, 138, 322, 334, 342, 379, 122, 454, 401, 407, 98, 228, 318] },
    ], 'players',
    'USGA NCRDB #13101 (Black, Black/Blue) and Par The Course. Lower-tee colours are not published; Forward has only a women’s rating (70.8/122).'),
  course('troon-north-monument', 'Troon North - Monument',
    [4, 3, 5, 4, 4, 4, 3, 4, 5, 4, 5, 4, 3, 5, 4, 3, 4, 4],
    [5, 17, 3, 11, 1, 13, 15, 9, 7, 10, 6, 8, 18, 4, 14, 16, 2, 12],
    [
      { id: 'black', name: 'Black', color: '#111111', rating: 73.7, slope: 149, yards: [444, 172, 556, 420, 464, 306, 205, 408, 530, 396, 512, 426, 222, 570, 299, 244, 495, 370] },
      { id: 'gold', name: 'Gold', color: '#d4a017', rating: 72.5, slope: 142, yards: [411, 165, 544, 370, 435, 295, 190, 403, 520, 384, 504, 411, 206, 541, 283, 234, 455, 365] },
      { id: 'silver', name: 'Silver', color: '#a8a9ad', rating: 70.1, slope: 133, yards: [400, 154, 502, 340, 419, 285, 172, 352, 465, 375, 460, 388, 196, 495, 275, 222, 422, 348] },
      { id: 'copper', name: 'Copper', color: '#b87333', rating: 68.8, slope: 128, yards: [370, 150, 466, 328, 389, 275, 140, 314, 440, 337, 451, 331, 173, 475, 229, 213, 405, 335] },
      { id: 'copper-jade', name: 'Copper/Jade', color: '#6b8e5a', rating: 66.9, slope: 124, yards: [300, 150, 466, 328, 335, 275, 140, 314, 415, 280, 402, 331, 173, 440, 229, 164, 370, 335] },
      { id: 'jade', name: 'Jade', color: '#00a86b', rating: 65.3, slope: 120, yards: [300, 114, 456, 256, 335, 261, 105, 308, 415, 280, 402, 260, 144, 440, 221, 164, 370, 253] },
    ], 'gold',
    'USGA NCRDB #13177, BlueGolf, TheGrint and Par The Course.'),
  course('troon-north-pinnacle', 'Troon North - Pinnacle',
    [4, 4, 4, 4, 5, 3, 4, 3, 4, 4, 5, 4, 3, 5, 4, 3, 4, 4],
    [9, 7, 3, 11, 5, 17, 1, 15, 13, 10, 8, 12, 16, 2, 14, 18, 4, 6],
    [
      { id: 'black', name: 'Black', color: '#111111', rating: 73.5, slope: 148, yards: [392, 405, 468, 416, 525, 206, 456, 190, 404, 407, 539, 416, 177, 609, 371, 140, 441, 447] },
      { id: 'gold', name: 'Gold', color: '#d4a017', rating: 72.1, slope: 142, yards: [378, 388, 430, 399, 500, 190, 416, 176, 383, 385, 528, 409, 170, 565, 363, 132, 409, 414] },
      { id: 'silver', name: 'Silver', color: '#a8a9ad', rating: 70.1, slope: 133, yards: [378, 379, 425, 340, 455, 182, 408, 164, 345, 378, 491, 350, 161, 545, 352, 117, 400, 378] },
      { id: 'copper', name: 'Copper', color: '#b87333', rating: 69.2, slope: 128, yards: [360, 348, 390, 327, 425, 168, 367, 114, 312, 298, 470, 342, 158, 530, 342, 100, 343, 370] },
      { id: 'copper-jade', name: 'Copper/Jade', color: '#6b8e5a', rating: 66.0, slope: 124, yards: [284, 272, 329, 300, 425, 168, 317, 114, 312, 298, 470, 289, 158, 454, 342, 100, 343, 290] },
      { id: 'jade', name: 'Jade', color: '#00a86b', rating: 64.5, slope: 117, yards: [284, 272, 329, 300, 394, 130, 317, 99, 233, 257, 419, 289, 113, 454, 263, 95, 293, 290] },
    ], 'gold',
    'USGA NCRDB #13178, BlueGolf and TheGrint.'),
];
