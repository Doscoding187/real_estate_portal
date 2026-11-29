import {
  ArrowUpToLine,
  BatteryCharging,
  Building2,
  CalendarCheck,
  Eye,
  LandPlot,
  Ruler,
  Store,
  Truck,
  Warehouse,
  Wifi,
  Wind,
  Zap,
} from 'lucide-react';
import { PROPERTY_FACT_ICONS } from '@/components/icons/propertyFactIcons';

/** Icons for the commercial facts. Residential cards keep their own mapping. */
export const COMMERCIAL_FACT_ICONS = {
  size: Ruler,
  use_office: Building2,
  use_industrial: Warehouse,
  use_retail: Store,
  parking: PROPERTY_FACT_ICONS.parking,
  availability: CalendarCheck,
  docks: Truck,
  eaves: ArrowUpToLine,
  power: Zap,
  backup_power: BatteryCharging,
  fibre: Wifi,
  yard: LandPlot,
  extraction: Wind,
  frontage: Eye,
} as const;

export type CommercialFactIcon = keyof typeof COMMERCIAL_FACT_ICONS;
