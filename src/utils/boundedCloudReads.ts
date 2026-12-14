/** Keep atomic archive transactions from issuing an unbounded wave of reads. */
export async function boundedCloudReads<T, R>(
  inputs: readonly T[], read: (input: T) => Promise<R>, maxInFlight = 8,
): Promise<R[]> {
  if (!Number.isInteger(maxInFlight) || maxInFlight < 1) throw new Error('Invalid read concurrency');
  const result: R[] = [];
  for (let from = 0; from < inputs.length; from += maxInFlight) {
    result.push(...await Promise.all(inputs.slice(from, from + maxInFlight).map(read)));
  }
  return result;
}
