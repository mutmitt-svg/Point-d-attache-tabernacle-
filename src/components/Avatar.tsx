const PALETTES = [
  { bg: '#e6f4f1', fg: '#0b6e63' },
  { bg: '#eef2ff', fg: '#3730a3' },
  { bg: '#fef3c7', fg: '#92400e' },
  { bg: '#f1f5f9', fg: '#334155' },
  { bg: '#fce7f3', fg: '#9d174d' },
  { bg: '#e0f2fe', fg: '#075985' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getTone(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

export function Avatar({ name, size = 'sm' }: { name: string; size?: 'xs' | 'sm' | 'md' | 'lg' }) {
  const tone = getTone(name || '?');
  return (
    <span
      className={`avatar avatar-${size}`}
      style={{ backgroundColor: tone.bg, color: tone.fg }}
      aria-hidden="true"
    >
      {getInitials(name || '?')}
    </span>
  );
}
