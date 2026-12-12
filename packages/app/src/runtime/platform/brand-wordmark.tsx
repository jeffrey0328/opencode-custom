import { appName } from "./brand"

/** The last mark takes the same drag handle as the original wordmark's final letter. */
export function BrandWordmark(props: {
  class?: string
  label?: (element: SVGGElement) => void
  mark?: (element: SVGGElement) => void
  notch?: (element: SVGRectElement) => void
}) {
  return (
    <svg viewBox="0 0 234 42" class={props.class} fill="currentColor" aria-hidden="true">
      <g ref={props.label}>
        <text
          x="2"
          y="31"
          font-size="28"
          font-weight="600"
          textLength="191"
          lengthAdjust="spacingAndGlyphs"
          direction="ltr"
        >
          {appName}
        </text>
      </g>
      <g ref={props.mark}>
        <path
          transform="translate(219 21) rotate(35) scale(.42) translate(-50 -50)"
          d="M46.5 14A31 31 0 0 0 46.5 76ZM53.5 24A31 31 0 0 1 53.5 86Z"
        />
        <rect
          ref={props.notch}
          x="224.6"
          y="8.6"
          width="3.8"
          height="3.8"
          fill="var(--v2-background-bg-base)"
          opacity="0"
        />
      </g>
    </svg>
  )
}
