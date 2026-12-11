import type { CSSProperties, ReactNode } from "react";
import { cn } from "../../lib/cn";

/*
 * Liquid glass, after the 21st.dev "liquid-glass" component: a backdrop
 * layer blurred and bent by an SVG displacement filter, a white tint and
 * inset specular highlights, with content on top so text stays sharp.
 *
 * The layers live in the `dash-glass` / `dash-tile` utilities
 * (styles/index.css) so any element can take the effect with one class;
 * <GlassFilter /> must be rendered once on the page for the distortion.
 * Browsers without SVG filters on HTML keep the blur, tint and highlights.
 */

/** The distortion filter the glass layers reference as url(#glass-distortion). */
export function GlassFilter() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      className="pointer-events-none absolute size-0 overflow-hidden"
    >
      <filter
        id="glass-distortion"
        x="0%"
        y="0%"
        width="100%"
        height="100%"
        filterUnits="objectBoundingBox"
      >
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.001 0.005"
          numOctaves="1"
          seed="17"
          result="turbulence"
        />
        <feComponentTransfer in="turbulence" result="mapped">
          <feFuncR type="gamma" amplitude="1" exponent="10" offset="0.5" />
          <feFuncG type="gamma" amplitude="0" exponent="1" offset="0" />
          <feFuncB type="gamma" amplitude="0" exponent="1" offset="0.5" />
        </feComponentTransfer>
        <feGaussianBlur in="turbulence" stdDeviation="3" result="softMap" />
        <feSpecularLighting
          in="softMap"
          surfaceScale="5"
          specularConstant="1"
          specularExponent="100"
          lightingColor="white"
          result="specLight"
        >
          <fePointLight x="-200" y="-200" z="300" />
        </feSpecularLighting>
        <feComposite
          in="specLight"
          operator="arithmetic"
          k1="0"
          k2="1"
          k3="1"
          k4="0"
          result="litImage"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="softMap"
          scale="200"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  );
}

/** A liquid-glass surface for any content. */
export function GlassEffect({
  children,
  className,
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div className={cn("dash-glass relative", className)} style={style}>
      {children}
    </div>
  );
}
