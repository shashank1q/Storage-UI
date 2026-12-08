/**
 * Runs `operation` on every item, one after another. A failure does not stop the rest;
 * each one is returned as "<name>: <reason>" so it can be shown together.
 */
export async function applyToAll<T>(
  items: T[],
  operation: (item: T) => Promise<unknown>,
  label: (item: T) => string,
  describeError: (error: unknown) => string = (error) =>
    error instanceof Error ? error.message : 'Failed',
): Promise<string[]> {
  const failures: string[] = []
  for (const item of items) {
    try {
      await operation(item)
    } catch (error) {
      failures.push(`${label(item)}: ${describeError(error)}`)
    }
  }
  return failures
}
