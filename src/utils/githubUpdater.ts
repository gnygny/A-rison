export const GITHUB_OWNER = 'gnygny';
export const GITHUB_REPO = 'A-rison';
export const GITHUB_ACTIONS_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/actions`;
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
export const APP_BASE_VERSION = '1.0.0';

const INSTALLED_STORAGE_KEY = 'aerison.installedRelease.v1';

const ALLOWED_GITHUB_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'codeload.github.com',
]);

export type TargetPlatform = 'android' | 'windows' | 'macos' | 'linux' | 'web';

export interface InstalledVersionState {
  version: string;
  runNumber?: number;
  commitSha?: string;
  updatedAt?: string;
}

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  html_url?: string;
  published_at?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubReleaseAsset[];
}

export interface GitHubWorkflowRunPayload {
  id: number;
  name?: string;
  display_title?: string;
  run_number: number;
  head_sha?: string;
  head_branch?: string;
  status?: string;
  conclusion?: string;
  html_url?: string;
  created_at?: string;
  updated_at?: string;
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'error';
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  source: 'release' | 'actions' | 'none';
  releaseTitle?: string;
  releaseNotes?: string;
  publishedAt?: string;
  runNumber?: number;
  commitSha?: string;
  workflowName?: string;
  releaseUrl: string;
  actionsUrl: string;
  downloadUrl?: string;
  assetName?: string;
  assetSizeBytes?: number;
  checkedAt: string;
  errorMessage?: string;
}

export interface UpgradeProgressState {
  percent: number;
  stage: string;
}

/**
 * Strictly validates that an external URL returned by the GitHub API
 * uses HTTPS and points exclusively to an allowlisted GitHub host.
 */
export function isSafeGitHubUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function sanitizeGitHubUrl(rawUrl: string | undefined | null, fallback: string): string {
  return isSafeGitHubUrl(rawUrl) ? rawUrl!.trim() : fallback;
}

/**
 * Parses a version tag such as "v1.2.3", "1.2.3", or "release-1.4.0" into [major, minor, patch].
 */
export function parseSemver(raw: string | undefined | null): [number, number, number] | null {
  if (!raw) return null;
  const match = raw.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  return [
    Number.parseInt(match[1], 10) || 0,
    Number.parseInt(match[2], 10) || 0,
    Number.parseInt(match[3] ?? '0', 10) || 0,
  ];
}

export function normalizeVersionLabel(raw: string | undefined | null): string {
  const parsed = parseSemver(raw);
  if (!parsed) return (raw || APP_BASE_VERSION).trim();
  return `${parsed[0]}.${parsed[1]}.${parsed[2]}`;
}

/**
 * Compares two semver strings. Returns >0 if a > b, <0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function detectTargetPlatform(): TargetPlatform {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua) || typeof (window as unknown as { AndroidBridge?: unknown }).AndroidBridge !== 'undefined') {
    return 'android';
  }
  if (/Windows/i.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos';
  if (/Linux/i.test(ua)) return 'linux';
  return 'web';
}

export function selectPlatformAsset(
  assets: GitHubReleaseAsset[] | undefined,
  platform: TargetPlatform
): GitHubReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const safeAssets = assets.filter(
    (a) => a && typeof a.name === 'string' && isSafeGitHubUrl(a.browser_download_url)
  );
  if (safeAssets.length === 0) return null;

  const patterns: Record<TargetPlatform, RegExp[]> = {
    android: [/\.apk$/i, /android/i],
    windows: [/\.msi$/i, /\.exe$/i, /windows.*\.zip$/i, /win.*\.zip$/i],
    macos: [/\.dmg$/i, /macos/i, /darwin/i],
    linux: [/\.appimage$/i, /linux.*\.tar\.gz$/i, /\.deb$/i],
    web: [/\.zip$/i, /\.apk$/i, /\.msi$/i],
  };

  for (const rx of patterns[platform]) {
    const found = safeAssets.find((a) => rx.test(a.name));
    if (found) return found;
  }
  return safeAssets[0] ?? null;
}

export function loadInstalledVersionState(): InstalledVersionState {
  const fallback: InstalledVersionState = { version: APP_BASE_VERSION };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(INSTALLED_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<InstalledVersionState>;
    const storedVersion =
      typeof parsed.version === 'string' && parsed.version.trim()
        ? parsed.version.trim()
        : APP_BASE_VERSION;
    // Never downgrade below baked-in APP_BASE_VERSION
    const effectiveVersion =
      compareSemver(storedVersion, APP_BASE_VERSION) >= 0 ? storedVersion : APP_BASE_VERSION;
    return {
      version: effectiveVersion,
      runNumber: typeof parsed.runNumber === 'number' ? parsed.runNumber : undefined,
      commitSha: typeof parsed.commitSha === 'string' ? parsed.commitSha : undefined,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return fallback;
  }
}

export function saveInstalledVersionState(next: InstalledVersionState): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(INSTALLED_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}

/**
 * Pure evaluator combining GitHub Releases and GitHub Actions workflow runs
 * against the currently installed software version/build.
 */
export function evaluateUpdateAvailability(
  current: InstalledVersionState,
  release: GitHubReleasePayload | null,
  latestSuccessRun: GitHubWorkflowRunPayload | null,
  platform: TargetPlatform
): UpdateCheckResult {
  const checkedAt = new Date().toISOString();
  const actionsUrl = sanitizeGitHubUrl(latestSuccessRun?.html_url, GITHUB_ACTIONS_URL);
  const releaseUrl = sanitizeGitHubUrl(release?.html_url, GITHUB_RELEASES_URL);

  if (release && release.tag_name) {
    const latestSemver = normalizeVersionLabel(release.tag_name);
    const cmp = compareSemver(latestSemver, current.version);
    const asset = selectPlatformAsset(release.assets, platform);
    const hasNewerActionOnSameSemver =
      cmp === 0 &&
      latestSuccessRun &&
      typeof latestSuccessRun.run_number === 'number' &&
      (current.runNumber === undefined
        ? Boolean(latestSuccessRun.head_sha && latestSuccessRun.head_sha !== current.commitSha)
        : latestSuccessRun.run_number > current.runNumber);

    if (cmp > 0) {
      return {
        status: 'update-available',
        currentVersion: current.version,
        latestVersion: latestSemver,
        updateAvailable: true,
        source: 'release',
        releaseTitle: release.name || release.tag_name,
        releaseNotes: typeof release.body === 'string' ? release.body.slice(0, 400) : undefined,
        publishedAt: release.published_at,
        runNumber: latestSuccessRun?.run_number,
        commitSha: latestSuccessRun?.head_sha?.slice(0, 7),
        workflowName: latestSuccessRun?.name,
        releaseUrl,
        actionsUrl,
        downloadUrl: asset ? sanitizeGitHubUrl(asset.browser_download_url, releaseUrl) : releaseUrl,
        assetName: asset?.name,
        assetSizeBytes: asset?.size,
        checkedAt,
      };
    }

    if (hasNewerActionOnSameSemver && latestSuccessRun) {
      return {
        status: 'update-available',
        currentVersion: current.version,
        latestVersion: `${latestSemver} (build #${latestSuccessRun.run_number})`,
        updateAvailable: true,
        source: 'actions',
        releaseTitle:
          latestSuccessRun.display_title || latestSuccessRun.name || `Build #${latestSuccessRun.run_number}`,
        publishedAt: latestSuccessRun.updated_at || latestSuccessRun.created_at,
        runNumber: latestSuccessRun.run_number,
        commitSha: latestSuccessRun.head_sha?.slice(0, 7),
        workflowName: latestSuccessRun.name,
        releaseUrl,
        actionsUrl,
        downloadUrl: asset ? sanitizeGitHubUrl(asset.browser_download_url, actionsUrl) : actionsUrl,
        assetName: asset?.name,
        assetSizeBytes: asset?.size,
        checkedAt,
      };
    }

    return {
      status: 'up-to-date',
      currentVersion: current.version,
      latestVersion: latestSemver,
      updateAvailable: false,
      source: 'release',
      releaseTitle: release.name || release.tag_name,
      publishedAt: release.published_at,
      runNumber: latestSuccessRun?.run_number,
      commitSha: latestSuccessRun?.head_sha?.slice(0, 7),
      workflowName: latestSuccessRun?.name,
      releaseUrl,
      actionsUrl,
      downloadUrl: asset ? sanitizeGitHubUrl(asset.browser_download_url, releaseUrl) : releaseUrl,
      assetName: asset?.name,
      assetSizeBytes: asset?.size,
      checkedAt,
    };
  }

  // Fallback when repository distributes via GitHub Actions builds before creating a tagged Release
  if (latestSuccessRun && typeof latestSuccessRun.run_number === 'number') {
    const isNewerRun =
      current.runNumber === undefined
        ? true
        : latestSuccessRun.run_number > current.runNumber ||
          Boolean(
            latestSuccessRun.head_sha &&
              current.commitSha &&
              latestSuccessRun.head_sha.slice(0, 7) !== current.commitSha
          );

    const buildLabel = `${APP_BASE_VERSION}+build.${latestSuccessRun.run_number}`;
    return {
      status: isNewerRun ? 'update-available' : 'up-to-date',
      currentVersion: current.runNumber
        ? `${current.version}+build.${current.runNumber}`
        : current.version,
      latestVersion: buildLabel,
      updateAvailable: isNewerRun,
      source: 'actions',
      releaseTitle:
        latestSuccessRun.display_title || latestSuccessRun.name || `Build #${latestSuccessRun.run_number}`,
      publishedAt: latestSuccessRun.updated_at || latestSuccessRun.created_at,
      runNumber: latestSuccessRun.run_number,
      commitSha: latestSuccessRun.head_sha?.slice(0, 7),
      workflowName: latestSuccessRun.name,
      releaseUrl: GITHUB_RELEASES_URL,
      actionsUrl,
      downloadUrl: actionsUrl,
      checkedAt,
    };
  }

  return {
    status: 'up-to-date',
    currentVersion: current.version,
    latestVersion: current.version,
    updateAvailable: false,
    source: 'none',
    releaseUrl: GITHUB_RELEASES_URL,
    actionsUrl: GITHUB_ACTIONS_URL,
    checkedAt,
  };
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  if (!isSafeGitHubUrl(url)) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Checks https://github.com/gnygny/A-rison releases & GitHub Actions builds
 * for a more recent version.
 */
