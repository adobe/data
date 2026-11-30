/** Every key of any member of a union. */
type KeysOf<T> = T extends unknown ? keyof T : never;

/**
 * Each field of `T` that `Allowed` doesn't declare becomes an error naming it: a generic `const` parameter skips
 * TypeScript's excess property check, so an unknown field would otherwise type-check.
 */
export type Known<T, Allowed> = { readonly [K in Exclude<keyof T, KeysOf<Allowed>>]: { readonly "error: not a field of this declaration": K } };
