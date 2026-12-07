import type { ReactNode } from 'react';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

/**
 * Vector-only icon set. No emoji and no icon-font dependency.
 * Icons are decorative: any control that contains one must supply its own
 * accessibility label.
 */
export type IconName =
  | 'mic'
  | 'mic-off'
  | 'play'
  | 'pause'
  | 'stop'
  | 'skip-back'
  | 'skip-forward'
  | 'phone'
  | 'phone-off'
  | 'lock'
  | 'shield-check'
  | 'check'
  | 'close'
  | 'plus'
  | 'reply'
  | 'reaction'
  | 'send'
  | 'users'
  | 'user'
  | 'calendar'
  | 'clock'
  | 'settings'
  | 'bell'
  | 'wifi-off'
  | 'alert'
  | 'trash'
  | 'qr'
  | 'bolt'
  | 'wave'
  | 'radio'
  | 'chevron-right'
  | 'chevron-left'
  | 'more'
  | 'image'
  | 'download'
  | 'volume'
  | 'volume-off'
  | 'moon'
  | 'sun'
  | 'key'
  | 'widget'
  | 'arrow-right';

export interface IconProps {
  name: IconName;
  /** Must come from theme colours; never pass a literal. */
  color: string;
  size?: number;
  strokeWidth?: number;
  testID?: string;
}

