import { createUniqueId } from "solid-js"
import manifest from "../../../manifest.json" with { type: "json" }
import "./brand-splash.css"

export function BrandSplash(props: {
  phone?: boolean
  paused?: boolean
  fading?: boolean
  onDrawEnd?: () => void
  onFadeEnd?: () => void
}) {
  return (
    <div
      data-component="brand-splash"
      data-phone={props.phone}
      data-paused={props.paused}
      data-fading={props.fading}
      aria-hidden="true"
      dir="ltr"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) props.onFadeEnd?.()
      }}
    >
      <BrandLockup onDrawEnd={props.onDrawEnd} />
    </div>
  )
}

export function DesktopBrand() {
  return <BrandLockup tight />
}

function BrandLockup(props: { onDrawEnd?: () => void; tight?: boolean }) {
  const [name, subtitle] = manifest.name.split(" · ")

  return (
    <div class="brand-lockup" dir="ltr">
      <BeanMark tight={props.tight} />
      <b onAnimationEnd={() => props.onDrawEnd?.()}>
        {name}
        <span>{subtitle}</span>
      </b>
    </div>
  )
}

export function BeanMark(props: { tight?: boolean }) {
  const id = createUniqueId()

  return (
    <svg
      viewBox={props.tight ? "18.3 12.2 63.4 75.6" : "0 0 100 100"}
      preserveAspectRatio={props.tight ? "none" : undefined}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${id}-left`} x1=".14" y1="0" x2=".83" y2=".85">
          <stop stop-color="#515153" />
          <stop offset=".44" stop-color="#252527" />
          <stop offset="1" stop-color="#0b0b0c" />
        </linearGradient>
        <linearGradient id={`${id}-right`} x1="0" y1="0" x2=".8" y2="1">
          <stop stop-color="#101011" />
          <stop offset=".57" stop-color="#272729" />
          <stop offset="1" stop-color="#0e0e0f" />
        </linearGradient>
      </defs>
      <g transform="rotate(35 50 50)">
        <g>
          <path fill="#49494b" d="M46 14L47.8 15V77L46 76Z" />
          <path fill={`url(#${id}-left)`} d="M46.5 14A31 31 0 0 0 46.5 76Z" />
          <path stroke="#777" stroke-width=".43" d="M46.5 14V76" />
        </g>
        <g>
          <path fill="#242426" d="M53.5 24L53.5 86L54.5 87A31 31 0 0 0 54.5 25Z" />
          <path fill={`url(#${id}-right)`} d="M53.5 24A31 31 0 0 1 53.5 86Z" />
          <path stroke="#777" stroke-width=".43" d="M53.5 24V86" />
        </g>
      </g>
    </svg>
  )
}
