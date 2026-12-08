import { database, ref, get } from '../lib/firebase';
import { onValue, set, update } from 'firebase/database';

export const RTDB_YOUTUBE_PLAYLIST_NODE = 'youtube_playlist';
export const RTDB_REGIONAL_BASE_URL =
  'https://advance-auto-motor-tradin-g-default-rtdb.asia-southeast1.firebasedatabase.app';
export const RTDB_DEFAULT_BASE_URL =
  'https://advance-auto-motor-tradin-g.firebaseio.com';

export const RTDB_YOUTUBE_PLAYLIST_REST_URL = `${RTDB_REGIONAL_BASE_URL}/${RTDB_YOUTUBE_PLAYLIST_NODE}.json`;
export const YOUTUBE_PREFS_CACHE_KEY = 'youtube_tv_playlist_prefs';
export const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

export type PlaybackCommandType =
  | 'PLAY'
  | 'PAUSE'
  | 'STOP'
  | 'NEXT'
  | 'PREV'
  | 'FAST_FORWARD'
  | 'FAST_REWIND'
  | 'VOLUME_UP'
  | 'VOLUME_DOWN'
  | 'SEEK'
  | 'VOL_UP'
  | 'VOL_DOWN'
  | 'NONE';

export interface YoutubePlaybackCommand {
  command: PlaybackCommandType;
  action?: string;
  delta?: number;
  seq: number;
  timestamp: number;
  url?: string;
  videoId?: string;
  currentUrl?: string;
  currentVideoId?: string;
}

export interface YoutubePlaybackState {
  currentUrl: string;
  currentVideoId: string;
  isPlaying: boolean;
  updatedAt: number;
  positionSeconds: number;
  volume?: number;
}

export interface YoutubePlaylistItem {
  id: string;
  url: string;
  videoId: string;
  title: string;
  duration: number;
  addedAt: number;
  order: number;
}

export interface YoutubePlaylistNodeData {
  idle_timeout_minutes: number;
  idle_timeout_seconds: number;
  idle_enabled: boolean;
  playback_command?: YoutubePlaybackCommand;
  playback_state?: YoutubePlaybackState;
  playlist: YoutubePlaylistItem[];
}

export type ListenerTag = 'YOUTUBE_ADMIN' | 'TV_DISPLAY' | string;

interface YoutubePrefsCache {
  playlist: YoutubePlaylistItem[];
  idle_timeout_minutes: number;
  idle_timeout_seconds: number;
  idle_enabled: boolean;
  updatedAt: number;
}

let lastGeneratedSeq = 0;
function getMonotonicSeq(): number {
  const now = Date.now();
  lastGeneratedSeq = now > lastGeneratedSeq ? now : lastGeneratedSeq + 1;
  return lastGeneratedSeq;
}

/**
 * Extract 11-character YouTube video ID from standard links, shorts, live, embed, or raw IDs.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const clean = (input || '').trim();
  if (!clean) return null;

  // Raw 11-char ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(clean)) {
    return clean;
  }

  // Try URL parsing first for robust query param & path extraction
  try {
    const withProtocol = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const parsed = new URL(withProtocol);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();

    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0];
      if (seg && /^[a-zA-Z0-9_-]{11}$/.test(seg)) return seg;
    }

    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;

      const parts = parsed.pathname.split('/').filter(Boolean);
      const markerIndex = parts.findIndex((p) =>
        ['shorts', 'live', 'embed', 'v', 'e'].includes(p.toLowerCase())
      );
      if (markerIndex !== -1 && parts[markerIndex + 1]) {
        const candidate = parts[markerIndex + 1];
        if (/^[a-zA-Z0-9_-]{11}$/.test(candidate)) return candidate;
      }
    }
  } catch {
    // Fallback regex below
  }

  const regex =
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
  const match = clean.match(regex);
  return match && match[1] ? match[1] : null;
}

/**
 * Generate a standard UUID for playlist items.
 */
