import { lazy } from 'react';

const load = () => import('./SchoolWeaknessView');
export const SchoolWeaknessView = lazy(() => load().then(module => ({ default: module.SchoolWeaknessView })));

export function warmSchoolWeakness() {
  void load().catch(() => { /* The regular lazy import handles navigation errors. */ });
}
