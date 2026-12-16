/**
 * Every guest access to a demo, as a table to select from (demo_id, name, email, starts_at, ends_at): guests of the demo
 * itself, and guests of the folder it is in now. Whatever decides who may open a demo reads this, never demo_guest alone.
 * One person can appear twice for a demo, with different dates.
 */
export const DEMO_GUESTS = `(SELECT demo_id,name,email,starts_at,ends_at FROM demo_guest
  UNION ALL SELECT fd.id,fg.name,fg.email,fg.starts_at,fg.ends_at FROM demo_folder_guest fg JOIN demo fd ON fd.folder_id=fg.folder_id)`;
