type DietLabel = "yes" | "no" | "unknown";

export interface DietProfile {
  vegan: DietLabel;
  vegetarian: DietLabel;
  contains: ("meat" | "fish")[];
  halal?: "yes" | "no";
  kosher?: "yes" | "no";
}
