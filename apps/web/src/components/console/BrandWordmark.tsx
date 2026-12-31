/**
 * Round 19: the brand-v2 wordmark for the console, the same lettering as the apps
 * (lib/ui/sg_brand.dart): "Saaradhi" in the surface's text colour, "Go" always amber, Inter black.
 * `tag` adds the small ADMIN label. Replaces the old serif "SAARADHI GO".
 */
export function BrandWordmark({ tag }: { tag?: string }) {
  return (
    <span className="sg-wm" aria-hidden="true">
      <span className="sg-wm__name">
        Saaradhi<span className="sg-wm__go">Go</span>
      </span>
      {tag ? <span className="sg-wm__tag">{tag}</span> : null}
    </span>
  );
}
