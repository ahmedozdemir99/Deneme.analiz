import type { BranchResult } from './branchAnalysis';
import { mergeTopicResults } from './branchImportSupport';

export function mergeBranchResult(previous: BranchResult, incoming: BranchResult): BranchResult {
  const counts = ['correct', 'incorrect', 'blank'] as const;
  const conflict = counts.some((key) => previous[key] !== null && incoming[key] !== null && previous[key] !== incoming[key]);
  const mergedCount = counts.reduce((sum, key) => sum + (previous[key] ?? incoming[key] ?? 0), 0);
  if (conflict || mergedCount > previous.questionCount || previous.questionCount !== incoming.questionCount ||
      Math.abs(previous.net - incoming.net) > 0.015 ||
      Object.entries(incoming.items ?? {}).some(([key, value]) =>
        previous.items?.[Number(key)] !== undefined && previous.items[Number(key)] !== value)) {
    throw new Error('Aynı öğrenciye ait branş sonuçları birbiriyle uyuşmuyor.');
  }
  const outcomes = mergeTopicResults(previous.outcomes ?? [], incoming.outcomes ?? []);
  const items = { ...previous.items, ...incoming.items };
  return { ...previous, correct: previous.correct ?? incoming.correct,
    incorrect: previous.incorrect ?? incoming.incorrect, blank: previous.blank ?? incoming.blank,
    outcomes: outcomes.length ? outcomes : undefined, items: Object.keys(items).length ? items : undefined };
}
