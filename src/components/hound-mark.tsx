/** The logo and favicon share one canonical, original SVG silhouette. */
export function HoundMark() {
  return (
    <span
      className="hound-mark"
      aria-hidden="true"
      style={{
        background: "transparent",
        padding: 0,
        letterSpacing: "normal",
        color: "inherit",
      }}
    >
      <span className="hound-silhouette" />
    </span>
  );
}
