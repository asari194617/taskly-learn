import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { type ComponentProps, useState } from "react";
import { expect, fn, within } from "storybook/test";
import { Select } from "./Select";

const options = [
  { value: "english", label: "科学技術英語" },
  { value: "control", label: "制御工学IB" },
];

function ControlledSelect(args: ComponentProps<typeof Select>) {
  const [value, setValue] = useState(args.value);
  return (
    <Select
      {...args}
      value={value}
      onChange={(next) => {
        args.onChange(next);
        setValue(next);
      }}
    />
  );
}

const meta = {
  title: "Learn/Select",
  component: Select,
  args: { label: "科目", options, value: "english", onChange: fn() },
  decorators: [
    (Story) => (
      <div style={{ minHeight: 230 }}>
        <Story />
        <button type="button" style={{ marginTop: 16 }}>
          次の項目
        </button>
      </div>
    ),
  ],
  render: (args) => <ControlledSelect key={args.value} {...args} />,
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = {
  play: async ({ canvas, userEvent }) => {
    const select = canvas.getByRole("combobox", { name: "科目" });
    await userEvent.click(select);
    const list = canvas.getByRole("listbox", { name: "科目" });
    await expect(within(list).getByRole("option", { selected: true })).toHaveTextContent(
      "科学技術英語",
    );
    await expect(select).toHaveAttribute("aria-expanded", "true");
  },
};

export const PointerSelection: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const select = canvas.getByRole("combobox", { name: "科目" });
    await userEvent.click(select);
    await userEvent.click(canvas.getByRole("option", { name: "制御工学IB" }));
    await expect(args.onChange).toHaveBeenCalledOnce();
    await expect(args.onChange).toHaveBeenCalledWith("control");
    await expect(select).toHaveTextContent("制御工学IB");
    await expect(select).toHaveFocus();

    await userEvent.click(select);
    await userEvent.click(canvas.getByRole("option", { selected: true }));
    await expect(args.onChange).toHaveBeenCalledOnce();
    await userEvent.click(select);
    await userEvent.click(canvas.getByRole("button", { name: "次の項目" }));
    await expect(select).toHaveAttribute("aria-expanded", "false");
  },
};

export const KeyboardSelection: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const select = canvas.getByRole("combobox", { name: "科目" });
    await userEvent.tab();
    await expect(select).toHaveFocus();
    await expect(getComputedStyle(select).outlineStyle).toBe("solid");

    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    const english = canvas.getByRole("option", { name: "科学技術英語" });
    const control = canvas.getByRole("option", { name: "制御工学IB" });
    await expect(select).toHaveAttribute("aria-activedescendant", control.id);
    await expect(english).toHaveAttribute("aria-selected", "true");
    await expect(getComputedStyle(control).outlineStyle).toBe("solid");
    await expect(getComputedStyle(english).outlineStyle).toBe("none");
    await userEvent.keyboard("{Escape}");
    await expect(select).toHaveAttribute("aria-expanded", "false");
    await expect(select).toHaveFocus();
    await expect(args.onChange).not.toHaveBeenCalled();

    await userEvent.keyboard("{Enter}{End}{ArrowUp}{ArrowDown} ");
    await expect(select).toHaveTextContent("制御工学IB");
    await userEvent.keyboard("{Home}{Tab}");
    await expect(select).toHaveTextContent("科学技術英語");
    await expect(canvas.getByRole("button", { name: "次の項目" })).toHaveFocus();
  },
};

export const Typeahead: Story = {
  args: {
    options: [
      ...options,
      { value: "english-a", label: "English" },
      { value: "english-b", label: "Engineering" },
    ],
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab();
    await userEvent.keyboard("zEngi{Enter}");
    const select = canvas.getByRole("combobox", { name: "科目" });
    await expect(select).toHaveTextContent("Engineering");
  },
};

export const Empty: Story = {
  args: { options: [], value: "" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "科目" })).toBeDisabled();
  },
};