export function generatePlaylistItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function parseAddedAtMillis(raw: any): number {
  if (typeof raw === 'number' && !isNaN(raw) && raw > 0) {
    return raw >= 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    if (/^\d+$/.test(raw.trim())) {
      const n = Number(raw.trim());
      return n >= 1e12 ? n : n * 1000;
    }
    const parsed = Date.parse(raw);
    if (!isNaN(parsed)) return parsed;
  }
  return Date.now();
}

function normalizePlaylistArray(rawPlaylist: any, rawItems: any): YoutubePlaylistItem[] {
  let rawEntries: any[] = [];
  if (Array.isArray(rawPlaylist)) {
    rawEntries = rawPlaylist.filter(Boolean);
  } else if (rawPlaylist && typeof rawPlaylist === 'object') {
    rawEntries = Object.entries(rawPlaylist)
      .sort(([kA], [kB]) => Number(kA) - Number(kB))
      .map(([, val]) => val)
      .filter(Boolean);
  } else if (rawItems && typeof rawItems === 'object') {
    rawEntries = Object.values(rawItems).filter(Boolean);
  }

  const mapped: YoutubePlaylistItem[] = [];
  const seenIds = new Set<string>();

  rawEntries.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const rawUrl = String(entry.url || '').trim();
    const vid =
      (entry.videoId && /^[a-zA-Z0-9_-]{11}$/.test(String(entry.videoId))
        ? String(entry.videoId)
        : extractYouTubeVideoId(rawUrl)) || '';
    if (!vid || seenIds.has(vid)) return;
    seenIds.add(vid);

    const id = String(entry.id || generatePlaylistItemId());
    const order =
      typeof entry.order === 'number' && !isNaN(entry.order) ? entry.order : idx;
    const addedAt = parseAddedAtMillis(entry.addedAt);
    const title = String(entry.title || `Video ${mapped.length + 1}`);
    const duration = typeof entry.duration === 'number' ? entry.duration : 0;

    mapped.push({
      id,
      url: rawUrl || `https://www.youtube.com/watch?v=${vid}`,
      videoId: vid,
      title,
      duration,
      addedAt,
      order,
    });
  });

  mapped.sort((a, b) => a.order - b.order);
  return mapped.slice(0, 5).map((item, idx) => ({ ...item, order: idx }));
}

/**
 * Normalize raw snapshot from RTDB youtube_playlist node
 */
export function normalizeYoutubePlaylistData(data: any): YoutubePlaylistNodeData {
  if (!data || typeof data !== 'object') {
    return {
      idle_timeout_minutes: 2,
      idle_timeout_seconds: 120,
      idle_enabled: true,
      playlist: [],
      playback_state: {
        isPlaying: false,
        currentVideoId: '',
        currentUrl: '',
        updatedAt: 0,
        positionSeconds: 0,
      },
    };
  }

  const playlist = normalizePlaylistArray(data.playlist, data.items);

  const rawMinutes = Number(data.idle_timeout_minutes);
  const rawSeconds = Number(data.idle_timeout_seconds);

  const idle_timeout_seconds =
    !isNaN(rawSeconds) && rawSeconds >= 10
      ? Math.round(rawSeconds)
      : !isNaN(rawMinutes) && rawMinutes >= 1
      ? Math.round(rawMinutes * 60)
      : 120;

  const idle_timeout_minutes =
    !isNaN(rawMinutes) && rawMinutes >= 1
      ? Math.min(120, Math.max(1, Math.round(rawMinutes)))
      : Math.min(120, Math.max(1, Math.round(idle_timeout_seconds / 60)));

  const rawState = data.playback_state || {};
  const playback_state: YoutubePlaybackState = {
    isPlaying: Boolean(rawState.isPlaying),
    currentVideoId: String(rawState.currentVideoId || ''),
    currentUrl: String(rawState.currentUrl || ''),
    updatedAt: Number(rawState.updatedAt) || 0,
    positionSeconds: Number(rawState.positionSeconds) || 0,
    volume: typeof rawState.volume === 'number' ? rawState.volume : undefined,
  };

  let playback_command: YoutubePlaybackCommand | undefined;
  if (data.playback_command && typeof data.playback_command === 'object') {
    playback_command = {
      command: (data.playback_command.command || 'NONE') as PlaybackCommandType,
      action: data.playback_command.action,
      delta: typeof data.playback_command.delta === 'number' ? data.playback_command.delta : 10,
      seq: Number(data.playback_command.seq) || 0,
      timestamp: Number(data.playback_command.timestamp) || 0,
      url: data.playback_command.url,
      videoId: data.playback_command.videoId,
      currentUrl: data.playback_command.currentUrl,
      currentVideoId: data.playback_command.currentVideoId,
    };
  }

  return {
    idle_timeout_minutes,
    idle_timeout_seconds,
    idle_enabled: data.idle_enabled !== false,
    playback_command,
    playback_state,
    playlist,
  };
}

