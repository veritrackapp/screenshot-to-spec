import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CheckoutForm } from "@/components/checkout/CheckoutForm";

// jsdom lacks a few browser APIs that Radix's Select uses to open its list.
beforeAll(() => {
  const proto = window.HTMLElement.prototype as unknown as {
    hasPointerCapture?: () => boolean;
    setPointerCapture?: () => void;
    releasePointerCapture?: () => void;
    scrollIntoView?: () => void;
  };
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => {};
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(cleanup);

function chooseCountry(name: string) {
  const trigger = screen.getByRole("combobox", { name: "Country" });
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  fireEvent.click(within(screen.getByRole("listbox")).getByText(name));
}

describe("CheckoutForm country selector", () => {
  it("starts on Nigeria, with the NIPOST example and the Nigerian samples", () => {
    render(<CheckoutForm pending={false} onSubmit={() => {}} />);
    expect(screen.getByRole("combobox", { name: "Country" })).toHaveTextContent("Nigeria");
    expect(screen.getByPlaceholderText("FC 02 A09 DB 09")).toBeInTheDocument();
    expect(screen.getByText("Use my location to fill the address")).toBeInTheDocument();
    expect(screen.getByText("Clean match, Wuse II")).toBeInTheDocument();
  });

  it("switching country changes the example and hides the Nigeria-only extras", () => {
    render(<CheckoutForm pending={false} onSubmit={() => {}} />);
    chooseCountry("France");
    expect(screen.getByRole("combobox", { name: "Country" })).toHaveTextContent("France");
    expect(screen.getByPlaceholderText("75001")).toBeInTheDocument();
    expect(screen.queryByText("Use my location to fill the address")).not.toBeInTheDocument();
    expect(screen.queryByText("Clean match, Wuse II")).not.toBeInTheDocument();
    expect(screen.getByLabelText("State / region")).toBeInTheDocument();
  });

  it("clears the postcode when the country changes", () => {
    render(<CheckoutForm pending={false} onSubmit={() => {}} />);
    fireEvent.change(screen.getByLabelText("Postcode"), { target: { value: "FC02A09DB09" } });
    chooseCountry("United States");
    expect(screen.getByLabelText("Postcode")).toHaveValue("");
  });

  it("rejects a Nigerian-format code for another country with that country's example", () => {
    const onSubmit = vi.fn();
    render(<CheckoutForm pending={false} onSubmit={onSubmit} />);
    chooseCountry("France");
    fireEvent.change(screen.getByLabelText("Postcode"), { target: { value: "01001CEDEX" } });
    fireEvent.click(screen.getByRole("button", { name: /check address/i }));
    expect(screen.getByText("Use the France format, e.g. 75001.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits a good code with its country", () => {
    const onSubmit = vi.fn();
    render(<CheckoutForm pending={false} onSubmit={onSubmit} />);
    chooseCountry("United States");
    fireEvent.change(screen.getByLabelText("Postcode"), { target: { value: "90210" } });
    fireEvent.click(screen.getByRole("button", { name: /check address/i }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ country: "US", postcode: "90210" }),
    );
  });

  it("still rejects a bad Nigerian code with the NIPOST message", () => {
    render(<CheckoutForm pending={false} onSubmit={() => {}} />);
    fireEvent.change(screen.getByLabelText("Postcode"), { target: { value: "90210" } });
    fireEvent.click(screen.getByRole("button", { name: /check address/i }));
    expect(screen.getByText(/11-character NIPOST format/)).toBeInTheDocument();
  });
});
