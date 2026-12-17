import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { IncompleteDataTag } from "@/modules/membership/ui/incomplete-data-tag";

afterEach(cleanup);

describe("IncompleteDataTag", () => {
  it("renders nothing when nothing is missing", () => {
    const { container } = render(<IncompleteDataTag missing={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("a press toggles the explanation inline and aria-expanded", () => {
    render(<IncompleteDataTag missing={["curso", "turma"]} />);
    const button = screen.getByRole("button", { name: "Dados incompletos" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(/Falta preencher/)).toBeNull();
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/Falta preencher: curso e turma\./)).toBeTruthy();
    fireEvent.click(button);
    expect(screen.queryByText(/Falta preencher/)).toBeNull();
  });
});
