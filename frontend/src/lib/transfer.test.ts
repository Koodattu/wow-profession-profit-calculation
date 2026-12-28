import { expect, test } from "vitest";
import { readTransfer, writeTransfer } from "./transfer";

const lists = { watched: [{ itemId: 82800, pet: "Crèche Cat 🐈", target: 5 }], plan: [{ recipeId: 1, scenarioKey: "rank:1:1", crafts: 3 }] };

test("a code brings both lists over, also after a chat broke it into lines", () => {
  const code = writeTransfer(lists);
  expect(code).toMatch(/^copper1\.[\w-]+$/);
  expect(readTransfer(code)).toEqual(lists);
  expect(readTransfer(`  ${code.slice(0, 20)}\n${code.slice(20)} `)).toEqual(lists);
});

test("anything else is refused", () => {
  const code = writeTransfer(lists);
  expect(readTransfer(code.slice(0, -9))).toBe("damaged");
  expect(readTransfer("hello")).toBe("damaged");
  expect(readTransfer(`copper1.${btoa(JSON.stringify({ game: "retail", watched: 1, plan: [] }))}`)).toBe("damaged");
  expect(readTransfer(`copper1.${btoa(JSON.stringify({ game: "forever", watched: [], plan: [] }))}`)).toBe("other-game");
});
