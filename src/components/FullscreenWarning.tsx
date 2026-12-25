import { Note } from "./ui";

/** On Live and in Settings while Deadlock is set to exclusive full screen. */
export function FullscreenWarning() {
  return (
    <Note tone="warn">
      <strong>Full screen hides the overlay.</strong> Set Deadlock to borderless window.
    </Note>
  );
}
