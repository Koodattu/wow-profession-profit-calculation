import { expect, test } from "vitest";
import { shortenName } from "./ItemName";

const within = (characters: number) => (text: string) => text.length <= characters;

test.each([
  ["Thalassian Competitor's Plate Dunkers", 26, "Thalassian… Plate Dunkers"],
  ["Thalassian Competitor's Cloth Cuffs", 27, "Thalassian Com… Cloth Cuffs"],
  ["Thalassian Missive of the Harmonious", 32, "Thalassian Missive… Harmonious"],
  ["Enchant Weapon - Berserker's Rage", 24, "Enchan… Berserker's Rage"],
  ["Enchant Chest - Mark of the Worldsoul", 31, "Enchant Chest - Mark… Worldsoul"],
  ["Silvermoon Health Potion", 16, "Silvermo… Potion"],
])("shortens %s to %i characters without scraps of words", (name, width, expected) => {
  expect(shortenName(name, within(width))).toBe(expected);
});

test("keeps both ends when not even the last word fits", () => {
  expect(shortenName("Transmogrification", within(9))).toBe("Tran…tion");
  expect(shortenName("Null Voidfish", within(9))).toBe("Null…fish");
});

test("never returns more than fits", () => {
  for (const name of ["Thalassian Competitor's Plate Dunkers", "Enchant Shoulders - Amirdrassil's Grace", "Haranir Phial of Finesse", "Azeroot"]) {
    for (let width = 3; width < name.length; width++) expect(shortenName(name, within(width)).length).toBeLessThanOrEqual(width);
  }
});
