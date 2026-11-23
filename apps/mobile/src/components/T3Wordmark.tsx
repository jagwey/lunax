import type { ColorValue } from "react-native";
import Svg, { Circle, Defs, Mask, Rect } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedCircle = withUniwind(Circle);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg accessibilityLabel="Lunax" height={props.height} width={props.height} viewBox="0 0 64 64">
      <Defs>
        <Mask id="lunax-mobile-crescent">
          <Rect width="64" height="64" fill="white" />
          <Circle cx="40" cy="25" r="20" fill="black" />
        </Mask>
      </Defs>
      <ThemedCircle
        cx="31"
        cy="33"
        r="23"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        mask="url(#lunax-mobile-crescent)"
      />
      <ThemedCircle
        cx="43"
        cy="22"
        r="5.5"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
