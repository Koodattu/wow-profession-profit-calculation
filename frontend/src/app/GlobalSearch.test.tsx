import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { summary } from "@/test/market-rows";
import GlobalSearch from "./GlobalSearch";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

let answer: (url: URL) => Promise<Response>;
beforeEach(() => {
  push.mockReset();
  answer = async (url) => Response.json({ pets: [], items: [{ ...summary(1, `${url.searchParams.get("q")} ore`), price: 10000 }], recipes: [{ id: 5, name: "Ore bar", professionId: 1, professionName: "Midnight Blacksmithing", icon: null }] });
  vi.stubGlobal("fetch", vi.fn((input: string) => answer(new URL(input))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const box = () => screen.getByRole("combobox", { name: "Search items and recipes" });

test("slash focuses the search, arrows choose a result and Enter opens it", async () => {
  render(<><GlobalSearch /><input aria-label="Other field" /></>);
  fireEvent.keyDown(screen.getByLabelText("Other field"), { key: "/" });
  expect(box()).not.toHaveFocus(); // typing a slash elsewhere stays typing
  fireEvent.keyDown(document.body, { key: "/" });
  expect(box()).toHaveFocus();
  fireEvent.change(box(), { target: { value: "iron" } });
  await screen.findByText("iron ore");
  fireEvent.keyDown(box(), { key: "ArrowDown" });
  fireEvent.keyDown(box(), { key: "ArrowDown" });
  expect(document.getElementById(box().getAttribute("aria-activedescendant")!)).toHaveTextContent("Ore bar");
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(push).toHaveBeenCalledWith("/recipes/5");
  expect(box()).toHaveValue("");
});

test("Enter without a chosen result searches the market", () => {
  render(<GlobalSearch />);
  fireEvent.change(box(), { target: { value: "mana lily" } });
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(push).toHaveBeenCalledWith("/items?search=mana%20lily");
});

test("a late answer for an earlier word is never shown, and a failure is not reported as no results", async () => {
  let finish!: (response: Response) => void;
  answer = () => new Promise((resolve) => { finish = resolve; });
  render(<GlobalSearch />);
  fireEvent.focus(box());
  fireEvent.change(box(), { target: { value: "iron" } });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  answer = async () => { throw new Error("offline"); };
  fireEvent.change(box(), { target: { value: "gold" } });
  await act(async () => finish(Response.json({ pets: [{ itemId: 82800, name: "Iron Starlette", icon: "pet", quality: 3, price: 5 }], items: [{ ...summary(1, "iron ore"), price: 1 }], recipes: [] })));
  expect(screen.queryByText("iron ore")).toBeNull();
  expect(await screen.findByText(/Search failed/)).toBeVisible();
});
