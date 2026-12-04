/**
 * What the installed tailwindcss, version 4.3.5, compiles its own
 * utilities to, for the utilities style conversion writes: every static
 * utility that is plain declarations on its own class, and every functional
 * root that writes one property whatever the type of its value. Values are
 * those of Tailwind's default theme, written out. A third table lists the
 * default theme's variables by namespace, with the roots whose utility of
 * such a variable declares exactly a reference to it. Generated from the
 * package; a test holds the tables to what the installed package compiles.
 */

/** A functional root that writes one property. */
export interface TailwindFunctionalRoot {
  /** The property the root writes. */
  property: string;
  /**
   * Whether a number is a multiple of the spacing unit (`ms-4`), and
   * whether the root has a negative form (`-ms-4`).
   */
  spacing?: "positive" | "signed";
  /** The values the default theme names, by their suffix. */
  values?: Readonly<Record<string, string>>;
}

/** A namespace of theme variables, such as `--color`. */
export interface TailwindThemeNamespace {
  /**
   * The roots whose utility of a variable of the namespace declares
   * exactly `var()` of it, each with the property it declares:
   * `bg` writes `background-color: var(--color-zinc-900)` as `bg-zinc-900`.
   */
  roots: Readonly<Record<string, string>>;
  /** The default theme's variables of the namespace, by their suffix. */
  values: readonly string[];
}