/**
 * Instant local cache helpers (`youtube_tv_playlist_prefs`)
 */
export function readCachedYoutubePrefs(): YoutubePlaylistNodeData {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(YOUTUBE_PREFS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as YoutubePrefsCache;
        return normalizeYoutubePlaylistData(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }
  return normalizeYoutubePlaylistData(null);
}

export function writeCachedYoutubePrefs(data: YoutubePlaylistNodeData): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const cachePayload: YoutubePrefsCache = {
        playlist: data.playlist,
        idle_timeout_minutes: data.idle_timeout_minutes,
        idle_timeout_seconds: data.idle_timeout_seconds,
        idle_enabled: data.idle_enabled,
        updatedAt: Date.now(),
      };
      window.localStorage.setItem(YOUTUBE_PREFS_CACHE_KEY, JSON.stringify(cachePayload));
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Dual REST backup sync helper (quietly mirrors SDK writes to regional asia-southeast1 and .firebaseio.com)
 */
async function syncRestEndpoints(
  subPath: string,
  method: 'PUT' | 'PATCH',
  payload: any
): Promise<boolean> {
  const pathSuffix = subPath ? `/${subPath}.json` : '.json';
  const urls = [
    `${RTDB_REGIONAL_BASE_URL}/${RTDB_YOUTUBE_PLAYLIST_NODE}${pathSuffix}`,
    `${RTDB_DEFAULT_BASE_URL}/${RTDB_YOUTUBE_PLAYLIST_NODE}${pathSuffix}`,
  ];

  const results = await Promise.allSettled(
    urls.map((url) =>
      fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return true;
      })
    )
  );

  return results.some((r) => r.status === 'fulfilled');
}

async function dualWriteSubpath(subPath: string, method: 'PUT' | 'PATCH', payload: any): Promise<boolean> {
  let sdkOk = false;
  try {
    const targetPath = subPath
      ? `${RTDB_YOUTUBE_PLAYLIST_NODE}/${subPath}`
      : RTDB_YOUTUBE_PLAYLIST_NODE;
    const targetRef = ref(database, targetPath);
    if (method === 'PUT') {
      await set(targetRef, payload);
    } else {
      await update(targetRef, payload);
    }
    sdkOk = true;
  } catch (err) {
    console.warn(`RTDB SDK ${method} failed for ${subPath || 'root'}:`, err);
  }

  // Quiet dual REST backup to regional + default .firebaseio.com
  const restOk = await syncRestEndpoints(subPath, method, payload).catch(() => false);
  return sdkOk || restOk;
}

/**
 * Build playlist ("0".."4") and items ("<uuid>") maps for dual-synced RTDB writes.
 */
function buildDualPlaylistMaps(items: YoutubePlaylistItem[]): {
  playlistMap: Record<string, YoutubePlaylistItem> | null;
  itemsMap: Record<string, YoutubePlaylistItem> | null;
  normalizedList: YoutubePlaylistItem[];
} {
  const normalizedList = items.slice(0, 5).map((item, idx) => ({
    id: item.id || generatePlaylistItemId(),
    url: item.url,
    videoId: item.videoId,
    title: item.title || `Video ${idx + 1}`,
    duration: typeof item.duration === 'number' ? item.duration : 0,
    addedAt: parseAddedAtMillis(item.addedAt),
    order: idx,
  }));

  if (normalizedList.length === 0) {
    return { playlistMap: null, itemsMap: null, normalizedList: [] };
  }

  const playlistMap: Record<string, YoutubePlaylistItem> = {};
  const itemsMap: Record<string, YoutubePlaylistItem> = {};

  normalizedList.forEach((item, idx) => {
    playlistMap[String(idx)] = item;
    itemsMap[item.id] = item;
  });

  return { playlistMap, itemsMap, normalizedList };
}

