import { toast } from "sonner";
import type { AdminNotification } from "./data";

const SHOWN_LOGIN_NOTIFICATIONS_KEY = "canprecise-login-notifications";
const MAX_LOGIN_TOASTS = 3;

/**
 * A notification keeps its identity through its id and title, so a changed
 * count (a new request, a new patient) becomes a new notice.
 */
export function notificationKey(item: AdminNotification) {
  return `${item.id}::${item.title}`;
}

function readShownNotifications(): Record<string, true> {
  try {
    const raw = window.sessionStorage.getItem(SHOWN_LOGIN_NOTIFICATIONS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const shown: Record<string, true> = {};
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (value === true) shown[key] = true;
    }
    return shown;
  } catch {
    return {};
  }
}

function writeShownNotifications(shown: Record<string, true>) {
  try {
    window.sessionStorage.setItem(
      SHOWN_LOGIN_NOTIFICATIONS_KEY,
      JSON.stringify(shown),
    );
  } catch {
    // A browser that blocks storage still shows the popups for this page.
  }
}

/**
 * Pops the actor's notifications up in the bottom-right corner when they sign
 * in. Every notice is popped once per sign-in, and the bell keeps the full
 * list for later.
 */
export function showLoginNotifications(notifications: AdminNotification[]) {
  if (!notifications.length) return;

  const shown = readShownNotifications();
  const fresh = notifications.filter((item) => !shown[notificationKey(item)]);
  if (!fresh.length) return;

  for (const item of fresh) shown[notificationKey(item)] = true;
  writeShownNotifications(shown);

  for (const item of fresh.slice(0, MAX_LOGIN_TOASTS)) {
    const options = {
      description: item.description,
      duration: 8000,
      position: "bottom-right" as const,
    };
    if (item.tone === "danger") toast.error(item.title, options);
    else if (item.tone === "warning") toast.warning(item.title, options);
    else toast.info(item.title, options);
  }

  const remaining = fresh.length - MAX_LOGIN_TOASTS;
  if (remaining > 0) {
    toast.info(`${remaining} more notification${remaining === 1 ? "" : "s"}`, {
      description: "Open the bell to see everything waiting for you.",
      duration: 8000,
      position: "bottom-right",
    });
  }
}

/** Lets the next sign-in pop the actor's notifications again. */
export function resetLoginNotifications() {
  try {
    window.sessionStorage.removeItem(SHOWN_LOGIN_NOTIFICATIONS_KEY);
  } catch {
    // Storage can be unavailable; the popups still show for this session.
  }
}
