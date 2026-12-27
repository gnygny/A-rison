import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareSemver,
  evaluateUpdateAvailability,
  isSafeGitHubUrl,
  selectPlatformAsset,
} from './githubUpdater';

test('isSafeGitHubUrl allows HTTPS GitHub hosts and rejects unsafe schemes or external domains', () => {
  assert.equal(isSafeGitHubUrl('https://github.com/gnygny/A-rison/actions'), true);
  assert.equal(isSafeGitHubUrl('https://objects.githubusercontent.com/release/aerison.apk'), true);
  assert.equal(isSafeGitHubUrl('https://release-assets.githubusercontent.com/aerison.msi'), true);
  assert.equal(isSafeGitHubUrl('http://github.com/gnygny/A-rison/actions'), false);
  assert.equal(isSafeGitHubUrl('javascript:alert(1)'), false);
  assert.equal(isSafeGitHubUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeGitHubUrl('https://evil-github.com/aerison.exe'), false);
  assert.equal(isSafeGitHubUrl(''), false);
});

test('compareSemver orders semantic version tags accurately', () => {
  assert.ok(compareSemver('v1.2.0', '1.0.0') > 0);
  assert.ok(compareSemver('2.0.0', 'v1.9.9') > 0);
  assert.equal(compareSemver('v1.0.0', '1.0.0'), 0);
  assert.ok(compareSemver('1.0.0', '1.0.1') < 0);
});

test('selectPlatformAsset picks the exact native binary for Android, Windows, macOS, and Linux', () => {
  const assets = [
    { name: 'aerison-windows-x64-setup.msi', browser_download_url: 'https://github.com/gnygny/A-rison/releases/download/v1.1.0/aerison-windows-x64-setup.msi', size: 12000000 },
    { name: 'Aerison-macOS-universal.dmg', browser_download_url: 'https://github.com/gnygny/A-rison/releases/download/v1.1.0/Aerison-macOS-universal.dmg', size: 15000000 },
    { name: 'aerison-linux-x64.AppImage', browser_download_url: 'https://github.com/gnygny/A-rison/releases/download/v1.1.0/aerison-linux-x64.AppImage', size: 14000000 },
    { name: 'aerison-android-arm64.apk', browser_download_url: 'https://github.com/gnygny/A-rison/releases/download/v1.1.0/aerison-android-arm64.apk', size: 9500000 },
    { name: 'evil.apk', browser_download_url: 'https://malicious.example.com/evil.apk', size: 100 },
  ];

  assert.equal(selectPlatformAsset(assets, 'android')?.name, 'aerison-android-arm64.apk');
  assert.equal(selectPlatformAsset(assets, 'windows')?.name, 'aerison-windows-x64-setup.msi');
  assert.equal(selectPlatformAsset(assets, 'macos')?.name, 'Aerison-macOS-universal.dmg');
  assert.equal(selectPlatformAsset(assets, 'linux')?.name, 'aerison-linux-x64.AppImage');
});

test('evaluateUpdateAvailability proposes upgrade when newer GitHub release or Actions run exists', () => {
  const releaseUpgrade = evaluateUpdateAvailability(
    { version: '1.0.0' },
    {
      tag_name: 'v1.3.0',
      name: 'Aérison v1.3.0',
      html_url: 'https://github.com/gnygny/A-rison/releases/tag/v1.3.0',
      assets: [
        {
          name: 'aerison-android-arm64.apk',
          browser_download_url: 'https://github.com/gnygny/A-rison/releases/download/v1.3.0/aerison-android-arm64.apk',
          size: 8000000,
        },
      ],
    },
    null,
    'android'
  );
  assert.equal(releaseUpgrade.updateAvailable, true);
  assert.equal(releaseUpgrade.latestVersion, '1.3.0');
  assert.equal(releaseUpgrade.assetName, 'aerison-android-arm64.apk');

  const actionsUpgrade = evaluateUpdateAvailability(
    { version: '1.0.0', runNumber: 12 },
    null,
    {
      id: 999,
      name: 'Build Native Rust & Android',
      run_number: 18,
      head_sha: 'abcdef1234567',
      conclusion: 'success',
      html_url: 'https://github.com/gnygny/A-rison/actions/runs/999',
    },
    'linux'
  );
  assert.equal(actionsUpgrade.updateAvailable, true);
  assert.equal(actionsUpgrade.runNumber, 18);

  const upToDate = evaluateUpdateAvailability(
    { version: '1.3.0', runNumber: 18, commitSha: 'abcdef1' },
    {
      tag_name: 'v1.3.0',
      html_url: 'https://github.com/gnygny/A-rison/releases/tag/v1.3.0',
    },
    {
      id: 999,
      run_number: 18,
      head_sha: 'abcdef1234567',
      conclusion: 'success',
      html_url: 'https://github.com/gnygny/A-rison/actions/runs/999',
    },
    'windows'
  );
  assert.equal(upToDate.updateAvailable, false);
  assert.equal(upToDate.status, 'up-to-date');
});
