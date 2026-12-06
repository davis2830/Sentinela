import { useEffect, type RefObject } from "react";

/**
 * Closes a non-modal slide-over drawer when clicking outside of it,
 * while letting clicks on other table rows/cards switch selection seamlessly
 * and ignoring clicks inside higher-layer modals/menus (z-50 / dialog / menu).
 */
export function useDrawerOutsideClose(
  drawerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  enabled = true,
) {
  useEffect(() => {
    if (!enabled) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const drawer = drawerRef.current;
      if (drawer && drawer.contains(target)) return;

      // Ignore clicks inside higher-layer portals (modals, confirm dialogs, dropdown menus)
      if (
        target.closest(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], .fixed.inset-0.z-50',
        )
      ) {
        return;
      }

      // Let clicks on another list row or card switch selection directly without flickering closed
      if (
        target.closest(
          'tbody tr, [role="button"], .grid > div.cursor-pointer, [data-drawer-keep-open]',
        )
      ) {
        return;
      }

      onClose();
    };

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [drawerRef, onClose, enabled]);
}
