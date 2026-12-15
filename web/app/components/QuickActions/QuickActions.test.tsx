import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import QuickActions from "./QuickActions";

const mocks = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock("../../hooks/useAuthSession", () => ({
  default: () => ({ isAuthenticated: false }),
}));
vi.mock("../../utils/support-api", () => ({
  askPublicSupportQuestion: mocks.ask,
}));

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage("hu");
});
afterEach(cleanup);

it("reports a temporary failure and restores the question for retry", async () => {
  mocks.ask.mockRejectedValue(new Error("rate limited"));
  render(
    <MemoryRouter>
      <QuickActions />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: i18n.t("actions.support") }));
  const input = screen.getByPlaceholderText(i18n.t("actions.message"));
  fireEvent.change(input, { target: { value: "Mikor próbálhatom újra?" } });
  fireEvent.click(screen.getByRole("button", { name: i18n.t("actions.send") }));
  expect(await screen.findByText(i18n.t("actions.supportUnavailable"))).toBeTruthy();
  expect((input as HTMLInputElement).value).toBe("Mikor próbálhatom újra?");
});
