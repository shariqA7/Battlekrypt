// "a,b,c" from the URL, keeping only the allowed values.
export function pick<T extends string>(value: string | undefined | null, allowed: readonly T[]): T[] {
  return (value ?? "").split(",").filter((v): v is T => (allowed as readonly string[]).includes(v));
}
