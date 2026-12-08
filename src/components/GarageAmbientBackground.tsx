import React from 'react';
import { BRAND_LOGO_URL } from '../assets/brandLogo';

interface GarageAmbientBackgroundProps {
  isDarkTheme?: boolean;
}

const MiniHexBolt: React.FC<{
  className?: string;
  stroke: string;
  size?: number;
}> = ({ className = '', stroke, size = 26 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    className={className}
  >
    <polygon
      points="16,3 27,9.5 27,22.5 16,29 5,22.5 5,9.5"
      fill="none"
      stroke={stroke}
      strokeWidth="1.6"
    />
    <circle cx="16" cy="16" r="5.5" fill="none" stroke={stroke} strokeWidth="1.4" />
  </svg>
);

const MiniWrenchIcon: React.FC<{
  className?: string;
  stroke: string;
  size?: number;
}> = ({ className = '', stroke, size = 46 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 48 48"
    className={className}
  >
    <path
      d="M31.5 8.5a8.5 8.5 0 0 0-9.6 11.4L10.4 31.4a3.2 3.2 0 1 0 4.5 4.5l11.5-11.5a8.5 8.5 0 0 0 11.4-9.6l-4.6 4.6-4.3-1.1-1.1-4.3 3.7-5.5z"
      fill="none"
      stroke={stroke}
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const GarageAmbientBackground: React.FC<GarageAmbientBackgroundProps> = ({
  isDarkTheme = false,
}) => {
  const dotColor = isDarkTheme ? 'rgba(163, 163, 163, 0.18)' : 'rgba(148, 163, 184, 0.34)';
  const strokePrimary = isDarkTheme ? 'rgba(30, 167, 77, 0.28)' : 'rgba(30, 167, 77, 0.22)';
  const strokeSecondary = isDarkTheme ? 'rgba(180, 180, 180, 0.20)' : 'rgba(100, 116, 139, 0.17)';
  const logoOpacity = isDarkTheme ? 'opacity-[0.14] brightness-110' : 'opacity-[0.11]';
  const logoOpacitySoft = isDarkTheme ? 'opacity-[0.10] brightness-110' : 'opacity-[0.08]';

  return (
    <div
      aria-hidden="true"
      className="garage-ambient-layer fixed inset-0 z-0 pointer-events-none overflow-hidden select-none print:hidden"
    >
      {/* 1. Architectural Workshop Dot Grid */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(${dotColor} 1.15px, transparent 1.15px)`,
          backgroundSize: '34px 34px',
          WebkitMaskImage:
            'radial-gradient(ellipse 92% 88% at 50% 48%, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.95) 72%, transparent 100%)',
          maskImage:
            'radial-gradient(ellipse 92% 88% at 50% 48%, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.95) 72%, transparent 100%)',
        }}
      />

      {/* 2. Ambient Emerald Breathing Washes (Center + Opposite Corners) */}
      <div
        className="absolute top-[22%] left-[34%] w-[460px] h-[460px] rounded-full ambient-breathe-slow"
        style={{
          background: isDarkTheme
            ? 'radial-gradient(circle, rgba(30, 167, 77, 0.085) 0%, rgba(30, 167, 77, 0) 68%)'
            : 'radial-gradient(circle, rgba(30, 167, 77, 0.065) 0%, rgba(30, 167, 77, 0) 68%)',
        }}
      />
      <div
        className="absolute -top-32 -right-32 w-[480px] h-[480px] rounded-full ambient-breathe-offset"
        style={{
          background: isDarkTheme
            ? 'radial-gradient(circle, rgba(30, 167, 77, 0.11) 0%, rgba(30, 167, 77, 0) 68%)'
            : 'radial-gradient(circle, rgba(30, 167, 77, 0.075) 0%, rgba(30, 167, 77, 0) 68%)',
        }}
      />
      <div
        className="absolute -bottom-36 -left-36 w-[500px] h-[500px] rounded-full ambient-breathe-slow"
        style={{
          background: isDarkTheme
            ? 'radial-gradient(circle, rgba(30, 167, 77, 0.09) 0%, rgba(30, 167, 77, 0) 70%)'
            : 'radial-gradient(circle, rgba(30, 167, 77, 0.065) 0%, rgba(30, 167, 77, 0) 70%)',
        }}
      />

      {/* 3. CENTER FIELD: Advance Auto Crest + Calibration Gauge Ring */}
      <div className="absolute top-[36%] left-[44%] sm:left-[47%] -translate-x-1/2 -translate-y-1/2 w-52 h-52 sm:w-64 sm:h-64 flex items-center justify-center">
        <svg viewBox="0 0 220 220" className="absolute inset-0 w-full h-full">
          <g className="origin-center ambient-spin-ultra-slow">
            <circle
              cx="110"
              cy="110"
              r="94"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.4"
              strokeDasharray="6 12"
            />
            <circle
              cx="110"
              cy="110"
              r="76"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="1.1"
              strokeDasharray="24 10"
            />
          </g>
        </svg>
        <img
          src={BRAND_LOGO_URL}
          alt=""
          className={`w-24 h-24 sm:w-28 sm:h-28 object-contain ambient-float-calm ${logoOpacity}`}
        />
      </div>

      {/* 4. CENTER-RIGHT FIELD: Geometric Motorbike Line Silhouette + Rolling Wheels */}
      <div className="absolute top-[43%] left-[58%] sm:left-[63%] w-56 h-36 sm:w-64 sm:h-40 ambient-float-offset">
        <svg viewBox="0 0 260 150" className="w-full h-full overflow-visible">
          {/* Rear Wheel */}
          <g className="origin-[64px_102px] ambient-spin-slow">
            <circle cx="64" cy="102" r="28" fill="none" stroke={strokePrimary} strokeWidth="2" />
            <circle cx="64" cy="102" r="20" fill="none" stroke={strokeSecondary} strokeWidth="1.2" strokeDasharray="6 5" />
            <circle cx="64" cy="102" r="6" fill="none" stroke={strokePrimary} strokeWidth="1.5" />
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <line
                key={deg}
                x1="64"
                y1="78"
                x2="64"
                y2="96"
                stroke={strokeSecondary}
                strokeWidth="1"
                transform={`rotate(${deg} 64 102)`}
              />
            ))}
          </g>

          {/* Front Wheel */}
          <g className="origin-[194px_102px] ambient-spin-slow">
            <circle cx="194" cy="102" r="28" fill="none" stroke={strokePrimary} strokeWidth="2" />
            <circle cx="194" cy="102" r="20" fill="none" stroke={strokeSecondary} strokeWidth="1.2" strokeDasharray="6 5" />
            <circle cx="194" cy="102" r="6" fill="none" stroke={strokePrimary} strokeWidth="1.5" />
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <line
                key={deg}
                x1="194"
                y1="78"
                x2="194"
                y2="96"
                stroke={strokeSecondary}
                strokeWidth="1"
                transform={`rotate(${deg} 194 102)`}
              />
            ))}
          </g>

          {/* Clean Bike Frame & Fork Silhouette */}
          <path
            d="M64 102 L112 96 L142 64 L168 58 L194 102 M112 96 L96 66 L138 64 M156 44 L174 44 L168 58 M64 70 L96 66"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Kinetic Motion Trail */}
          <line
            x1="8"
            y1="136"
            x2="236"
            y2="136"
            stroke={strokePrimary}
            strokeWidth="1.4"
            strokeDasharray="16 20"
            className="ambient-road-drift"
          />
        </svg>
      </div>

      {/* 5. UPPER-LEFT: Interlocking Precision Sprocket */}
      <div className="absolute top-[13%] left-[9%] w-32 h-32 sm:w-36 sm:h-36">
        <svg viewBox="0 0 140 140" className="w-full h-full overflow-visible">
          <g className="origin-[70px_70px] ambient-spin-reverse">
            <circle
              cx="70"
              cy="70"
              r="42"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="1.6"
              strokeDasharray="8 7"
            />
            <circle cx="70" cy="70" r="28" fill="none" stroke={strokePrimary} strokeWidth="1.4" />
            <circle cx="70" cy="70" r="9" fill="none" stroke={strokeSecondary} strokeWidth="1.4" />
          </g>
        </svg>
      </div>

      {/* 6. UPPER-CENTER-LEFT: Subtle RPM Tachometer Arc & Wrench */}
      <div className="hidden sm:flex absolute top-[18%] left-[29%] items-center gap-3 ambient-sway-calm">
        <MiniWrenchIcon stroke={strokePrimary} size={42} />
        <MiniHexBolt stroke={strokeSecondary} size={24} className="mt-4" />
      </div>

      {/* 7. UPPER-CENTER-RIGHT: Drifting Advance Auto Mini Emblem */}
      <div className="absolute top-[16%] left-[64%] sm:left-[68%] flex items-center justify-center w-24 h-24">
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
          <circle
            cx="50"
            cy="50"
            r="40"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth="1.2"
            strokeDasharray="4 7"
            className="origin-center ambient-spin-slow"
          />
        </svg>
        <img
          src={BRAND_LOGO_URL}
          alt=""
          className={`w-12 h-12 object-contain ambient-float-offset ${logoOpacitySoft}`}
        />
      </div>

      {/* 8. TOP-RIGHT: Interlocking Workshop Gears */}
      <div className="absolute -top-6 -right-8 sm:top-14 sm:-right-6 w-52 h-52 sm:w-60 sm:h-60">
        <svg viewBox="0 0 240 240" className="w-full h-full overflow-visible">
          <g className="origin-[140px_100px] ambient-spin-slow">
            <circle
              cx="140"
              cy="100"
              r="58"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.8"
              strokeDasharray="10 8"
            />
            <circle cx="140" cy="100" r="42" fill="none" stroke={strokeSecondary} strokeWidth="1.3" />
            <circle cx="140" cy="100" r="14" fill="none" stroke={strokePrimary} strokeWidth="1.6" />
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <line
                key={deg}
                x1="140"
                y1="58"
                x2="140"
                y2="86"
                stroke={strokeSecondary}
                strokeWidth="1.3"
                transform={`rotate(${deg} 140 100)`}
              />
            ))}
          </g>
          <g className="origin-[66px_142px] ambient-spin-reverse">
            <circle
              cx="66"
              cy="142"
              r="30"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="1.5"
              strokeDasharray="6 6"
            />
            <circle cx="66" cy="142" r="18" fill="none" stroke={strokePrimary} strokeWidth="1.3" />
            <circle cx="66" cy="142" r="6" fill="none" stroke={strokeSecondary} strokeWidth="1.3" />
          </g>
        </svg>
      </div>

      {/* 9. MID-LEFT: Spoked Motorcycle Wheel */}
      <div className="absolute top-[52%] left-[5%] sm:left-[12%] w-28 h-28 sm:w-32 sm:h-32">
        <svg viewBox="0 0 130 130" className="w-full h-full overflow-visible">
          <g className="origin-[65px_65px] ambient-spin-slow">
            <circle cx="65" cy="65" r="46" fill="none" stroke={strokeSecondary} strokeWidth="2" />
            <circle cx="65" cy="65" r="36" fill="none" stroke={strokePrimary} strokeWidth="1.3" strokeDasharray="9 5" />
            <circle cx="65" cy="65" r="12" fill="none" stroke={strokePrimary} strokeWidth="1.5" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <line
                key={deg}
                x1="65"
                y1="24"
                x2="65"
                y2="53"
                stroke={strokeSecondary}
                strokeWidth="1.1"
                transform={`rotate(${deg} 65 65)`}
              />
            ))}
          </g>
        </svg>
      </div>

      {/* 10. LOWER-CENTER: Floating Wrench + Hex Bolt Pair */}
      <div className="absolute bottom-[16%] left-[34%] sm:left-[38%] flex items-center gap-4 ambient-float-calm">
        <MiniHexBolt stroke={strokePrimary} size={30} className="ambient-spin-slow" />
        <MiniWrenchIcon stroke={strokeSecondary} size={40} className="ambient-sway-calm" />
      </div>

      {/* 11. LOWER-CENTER-RIGHT: Drifting Secondary Gear & Speed Dash */}
      <div className="hidden sm:block absolute bottom-[22%] left-[56%] w-28 h-28">
        <svg viewBox="0 0 120 120" className="w-full h-full overflow-visible">
          <g className="origin-[60px_60px] ambient-spin-reverse">
            <circle
              cx="60"
              cy="60"
              r="34"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.6"
              strokeDasharray="7 7"
            />
            <circle cx="60" cy="60" r="18" fill="none" stroke={strokeSecondary} strokeWidth="1.3" />
          </g>
        </svg>
      </div>

      {/* 12. BOTTOM-LEFT: Advance Auto Emblem + Gauge Ring */}
      <div className="absolute -bottom-6 -left-6 sm:bottom-6 sm:left-6 w-44 h-44 sm:w-52 sm:h-52 flex items-center justify-center">
        <svg viewBox="0 0 200 200" className="absolute inset-0 w-full h-full">
          <g className="origin-center ambient-spin-ultra-slow">
            <circle
              cx="100"
              cy="100"
              r="86"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.5"
              strokeDasharray="5 10"
            />
            <circle cx="100" cy="100" r="68" fill="none" stroke={strokeSecondary} strokeWidth="1.2" />
          </g>
        </svg>
        <img
          src={BRAND_LOGO_URL}
          alt=""
          className={`w-20 h-20 sm:w-24 sm:h-24 object-contain ambient-float-calm ${logoOpacity}`}
        />
      </div>

      {/* 13. BOTTOM-RIGHT: Motorbike Wheel / Disc + Kinetic Road Trace */}
      <div className="hidden md:block absolute bottom-4 right-6 w-64 h-44">
        <svg viewBox="0 0 260 180" className="w-full h-full overflow-visible">
          <g className="origin-[190px_96px] ambient-spin-slow">
            <circle cx="190" cy="96" r="54" fill="none" stroke={strokeSecondary} strokeWidth="2.5" />
            <circle
              cx="190"
              cy="96"
              r="46"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.5"
              strokeDasharray="12 6"
            />
            <circle cx="190" cy="96" r="24" fill="none" stroke={strokePrimary} strokeWidth="1.6" />
            <circle cx="190" cy="96" r="8" fill="none" stroke={strokeSecondary} strokeWidth="1.6" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <line
                key={deg}
                x1="190"
                y1="50"
                x2="190"
                y2="88"
                stroke={strokeSecondary}
                strokeWidth="1.2"
                transform={`rotate(${deg} 190 96)`}
              />
            ))}
          </g>
          <line x1="12" y1="148" x2="246" y2="148" stroke={strokeSecondary} strokeWidth="1.2" />
          <line
            x1="28"
            y1="156"
            x2="165"
            y2="156"
            stroke={strokePrimary}
            strokeWidth="1.5"
            strokeDasharray="18 22"
            className="ambient-road-drift"
          />
        </svg>
      </div>

      {/* 14. Scattered Subtle Drifting Hex Bolts Across Screen */}
      <MiniHexBolt
        stroke={strokePrimary}
        size={22}
        className="absolute top-[28%] left-[20%] ambient-float-offset"
      />
      <MiniHexBolt
        stroke={strokeSecondary}
        size={26}
        className="absolute top-[33%] right-[16%] ambient-float-calm"
      />
      <MiniHexBolt
        stroke={strokePrimary}
        size={20}
        className="absolute top-[72%] left-[22%] ambient-float-calm"
      />
      <MiniHexBolt
        stroke={strokeSecondary}
        size={24}
        className="absolute top-[64%] right-[14%] ambient-float-offset"
      />
    </div>
  );
};