function glyph(name: IconName, color: string, sw: number): ReactNode {
  const stroke = {
    stroke: color,
    strokeWidth: sw,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  const solid = { fill: color, stroke: 'none' as const };

  switch (name) {
    case 'mic':
      return (
        <>
          <Rect x={9} y={2} width={6} height={12} rx={3} {...stroke} />
          <Path d="M5 11v1a7 7 0 0 0 14 0v-1" {...stroke} />
          <Path d="M12 19v3M8 22h8" {...stroke} />
        </>
      );
    case 'mic-off':
      return (
        <>
          <Path d="M4 4l16 16" {...stroke} />
          <Path d="M9 9v4a3 3 0 0 0 4.7 2.5M15 11V5a3 3 0 0 0-5.5-1.6" {...stroke} />
          <Path d="M5 11v1a7 7 0 0 0 11.6 5.3M12 19v3M8 22h8" {...stroke} />
        </>
      );
    case 'play':
      return <Path d="M8 4.5 20 12 8 19.5z" {...solid} />;
    case 'pause':
      return (
        <>
          <Rect x={6} y={4} width={4} height={16} rx={1} {...solid} />
          <Rect x={14} y={4} width={4} height={16} rx={1} {...solid} />
        </>
      );
    case 'stop':
      return <Rect x={5.5} y={5.5} width={13} height={13} rx={2} {...solid} />;
    case 'skip-back':
      return (
        <>
          <Path d="M19 5v14L8 12z" {...solid} />
          <Rect x={3.5} y={5} width={2} height={14} rx={1} {...solid} />
        </>
      );
    case 'skip-forward':
      return (
        <>
          <Path d="M5 5v14l11-7z" {...solid} />
          <Rect x={18.5} y={5} width={2} height={14} rx={1} {...solid} />
        </>
      );
    case 'phone':
      return (
        <Path
          d="M6.6 3h3l1.5 4-2 1.4a13 13 0 0 0 6.5 6.5l1.4-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.2 2 2 0 0 1 6.6 3z"
          {...stroke}
        />
      );
    case 'phone-off':
      return (
        <>
          <Path d="M3 3l18 18" {...stroke} />
          <Path
            d="M6.6 3h3l1.5 4-2 1.4a13 13 0 0 0 6.5 6.5l1.4-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.2 2 2 0 0 1 6.6 3z"
            {...stroke}
          />
        </>
      );
    case 'lock':
      return (
        <>
          <Rect x={4} y={10} width={16} height={11} rx={2} {...stroke} />
          <Path d="M8 10V7a4 4 0 0 1 8 0v3" {...stroke} />
          <Circle cx={12} cy={15.5} r={1.4} {...solid} />
        </>
      );
    case 'shield-check':
      return (
        <>
          <Path d="M12 2.5 20 5v6c0 5-3.3 9-8 10.5C7.3 20 4 16 4 11V5z" {...stroke} />
          <Path d="m8.4 11.9 2.5 2.6 4.7-5" {...stroke} />
        </>
      );
    case 'check':
      return <Path d="m4 12.5 5.2 5.2L20 6.5" {...stroke} />;
    case 'close':
      return <Path d="M5 5l14 14M19 5 5 19" {...stroke} />;
    case 'plus':
      return <Path d="M12 5v14M5 12h14" {...stroke} />;
    case 'reply':
      return (
        <>
          <Path d="m9 7-5 5 5 5" {...stroke} />
          <Path d="M4 12h9a7 7 0 0 1 7 7v1" {...stroke} />
        </>
      );
    case 'reaction':
      return (
        <Path
          d="M12 20.5S4.7 16 4.7 10.6A4.1 4.1 0 0 1 12 8.1a4.1 4.1 0 0 1 7.3 2.5C19.3 16 12 20.5 12 20.5z"
          {...stroke}
        />
      );
    case 'send':
      return (
        <>
          <Path d="M3 12 21 4l-7 18-2.6-7.4z" {...stroke} />
          <Path d="M11.4 14.6 21 4" {...stroke} />
        </>
      );
    case 'users':
      return (
        <>
          <Circle cx={9} cy={8} r={3} {...stroke} />
          <Path d="M3 20v-1.8A6.2 6.2 0 0 1 15 20v0" {...stroke} />
          <Path d="M16 5.6a3 3 0 0 1 0 5.8" {...stroke} />
          <Path d="M18 14.3A5 5 0 0 1 21 18.7V20h-3" {...stroke} />
        </>
      );
    case 'user':
      return (
        <>
          <Circle cx={12} cy={8} r={4} {...stroke} />
          <Path d="M4 21v-2a8 8 0 0 1 16 0v2" {...stroke} />
        </>
      );
    case 'calendar':
      return (
        <>
          <Rect x={3} y={5} width={18} height={16} rx={2} {...stroke} />
          <Path d="M3 10h18M8 3v4M16 3v4" {...stroke} />
        </>
      );
    case 'clock':
      return (
        <>
          <Circle cx={12} cy={12} r={9} {...stroke} />
          <Path d="M12 6.5V12l3.8 2.3" {...stroke} />
        </>
      );
    case 'settings':
      return (
        <>
          <Path d="M4 7h9M18 7h2M4 17h2M11 17h9" {...stroke} />
          <Circle cx={16} cy={7} r={2.2} {...stroke} />
          <Circle cx={8} cy={17} r={2.2} {...stroke} />
        </>
      );
    case 'bell':
      return (
        <>
          <Path d="M18 9a6 6 0 0 0-12 0c0 6-2 7-2 8h16c0-1-2-2-2-8z" {...stroke} />
          <Path d="M10 20a2 2 0 0 0 4 0" {...stroke} />
        </>
      );
    case 'wifi-off':
      return (
        <>
          <Path d="M3 3l18 18" {...stroke} />
          <Path d="M5.5 12.6a11 11 0 0 1 3.7-2.2M2.5 8.9A16 16 0 0 1 7.4 6.2M12 18.2h.01" {...stroke} />
          <Path d="M16.4 10.4a11 11 0 0 1 2.1 2.2M21.5 8.9a16 16 0 0 0-4.4-2.5" {...stroke} />
        </>
      );
    case 'alert':
      return (
        <>
          <Path d="M12 3 22 21H2z" {...stroke} />
          <Path d="M12 9v5.5" {...stroke} />
          <Line x1={12} y1={18} x2={12} y2={18} {...stroke} />
        </>
      );
    case 'trash':
      return (
        <>
          <Path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" {...stroke} />
          <Path d="M10 11v6M14 11v6" {...stroke} />
        </>
      );
    case 'qr':
      return (
        <>
          <Rect x={3} y={3} width={7} height={7} rx={1} {...stroke} />
          <Rect x={14} y={3} width={7} height={7} rx={1} {...stroke} />
          <Rect x={3} y={14} width={7} height={7} rx={1} {...stroke} />
          <Rect x={6} y={6} width={1} height={1} {...solid} />
          <Rect x={17} y={6} width={1} height={1} {...solid} />
          <Rect x={6} y={17} width={1} height={1} {...solid} />
          <Path d="M14 14h3v3h-3zM19 19h2v2h-2zM14 19h2M19 14h2" {...stroke} />
        </>
      );
    case 'bolt':
      return <Path d="M13 2 4 14h7l-1 8 9-12h-7z" {...stroke} />;
    case 'wave':
      return <Path d="M2 12h2l2-6 3 12 3-16 3 20 3-10h4" {...stroke} />;
    case 'radio':
      return (
        <>
          <Rect x={5} y={7} width={14} height={14} rx={2} {...stroke} />
          <Path d="M9 7V3h6v4M9 14h6" {...stroke} />
          <Circle cx={9.5} cy={17.5} r={1} {...solid} />
          <Circle cx={14.5} cy={17.5} r={1} {...solid} />
        </>
      );
    case 'chevron-right':
      return <Path d="m9 5 7 7-7 7" {...stroke} />;
    case 'chevron-left':
      return <Path d="m15 5-7 7 7 7" {...stroke} />;
    case 'more':
      return (
        <>
          <Circle cx={5} cy={12} r={1.6} {...solid} />
          <Circle cx={12} cy={12} r={1.6} {...solid} />
          <Circle cx={19} cy={12} r={1.6} {...solid} />
        </>
      );
    case 'image':
      return (
        <>
          <Rect x={3} y={4} width={18} height={16} rx={2} {...stroke} />
          <Circle cx={8.5} cy={9.5} r={1.8} {...stroke} />
          <Path d="m4 18 5-5 4 4 3-3 4 4" {...stroke} />
        </>
      );
    case 'download':
      return <Path d="M12 3v12M7 11l5 5 5-5M4 20h16" {...stroke} />;
    case 'volume':
      return (
        <>
          <Path d="M4 9v6h4l5 4V5L8 9z" {...stroke} />
          <Path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11" {...stroke} />
        </>
      );
    case 'volume-off':
      return (
        <>
          <Path d="M4 9v6h4l5 4V5L8 9z" {...stroke} />
          <Path d="M17 9l5 6M22 9l-5 6" {...stroke} />
        </>
      );
    case 'moon':
      return <Path d="M20 15.5A9 9 0 0 1 8.5 4 9 9 0 1 0 20 15.5z" {...stroke} />;
    case 'sun':
      return (
        <>
          <Circle cx={12} cy={12} r={4} {...stroke} />
          <Path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19" {...stroke} />
        </>
      );
    case 'key':
      return (
        <>
          <Circle cx={8} cy={12} r={4} {...stroke} />
          <Path d="M11 12h10l-2 2 2 2h-3l-2 2" {...stroke} />
        </>
      );
    case 'widget':
      return (
        <>
          <Rect x={3} y={3} width={8} height={8} rx={1.5} {...stroke} />
          <Rect x={13} y={3} width={8} height={8} rx={1.5} {...stroke} />
          <Rect x={3} y={13} width={8} height={8} rx={1.5} {...stroke} />
          <Rect x={13} y={13} width={8} height={8} rx={1.5} {...stroke} />
        </>
      );
    case 'arrow-right':
      return <Path d="M4 12h16M14 6l6 6-6 6" {...stroke} />;
    default:
      return null;
  }
}

export function Icon({ name, color, size = 24, strokeWidth = 1.8, testID }: IconProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID={testID}
    >
      {glyph(name, color, strokeWidth)}
    </Svg>
  );
}
