// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A type as written, without `readonly`, as every value the map shows is immutable. */
export const plain = (type: string): string => type.replace(/\breadonly\s+/g, "");
