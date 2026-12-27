import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import ItemName, { nameEnd } from "./ItemName";

afterEach(cleanup);

test.each([
  ["Thalassian Competitor's Plate Dunkers", "Plate Dunkers"],
  ["Haranir Phial of Finesse", "of Finesse"],
  ["Enchant Chest - Mark of the Worldsoul", "the Worldsoul"],
  ["Enchant Weapon - Berserker's Rage", "Rage"],
  ["Gleeful Glamour - Blood Elf", "Blood Elf"],
  ["Blue Housing Dye", "Dye"],
])("keeps whole words at the end of %s", (name, end) => {
  expect(name.slice(nameEnd(name)! + 1)).toBe(end);
});

test.each(["Azeroot", "Mana Lily", "Null Voidfish"])("leaves %s in one piece", (name) => {
  expect(nameEnd(name)).toBeNull();
});

test("a split name still reads as the full name", () => {
  render(<button><ItemName>Haranir Phial of Finesse</ItemName></button>);
  expect(screen.getByRole("button", { name: "Haranir Phial of Finesse" })).toBeVisible();
});
