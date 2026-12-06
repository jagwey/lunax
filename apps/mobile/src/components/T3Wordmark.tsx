import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg
      accessibilityLabel="Lunax"
      height={props.height}
      width={props.height}
      viewBox="0 0 100 100"
    >
      <ThemedPath
        d="M79.13 25.52A42 42 0 1 0 79.13 74.48A33 33 0 1 1 79.13 25.52Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
      <ThemedPath
        d="M64 25A29.48 29.48 0 0 1 76 82A33.57 33.57 0 0 0 64 25Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
      <ThemedPath
        d="M57 26Q59.2 47.5 78 50Q59.2 52.5 57 74Q54.8 52.5 36 50Q54.8 47.5 57 26Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
