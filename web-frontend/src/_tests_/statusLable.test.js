import { describe, it, expect } from "vitest";
import { statusLabel } from "../utils/statusLabel.js";

describe("statusLabel", () => {
  it('maps InProgress to "In Progress"', () => {
    expect(statusLabel("InProgress")).toBe("In Progress");
  });

  it("passes Submitted through unchanged", () => {
    expect(statusLabel("Submitted")).toBe("Submitted");
  });

  it("passes Assigned through unchanged", () => {
    expect(statusLabel("Assigned")).toBe("Assigned");
  });

  it("passes Resolved through unchanged", () => {
    expect(statusLabel("Resolved")).toBe("Resolved");
  });

  it("passes Rejected through unchanged", () => {
    expect(statusLabel("Rejected")).toBe("Rejected");
  });

  it("passes unknown strings through unchanged", () => {
    expect(statusLabel("SomethingElse")).toBe("SomethingElse");
  });
});
