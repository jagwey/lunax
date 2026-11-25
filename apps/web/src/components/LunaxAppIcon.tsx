// The production crimson crescent Lunax app icon, whatever this build's channel.
import appIconUrl from "../../../../assets/prod/lunax-black-web-apple-touch-180.png";

export function LunaxAppIcon(props: { readonly className?: string }) {
  return <img src={appIconUrl} alt="" className={props.className} />;
}
