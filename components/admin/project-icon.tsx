"use client";

import { BarChart3, BriefcaseBusiness, Code2, Folder, Globe2, Palette, Rocket, Sparkles } from "lucide-react";
import { PROJECT_ICON_IDS, type ProjectIconId } from "@/lib/project-icons";

const icons = {
  folder: Folder,
  rocket: Rocket,
  code: Code2,
  globe: Globe2,
  palette: Palette,
  chart: BarChart3,
  briefcase: BriefcaseBusiness,
  sparkles: Sparkles,
};

export function ProjectIcon({ icon, size = 24 }: { icon?: string | null; size?: number }) {
  const Icon = icons[icon as ProjectIconId] || Folder;
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}

export function ProjectIconPicker({ defaultValue = "folder" }: { defaultValue?: string }) {
  return <fieldset className="gp-icon-picker"><legend>Project icon</legend><div className="gp-icon-options">{PROJECT_ICON_IDS.map((icon) => <label key={icon} title={icon}><input type="radio" name="icon" value={icon} defaultChecked={icon === defaultValue} /><span><ProjectIcon icon={icon} size={22} /><small>{icon}</small></span></label>)}</div></fieldset>;
}