/**
 * Lifecycle-scoped singleton manager for Firebase RTDB `youtube_playlist` node.
 * Maintains at most ONE ValueEventListener (`onValue`) active only while at least
 * one tag ('YOUTUBE_ADMIN' | 'TV_DISPLAY') is retained.
 */
class YouTubePlaylistManagerClass {
  private retainedTags = new Map<string, number>();
  private subscribers = new Set<(data: YoutubePlaylistNodeData) => void>();
  private errorHandlers = new Set<(err: any) => void>();
  private unsubscribeSdk: (() => void) | null = null;
  private latestData: YoutubePlaylistNodeData = readCachedYoutubePrefs();

  private attachRootListener(): void {
    if (this.unsubscribeSdk) return;
    try {
      const nodeRef = ref(database, RTDB_YOUTUBE_PLAYLIST_NODE);
      this.unsubscribeSdk = onValue(
        nodeRef,
        (snapshot) => {
          const normalized = snapshot.exists()
            ? normalizeYoutubePlaylistData(snapshot.val())
            : normalizeYoutubePlaylistData(null);
          this.latestData = normalized;
          writeCachedYoutubePrefs(normalized);
          this.subscribers.forEach((cb) => cb(normalized));
        },
        (err) => {
          console.warn('RTDB onValue error for youtube_playlist:', err);
          this.errorHandlers.forEach((cb) => cb(err));
        }
      );
    } catch (err) {
      console.error('Failed to attach RTDB onValue listener for youtube_playlist:', err);
      fetchYoutubePlaylist().then((data) => {
        this.latestData = data;
        writeCachedYoutubePrefs(data);
        this.subscribers.forEach((cb) => cb(data));
      });
    }
  }

  private detachRootListener(): void {
    if (this.unsubscribeSdk) {
      try {
        this.unsubscribeSdk();
      } catch {
        // ignore
      }
      this.unsubscribeSdk = null;
    }
  }

