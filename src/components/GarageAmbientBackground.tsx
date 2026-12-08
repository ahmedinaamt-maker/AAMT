import React from 'react';
import { BRAND_LOGO_URL } from '../assets/brandLogo';

interface GarageAmbientBackgroundProps {
  isDarkTheme?: boolean;
}

export const GarageAmbientBackground: React.FC<GarageAmbientBackgroundProps> = ({
  isDarkTheme = false,
}) => {
  const dotColor = isDarkTheme ? 'rgba(163, 163, 163, 0.14)' : 'rgba(148, 163, 184, 0.24)';
  const strokePrimary = isDarkTheme ? 'rgba(30, 167, 77, 0.16)' : 'rgba(30, 167, 77, 0.10)';
  const strokeSecondary = isDarkTheme ? 'rgba(163, 163, 163, 0.11)' : 'rgba(100, 116, 139, 0.08)';

  return (
    <div
      aria-hidden="true"
      className="garage-ambient-layer fixed inset-0 z-0 pointer-events-none overflow-hidden select-none print:hidden"
    >
      {/* 1. Subtle Architectural Workshop Micro-Grid */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(${dotColor} 1px, transparent 1px)`,
          backgroundSize: '34px 34px',
          WebkitMaskImage:
            'radial-gradient(ellipse 85% 80% at 50% 45%, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.9) 70%, transparent 100%)',
          maskImage:
            'radial-gradient(ellipse 85% 80% at 50% 45%, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.9) 70%, transparent 100%)',
        }}
      />

      {/* 2. Soft Breathing Emerald Corner Washes */}
      <div
        className="absolute -top-36 -right-36 w-[520px] h-[520px] rounded-full ambient-breathe-slow"
        style={{
          background: isDarkTheme
            ? 'radial-gradient(circle, rgba(30, 167, 77, 0.09) 0%, rgba(30, 167, 77, 0) 68%)'
            : 'radial-gradient(circle, rgba(30, 167, 77, 0.055) 0%, rgba(30, 167, 77, 0) 68%)',
        }}
      />
      <div
        className="absolute -bottom-44 -left-40 w-[560px] h-[560px] rounded-full ambient-breathe-offset"
        style={{
          background: isDarkTheme
            ? 'radial-gradient(circle, rgba(30, 167, 77, 0.07) 0%, rgba(30, 167, 77, 0) 70%)'
            : 'radial-gradient(circle, rgba(30, 167, 77, 0.045) 0%, rgba(30, 167, 77, 0) 70%)',
        }}
      />

      {/* 3. Top-Right Interlocking Precision Workshop Gears */}
      <div className="absolute -top-10 -right-10 sm:top-16 sm:-right-8 w-56 h-56 sm:w-64 sm:h-64 opacity-90">
        <svg viewBox="0 0 240 240" className="w-full h-full overflow-visible">
          {/* Primary Large Gear */}
          <g className="origin-[140px_100px] ambient-spin-slow">
            <circle
              cx="140"
              cy="100"
              r="58"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.5"
              strokeDasharray="10 8"
            />
            <circle
              cx="140"
              cy="100"
              r="42"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="1.2"
            />
            <circle
              cx="140"
              cy="100"
              r="14"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.5"
            />
            {/* Spokes */}
            {[0, 60, 120, 180, 240, 300].map((deg) => (
              <line
                key={deg}
                x1="140"
                y1="58"
                x2="140"
                y2="86"
                stroke={strokeSecondary}
                strokeWidth="1.2"
                transform={`rotate(${deg} 140 100)`}
              />
            ))}
          </g>

          {/* Secondary Interlocking Pinion */}
          <g className="origin-[66px_142px] ambient-spin-reverse">
            <circle
              cx="66"
              cy="142"
              r="30"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="1.4"
              strokeDasharray="6 6"
            />
            <circle
              cx="66"
              cy="142"
              r="18"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.2"
            />
            <circle
              cx="66"
              cy="142"
              r="6"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="1.2"
            />
          </g>
        </svg>
      </div>

      {/* 4. Bottom-Left Subtle Advance Auto Emblem & Precision Gauge Ring */}
      <div className="absolute -bottom-8 -left-8 sm:bottom-6 sm:left-6 w-44 h-44 sm:w-52 sm:h-52 flex items-center justify-center">
        <svg viewBox="0 0 200 200" className="absolute inset-0 w-full h-full">
          <g className="origin-center ambient-spin-ultra-slow">
            <circle
              cx="100"
              cy="100"
              r="86"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.2"
              strokeDasharray="4 10"
            />
            <circle
              cx="100"
              cy="100"
              r="68"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="1"
            />
          </g>
        </svg>
        <img
          src={BRAND_LOGO_URL}
          alt=""
          className={`w-20 h-20 sm:w-24 sm:h-24 object-contain ambient-float-calm ${
            isDarkTheme ? 'opacity-[0.075] brightness-110' : 'opacity-[0.055]'
          }`}
        />
      </div>

      {/* 5. Bottom-Right Motorbike Brake Rotor / Wheel & Kinetic Road Trace */}
      <div className="hidden md:block absolute bottom-4 right-6 w-64 h-44">
        <svg viewBox="0 0 260 180" className="w-full h-full overflow-visible">
          {/* Spoked Motorbike Wheel / Disc Silhouette */}
          <g className="origin-[190px_96px] ambient-spin-slow">
            <circle
              cx="190"
              cy="96"
              r="54"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="2.5"
            />
            <circle
              cx="190"
              cy="96"
              r="46"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.2"
              strokeDasharray="12 6"
            />
            <circle
              cx="190"
              cy="96"
              r="24"
              fill="none"
              stroke={strokePrimary}
              strokeWidth="1.4"
            />
            <circle
              cx="190"
              cy="96"
              r="8"
              fill="none"
              stroke={strokeSecondary}
              strokeWidth="1.5"
            />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <line
                key={deg}
                x1="190"
                y1="50"
                x2="190"
                y2="88"
                stroke={strokeSecondary}
                strokeWidth="1.1"
                transform={`rotate(${deg} 190 96)`}
              />
            ))}
          </g>

          {/* Subtle Kinetic Speed / Road Horizon Lines */}
          <line
            x1="12"
            y1="148"
            x2="246"
            y2="148"
            stroke={strokeSecondary}
            strokeWidth="1"
          />
          <line
            x1="28"
            y1="156"
            x2="165"
            y2="156"
            stroke={strokePrimary}
            strokeWidth="1.2"
            strokeDasharray="18 22"
            className="ambient-road-drift"
          />
        </svg>
      </div>
    </div>
  );
};
