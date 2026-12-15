import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

it.each([
  ["hu", "How do I edit my profile?", "hu"],
  ["en", "Hogyan szerkeszthetem a profilomat?", "en"],
  ["fr", "How do I edit my profile?", "en"],
])("sends the resolved app language for %s", async (language, question, locale) => {
  await i18n.changeLanguage(language);
  mocks.ask.mockResolvedValue({ answer: "Answer" });
  render(
    <MemoryRouter>
      <QuickActions />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: i18n.t("actions.support") }));
  fireEvent.change(screen.getByPlaceholderText(i18n.t("actions.message")), {
    target: { value: question },
  });
  fireEvent.click(screen.getByRole("button", { name: i18n.t("actions.send") }));
  await waitFor(() => expect(mocks.ask).toHaveBeenCalledWith(question, locale));
});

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