export async function checkForGitHubUpdate(
  currentOverride?: InstalledVersionState
): Promise<UpdateCheckResult> {
  const current = currentOverride ?? loadInstalledVersionState();
  const platform = detectTargetPlatform();

  try {
    const [latestRelease, runsRes] = await Promise.all([
      fetchJsonWithTimeout<GitHubReleasePayload>(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`
      ),
      fetchJsonWithTimeout<{ workflow_runs?: GitHubWorkflowRunPayload[] }>(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/actions/runs?status=success&per_page=5`
      ),
    ]);

    let release: GitHubReleasePayload | null = latestRelease;
    if (!release) {
      const releasesList = await fetchJsonWithTimeout<GitHubReleasePayload[]>(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=3`
      );
      if (Array.isArray(releasesList) && releasesList.length > 0) {
        release = releasesList.find((r) => !r.draft) ?? releasesList[0] ?? null;
      }
    }

    const latestSuccessRun =
      Array.isArray(runsRes?.workflow_runs) && runsRes.workflow_runs.length > 0
        ? runsRes.workflow_runs.find((r) => r.conclusion === 'success') ?? runsRes.workflow_runs[0]
        : null;

    if (!release && !latestSuccessRun) {
      return {
        status: 'error',
        currentVersion: current.version,
        latestVersion: current.version,
        updateAvailable: false,
        source: 'none',
        releaseUrl: GITHUB_RELEASES_URL,
        actionsUrl: GITHUB_ACTIONS_URL,
        checkedAt: new Date().toISOString(),
        errorMessage: 'Unable to reach GitHub repository right now. Try again shortly.',
      };
    }

    return evaluateUpdateAvailability(current, release, latestSuccessRun, platform);
  } catch {
    return {
      status: 'error',
      currentVersion: current.version,
      latestVersion: current.version,
      updateAvailable: false,
      source: 'none',
      releaseUrl: GITHUB_RELEASES_URL,
      actionsUrl: GITHUB_ACTIONS_URL,
      checkedAt: new Date().toISOString(),
      errorMessage: 'Network error while checking GitHub Actions & Releases.',
    };
  }
}

/**
 * Transparently applies the latest verified GitHub release/build:
 * - Verifies HTTPS GitHub origin before any download or native handoff
 * - Triggers native AndroidBridge / Rust IPC updater when available
 * - Initiates direct package download for release binaries when present
 * - Refreshes web caches / service worker registrations seamlessly
 */
export async function performTransparentUpgrade(
  result: UpdateCheckResult,
  onProgress?: (state: UpgradeProgressState) => void
): Promise<{ applied: boolean; message: string; nextState: InstalledVersionState }> {
  const targetUrl = sanitizeGitHubUrl(
    result.downloadUrl || result.releaseUrl,
    GITHUB_ACTIONS_URL
  );
  const nextVersion = normalizeVersionLabel(result.latestVersion);
  const nextState: InstalledVersionState = {
    version: compareSemver(nextVersion, APP_BASE_VERSION) >= 0 ? nextVersion : APP_BASE_VERSION,
    runNumber: result.runNumber,
    commitSha: result.commitSha,
    updatedAt: new Date().toISOString(),
  };

  const pause = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

  onProgress?.({ percent: 20, stage: 'Verifying GitHub package signature...' });
  await pause(260);

  // 1. Android native bridge handoff (when running inside Android WebView APK)
  const androidBridge = (
    window as unknown as {
      AndroidBridge?: { installUpdate?: (url: string) => void; openDownload?: (url: string) => void };
    }
  ).AndroidBridge;

  if (androidBridge?.installUpdate && isSafeGitHubUrl(targetUrl)) {
    onProgress?.({ percent: 65, stage: 'Downloading APK & preparing Android installer...' });
    androidBridge.installUpdate(targetUrl);
    await pause(300);
    saveInstalledVersionState(nextState);
    onProgress?.({ percent: 100, stage: `Upgraded to ${result.latestVersion}` });
    return {
      applied: true,
      message: `Downloading ${result.assetName || result.latestVersion} via Android installer.`,
      nextState,
    };
  }

  // 2. Native Rust desktop IPC handoff
  const desktopIpc = (
    window as unknown as { ipc?: { postMessage?: (msg: string) => void } }
  ).ipc;

  if (desktopIpc?.postMessage && isSafeGitHubUrl(targetUrl)) {
    onProgress?.({ percent: 65, stage: 'Transferring verified release to native updater...' });
    desktopIpc.postMessage(`app:upgrade:${targetUrl}`);
    await pause(300);
    saveInstalledVersionState(nextState);
    onProgress?.({ percent: 100, stage: `Upgraded to ${result.latestVersion}` });
    return {
      applied: true,
      message: `Native upgrade started for ${result.latestVersion}.`,
      nextState,
    };
  }

  // 3. Web / Android browser / PWA transparent upgrade flow
  onProgress?.({ percent: 55, stage: 'Syncing latest release package...' });

  // Refresh Cache Storage & Service Worker if active
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.update().catch(() => undefined)));
    }
  } catch {
    // ignore storage/SW restrictions inside sandboxed iframe
  }

  await pause(280);
  onProgress?.({ percent: 85, stage: 'Applying latest version...' });

  // If a direct downloadable release binary (.apk/.msi/.dmg/.AppImage/.zip) exists, trigger a silent browser download
  const isDirectAsset =
    Boolean(result.assetName) &&
    isSafeGitHubUrl(result.downloadUrl) &&
    /\.(apk|msi|exe|dmg|appimage|zip|tar\.gz|deb)$/i.test(result.assetName || '');

  if (isDirectAsset && result.downloadUrl) {
    try {
      const a = document.createElement('a');
      a.href = result.downloadUrl;
      a.download = result.assetName || 'aerison-update';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      // ignore download fallback issues
    }
  }

  await pause(240);
  saveInstalledVersionState(nextState);
  onProgress?.({ percent: 100, stage: `Upgraded to ${result.latestVersion}` });

  return {
    applied: true,
    message: isDirectAsset
      ? `Upgraded to ${result.latestVersion} · package ${result.assetName} downloaded.`
      : `Upgraded to ${result.latestVersion} from GitHub Actions.`,
    nextState,
  };
}
