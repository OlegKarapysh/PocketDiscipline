// A difficulty the statement shows a task had.
export interface JarDifficultySpec {
  name: string;
  baseReward: number;
  // A reward tier's name is a range that moves with the rows it was seen in, so a tier is matched
  // to an existing difficulty by its reward as well.
  tiered: boolean;
}
