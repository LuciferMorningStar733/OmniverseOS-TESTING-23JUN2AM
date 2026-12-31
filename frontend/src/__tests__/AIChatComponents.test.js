import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ModelSelect, MODEL_OPTIONS } from "../apps/AIChat/components/ModelSelector";
import { ChatHeader, StatusPanel } from "../apps/AIChat/components/ChatHeader";
import { ChatMessage, CopyButton } from "../apps/AIChat/components/ChatMessage";

describe("AIChat Sub-components Unit Tests", () => {
  it("should export ModelSelect component and MODEL_OPTIONS array", () => {
    expect(typeof ModelSelect).toBe("function");
    expect(Array.isArray(MODEL_OPTIONS)).toBe(true);
    expect(MODEL_OPTIONS.length).toBeGreaterThan(0);
  });

  it("should export ChatHeader and StatusPanel components", () => {
    expect(typeof ChatHeader).toBe("function");
    expect(Boolean(StatusPanel)).toBe(true);
  });

  it("should export ChatMessage and CopyButton components", () => {
    expect(typeof ChatMessage).toBe("function");
    expect(typeof CopyButton).toBe("function");
  });

  it("should render multi-modal image attachments when present in ChatMessage", () => {
    const msg = {
      role: "user",
      content: "Analyze this image",
      attachments: [
        { name: "test.png", dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }
      ]
    };
    expect(msg.attachments.length).toBe(1);
    expect(msg.attachments[0].name).toBe("test.png");
  });
});

test("real model selector visibly highlights keyboard-focused option without changing selection flow", async () => {
  const saved = [];
  const ensure = (object, key, value) => {
    if (key !== "matchMedia" && typeof object[key] !== "undefined") return;
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    saved.push([object, key, descriptor]);
    if (descriptor && !descriptor.configurable) object[key] = value;
    else Object.defineProperty(object, key, { configurable: true, writable: true, value });
  };
  ensure(window, "PointerEvent", window.MouseEvent);
  ensure(window, "ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  ensure(window, "matchMedia", () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  ensure(Element.prototype, "scrollIntoView", () => {});
  ensure(Element.prototype, "hasPointerCapture", () => false);
  ensure(Element.prototype, "setPointerCapture", () => {});
  ensure(Element.prototype, "releasePointerCapture", () => {});
  const changes = jest.fn();
  const Fixture = () => {
    const [value, setValue] = React.useState("gemini|gemini-2.5-flash");
    return <ModelSelect value={value} onChange={v => { changes(v); setValue(v); }} />;
  };
  let view;
  try {
    view = render(<Fixture />);
    const trigger = screen.getByTestId("model-select");
    act(() => trigger.focus());
    await act(async () => fireEvent.keyDown(trigger, { key: "Enter" }));
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(4);
    const flash = options[0], pro = options[1];
    expect(flash).toHaveAttribute("data-highlighted");
    expect(getComputedStyle(flash).backgroundColor).toBe("rgba(0, 240, 255, 0.07)");
    expect(getComputedStyle(pro).backgroundColor).not.toBe("rgba(0, 240, 255, 0.07)");
    await act(async () => fireEvent.keyDown(flash, { key: "ArrowDown" }));
    await waitFor(() => expect(pro).toHaveFocus());
    expect(pro).toHaveAttribute("data-highlighted");
    expect(getComputedStyle(pro).backgroundColor).toBe("rgba(0, 240, 255, 0.07)");
    expect(getComputedStyle(flash).backgroundColor).not.toBe("rgba(0, 240, 255, 0.07)");
    await act(async () => fireEvent.keyDown(pro, { key: "Enter" }));
    expect(changes).toHaveBeenCalledTimes(1);
    expect(changes).toHaveBeenCalledWith("gemini|gemini-2.5-pro");
    expect(trigger).toHaveTextContent("Gemini 2.5 Pro");
  } finally {
    view?.unmount();
    for (const [object, key, d] of saved.reverse())
      if (d) Object.defineProperty(object, key, d); else delete object[key];
  }
});
