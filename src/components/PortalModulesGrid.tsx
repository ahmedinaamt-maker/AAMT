import React from 'react';
import {
  Search,
  Calendar,
  BarChart3,
  Users,
  ShieldAlert,
  Gauge,
  ClipboardList,
} from 'lucide-react';
import { ActiveModule } from './DashboardLayout';
import { AuthUser } from '../types';
import { isModulePermitted } from '../utils/permissionUtils';
import searchPortalIconImg from '../assets/images/icon_search_portal_1798814119078.jpg';
import appointmentDeskIconImg from '../assets/images/icon_appointment_desk_1798814120058.jpg';
import performanceInsightsIconImg from '../assets/images/icon_performance_insights_1798814120923.jpg';
import staffManagementIconImg from '../assets/images/icon_staff_management_1798814120428.jpg';
import accessControlIconImg from '../assets/images/icon_access_control_1798814122586.jpg';
import garageTrafficIconImg from '../assets/images/icon_garage_traffic_1798814121233.jpg';
import serviceQueueIconImg from '../assets/images/icon_service_queue_1798814121514.jpg';

interface PortalModulesGridProps {
  user?: AuthUser | null;
  onSelectModule: (module: ActiveModule) => void;
}

interface ModuleCardConfig {
  id: ActiveModule;
  title: string;
  description: string;
  iconBg: string;
  ringColor: string;
  hoverGlowBg: string;
  mobileIconImg: string;
  iconElement: React.ReactNode;
}

