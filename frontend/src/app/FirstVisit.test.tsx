import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { selectedRealm } from "@/lib/selected-realm";
import { start } from "@/lib/start";
import FirstVisit from "./FirstVisit";

const realms = [
  { connected_realm_id: 1, realms: [{ name: "Dentarg" }, { name: "Tarren Mill" }] },
  { connected_realm_id: 2, realms: [{ name: "Kazzak" }] },
];
beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(realms)));
  await selectedRealm.retry();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const page = () => render(<FirstVisit><p>Front page</p></FirstVisit>);

test("picking a realm opens the front page with it, and it is not asked again", () => {
  const view = page();
  expect(screen.queryByText("Front page")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search realms" }), { target: { value: "tarrenmill" } });
  expect(within(screen.getByRole("list", { name: "Matching realms" })).getAllByRole("button")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Dentarg / Tarren Mill" }));
  expect(screen.getByText("Front page")).toBeVisible();
  expect(selectedRealm.getSnapshot().selectedId).toBe(1);
  expect(localStorage.getItem("copper-game-v1")).toBe("retail");
  view.unmount();
  page();
  expect(screen.getByText("Front page")).toBeVisible();
});

test("a Forever auction house is saved for the other site, which opens next", () => {
  expect(start("forever", 113)).toBe("/forever");
  expect(localStorage.getItem("copper-forever-house-v1")).toBe("113");
  expect(localStorage.getItem("copper-game-v1")).toBe("forever");
  expect(localStorage.getItem("wow-selected-connected-realm")).toBeNull();
});

test("skipping, or picking a realm at the top, also ends the question", () => {
  const view = page();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(screen.getByText("Front page")).toBeVisible();
  view.unmount();
  localStorage.clear();
  page();
  expect(screen.queryByText("Front page")).toBeNull();
  act(() => selectedRealm.select(2));
  expect(screen.getByText("Front page")).toBeVisible();
});

test("realms that did not load can be asked for again", async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
  await selectedRealm.retry();
  page();
  expect(screen.getByRole("alert")).toHaveTextContent("Realms did not load.");
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
  expect(screen.getByRole("button", { name: "Kazzak" })).toBeVisible();
});
