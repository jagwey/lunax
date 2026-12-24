import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ARDUINO_BOARDS } from "./arduinoBoards";
import { LessonsView } from "./LessonsView";

it("shows the photo of the part that the open lesson is about", async () => {
  await using _screen = await render(
    <LessonsView board={ARDUINO_BOARDS[0]!} onUse={vi.fn()} onAsk={vi.fn()} canAsk />,
  );
  const photo = page.getByRole("img", { name: "A lit red LED standing on its two legs" });
  await expect.element(photo).toBeVisible();
  await expect.poll(() => (photo.element() as HTMLImageElement).naturalWidth).toBe(1280);

  await page.getByRole("button", { name: /Turn a servo$/ }).click();

  const servo = page.getByRole("img", {
    name: "A small servo motor with a white arm on its shaft",
  });
  await expect.element(servo).toBeVisible();
  await expect.element(photo).not.toBeInTheDocument();
});
