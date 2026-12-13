import Image, { getImageProps } from "next/image";

type BrandLogoProps = {
  className?: string;
  desktopHeightClassName?: string;
  mobileHeightClassName?: string;
  priority?: boolean;
};

type BrandBadgeProps = {
  className?: string;
  textClassName?: string;
};

export function BrandLogo({
  className = "",
  desktopHeightClassName = "sm:h-16",
  mobileHeightClassName = "h-8",
  priority = false,
}: BrandLogoProps) {
  return (
    <Image
      alt="Kicker News"
      className={`${mobileHeightClassName} w-auto object-contain ${desktopHeightClassName} ${className}`.trim()}
      height={1024}
      priority={priority}
      src="/logo-horizontal.png"
      width={1536}
    />
  );
}

/**
 * The 36 px header and footer mark. `next/image` given `sizes` would offer every
 * width (128 px on a 3x screen), so its fixed 1x/2x candidates (48 and 96 px)
 * are kept and `sizes` is added to the element.
 */
export function BrandIcon({ className }: { className: string }) {
  const { props } = getImageProps({ alt: "Kicker News", height: 36, src: "/logo-icon.png", width: 36 });

  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} alt="Kicker News" className={className} sizes="36px" />;
}

export function BrandBadge({
  className = "",
  textClassName = "",
}: BrandBadgeProps) {
  return (
    <span
      className={`inline-flex min-h-9 items-center rounded-full border border-sky-200 bg-white px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.22em] text-sky-800 ${className}`.trim()}
    >
      <span className={textClassName}>Kicker News</span>
    </span>
  );
}