  /**
   * Retain live listener for a screen lifecycle tag (e.g. 'YOUTUBE_ADMIN' or 'TV_DISPLAY').
   * Returns a release cleanup callback.
   */
  public retainListening(
    tag: ListenerTag,
    callback?: (data: YoutubePlaylistNodeData) => void,
    onError?: (err: any) => void
  ): () => void {
    const prevCount = this.retainedTags.get(tag) || 0;
    this.retainedTags.set(tag, prevCount + 1);

    if (callback) {
      this.subscribers.add(callback);
      callback(this.latestData);
    }
    if (onError) {
      this.errorHandlers.add(onError);
    }

    this.attachRootListener();

    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (callback) this.subscribers.delete(callback);
      if (onError) this.errorHandlers.delete(onError);
      this.releaseListening(tag);
    };
  }

  public releaseListening(tag: ListenerTag): void {
    const current = this.retainedTags.get(tag) || 0;
    if (current <= 1) {
      this.retainedTags.delete(tag);
    } else {
      this.retainedTags.set(tag, current - 1);
    }

    if (this.retainedTags.size === 0) {
      this.detachRootListener();
    }
  }

  public getLatestSnapshot(): YoutubePlaylistNodeData {
    return this.latestData;
  }

  public async savePlaylist(playlist: YoutubePlaylistItem[]): Promise<{ success: boolean }> {
    const { playlistMap, itemsMap, normalizedList } = buildDualPlaylistMaps(playlist);

    // Update local state/cache immediately
    this.latestData = { ...this.latestData, playlist: normalizedList };
    writeCachedYoutubePrefs(this.latestData);

    const ok1 = await dualWriteSubpath('playlist', 'PUT', playlistMap);
    const ok2 = await dualWriteSubpath('items', 'PUT', itemsMap);

    // If playlist became empty, reset playback_state and issue STOP command cleanly
    if (normalizedList.length === 0) {
      await this.updatePlaybackState({
        isPlaying: false,
        currentVideoId: '',
        currentUrl: '',
        positionSeconds: 0,
      });
      await this.sendCommand('STOP', 0);
    }

    return { success: ok1 || ok2 };
  }

  public async deleteVideo(
    idOrVideoId: string,
    currentPlaylist: YoutubePlaylistItem[]
  ): Promise<{ success: boolean; remaining: YoutubePlaylistItem[] }> {
    const target = currentPlaylist.find(
      (item) => item.id === idOrVideoId || item.videoId === idOrVideoId
    );
    const remaining = currentPlaylist.filter(
      (item) => item.id !== idOrVideoId && item.videoId !== idOrVideoId
    );

    const isDeletingPlayingVideo =
      Boolean(target) &&
      Boolean(this.latestData.playback_state?.isPlaying) &&
      (this.latestData.playback_state?.currentVideoId === target?.videoId ||
        this.latestData.playback_state?.currentUrl === target?.url);

    const { playlistMap, itemsMap, normalizedList } = buildDualPlaylistMaps(remaining);

    this.latestData = { ...this.latestData, playlist: normalizedList };
    writeCachedYoutubePrefs(this.latestData);

    const ok1 = await dualWriteSubpath('playlist', 'PUT', playlistMap);
    const ok2 = await dualWriteSubpath('items', 'PUT', itemsMap);

    if (isDeletingPlayingVideo || normalizedList.length === 0) {
      await this.updatePlaybackState({
        isPlaying: false,
        currentVideoId: '',
        currentUrl: '',
        positionSeconds: 0,
      });
      await this.sendCommand('STOP', 0);
    }

    return { success: ok1 || ok2, remaining: normalizedList };
  }

  public async saveIdleTimeout(minutes: number, enabled: boolean = true): Promise<{ success: boolean }> {
    const clampedMins = Math.min(120, Math.max(1, Math.round(minutes)));
    const seconds = clampedMins * 60;

    this.latestData = {
      ...this.latestData,
      idle_timeout_minutes: clampedMins,
      idle_timeout_seconds: seconds,
      idle_enabled: enabled,
    };
    writeCachedYoutubePrefs(this.latestData);

    const ok = await dualWriteSubpath('', 'PATCH', {
      idle_timeout_minutes: clampedMins,
      idle_timeout_seconds: seconds,
      idle_enabled: enabled,
    });
    return { success: ok };
  }

  public async saveIdleTimeoutSeconds(seconds: number, enabled: boolean = true): Promise<{ success: boolean }> {
    const clampedSecs = Math.max(10, Math.round(seconds));
    const displayMins = Math.min(120, Math.max(1, Math.round(clampedSecs / 60)));

    this.latestData = {
      ...this.latestData,
      idle_timeout_minutes: displayMins,
      idle_timeout_seconds: clampedSecs,
      idle_enabled: enabled,
    };
    writeCachedYoutubePrefs(this.latestData);

    const ok = await dualWriteSubpath('', 'PATCH', {
      idle_timeout_minutes: displayMins,
      idle_timeout_seconds: clampedSecs,
      idle_enabled: enabled,
    });
    return { success: ok };
  }

  public async updatePlaybackState(
    partial: Partial<YoutubePlaybackState>
  ): Promise<{ success: boolean }> {
    const nextState: YoutubePlaybackState = {
      currentUrl:
        partial.currentUrl !== undefined
          ? partial.currentUrl
          : this.latestData.playback_state?.currentUrl || '',
      currentVideoId:
        partial.currentVideoId !== undefined
          ? partial.currentVideoId
          : this.latestData.playback_state?.currentVideoId || '',
      isPlaying:
        partial.isPlaying !== undefined
          ? partial.isPlaying
          : Boolean(this.latestData.playback_state?.isPlaying),
      positionSeconds:
        partial.positionSeconds !== undefined
          ? partial.positionSeconds
          : Number(this.latestData.playback_state?.positionSeconds) || 0,
      updatedAt: Date.now(),
      ...(typeof partial.volume === 'number' ? { volume: partial.volume } : {}),
    };

    this.latestData = {
      ...this.latestData,
      playback_state: nextState,
    };

    const ok = await dualWriteSubpath('playback_state', 'PUT', nextState);
    return { success: ok };
  }

  public async sendCommand(
    command: PlaybackCommandType,
    delta: number = 10,
    videoDetails?: { url?: string; videoId?: string }
  ): Promise<{ success: boolean; seq: number }> {
    const now = Date.now();
    const seq = getMonotonicSeq();
    const cmdPayload: YoutubePlaybackCommand = {
      command,
      action: command,
      delta,
      seq,
      timestamp: now,
      ...(videoDetails?.url ? { url: videoDetails.url, currentUrl: videoDetails.url } : {}),
      ...(videoDetails?.videoId
        ? { videoId: videoDetails.videoId, currentVideoId: videoDetails.videoId }
        : {}),
    };

    const ok = await dualWriteSubpath('playback_command', 'PUT', cmdPayload);
    return { success: ok, seq };
  }
}

