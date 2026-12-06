import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BriefingForm } from "@/components/briefing/briefing-form";
import { SAMPLE_BRIEFING } from "@/data/sample-briefing";

function Harness({ onAnalyze = vi.fn(), isAnalyzing = false }) {
  const [briefing, setBriefing] = useState("");
  return (
    <BriefingForm
      briefing={briefing}
      onBriefingChange={setBriefing}
      onLoadExample={() => setBriefing(SAMPLE_BRIEFING)}
      onAnalyze={onAnalyze}
      isAnalyzing={isAnalyzing}
      hasCurrentAnalysis={false}
      onContinue={vi.fn()}
    />
  );
}

describe("BriefingForm", () => {
  it("blocks submission of an empty briefing and explains why", async () => {
    const user = userEvent.setup();
    const onAnalyze = vi.fn();
    render(<Harness onAnalyze={onAnalyze} />);

    await user.click(screen.getByRole("button", { name: /analyze briefing/i }));

    expect(onAnalyze).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/enter a briefing/i);
    const textarea = screen.getByLabelText(/regional briefing/i);
    expect(textarea).toHaveAttribute("aria-invalid", "true");
    expect(textarea).toHaveFocus();
  });

  it("treats whitespace-only input as empty", async () => {
    const user = userEvent.setup();
    const onAnalyze = vi.fn();
    render(<Harness onAnalyze={onAnalyze} />);

    await user.type(screen.getByLabelText(/regional briefing/i), "    ");
    await user.click(screen.getByRole("button", { name: /analyze briefing/i }));

    expect(onAnalyze).not.toHaveBeenCalled();
  });

  it("loads an editable example and submits it", async () => {
    const user = userEvent.setup();
    const onAnalyze = vi.fn();
    render(<Harness onAnalyze={onAnalyze} />);

    await user.click(screen.getByRole("button", { name: /load example/i }));
    const textarea = screen.getByLabelText(/regional briefing/i);
    expect(textarea).toHaveValue(SAMPLE_BRIEFING);

    await user.type(textarea, " Focus on coastal towns.");
    expect(textarea).toHaveValue(`${SAMPLE_BRIEFING} Focus on coastal towns.`);
    expect(
      screen.getByText(`${(SAMPLE_BRIEFING.length + 24).toLocaleString("en-US")} / 5,000`, { exact: false }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /analyze briefing/i }));
    expect(onAnalyze).toHaveBeenCalledTimes(1);
  });

  it("clears the validation error once the user starts typing", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /analyze briefing/i }));
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/regional briefing/i), "A");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("makes the briefing read-only while analysing", () => {
    render(<Harness isAnalyzing />);
    expect(screen.getByLabelText(/regional briefing/i)).toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: /analyze briefing/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /load example/i })).toBeDisabled();
  });
});
