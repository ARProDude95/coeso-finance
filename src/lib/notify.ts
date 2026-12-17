import { run, demoFlag, nowIso, setting, all } from "./db";

export function notify(type: string, title: string, message: string, level = "info") {
  run(
    "INSERT INTO notifications (type, title, message, level, demo, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [type, title, message, level, demoFlag(), nowIso()]
  );
  return true;
}

export function notifyIfEnabled(prefKey: string, type: string, title: string, message: string, level = "info") {
  if (setting(prefKey, "1") !== "1") return false;
  return notify(type, title, message, level);
}

export function unreadCount(): number {
  const row = all<any>(
    "SELECT COUNT(*) AS c FROM notifications WHERE demo = ? AND read_at IS NULL",
    [demoFlag()]
  )[0];
  return Number(row?.c ?? 0);
}