export const YouTubePlaylistManager = new YouTubePlaylistManagerClass();

/**
 * Convenience function exports preserving clean imports across components
 */
export function subscribeToYoutubePlaylist(
  callback: (data: YoutubePlaylistNodeData) => void,
  onError?: (err: any) => void,
  tag: ListenerTag = 'YOUTUBE_ADMIN'
): () => void {
  return YouTubePlaylistManager.retainListening(tag, callback, onError);
}

export async function fetchYoutubePlaylist(): Promise<YoutubePlaylistNodeData> {
  try {
    const nodeRef = ref(database, RTDB_YOUTUBE_PLAYLIST_NODE);
    const snapshot = await get(nodeRef);
    if (snapshot.exists()) {
      const normalized = normalizeYoutubePlaylistData(snapshot.val());
      writeCachedYoutubePrefs(normalized);
      return normalized;
    }
  } catch (err) {
    console.warn('SDK fetch for youtube_playlist failed, trying REST API:', err);
  }

  for (const url of [
    `${RTDB_REGIONAL_BASE_URL}/${RTDB_YOUTUBE_PLAYLIST_NODE}.json`,
    `${RTDB_DEFAULT_BASE_URL}/${RTDB_YOUTUBE_PLAYLIST_NODE}.json`,
  ]) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        const normalized = normalizeYoutubePlaylistData(data);
        writeCachedYoutubePrefs(normalized);
        return normalized;
      }
    } catch {
      // try next
    }
  }

  return readCachedYoutubePrefs();
}

export async function savePlaylistToRtdb(
  playlist: YoutubePlaylistItem[]
): Promise<{ success: boolean }> {
  return YouTubePlaylistManager.savePlaylist(playlist);
}

export async function deleteVideoFromRtdb(
  idOrVideoId: string,
  currentPlaylist: YoutubePlaylistItem[]
): Promise<{ success: boolean; remaining: YoutubePlaylistItem[] }> {
  return YouTubePlaylistManager.deleteVideo(idOrVideoId, currentPlaylist);
}

export async function updateIdleTimeoutInRtdb(
  minutes: number,
  enabled: boolean = true
): Promise<{ success: boolean }> {
  return YouTubePlaylistManager.saveIdleTimeout(minutes, enabled);
}

export async function updateIdleTimeoutSecondsInRtdb(
  seconds: number,
  enabled: boolean = true
): Promise<{ success: boolean }> {
  return YouTubePlaylistManager.saveIdleTimeoutSeconds(seconds, enabled);
}

export async function sendPlaybackCommand(
  command: PlaybackCommandType,
  delta: number = 10,
  videoDetails?: { url?: string; videoId?: string }
): Promise<{ success: boolean; seq: number }> {
  return YouTubePlaylistManager.sendCommand(command, delta, videoDetails);
}

export async function triggerPlayOnAndroidTv(video: {
  url: string;
  videoId: string;
  title?: string;
}): Promise<{ success: boolean; seq: number }> {
  return YouTubePlaylistManager.sendCommand('PLAY', 0, {
    url: video.url,
    videoId: video.videoId,
  });
}

export async function updatePlaybackStateInRtdb(
  state: Partial<YoutubePlaybackState>
): Promise<{ success: boolean }> {
  return YouTubePlaylistManager.updatePlaybackState(state);
}
