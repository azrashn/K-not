/** Change counter per course. The cached material list (knowledge.service) is keyed with it, so one
 *  `courseChanged(course)` makes every older cached list of that course unreachable. Whoever changes what
 *  materials() reads (files, documents, videos, transcript fixes) calls it. Single instance, no persistence. */
const generation = new Map<string, number>();
export const courseGeneration = (course: string) => generation.get(course) ?? 0;
export const courseChanged = (course: string) => {
  generation.set(course, courseGeneration(course) + 1);
};
