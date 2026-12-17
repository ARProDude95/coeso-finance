import { run, demoFlag, nowIso, setting, all } from "./db";

export async function notify(type: string, title: string, message: string, level = "info") {
  await run(
    "INSERT INTO notifications (type, title, message, level, demo, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [type, title, message, level, await demoFlag(), nowIso()]
  );
  return true;
}

export async function notifyIfEnabled(prefKey: string, type: string, title: string, message: string, level = "info") {
  if ((await setting(prefKey, "1")) !== "1") return false;
  return await notify(type, title, message, level);
}

export async function unreadCount(): Promise<number> {
  const rows = await all<any>(
    "SELECT COUNT(*) AS c FROM notifications WHERE demo = ? AND read_at IS NULL",
    [await demoFlag()]
  );
  const row = rows[0];
  return Number(row?.c ?? 0);
}