/** Each static utility with the declarations it compiles to. */
export const TAILWIND_STATIC_UTILITIES: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = {
  "-bottom-full": {
    bottom: "-100%",
  },
  "-bottom-px": {
    bottom: "-1px",
  },
  "-indent-px": {
    "text-indent": "-1px",
  },
  "-inset-be-full": {
    "inset-block-end": "-100%",
  },
  "-inset-be-px": {
    "inset-block-end": "-1px",
  },
  "-inset-bs-full": {
    "inset-block-start": "-100%",
  },
  "-inset-bs-px": {
    "inset-block-start": "-1px",
  },
  "-inset-e-full": {
    "inset-inline-end": "-100%",
  },
  "-inset-e-px": {
    "inset-inline-end": "-1px",
  },
  "-inset-full": {
    inset: "-100%",
  },
  "-inset-px": {
    inset: "-1px",
  },
  "-inset-s-full": {
    "inset-inline-start": "-100%",
  },
  "-inset-s-px": {
    "inset-inline-start": "-1px",
  },
  "-inset-x-full": {
    "inset-inline": "-100%",
  },
  "-inset-x-px": {
    "inset-inline": "-1px",
  },
  "-inset-y-full": {
    "inset-block": "-100%",
  },
  "-inset-y-px": {
    "inset-block": "-1px",
  },
  "-left-full": {
    left: "-100%",
  },
  "-left-px": {
    left: "-1px",
  },
  "-m-px": {
    margin: "-1px",
  },
  "-mb-px": {
    "margin-bottom": "-1px",
  },
  "-mbe-px": {
    "margin-block-end": "-1px",
  },
  "-mbs-px": {
    "margin-block-start": "-1px",
  },
  "-me-px": {
    "margin-inline-end": "-1px",
  },
  "-ml-px": {
    "margin-left": "-1px",
  },
  "-mr-px": {
    "margin-right": "-1px",
  },
  "-ms-px": {
    "margin-inline-start": "-1px",
  },
  "-mt-px": {
    "margin-top": "-1px",
  },
  "-mx-px": {
    "margin-inline": "-1px",
  },
  "-my-px": {
    "margin-block": "-1px",
  },
  "-right-full": {
    right: "-100%",
  },
  "-right-px": {
    right: "-1px",
  },
  "-scroll-m-px": {
    "scroll-margin": "-1px",
  },
  "-scroll-mb-px": {
    "scroll-margin-bottom": "-1px",
  },
  "-scroll-mbe-px": {
    "scroll-margin-block-end": "-1px",
  },
  "-scroll-mbs-px": {
    "scroll-margin-block-start": "-1px",
  },
  "-scroll-me-px": {
    "scroll-margin-inline-end": "-1px",
  },
  "-scroll-ml-px": {
    "scroll-margin-left": "-1px",
  },
  "-scroll-mr-px": {
    "scroll-margin-right": "-1px",
  },
  "-scroll-ms-px": {
    "scroll-margin-inline-start": "-1px",
  },
  "-scroll-mt-px": {
    "scroll-margin-top": "-1px",
  },
  "-scroll-mx-px": {
    "scroll-margin-inline": "-1px",
  },
  "-scroll-my-px": {
    "scroll-margin-block": "-1px",
  },
  "-top-full": {
    top: "-100%",
  },
  "-top-px": {
    top: "-1px",
  },
  absolute: {
    position: "absolute",
  },
  "accent-auto": {
    "accent-color": "auto",
  },
  "align-baseline": {
    "vertical-align": "baseline",
  },
  "align-bottom": {
    "vertical-align": "bottom",
  },
  "align-middle": {
    "vertical-align": "middle",
  },
  "align-sub": {
    "vertical-align": "sub",
  },
  "align-super": {
    "vertical-align": "super",
  },
  "align-text-bottom": {
    "vertical-align": "text-bottom",
  },
  "align-text-top": {
    "vertical-align": "text-top",
  },
  "align-top": {
    "vertical-align": "top",
  },
  antialiased: {
    "-webkit-font-smoothing": "antialiased",
    "-moz-osx-font-smoothing": "grayscale",
  },
  "appearance-auto": {
    appearance: "auto",
  },
  "appearance-none": {
    appearance: "none",
  },
  "backface-hidden": {
    "backface-visibility": "hidden",
  },
  "backface-visible": {
    "backface-visibility": "visible",
  },
  "basis-auto": {
    "flex-basis": "auto",
  },
  "basis-full": {
    "flex-basis": "100%",
  },
  "basis-px": {
    "flex-basis": "1px",
  },
  "bg-auto": {
    "background-size": "auto",
  },
  "bg-blend-color": {
    "background-blend-mode": "color",
  },
  "bg-blend-color-burn": {
    "background-blend-mode": "color-burn",
  },
  "bg-blend-color-dodge": {
    "background-blend-mode": "color-dodge",
  },
  "bg-blend-darken": {
    "background-blend-mode": "darken",
  },
  "bg-blend-difference": {
    "background-blend-mode": "difference",
  },
  "bg-blend-exclusion": {
    "background-blend-mode": "exclusion",
  },
  "bg-blend-hard-light": {
    "background-blend-mode": "hard-light",
  },
  "bg-blend-hue": {
    "background-blend-mode": "hue",
  },
  "bg-blend-lighten": {
    "background-blend-mode": "lighten",
  },
  "bg-blend-luminosity": {
    "background-blend-mode": "luminosity",
  },
  "bg-blend-multiply": {
    "background-blend-mode": "multiply",
  },
  "bg-blend-normal": {
    "background-blend-mode": "normal",
  },
  "bg-blend-overlay": {
    "background-blend-mode": "overlay",
  },
  "bg-blend-saturation": {
    "background-blend-mode": "saturation",
  },
  "bg-blend-screen": {
    "background-blend-mode": "screen",
  },
  "bg-blend-soft-light": {
    "background-blend-mode": "soft-light",
  },
  "bg-bottom": {
    "background-position": "bottom",
  },
  "bg-bottom-left": {
    "background-position": "left bottom",
  },
  "bg-bottom-right": {
    "background-position": "right bottom",
  },
  "bg-center": {
    "background-position": "center",
  },
  "bg-clip-border": {
    "background-clip": "border-box",
  },
  "bg-clip-content": {
    "background-clip": "content-box",
  },
  "bg-clip-padding": {
    "background-clip": "padding-box",
  },
  "bg-clip-text": {
    "background-clip": "text",
  },
  "bg-contain": {
    "background-size": "contain",
  },
  "bg-cover": {
    "background-size": "cover",
  },
  "bg-fixed": {
    "background-attachment": "fixed",
  },
  "bg-left": {
    "background-position": "left",
  },
  "bg-local": {
    "background-attachment": "local",
  },
  "bg-no-repeat": {
    "background-repeat": "no-repeat",
  },
  "bg-none": {
    "background-image": "none",
  },
  "bg-origin-border": {
    "background-origin": "border-box",
  },
  "bg-origin-content": {
    "background-origin": "content-box",
  },
  "bg-origin-padding": {
    "background-origin": "padding-box",
  },
  "bg-repeat": {
    "background-repeat": "repeat",
  },
  "bg-repeat-round": {
    "background-repeat": "round",
  },
  "bg-repeat-space": {
    "background-repeat": "space",
  },
  "bg-repeat-x": {
    "background-repeat": "repeat-x",
  },
  "bg-repeat-y": {
    "background-repeat": "repeat-y",
  },
  "bg-right": {
    "background-position": "right",
  },
  "bg-scroll": {
    "background-attachment": "scroll",
  },
  "bg-top": {
    "background-position": "top",
  },
  "bg-top-left": {
    "background-position": "left top",
  },
  "bg-top-right": {
    "background-position": "right top",
  },
  block: {
    display: "block",
  },
  "block-auto": {
    "block-size": "auto",
  },
  "block-dvh": {
    "block-size": "100dvh",
  },
  "block-fit": {
    "block-size": "fit-content",
  },
  "block-full": {
    "block-size": "100%",
  },
  "block-lh": {
    "block-size": "1lh",
  },
  "block-lvh": {
    "block-size": "100lvh",
  },
  "block-max": {
    "block-size": "max-content",
  },
  "block-min": {
    "block-size": "min-content",
  },
  "block-px": {
    "block-size": "1px",
  },
  "block-screen": {
    "block-size": "100vh",
  },
  "block-svh": {
    "block-size": "100svh",
  },
  "border-collapse": {
    "border-collapse": "collapse",
  },
  "border-dashed": {
    "border-style": "dashed",
  },
  "border-dotted": {
    "border-style": "dotted",
  },
  "border-double": {
    "border-style": "double",
  },
  "border-hidden": {
    "border-style": "hidden",
  },
  "border-none": {
    "border-style": "none",
  },
  "border-separate": {
    "border-collapse": "separate",
  },
  "border-solid": {
    "border-style": "solid",
  },
  "bottom-auto": {
    bottom: "auto",
  },
  "bottom-full": {
    bottom: "100%",
  },
  "bottom-px": {
    bottom: "1px",
  },
  "box-border": {
    "box-sizing": "border-box",
  },
  "box-content": {
    "box-sizing": "content-box",
  },
  "box-decoration-clone": {
    "-webkit-box-decoration-break": "clone",
    "box-decoration-break": "clone",
  },
  "box-decoration-slice": {
    "-webkit-box-decoration-break": "slice",
    "box-decoration-break": "slice",
  },
  "break-after-all": {
    "break-after": "all",
  },
  "break-after-auto": {
    "break-after": "auto",
  },
  "break-after-avoid": {
    "break-after": "avoid",
  },
  "break-after-avoid-page": {
    "break-after": "avoid-page",
  },
  "break-after-column": {
    "break-after": "column",
  },
  "break-after-left": {
    "break-after": "left",
  },
  "break-after-page": {
    "break-after": "page",
  },
  "break-after-right": {
    "break-after": "right",
  },
  "break-all": {
    "word-break": "break-all",
  },
  "break-before-all": {
    "break-before": "all",
  },
  "break-before-auto": {
    "break-before": "auto",
  },
  "break-before-avoid": {
    "break-before": "avoid",
  },
  "break-before-avoid-page": {
    "break-before": "avoid-page",
  },
  "break-before-column": {
    "break-before": "column",
  },
  "break-before-left": {
    "break-before": "left",
  },
  "break-before-page": {
    "break-before": "page",
  },
  "break-before-right": {
    "break-before": "right",
  },
  "break-inside-auto": {
    "break-inside": "auto",
  },
  "break-inside-avoid": {
    "break-inside": "avoid",
  },
  "break-inside-avoid-column": {
    "break-inside": "avoid-column",
  },
  "break-inside-avoid-page": {
    "break-inside": "avoid-page",
  },
  "break-keep": {
    "word-break": "keep-all",
  },
  "break-normal": {
    "overflow-wrap": "normal",
    "word-break": "normal",
  },
  capitalize: {
    "text-transform": "capitalize",
  },
  "caption-bottom": {
    "caption-side": "bottom",
  },
  "caption-top": {
    "caption-side": "top",
  },
  "clear-both": {
    clear: "both",
  },
  "clear-end": {
    clear: "inline-end",
  },
  "clear-left": {
    clear: "left",
  },
  "clear-none": {
    clear: "none",
  },
  "clear-right": {
    clear: "right",
  },
  "clear-start": {
    clear: "inline-start",
  },
  collapse: {
    visibility: "collapse",
  },
  "contain-content": {
    contain: "content",
  },
  "contain-none": {
    contain: "none",
  },
  "contain-strict": {
    contain: "strict",
  },
  "content-around": {
    "align-content": "space-around",
  },
  "content-baseline": {
    "align-content": "baseline",
  },
  "content-between": {
    "align-content": "space-between",
  },
  "content-center": {
    "align-content": "center",
  },
  "content-center-safe": {
    "align-content": "safe center",
  },
  "content-end": {
    "align-content": "flex-end",
  },
  "content-end-safe": {
    "align-content": "safe flex-end",
  },
  "content-evenly": {
    "align-content": "space-evenly",
  },
  "content-none": {
    content: "none",
  },
  "content-normal": {
    "align-content": "normal",
  },
  "content-start": {
    "align-content": "flex-start",
  },
  "content-stretch": {
    "align-content": "stretch",
  },
  contents: {
    display: "contents",
  },
  "cursor-alias": {
    cursor: "alias",
  },
  "cursor-all-scroll": {
    cursor: "all-scroll",
  },
  "cursor-auto": {
    cursor: "auto",
  },
  "cursor-cell": {
    cursor: "cell",
  },
  "cursor-col-resize": {
    cursor: "col-resize",
  },
  "cursor-context-menu": {
    cursor: "context-menu",
  },
  "cursor-copy": {
    cursor: "copy",
  },
  "cursor-crosshair": {
    cursor: "crosshair",
  },
  "cursor-default": {
    cursor: "default",
  },
  "cursor-e-resize": {
    cursor: "e-resize",
  },
  "cursor-ew-resize": {
    cursor: "ew-resize",
  },
  "cursor-grab": {
    cursor: "grab",
  },
  "cursor-grabbing": {
    cursor: "grabbing",
  },
  "cursor-help": {
    cursor: "help",
  },
  "cursor-move": {
    cursor: "move",
  },
  "cursor-n-resize": {
    cursor: "n-resize",
  },
  "cursor-ne-resize": {
    cursor: "ne-resize",
  },
  "cursor-nesw-resize": {
    cursor: "nesw-resize",
  },
  "cursor-no-drop": {
    cursor: "no-drop",
  },
  "cursor-none": {
    cursor: "none",
  },
  "cursor-not-allowed": {
    cursor: "not-allowed",
  },
  "cursor-ns-resize": {
    cursor: "ns-resize",
  },
  "cursor-nw-resize": {
    cursor: "nw-resize",
  },
  "cursor-nwse-resize": {
    cursor: "nwse-resize",
  },
  "cursor-pointer": {
    cursor: "pointer",
  },
  "cursor-progress": {
    cursor: "progress",
  },
  "cursor-row-resize": {
    cursor: "row-resize",
  },
  "cursor-s-resize": {
    cursor: "s-resize",
  },
  "cursor-se-resize": {
    cursor: "se-resize",
  },
  "cursor-sw-resize": {
    cursor: "sw-resize",
  },
  "cursor-text": {
    cursor: "text",
  },
  "cursor-vertical-text": {
    cursor: "vertical-text",
  },
  "cursor-w-resize": {
    cursor: "w-resize",
  },
  "cursor-wait": {
    cursor: "wait",
  },
  "cursor-zoom-in": {
    cursor: "zoom-in",
  },
  "cursor-zoom-out": {
    cursor: "zoom-out",
  },
  "decoration-auto": {
    "text-decoration-thickness": "auto",
  },
  "decoration-dashed": {
    "text-decoration-style": "dashed",
  },
  "decoration-dotted": {
    "text-decoration-style": "dotted",
  },
  "decoration-double": {
    "text-decoration-style": "double",
  },
  "decoration-from-font": {
    "text-decoration-thickness": "from-font",
  },
  "decoration-solid": {
    "text-decoration-style": "solid",
  },
  "decoration-wavy": {
    "text-decoration-style": "wavy",
  },
  "field-sizing-content": {
    "field-sizing": "content",
  },
  "field-sizing-fixed": {
    "field-sizing": "fixed",
  },
  "fill-none": {
    fill: "none",
  },
  fixed: {
    position: "fixed",
  },
  flex: {
    display: "flex",
  },
  "flex-auto": {
    flex: "auto",
  },
  "flex-col": {
    "flex-direction": "column",
  },
  "flex-col-reverse": {
    "flex-direction": "column-reverse",
  },
  "flex-initial": {
    flex: "0 auto",
  },
  "flex-none": {
    flex: "none",
  },
  "flex-nowrap": {
    "flex-wrap": "nowrap",
  },
  "flex-row": {
    "flex-direction": "row",
  },
  "flex-row-reverse": {
    "flex-direction": "row-reverse",
  },
  "flex-wrap": {
    "flex-wrap": "wrap",
  },
  "flex-wrap-reverse": {
    "flex-wrap": "wrap-reverse",
  },
  "float-end": {
    float: "inline-end",
  },
  "float-left": {
    float: "left",
  },
  "float-none": {
    float: "none",
  },
  "float-right": {
    float: "right",
  },
  "float-start": {
    float: "inline-start",
  },
  "flow-root": {
    display: "flow-root",
  },
  "font-stretch-condensed": {
    "font-stretch": "condensed",
  },
  "font-stretch-expanded": {
    "font-stretch": "expanded",
  },
  "font-stretch-extra-condensed": {
    "font-stretch": "extra-condensed",
  },
  "font-stretch-extra-expanded": {
    "font-stretch": "extra-expanded",
  },
  "font-stretch-normal": {
    "font-stretch": "normal",
  },
  "font-stretch-semi-condensed": {
    "font-stretch": "semi-condensed",
  },
  "font-stretch-semi-expanded": {
    "font-stretch": "semi-expanded",
  },
  "font-stretch-ultra-condensed": {
    "font-stretch": "ultra-condensed",
  },
  "font-stretch-ultra-expanded": {
    "font-stretch": "ultra-expanded",
  },
  "forced-color-adjust-auto": {
    "forced-color-adjust": "auto",
  },
  "forced-color-adjust-none": {
    "forced-color-adjust": "none",
  },
  "gap-px": {
    gap: "1px",
  },
  "gap-x-px": {
    "column-gap": "1px",
  },
  "gap-y-px": {
    "row-gap": "1px",
  },
  grid: {
    display: "grid",
  },
  "grid-flow-col": {
    "grid-auto-flow": "column",
  },
  "grid-flow-col-dense": {
    "grid-auto-flow": "column dense",
  },
  "grid-flow-dense": {
    "grid-auto-flow": "dense",
  },
  "grid-flow-row": {
    "grid-auto-flow": "row",
  },
  "grid-flow-row-dense": {
    "grid-auto-flow": "row dense",
  },
  "h-auto": {
    height: "auto",
  },
  "h-dvh": {
    height: "100dvh",
  },
  "h-dvw": {
    height: "100dvw",
  },
  "h-fit": {
    height: "fit-content",
  },
  "h-full": {
    height: "100%",
  },
  "h-lh": {
    height: "1lh",
  },
  "h-lvh": {
    height: "100lvh",
  },
  "h-lvw": {
    height: "100lvw",
  },
  "h-max": {
    height: "max-content",
  },
  "h-min": {
    height: "min-content",
  },
  "h-px": {
    height: "1px",
  },
  "h-screen": {
    height: "100vh",
  },
  "h-svh": {
    height: "100svh",
  },
  "h-svw": {
    height: "100svw",
  },
  hidden: {
    display: "none",
  },
  "hyphens-auto": {
    "-webkit-hyphens": "auto",
    hyphens: "auto",
  },
  "hyphens-manual": {
    "-webkit-hyphens": "manual",
    hyphens: "manual",
  },
  "hyphens-none": {
    "-webkit-hyphens": "none",
    hyphens: "none",
  },
  "indent-px": {
    "text-indent": "1px",
  },
  inline: {
    display: "inline",
  },
  "inline-auto": {
    "inline-size": "auto",
  },
  "inline-block": {
    display: "inline-block",
  },
  "inline-dvw": {
    "inline-size": "100dvw",
  },
  "inline-fit": {
    "inline-size": "fit-content",
  },
  "inline-flex": {
    display: "inline-flex",
  },
  "inline-full": {
    "inline-size": "100%",
  },
  "inline-grid": {
    display: "inline-grid",
  },
  "inline-lvw": {
    "inline-size": "100lvw",
  },
  "inline-max": {
    "inline-size": "max-content",
  },
  "inline-min": {
    "inline-size": "min-content",
  },
  "inline-px": {
    "inline-size": "1px",
  },
  "inline-screen": {
    "inline-size": "100vw",
  },
  "inline-svw": {
    "inline-size": "100svw",
  },
  "inline-table": {
    display: "inline-table",
  },
  "inset-auto": {
    inset: "auto",
  },
  "inset-be-auto": {
    "inset-block-end": "auto",
  },
  "inset-be-full": {
    "inset-block-end": "100%",
  },
  "inset-be-px": {
    "inset-block-end": "1px",
  },
  "inset-bs-auto": {
    "inset-block-start": "auto",
  },
  "inset-bs-full": {
    "inset-block-start": "100%",
  },
  "inset-bs-px": {
    "inset-block-start": "1px",
  },
  "inset-e-auto": {
    "inset-inline-end": "auto",
  },
  "inset-e-full": {
    "inset-inline-end": "100%",
  },
  "inset-e-px": {
    "inset-inline-end": "1px",
  },
  "inset-full": {
    inset: "100%",
  },
  "inset-px": {
    inset: "1px",
  },
  "inset-s-auto": {
    "inset-inline-start": "auto",
  },
  "inset-s-full": {
    "inset-inline-start": "100%",
  },
  "inset-s-px": {
    "inset-inline-start": "1px",
  },
  "inset-x-auto": {
    "inset-inline": "auto",
  },
  "inset-x-full": {
    "inset-inline": "100%",
  },
  "inset-x-px": {
    "inset-inline": "1px",
  },
  "inset-y-auto": {
    "inset-block": "auto",
  },
  "inset-y-full": {
    "inset-block": "100%",
  },
  "inset-y-px": {
    "inset-block": "1px",
  },
  invisible: {
    visibility: "hidden",
  },
  isolate: {
    isolation: "isolate",
  },
  "isolation-auto": {
    isolation: "auto",
  },
  italic: {
    "font-style": "italic",
  },
  "items-baseline": {
    "align-items": "baseline",
  },
  "items-baseline-last": {
    "align-items": "last baseline",
  },
  "items-center": {
    "align-items": "center",
  },
  "items-center-safe": {
    "align-items": "safe center",
  },
  "items-end": {
    "align-items": "flex-end",
  },
  "items-end-safe": {
    "align-items": "safe flex-end",
  },
  "items-start": {
    "align-items": "flex-start",
  },
  "items-stretch": {
    "align-items": "stretch",
  },
  "justify-around": {
    "justify-content": "space-around",
  },
  "justify-baseline": {
    "justify-content": "baseline",
  },
  "justify-between": {
    "justify-content": "space-between",
  },
  "justify-center": {
    "justify-content": "center",
  },
  "justify-center-safe": {
    "justify-content": "safe center",
  },
  "justify-end": {
    "justify-content": "flex-end",
  },
  "justify-end-safe": {
    "justify-content": "safe flex-end",
  },
  "justify-evenly": {
    "justify-content": "space-evenly",
  },
  "justify-items-center": {
    "justify-items": "center",
  },
  "justify-items-center-safe": {
    "justify-items": "safe center",
  },
  "justify-items-end": {
    "justify-items": "end",
  },
  "justify-items-end-safe": {
    "justify-items": "safe end",
  },
  "justify-items-normal": {
    "justify-items": "normal",
  },
  "justify-items-start": {
    "justify-items": "start",
  },
  "justify-items-stretch": {
    "justify-items": "stretch",
  },
  "justify-normal": {
    "justify-content": "normal",
  },
  "justify-self-auto": {
    "justify-self": "auto",
  },
  "justify-self-center": {
    "justify-self": "center",
  },
  "justify-self-center-safe": {
    "justify-self": "safe center",
  },
  "justify-self-end": {
    "justify-self": "flex-end",
  },
  "justify-self-end-safe": {
    "justify-self": "safe flex-end",
  },
  "justify-self-start": {
    "justify-self": "flex-start",
  },
  "justify-self-stretch": {
    "justify-self": "stretch",
  },
  "justify-start": {
    "justify-content": "flex-start",
  },
  "justify-stretch": {
    "justify-content": "stretch",
  },
  "leading-px": {
    "line-height": "1px",
  },
  "left-auto": {
    left: "auto",
  },
  "left-full": {
    left: "100%",
  },
  "left-px": {
    left: "1px",
  },
  "line-through": {
    "text-decoration-line": "line-through",
  },
  "list-inside": {
    "list-style-position": "inside",
  },
  "list-item": {
    display: "list-item",
  },
  "list-outside": {
    "list-style-position": "outside",
  },
  lowercase: {
    "text-transform": "lowercase",
  },
  "m-auto": {
    margin: "auto",
  },
  "m-px": {
    margin: "1px",
  },
  "mask-add": {
    "mask-composite": "add",
  },
  "mask-alpha": {
    "mask-mode": "alpha",
  },
  "mask-auto": {
    "mask-size": "auto",
  },
  "mask-bottom": {
    "mask-position": "bottom",
  },
  "mask-bottom-left": {
    "mask-position": "left bottom",
  },
  "mask-bottom-right": {
    "mask-position": "right bottom",
  },
  "mask-center": {
    "mask-position": "center",
  },
  "mask-clip-border": {
    "mask-clip": "border-box",
  },
  "mask-clip-content": {
    "mask-clip": "content-box",
  },
  "mask-clip-fill": {
    "mask-clip": "fill-box",
  },
  "mask-clip-padding": {
    "mask-clip": "padding-box",
  },
  "mask-clip-stroke": {
    "mask-clip": "stroke-box",
  },
  "mask-clip-view": {
    "mask-clip": "view-box",
  },
  "mask-contain": {
    "mask-size": "contain",
  },
  "mask-cover": {
    "mask-size": "cover",
  },
  "mask-exclude": {
    "mask-composite": "exclude",
  },
  "mask-intersect": {
    "mask-composite": "intersect",
  },
  "mask-left": {
    "mask-position": "left",
  },
  "mask-luminance": {
    "mask-mode": "luminance",
  },
  "mask-match": {
    "mask-mode": "match-source",
  },
  "mask-no-clip": {
    "mask-clip": "no-clip",
  },
  "mask-no-repeat": {
    "mask-repeat": "no-repeat",
  },
  "mask-none": {
    "mask-image": "none",
  },
  "mask-origin-border": {
    "mask-origin": "border-box",
  },
  "mask-origin-content": {
    "mask-origin": "content-box",
  },
  "mask-origin-fill": {
    "mask-origin": "fill-box",
  },
  "mask-origin-padding": {
    "mask-origin": "padding-box",
  },
  "mask-origin-stroke": {
    "mask-origin": "stroke-box",
  },
  "mask-origin-view": {
    "mask-origin": "view-box",
  },
  "mask-repeat": {
    "mask-repeat": "repeat",
  },
  "mask-repeat-round": {
    "mask-repeat": "round",
  },
  "mask-repeat-space": {
    "mask-repeat": "space",
  },
  "mask-repeat-x": {
    "mask-repeat": "repeat-x",
  },
  "mask-repeat-y": {
    "mask-repeat": "repeat-y",
  },
  "mask-right": {
    "mask-position": "right",
  },
  "mask-subtract": {
    "mask-composite": "subtract",
  },
  "mask-top": {
    "mask-position": "top",
  },
  "mask-top-left": {
    "mask-position": "left top",
  },
  "mask-top-right": {
    "mask-position": "right top",
  },
  "mask-type-alpha": {
    "mask-type": "alpha",
  },
  "mask-type-luminance": {
    "mask-type": "luminance",
  },
  "max-block-dvh": {
    "max-block-size": "100dvh",
  },
  "max-block-fit": {
    "max-block-size": "fit-content",
  },
  "max-block-full": {
    "max-block-size": "100%",
  },
  "max-block-lh": {
    "max-block-size": "1lh",
  },
  "max-block-lvh": {
    "max-block-size": "100lvh",
  },
  "max-block-max": {
    "max-block-size": "max-content",
  },
  "max-block-min": {
    "max-block-size": "min-content",
  },
  "max-block-none": {
    "max-block-size": "none",
  },
  "max-block-px": {
    "max-block-size": "1px",
  },
  "max-block-screen": {
    "max-block-size": "100vh",
  },
  "max-block-svh": {
    "max-block-size": "100svh",
  },
  "max-h-dvh": {
    "max-height": "100dvh",
  },
  "max-h-dvw": {
    "max-height": "100dvw",
  },
  "max-h-fit": {
    "max-height": "fit-content",
  },
  "max-h-full": {
    "max-height": "100%",
  },
  "max-h-lh": {
    "max-height": "1lh",
  },
  "max-h-lvh": {
    "max-height": "100lvh",
  },
  "max-h-lvw": {
    "max-height": "100lvw",
  },
  "max-h-max": {
    "max-height": "max-content",
  },
  "max-h-min": {
    "max-height": "min-content",
  },
  "max-h-none": {
    "max-height": "none",
  },
  "max-h-px": {
    "max-height": "1px",
  },
  "max-h-screen": {
    "max-height": "100vh",
  },
  "max-h-svh": {
    "max-height": "100svh",
  },
  "max-h-svw": {
    "max-height": "100svw",
  },
  "max-inline-dvw": {
    "max-inline-size": "100dvw",
  },
  "max-inline-fit": {
    "max-inline-size": "fit-content",
  },
  "max-inline-full": {
    "max-inline-size": "100%",
  },
  "max-inline-lvw": {
    "max-inline-size": "100lvw",
  },
  "max-inline-max": {
    "max-inline-size": "max-content",
  },
  "max-inline-min": {
    "max-inline-size": "min-content",
  },
  "max-inline-none": {
    "max-inline-size": "none",
  },
  "max-inline-px": {
    "max-inline-size": "1px",
  },
  "max-inline-screen": {
    "max-inline-size": "100vw",
  },
  "max-inline-svw": {
    "max-inline-size": "100svw",
  },
  "max-w-dvh": {
    "max-width": "100dvh",
  },
  "max-w-dvw": {
    "max-width": "100dvw",
  },
  "max-w-fit": {
    "max-width": "fit-content",
  },
  "max-w-full": {
    "max-width": "100%",
  },
  "max-w-lvh": {
    "max-width": "100lvh",
  },
  "max-w-lvw": {
    "max-width": "100lvw",
  },
  "max-w-max": {
    "max-width": "max-content",
  },
  "max-w-min": {
    "max-width": "min-content",
  },
  "max-w-none": {
    "max-width": "none",
  },
  "max-w-px": {
    "max-width": "1px",
  },
  "max-w-screen": {
    "max-width": "100vw",
  },
  "max-w-svh": {
    "max-width": "100svh",
  },
  "max-w-svw": {
    "max-width": "100svw",
  },
  "mb-auto": {
    "margin-bottom": "auto",
  },
  "mb-px": {
    "margin-bottom": "1px",
  },
  "mbe-auto": {
    "margin-block-end": "auto",
  },
  "mbe-px": {
    "margin-block-end": "1px",
  },
  "mbs-auto": {
    "margin-block-start": "auto",
  },
  "mbs-px": {
    "margin-block-start": "1px",
  },
  "me-auto": {
    "margin-inline-end": "auto",
  },
  "me-px": {
    "margin-inline-end": "1px",
  },
  "min-block-auto": {
    "min-block-size": "auto",
  },
  "min-block-dvh": {
    "min-block-size": "100dvh",
  },
  "min-block-fit": {
    "min-block-size": "fit-content",
  },
  "min-block-full": {
    "min-block-size": "100%",
  },
  "min-block-lh": {
    "min-block-size": "1lh",
  },
  "min-block-lvh": {
    "min-block-size": "100lvh",
  },
  "min-block-max": {
    "min-block-size": "max-content",
  },
  "min-block-min": {
    "min-block-size": "min-content",
  },
  "min-block-px": {
    "min-block-size": "1px",
  },
  "min-block-screen": {
    "min-block-size": "100vh",
  },
  "min-block-svh": {
    "min-block-size": "100svh",
  },
  "min-h-auto": {
    "min-height": "auto",
  },
  "min-h-dvh": {
    "min-height": "100dvh",
  },
  "min-h-dvw": {
    "min-height": "100dvw",
  },
  "min-h-fit": {
    "min-height": "fit-content",
  },
  "min-h-full": {
    "min-height": "100%",
  },
  "min-h-lh": {
    "min-height": "1lh",
  },
  "min-h-lvh": {
    "min-height": "100lvh",
  },
  "min-h-lvw": {
    "min-height": "100lvw",
  },
  "min-h-max": {
    "min-height": "max-content",
  },
  "min-h-min": {
    "min-height": "min-content",
  },
  "min-h-px": {
    "min-height": "1px",
  },
  "min-h-screen": {
    "min-height": "100vh",
  },
  "min-h-svh": {
    "min-height": "100svh",
  },
  "min-h-svw": {
    "min-height": "100svw",
  },
  "min-inline-auto": {
    "min-inline-size": "auto",
  },
  "min-inline-dvw": {
    "min-inline-size": "100dvw",
  },
  "min-inline-fit": {
    "min-inline-size": "fit-content",
  },
  "min-inline-full": {
    "min-inline-size": "100%",
  },
  "min-inline-lvw": {
    "min-inline-size": "100lvw",
  },
  "min-inline-max": {
    "min-inline-size": "max-content",
  },
  "min-inline-min": {
    "min-inline-size": "min-content",
  },
  "min-inline-px": {
    "min-inline-size": "1px",
  },
  "min-inline-screen": {
    "min-inline-size": "100vw",
  },
  "min-inline-svw": {
    "min-inline-size": "100svw",
  },
  "min-w-auto": {
    "min-width": "auto",
  },
  "min-w-dvh": {
    "min-width": "100dvh",
  },
  "min-w-dvw": {
    "min-width": "100dvw",
  },
  "min-w-fit": {
    "min-width": "fit-content",
  },
  "min-w-full": {
    "min-width": "100%",
  },
  "min-w-lvh": {
    "min-width": "100lvh",
  },
  "min-w-lvw": {
    "min-width": "100lvw",
  },
  "min-w-max": {
    "min-width": "max-content",
  },
  "min-w-min": {
    "min-width": "min-content",
  },
  "min-w-px": {
    "min-width": "1px",
  },
  "min-w-screen": {
    "min-width": "100vw",
  },
  "min-w-svh": {
    "min-width": "100svh",
  },
  "min-w-svw": {
    "min-width": "100svw",
  },
  "mix-blend-color": {
    "mix-blend-mode": "color",
  },
  "mix-blend-color-burn": {
    "mix-blend-mode": "color-burn",
  },
  "mix-blend-color-dodge": {
    "mix-blend-mode": "color-dodge",
  },
  "mix-blend-darken": {
    "mix-blend-mode": "darken",
  },
  "mix-blend-difference": {
    "mix-blend-mode": "difference",
  },
  "mix-blend-exclusion": {
    "mix-blend-mode": "exclusion",
  },
  "mix-blend-hard-light": {
    "mix-blend-mode": "hard-light",
  },
  "mix-blend-hue": {
    "mix-blend-mode": "hue",
  },
  "mix-blend-lighten": {
    "mix-blend-mode": "lighten",
  },
  "mix-blend-luminosity": {
    "mix-blend-mode": "luminosity",
  },
  "mix-blend-multiply": {
    "mix-blend-mode": "multiply",
  },
  "mix-blend-normal": {
    "mix-blend-mode": "normal",
  },
  "mix-blend-overlay": {
    "mix-blend-mode": "overlay",
  },
  "mix-blend-plus-darker": {
    "mix-blend-mode": "plus-darker",
  },
  "mix-blend-plus-lighter": {
    "mix-blend-mode": "plus-lighter",
  },
  "mix-blend-saturation": {
    "mix-blend-mode": "saturation",
  },
  "mix-blend-screen": {
    "mix-blend-mode": "screen",
  },
  "mix-blend-soft-light": {
    "mix-blend-mode": "soft-light",
  },
  "ml-auto": {
    "margin-left": "auto",
  },
  "ml-px": {
    "margin-left": "1px",
  },
  "mr-auto": {
    "margin-right": "auto",
  },
  "mr-px": {
    "margin-right": "1px",
  },
  "ms-auto": {
    "margin-inline-start": "auto",
  },
  "ms-px": {
    "margin-inline-start": "1px",
  },
  "mt-auto": {
    "margin-top": "auto",
  },
  "mt-px": {
    "margin-top": "1px",
  },
  "mx-auto": {
    "margin-inline": "auto",
  },
  "mx-px": {
    "margin-inline": "1px",
  },
  "my-auto": {
    "margin-block": "auto",
  },
  "my-px": {
    "margin-block": "1px",
  },
  "no-underline": {
    "text-decoration-line": "none",
  },
  "normal-case": {
    "text-transform": "none",
  },
  "normal-nums": {
    "font-variant-numeric": "normal",
  },
  "not-italic": {
    "font-style": "normal",
  },
  "not-sr-only": {
    position: "static",
    width: "auto",
    height: "auto",
    padding: "0",
    margin: "0",
    overflow: "visible",
    "clip-path": "none",
    "white-space": "normal",
  },
  "object-contain": {
    "object-fit": "contain",
  },
  "object-cover": {
    "object-fit": "cover",
  },
  "object-fill": {
    "object-fit": "fill",
  },
  "object-left-bottom": {
    "object-position": "left bottom",
  },
  "object-left-top": {
    "object-position": "left top",
  },
  "object-none": {
    "object-fit": "none",
  },
  "object-right-bottom": {
    "object-position": "right bottom",
  },
  "object-right-top": {
    "object-position": "right top",
  },
  "object-scale-down": {
    "object-fit": "scale-down",
  },
  "order-none": {
    order: "0",
  },
  "outline-dashed": {
    "outline-style": "dashed",
  },
  "outline-dotted": {
    "outline-style": "dotted",
  },
  "outline-double": {
    "outline-style": "double",
  },
  "outline-none": {
    "outline-style": "none",
  },
  "outline-solid": {
    "outline-style": "solid",
  },
  "overflow-auto": {
    overflow: "auto",
  },
  "overflow-clip": {
    overflow: "clip",
  },
  "overflow-hidden": {
    overflow: "hidden",
  },
  "overflow-scroll": {
    overflow: "scroll",
  },
  "overflow-visible": {
    overflow: "visible",
  },
  "overflow-x-auto": {
    "overflow-x": "auto",
  },
  "overflow-x-clip": {
    "overflow-x": "clip",
  },
  "overflow-x-hidden": {
    "overflow-x": "hidden",
  },
  "overflow-x-scroll": {
    "overflow-x": "scroll",
  },
  "overflow-x-visible": {
    "overflow-x": "visible",
  },
  "overflow-y-auto": {
    "overflow-y": "auto",
  },
  "overflow-y-clip": {
    "overflow-y": "clip",
  },
  "overflow-y-hidden": {
    "overflow-y": "hidden",
  },
  "overflow-y-scroll": {
    "overflow-y": "scroll",
  },
  "overflow-y-visible": {
    "overflow-y": "visible",
  },
  overline: {
    "text-decoration-line": "overline",
  },
  "overscroll-auto": {
    "overscroll-behavior": "auto",
  },
  "overscroll-contain": {
    "overscroll-behavior": "contain",
  },
  "overscroll-none": {
    "overscroll-behavior": "none",
  },
  "overscroll-x-auto": {
    "overscroll-behavior-x": "auto",
  },
  "overscroll-x-contain": {
    "overscroll-behavior-x": "contain",
  },
  "overscroll-x-none": {
    "overscroll-behavior-x": "none",
  },
  "overscroll-y-auto": {
    "overscroll-behavior-y": "auto",
  },
  "overscroll-y-contain": {
    "overscroll-behavior-y": "contain",
  },
  "overscroll-y-none": {
    "overscroll-behavior-y": "none",
  },
  "p-px": {
    padding: "1px",
  },
  "pb-px": {
    "padding-bottom": "1px",
  },
  "pbe-px": {
    "padding-block-end": "1px",
  },
  "pbs-px": {
    "padding-block-start": "1px",
  },
  "pe-px": {
    "padding-inline-end": "1px",
  },
  "pl-px": {
    "padding-left": "1px",
  },
  "place-content-around": {
    "place-content": "space-around",
  },
  "place-content-baseline": {
    "place-content": "baseline",
  },
  "place-content-between": {
    "place-content": "space-between",
  },
  "place-content-center": {
    "place-content": "center",
  },
  "place-content-center-safe": {
    "place-content": "safe center",
  },
  "place-content-end": {
    "place-content": "end",
  },
  "place-content-end-safe": {
    "place-content": "safe end",
  },
  "place-content-evenly": {
    "place-content": "space-evenly",
  },
  "place-content-start": {
    "place-content": "start",
  },
  "place-content-stretch": {
    "place-content": "stretch",
  },
  "place-items-baseline": {
    "place-items": "baseline",
  },
  "place-items-center": {
    "place-items": "center",
  },
  "place-items-center-safe": {
    "place-items": "safe center",
  },
  "place-items-end": {
    "place-items": "end",
  },
  "place-items-end-safe": {
    "place-items": "safe end",
  },
  "place-items-start": {
    "place-items": "start",
  },
  "place-items-stretch": {
    "place-items": "stretch",
  },
  "place-self-auto": {
    "place-self": "auto",
  },
  "place-self-center": {
    "place-self": "center",
  },
  "place-self-center-safe": {
    "place-self": "safe center",
  },
  "place-self-end": {
    "place-self": "end",
  },
  "place-self-end-safe": {
    "place-self": "safe end",
  },
  "place-self-start": {
    "place-self": "start",
  },
  "place-self-stretch": {
    "place-self": "stretch",
  },
  "pointer-events-auto": {
    "pointer-events": "auto",
  },
  "pointer-events-none": {
    "pointer-events": "none",
  },
  "pr-px": {
    "padding-right": "1px",
  },
  "ps-px": {
    "padding-inline-start": "1px",
  },
  "pt-px": {
    "padding-top": "1px",
  },
  "px-px": {
    "padding-inline": "1px",
  },
  "py-px": {
    "padding-block": "1px",
  },
  relative: {
    position: "relative",
  },
  resize: {
    resize: "both",
  },
  "resize-none": {
    resize: "none",
  },
  "resize-x": {
    resize: "horizontal",
  },
  "resize-y": {
    resize: "vertical",
  },
  "right-auto": {
    right: "auto",
  },
  "right-full": {
    right: "100%",
  },
  "right-px": {
    right: "1px",
  },
  "rotate-none": {
    rotate: "none",
  },
  "scale-none": {
    scale: "none",
  },
  "scheme-dark": {
    "color-scheme": "dark",
  },
  "scheme-light": {
    "color-scheme": "light",
  },
  "scheme-light-dark": {
    "color-scheme": "light dark",
  },
  "scheme-normal": {
    "color-scheme": "normal",
  },
  "scheme-only-dark": {
    "color-scheme": "only dark",
  },
  "scheme-only-light": {
    "color-scheme": "only light",
  },
  "scroll-auto": {
    "scroll-behavior": "auto",
  },
  "scroll-m-px": {
    "scroll-margin": "1px",
  },
  "scroll-mb-px": {
    "scroll-margin-bottom": "1px",
  },
  "scroll-mbe-px": {
    "scroll-margin-block-end": "1px",
  },
  "scroll-mbs-px": {
    "scroll-margin-block-start": "1px",
  },
  "scroll-me-px": {
    "scroll-margin-inline-end": "1px",
  },
  "scroll-ml-px": {
    "scroll-margin-left": "1px",
  },
  "scroll-mr-px": {
    "scroll-margin-right": "1px",
  },
  "scroll-ms-px": {
    "scroll-margin-inline-start": "1px",
  },
  "scroll-mt-px": {
    "scroll-margin-top": "1px",
  },
  "scroll-mx-px": {
    "scroll-margin-inline": "1px",
  },
  "scroll-my-px": {
    "scroll-margin-block": "1px",
  },
  "scroll-p-px": {
    "scroll-padding": "1px",
  },
  "scroll-pb-px": {
    "scroll-padding-bottom": "1px",
  },
  "scroll-pbe-px": {
    "scroll-padding-block-end": "1px",
  },
  "scroll-pbs-px": {
    "scroll-padding-block-start": "1px",
  },
  "scroll-pe-px": {
    "scroll-padding-inline-end": "1px",
  },
  "scroll-pl-px": {
    "scroll-padding-left": "1px",
  },
  "scroll-pr-px": {
    "scroll-padding-right": "1px",
  },
  "scroll-ps-px": {
    "scroll-padding-inline-start": "1px",
  },
  "scroll-pt-px": {
    "scroll-padding-top": "1px",
  },
  "scroll-px-px": {
    "scroll-padding-inline": "1px",
  },
  "scroll-py-px": {
    "scroll-padding-block": "1px",
  },
  "scroll-smooth": {
    "scroll-behavior": "smooth",
  },
  "scrollbar-auto": {
    "scrollbar-width": "auto",
  },
  "scrollbar-gutter-auto": {
    "scrollbar-gutter": "auto",
  },
  "scrollbar-gutter-both": {
    "scrollbar-gutter": "stable both-edges",
  },
  "scrollbar-gutter-stable": {
    "scrollbar-gutter": "stable",
  },
  "scrollbar-none": {
    "scrollbar-width": "none",
  },
  "scrollbar-thin": {
    "scrollbar-width": "thin",
  },
  "select-all": {
    "-webkit-user-select": "all",
    "user-select": "all",
  },
  "select-auto": {
    "-webkit-user-select": "auto",
    "user-select": "auto",
  },
  "select-none": {
    "-webkit-user-select": "none",
    "user-select": "none",
  },
  "select-text": {
    "-webkit-user-select": "text",
    "user-select": "text",
  },
  "self-auto": {
    "align-self": "auto",
  },
  "self-baseline": {
    "align-self": "baseline",
  },
  "self-baseline-last": {
    "align-self": "last baseline",
  },
  "self-center": {
    "align-self": "center",
  },
  "self-center-safe": {
    "align-self": "safe center",
  },
  "self-end": {
    "align-self": "flex-end",
  },
  "self-end-safe": {
    "align-self": "safe flex-end",
  },
  "self-start": {
    "align-self": "flex-start",
  },
  "self-stretch": {
    "align-self": "stretch",
  },
  "size-auto": {
    width: "auto",
    height: "auto",
  },
  "size-dvh": {
    width: "100dvh",
    height: "100dvh",
  },
  "size-dvw": {
    width: "100dvw",
    height: "100dvw",
  },
  "size-fit": {
    width: "fit-content",
    height: "fit-content",
  },
  "size-full": {
    width: "100%",
    height: "100%",
  },
  "size-lvh": {
    width: "100lvh",
    height: "100lvh",
  },
  "size-lvw": {
    width: "100lvw",
    height: "100lvw",
  },
  "size-max": {
    width: "max-content",
    height: "max-content",
  },
  "size-min": {
    width: "min-content",
    height: "min-content",
  },
  "size-px": {
    width: "1px",
    height: "1px",
  },
  "size-svh": {
    width: "100svh",
    height: "100svh",
  },
  "size-svw": {
    width: "100svw",
    height: "100svw",
  },
  "snap-align-none": {
    "scroll-snap-align": "none",
  },
  "snap-always": {
    "scroll-snap-stop": "always",
  },
  "snap-center": {
    "scroll-snap-align": "center",
  },
  "snap-end": {
    "scroll-snap-align": "end",
  },
  "snap-none": {
    "scroll-snap-type": "none",
  },
  "snap-normal": {
    "scroll-snap-stop": "normal",
  },
  "snap-start": {
    "scroll-snap-align": "start",
  },
  "sr-only": {
    position: "absolute",
    width: "1px",
    height: "1px",
    padding: "0",
    margin: "-1px",
    overflow: "hidden",
    "clip-path": "inset(50%)",
    "white-space": "nowrap",
    "border-width": "0",
  },
  static: {
    position: "static",
  },
  sticky: {
    position: "sticky",
  },
  "stroke-none": {
    stroke: "none",
  },
  "subpixel-antialiased": {
    "-webkit-font-smoothing": "auto",
    "-moz-osx-font-smoothing": "auto",
  },
  table: {
    display: "table",
  },
  "table-auto": {
    "table-layout": "auto",
  },
  "table-caption": {
    display: "table-caption",
  },
  "table-cell": {
    display: "table-cell",
  },
  "table-column": {
    display: "table-column",
  },
  "table-column-group": {
    display: "table-column-group",
  },
  "table-fixed": {
    "table-layout": "fixed",
  },
  "table-footer-group": {
    display: "table-footer-group",
  },
  "table-header-group": {
    display: "table-header-group",
  },
  "table-row": {
    display: "table-row",
  },
  "table-row-group": {
    display: "table-row-group",
  },
  "text-balance": {
    "text-wrap": "balance",
  },
  "text-center": {
    "text-align": "center",
  },
  "text-clip": {
    "text-overflow": "clip",
  },
  "text-ellipsis": {
    "text-overflow": "ellipsis",
  },
  "text-end": {
    "text-align": "end",
  },
  "text-justify": {
    "text-align": "justify",
  },
  "text-left": {
    "text-align": "left",
  },
  "text-nowrap": {
    "text-wrap": "nowrap",
  },
  "text-pretty": {
    "text-wrap": "pretty",
  },
  "text-right": {
    "text-align": "right",
  },
  "text-start": {
    "text-align": "start",
  },
  "text-wrap": {
    "text-wrap": "wrap",
  },
  "top-auto": {
    top: "auto",
  },
  "top-full": {
    top: "100%",
  },
  "top-px": {
    top: "1px",
  },
  "touch-auto": {
    "touch-action": "auto",
  },
  "touch-manipulation": {
    "touch-action": "manipulation",
  },
  "touch-none": {
    "touch-action": "none",
  },
  "transform-3d": {
    "transform-style": "preserve-3d",
  },
  "transform-border": {
    "transform-box": "border-box",
  },
  "transform-content": {
    "transform-box": "content-box",
  },
  "transform-fill": {
    "transform-box": "fill-box",
  },
  "transform-flat": {
    "transform-style": "flat",
  },
  "transform-none": {
    transform: "none",
  },
  "transform-stroke": {
    "transform-box": "stroke-box",
  },
  "transform-view": {
    "transform-box": "view-box",
  },
  "transition-discrete": {
    "transition-behavior": "allow-discrete",
  },
  "transition-normal": {
    "transition-behavior": "normal",
  },
  "translate-none": {
    translate: "none",
  },
  truncate: {
    overflow: "hidden",
    "text-overflow": "ellipsis",
    "white-space": "nowrap",
  },
  underline: {
    "text-decoration-line": "underline",
  },
  uppercase: {
    "text-transform": "uppercase",
  },
  visible: {
    visibility: "visible",
  },
  "w-auto": {
    width: "auto",
  },
  "w-dvh": {
    width: "100dvh",
  },
  "w-dvw": {
    width: "100dvw",
  },
  "w-fit": {
    width: "fit-content",
  },
  "w-full": {
    width: "100%",
  },
  "w-lvh": {
    width: "100lvh",
  },
  "w-lvw": {
    width: "100lvw",
  },
  "w-max": {
    width: "max-content",
  },
  "w-min": {
    width: "min-content",
  },
  "w-px": {
    width: "1px",
  },
  "w-screen": {
    width: "100vw",
  },
  "w-svh": {
    width: "100svh",
  },
  "w-svw": {
    width: "100svw",
  },
  "whitespace-break-spaces": {
    "white-space": "break-spaces",
  },
  "whitespace-normal": {
    "white-space": "normal",
  },
  "whitespace-nowrap": {
    "white-space": "nowrap",
  },
  "whitespace-pre": {
    "white-space": "pre",
  },
  "whitespace-pre-line": {
    "white-space": "pre-line",
  },
  "whitespace-pre-wrap": {
    "white-space": "pre-wrap",
  },
  "will-change-auto": {
    "will-change": "auto",
  },
  "will-change-contents": {
    "will-change": "contents",
  },
  "will-change-scroll": {
    "will-change": "scroll-position",
  },
  "will-change-transform": {
    "will-change": "transform",
  },
  "wrap-anywhere": {
    "overflow-wrap": "anywhere",
  },
  "wrap-break-word": {
    "overflow-wrap": "break-word",
  },
  "wrap-normal": {
    "overflow-wrap": "normal",
  },
};

