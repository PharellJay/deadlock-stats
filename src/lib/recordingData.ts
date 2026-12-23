import { useQuery, useQueryClient } from "@tanstack/react-query";
import { call } from "./api";
import { useBackendValue, useTauriEvent } from "./live";
import type { Marker, RecorderState, Recording } from "./recordings";

const KEY = ["recordings"];

/** Whether a match is being recorded right now, and why the last one was not. */
export function useRecorderState(): RecorderState | null {
  return useBackendValue<RecorderState>("get_recorder_state", "recorder-state");
}

/** All videos, newest first. Read again whenever the recorder reports a change. */
export function useRecordings() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: KEY });
  useTauriEvent("recorder-state", () => void refresh());
  const list = useQuery({ queryKey: KEY, queryFn: () => call<Recording[]>("list_recordings"), staleTime: 0 });
  return { list, refresh };
}

export type RecordingChange = { keep?: boolean; matchId?: number; shiftS?: number; markers?: Marker[] };

export const changeRecording = (id: string, change: RecordingChange) => call("change_recording", { id, change });
