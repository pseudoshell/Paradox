export type RepositoryDoubleHandlers<Repository extends object> = Partial<{
  [Method in keyof Repository]: Repository[Method];
}>;

export class UnexpectedRepositoryCallError extends Error {
  readonly repositoryName: string;
  readonly methodName: string;

  constructor(
    repositoryName: string,
    methodName: string,
  ) {
    super(`Unexpected ${repositoryName}.${methodName} test call.`);
    this.name = 'UnexpectedRepositoryCallError';
    this.repositoryName = repositoryName;
    this.methodName = methodName;
  }
}

/**
 * Creates a strict test double whose behavior is supplied entirely by the test.
 * Missing methods fail immediately instead of recreating production rules in
 * memory and drifting away from the PostgreSQL implementation.
 */
export function createRepositoryDouble<Repository extends object>(
  repositoryName: string,
  handlers: RepositoryDoubleHandlers<Repository> = {},
): Repository {
  const configuredHandlers = Object.freeze({ ...handlers });

  return new Proxy(configuredHandlers, {
    get(target, property, receiver) {
      if (Object.prototype.hasOwnProperty.call(target, property)) {
        return Reflect.get(target, property, receiver);
      }
      if (typeof property !== 'string') return undefined;

      return async () => {
        throw new UnexpectedRepositoryCallError(repositoryName, property);
      };
    },
  }) as Repository;
}
