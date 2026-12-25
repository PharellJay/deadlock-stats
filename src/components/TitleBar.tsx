import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "./ui";

/** Replaces the native Windows title bar: a drag strip with minimize, maximize and close. The main window puts its search field in it. */
export function TitleBar({ children }: { children?: ReactNode }) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    const update = () => {
      win.isMaximized().then(setMaximized, () => {});
    };
    update();
    let stop: (() => void) | undefined;
    let gone = false;
    win.onResized(update).then((unlisten) => (gone ? unlisten() : (stop = unlisten)));
    return () => {
      gone = true;
      stop?.();
    };
  }, []);

  const win = getCurrentWindow();
  return (
    <div className="titlebar" data-tauri-drag-region>
      {children}
      <div className="window-controls">
        <button type="button" aria-label="Minimize" title="Minimize" onClick={() => win.minimize()}>
          <Icon name="minimize" size={15} />
        </button>
        <button
          type="button"
          aria-label={maximized ? "Restore" : "Maximize"}
          title={maximized ? "Restore" : "Maximize"}
          onClick={() => win.toggleMaximize()}
        >
          <Icon name={maximized ? "restore" : "maximize"} size={15} />
        </button>
        <button type="button" className="close" aria-label="Close" title="Close" onClick={() => win.close()}>
          <Icon name="close" size={15} />
        </button>
      </div>
    </div>
  );
}
