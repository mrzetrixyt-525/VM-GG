import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  formatBytes,
  formatRate,
  formatUptime,
  resolveConfinedPath,
  detectArchiveType,
  isValidDebianPackageName,
  isValidServiceName,
  isValidOctalMode,
  isValidCronSchedule,
  isValidFirewallPort,
  computeLocalStorageMetrics,
  encodeTerminalKey,
  extractCloudflareToken,
  isValidCloudflareToken,
  extractTryCloudflareUrl,
  isValidSshPublicKey,
  isValidPortNumber,
} from './vpsLogic';

test('formatBytes and formatRate format zero and binary units accurately', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(4096 * 1024 * 1024), '4.0 GB');
  assert.equal(formatRate(0), '0 B/s');
  assert.equal(formatRate(2048), '2.0 KB/s');
});

test('formatUptime formats seconds, minutes, hours, and days', () => {
  assert.equal(formatUptime(42), '42s');
  assert.equal(formatUptime(125), '2m 5s');
  assert.equal(formatUptime(3665), '1h 1m 5s');
  assert.equal(formatUptime(90061), '1d 1h 1m');
});

test('resolveConfinedPath blocks directory traversal outside root', () => {
  const base = '/tmp/rgnodes-root';
  assert.equal(resolveConfinedPath(base, ''), path.resolve(base));
  assert.equal(resolveConfinedPath(base, 'projects/app'), path.resolve(base, 'projects/app'));
  assert.throws(() => resolveConfinedPath(base, '../../etc/passwd'), /Access denied/);
  assert.throws(() => resolveConfinedPath(base, '../rgnodes-root-other'), /Access denied/);
});

test('detectArchiveType identifies zip, tar.gz, tgz, and tar', () => {
  assert.equal(detectArchiveType('backup.zip'), 'zip');
  assert.equal(detectArchiveType('site.tar.gz'), 'tar.gz');
  assert.equal(detectArchiveType('archive.TGZ'), 'tar.gz');
  assert.equal(detectArchiveType('root.tar'), 'tar');
  assert.equal(detectArchiveType('notes.txt'), null);
});

test('validators reject invalid packages, services, modes, crons, and ports', () => {
  assert.equal(isValidDebianPackageName('htop'), true);
  assert.equal(isValidDebianPackageName('nginx; rm -rf /'), false);
  assert.equal(isValidServiceName('nginx.service'), true);
  assert.equal(isValidServiceName('bad$(whoami)'), false);
  assert.equal(isValidOctalMode('0755'), true);
  assert.equal(isValidOctalMode('999'), false);
  assert.equal(isValidCronSchedule('*/5 * * * *'), true);
  assert.equal(isValidCronSchedule('@reboot'), true);
  assert.equal(isValidCronSchedule('bad cron; ls'), false);
  assert.equal(isValidFirewallPort('3000/tcp'), true);
  assert.equal(isValidFirewallPort('99999'), false);
});

test('computeLocalStorageMetrics calculates bounded disk usage percent', () => {
  const stats = computeLocalStorageMetrics({
    localTotalBytes: 1000,
    localUsedBytes: 250,
    localFreeBytes: 750,
  });
  assert.equal(stats.totalBytes, 1000);
  assert.equal(stats.freeBytes, 750);
  assert.equal(stats.usedPercent, 25);
});

test('encodeTerminalKey produces real ANSI/VT100 control bytes', () => {
  assert.equal(encodeTerminalKey('Ctrl+C'), '\x03');
  assert.equal(encodeTerminalKey('Ctrl+L'), '\x0c');
  assert.equal(encodeTerminalKey('c', { ctrl: true, shift: false, alt: false }), '\x03');
  assert.equal(encodeTerminalKey('a', { ctrl: false, shift: true, alt: false }), 'A');
  assert.equal(encodeTerminalKey('x', { ctrl: false, shift: false, alt: true }), '\x1bx');
  assert.equal(encodeTerminalKey('Tab', { ctrl: false, shift: true, alt: false }), '\x1b[Z');
});

test('Cloudflare token extractor and validator handle raw base64, +/./JWT, and CLI commands', () => {
  assert.equal(isValidCloudflareToken('eyJhIjoiMTIzNDU2Nzg5MCIsInQiOiJhYmNkZWYifQ=='), true);
  assert.equal(isValidCloudflareToken('eyJhIjoi+abc/def=123.xyz9876543210'), true);
  assert.equal(
    extractCloudflareToken('sudo cloudflared service install eyJhIjoiMTIzNDU2Nzg5MCIsInQiOiJhYmNkZWYifQ=='),
    'eyJhIjoiMTIzNDU2Nzg5MCIsInQiOiJhYmNkZWYifQ==',
  );
  assert.equal(
    extractCloudflareToken('cloudflared tunnel run --token "eyJhIjoi+abc/def=123.xyz987"'),
    'eyJhIjoi+abc/def=123.xyz987',
  );
  assert.equal(isValidCloudflareToken('sudo cloudflared service install eyJhIjoiMTIzNDU2Nzg5MCIsInQiOiJhYmNkZWYifQ=='), true);
  assert.equal(isValidCloudflareToken('short'), false);
  assert.equal(isValidCloudflareToken('bad token; rm -rf /'), false);
  assert.equal(
    extractTryCloudflareUrl('INF +--- https://rg-vps-panel-demo.trycloudflare.com ---+'),
    'https://rg-vps-panel-demo.trycloudflare.com',
  );
  assert.equal(extractTryCloudflareUrl('no url yet'), null);
});

test('SSH key and port validators behave accurately', () => {
  assert.equal(isValidSshPublicKey('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKj8FakeValidLengthBase64PayloadHere user@host'), true);
  assert.equal(isValidSshPublicKey('not-a-key; whoami'), false);
  assert.equal(isValidPortNumber(22), true);
  assert.equal(isValidPortNumber(0), false);
  assert.equal(isValidPortNumber(70000), false);
});


