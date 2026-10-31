import { publicReviewAssets } from '../src/public-review.ts';

export const publicReviewReleasePaths = [...publicReviewAssets.map(path => path.slice(1)), '_worker.js', '_routes.json', 'index.html'].sort();
export const publicReviewRoutes = { version: 1, include: ['/*'], exclude: [] };

/** Direct Upload must contain only a complete root-level advanced-mode release. */
export function validatePublicReviewRelease(files: { path: string; bytes: number }[], routes: unknown): void {
  const paths = files.map(file => file.path).sort();
  if (JSON.stringify(paths) !== JSON.stringify(publicReviewReleasePaths)) throw new Error('Public release files differ from the exact approved package.');
  if (files.length > 1000 || files.some(file => !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 25 * 1024 * 1024)) throw new Error('Public release exceeds Direct Upload limits or contains an empty file.');
  if (JSON.stringify(routes) !== JSON.stringify(publicReviewRoutes)) throw new Error('Every Pages request must pass through the public Worker.');
}
