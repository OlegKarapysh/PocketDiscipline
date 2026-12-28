export interface ColorRole {
  readonly name: string;
  // Both are CSS values, so a swatch shows the token itself and not a copy of its colour.
  readonly background: string;
  readonly ink: string;
}
