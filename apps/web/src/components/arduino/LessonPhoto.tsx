import { msg, useMessages } from "gt-react";

import type { LessonId } from "./arduinoLessons";
import blink from "./lessonPhotos/blink.webp";
import button from "./lessonPhotos/button.webp";
import distance from "./lessonPhotos/distance.webp";
import fade from "./lessonPhotos/fade.webp";
import knob from "./lessonPhotos/knob.webp";
import melody from "./lessonPhotos/melody.webp";
import servo from "./lessonPhotos/servo.webp";

const PHOTOS: Record<LessonId, readonly [src: string, alt: string]> = {
  blink: [blink, msg("A lit red LED standing on its two legs")],
  button: [button, msg("A small push button with a round cap")],
  fade: [fade, msg("Three red LEDs, from barely lit to fully bright")],
  knob: [knob, msg("A potentiometer: a turning shaft and three legs")],
  distance: [distance, msg("An ultrasonic sensor: two round metal eyes and four pins")],
  servo: [servo, msg("A small servo motor with a white arm on its shaft")],
  melody: [melody, msg("A round black buzzer with a hole in its top")],
};

/** What the part looks like in the hand. The wiring stays in the diagram, never in a photo. */
export function LessonPhoto({ lesson }: { readonly lesson: LessonId }) {
  const m = useMessages();
  const [src, alt] = PHOTOS[lesson];
  return (
    <img
      src={src}
      alt={m(alt)}
      width={1280}
      height={720}
      decoding="async"
      className="aspect-[2/1] h-auto w-full rounded-xl border border-border/70 bg-black object-cover"
    />
  );
}
