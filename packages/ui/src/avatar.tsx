import { cn } from './cn';

/**
 * Avatar Steam (URL validée côté API : CDN steamstatic en HTTPS) avec repli
 * sur les initiales. `alt` vide : le nom est toujours affiché à côté.
 */
export function Avatar({
  src,
  name,
  size = 32,
  className,
}: {
  src: string | null;
  name: string;
  size?: number;
  className?: string;
}) {
  const initials = name.trim().slice(0, 2).toUpperCase() || '?';
  return (
    <span
      className={cn(
        'inline-grid shrink-0 place-items-center overflow-hidden rounded-sm border border-line-strong bg-raised font-display font-bold text-fg-2',
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {src ? (
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          className="size-full object-cover"
        />
      ) : (
        <span aria-hidden>{initials}</span>
      )}
    </span>
  );
}