export const PortalModulesGrid: React.FC<PortalModulesGridProps> = ({ user, onSelectModule }) => {
  const moduleCards: ModuleCardConfig[] = [
    {
      id: 'search',
      title: 'Search Portal',
      description: 'Verify connections, manage URL configurations, search license plates, VIN & job cards.',
      iconBg: 'bg-radial from-blue-600/30 via-indigo-950 to-neutral-950 border-blue-500/30 text-blue-400',
      ringColor: 'border-blue-400/50',
      hoverGlowBg: 'from-blue-500/[0.06] via-transparent to-transparent',
      mobileIconImg: searchPortalIconImg,
      iconElement: (
        <div className="relative flex items-center justify-center module-live-icon">
          <Search className="w-6 h-6 sm:w-7 sm:h-7 text-blue-400" />
          <span className="w-2 h-2 rounded-full bg-blue-300 absolute -top-0.5 -right-0.5 group-hover:animate-ping" />
        </div>
      ),
    },
    {
      id: 'appointments',
      title: 'Appointment desk',
      description: 'Confirmed appointments, road tests, and booking management.',
      iconBg: 'bg-radial from-amber-600/30 via-neutral-900 to-neutral-950 border-amber-500/30 text-amber-400',
      ringColor: 'border-amber-400/50',
      hoverGlowBg: 'from-amber-500/[0.06] via-transparent to-transparent',
      mobileIconImg: appointmentDeskIconImg,
      iconElement: (
        <div className="relative flex items-center justify-center module-live-icon">
          <Calendar className="w-6 h-6 sm:w-7 sm:h-7 text-amber-300" />
        </div>
      ),
    },
    {
      id: 'performance',
      title: 'Performance Insights',
      description: 'Track technician duplicate-controlled metrics.',
      iconBg: 'bg-radial from-purple-600/30 via-fuchsia-950 to-neutral-950 border-purple-500/30 text-purple-400',
      ringColor: 'border-fuchsia-400/50',
      hoverGlowBg: 'from-purple-500/[0.06] via-transparent to-transparent',
      mobileIconImg: performanceInsightsIconImg,
      iconElement: (
        <div className="relative flex items-center justify-center module-live-icon">
          <BarChart3 className="w-6 h-6 sm:w-7 sm:h-7 text-fuchsia-300" />
        </div>
      ),
    },
    {
      id: 'staff',
      title: 'Staff Management',
      description: 'Manage designation dropdowns, shifts, day-offs, and custom timings.',
      iconBg: 'bg-radial from-cyan-600/30 via-sky-950 to-neutral-950 border-cyan-500/30 text-cyan-400',
      ringColor: 'border-cyan-400/50',
      hoverGlowBg: 'from-cyan-500/[0.06] via-transparent to-transparent',
      mobileIconImg: staffManagementIconImg,
      iconElement: (
        <div className="relative flex items-center justify-center module-live-icon">
          <Users className="w-6 h-6 sm:w-7 sm:h-7 text-cyan-300" />
        </div>
      ),
    },
    {
      id: 'access',
      title: 'Access Control',
      description: 'Firebase Authentication & Firestore users collection authorization matrix.',
      iconBg: 'bg-radial from-emerald-600/30 via-emerald-950 to-neutral-950 border-emerald-500/30 text-emerald-400',
      ringColor: 'border-emerald-400/50',
      hoverGlowBg: 'from-emerald-500/[0.06] via-transparent to-transparent',
      mobileIconImg: accessControlIconImg,
      iconElement: (
        <div className="relative flex items-center justify-center module-live-icon">
          <ShieldAlert className="w-6 h-6 sm:w-7 sm:h-7 text-emerald-400" />
        </div>
      ),
    },
    {
      id: 'traffic',
      title: 'Garage Traffic Status',
      description: 'Monitor automatic live garage occupancy and view 7-day traffic reports.',
      iconBg: 'bg-radial from-emerald-600/30 via-green-950 to-neutral-950 border-emerald-500/30 text-emerald-400',
      ringColor: 'border-emerald-400/50',
      hoverGlowBg: 'from-emerald-500/[0.06] via-transparent to-transparent',
      mobileIconImg: garageTrafficIconImg,
      iconElement: (
        <div className="relative flex items-center justify-center module-live-rev">
          <Gauge className="w-6 h-6 sm:w-7 sm:h-7 text-emerald-400" />
        </div>
      ),
    },
    {
      id: 'queue',
      title: 'Service Queue Manager',
      description: 'Real-time FIFO bike queue workflows, staging allocations, and job cards.',
      iconBg: 'bg-radial from-orange-600/30 via-amber-950 to-neutral-950 border-orange-500/30 text-amber-400',
      ringColor: 'border-amber-400/50',
      hoverGlowBg: 'from-orange-500/[0.06] via-transparent to-transparent',
      mobileIconImg: serviceQueueIconImg,
      iconElement: (
        <div className="relative flex items-center justify-center module-live-icon">
          <ClipboardList className="w-6 h-6 sm:w-7 sm:h-7 text-amber-300" />
        </div>
      ),
    },
  ];

  const permittedCards = moduleCards.filter((card) => isModulePermitted(user, card.id));

  return (
    <div className="w-full">
      {/* Header Label */}
      <div className="mb-3.5 sm:mb-5 flex items-center justify-between">
        <h2 className="text-[11px] sm:text-sm font-extrabold sm:font-bold text-neutral-600 sm:text-neutral-500 tracking-[0.06em] sm:tracking-wider uppercase">
          PORTAL MODULES GRID
        </h2>
      </div>

      {permittedCards.length === 0 ? (
        <div className="bg-white/90 border border-neutral-200 rounded-2xl p-8 sm:p-10 text-center shadow-2xs">
          <p className="text-sm font-bold text-neutral-800">No Modules Assigned</p>
          <p className="text-xs text-neutral-500 mt-1">
            Contact your workshop administrator to grant module access for your account.
          </p>
        </div>
      ) : (
      /* Android-style 2-column vertical cards on phone (< sm), exact 2/3-column Laptop/Desktop grid on sm+/lg+ */
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6">
        {permittedCards.map((card) => {
          return (
            <div
              key={card.id}
              onClick={() => onSelectModule(card.id)}
              className="group relative overflow-hidden bg-white border border-neutral-200/80 sm:border-neutral-200/90 hover:border-[#1ea74d] hover:-translate-y-1.5 hover:shadow-xl hover:shadow-emerald-950/10 rounded-2xl p-4 sm:p-7 transition-all duration-300 ease-out cursor-pointer flex flex-col justify-start sm:justify-between min-h-[172px] sm:min-h-[220px] active:scale-[0.98]"
            >
              {/* Soft Hover Ambient Gradient */}
              <div
                className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${card.hoverGlowBg} opacity-0 group-hover:opacity-100 transition-opacity duration-300`}
              />

              {/* Live Light Sheen Sweep on Hover */}
              <div className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-emerald-400/15 to-transparent -skew-x-12 translate-x-[-120%] group-hover:translate-x-[360%] transition-transform duration-700 ease-out" />

              {/* Bottom Animated Accent Progress Bar */}
              <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[3.5px] bg-gradient-to-r from-[#1ea74d] via-emerald-400 to-[#1ea74d] scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300 ease-out" />

              <div className="relative z-10 flex flex-col">
                {/* Phone-only glossy dark 3D Android-style icon tile */}
                <div className="sm:hidden w-12 h-12 rounded-xl overflow-hidden shadow-xs mb-3 shrink-0 bg-neutral-950">
                  <img
                    src={card.mobileIconImg}
                    alt=""
                    className="w-full h-full object-cover scale-[1.46]"
                  />
                </div>

                {/* Desktop/tablet original Lucide icon badge with live radar pulse */}
                <div className="hidden sm:inline-block mb-4 self-start shrink-0">
                  <div className="relative">
                    <span
                      className={`pointer-events-none absolute inset-0 rounded-2xl border-2 ${card.ringColor} opacity-0 module-live-ring`}
                    />
                    <div
                      className={`relative w-14 h-14 rounded-2xl flex items-center justify-center shadow-inner border transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 ${card.iconBg}`}
                    >
                      {card.iconElement}
                    </div>
                  </div>
                </div>

                {/* Title */}
                <h3 className="text-[14px] sm:text-xl font-bold text-neutral-900 group-hover:text-[#1ea74d] transition-colors duration-200 leading-snug sm:leading-tight mb-1.5 sm:mb-2">
                  {card.title}
                </h3>

                {/* Description */}
                <p className="text-[11.5px] sm:text-sm text-neutral-500 leading-[1.35] sm:leading-relaxed line-clamp-3">
                  {card.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
};
