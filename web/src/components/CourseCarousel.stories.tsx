import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { expect, fn, within } from "storybook/test";
import type { ComponentProps } from "react";
import { CourseCarousel } from "./CourseCarousel";

const courses: ComponentProps<typeof CourseCarousel>["courses"] = [
  {
    id: "science-english",
    subject: "科学技術英語",
    unit: "Unit 1　基本構文",
    started: true,
    onStart: fn(),
  },
  {
    id: "control-engineering-1b",
    subject: "制御工学IB",
    unit: "Unit 1　Pythonとグラフの基礎",
    theme: "blue",
    icon: "activity",
    artwork: "/lesson-media/waveform.webp",
    started: false,
    onStart: fn(),
  },
  {
    id: "electromagnetics-2b",
    subject: "電磁気学ⅡB",
    unit: "Unit 1　電流と抵抗",
    theme: "teal",
    icon: "activity",
    artwork: "/lesson-media/em-field-lines.webp",
    started: false,
    onStart: fn(),
  },
  {
    id: "electric-circuits-2b",
    subject: "電気回路ⅡB",
    unit: "Unit 1　RL回路の立ち上がり",
    theme: "blue",
    icon: "activity",
    artwork: "/lesson-media/ec-cover.webp",
    started: false,
    onStart: fn(),
  },
  {
    id: "applied-math-1b",
    subject: "応用数学ⅠB",
    unit: "Unit 1　偏導関数と等高線",
    theme: "teal",
    icon: "book",
    artwork: "/lesson-media/am-cover.webp",
    started: false,
    onStart: fn(),
  },
  {
    id: "physics-1b",
    subject: "物理学ⅠB",
    unit: "Unit 1　保存力とポテンシャル",
    theme: "blue",
    icon: "activity",
    artwork: "/lesson-media/ph-cover.webp",
    started: false,
    onStart: fn(),
  },
];

const meta = {
  title: "Learn/CourseCarousel",
  component: CourseCarousel,
  args: { courses, subjectId: courses[0].id, onSelect: fn() },
  render: function Carousel(args) {
    const [subjectId, setSubjectId] = useState(args.subjectId);
    return <CourseCarousel {...args} subjectId={subjectId} onSelect={setSubjectId} />;
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 960, marginInline: "auto" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CourseCarousel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MultipleSubjects: Story = {
  play: async ({ canvas, userEvent }) => {
    const picker = canvas.getByRole("button", { name: /^教科$/ });
    await expect(canvas.getByRole("heading", { level: 1, name: courses[0].subject })).toBeVisible();
    await userEvent.click(picker);
    const pickerDialog = canvas.getByRole("dialog", { name: "教科を選ぶ" });
    await expect(pickerDialog).toHaveAttribute("closedby", "any");
    const dialog = within(pickerDialog);
    await expect(dialog.getByRole("button", { name: courses[0].subject })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(dialog.getByRole("button", { name: "閉じる" }));
    await expect(picker).toHaveFocus();
    await userEvent.click(picker);
    await userEvent.click(dialog.getByRole("button", { name: courses[1].subject }));
    await expect(picker).toHaveFocus();
    await expect(canvas.getByRole("heading", { level: 1, name: courses[1].subject })).toBeVisible();
    await expect(canvas.queryByRole("heading", { level: 1, name: courses[0].subject })).toBeNull();
  },
};

export const LastSubject: Story = {
  args: { subjectId: "physics-1b" },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("button", { name: "次の教科" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.click(canvas.getByRole("button", { name: /^教科$/ }));
    const dialog = within(canvas.getByRole("dialog", { name: "教科を選ぶ" }));
    await expect(dialog.getByRole("button", { name: "物理学ⅠB" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(dialog.getByRole("button", { name: "応用数学ⅠB" }));
    await expect(canvas.getByRole("heading", { name: "応用数学ⅠB" })).toBeVisible();
  },
};

export const SingleSubject: Story = {
  args: { courses: [courses[0]] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent(courses[0].subject);
    await expect(canvas.queryByRole("button", { name: /^教科$/ })).toBeNull();
  },
};
