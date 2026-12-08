import type { MemberModuleAccess } from '../services/firebaseAuthUserService';

export type UserRole = 'Administrator' | 'Workshop Supervisor' | 'Service Advisor' | 'Chief Mechanic';

export interface AuthUser {
  username: string;
  fullName: string;
  role: UserRole;
  avatar?: string;
  rememberMe: boolean;
  badge?: string;
  email?: string;
  firestoreDocId?: string;
  modules?: MemberModuleAccess;
}

export type VehicleStatus = 'Intake' | 'Diagnostics' | 'In Bay' | 'Parts Waiting' | 'QC Testing' | 'Ready' | 'Completed';

export interface VehicleRecord {
  id: string;
  vin: string;
  plateNumber: string;
  make: string;
  model: string;
  year: number;
  color: string;
  mileage: number;
  ownerName: string;
  ownerPhone: string;
  jobCardId: string;
  status: VehicleStatus;
  currentBay?: string;
  assignedTechnician: string;
  intakeDate: string;
  estimatedDelivery: string;
  issueReported: string;
  diagnosticsNotes: string;
  partsUsed: string[];
  totalEstimate: number;
}

export interface Appointment {
  id: string;
  customerName: string;
  customerPhone: string;
  vehiclePlate: string;
  vehicleModel: string;
  serviceType: 'Routine 10k Service' | 'Engine Diagnostics' | 'Brake & Suspension' | 'Transmission Check' | 'Pre-Purchase Inspection' | 'Road Test & QC';
  date: string;
  timeSlot: string;
  assignedTechnician: string;
  bayNumber: string;
  status: 'Confirmed' | 'Arrived' | 'In Progress' | 'Completed' | 'Cancelled';
  notes?: string;
}

export interface StaffMember {
  id: string;
  name: string;
  role: 'Master Technician' | 'Diagnostic Specialist' | 'Service Advisor' | 'Mechanical Technician' | 'QC Inspector';
  phone: string;
  email: string;
  shift: 'Morning (08:00 - 16:30)' | 'Evening (14:00 - 22:30)' | 'General (09:00 - 18:00)';
  status: 'Active In-Bay' | 'Available' | 'On Break' | 'Off Duty';
  assignedBay?: string;
  workloadCount: number;
  certifications: string[];
  efficiencyRating: number; // e.g. 96%
}

export interface BayInfo {
  id: string;
  name: string;
  bayNumber: number;
  type: 'Heavy Mechanical' | 'Alignment & Steering' | 'EV & Electronic Diagnostics' | 'Quick Lube & Filter' | 'Hydraulic Lift' | 'QC & Road Prep';
  status: 'Occupied' | 'Available' | 'Parts Waiting' | 'Maintenance';
  currentJobCard?: string;
  vehiclePlate?: string;
  vehicleModel?: string;
  assignedTechnician?: string;
  durationMinutes?: number;
}

export interface ServiceQueueItem {
  id: string;
  jobCardNumber: string;
  vehiclePlate: string;
  vehicleModel: string;
  customerName: string;
  customerPhone: string;
  stage: 'intake' | 'diagnostics' | 'in_bay' | 'parts_waiting' | 'qc_testing' | 'ready';
  priority: 'High' | 'Normal' | 'Urgent';
  assignedTechnician: string;
  bayAllocated: string;
  partsRequired: string[];
  laborHoursEst: number;
  intakeTimestamp: string;
  costEstimate: number;
}

export interface AuditLogItem {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  deviceOrigin: 'Web Management' | 'Mobile Companion API';
}
