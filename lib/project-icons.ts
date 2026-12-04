export const PROJECT_ICON_IDS = ["folder", "rocket", "code", "globe", "palette", "chart", "briefcase", "sparkles"] as const;
export type ProjectIconId = (typeof PROJECT_ICON_IDS)[number];