/** Each functional root, by its name. */
export const TAILWIND_FUNCTIONAL_ROOTS: Readonly<
  Record<string, TailwindFunctionalRoot>
> = {
  "@container": {
    property: "container-type",
    values: {
      normal: "normal",
    },
  },
  accent: {
    property: "accent-color",
    values: {
      current: "currentcolor",
      inherit: "inherit",
      transparent: "transparent",
    },
  },
  align: {
    property: "vertical-align",
  },
  animate: {
    property: "animation",
    values: {
      bounce: "bounce 1s infinite",
      none: "none",
      ping: "ping 1s cubic-bezier(0, 0, 0.2, 1) infinite",
      pulse: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      spin: "spin 1s linear infinite",
    },
  },
  aspect: {
    property: "aspect-ratio",
    values: {
      auto: "auto",
      square: "1 / 1",
      video: "16 / 9",
    },
  },
  "auto-cols": {
    property: "grid-auto-columns",
    spacing: "positive",
    values: {
      auto: "auto",
      fr: "minmax(0, 1fr)",
      max: "max-content",
      min: "min-content",
    },
  },
  "auto-rows": {
    property: "grid-auto-rows",
    spacing: "positive",
    values: {
      auto: "auto",
      fr: "minmax(0, 1fr)",
      max: "max-content",
      min: "min-content",
    },
  },
  basis: {
    property: "flex-basis",
    spacing: "positive",
    values: {
      "2xl": "42rem",
      "2xs": "18rem",
      "3xl": "48rem",
      "3xs": "16rem",
      "4xl": "56rem",
      "5xl": "64rem",
      "6xl": "72rem",
      "7xl": "80rem",
      lg: "32rem",
      md: "28rem",
      sm: "24rem",
      xl: "36rem",
      xs: "20rem",
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "bg-position": {
    property: "background-position",
  },
  "bg-size": {
    property: "background-size",
  },
  block: {
    property: "block-size",
    spacing: "positive",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  bottom: {
    property: "bottom",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  caret: {
    property: "caret-color",
    values: {
      current: "currentcolor",
      inherit: "inherit",
      transparent: "transparent",
    },
  },
  col: {
    property: "grid-column",
    values: {
      auto: "auto",
    },
  },
  "col-end": {
    property: "grid-column-end",
    values: {
      "1": "1",
      "2": "2",
      "3": "3",
      "4": "4",
      "5": "5",
      "6": "6",
      "7": "7",
      "8": "8",
      "9": "9",
      "10": "10",
      "11": "11",
      "12": "12",
      "13": "13",
      auto: "auto",
    },
  },
  "col-start": {
    property: "grid-column-start",
    values: {
      "1": "1",
      "2": "2",
      "3": "3",
      "4": "4",
      "5": "5",
      "6": "6",
      "7": "7",
      "8": "8",
      "9": "9",
      "10": "10",
      "11": "11",
      "12": "12",
      "13": "13",
      auto: "auto",
    },
  },
  columns: {
    property: "columns",
    values: {
      "1": "1",
      "2": "2",
      "3": "3",
      "4": "4",
      "5": "5",
      "6": "6",
      "7": "7",
      "8": "8",
      "9": "9",
      "10": "10",
      "11": "11",
      "12": "12",
      "2xl": "42rem",
      "2xs": "18rem",
      "3xl": "48rem",
      "3xs": "16rem",
      "4xl": "56rem",
      "5xl": "64rem",
      "6xl": "72rem",
      "7xl": "80rem",
      auto: "auto",
      lg: "32rem",
      md: "28rem",
      sm: "24rem",
      xl: "36rem",
      xs: "20rem",
    },
  },
  contain: {
    property: "contain",
  },
  cursor: {
    property: "cursor",
  },
  delay: {
    property: "transition-delay",
    values: {
      "75": "75ms",
      "100": "100ms",
      "150": "150ms",
      "200": "200ms",
      "300": "300ms",
      "500": "500ms",
      "700": "700ms",
      "1000": "1000ms",
    },
  },
  duration: {
    property: "transition-duration",
    values: {
      "75": "75ms",
      "100": "100ms",
      "150": "150ms",
      "200": "200ms",
      "300": "300ms",
      "500": "500ms",
      "700": "700ms",
      "1000": "1000ms",
    },
  },
  ease: {
    property: "transition-timing-function",
    values: {
      in: "cubic-bezier(0.4, 0, 1, 1)",
      "in-out": "cubic-bezier(0.4, 0, 0.2, 1)",
      linear: "linear",
      out: "cubic-bezier(0, 0, 0.2, 1)",
    },
  },
  fill: {
    property: "fill",
    values: {
      current: "currentcolor",
      inherit: "inherit",
      transparent: "transparent",
    },
  },
  filter: {
    property: "filter",
  },
  flex: {
    property: "flex",
    values: {
      "1": "1",
      "2": "2",
      "3": "3",
      "4": "4",
      "5": "5",
      "6": "6",
      "7": "7",
      "8": "8",
      "9": "9",
      "10": "10",
      "11": "11",
      "12": "12",
      "1/2": "calc(1/2 * 100%)",
      "1/3": "calc(1/3 * 100%)",
      "1/4": "calc(1/4 * 100%)",
      "1/5": "calc(1/5 * 100%)",
      "1/6": "calc(1/6 * 100%)",
      "1/12": "calc(1/12 * 100%)",
      "2/3": "calc(2/3 * 100%)",
      "2/4": "calc(2/4 * 100%)",
      "2/5": "calc(2/5 * 100%)",
      "2/6": "calc(2/6 * 100%)",
      "2/12": "calc(2/12 * 100%)",
      "3/4": "calc(3/4 * 100%)",
      "3/5": "calc(3/5 * 100%)",
      "3/6": "calc(3/6 * 100%)",
      "3/12": "calc(3/12 * 100%)",
      "4/5": "calc(4/5 * 100%)",
      "4/6": "calc(4/6 * 100%)",
      "4/12": "calc(4/12 * 100%)",
      "5/6": "calc(5/6 * 100%)",
      "5/12": "calc(5/12 * 100%)",
      "6/12": "calc(6/12 * 100%)",
      "7/12": "calc(7/12 * 100%)",
      "8/12": "calc(8/12 * 100%)",
      "9/12": "calc(9/12 * 100%)",
      "10/12": "calc(10/12 * 100%)",
      "11/12": "calc(11/12 * 100%)",
    },
  },
  "font-features": {
    property: "font-feature-settings",
  },
  "font-stretch": {
    property: "font-stretch",
    values: {
      "50%": "50%",
      "75%": "75%",
      "90%": "90%",
      "95%": "95%",
      "100%": "100%",
      "105%": "105%",
      "110%": "110%",
      "125%": "125%",
      "150%": "150%",
      "200%": "200%",
    },
  },
  gap: {
    property: "gap",
    spacing: "positive",
  },
  "gap-x": {
    property: "column-gap",
    spacing: "positive",
  },
  "gap-y": {
    property: "row-gap",
    spacing: "positive",
  },
  "grid-cols": {
    property: "grid-template-columns",
    values: {
      "1": "repeat(1, minmax(0, 1fr))",
      "2": "repeat(2, minmax(0, 1fr))",
      "3": "repeat(3, minmax(0, 1fr))",
      "4": "repeat(4, minmax(0, 1fr))",
      "5": "repeat(5, minmax(0, 1fr))",
      "6": "repeat(6, minmax(0, 1fr))",
      "7": "repeat(7, minmax(0, 1fr))",
      "8": "repeat(8, minmax(0, 1fr))",
      "9": "repeat(9, minmax(0, 1fr))",
      "10": "repeat(10, minmax(0, 1fr))",
      "11": "repeat(11, minmax(0, 1fr))",
      "12": "repeat(12, minmax(0, 1fr))",
      none: "none",
      subgrid: "subgrid",
    },
  },
  "grid-rows": {
    property: "grid-template-rows",
    values: {
      "1": "repeat(1, minmax(0, 1fr))",
      "2": "repeat(2, minmax(0, 1fr))",
      "3": "repeat(3, minmax(0, 1fr))",
      "4": "repeat(4, minmax(0, 1fr))",
      "5": "repeat(5, minmax(0, 1fr))",
      "6": "repeat(6, minmax(0, 1fr))",
      "7": "repeat(7, minmax(0, 1fr))",
      "8": "repeat(8, minmax(0, 1fr))",
      "9": "repeat(9, minmax(0, 1fr))",
      "10": "repeat(10, minmax(0, 1fr))",
      "11": "repeat(11, minmax(0, 1fr))",
      "12": "repeat(12, minmax(0, 1fr))",
      none: "none",
      subgrid: "subgrid",
    },
  },
  grow: {
    property: "flex-grow",
    values: {
      "0": "0",
    },
  },
  h: {
    property: "height",
    spacing: "positive",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  indent: {
    property: "text-indent",
    spacing: "signed",
  },
  inline: {
    property: "inline-size",
    spacing: "positive",
    values: {
      "2xl": "42rem",
      "2xs": "18rem",
      "3xl": "48rem",
      "3xs": "16rem",
      "4xl": "56rem",
      "5xl": "64rem",
      "6xl": "72rem",
      "7xl": "80rem",
      lg: "32rem",
      md: "28rem",
      sm: "24rem",
      xl: "36rem",
      xs: "20rem",
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  inset: {
    property: "inset",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "inset-be": {
    property: "inset-block-end",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "inset-bs": {
    property: "inset-block-start",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "inset-e": {
    property: "inset-inline-end",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "inset-s": {
    property: "inset-inline-start",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "inset-x": {
    property: "inset-inline",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "inset-y": {
    property: "inset-block",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  leading: {
    property: "line-height",
    spacing: "positive",
    values: {
      loose: "2",
      none: "1",
      normal: "1.5",
      relaxed: "1.625",
      snug: "1.375",
      tight: "1.25",
    },
  },
  left: {
    property: "left",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  list: {
    property: "list-style-type",
    values: {
      decimal: "decimal",
      disc: "disc",
      none: "none",
    },
  },
  "list-image": {
    property: "list-style-image",
    values: {
      none: "none",
    },
  },
  m: {
    property: "margin",
    spacing: "signed",
  },
  "mask-position": {
    property: "mask-position",
  },
  "mask-size": {
    property: "mask-size",
  },
  "max-block": {
    property: "max-block-size",
    spacing: "positive",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "max-h": {
    property: "max-height",
    spacing: "positive",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "max-inline": {
    property: "max-inline-size",
    spacing: "positive",
    values: {
      "2xl": "42rem",
      "2xs": "18rem",
      "3xl": "48rem",
      "3xs": "16rem",
      "4xl": "56rem",
      "5xl": "64rem",
      "6xl": "72rem",
      "7xl": "80rem",
      lg: "32rem",
      md: "28rem",
      sm: "24rem",
      xl: "36rem",
      xs: "20rem",
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "max-w": {
    property: "max-width",
    spacing: "positive",
    values: {
      "2xl": "42rem",
      "2xs": "18rem",
      "3xl": "48rem",
      "3xs": "16rem",
      "4xl": "56rem",
      "5xl": "64rem",
      "6xl": "72rem",
      "7xl": "80rem",
      lg: "32rem",
      md: "28rem",
      sm: "24rem",
      xl: "36rem",
      xs: "20rem",
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  mb: {
    property: "margin-bottom",
    spacing: "signed",
  },
  mbe: {
    property: "margin-block-end",
    spacing: "signed",
  },
  mbs: {
    property: "margin-block-start",
    spacing: "signed",
  },
  me: {
    property: "margin-inline-end",
    spacing: "signed",
  },
  "min-block": {
    property: "min-block-size",
    spacing: "positive",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "min-h": {
    property: "min-height",
    spacing: "positive",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "min-inline": {
    property: "min-inline-size",
    spacing: "positive",
    values: {
      "2xl": "42rem",
      "2xs": "18rem",
      "3xl": "48rem",
      "3xs": "16rem",
      "4xl": "56rem",
      "5xl": "64rem",
      "6xl": "72rem",
      "7xl": "80rem",
      lg: "32rem",
      md: "28rem",
      sm: "24rem",
      xl: "36rem",
      xs: "20rem",
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "min-w": {
    property: "min-width",
    spacing: "positive",
    values: {
      "2xl": "42rem",
      "2xs": "18rem",
      "3xl": "48rem",
      "3xs": "16rem",
      "4xl": "56rem",
      "5xl": "64rem",
      "6xl": "72rem",
      "7xl": "80rem",
      lg: "32rem",
      md: "28rem",
      sm: "24rem",
      xl: "36rem",
      xs: "20rem",
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  ml: {
    property: "margin-left",
    spacing: "signed",
  },
  mr: {
    property: "margin-right",
    spacing: "signed",
  },
  ms: {
    property: "margin-inline-start",
    spacing: "signed",
  },
  mt: {
    property: "margin-top",
    spacing: "signed",
  },
  mx: {
    property: "margin-inline",
    spacing: "signed",
  },
  my: {
    property: "margin-block",
    spacing: "signed",
  },
  object: {
    property: "object-position",
    values: {
      bottom: "bottom",
      "bottom-left": "left bottom",
      "bottom-right": "right bottom",
      center: "center",
      left: "left",
      right: "right",
      top: "top",
      "top-left": "left top",
      "top-right": "right top",
    },
  },
  opacity: {
    property: "opacity",
    values: {
      "0": "0%",
      "5": "5%",
      "10": "10%",
      "15": "15%",
      "20": "20%",
      "25": "25%",
      "30": "30%",
      "35": "35%",
      "40": "40%",
      "45": "45%",
      "50": "50%",
      "55": "55%",
      "60": "60%",
      "65": "65%",
      "70": "70%",
      "75": "75%",
      "80": "80%",
      "85": "85%",
      "90": "90%",
      "95": "95%",
      "100": "100%",
    },
  },
  order: {
    property: "order",
    values: {
      "1": "1",
      "2": "2",
      "3": "3",
      "4": "4",
      "5": "5",
      "6": "6",
      "7": "7",
      "8": "8",
      "9": "9",
      "10": "10",
      "11": "11",
      "12": "12",
      first: "-9999",
      last: "9999",
    },
  },
  origin: {
    property: "transform-origin",
    values: {
      bottom: "bottom",
      "bottom-left": "0 100%",
      "bottom-right": "100% 100%",
      center: "center",
      left: "0",
      right: "100%",
      top: "top",
      "top-left": "0 0",
      "top-right": "100% 0",
    },
  },
  "outline-offset": {
    property: "outline-offset",
    values: {
      "0": "0px",
      "1": "1px",
      "2": "2px",
      "4": "4px",
      "8": "8px",
    },
  },
  p: {
    property: "padding",
    spacing: "positive",
  },
  pb: {
    property: "padding-bottom",
    spacing: "positive",
  },
  pbe: {
    property: "padding-block-end",
    spacing: "positive",
  },
  pbs: {
    property: "padding-block-start",
    spacing: "positive",
  },
  pe: {
    property: "padding-inline-end",
    spacing: "positive",
  },
  perspective: {
    property: "perspective",
    values: {
      distant: "1200px",
      dramatic: "100px",
      midrange: "800px",
      near: "300px",
      none: "none",
      normal: "500px",
    },
  },
  "perspective-origin": {
    property: "perspective-origin",
    values: {
      bottom: "bottom",
      "bottom-left": "0 100%",
      "bottom-right": "100% 100%",
      center: "center",
      left: "0",
      right: "100%",
      top: "top",
      "top-left": "0 0",
      "top-right": "100% 0",
    },
  },
  pl: {
    property: "padding-left",
    spacing: "positive",
  },
  pr: {
    property: "padding-right",
    spacing: "positive",
  },
  ps: {
    property: "padding-inline-start",
    spacing: "positive",
  },
  pt: {
    property: "padding-top",
    spacing: "positive",
  },
  px: {
    property: "padding-inline",
    spacing: "positive",
  },
  py: {
    property: "padding-block",
    spacing: "positive",
  },
  right: {
    property: "right",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  rotate: {
    property: "rotate",
    values: {
      "0": "0deg",
      "1": "1deg",
      "2": "2deg",
      "3": "3deg",
      "6": "6deg",
      "12": "12deg",
      "45": "45deg",
      "90": "90deg",
      "180": "180deg",
    },
  },
  rounded: {
    property: "border-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  "rounded-bl": {
    property: "border-bottom-left-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  "rounded-br": {
    property: "border-bottom-right-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  "rounded-ee": {
    property: "border-end-end-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  "rounded-es": {
    property: "border-end-start-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  "rounded-se": {
    property: "border-start-end-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  "rounded-ss": {
    property: "border-start-start-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  "rounded-tl": {
    property: "border-top-left-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  "rounded-tr": {
    property: "border-top-right-radius",
    values: {
      "2xl": "1rem",
      "3xl": "1.5rem",
      "4xl": "2rem",
      full: "calc(infinity * 1px)",
      lg: "0.5rem",
      md: "0.375rem",
      none: "0",
      sm: "0.25rem",
      xl: "0.75rem",
      xs: "0.125rem",
    },
  },
  row: {
    property: "grid-row",
    values: {
      auto: "auto",
    },
  },
  "row-end": {
    property: "grid-row-end",
    values: {
      "1": "1",
      "2": "2",
      "3": "3",
      "4": "4",
      "5": "5",
      "6": "6",
      "7": "7",
      "8": "8",
      "9": "9",
      "10": "10",
      "11": "11",
      "12": "12",
      "13": "13",
      auto: "auto",
    },
  },
  "row-start": {
    property: "grid-row-start",
    values: {
      "1": "1",
      "2": "2",
      "3": "3",
      "4": "4",
      "5": "5",
      "6": "6",
      "7": "7",
      "8": "8",
      "9": "9",
      "10": "10",
      "11": "11",
      "12": "12",
      "13": "13",
      auto: "auto",
    },
  },
  scale: {
    property: "scale",
  },
  "scroll-m": {
    property: "scroll-margin",
    spacing: "signed",
  },
  "scroll-mb": {
    property: "scroll-margin-bottom",
    spacing: "signed",
  },
  "scroll-mbe": {
    property: "scroll-margin-block-end",
    spacing: "signed",
  },
  "scroll-mbs": {
    property: "scroll-margin-block-start",
    spacing: "signed",
  },
  "scroll-me": {
    property: "scroll-margin-inline-end",
    spacing: "signed",
  },
  "scroll-ml": {
    property: "scroll-margin-left",
    spacing: "signed",
  },
  "scroll-mr": {
    property: "scroll-margin-right",
    spacing: "signed",
  },
  "scroll-ms": {
    property: "scroll-margin-inline-start",
    spacing: "signed",
  },
  "scroll-mt": {
    property: "scroll-margin-top",
    spacing: "signed",
  },
  "scroll-mx": {
    property: "scroll-margin-inline",
    spacing: "signed",
  },
  "scroll-my": {
    property: "scroll-margin-block",
    spacing: "signed",
  },
  "scroll-p": {
    property: "scroll-padding",
    spacing: "positive",
  },
  "scroll-pb": {
    property: "scroll-padding-bottom",
    spacing: "positive",
  },
  "scroll-pbe": {
    property: "scroll-padding-block-end",
    spacing: "positive",
  },
  "scroll-pbs": {
    property: "scroll-padding-block-start",
    spacing: "positive",
  },
  "scroll-pe": {
    property: "scroll-padding-inline-end",
    spacing: "positive",
  },
  "scroll-pl": {
    property: "scroll-padding-left",
    spacing: "positive",
  },
  "scroll-pr": {
    property: "scroll-padding-right",
    spacing: "positive",
  },
  "scroll-ps": {
    property: "scroll-padding-inline-start",
    spacing: "positive",
  },
  "scroll-pt": {
    property: "scroll-padding-top",
    spacing: "positive",
  },
  "scroll-px": {
    property: "scroll-padding-inline",
    spacing: "positive",
  },
  "scroll-py": {
    property: "scroll-padding-block",
    spacing: "positive",
  },
  shrink: {
    property: "flex-shrink",
    values: {
      "0": "0",
    },
  },
  tab: {
    property: "tab-size",
    values: {
      "2": "2",
      "4": "4",
      "8": "8",
    },
  },
  top: {
    property: "top",
    spacing: "signed",
    values: {
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  tracking: {
    property: "letter-spacing",
    values: {
      normal: "0em",
      tight: "-0.025em",
      tighter: "-0.05em",
      wide: "0.025em",
      wider: "0.05em",
      widest: "0.1em",
    },
  },
  transform: {
    property: "transform",
  },
  "underline-offset": {
    property: "text-underline-offset",
    values: {
      "0": "0px",
      "1": "1px",
      "2": "2px",
      "4": "4px",
      "8": "8px",
      auto: "auto",
    },
  },
  w: {
    property: "width",
    spacing: "positive",
    values: {
      "2xl": "42rem",
      "2xs": "18rem",
      "3xl": "48rem",
      "3xs": "16rem",
      "4xl": "56rem",
      "5xl": "64rem",
      "6xl": "72rem",
      "7xl": "80rem",
      lg: "32rem",
      md: "28rem",
      sm: "24rem",
      xl: "36rem",
      xs: "20rem",
      "1/2": "calc(1 / 2 * 100%)",
      "1/3": "calc(1 / 3 * 100%)",
      "1/4": "calc(1 / 4 * 100%)",
      "1/5": "calc(1 / 5 * 100%)",
      "1/6": "calc(1 / 6 * 100%)",
      "1/12": "calc(1 / 12 * 100%)",
      "2/3": "calc(2 / 3 * 100%)",
      "2/4": "calc(2 / 4 * 100%)",
      "2/5": "calc(2 / 5 * 100%)",
      "2/6": "calc(2 / 6 * 100%)",
      "2/12": "calc(2 / 12 * 100%)",
      "3/4": "calc(3 / 4 * 100%)",
      "3/5": "calc(3 / 5 * 100%)",
      "3/6": "calc(3 / 6 * 100%)",
      "3/12": "calc(3 / 12 * 100%)",
      "4/5": "calc(4 / 5 * 100%)",
      "4/6": "calc(4 / 6 * 100%)",
      "4/12": "calc(4 / 12 * 100%)",
      "5/6": "calc(5 / 6 * 100%)",
      "5/12": "calc(5 / 12 * 100%)",
      "6/12": "calc(6 / 12 * 100%)",
      "7/12": "calc(7 / 12 * 100%)",
      "8/12": "calc(8 / 12 * 100%)",
      "9/12": "calc(9 / 12 * 100%)",
      "10/12": "calc(10 / 12 * 100%)",
      "11/12": "calc(11 / 12 * 100%)",
    },
  },
  "will-change": {
    property: "will-change",
  },
  z: {
    property: "z-index",
    values: {
      "0": "0",
      "10": "10",
      "20": "20",
      "30": "30",
      "40": "40",
      "50": "50",
      auto: "auto",
    },
  },
  zoom: {
    property: "zoom",
    values: {
      "50": "50%",
      "75": "75%",
      "90": "90%",
      "95": "95%",
      "100": "100%",
      "105": "105%",
      "110": "110%",
      "125": "125%",
      "150": "150%",
      "200": "200%",
    },
  },
};

/** Each theme namespace of the default theme, by its name. */
export const TAILWIND_THEME_NAMESPACES: Readonly<
  Record<string, TailwindThemeNamespace>
> = {
  "--animate": {
    roots: {
      animate: "animation",
    },
    values: ["bounce", "ping", "pulse", "spin"],
  },
  "--aspect": {
    roots: {
      aspect: "aspect-ratio",
    },
    values: ["video"],
  },
  "--breakpoint": {
    roots: {
      "max-w-screen": "max-width",
    },
    values: ["2xl", "lg", "md", "sm", "xl"],
  },
  "--color": {
    roots: {
      accent: "accent-color",
      bg: "background-color",
      border: "border-color",
      "border-b": "border-bottom-color",
      "border-be": "border-block-end-color",
      "border-bs": "border-block-start-color",
      "border-e": "border-inline-end-color",
      "border-l": "border-left-color",
      "border-r": "border-right-color",
      "border-s": "border-inline-start-color",
      "border-t": "border-top-color",
      "border-x": "border-inline-color",
      "border-y": "border-block-color",
      caret: "caret-color",
      decoration: "text-decoration-color",
      fill: "fill",
      outline: "outline-color",
      stroke: "stroke",
      text: "color",
    },
    values: [
      "amber-100",
      "amber-200",
      "amber-300",
      "amber-400",
      "amber-50",
      "amber-500",
      "amber-600",
      "amber-700",
      "amber-800",
      "amber-900",
      "amber-950",
      "black",
      "blue-100",
      "blue-200",
      "blue-300",
      "blue-400",
      "blue-50",
      "blue-500",
      "blue-600",
      "blue-700",
      "blue-800",
      "blue-900",
      "blue-950",
      "cyan-100",
      "cyan-200",
      "cyan-300",
      "cyan-400",
      "cyan-50",
      "cyan-500",
      "cyan-600",
      "cyan-700",
      "cyan-800",
      "cyan-900",
      "cyan-950",
      "emerald-100",
      "emerald-200",
      "emerald-300",
      "emerald-400",
      "emerald-50",
      "emerald-500",
      "emerald-600",
      "emerald-700",
      "emerald-800",
      "emerald-900",
      "emerald-950",
      "fuchsia-100",
      "fuchsia-200",
      "fuchsia-300",
      "fuchsia-400",
      "fuchsia-50",
      "fuchsia-500",
      "fuchsia-600",
      "fuchsia-700",
      "fuchsia-800",
      "fuchsia-900",
      "fuchsia-950",
      "gray-100",
      "gray-200",
      "gray-300",
      "gray-400",
      "gray-50",
      "gray-500",
      "gray-600",
      "gray-700",
      "gray-800",
      "gray-900",
      "gray-950",
      "green-100",
      "green-200",
      "green-300",
      "green-400",
      "green-50",
      "green-500",
      "green-600",
      "green-700",
      "green-800",
      "green-900",
      "green-950",
      "indigo-100",
      "indigo-200",
      "indigo-300",
      "indigo-400",
      "indigo-50",
      "indigo-500",
      "indigo-600",
      "indigo-700",
      "indigo-800",
      "indigo-900",
      "indigo-950",
      "lime-100",
      "lime-200",
      "lime-300",
      "lime-400",
      "lime-50",
      "lime-500",
      "lime-600",
      "lime-700",
      "lime-800",
      "lime-900",
      "lime-950",
      "mauve-100",
      "mauve-200",
      "mauve-300",
      "mauve-400",
      "mauve-50",
      "mauve-500",
      "mauve-600",
      "mauve-700",
      "mauve-800",
      "mauve-900",
      "mauve-950",
      "mist-100",
      "mist-200",
      "mist-300",
      "mist-400",
      "mist-50",
      "mist-500",
      "mist-600",
      "mist-700",
      "mist-800",
      "mist-900",
      "mist-950",
      "neutral-100",
      "neutral-200",
      "neutral-300",
      "neutral-400",
      "neutral-50",
      "neutral-500",
      "neutral-600",
      "neutral-700",
      "neutral-800",
      "neutral-900",
      "neutral-950",
      "olive-100",
      "olive-200",
      "olive-300",
      "olive-400",
      "olive-50",
      "olive-500",
      "olive-600",
      "olive-700",
      "olive-800",
      "olive-900",
      "olive-950",
      "orange-100",
      "orange-200",
      "orange-300",
      "orange-400",
      "orange-50",
      "orange-500",
      "orange-600",
      "orange-700",
      "orange-800",
      "orange-900",
      "orange-950",
      "pink-100",
      "pink-200",
      "pink-300",
      "pink-400",
      "pink-50",
      "pink-500",
      "pink-600",
      "pink-700",
      "pink-800",
      "pink-900",
      "pink-950",
      "purple-100",
      "purple-200",
      "purple-300",
      "purple-400",
      "purple-50",
      "purple-500",
      "purple-600",
      "purple-700",
      "purple-800",
      "purple-900",
      "purple-950",
      "red-100",
      "red-200",
      "red-300",
      "red-400",
      "red-50",
      "red-500",
      "red-600",
      "red-700",
      "red-800",
      "red-900",
      "red-950",
      "rose-100",
      "rose-200",
      "rose-300",
      "rose-400",
      "rose-50",
      "rose-500",
      "rose-600",
      "rose-700",
      "rose-800",
      "rose-900",
      "rose-950",
      "sky-100",
      "sky-200",
      "sky-300",
      "sky-400",
      "sky-50",
      "sky-500",
      "sky-600",
      "sky-700",
      "sky-800",
      "sky-900",
      "sky-950",
      "slate-100",
      "slate-200",
      "slate-300",
      "slate-400",
      "slate-50",
      "slate-500",
      "slate-600",
      "slate-700",
      "slate-800",
      "slate-900",
      "slate-950",
      "stone-100",
      "stone-200",
      "stone-300",
      "stone-400",
      "stone-50",
      "stone-500",
      "stone-600",
      "stone-700",
      "stone-800",
      "stone-900",
      "stone-950",
      "taupe-100",
      "taupe-200",
      "taupe-300",
      "taupe-400",
      "taupe-50",
      "taupe-500",
      "taupe-600",
      "taupe-700",
      "taupe-800",
      "taupe-900",
      "taupe-950",
      "teal-100",
      "teal-200",
      "teal-300",
      "teal-400",
      "teal-50",
      "teal-500",
      "teal-600",
      "teal-700",
      "teal-800",
      "teal-900",
      "teal-950",
      "violet-100",
      "violet-200",
      "violet-300",
      "violet-400",
      "violet-50",
      "violet-500",
      "violet-600",
      "violet-700",
      "violet-800",
      "violet-900",
      "violet-950",
      "white",
      "yellow-100",
      "yellow-200",
      "yellow-300",
      "yellow-400",
      "yellow-50",
      "yellow-500",
      "yellow-600",
      "yellow-700",
      "yellow-800",
      "yellow-900",
      "yellow-950",
      "zinc-100",
      "zinc-200",
      "zinc-300",
      "zinc-400",
      "zinc-50",
      "zinc-500",
      "zinc-600",
      "zinc-700",
      "zinc-800",
      "zinc-900",
      "zinc-950",
    ],
  },
  "--container": {
    roots: {
      basis: "flex-basis",
      columns: "columns",
      inline: "inline-size",
      "max-inline": "max-inline-size",
      "max-w": "max-width",
      "min-inline": "min-inline-size",
      "min-w": "min-width",
      w: "width",
    },
    values: [
      "2xl",
      "2xs",
      "3xl",
      "3xs",
      "4xl",
      "5xl",
      "6xl",
      "7xl",
      "lg",
      "md",
      "sm",
      "xl",
      "xs",
    ],
  },
  "--ease": {
    roots: {
      ease: "transition-timing-function",
    },
    values: ["in", "in-out", "out"],
  },
  "--font": {
    roots: {
      font: "font-family",
    },
    values: ["mono", "sans", "serif"],
  },
  "--font-weight": {
    roots: {
      font: "font-weight",
    },
    values: [
      "black",
      "bold",
      "extrabold",
      "extralight",
      "light",
      "medium",
      "normal",
      "semibold",
      "thin",
    ],
  },
  "--leading": {
    roots: {
      leading: "line-height",
    },
    values: ["loose", "normal", "relaxed", "snug", "tight"],
  },
  "--perspective": {
    roots: {
      perspective: "perspective",
    },
    values: ["distant", "dramatic", "midrange", "near", "normal"],
  },
  "--radius": {
    roots: {
      rounded: "border-radius",
      "rounded-bl": "border-bottom-left-radius",
      "rounded-br": "border-bottom-right-radius",
      "rounded-ee": "border-end-end-radius",
      "rounded-es": "border-end-start-radius",
      "rounded-se": "border-start-end-radius",
      "rounded-ss": "border-start-start-radius",
      "rounded-tl": "border-top-left-radius",
      "rounded-tr": "border-top-right-radius",
    },
    values: ["2xl", "3xl", "4xl", "lg", "md", "sm", "xl", "xs"],
  },
  "--tracking": {
    roots: {
      tracking: "letter-spacing",
    },
    values: ["normal", "tight", "tighter", "wide", "wider", "widest"],
  },
};
